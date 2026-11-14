"""FusionKG: the 8 Cypher queries, each wrapped as a plain Python function.
Every function returns JSON-friendly data (dicts/lists), so step 7 can hand them straight to an LLM as tools.
Connection settings come from Project/.env."""
import re
from pathlib import Path
from typing import List, Optional
from neo4j import GraphDatabase

_env = dict(l.strip().split("=", 1) for l in (Path(__file__).parent / ".env").read_text().splitlines() if "=" in l)
_driver = GraphDatabase.driver(_env["NEO4J_URI"], auth=(_env["NEO4J_USER"], _env["NEO4J_PASSWORD"]))


def run(cypher: str, **params) -> List[dict]:
    with _driver.session() as s:
        return s.run(cypher, **params).data()


# ---- Shared ontology resolver: the ONE place that turns a term into a Class node -------------------
# Used by notebook 04 (papers), notebook 05 (shots) and queries 6 + 8, so all three land on the same nodes.
# 1. Group duplicate classes with the team's canonical map (data/ontology_canonical_map.csv, copied read-only
#    from ~/Documents/Project/outputs). The map only GROUPS; it does not pick the winner.
# 2. Pick each group's representative with our ranking: not deprecated (+4) > has definition (+2) > has label (+1)
#    > official FEDER v4 namespace (+0.5); ties broken by URI so the choice is stable.
# 3. Aliases = name/label/prefLabel/altLabel of every group member + the map's labels + approved rows of
#    data/match_review.csv. Matching is exact after normalising (case, hyphens, CamelCase), plus a plural 's'.
_DATA = Path(__file__).parent / "data"
_BAD_MAP_ROW = re.compile(r"obolibrary\.org/obo/IAO_")   # document-structure terms ("materials section"), not physics
_resolver = None


def norm(s) -> str:
    s = re.sub(r"(?<=[a-z0-9])(?=[A-Z])", " ", str(s))   # CamelCase -> words
    s = re.sub(r"[-_/]+", " ", s.lower())
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9 ]", "", s)).strip()


def resolver(refresh: bool = False) -> dict:
    """Build (once per process) the class groups, their representatives and the alias index."""
    global _resolver
    if _resolver is not None and not refresh:
        return _resolver
    import csv
    from collections import defaultdict
    cls = {c["uri"]: c for c in run("""MATCH (c:Class) RETURN c.uri AS uri, c.name AS name, c.label AS label, c.prefLabel AS pref,
        c.altLabel AS alt, c.definition IS NOT NULL AS has_def, any(x IN coalesce(c.comment,[]) WHERE x CONTAINS 'Deprecated') AS deprecated""")}
    score = lambda u: ((0 if cls[u]["deprecated"] else 4) + (2 if cls[u]["has_def"] else 0)
                       + (1 if (cls[u]["label"] or cls[u]["pref"]) else 0) + (0.5 if "/feder/ontology/v4/" in u else 0))
    parent = {u: u for u in cls}
    def find(u):
        while parent[u] != u:
            parent[u] = parent[parent[u]]; u = parent[u]
        return u
    used, excluded = [], []
    path = _DATA / "ontology_canonical_map.csv"
    for r in (csv.DictReader(open(path)) if path.exists() else []):
        if r["iri"] in cls and r["canonical_iri"] in cls and not _BAD_MAP_ROW.search(r["iri"] + r["canonical_iri"]):
            parent[find(r["iri"])] = find(r["canonical_iri"]); used.append(r)
        else:
            excluded.append(r)
    groups = defaultdict(list)
    for u in cls: groups[find(u)].append(u)
    rep = {}
    for members in groups.values():
        best = min(members, key=lambda u: (-score(u), u))
        for u in members: rep[u] = best
    as_list = lambda v: [] if v is None else (v if isinstance(v, list) else [v])
    index = defaultdict(set)   # normalised alias -> representative URIs
    for u, c in cls.items():
        for v in [c["name"]] + as_list(c["label"]) + as_list(c["pref"]) + as_list(c["alt"]):
            index[norm(v)].add(rep[u])
    for r in used:
        for v in (r["label"], r["canonical_label"]): index[norm(v)].add(rep[r["iri"]])
    review = _DATA / "match_review.csv"          # rows YOU approved (approve = yes) become aliases
    for r in (csv.DictReader(open(review)) if review.exists() else []):
        if r.get("approve", "").strip().lower() in ("yes", "y") and r["suggested_uri"] in rep:
            index[norm(r["term"])].add(rep[r["suggested_uri"]])
    members = defaultdict(list)
    for u, rp in rep.items(): members[rp].append(u)
    _resolver = dict(cls=cls, score=score, rep=rep, members=members, index=index, map_used=used, map_excluded=excluded)
    return _resolver


def resolve_term(term: str) -> Optional[dict]:
    """Best ontology Class for a plain-English term, or None. Same answer for papers, shots and queries."""
    R = resolver()
    for key in (norm(term), norm(term).removesuffix("s")):   # one plural 's' only ("loss" must not become "lo")
        cands = sorted(R["index"].get(key, ()), key=lambda u: (-R["score"](u), u))
        if cands:
            return {"uri": cands[0], "name": R["cls"][cands[0]]["name"], "n_candidates": len(cands),
                    "tie_for_top": len(cands) > 1 and R["score"](cands[0]) == R["score"](cands[1]),
                    "merged_duplicates": len(R["members"][cands[0]]) - 1}
    return None


