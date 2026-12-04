// Builds the FusionKG report as an IEEE-style two-column .docx (Google Docs friendly).
const fs = require("fs");
const path = require("path");
const D = require("docx");
const { Document, Packer, Paragraph, TextRun, ImageRun, Table, TableRow, TableCell, AlignmentType,
  WidthType, BorderStyle, SectionType, LevelFormat, TabStopType } = D;

const OUT = process.argv[2];
const FIG = process.argv[3];
const FONT = "Times New Roman", MONO = "Courier New";
const COL = 4860; // one column: (12240 - 2*1080 margins - 360 gap) / 2

// inline markup: `code`, _italic_, **bold**
function runs(text, base0 = {}) {
  const base = { size: 20, ...base0 };
  const out = [];
  const re = /(`[^`]+`|_[^_]+_|\*\*[^*]+\*\*)/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(new TextRun({ text: text.slice(last, m.index), font: FONT, ...base }));
    const t = m[0];
    if (t[0] === "`") out.push(new TextRun({ text: t.slice(1, -1), font: MONO, ...base, size: (base.size || 20) - 2 }));
    else if (t[0] === "_") out.push(new TextRun({ text: t.slice(1, -1), font: FONT, italics: true, ...base }));
    else out.push(new TextRun({ text: t.slice(2, -2), font: FONT, bold: true, ...base }));
    last = m.index + t.length;
  }
  if (last < text.length) out.push(new TextRun({ text: text.slice(last), font: FONT, ...base }));
  return out;
}
const P = (t, o = {}) => new Paragraph({ children: runs(t, o.run), alignment: o.align || AlignmentType.JUSTIFIED,
  indent: o.noIndent ? undefined : { firstLine: 202 }, spacing: { after: 0, line: 240 }, keepNext: o.keepNext });
const H1 = (t) => new Paragraph({ children: [new TextRun({ text: t, font: FONT, smallCaps: true, size: 20 })],
  alignment: AlignmentType.CENTER, spacing: { before: 200, after: 100 }, keepNext: true });
const H2 = (t) => new Paragraph({ children: [new TextRun({ text: t, font: FONT, italics: true, size: 20 })],
  spacing: { before: 120, after: 60 }, keepNext: true });
const bullets = (items, ref = "bul") => items.map((t, i) => new Paragraph({ children: runs(t),
  numbering: { reference: ref === "num" ? `num${numCount}` : "bul", level: 0 }, alignment: AlignmentType.JUSTIFIED, spacing: { after: 20 } }));
let numCount = 0;
const numbered = (items) => { numCount++; return bullets(items, "num"); };

const thin = { style: BorderStyle.SINGLE, size: 4, color: "000000" };
const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
function table(caption, widths, rows) {
  const total = widths.reduce((a, b) => a + b, 0);
  const cap = new Paragraph({ children: [new TextRun({ text: caption.toUpperCase(), font: FONT, size: 16, smallCaps: true })],
    alignment: AlignmentType.CENTER, spacing: { before: 160, after: 60 }, keepNext: true });
  const trs = rows.map((r, ri) => new TableRow({ cantSplit: true, tableHeader: ri === 0, children: r.map((c, ci) => new TableCell({
    width: { size: widths[ci], type: WidthType.DXA },
    margins: { top: 20, bottom: 20, left: 60, right: 60 },
    borders: { top: ri === 0 ? thin : none, bottom: ri === 0 || ri === rows.length - 1 ? thin : none, left: none, right: none },
    children: [new Paragraph({ children: runs(c, { size: 16, bold: ri === 0 }), keepNext: ri < rows.length - 1,
      alignment: ci > 0 && /^[\d,]+$/.test(c) ? AlignmentType.RIGHT : AlignmentType.LEFT })] })) }));
  return [cap, new Table({ width: { size: total, type: WidthType.DXA }, columnWidths: widths, alignment: AlignmentType.CENTER, rows: trs }),
    new Paragraph({ children: [], spacing: { after: 80 } })];
}

