# FusionKG: Jonathan's version

You ask a question in plain English and get an answer drawn from real MAST shot data and fusion papers, with exact quotes and page numbers.

## Why use this as our base

- **It covers all 6 steps of our proposal.** Schema, extraction, linking, Neo4j, 8 query tools, and an LLM assistant all run. Our team repo stops at step 4.
- **It uses real shot data.** 40 MAST shots from UKAEA FAIR-MAST (campaign M9), with phases and events (ELM, thermal quench, current quench, disruption) worked out from the signals.
- **Every literature claim is checked.** 302 findings from 13 papers, each with a quote that must appear on its page. The assistant re-checks quotes and pages before it answers.
- **It reuses our team work.** Phong's duplicate-merge table (`data/ontology_canonical_map.csv`) decides which ontology class a term means.
- **It has been tested.** Notebook 08 asks 11 test questions with known answers: 9 pass in the saved run, and the model picks the expected tool for 9. The local model is small, so results vary between runs: expect 9–11 of 11 (one earlier run passed all 11). The two failures in the saved run are the ones seen before: a reworded quote (the quote check caught it and marked it UNVERIFIED), and a toroidal-field question answered with event counts instead of the value.

## How it fits together

```
PDFs ──> page text ──> findings (quote + page) ──┐
                                                  ├──> same ontology Class nodes in Neo4j ──> 8 queries ──> assistant
MAST shots ──> signals ──> phases + events ──────┘
```

Shots and papers link through the same ontology concept. For example, a shot's ThermalQuench event and a paper's finding about thermal quenches point at one `ThermalQuench` node, so "which papers relate to this shot?" is one graph query.

## Run it (about 20 minutes the first time)

1. **Neo4j with the n10s plugin** (Docker). Run from this folder, with a password of your choice:
   ```bash
   docker run -d --name fusionkg -p 7474:7474 -p 7687:7687 -v fusionkg_data:/data -v "$PWD/neo4j_import:/var/lib/neo4j/import" -e NEO4J_AUTH=neo4j/YOUR_PASSWORD -e 'NEO4J_PLUGINS=["apoc","n10s"]' neo4j:5
   ```
2. **A `.env` file** in this folder (it is gitignored, never commit it):
   ```
   NEO4J_URI=bolt://localhost:7687
   NEO4J_USER=neo4j
   NEO4J_PASSWORD=YOUR_PASSWORD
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
| `01_papers_csv` | Lists the 33 PDFs in `Publications/` with title, authors and year | `data/papers.csv` |
| `02_load_ontology` | Checks the FEDER v7 ontology file is unchanged, then loads it into Neo4j with n10s (3,453 classes) | Neo4j `:Class` nodes |
| `03_extract_verify` | Saves each PDF's page text, then keeps only findings whose quote really appears on the stated page | `data/pages/`, `data/extractions/` |
| `04_papers_to_graph` | Matches paper terms to ontology classes (using the team's duplicate-merge table) and loads papers and findings into Neo4j | Neo4j `Paper`/`Finding` nodes, `data/term_matches.csv`, `data/match_review.csv` |
| `05_shots` | Downloads 40 real MAST shots from FAIR-MAST, detects phases and events (ELM, thermal quench, current quench, disruption) and loads them into Neo4j | `data/shots/*.csv`, Neo4j `Shot` nodes |
| `06_queries` | Runs the 8 graph queries from `queries.py` on real shots and checks their answers | nothing (read only) |
| `07_assistant` | Asks the chat assistant example questions; it calls the queries and cites quote + page | nothing (read only) |
| `08_evaluation` | Asks 11 test questions with known answers and scores the assistant | `data/eval_results.csv` |

## What's where

| Path | What it is |
|---|---|
| `notebooks/01`–`08` | The pipeline, one step per notebook |
| `queries.py` | The 8 Cypher queries as Python functions (the assistant's tools) |
| `assistant.py` | The chat assistant: picks tools, answers, checks quotes |
| `data/extractions/` | Verified findings per paper |
| `data/shots/` | The 40 MAST shots as 4 CSVs (raw downloads cached in `raw/`) |
| `data/match_review.csv` | Suggested ontology matches, each with a recommendation (yes / no / unsure) and reason; rows marked `approve = yes` become aliases on the next run of notebook 04 |

## Known limits

- **Events are our own rules, not MAST labels.** For example, a disruption is flagged when plasma current falls by 30% of its peak within 5 ms. 31 of the 40 shots are flagged. Check the plots in `data/shots/` before relying on them.
- **The paper findings were extracted in a Claude Code session.** The saved files are in the repo and the quote check re-runs, but the extraction itself can't be re-run from a notebook yet.
- **Only 13 of 33 papers are processed.** The rest are mostly materials papers with little on disruptions or ELMs.
- **72 of 123 paper terms have no ontology match, so 84 of 302 findings link to no class.** Most are device or software names (MAST, DisruptionPy) or concepts the ontology lacks (disruption prediction). 8 reviewed matches are approved in `data/match_review.csv`; 4 marked "unsure" are left for review.

## Future work

- **Script the extraction and run it on all 33 papers.** Add a cell in `03_extract_verify` that sends each paper's page text to an LLM with a fixed prompt and saves the result in the same format as `data/extractions_raw/`, so anyone can re-run it. Then run it on every paper, including the 20 not yet processed: first fill in their title, authors and year in `01_papers_csv` and set `use_first=1` on every row, and afterwards re-run notebooks 04, 06 and 08. The Claude API gives the best findings but costs credits, which is why we skipped this for now. A local Ollama model is free but finds less. The existing quote check verifies either one. Most of the 20 are fusion materials papers, so they would show up in paper-search answers but rarely in answers about shots.

Shot data: UKAEA FAIR-MAST, licence CC BY-SA 4.0. Cite it in the report.