# ---- 1. shot summary -------------------------------------------------------------------------
Q1 = """
MATCH (s:Shot {shot_id:$id})
RETURN s{.shot_id,.device,.duration,.disrupted,.synthetic} AS shot,
  [(s)-[:HAS_PHASE]->(p:Phase) | {name:p.name, t_start:p.t_start, t_end:p.t_end}] AS phases,
  [(s)-[:HAS_PHASE]->()-[:HAS_EVENT]->(e:Event) | e.type] AS event_types,
  [(s)-[:HAS_SIGNAL]->(g:Signal) | {name:g.name, unit:g.unit, samples:size(g.values),
        measures:head([(g)-[:MEASURES]->(c) | c.name])}] AS signals
"""
def shot_summary(shot_id: int) -> dict:
    """Overview of one shot: device, duration, disrupted?, phases, count of each event type, available signals."""
    r = run(Q1, id=shot_id)
    if not r: return {"error": f"no shot {shot_id}"}
    r = r[0]; counts = {}
    for t in r["event_types"]: counts[t] = counts.get(t, 0) + 1
    return {**r["shot"], "phases": sorted(r["phases"], key=lambda p: p["t_start"]), "event_counts": counts, "signals": r["signals"]}


# ---- 2. event timeline -----------------------------------------------------------------------
Q2 = """
MATCH (s:Shot {shot_id:$id})-[:HAS_PHASE]->(p:Phase)-[:HAS_EVENT]->(e:Event)
WHERE $event IS NULL OR e.type = $event
OPTIONAL MATCH (e)-[:INSTANCE_OF]->(c:Class)
RETURN e.t AS t, e.type AS event, p.name AS phase, c.name AS ontology_concept, e.note AS how_detected
ORDER BY t, event
"""
def event_timeline(shot_id: int, event: Optional[str] = None) -> List[dict]:
    """Events of a shot in time order, with the phase they happened in and the ontology concept they map to.
    Optional `event` keeps one type only: 'ELM', 'ThermalQuench', 'CurrentQuench' or 'Disruption'."""
    return run(Q2, id=shot_id, event=event)


# ---- 3. shots that disrupted after an ELM ----------------------------------------------------
Q3 = """
MATCH (s:Shot)-[:HAS_PHASE]->()-[:HAS_EVENT]->(d:Event {type:'Disruption'})
MATCH (s)-[:HAS_PHASE]->()-[:HAS_EVENT]->(elm:Event {type:'ELM'})
WHERE elm.t < d.t
WITH s, d, elm ORDER BY elm.t
WITH s, d, collect(elm.t) AS elm_times
WHERE size(elm_times) >= $min_elms AND d.t - elm_times[-1] <= $max_gap
RETURN s.shot_id AS shot_id, d.t AS disruption_t, size(elm_times) AS elms_before,
       elm_times[-1] AS last_elm_t, round((d.t - elm_times[-1])*1000)/1000.0 AS gap_s
ORDER BY gap_s
"""
def shots_disrupted_after_elm(min_elms: int = 1, max_gap_s: Optional[float] = None) -> List[dict]:
    """Shots with a Disruption event that has at least `min_elms` ELM events before it (optionally the last ELM within `max_gap_s` seconds)."""
    return run(Q3, min_elms=min_elms, max_gap=max_gap_s if max_gap_s is not None else 1e9)


# ---- 4. sensor context -----------------------------------------------------------------------
Q4 = """
MATCH (s:Shot {shot_id:$id})
RETURN [(s)-[:HAS_PHASE]->(p:Phase) WHERE p.t_start <= $t <= p.t_end | p.name] AS phase,
  [(s)-[:HAS_PHASE]->()-[:HAS_EVENT]->(e:Event) WHERE abs(e.t - $t) <= $w | {event:e.type, t:e.t}] AS nearby_events,
  [(s)-[:HAS_SIGNAL]->(g:Signal) | {signal:g.name, unit:g.unit, value:g.values[toInteger(round(($t - g.t0)/g.dt))],
        measures:head([(g)-[:MEASURES]->(c) | c.name])}] AS readings
"""
def sensor_context(shot_id: int, t: float, window_s: float = 0.05) -> dict:
    """What was going on at time t: the phase, events within +-window_s, and every sensor's value at that moment."""
    r = run(Q4, id=shot_id, t=t, w=window_s)
    if not r: return {"error": f"no shot {shot_id}"}
    return {"shot_id": shot_id, "t": t, "phase": (r[0]["phase"] or [None])[0], "nearby_events": r[0]["nearby_events"], "readings": r[0]["readings"]}