// ---------- content ----------
const body = [
  new Paragraph({ children: runs("_Abstract_—Understanding one experiment (a _shot_) on a fusion device requires three kinds of information that live in different places: sensor measurements, domain concepts, and findings in the scientific literature. We present FusionKG, a Neo4j knowledge graph that integrates 40 real MAST shots from the public FAIR-MAST archive, the FEDER fusion ontology, and 33 fusion research papers, and a tool-calling assistant that answers plain-English questions from it. The three sources are linked through shared ontology classes: shot events, shot signals and paper findings all point at the same class nodes, resolved by one shared term resolver. Paper findings are extracted with a large language model under a fixed output schema, and each one is kept only if its quote is found verbatim on the page it cites. The resulting graph has 5,735 nodes and 7,599 relationships. A local 7B-parameter model answers questions by calling eight graph queries, and code checks every quote and page it cites. On 11 test questions with answers known from the graph, the assistant answered all 11 correctly in the saved run. A harder 27-question test showed that the baseline assistant (24 of 27) beat two prompt and tool “improvements” (21 and 20 of 27), and we analyze why. We report the integration task, the construction methodology, sample cross-source queries, a failure analysis, engineering lessons, and the main limitations.", { size: 18, bold: true }),
    alignment: AlignmentType.JUSTIFIED, spacing: { after: 100 } }),
  new Paragraph({ children: runs("_Index Terms_—data integration, knowledge graph, ontology, entity resolution, information extraction, large language models, nuclear fusion", { size: 18, bold: true }),
    alignment: AlignmentType.JUSTIFIED, spacing: { after: 120 } }),

  H1("I. Introduction"),
  H2("A. Application problem"),
  P("Every shot on a tokamak produces time series of plasma current, loop voltage, magnetic field and other diagnostics. To understand what happened in a shot, a researcher also needs domain knowledge (for example, what a _thermal quench_ is) and wants to know what the literature says about it. These three kinds of information sit in different systems and formats: signal archives, an ontology file, and PDF papers. Today a researcher joins them by hand and must know where each one lives and how to query it."),
  H2("B. Desired outcome"),
  P("A researcher asks a question in plain English, such as “Which paper is most relevant to shot 28765?”, and gets one answer that draws on all three sources, with the exact quote and page for every literature claim. The intended users are physicists, researchers and reactor operators who ask precise questions. We targeted eight question types: shot summaries, event timelines, shot search, sensor context, signal retrieval, concept explanations, literature linked to a shot, and evidence for a claim. The system also answers a ninth type we did not plan, comparing two shots. Two types are answered only in part: sensor context can say what a sensor measures but not where it is, and signal retrieval works when the user gives the time range but not for “the signal around the disruption” (Section VII)."),
  H2("C. Contributions"),
  ...bullets([
    "A global schema that joins shot observations and paper findings through shared ontology classes (Section III).",
    "A construction pipeline with one ETL path per source, a shared term resolver, and a quote-on-page check for extracted findings (Section IV).",
    "Eight graph queries, wrapped as tools for an assistant whose citations are checked by code (Section V).",
    "An automatic evaluation on 11 questions with known answers, and a harder 27-question test of prompt and tool changes (Section VI).",
    "A failure analysis across extraction, linking, shot data and the assistant (Section VII).",
  ]),

  H1("II. Data Sources"),
  P("We integrate one structured, one semi-structured and one unstructured source (Table I)."),
  P("**MAST shots (structured).** UKAEA’s FAIR-MAST archive [1] publishes MAST data openly under CC BY-SA 4.0. We used its shot metadata table (Parquet) to select 40 shots from campaign M9, and read each shot’s signals from Zarr arrays: plasma current Ip (MA), loop voltage (V) and toroidal field (T). D-alpha light and a soft X-ray chord were also read for event detection but are not stored as signals."),
  P("**FEDER ontology (semi-structured).** The FEDER fusion ontology [2], version 7, is an OWL file in RDF/XML with classes, labels, synonyms, definitions and subclass links. Loaded with the n10s plugin [3], it gives 3,453 `Class` nodes; owlready2 counts 3,451 classes in the file."),
  P("**Research papers (unstructured).** 33 fusion research papers in PDF. About a third are on disruptions and edge-localized modes (ELMs), for example [4]–[8]; the other 20 are mostly about fusion materials."),
  ...table("Table I. Data sources", [1300, 1200, 2360], [
    ["Source", "Kind", "Used in FusionKG"],
    ["FAIR-MAST", "Structured", "40 shots, 119 signals (Ip, loop voltage, toroidal field)"],
    ["FEDER v7", "Semi-structured", "3,453 classes (n10s import)"],
    ["Papers", "Unstructured", "33 PDFs, text kept page by page"],
  ]),

  H1("III. The Data Integration Task"),
  H2("A. Heterogeneity"),
  P("The three sources share no format, granularity or vocabulary:", { keepNext: true }),
  ...bullets([
    "_Format_: Zarr time series, OWL in RDF/XML, and PDF text.",
    "_Granularity_: a signal has thousands of samples per second, while a paper states a claim in one sentence. We derive _events_ from signals and _findings_ from sentences so both reach the level of a concept.",
    "_Vocabulary_: one paper writes “TQ”, another “thermal quench”, and the ontology has `ThermalQuench`. The ontology itself contains the same concept in several namespaces; `EdgeLocalizedMode`, for example, appears in four copies.",
    "_Missing labels_: FAIR-MAST provides signals but no disruption or ELM labels.",
    "_Trust_: a language model can produce a quote that is not in the paper.",
  ]),
  H2("B. Global schema"),
  P("The ontology serves as the mediated vocabulary [9]: every shot event, shot signal and paper finding is mapped to an ontology class, and the sources meet at those class nodes. The global schema is", { keepNext: true }),
  ...["Shot → Phase → Event → Class", "Shot → Signal → Class", "Paper → Finding → Class"].map((t, i) =>
    new Paragraph({ children: [new TextRun({ text: t, font: MONO, size: 18 })], alignment: AlignmentType.CENTER, keepNext: true, spacing: { before: i === 0 ? 60 : 0, after: i === 2 ? 60 : 0 } })),
  P("with the relationship types in Table II. The integration is materialized rather than virtual: each source is extracted, transformed and loaded into one graph ahead of time, so queries never touch the original files. The shared term resolver (Section IV) is the source-to-ontology mapping: it states which ontology class each event type, signal name and paper term corresponds to. Each shot is also an `INSTANCE_OF` the ontology’s `ExperimentalPulse` class. Including the ontology import, the graph holds 5,735 nodes and 7,599 relationships.", { noIndent: true }),
  ...table("Table II. Relationships added by FusionKG (live counts)", [1050, 1740, 1240, 830], [
    ["From", "Relationship", "To", "Count"],
    ["Shot", "`HAS_PHASE`", "Phase", "123"],
    ["Phase", "`HAS_EVENT`", "Event", "262"],
    ["Shot", "`HAS_SIGNAL`", "Signal", "119"],
    ["Event, Shot", "`INSTANCE_OF`", "Class", "302"],
    ["Signal", "`MEASURES`", "Class", "119"],
    ["Paper", "`HAS_FINDING`", "Finding", "1,258"],
    ["Finding", "`ABOUT`", "Class", "508"],
  ]),

  H1("IV. Knowledge Graph Construction"),
  P("The pipeline has one ETL path per source, followed by linking and loading into Neo4j. Each step is one notebook."),
  H2("A. Ontology"),
  P("The FEDER file is checked against a stored hash and imported with n10s. To handle duplicate classes, a merge table groups 371 duplicate classes, so the 3,451 classes reduce to 3,080 distinct concepts. Within each group, one representative is chosen by a fixed score: not deprecated (+4), has a definition (+2), has a label (+1), and is in the official FEDER v4 namespace (+0.5). All copies stay in the graph; the resolver always returns the representative."),
  H2("B. Papers"),
  P("Each PDF is split into page text with PyMuPDF [10], so every quote keeps its page number. Each paper is sent once to the Claude API [11] (model `claude-opus-5-5`) with a fixed prompt and a JSON output schema enforced by structured outputs. An _entity_ has a term, one of 19 types, a quote and a page; a _relation_ has a subject, a predicate (for example `CAUSES` or `PRECEDES`), an object, a quote and a page. The prompt requires quotes copied exactly from one page, excludes negated, hypothetical and reference-list claims, and states that two terms in one sentence do not make a relation. Its good and bad examples are all synthetic, so no example text can leak into the output as if it came from a paper."),
  P("The model’s output is then checked by plain code. Each quote and its page are normalized (Unicode NFKC, lowercase, letters and digits only), and an item is kept only if its quote has at least 20 characters and appears on the stated page. Of 1,266 extracted items, 1,258 passed (808 entities and 450 relations); the 8 failures were dropped, not repaired. Every request is saved and every reply cached by a hash of the request, so re-running the pipeline makes no API calls and rebuilds the same graph."),
  P("For example, Kleiner et al. [4] write on p. 9: “Towards the end of the TQ an increase in plasma current is observed between 3 ms and 4 ms just before the start of the CQ.” This is stored as the relation _thermal quench_ `PRECEDES` _current quench_, linked to the class `ThermalQuench`."),
  H2("C. Shots and derived events"),
  P("Shots are chosen from the FAIR-MAST metadata table, and their Zarr arrays are read chunk by chunk and cached locally. Zarr stores each signal as small compressed chunks, so only the signals we need are downloaded rather than the whole shot. Signals are thinned to about one point per 10 ms. Phases (ramp-up, flat-top, ramp-down or disruption) come from the plasma current. Because FAIR-MAST has no event labels, events are derived by the rules in Table III, and each event stores a note describing the rule that produced it. Shot 28744 has no loop voltage signal, so there are 119 signals rather than 120."),
  ...table("Table III. Event rules and results on 40 shots", [1100, 3060, 700], [
    ["Event", "Rule", "Count"],
    ["Current quench", "Ip falls by ≥30% of its peak within 5 ms, starting from ≥30% of peak", "31"],
    ["Disruption", "Start of the thermal/current quench sequence", "31"],
    ["Thermal quench", "Inferred from the current quench; no usable soft X-ray drop in these shots", "31"],
    ["ELM candidate", "D-alpha spike above its 5 ms rolling median by 6 robust SDs and 1.3×, in the flat-top, ≥5 ms before any disruption", "169"],
  ]),
  P("The current-quench threshold separates disruptions from normal endings: a controlled ramp-down loses only a few percent of the current in 5 ms, far below 30%. Fig. 1 shows the rules on four shots. The two flagged shots collapse sharply, and MAST’s operator comments agree (one reports a locked mode, the other a vertical displacement event). The two unflagged shots ramp down smoothly. This shows the rules behave sensibly; it does not measure their accuracy."),
  new Paragraph({ children: [new ImageRun({ type: "png", data: fs.readFileSync(FIG), transformation: { width: 324, height: 189 },
    altText: { title: "Fig. 1", description: "Plasma current against time for four MAST shots; two flagged shots drop sharply, two unflagged shots ramp down smoothly.", name: "detector_check" } })],
    alignment: AlignmentType.CENTER, spacing: { before: 120 }, keepNext: true }),
  new Paragraph({ children: runs("Fig. 1. Plasma current for four MAST shots. Top: shots 28765 and 28768, flagged as disrupted. Bottom: shots 28744 and 28766, not flagged. Ticks mark ELM candidates. Data: UKAEA FAIR-MAST, CC BY-SA 4.0.", { size: 16 }),
    alignment: AlignmentType.JUSTIFIED, spacing: { before: 60, after: 120 } }),
  H2("D. Linking across sources"),
  P("Linking is entity resolution against the ontology. Paper terms, event types and signal names all go through one shared resolver, so the same concept always lands on the same class node. The resolver normalizes case, CamelCase, hyphens and underscores; looks the term up in an index of class names, labels, preferred labels and alternative labels; allows one plural “s”; and maps the hit to its group’s representative."),
  P("Of 689 distinct paper terms, 140 matched a class and 549 did not. As a result, 465 of the 1,258 findings link to at least one class; 43 relation findings link both their subject and object, giving 508 `ABOUT` edges. Fuzzy matches are never merged automatically, because near-identical names are often different concepts. Instead, 1,067 string-similarity suggestions are written to a review file, and only rows a person marks _approve_ are used; 8 are approved so far."),
  P("Fig. 2 shows the result for one shot: the shot’s disruption event and findings from three papers meet at a single ontology node."),
  new Paragraph({ children: [new ImageRun({ type: "png", data: fs.readFileSync(path.join(path.dirname(FIG), "neo4j_query1.png")), transformation: { width: 324, height: 294 },
    altText: { title: "Fig. 2", description: "Neo4j Browser view: shot 28765, its Disruption phase and event, the Disruption class, and findings from three papers pointing at it.", name: "neo4j_query1" } })],
    alignment: AlignmentType.CENTER, spacing: { before: 120 }, keepNext: true }),
  new Paragraph({ children: runs("Fig. 2. Shot 28765, its Disruption phase and event, the ontology’s `Disruption` class, and findings about it from three papers (Neo4j Browser).", { size: 16 }),
    alignment: AlignmentType.JUSTIFIED, spacing: { before: 60, after: 120 } }),

  H1("V. Sample Queries and the Assistant"),
  H2("A. Queries"),
  P("We wrote eight Cypher queries, one per question type, each wrapped as a Python function that returns plain JSON (Table IV). On the current graph, every query’s median time over 10 runs on a laptop is under 3 ms."),
  ...table("Table IV. The eight query tools", [2460, 2400], [
    ["Function", "Answers"],
    ["`shot_summary`", "Conditions, outcome and key values of a shot"],
    ["`event_timeline`", "Events in order, with phase and concept"],
    ["`shots_disrupted_after_elm`", "Pattern search across all shots"],
    ["`sensor_context`", "Each signal’s value at one time"],
    ["`get_signal`", "A thinned time series for a time range"],
    ["`explain_concept`", "Definition, parents, children, evidence"],
    ["`literature_for_shot`", "Papers sharing concepts with a shot"],
    ["`evidence_for_concept`", "Exact quote and page for a concept"],
  ]),
  P("Two queries show the cross-source analysis. `shots_disrupted_after_elm` walks from each shot through its phases to the disruption event and every earlier ELM candidate, and returns the gap between the last ELM and the disruption: 24 of the 31 disrupted shots had ELM candidates first. `literature_for_shot` collects every class a shot touches through its events and signals, follows those classes to paper findings, and ranks papers by shared concepts. For shot 28765, the top paper is Aduloju et al. [5], sharing `CurrentQuench`, `ThermalQuench` and `PlasmaCurrent`. Across all 40 shots, 17 of the 33 papers are reachable this way. Fig. 3 shows this query, simplified; the full version also counts findings, sorts and limits."),
  ...["MATCH (s:Shot {shot_id:$id})", "WITH [(s)-[:HAS_PHASE]->()-[:HAS_EVENT]->()", "        -[:INSTANCE_OF]->(c:Class) | c]", "   + [(s)-[:HAS_SIGNAL]->()", "        -[:MEASURES]->(c:Class) | c] AS cs", "UNWIND cs AS c", "WITH DISTINCT c", "MATCH (c)<-[:ABOUT]-(f:Finding)", "      <-[:HAS_FINDING]-(p:Paper)", "RETURN p.title,", "       collect(DISTINCT c.name) AS shared"].map((t, i, a) =>
    new Paragraph({ children: [new TextRun({ text: t, font: MONO, size: 15 })], keepNext: i < a.length - 1, spacing: { before: i === 0 ? 120 : 0, after: 0 } })),
  new Paragraph({ children: runs("Fig. 3. The cross-source query behind `literature_for_shot` (simplified): from a shot to every ontology class it touches, then to the papers whose findings are about those classes.", { size: 16 }),
    alignment: AlignmentType.JUSTIFIED, spacing: { before: 60, after: 120 } }),
  H2("B. Assistant"),
  P("The assistant runs locally with Ollama [12] and the Qwen2.5 7B model [13]. It receives the question and the eight tool descriptions, chooses tools and arguments, and writes the answer from the returned JSON. The model never reads the data directly and cannot change it, and only query results are sent to it. It also never writes Cypher: the queries are fixed and tested, and the model’s only translation step is choosing a tool and its arguments. Every tool call is printed with the answer, so a wrong choice is visible rather than hidden inside generated code. The prompt tells it never to answer from memory, to give a quote and page for every literature claim, and to say plainly when a shot or result does not exist."),
  P("Code then checks the answer: every quoted string of 20 or more characters must appear in the tool results, and every cited page must be a page a tool returned. On failure, the model gets one retry with the exact problem; anything still unproven is marked UNVERIFIED. For example, asked for the paper most relevant to shot 28765, the assistant called `literature_for_shot`, named Aduloju et al. (2025), and quoted p. 1: “Current quench in the plasma produces quick changes in the magnetic field around the plasma and consequently causes eddy currents to be induced on the nearby electrically conductive in-vessel components.” The quote passed the check."),
  P("Notebook 07 demonstrates every question type with one example each: a shot summary, shot search, a sensor reading at one time, which sensors a shot recorded and what each measures, a signal over a given time range, a concept explanation, literature for a shot, evidence for a concept, an event timeline, and a comparison of the ELMs in two shots. It also includes a trap: asked to summarize shot 12345, which does not exist, the assistant answers that there is no such shot instead of inventing values."),

  H1("VI. Evaluation"),
  P("We asked 11 questions whose correct answers are computed from the graph beforehand, so grading is automatic. Table V summarizes the saved run. All 11 answers were correct; the model chose the expected tool for 9, and reached the right answer through a different tool for the other two. The median answer time was 9.3 s on a laptop. The trap question, about a shot that does not exist, was answered with “not found” rather than an invented value."),
  P("Because the model is small, results vary between runs; earlier runs scored 9 or 10 of 11. The failures we saw were a toroidal field question answered with event counts, and a reworded quote, which the check caught and marked UNVERIFIED."),
  ...table("Table V. Evaluation on 11 questions (saved run)", [2160, 900, 900, 900], [
    ["Group", "Asked", "Correct", "Tool OK"],
    ["Data lookups", "5", "5", "4"],
    ["Shot search", "2", "2", "1"],
    ["Literature with quotes", "3", "3", "3"],
    ["Trap (nonexistent shot)", "1", "1", "1"],
    ["Total", "11", "11", "9"],
  ]),
  H2("B. A harder test: model improvement"),
  P("Beyond the required evaluation, we built a harder test to check whether the assistant could be improved, and treated the result as an experiment rather than a tuning step. A perfect 11 of 11 cannot show whether a change helps, so notebook 09 builds a harder test of 27 questions: the original 11, plus rewordings in the style a physicist might type (“Give me Ip for shot 28765 at t = 0.25 s”), two-step questions whose second tool call needs a result from the first, filtered lists (“which shots had at least 6 ELMs before disrupting?”), and two more traps (a time after the shot ended, and a topic no paper covers). Expected answers are computed from the graph and every answer is graded by code. We then changed the assistant one step at a time (Table VI). V1 adds a tool-choice guide and three example answers to the prompt. V2 also changes what the tools return: quotes ranked by relevance, event times in the shot summary, and a plain note when a sensor has no sample. Each variant ran three times; at temperature 0 the runs were identical. Two scoring rules differ from notebook 08: tool choice counts as correct when either of two tools holds the answer, and a literature answer passes only if at least one quote mentions the concept asked about, not just any verified quote."),
  ...table("Table VI. Notebook 09: 27 harder questions", [2460, 1300, 1100], [
    ["Variant", "Correct of 27", "Tool OK"],
    ["V0 baseline", "24 (89%)", "93%"],
    ["V1 + prompt guide, examples", "21 (78%)", "96%"],
    ["V2 + richer tool results", "20 (74%)", "96%"],
  ]),
  P("The baseline won. Its score is partly home advantage: it was developed alongside the original 11 questions and got all of them, but only 81% of the 16 new ones; V1 fell to 8 of the original 11. It does well because the tools do the work: each question maps to one tool that returns the exact answer, so the model mostly selects and reports. The changes hurt for three reasons. The model copied the shape of the example answers and reported plasma current as 572.52 MA instead of 0.573 MA. The longer prompt made it drop details, such as the rule a disruption was detected with. And one of our hints pointed it to a tool with no `shot_id` input, so the call failed and the answer was “data not found”; that mistake was ours, not the model’s. Tool choice actually improved (93% to 96%) while answers got worse, so choosing the right tool is not enough. One change did work on its own: with quotes ranked by relevance, the thermal quench answer quoted Murari et al. [6], “The disruption proper start with a thermal quench”, instead of an off-topic quote about vertical displacement events; other changes outweighed it in the score. One grader bug was found: a correct “not relevant” answer to the off-topic trap was not recognized, so V0 is really 25 of 27. A planned V3 (V2 on a 14B model) was not run. We kept the baseline. The lesson is that without a harder test these changes would have looked like improvements."),

  H1("VII. Failure Analysis"),
  P("Table VII lists the failures we observed across the pipeline, what caused each one, whether our checks caught it, and the fix we would make. Most come from notebooks 08 and 09; the last three assistant rows come from manual testing of the signal and sensor questions."),
  P("Two patterns stand out. First, the graph and the queries were rarely the problem: when the right tool ran, the data was right. The weak point is the small model’s reasoning, chaining two calls or filtering by a number, and the gaps in what our checks cover. Second, the most useful failures were found only because grading is automatic and the test was made harder on purpose."),
];

