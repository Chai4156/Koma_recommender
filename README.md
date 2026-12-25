# Koma

A manga, manhwa, and manhua recommender that turns a plain English craving into catalog-backed picks — without letting an AI invent titles.

![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB)
![FastAPI](https://img.shields.io/badge/FastAPI-Backend-009688)
![React 18](https://img.shields.io/badge/React-18-61DAFB)
![SQLite FTS5](https://img.shields.io/badge/SQLite-FTS5-003B57)
![CC BY-NC-SA 4.0](https://img.shields.io/badge/Data-CC%20BY--NC--SA%204.0-2EA44F)

<img width="1131" height="876" alt="image" src="https://github.com/user-attachments/assets/9d4dbef7-2f51-4453-96bb-658d9c73eaf8" />


**Live demo:** [komarec.netlify.app](https://komarec.netlify.app)

## The problem

I love stories, and finding the next good manga, manhwa, or manhua takes way more work than it should.

Most sites recycle whatever is already popular. Japanese manga and recent Korean manhwa dominate every feed, while many Korean manhwa, Chinese manhua, older completed runs, and niche picks get buried — or quietly axed because nobody talked about them while they ran.

So you end up on Reddit. Readers there actually have great taste when they reply, and skimming five threads can hand you two gems. Just as often, your post sits unanswered, gets a reply three days late, or gets brushed off with "just Google it" — which hands back generic lists unless you already search like a power user. Good recommenders exist; they just aren't waiting on call when you finish a series at 2 a.m.

Checkbox tag filters don't solve this either. Nobody thinks in database slugs; you think *"action manhwa with actual world building"*. Even then, you hit practical walls: the pick turns out to be a oneshot, has no official English release, is still releasing when you want something finished, or jumps straight into explicit 18+ scenes you never wanted.

More people should read real stories instead of recycled lists, so I built Koma to bridge that gap.

## What it does

Describe what you feel like reading (plus up to three series you liked), and Koma converts that into structured filters over 180,302 indexed works, returning 13 ranked picks with tag chips explaining each match — including visible `no <tag>` chips for excluded tropes. Switching filters runs straight on the database with zero extra AI calls.

- **Instant filters:** origin (`All`, `Manga`, `Manhwa`, `Manhua`), length (`oneshot`, `short series`, `series`), `Official English only`, `Completed only`, and opt-in suggestive / 18+ toggles.
- **Shareable snapshots (`/s/<id>`):** freeze any result set into a server-verified, 30-day link backed by Cloud Firestore — viewers see the exact shared cards, and can switch tabs/filters live with zero Gemini calls.
- **Community & Requests (`/community`, `/requests`):** optional anonymous reader lounge (random reader flairs + Tenor/GIPHY GIFs), creator changelog, and an upvotable feature/bug/rec-quality board.

**Real query & output** (run locally, `62 ms` DB time across `1,502` matching manhwa):

> **Prompt:** *"Manhwa with a unique, gritty art style and storytelling — something different from the usual mainstream"*  
> **Intent:** `must`: `dark_ambience` · `boosts`: `psychological`, `anti_hero`, `suspense`  
> **Top 5 (Manhwa filter):** **1.** PIGPEN *(completed, 8.1)* · **2.** Superior Day *(completed, 7.0)* · **3.** It's Mine *(completed, 7.5)* · **4.** The Crimson Lady *(completed, 7.3)* · **5.** Bastard *(completed, 8.5)*

Across all origins (`All`, `124 ms`), Japanese horror *Shiki* takes slot #5; flipping to `Manhwa` swaps it for *Bastard* in `62 ms` with zero extra AI calls.

## Screenshots
An example
<img width="1181" height="1067" alt="image" src="https://github.com/user-attachments/assets/8bbf795d-db13-40a0-adb9-d4c8885bdc73" />

## How it works

**The AI never names a title.** Gemini only turns your sentence into allowed tags, keywords, exclusions, and flags; SQLite does the searching and ranking, so Koma cannot hallucinate a series that doesn't exist.

```mermaid
flowchart LR
    Q["Prompt + seeds"] --> API["FastAPI"]
    API -->|"Hit"| Cache["Intent cache"]
    API -->|"Miss"| LLM["Gemini Flash/Lite"]
    LLM -->|"JSON tags"| Build["Query builder"]
    API -->|"Fallback"| Lex["Keywords"]
    Cache --> Build
    Lex --> Build
    Build --> DB["SQLite FTS5"]
    DB -->|"Top 200"| Rank["Reranker"]
    Rank --> Out["13 picks"]
```

**Data.** Built from [MangaBaka](https://mangabaka.org)'s 565,796-record dump across seven databases. Real metadata is messy: 258,805 rows are merged stubs (`306,991` live), 41% lack clean tags, 34% lack synopses, 116,774 (20.6%) lack *both*, and 48.8% have no rating. Keeping live manga (`149,257`), manhwa (`19,038`), and manhua (`12,007`) with searchable text — while dropping `pornographic` works — yields 180,302 series in [`backend/build_db.py`](backend/build_db.py) (an earlier safe+suggestive build on disk holds 152,863).

**Taxonomy.** Of 6,421 raw tags (`126` appear once), keeping those with 100+ records and stripping demographic clutter gives 1,698 canonical tags (`1,422` in the earlier build), weighted `core` > `defining` > `recurrent`. Unknown tags from the model are dropped.

**Search & ranking.** SQLite FTS5 (built-in full-text search) indexes tags and 60-word-median synopses via BM25 (scoring rare matches above common filler). Queries soften across three stages (strict `must` -> scored `OR` -> keywords), pre-fetching top candidates from FTS5 before joining `manga_metadata` on the fast path and using an FTS-only exact `COUNT(*)` when all filters live in flag tokens. A reranker then scores the top 200 candidates by BM25, tag overlap, format/status cues, filled ratings, and a small popularity nudge down to 13 picks. Missing exact tropes (such as `"two protagonists"` / `"dual protagonist"`) bridge to gender-neutral proxy tags (`alternating_pov`, `multiple_povs`, `partners`, `ensemble_cast`) and concrete synopsis keywords instead of inventing slugs.

**Filters, exclusions & seeds.** Toggling origin type, length (`oneshot`, `short series`, `series`), `Official English only`, `Completed only`, or suggestive/18+ filters hits `/refilter` via FTS5 flags and SQL predicates — zero AI calls. Exclusions (`no harem`, `no bl`/`non-bl`, `no overpowered`, `no weak leads`, etc.) apply as `NOT tags:"..."` and appear as rose `no <tag>` pills under `UNDERSTOOD AS`. Naming up to three "like X" titles resolves aliases (`title_aliases`), pulls defining tags, and drops the seed itself.

**Snapshots, reliability & automation.** `POST /share` freezes server-computed results (plus the parsed `base_intent` internally) in Cloud Firestore for 30 days under `/s/<id>`, while `POST /share/{id}/explore` lets viewers switch tabs and filters with zero Gemini calls. Single-flight request dedupe, bounded Gemini/SQLite concurrency gates, a SQLite query deadline (`DB_QUERY_TIMEOUT_S`), memory-bounded rate limiters, and `429`/`503` responses with `Retry-After` protect the server under traffic spikes. [`.github/workflows/refresh-catalog.yml`](.github/workflows/refresh-catalog.yml) rebuilds the catalog from MangaBaka's v1 dump and deploys Cloud Run every 3 weeks (or on manual dispatch) via keyless GCP Workload Identity Federation.

## What I learned

- **Keep AI out of title naming.** Asking an LLM for titles directly hallucinated series names and mixed anime with manga. Restricting it to JSON filter extraction ended hallucinations — and showed that even at `temperature=0`, live Gemini runs matched `must` tags only 58.3% of the time across 24 queries, making intent caching essential.
- **Measure startup latency first.** Early calls dragged on Gemini's interactions client. `latency_probe.py` exposed `store=True` persistence overhead; switching to stateless `models.generate_content` fixed it.
- **Separate intent from SQL filters.** Caching `intent_id` in `state_v1.sqlite` makes filter switches run in milliseconds instead of waiting seconds and burning quota per click.
- **Spread load across models.** `ModelLoadBalancer` balances RPM/RPD across five Gemini Flash/Lite tiers, fires a hedged retry after `3.5 s`, cools down `429`/`503`/`404` failures, and falls back to keyword search offline.
- **Embeddings didn't fix trope search.** Testing local CPU sentence embeddings (`BAAI/bge-small-en-v1.5`) on 7,141 docs (`test_dense_embedding_diagnostic.py`) put just 1 of 12 relevant Reddit picks in the catalog top 200 — blurbs narrate plot events while readers ask for meta-tropes.
- **Enforce adult gates server-side.** `backend/build_db.py` drops `pornographic` works (`0` indexed), and SQL defaults hide `suggestive`/`erotica` unless unlocked via explicit opt-in, an 18+ modal, and cover blur.

## How I tested it

Early self-curated evaluations — not formal benchmarks:

- **Tests & build:** 21 `pytest` tests in [`backend/test_api.py`](backend/test_api.py) cover safety locks, rating combinations, caching, `/refilter`, aliases, quota fallback, rate limits, failover, community comments, updates/GIFs, negative exclusions, raw MangaBaka rebuilds, feature requests, shareable snapshots, backpressure/`503`, dual-protagonist proxy routing, `completed_only`, and decoupled FTS5 fetch parity (earlier 11-test baseline passed in `1.17 s`); Vite + TypeScript builds clean.
- **24 Reddit requests (`eval_graded_baselines.py`):** Across 23 non-explicit queries graded 0–3 (`>= 2` = relevant) by a unified LLM judge, expanding candidates to 200 with reranking moved strict Precision@5 from **38.3% -> 60.0%** (enforcing manga/manhwa format) and **66.1% -> 74.8%** (story only) — vs **10.4% / 23.5%** for popularity sorting and **7.0% / 20.0%** for rating sorting. (Earlier human grading across 308 pairs averaged `1.05–1.16 / 3`.)
- **12 held-out queries (`eval_held_out_queries.py`):** Judged at **58.3% P@5** (with format) and **73.3%** (story only), vs **1.7% / 3.3%** for popularity sorting.
- **Exact-title smoke checks:** Reproducing the 8-query `golden_test.py` check hits **25% Recall@10**; Hit@10 on 12 Reddit threads (`manhwa_rec_eval.json`) is **1/12 (8.3%)**. Auditing those 37 Reddit commenter recs showed why: only **32.4% (12/37)** actually matched every constraint the poster asked for.
- **Speed:** Warm DB search + rerank measured **36–62 ms** for focused queries (`3.8–103 ms` in `exploratory.ipynb` raw checks); cached queries and `/refilter` use `0 ms` of model time.

**Weaknesses:** Broad vibe requests (*"something good"*) slip toward generic picks, and art-style prompts can only map to mood tags (`dark_ambience`) rather than visual line art. Relationship-direction prompts (*"popular girl falls for quiet loner first"*) stay brittle when gender-neutral tags (`unpopular_protagonist`) let reverse dynamics into top results. Roughly 41% of raw records lack tags, hiding valid series unless synopses catch them.

## Run it yourself

Requires Python 3.12+, Node.js 18+, and optionally a free [Google AI Studio](https://aistudio.google.com/) key (never commit keys; keyword fallback works offline).

```bash
git clone https://github.com/Chai4156/Koma_recommender.git && cd Koma_recommender
python -m venv .venv && source .venv/bin/activate
pip install -r backend/requirements.txt
export GEMINI_API_KEY="your-gemini-api-key"

# Build catalog from a raw MangaBaka v1 dump (or pass legacy series_slim.jsonl / series_avail.jsonl)
python backend/build_db.py --raw /path/to/mangabaka_dump.jsonl --db backend/catalog_v1.sqlite --taxonomy backend/taxonomy_v1.json
export CORS_ORIGINS="http://localhost:5173,http://127.0.0.1:5173"
uvicorn backend.api:app --host 0.0.0.0 --port 8000 --reload
```

Frontend (`http://localhost:5173`) — or set `VITE_MOCK=1` in `frontend/.env` to preview without building the 260 MB database:

```bash
cd frontend && cp .env.example .env && npm install && npm run dev
```

Tests: `.venv/bin/python -m pytest backend/test_api.py -v` and `cd frontend && npm run build`.

## Tech stack

| Layer | Tools |
|:------|:------|
| Backend | Python 3.12, FastAPI, Pydantic v2, SQLite FTS5 + BM25, `google-genai`, `uvicorn` |
| Frontend | React 18, TypeScript, Vite 5, Tailwind CSS 3 |
| AI routing | Gemini Flash/Lite (`ModelLoadBalancer`, `3.5 s` hedging, single-flight dedupe, lexical fallback) |
| Persistence | Local SQLite (`state_v1.sqlite` cache/quota/feedback) + Cloud Firestore (comments, updates, requests, 30-day snapshots) |
| Hosting & CI | Netlify (frontend), Google Cloud Run (Dockerized API), GitHub Actions (3-week catalog rebuild via OIDC) |
| Metadata | [MangaBaka](https://mangabaka.org) open dump (`180,302` works, `1,698` tags) |

## What's next

- Use stored `/feedback` votes and notes to tune reranking weights.
- Add gentle format diversity on the `All` tab and de-rank duplicates/one-shots/sequels.
- Clean tag synonyms (`suggest_synonyms.py`) and grow a multi-rater eval set.
- Add persistent reading lists so returning readers aren't re-typing favorites.

**Data & attribution:** Metadata comes from **[MangaBaka](https://mangabaka.org)** ([CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)), cross-referencing [MangaUpdates](https://www.mangaupdates.com), [AniList](https://anilist.co), [MyAnimeList](https://myanimelist.net), [Anime-Planet](https://www.anime-planet.com), [Kitsu](https://kitsu.app), [Shikimori](https://shikimori.one), and [Anime News Network](https://www.animenewsnetwork.com). Koma is non-commercial and hosts metadata only — no chapters or scans.

---

<div align="center">
  <sub>Designed by Chai · More time to read, less to search.</sub>
</div>
