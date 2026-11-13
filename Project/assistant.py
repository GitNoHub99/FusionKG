"""FusionKG Assistant: a local LLM (Ollama) that answers by CALLING the 8 query functions and citing quote + page."""
import json, re
import ollama
import queries as q

MODEL = "qwen2.5:7b"

def _tool(name, desc, props, required):
    return {"type": "function", "function": {"name": name, "description": desc,
            "parameters": {"type": "object", "properties": props, "required": required}}}

_shot = {"shot_id": {"type": "integer", "description": "shot number, e.g. 990002"}}
TOOLS = [
    _tool("shot_summary", q.shot_summary.__doc__, _shot, ["shot_id"]),
    _tool("event_timeline", q.event_timeline.__doc__, _shot, ["shot_id"]),
    _tool("shots_disrupted_after_elm", q.shots_disrupted_after_elm.__doc__,
          {"min_elms": {"type": "integer", "description": "minimum ELMs before the disruption; use 1 unless the user says otherwise"}, "max_gap_s": {"type": "number", "description": "max seconds between last ELM and disruption"}}, []),
    _tool("sensor_context", q.sensor_context.__doc__, {**_shot, "t": {"type": "number", "description": "time in seconds"}, "window_s": {"type": "number"}}, ["shot_id", "t"]),
    _tool("get_signal", q.get_signal.__doc__ + " Use only for a RANGE/trend. For the value at ONE moment use sensor_context instead.", {**_shot, "signal": {"type": "string", "enum": ["ip", "vloop", "bt"], "description": "ip=plasma current, vloop=loop voltage, bt=toroidal field"},
          "t_start": {"type": "number"}, "t_end": {"type": "number"}, "max_points": {"type": "integer"}}, ["shot_id", "signal"]),
    _tool("explain_concept", q.explain_concept.__doc__ + " Also returns paper quotes (with page) as proof.", {"term": {"type": "string", "description": "e.g. 'thermal quench'"}}, ["term"]),
    _tool("literature_for_shot", q.literature_for_shot.__doc__, {**_shot, "limit": {"type": "integer"}}, ["shot_id"]),
    _tool("evidence_for_concept", q.evidence_for_concept.__doc__, {"term": {"type": "string"}, "limit": {"type": "integer"}, "paper": {"type": "string", "description": "optional paper title/file filter"}}, ["term"]),
]
FUNCS = {t["function"]["name"]: getattr(q, t["function"]["name"]) for t in TOOLS}
# explain_concept also brings 2 paper quotes, so definition + proof arrive in ONE call (small models skip the second call)
_explain = q.explain_concept
FUNCS["explain_concept"] = lambda term: {**_explain(term), "paper_evidence": q.evidence_for_concept(term, 2)}
def _lit(shot_id, limit=3):
    out = []
    for r in q.literature_for_shot(shot_id, limit):
        ev = q.evidence_for_concept(r["shared_concepts"][0], 1, paper=r["file"][:-4])
        out.append({"paper": r["paper"], "first_author": r["first_author"], "year": r["year"], "shared_concepts": r["shared_concepts"], "n_shared_concepts": len(r["shared_concepts"]),
                    "example_evidence": ev[0] if ev else None})
    return out
FUNCS["literature_for_shot"] = _lit
_get_signal = q.get_signal
FUNCS["get_signal"] = lambda **kw: _get_signal(**{**kw, "max_points": max(5, kw.get("max_points", 50))})

SYSTEM = """You are FusionKG Assistant. You answer questions about fusion plasma shots and the research papers that discuss them.
Rules:
1. Never answer from memory. Call the tools to get facts about shots, sensors, ontology concepts and papers.
2. Any statement about what the literature says MUST be backed by a quote from evidence_for_concept, written exactly as returned, followed by the paper and page, in this style: "exact quote here" (Kleiner 2025, p.4), using first_author, year and page exactly as in the tool result. If year is null, write n.d.; never guess a year or page. Use paper_evidence / evidence_for_concept for this; an ontology definition is NOT paper evidence.
3. For the value of a sensor at ONE moment, call sensor_context. get_signal is only for ranges.
3b. If a tool returns nothing or an error, say so plainly. Never invent shots, numbers, quotes or pages.
4. The shots 990001-990003 are SYNTHETIC test data; say so when you describe them.
5. For pure data questions (sensor values, timelines, which shots) answer with the numbers only and do NOT add quotes. Quotes are for questions about what the papers say.
6. Be short: lead with the answer, then the evidence."""