const wide = [
  ...table("Table VII. Observed failures, causes, detection and fixes", [1050, 2800, 2450, 1330, 2450], [
    ["Area", "Failure", "Cause", "Caught?", "Fix"],
    ["Extraction", "8 of 1,266 extracted items quote text that is not on the cited page", "The model paraphrases or merges sentences", "Yes, quote-on-page check; dropped", "None needed; keep the check"],
    ["Linking", "549 of 689 terms unmatched; 793 of 1,258 findings link to no class", "Materials and device terms the ontology lacks; wording gaps (“plasma disruption”)", "Reported, not hidden", "Review the 1,067 suggestions; extend the ontology"],
    ["Linking", "Same word, different meaning: “current quench” from a SPARC simulation, an MHD model, an engineering load case and measured MAST shots all link to one class", "The resolver matches terms, not their sense in context", "No; context survives only in the quote", "Extract context (device, simulated or measured, mitigated) as finding properties; link to subclasses"],
    ["Shot data", "Event accuracy unknown; all 31 thermal quenches inferred", "No labels; no usable soft X-ray drop", "Partly: checked by eye on 4 shots", "Compare with operator comments on all 40 shots"],
    ["Shot data", "A disruption gets only a few signal points", "Signals thinned to 10 ms", "No", "Keep raw signals in files, fetched on demand"],
    ["Shot data", "“Where is this sensor?” cannot be answered", "No sensor locations in the source data used", "Yes; stated as a limit", "Add sensor metadata"],
    ["Assistant", "Two-step questions fail in every variant (current at the thermal quench)", "The 7B model does not chain two tool calls", "Sometimes: V0’s invented “1200 MA” passed; V1’s invented quote was caught", "One combined tool (`sensor_at_event`); a bigger model"],
    ["Assistant", "Filtered lists: no variant listed all 7 shots with ≥6 ELMs", "Model filters by reading instead of using `min_elms`", "Graded as wrong", "Sharper tool description; bigger model"],
    ["Assistant", "Prompt “improvements” lowered the score (Table VI)", "Examples copied; longer prompt; a wrong tool hint", "Yes, by the harder test", "Keep the short baseline prompt"],
    ["Assistant", "2 of 11 answers used an unexpected tool; earlier runs answered a toroidal field question with event counts", "Overlapping tools; small model", "Graded", "Tool descriptions; repeat runs"],
    ["Assistant", "“Last 60 ms of the shot” produced negative times", "The model cannot compute times relative to the shot end", "No", "Accept relative times in `get_signal`"],
    ["Assistant", "“Signal around the disruption” added a wrong disruption time and an invented citation", "Same two-step chain", "Yes, citation marked UNVERIFIED", "As for two-step questions"],
    ["Checker", "Whole numbers are not checked, so “1200 MA” passed", "The number check only covers decimals", "No", "Check all numbers"],
    ["Checker", "Numbers the user typed (“0.37”) are flagged as unverified", "Only tool results count as known", "False alarm", "Also accept numbers from the question"],
    ["Checker", "A paraphrased definition is not checked word for word", "Only quotes, pages and decimals are checked", "No", "Rely on the visible tool call; check key terms"],
  ]),
];

