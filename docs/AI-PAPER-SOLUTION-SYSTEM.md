# KhudKibook AI Paper Solution System

Status: **Implemented** (admin pipeline + separate web reader + offline PDF). Companion to `AI-BOOK-SYSTEM.md`.

Goal: turn the real GTU previous-year question papers already in `data/site_db.json` (64k+ `paper` materials) into accurate, well-formatted model solutions. Generated HTML is published on the website under `/papers/<code>/<paper>.html` and listed in the separate **Paper Solutions** tab at `/paper-solutions.html`; the PDF stays available for offline app reading.

## Flow

```
Admin AI Corner → POST /api/ai/jobs {type:'papersolution', code, paper, link, label, year}
        ↓  single-worker queue (data/ai_jobs.json, SSE progress)
scripts/ai_book/run_paper.js
  1 parse     parse_paper.js          download real PDF → paper.txt → paperdef.json
  2 generate  generate_solution.js    one accuracy-checked answer per question
   3 build     build_solution_page.js  private paper.html/.json + public HTML + Paper Solutions index
  4 pdf       build_app_solution_pdf.js -> unlinked static PDF (app-only)
  5 patch     site_db.json            add type:"solution" material with asset: link
  6 rebuild   scripts/generate.js     public site + private app_solutions.json
  7 sync      scripts/sync_to_app.js  app catalog with solution assets
  8 manifest  solutions.json          per-subject list of app-only solutions
```

## Why this is more accurate than the book flow

- **Real questions, not invented ones.** The exact paper text is extracted with `pdf-parse` and split into question/subpart blocks with marks and CO/BLO tags. `paperdef.json` is deliberately editable: if a PDF reflows badly, fix the questions before generation and every later step uses the corrected file.
- **Mark-aware answers.** The system prompt ties answer depth to the printed marks (3 marks = three short points; 4 marks = four points or a small table; 7 marks = short definition + six clear points; 8+ = full worked solution). Numerical questions must show Given → Formula → Substitution → Calculation → Final answer with units.
- **Simple English.** All paper solutions are written in short, diploma-level English sentences. Prompt version is `paper-solution-v4-2026-11-28-simple-english-or`.
- **Syllabus-grounded context.** Every prompt includes the subject, branch/semester, official syllabus link, the most question-relevant units/topics/learning outcomes from `data/syllabus_content.json`, and available `data/ai_books/<code>/` notes.
- **Item and OR completeness.** "Seven out of ten" / "three out of four" questions require an answer for every printed item. Every OR alternative is added to `paperdef.json` as its own `-OR` question and solved; the prompt also enforces explicit OR labelling.
- **Validation pass.** Each answer is checked for minimum length scaled by marks, and for evasive/refusal phrases; weak answers are re-requested once with a stricter prompt. Raw LaTeX is converted to readable text and broken Mermaid fences are repaired.
- **Resumable cache.** `solution-state.json` caches each question with its own prompt version key; retries and regenerations only redo what changed. `--force` regenerates all answers while keeping your edited `paperdef.json`; `--reparse` re-downloads and reparses the PDF.
- **Lower temperature** (0.25, 0.15 on retry) keeps answers close to the examiner style instead of drifting into creative content.
- **Optional second-pass audit:** set `PAPER_SOLUTION_VERIFY=1` to have the model audit each draft for omitted items, wrong facts/units and invented data, and return a corrected answer. This roughly doubles generation time but is recommended for high-stakes papers.

## Files

