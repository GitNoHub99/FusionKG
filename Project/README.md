# FusionKG

You ask a question in plain English and get an answer drawn from real MAST shot data and fusion papers, with exact quotes and page numbers.

## Highlights

- **It covers all 6 steps of our proposal.** Schema, extraction, linking, Neo4j, 8 query tools, and an LLM assistant all run.
- **It uses real shot data.** 40 MAST shots from UKAEA FAIR-MAST (campaign M9), with phases and events (ELM, thermal quench, current quench, disruption) worked out from the signals.
- **Every literature claim is checked.** 1,258 findings from all 33 papers, extracted by a scripted Claude API step, each with a quote that must appear on its page (1,258 of 1,266 extracted findings passed). The assistant re-checks quotes and pages before it answers.
- **Duplicate ontology classes are merged.** A duplicate-merge table (`data/ontology_canonical_map.csv`) groups copies of the same concept, so every term lands on one ontology class.
- **It has been tested.** Notebook 08 asks 11 test questions with known answers: all 11 pass in the saved run, and the model picks the expected tool for 9. The local model is small, so results vary between runs: expect 9–11 of 11. Failures seen in earlier runs: a reworded quote (the quote check caught it and marked it UNVERIFIED), and a toroidal-field question answered with event counts instead of the value.

## How it fits together

```
PDFs ──> page text ──> findings (quote + page) ──┐
                                                  ├──> same ontology Class nodes in Neo4j ──> 8 queries ──> assistant
MAST shots ──> signals ──> phases + events ──────┘
```

Shots and papers link through the same ontology concept. For example, a shot's ThermalQuench event and a paper's finding about thermal quenches point at one `ThermalQuench` node, so "which papers relate to this shot?" is one graph query.

## Run it (about 20 minutes the first time)

**Full step-by-step setup for macOS and Windows, with expected outputs and troubleshooting: [RUN_INSTRUCTIONS.md](RUN_INSTRUCTIONS.md).** Windows PowerShell users: use the Docker command there, because the one below is for macOS/Linux.

1. **Neo4j with the n10s plugin** (Docker). Run from this folder, with a password of your choice:
   ```bash
   docker run -d --name fusionkg -p 7474:7474 -p 7687:7687 -v fusionkg_data:/data -v "$PWD/neo4j_import:/var/lib/neo4j/import" -e NEO4J_AUTH=neo4j/YOUR_PASSWORD -e 'NEO4J_PLUGINS=["apoc","n10s"]' neo4j:5
   ```
2. **A `.env` file** in this folder (it is gitignored, never commit it):
   ```
   NEO4J_URI=bolt://localhost:7687
   NEO4J_USER=neo4j
   NEO4J_PASSWORD=YOUR_PASSWORD
   # optional: only needed to extract papers whose replies are not yet cached (keep comments on their own line)
   ANTHROPIC_API_KEY=sk-ant-...
   ```
3. **Python packages** (tested on Python 3.13.7):
   ```bash
   python3 -m venv .venv && source .venv/bin/activate
   pip install -r requirements.txt
   ```
4. **The local LLM** (free, runs on your laptop): install Ollama from ollama.com, then:
   ```bash
   ollama pull qwen2.5:7b
   ```
5. **Run notebooks `01` to `08` in order.** Each one has a short plain-English intro at the top.

## The notebooks

| Notebook | What it does | Writes |
|---|---|---|
| `01_paper_catalog` | Lists the 33 PDFs in `Publications/` with title, authors and year | `data/papers.csv` |
| `02_load_ontology` | Checks the FEDER v7 ontology file is unchanged, then loads it into Neo4j with n10s (3,453 classes) | Neo4j `:Class` nodes |
| `03_extract_verify` | Saves each PDF's page text, extracts entities and relations with the Claude API (fixed prompt and schema; replies cached, so re-runs make no API calls), then keeps only findings whose quote really appears on the stated page | `data/pages/`, `prompts/`, `data/llm_cache/`, `data/extractions_raw/`, `data/extractions/` |
| `04_papers_to_graph` | Matches paper terms to ontology classes (using the duplicate-merge table) and loads papers and findings into Neo4j | Neo4j `Paper`/`Finding` nodes, `data/term_matches.csv`, `data/match_review.csv` |
| `05_shots_to_graph` | Downloads 40 real MAST shots from FAIR-MAST, detects phases and events (ELM, thermal quench, current quench, disruption) and loads them into Neo4j | `data/shots/*.csv`, Neo4j `Shot` nodes |
| `06_queries` | Runs the 8 graph queries from `queries.py` on real shots and checks their answers | nothing (read only) |
| `07_assistant` | Asks the chat assistant example questions; it calls the queries and cites quote + page | nothing (read only) |
| `08_evaluation` | Asks 11 test questions with known answers and scores the assistant | `data/eval_results.csv` |
| `09_model_improvement` (optional) | A harder 27-question evaluation comparing prompt and tool variants; by default it reuses the saved results instead of re-running (which takes hours) | `data/model_improvement/` |

## What's where

| Path | What it is |
|---|---|
| `notebooks/01`–`08` | The pipeline, one step per notebook (`09` is the optional harder evaluation) |
| `queries.py` | The 8 Cypher queries as Python functions (the assistant's tools) |
| `assistant.py` | The chat assistant: picks tools, answers, checks quotes |
| `data/extractions/` | Verified findings per paper |
| `prompts/`, `data/llm_cache/` | The exact extraction request per paper, and the cached reply it produced |
| `data/extractions_raw_v1/` | The earlier hand-run extraction of 13 papers, kept for comparison |
| `data/shots/` | The 40 MAST shots as 4 CSVs (raw downloads cached in `raw/`) |
| `data/match_review.csv` | Suggested ontology matches, each with a recommendation (yes / no / unsure) and reason; rows marked `approve = yes` become aliases on the next run of notebook 04 |

## Known limits

- **Events are our own rules, not MAST labels.** For example, a disruption is flagged when plasma current falls by 30% of its peak within 5 ms. 31 of the 40 shots are flagged. Check the plots in `data/shots/` before relying on them.
- **549 of 689 paper terms have no ontology match, so 793 of 1,258 findings link to no class.** The 20 materials papers use many terms the FEDER slice lacks (irradiation hardening, void swelling), and device or software names (DIII-D, TMAP8) never match. Some are wording gaps: "plasma disruption" (8 uses) is not yet matched to `Disruption`.
- **Fewer findings on the concepts shots link to than in the earlier hand-run extraction**, e.g. 15 findings about `Disruption` (31 before) and 4 about `PlasmaCurrent` (10 before). The scripted run is one pass per paper and spreads its findings over more specific terms.
- **Most of the 20 materials papers rarely appear in answers about shots**, since shots reach papers only through disruption, ELM and plasma-signal concepts.

## Future work

- **Review the new ontology-match suggestions.** `data/match_review.csv` has 1,067 suggestions for 431 terms; only the earlier 87 have a recommendation. Approving a few common ones (for example "plasma disruption" → `Disruption`) would link more findings to shots.

Shot data: UKAEA FAIR-MAST, licence CC BY-SA 4.0. Cite it in the report.