const body2 = [

  H1("VIII. Engineering Lessons Learned"),
  ...numbered([
    "_Check model output with plain code._ 8 of 1,266 extracted items failed the quote-on-page check, and the assistant once reworded a quote. In both cases code, not the model, caught the problem.",
    "_Use one resolver for every source._ The ontology holds one concept in up to four copies. If papers and shots each picked their own copy, links would miss without any error.",
    "_Do not auto-merge fuzzy matches._ Near-identical names are often different concepts, so suggestions go to a person for review.",
    "_Cache every model request._ Cached replies make the extraction free to re-run and the graph reproducible.",
    "_Record how derived data was made._ With no event labels in the source, every event stores the rule that produced it, so answers can say how an event was detected.",
    "_Grade automatically._ A small local model varies between runs, so the evaluation must be cheap to repeat.",
  ]),

  H1("IX. Limitations and Future Work"),
  H2("A. Limitations"),
  ...bullets([
    "Events come from our rules, not labels, and their accuracy is not measured. All 31 thermal quenches are inferred from the current quench.",
    "549 of 689 paper terms have no ontology match, so 793 of 1,258 findings link to no class. Most come from the materials papers (e.g., void swelling) or are device and software names that the ontology does not cover.",
    "The scripted extraction makes one pass per paper and spreads findings over more specific terms: 15 findings are about `Disruption`, against 31 in an earlier hand-run extraction of 13 papers.",
    "Sensor locations are not stored, so the sensor-context question is only half answered.",
    "Signal retrieval works for a given time range, but “the signal around the disruption” needs two tool calls in a row and usually fails.",
    "Our proposal planned to keep raw signals in file storage with pointers in the graph (virtual integration for signals). At 40 shots, the thinned values are materialized on the `Signal` nodes instead, at 10 ms resolution.",
    "Links are concept-level, not sense-level: the same term used in different contexts lands on one class.",
    "Everything was built and timed on 40 shots and one 7B model; nothing here shows behavior at scale.",
  ]),
  H2("B. Future work"),
  ...bullets([
    "Review the 1,067 match suggestions; approving common ones such as “plasma disruption” → `Disruption` links more findings to shots.",
    "Add a second, focused extraction pass on the concepts shots link to (disruptions, ELMs and plasma signals), keeping the same quote check.",
    "Compare flagged disruptions with MAST operator comments for all 40 shots, then scale to more shots with signals in files, batched loading, and event rules run in parallel.",
    "Improve the assistant where it fails: a combined `sensor_at_event` tool so two-step questions become one call, run V3 on a larger model, and close the checker’s gaps (whole numbers, numbers from the question).",
    "Keep raw signals in files and fetch them on demand, and add sensor metadata such as locations.",
    "Record context on each finding (device, simulated or measured, mitigated or not) and use it when linking.",
  ]),
  H2("C. Longer wishlist"),
  P("Beyond the fixes above, our proposal and the presentation feedback point to a longer list:", { keepNext: true }),
  ...bullets([
    "Find shots with similar behavior, and compare similar setups that had different outcomes.",
    "Compare our fixed tools with a text-to-Cypher baseline that writes queries freely.",
    "Scale to whole MAST campaigns, with batched loading and event rules run in parallel, and time the queries at that size.",
    "Add more diagnostics (soft X-ray, temperature) so thermal quenches are detected rather than inferred.",
    "Measure event accuracy against labelled disruptions, for example from public disruption databases.",
    "Extend the ontology with the materials and device terms it lacks, and feed approved matches back automatically.",
    "Let the assistant remember earlier questions in a conversation, so follow-ups such as “and the next shot?” work.",
  ]),

  H1("X. Conclusion"),
  P("FusionKG integrates real shot data, a fusion ontology and research papers in one Neo4j graph by mapping events, signals and findings to shared ontology classes. Every literature claim carries a quote checked against its page, and the assistant’s citations are checked again before an answer is shown. The system answers six of the eight targeted question types fully and two in part, plus a shot comparison we had not planned, and passed all 11 evaluation questions in the saved run. A harder 27-question test showed that our prompt and tool changes made the assistant worse, and the failure analysis locates the remaining weaknesses in the small model’s multi-step reasoning and the gaps in our checks rather than in the graph. The main remaining work is linking more paper terms to the ontology, validating the event rules, and making two-step questions a single tool call."),

  H1("References"),
  ...[
    "UKAEA, “FAIR-MAST: open MAST data,” https://ukaea.github.io/fair-mast/. Data licensed CC BY-SA 4.0.",
    "FEDER fusion ontology, file FEDER_v7.owl; core namespace https://w3id.org/feder/ontology/v4/core.",
    "Neo4j Labs, “Neosemantics (n10s): RDF and linked data in Neo4j,” https://neo4j.com/labs/neosemantics/.",
    "Kleiner, Ferraro, et al., “Extended-MHD simulations of disruption mitigation via massive gas injection in SPARC,” 2025.",
    "Aduloju, Smolentsev, and Humrickhouse, “Transient multiphysics modeling of the electromagnetic loads on the first wall during plasma disruptions,” 2025.",
    "Murari, Rossi, Craciunescu, Vega, and Gelfusa, “A control oriented strategy of disruption prediction to avoid the configuration collapse of tokamak reactors,” 2024.",
    "Spangher, Bonotto, Arnold, et al., “DisruptionBench and complimentary new models: two advancements in machine learning driven disruption prediction,” 2025.",
    "Trevisan, Wei, Decker, Rea, and Granetz, “DisruptionPy: an open-source physics-based scientific framework for disruption analysis of fusion plasmas,” 2026.",
    "A. Doan, A. Halevy, and Z. Ives, _Principles of Data Integration_. Morgan Kaufmann, 2012.",
    "PyMuPDF, https://pymupdf.readthedocs.io/.",
    "Anthropic, “Claude API documentation,” https://docs.anthropic.com/.",
    "Ollama, https://ollama.com/.",
    "Qwen Team, “Qwen2.5 technical report,” arXiv:2412.15115, 2024.",
  ].map((t, i) => new Paragraph({ children: [new TextRun({ text: `[${i + 1}]`, font: FONT, size: 16 }), new TextRun({ text: "\t", size: 16 }), ...runs(t, { size: 16 })],
    tabStops: [{ type: TabStopType.LEFT, position: 400 }], indent: { left: 400, hanging: 400 }, alignment: AlignmentType.LEFT, spacing: { after: 30 } })),
];