| Path | Purpose |
|---|---|
| `scripts/ai_book/parse_paper.js` | find papers in site_db, stable `paperId`, PDF download + text cache, question parser, `paperdef.json`. Also exports `listPapers(code)` used by the API. |
| `scripts/ai_book/generate_solution.js` | accuracy-focused system prompt with subject/syllabus context, per-question streaming generation (Ollama or OpenCode), validation, cache, `solutions.md`. |
| `scripts/ai_book/build_solution_page.js` | Markdown → private formatted HTML + JSON sidecar, then `--publish` copies it to `public/papers/<code>/<paper>.html` and rebuilds `/paper-solutions.html`. |
| `scripts/ai_book/build_app_solution_pdf.js` | renders the private HTML into `public/papers/<code>/<paperId>.pdf` using WeasyPrint. |
| `scripts/ai_book/run_paper.js` | chained executor: parse → generate → build → pdf → patch → rebuild → sync → manifest. |
| `scripts/server.js` | `papersolution` job type, `GET /api/ai/papers/:code`, `POST /api/ai/papers/:code/review` (rebuilds page/PDF/catalog). |
| `admin-panel/ai.html` | "Paper Solutions" panel: open from catalog, load papers by code, see live job status, Generate/Generate missing, view PDF, Mark verified. |
| `scripts/generate.js` | keeps solutions out of `public/main.json` and writes private `data/app_solutions.json`. |
| `data/ai_papers/<code>/<paperId>/` | `paper.txt`, `paperdef.json`, `solution-<id>.md`, `solution-state.json`, `solutions.md`, `paper.html`, `paper.json`. |
| `public/papers/<code>/<paperId>.pdf` | static PDF served by Firebase Hosting for app download. |
| `public/papers/<code>/<paperId>.html` | published web reader for the generated solution. |
| `public/paper-solutions.html` | separate Paper Solutions tab/index, generated from published solutions. |

## Output page features

- Question-by-question cards with number, marks and any CO/BLO tags printed in the paper.
- Sticky question TOC with previous/next question navigation, original-paper link and subject link in the private HTML source; the PDF is generated from it for offline reading.
- Public-facing branding is neutral: **Model Solution** until a reviewer approves it, then **Verified Solution**. Internal `ai:true` metadata is kept for admin/audit only.
- Print stylesheet: single column, `break-inside: avoid` per answer, KHUDKIBOOK diagonal watermark, `@page` margins.
- Markdown tables, numbered steps, bold key terms, Mermaid diagrams (only when the question needs one). Diagrams are rendered to inline SVG at build time with `@mermaid-js/mermaid-cli` and the local Chrome install, so they work in the web reader and in the offline PDF without client-side JS.
- Bilingual GTU papers are parsed in **English only** (“English version is authentic”); Gujarati lines and standalone mark-number lines are removed from question text.
- Papers with numbered MCQs plus lettered subparts are split item-by-item (`Q1-1 … Q1-14`, `Q2A`, `Q2B`, `Q2C`) so no printed option or subpart is silently dropped. Re-parse with `--reparse --force` after changing the parser; `paperdef.json` is still the editable source of truth.
- Marks are recovered from standalone number lines (`03`, `04`, `07`) while page numbers are ignored, so the hero shows the real total instead of `0 marks`.
- Generator prompt and final cleanup enforce English-only answers; Gujarati script triggers a retry and is stripped before publishing.
- Short study-use note with **Report an error → /contact.html**; no “AI-generated” wording in the app PDF.
- JSON sidecar (`paper.json`) with question text + answer HTML for the pipeline, plus `reviewed` / `reviewedBy` fields.

## Admin usage

1. Open `/admin/ai.html` → **AI Corner**.
2. Use **Paper Solutions**: enter a subject code (e.g. `3316301`) → **Load papers**.
3. Click **Solve with AI** on a paper. Progress and live logs stream in the Jobs pane (same queue as books — one job at a time).
4. For quality control, edit `data/ai_papers/<code>/<paperId>/paperdef.json` after parsing if needed, then re-run with **Regenerate** (or `--force`).
5. The generated HTML is published as `/papers/<code>/<paperId>.html`, linked from `/paper-solutions.html` and from a separate **Paper Solution** button on matching subject pages. The PDF appears as a **Solutions** tab in the Flutter app.
6. After manually checking the answers, click **Mark verified** in the Paper Solutions panel (or `POST /api/ai/papers/:code/review`) to show the **Verified Solution** badge and rebuild the private page, PDF and app catalog. Use **Unverify** to remove it. Only mark a paper verified after a real review.

## CLI