# ---- 5. signal retrieval ---------------------------------------------------------------------
Q5 = """
MATCH (s:Shot {shot_id:$id})-[:HAS_SIGNAL]->(g:Signal {name:$name})
WITH g, CASE WHEN $t0 IS NULL THEN 0 ELSE toInteger(round(($t0 - g.t0)/g.dt)) END AS a0,
        CASE WHEN $t1 IS NULL THEN size(g.values)-1 ELSE toInteger(round(($t1 - g.t0)/g.dt)) END AS a1
WITH g, CASE WHEN a0 < 0 THEN 0 ELSE a0 END AS i0, CASE WHEN a1 > size(g.values)-1 THEN size(g.values)-1 ELSE a1 END AS i1
WITH g, i0, i1, toInteger(ceil((i1 - i0 + 1)/toFloat($maxp))) AS step
WITH g, i0, i1, CASE WHEN step < 1 THEN 1 ELSE step END AS stp
RETURN g.name AS signal, g.unit AS unit, stp AS every_nth_sample,
       [i IN range(i0, i1, stp) | {t: round((g.t0 + i*g.dt)*1000)/1000.0, value: g.values[i]}] AS points
"""
def get_signal(shot_id: int, signal: str, t_start: Optional[float] = None, t_end: Optional[float] = None, max_points: int = 100) -> dict:
    """Time series of one sensor ('ip', 'vloop' or 'bt') for a time range, thinned to at most ~max_points points."""
    r = run(Q5, id=shot_id, name=signal, t0=t_start, t1=t_end, maxp=max_points)
    return r[0] if r else {"error": f"no signal {signal!r} for shot {shot_id}"}


# ---- 6. concept explanation ------------------------------------------------------------------
Q6 = """
MATCH (c:Class {uri:$uri})
RETURN c.name AS concept, c.uri AS uri, coalesce(c.label,[]) AS labels, coalesce(c.altLabel,[]) AS aliases,
  coalesce(c.definition,[]) AS definition, [x IN coalesce(c.comment,[]) WHERE NOT x CONTAINS 'Deprecated'] AS comments,
  [(c)-[:SCO]->(p:Class) | p.name] AS parents, [(k:Class)-[:SCO]->(c) | k.name][..8] AS children,
  count{ (c)<-[:ABOUT]-(:Finding) } AS paper_findings, count{ (c)<-[:INSTANCE_OF]-(:Event) } AS shot_events
"""
def explain_concept(term: str) -> dict:
    """Ontology explanation of a plasma-physics term: definition, aliases, parent/child classes, and how much paper/shot evidence exists."""
    m = resolve_term(term)
    r = run(Q6, uri=m["uri"]) if m else []
    return {**r[0], "merged_duplicates": m["merged_duplicates"]} if r else {"error": f"no ontology class for {term!r}"}


# ---- 7. literature for a shot ----------------------------------------------------------------
Q7 = """
MATCH (s:Shot {shot_id:$id})
WITH [(s)-[:HAS_PHASE]->()-[:HAS_EVENT]->()-[:INSTANCE_OF]->(c:Class) | c] + [(s)-[:HAS_SIGNAL]->()-[:MEASURES]->(c:Class) | c] AS cs
UNWIND cs AS c WITH DISTINCT c
MATCH (c)<-[:ABOUT]-(f:Finding)<-[:HAS_FINDING]-(p:Paper)
RETURN p.title AS paper, split(p.authors,';')[0] AS first_author, p.year AS year, p.file AS file, collect(DISTINCT c.name) AS shared_concepts, count(DISTINCT f) AS findings
ORDER BY size(shared_concepts) DESC, findings DESC LIMIT $limit
"""
def literature_for_shot(shot_id: int, limit: int = 5) -> List[dict]:
    """Papers that discuss the same ontology concepts as this shot's events and sensors, ranked by number of shared concepts."""
    return run(Q7, id=shot_id, limit=limit)


# ---- 8. evidence quote + page ----------------------------------------------------------------
Q8 = """
MATCH (c:Class {uri:$uri})<-[:ABOUT]-(f:Finding)<-[:HAS_FINDING]-(p:Paper)
WHERE $paper IS NULL OR toLower(p.title) CONTAINS toLower($paper) OR toLower(p.file) CONTAINS toLower($paper)
RETURN c.name AS concept, p.title AS paper, split(p.authors,';')[0] AS first_author, p.year AS year, f.page AS page, f.quote AS quote,
       CASE f.kind WHEN 'entity' THEN f.term ELSE f.subject + ' ' + f.predicate + ' ' + f.object END AS claim
ORDER BY f.kind DESC, p.year DESC, page LIMIT $limit
"""
def evidence_for_concept(term: str, limit: int = 5, paper: Optional[str] = None) -> List[dict]:
    """Exact quotes (with paper and PDF page) that support what the literature says about a concept; optionally only one paper."""
    m = resolve_term(term)
    return run(Q8, limit=limit, paper=paper, uri=m["uri"]) if m else []


ALL_QUERIES = {"shot_summary": Q1, "event_timeline": Q2, "shots_disrupted_after_elm": Q3, "sensor_context": Q4,
               "get_signal": Q5, "explain_concept": Q6, "literature_for_shot": Q7, "evidence_for_concept": Q8}