const title = [
  new Paragraph({ children: [new TextRun({ text: "FusionKG Assistant: A Conversational Interface to an Integrated Fusion Knowledge Graph", font: FONT, size: 48 })],
    alignment: AlignmentType.CENTER, spacing: { after: 200 } }),
  new Paragraph({ children: [new TextRun({ text: "Patrick Elles, Phong Le, Jonathan Tran", font: FONT, size: 22 })], alignment: AlignmentType.CENTER }),
  new Paragraph({ children: [new TextRun({ text: "DSE 203: Data Integration and ETL", font: FONT, size: 20, italics: true })], alignment: AlignmentType.CENTER }),
  new Paragraph({ children: [new TextRun({ text: "University of California San Diego", font: FONT, size: 20, italics: true })], alignment: AlignmentType.CENTER, spacing: { after: 300 } }),
];

const page = { size: { width: 12240, height: 15840 }, margin: { top: 1080, bottom: 1440, left: 1080, right: 1080 } };
const numCfg = [{ reference: "bul", levels: [{ level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT,
  style: { paragraph: { indent: { left: 300, hanging: 200 } } } }] }];
for (let i = 1; i <= numCount; i++) numCfg.push({ reference: `num${i}`, levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "%1)", alignment: AlignmentType.LEFT,
  style: { paragraph: { indent: { left: 360, hanging: 260 } } } }] });

const doc = new Document({
  creator: "FusionKG", title: "FusionKG Assistant",
  styles: { default: { document: { run: { font: FONT, size: 20 } } } },
  numbering: { config: numCfg },
  sections: [
    { properties: { page }, children: title },
    { properties: { page, type: SectionType.CONTINUOUS, column: { count: 2, space: 360, equalWidth: true } }, children: body },
    { properties: { page, type: SectionType.CONTINUOUS }, children: wide },
    { properties: { page, type: SectionType.CONTINUOUS, column: { count: 2, space: 360, equalWidth: true } }, children: body2 },
  ],
});
Packer.toBuffer(doc).then((b) => { fs.writeFileSync(OUT, b); console.log("wrote", OUT, b.length); });