def _norm(s): return re.sub(r"[^a-z0-9]", "", s.lower())

MIN_QUOTE = 20   # same limit as notebook 03: quotes shorter than 20 letters/digits are too weak to be proof

def check(answer: str, seen: str) -> list:
    """Every double-quoted string with >= MIN_QUOTE letters/digits must appear in the tool results (`seen`).
    Returns the problems found (empty list = all quotes verified)."""
    quotes = [x for x in re.findall(r"[\"“]([^\"”]+)[\"”]", answer) if len(_norm(x)) >= MIN_QUOTE]
    bad = [x for x in quotes if _norm(x) not in _norm(seen)]
    if "p.PAGE" in answer or "paper title" in answer: bad.append("placeholder citation left in answer")
    pages = re.findall(r"p\.\s?(\d+)", answer)
    bad += [f"page {n} is not in any tool result" for n in sorted(set(pages)) if not re.search(rf'"page": {n}\b', seen)]
    if pages and not quotes: bad.append("a page is cited but no exact quote is given")
    return bad

# self-test (no Ollama or Neo4j needed): one real quote passes, one made-up quote is flagged
_seen = json.dumps([{"quote": "The disruption proper start with a thermal quench, in which almost all the thermal energy of the plasma is lost", "page": 2}])
assert check('Murari says "The disruption proper start with a thermal quench" (Murari 2024, p.2).', _seen) == []
assert check('Murari says "Disruptions are always caused by tungsten dust" (Murari 2024, p.2).', _seen) == ["Disruptions are always caused by tungsten dust"]
assert check('A short "thermal quench" mention is not a quote to verify.', _seen) == []
assert check('Murari says "The disruption proper start with a thermal quench" (Murari 2024, p.9).', _seen) == ["page 9 is not in any tool result"]
assert check('Murari says "The disruption proper start with a thermal quench" (Murari 2024, p.2).', _seen.replace('"page": 2', '"page": 21')) == ["page 2 is not in any tool result"]
assert check('Disruptions start with a thermal quench (Murari 2024, p.2).', _seen) == ["a page is cited but no exact quote is given"]

def ask(question, model=MODEL, max_rounds=6, verbose=True):
    msgs = [{"role": "system", "content": SYSTEM}, {"role": "user", "content": question}]
    seen = ""                                   # everything the tools returned (to check quotes against)
    for _ in range(max_rounds):
        r = ollama.chat(model=model, messages=msgs, tools=TOOLS, options={"temperature": 0})
        m = r["message"]; msgs.append(m)
        if not m.get("tool_calls"): break
        for call in m["tool_calls"]:
            name, args = call["function"]["name"], dict(call["function"]["arguments"])
            try: out = FUNCS[name](**args)
            except Exception as e: out = {"error": f"{type(e).__name__}: {e}"}
            if verbose: print(f"  [tool] {name}({args})")
            text = json.dumps(out, ensure_ascii=False); seen += text
            msgs.append({"role": "tool", "name": name, "content": text})
    answer = m["content"] or ""
    bad = check(answer, seen)
    if bad:                                      # one automatic retry: tell the model exactly what failed
        msgs.append({"role": "user", "content": "These quotes are NOT in the tool results: " + " | ".join(bad) + ". Rewrite your answer: keep every fact and number that came from the tool results, and delete any quote that is not in them (never invent one). Only keep a quote if it was copied exactly from a tool result."})
        answer = ollama.chat(model=model, messages=msgs, options={"temperature": 0})["message"]["content"] or ""
        bad = check(answer, seen)                # the retried answer must pass the same check
        if bad: answer += "\n\n⚠ UNVERIFIED QUOTES (not found in tool results): " + " | ".join(bad)
    return answer