```bash
node scripts/ai_book/run_paper.js --code 3316301 --paper <paperId>
node scripts/ai_book/parse_paper.js --code 3316301 --paper <paperId> --force     # re-download + reparse questions
node scripts/ai_book/parse_paper.js --code 3316301 --paper <paperId> --force --from-cache  # reparse cached paper.txt
node scripts/ai_book/run_paper.js --code 3316301 --paper <paperId> --reparse     # same via orchestrator
node scripts/ai_book/run_paper.js --code 3316301 --paper <paperId> --force       # regenerate answers, keep edited questions
node scripts/ai_book/generate_solution.js --code 3316301 --paper <paperId> --questions 1,2A
node scripts/ai_book/build_solution_page.js --code 3316301 --paper <paperId>
node scripts/ai_book/build_app_solution_pdf.js --code 3316301 --paper <paperId>
node scripts/ai_book/run_paper.js --code 3316301 --paper <paperId> --steps build,pdf,patch,sync,manifest --dry-run
```

## Web reader and online download

- `build_solution_page.js --publish` writes private sources under `data/ai_papers/<code>/<paperId>/paper.html` and `paper.json`, copies the HTML to `public/papers/<code>/<paperId>.html`, and rebuilds `public/paper-solutions.html`.
- `build_app_solution_pdf.js` renders the private HTML into `public/papers/<code>/<paperId>.pdf` using WeasyPrint. It is hosted online, not bundled with the app, so app size is unchanged.
- `run_paper.js` patches `site_db.json` with PDF links of the form `https://khudkibook.in/papers/<code>/<paperId>.pdf?v=2`. `scripts/generate.js` rewrites those links to the published HTML on public subject pages and keeps PDFs out of public `main.json`.
- Firebase sends `X-Robots-Tag: noindex` for solution PDFs; the HTML reader pages are public and listed in the Paper Solutions index.
- `scripts/sync_to_app.js` injects `data/app_solutions.json` into `khudkibook/assets/catalog/main.json` and also writes `overrides.json`, so app catalogs downloaded from production still receive the solution entries.
- Flutter parses `solutions` in `lib/services/material_service.dart`, shows a **Solutions** tab in `subject_detail_screen.dart`, and `BookDetailScreen` uses the normal `DownloadController` to cache the PDF offline.
- For local app testing, run with `--dart-define=KHUDKIBOOK_API_BASE=http://<your-machine-ip>:3001`; solution link paths are rewritten to that base while the catalog still comes from production.
- `catalog_store.dart` `formatVersion` is bumped to `9`, so old cached catalogs with `asset:` solution URLs are discarded.

## Backend / models

Reuses the book pipeline configuration in `data/server-config.json`: Local (`qwen2.5:7b` for books, `qwen2.5:3b` for paper solutions) or Race GPU Ollama host, plus `OPENCODE_MODEL` override when set. Every backend now has `paperModel` and `paperMaxTokens` (default `900`) so new jobs keep the simple, mark-sized output. The local paper model, max tokens and Race connection can be saved/tested directly in `/admin/ai.html` → Settings. The default backend is `local` so this quality profile works without the pod; switch to Race only when the tunnel is live. For a cloud RTX 3090, run `bash scripts/ai_book/race_connect.sh '<race-ssh-command>' [tunnel-port]` on the machine that runs `scripts/server.js`; it installs Ollama on the pod, pulls `qwen2.5:14b` + `aya-expanse:8b`, and opens a local tunnel (default `http://127.0.0.1:11434`). If local Ollama already owns 11434, use a free port, e.g. `bash scripts/ai_book/race_connect.sh '<race-ssh-command>' 11435`, and set the Race host to that same port. Keep the tunnel running while jobs are queued. All generated files (`data/ai_papers/`, public HTML/PDF, site_db, app catalog) are written on the local machine; only Ollama and its model cache live on the disposable pod.

## Known limits

- PDF text extraction quality varies; always inspect `paperdef.json` for a new paper type before a large run. Marks may be missing on some papers — the prompt then writes a concise complete answer.
- Gujarati translation of solutions is not part of v1 (the book pipeline already has `translate_gu.js` if added later).
- `build_app_solution_pdf.js` requires Python `weasyprint` on the machine that prepares app assets; the generated PDF itself has no runtime dependency.
- Generation is CPU-bound on local Ollama; one paper at a time. A 14-question paper takes roughly the same order of time as one book unit.
