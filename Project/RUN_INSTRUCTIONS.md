# FusionKG: How to Run It

This guide covers Windows and macOS. **If you already use Docker, Python and Ollama, jump to the [fast path](#fast-path-experienced-users).** Everything after it is the full setup, and you can skip any step marked *Skip if*.

The full run needs **no accounts, API keys or paid services**. Paper extraction replays from cached replies (`data/llm_cache/`), and the MAST shot data replays from cached downloads (`data/shots/raw/`).

## What you need

| Tool | Version we tested | Used for |
|---|---|---|
| Docker Desktop | 29.x | Runs Neo4j 5 with the APOC and n10s plugins |
| Python | 3.13 | The notebooks |
| Ollama + `qwen2.5:7b` | Ollama 0.40 | The local LLM for the assistant (notebooks 07–09) |
| Git | any | Getting the code (or use the zip we submitted) |

You'll need about **8 GB of free disk** (4.7 GB model, about 0.7 GB Neo4j image, about 0.2 GB repo) and **16 GB of RAM** is comfortable. The first setup takes **20–40 minutes**, mostly downloads. After that, building the graph takes about 1 minute.

---

## Fast path (experienced users)

Run these from the `Project/` folder in a macOS or Linux terminal, and use your own password. On Windows, use the PowerShell commands in steps 3–5.

```bash
# 1. Neo4j 5 with APOC + n10s (the neo4j_import/ mount is where notebook 02 reads the ontology)
docker run -d --name fusionkg -p 7474:7474 -p 7687:7687 -v fusionkg_data:/data \
  -v "$PWD/neo4j_import:/var/lib/neo4j/import" -e NEO4J_AUTH=neo4j/YOUR_PASSWORD \
  -e 'NEO4J_PLUGINS=["apoc","n10s"]' neo4j:5
#    Windows PowerShell: use the command in step 3 below (its quoting is different)

# 2. .env in Project/ (gitignored)
printf 'NEO4J_URI=bolt://localhost:7687\nNEO4J_USER=neo4j\nNEO4J_PASSWORD=YOUR_PASSWORD\n' > .env

# 3. Python environment
python3 -m venv .venv && source .venv/bin/activate && pip install -r requirements.txt

# 4. The local model
ollama pull qwen2.5:7b
```

Then run the notebooks in `notebooks/` in this order, with the working directory set to `notebooks/`: **02 → 04 → 05 → 06 → 07 → 08**. See [step 6](#step-6-run-the-notebooks) for what each one should print.

---

## Full setup

### Step 1. Install the tools

**Docker Desktop.** *Skip if* `docker --version` works and Docker Desktop shows **Engine running**.
- **macOS:** install from [docker.com/products/docker-desktop](https://www.docker.com/products/docker-desktop/), open it, and wait for "Engine running".
- **Windows:** Docker needs hardware virtualization and WSL 2.
  1. Check that virtualization is on: Task Manager → Performance → CPU → **Virtualization: Enabled**. If it says Disabled, turn on **Intel VT-x** or **AMD SVM** in the BIOS.
  2. In an **Administrator** PowerShell, run `wsl --install`, then restart.
  3. Install Docker Desktop, open it, and wait for **Engine running**.

**Python 3.13.** *Skip if* `python3 --version` (macOS) or `python --version` (Windows) shows 3.13.
- **macOS:** `brew install python@3.13`, or use the installer from [python.org](https://www.python.org/downloads/).
- **Windows:** use the installer from [python.org](https://www.python.org/downloads/) and tick **"Add python.exe to PATH"**, or run `winget install Python.Python.3.13`.

**Ollama.** *Skip if* `ollama --version` works.
- **macOS:** [ollama.com/download](https://ollama.com/download), or `brew install ollama`.
- **Windows:** [ollama.com/download](https://ollama.com/download), or `winget install Ollama.Ollama`.
- Ollama runs in the background (an icon in the menu bar or system tray). You don't need to use its app window.

**Git.** *Skip if* you're using the submitted zip, or `git --version` works.

### Step 2. Get the code

```bash
git clone https://github.com/jotsd/FusionKG_Tran.git
cd FusionKG_Tran/Project
```

**Windows only:** some paper file names are very long. Run this once **before** cloning, or the checkout can fail:
```powershell
git config --global core.longpaths true
```

All later commands run from the **`Project/`** folder.

### Step 3. Start Neo4j

Pick a password and use it in this step and in step 4.

**macOS / Linux (Terminal):**
```bash
docker run -d --name fusionkg -p 7474:7474 -p 7687:7687 -v fusionkg_data:/data \
  -v "$PWD/neo4j_import:/var/lib/neo4j/import" -e NEO4J_AUTH=neo4j/YOUR_PASSWORD \
  -e 'NEO4J_PLUGINS=["apoc","n10s"]' neo4j:5
```

**Windows PowerShell 5.1** (the default "Windows PowerShell"):
```powershell
docker run -d --name fusionkg -p 7474:7474 -p 7687:7687 -v fusionkg_data:/data -v "${PWD}/neo4j_import:/var/lib/neo4j/import" -e NEO4J_AUTH=neo4j/YOUR_PASSWORD -e 'NEO4J_PLUGINS=[\"apoc\",\"n10s\"]' neo4j:5
```
In **PowerShell 7** (`pwsh`), use `-e 'NEO4J_PLUGINS=["apoc","n10s"]'` instead, without the backslashes. If the plugin list is quoted wrong, Neo4j starts without APOC and n10s, and notebook 02 fails with "no procedure n10s...".

**Check it:** about 30 seconds after starting, open [http://localhost:7474](http://localhost:7474) and log in as user `neo4j` with your password. Then run:
```cypher
SHOW PROCEDURES YIELD name WHERE name STARTS WITH 'n10s.onto.import' RETURN name
```
It should list `n10s.onto.import.fetch` and `n10s.onto.import.inline`.

### Step 4. Create the `.env` file

Create a file named **`.env`** in `Project/` (next to `README.md`) containing:
```
NEO4J_URI=bolt://localhost:7687
NEO4J_USER=neo4j
NEO4J_PASSWORD=YOUR_PASSWORD
```
No `ANTHROPIC_API_KEY` is needed. `.env` is gitignored.

On Windows, make sure the file is named `.env` and not `.env.txt`. In File Explorer, turn on View → File name extensions to check.

### Step 5. Python environment and model

**macOS:**
```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
ollama pull qwen2.5:7b
```

**Windows (PowerShell):**
```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
ollama pull qwen2.5:7b
```
If PowerShell refuses to run `Activate.ps1`, run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once. You can also skip activating and call `.venv\Scripts\python.exe -m pip install -r requirements.txt` directly.

**Check it:** this should print `ok`, and the model should appear in the list:
```bash
python -c "import neo4j, fitz, pandas, ollama, numcodecs; print('ok')"
ollama list
```

### Step 6. Run the notebooks

Open the notebooks in **VS Code** or **Jupyter** (`jupyter notebook`, from `Project/`).

**Pick the `.venv` kernel.** In VS Code, click **Select Kernel → Python Environments → `.venv`**. If `.venv` isn't listed, press Ctrl/Cmd + Shift + P → **Python: Select Interpreter** → **Enter interpreter path**, and choose `Project/.venv/bin/python` (macOS) or `Project\.venv\Scripts\python.exe` (Windows). The notebooks use paths like `../data`, so they must run with `notebooks/` as the working directory. VS Code and Jupyter do this by default.

Run them **in this order**:

| # | Notebook | Time | What you should see |
|---|---|---|---|
| 02 | `02_load_ontology` | ~15 s | `OWL copy identical to original`, the n10s import result (`terminationStatus: 'OK'`), then `{'classes': 3453}`. "UnknownLabelWarning" notices on a first run are harmless |
| 04 | `04_papers_to_graph` | ~25 s | `33 papers, 1258 findings`, `140/689 distinct terms matched`, `{'about_edges': 508}` |
| 05 | `05_shots_to_graph` | ~15 s | `cached 40/40 shots` (no download needed), `40 shots, 31 flagged disrupted`, then the event counts |
| 06 | `06_queries` | ~5 s | Each of the 8 queries with its result, ending with `all 8 queries pass` |
| 07 | `07_assistant` | 2–5 min | Answers in plain English. Literature answers cite `"exact quote" (Author Year, p.N)` |
| 08 | `08_evaluation` | 2–5 min | `passed X/11`. **Expect 9 to 11.** The 7B model varies slightly between runs |

**Optional notebooks:**
- **01** (`01_paper_catalog`) and **03** (`03_extract_verify`) rebuild files that are already in the repo: the paper list, page text and verified findings. They're safe to run. Notebook 03 replays the 33 cached Claude replies and makes **no API calls**.
- **09** (`09_model_improvement`) is the harder 27-question evaluation. With the default `RESET = False`, it reuses the saved results in `data/model_improvement/runs.csv` and finishes in seconds. Setting `RESET = True` re-runs every variant, which takes **several hours**. If you want a fresh run, use `N_RUNS = 1` first.

**Running without opening Jupyter (optional):** from `Project/notebooks/`, run:
```bash
jupyter nbconvert --to notebook --execute 02_load_ontology.ipynb --output-dir ../run_outputs
```
Repeat for 04, 05, 06, 07 and 08. The executed copies go to `Project/run_outputs/`, and the original notebooks stay unchanged.

### Step 7. Look at the graph (optional)

In [http://localhost:7474](http://localhost:7474), this query shows a real shot linked to papers through a shared ontology concept:
```cypher
MATCH p1=(:Shot {shot_id:28765})-[:HAS_PHASE]->(:Phase)-[:HAS_EVENT]->(:Event {type:'Disruption'})-[:INSTANCE_OF]->(c:Class)
MATCH p2=(c)<-[:ABOUT]-(:Finding)<-[:HAS_FINDING]-(:Paper)
RETURN p1, p2 LIMIT 3
```
[Submissions.txt](Submissions.txt) has more queries. Avoid `MATCH (n) RETURN n`: the ontology alone is about 3,900 nodes.

---

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `ServiceUnavailable` / `Couldn't connect to localhost:7687` | Neo4j isn't running | Start Docker Desktop, then `docker start fusionkg`. Wait about 30 s |
| `AuthError` / `Unauthorized` | `.env` password differs from the one in `docker run` | Fix `.env`, or recreate the container: run `docker rm -f fusionkg`, then `docker volume rm fusionkg_data`, then step 3 |
| `There is no procedure with the name n10s...` | Plugins weren't installed (quoting) | `docker rm -f fusionkg`, then re-run step 3 with the command for your shell |
| `FileNotFoundError: ... .env` | `.env` is missing or misnamed | Put `.env` in `Project/`, not in `notebooks/`. On Windows, check it isn't `.env.txt` |
| `ModuleNotFoundError: neo4j` (or `ollama`, `fitz`) | The wrong Python kernel is selected | Select the `.venv` kernel (step 6) |
| `ConnectionError` to `localhost:11434` in 07/08 | Ollama isn't running | Open the Ollama app, or run `ollama serve` |
| `model "qwen2.5:7b" not found` | The model hasn't been downloaded | `ollama pull qwen2.5:7b` |
| First assistant answer takes about 1 minute | The model is loading into memory | Normal. Later answers take about 10–30 s |
| Clone fails with `Filename too long` (Windows) | Long paper file names | `git config --global core.longpaths true`, then clone again |
| Docker Desktop: "Virtual Machine Platform is not enabled" (Windows) | WSL 2 / virtualization is off | Step 1, Windows notes |
| `git status` shows `data/unmatched_terms.csv` changed after notebook 04 | Rows with tied counts are written in a different order | Harmless: same rows. `git checkout -- data/unmatched_terms.csv` |

## Clean up afterwards

```bash
docker rm -f fusionkg           # stop and remove the Neo4j container
docker volume rm fusionkg_data  # delete the graph data
ollama rm qwen2.5:7b            # free 4.7 GB
```
Then delete the `Project/.venv/` folder.
