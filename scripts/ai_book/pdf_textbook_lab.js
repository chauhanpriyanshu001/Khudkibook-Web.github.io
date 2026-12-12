/**
 * PDF Textbook Lab (local MVP)
 * - Extracts text from PDF
 * - Chunks by approximate pages/size
 * - Uses local Ollama/OpenCode-compatible callOllama from ollama_gen? no, implement simple call
 * - Generates simplified, reference-grounded textbook sections (no Mermaid)
 * - Writes draft HTML + manifest in data/ai_books_lab/<jobId>/
 *
 * Usage:
 *   node scripts/ai_book/pdf_textbook_lab.js --job <jobId> --pdf <path> --title "..." --subject "..." --lang english
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const DATA_ROOT = path.join(ROOT, 'data', 'ai_books_lab');

const OLLAMA_BASE = (process.env.OLLAMA_HOST || 'http://localhost:11434').replace(/\/$/, '');
const OLLAMA = `${OLLAMA_BASE}/api/generate`;
const MODEL = process.env.OLLAMA_MODEL || 'qwen2.5:7b';
const MAX_TOKENS = Math.max(500, Math.min(1000, parseInt(process.env.PDF_LAB_MAX_TOKENS || '700', 10) || 700));
const TARGET_WORDS = Math.max(200, Math.min(600, parseInt(process.env.PDF_LAB_TARGET_WORDS || '280', 10) || 280));

function arg(name, def = null) {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return def;
  return process.argv[i + 1] ?? def;
}
function ensureDir(p) { fs.mkdirSync(p, { recursive: true }); }
function readJson(p, def) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return def; } }
function writeJson(p, v) { ensureDir(path.dirname(p)); fs.writeFileSync(p, JSON.stringify(v, null, 2)); }
function esc(s='') { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function wordCount(html) { return String(html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean).length; }

async function pdfToPages(pdfPath) {
  const { PDFParse } = require(path.join(ROOT, 'node_modules', 'pdf-parse', 'dist', 'pdf-parse', 'cjs', 'index.cjs'));
  const buf = fs.readFileSync(pdfPath);
  const parser = new PDFParse({ data: buf });
  try {
    const res = await parser.getText();
    const text = String(res?.text || '').replace(/\r/g, '');
    // pdf-parse gives whole text; split by form-feed or approximate by length markers
    let pages = text.split(/\f+/).map(s => s.trim()).filter(Boolean);
    if (pages.length <= 1) {
      // fallback chunk by ~2500 chars on paragraph boundaries
      const paras = text.split(/\n{2,}/).map(p => p.trim()).filter(Boolean);
      pages = [];
      let cur = '';
      for (const p of paras) {
        if ((cur + '\n\n' + p).length > 2500 && cur) { pages.push(cur.trim()); cur = p; }
        else cur += (cur ? '\n\n' : '') + p;
      }
      if (cur.trim()) pages.push(cur.trim());
    }
    return pages.map((t, i) => ({ page: i + 1, text: t }));
  } finally { try { parser.destroy(); } catch {} }
}

function chunkPages(pages, maxChars = 4500) {
  const chunks = [];
  let cur = { from: 1, to: 1, text: '' };
  for (const p of pages) {
    const addition = `\n\n[Source Page ${p.page}]\n${p.text}`;
    if (cur.text && (cur.text.length + addition.length) > maxChars) {
      chunks.push(cur);
      cur = { from: p.page, to: p.page, text: addition.trim() };
    } else {
      if (!cur.text) cur.from = p.page;
      cur.to = p.page;
      cur.text += (cur.text ? '\n\n' : '') + addition.trim();
    }
  }
  if (cur.text) chunks.push(cur);
  return chunks;
}

async function callOllama(prompt, system, maxTokens=MAX_TOKENS) {
  const body = { model: MODEL, prompt, system, stream: true, options: { num_predict: maxTokens, temperature: 0.2 } };
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const bumpStall = () => { clearTimeout(stall); stall = setTimeout(() => controller.abort(), 10 * 60 * 1000); };
    let stall = setTimeout(() => controller.abort(), 10 * 60 * 1000);
    try {
      const res = await fetch(OLLAMA, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: controller.signal });
      if (!res.ok) throw new Error(`Ollama ${res.status}: ${await res.text().catch(()=> '')}`);
      let out = '', buf = '', errMsg = '';
      const decoder = new TextDecoder();
      for await (const part of res.body || []) {
        bumpStall();
        buf += decoder.decode(part, { stream: true });
        let nl;
        while ((nl = buf.indexOf('\n')) !== -1) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          let obj;
          try { obj = JSON.parse(line); } catch (_) { continue; }
          if (obj.error) errMsg += obj.error;
          if (obj.response) out += obj.response;
        }
      }
      if (buf.trim()) {
        try {
          const obj = JSON.parse(buf.trim());
          if (obj.error) errMsg += obj.error;
          if (obj.response) out += obj.response;
        } catch (_) {}
      }
      if (errMsg) throw new Error(errMsg);
      return out.trim();
    } catch (e) {
      const network = !e || e.name === 'TypeError' || e.name === 'AbortError' || e.name === 'TimeoutError';
      if (attempt === 1 || !network) throw e;
      await new Promise(resolve => setTimeout(resolve, 2000));
    } finally {
      clearTimeout(stall);
    }
  }
}

function buildPrompt(chunk, meta, idx, total) {
  return `Create a simplified textbook draft section from the SOURCE REFERENCE below.

Book title: ${meta.title}
Subject: ${meta.subject || meta.title}
Mode: ${meta.mode || 'full-book'}
Target chapter/unit: ${meta.chapter || 'All relevant syllabus units'}
Language: ${meta.language || 'Simple English'}
Section: ${idx + 1} of ${total}
Source pages: ${chunk.from}-${chunk.to}

SYLLABUS SCOPE (must follow):
${meta.syllabusContext || 'No syllabus provided.'}

LENGTH AND DEPTH:
- Write a substantial, complete section of about ${TARGET_WORDS} words. Do not stop early after a short summary.
- Use an <h2> main heading, 2-3 <h3> subheadings, and one focused paragraph under each subheading.
- For every key idea, explain what it means, why it matters, how it works, and where the source uses it.
- Add definitions, step-by-step explanations, and comparison tables only when the source supports them.
- Finish with a short recap in a <blockquote> before the source reference.

STRICT RULES:
- Use the source only as reference. Do NOT copy long sentences or paragraphs.
- Write in original, simple, easy-to-understand textbook language.
- Cover only what fits the syllabus scope and the target chapter/unit when provided.
- Keep facts faithful to source; if unclear, write "Needs review: ...".
- Do NOT invent facts, data, examples, or citations.
- No Mermaid diagrams. No flowchart code blocks.
- If a diagram/figure is helpful, add a block: <div class="diagram-placeholder"><strong>Diagram suggestion:</strong> ... (based on source pages ${chunk.from}-${chunk.to})</div>
- Use clean HTML fragment only: <h2>, <h3>, <p>, <ul>, <li>, <table>, <thead>, <tbody>, <tr>, <th>, <td>, <blockquote>.
- Do not mention these instructions or the word target in the output.
- End with <p class="source-ref">Source reference: pages ${chunk.from}-${chunk.to}</p>

SOURCE REFERENCE:
${chunk.text}`;
}

function buildExpandPrompt(chunk, meta, currentHtml) {
  const missing = Math.max(200, TARGET_WORDS - wordCount(currentHtml));
  return `Expand and improve this textbook section so it is a complete, detailed study note of about ${TARGET_WORDS} words.

Add roughly ${missing} more words of useful explanation grounded in the SOURCE REFERENCE below. Keep every existing accurate point, add missing depth, and return the full HTML fragment only — not a patch, not a list of changes.

Rules: original simple textbook language, no copied long passages, no invented facts, no Mermaid, clean HTML fragment only (<h2>, <h3>, <p>, <ul>, <li>, <table>, <thead>, <tbody>, <tr>, <th>, <td>, <blockquote>). Keep the final <p class="source-ref">Source reference: pages ${chunk.from}-${chunk.to}</p>.

Book: ${meta.title}
Subject: ${meta.subject || meta.title}
Chapter: ${meta.chapter || 'All relevant syllabus units'}
Language: ${meta.language || 'Simple English'}

CURRENT SECTION:
${currentHtml}

SOURCE REFERENCE (pages ${chunk.from}-${chunk.to}):
${chunk.text}`;
}

function wrapHtml(meta, sections, syllabusContext='') {
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${esc(meta.title)} - Draft Textbook</title>
<style>
body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;margin:0;background:#0b0f14;color:#e8edf2;line-height:1.65}
header{padding:28px 20px;border-bottom:1px solid #243041;background:#121926;position:sticky;top:0}
main{max-width:980px;margin:0 auto;padding:24px 20px 80px}
.card{background:#121926;border:1px solid #243041;border-radius:14px;padding:20px;margin:16px 0}
h1,h2,h3{line-height:1.3} h1{margin:0 0 6px;font-size:1.8rem} h2{margin-top:0;color:#ffb454}
.meta{color:#9fb0c3;font-size:.95rem}
.source-ref{font-size:.85rem;color:#9fb0c3;border-left:3px solid #ffb454;padding-left:10px;margin-top:14px}
.diagram-placeholder{margin:14px 0;padding:14px;border:1px dashed #ffb454;border-radius:10px;background:#1a1205;color:#ffe3b0}
table{width:100%;border-collapse:collapse;margin:12px 0} th,td{border:1px solid #304055;padding:8px;vertical-align:top} th{background:#182233}
blockquote{margin:12px 0;padding:10px 14px;border-left:4px solid #4db8ff;background:#101b28}
.warn{background:#2a1717;border:1px solid #5a3030;color:#ffd0d0;padding:12px 14px;border-radius:10px}
pre.ctx{white-space:pre-wrap;background:#101722;border:1px solid #243041;padding:12px;border-radius:10px;color:#bfd0e3;font-size:.82rem}
</style></head><body>
<header><h1>${esc(meta.title)}</h1><div class="meta">${esc(meta.mode||'full-book')} • ${esc(meta.subject || '')} ${meta.code?`• ${esc(meta.code)}`:''} ${meta.chapter?`• ${esc(meta.chapter)}`:''} • ${esc(meta.words||0)} words • Generated locally • ${esc(new Date(meta.generatedAt).toLocaleString())}</div></header>
<main>
<div class="warn"><strong>Draft / Review required.</strong> This is AI-simplified from reference PDF pages with syllabus scope. Verify facts, formulas, diagrams, and exam relevance before publishing. No Mermaid diagrams used.</div>
${syllabusContext?`<section class="card"><h2>Syllabus Scope Used</h2><pre class="ctx">${esc(syllabusContext)}</pre></section>`:''}
${sections.map((s,i)=>`<section class="card"><div class="meta">Section ${i+1} • Source pages ${s.from}-${s.to} • ${s.words||wordCount(s.html)} words</div>${s.html}</section>`).join('\n')}
</main></body></html>`;
}

function loadSyllabus(code) {
  if (!code) return null;
  const p = path.join(ROOT, 'data', 'ai_books', String(code), 'unitdef.json');
  return readJson(p, null);
}
function syllabusContext(def, chapter) {
  if (!def) return 'No syllabus provided. Use only the uploaded reference PDF.';
  const units = Array.isArray(def.units) ? def.units : [];
  let picked = units;
  if (chapter) {
    const q = String(chapter).toLowerCase();
    picked = units.filter(u => String(u.n)===q || String(u.title||'').toLowerCase().includes(q) || q.includes(String(u.title||'').toLowerCase()));
    if (!picked.length) picked = units;
  }
  const lines = picked.slice(0, 12).map(u => `- Unit ${u.n}: ${u.title}${u.topics?.length ? ` | Topics: ${u.topics.slice(0,8).join('; ')}` : ''}`);
  return `Subject: ${def.subject || def.code}\nSyllabus source: ${def.syllabusUrl || 'local unitdef'}\nRelevant syllabus scope:\n${lines.join('\n')}`;
}
function syllabusTopics(def, chapter) {
  if (!def) return [];
  const units = Array.isArray(def.units) ? def.units : [];
  let picked = units;
  if (chapter) {
    const q = String(chapter).toLowerCase();
    picked = units.filter(u => String(u.n) === q || String(u.title || '').toLowerCase().includes(q) || q.includes(String(u.title || '').toLowerCase()));
    if (!picked.length) picked = units;
  }
  const out = [];
  for (const u of picked.slice(0, 6)) {
    if (u.title) out.push(String(u.title));
    for (const t of (u.topics || []).slice(0, 3)) out.push(String(t));
  }
  return [...new Set(out)].filter(Boolean).slice(0, 8);
}
function enrichSection(html, topics) {
  if (/Generation failed|Needs review:/i.test(html)) return html;
  const headings = [...html.matchAll(/<h3[^>]*>([\s\S]*?)<\/h3>/gi)]
    .map(m => String(m[1]).replace(/<[^>]+>/g, '').trim())
    .filter(Boolean)
    .slice(0, 4);
  let extra = '';
  if (headings.length) {
    extra += `<h3>Key points to remember</h3><ul>${headings.map(h => `<li><strong>${esc(h)}:</strong> revise the definition, why it matters, and how the reference material uses it.</li>`).join('')}</ul>`;
  }
  if (topics.length) {
    extra += `<h3>Exam focus</h3><p>Give extra attention to ${topics.map(t => esc(t)).join(', ')}. For each topic, practise explaining the idea in simple words, stating where it applies, and connecting it back to the examples in the reference pages.</p>`;
  }
  if (!extra) return html;
  const marker = '<p class="source-ref">';
  const at = html.indexOf(marker);
  return at === -1 ? `${html}\n${extra}` : `${html.slice(0, at)}${extra}\n${html.slice(at)}`;
}

async function main() {
  const jobId = arg('job');
  const pdfPath = arg('pdf');
  const title = arg('title', 'Untitled Textbook Draft');
  const subject = arg('subject', '');
  const language = arg('lang', 'Simple English');
  const maxSections = parseInt(arg('max-sections', '0'), 10) || 0;
  const mode = arg('mode', 'full-book');
  const code = arg('code', '');
  const chapter = arg('chapter', '');
  if (!jobId || !pdfPath) throw new Error('--job and --pdf required');
  if (!fs.existsSync(pdfPath)) throw new Error('PDF not found: ' + pdfPath);

  const jobDir = path.join(DATA_ROOT, jobId);
  ensureDir(jobDir);
  const statusPath = path.join(jobDir, 'status.json');
  const writeStatus = (patch) => writeJson(statusPath, { ...(readJson(statusPath, {})), ...patch, updatedAt: new Date().toISOString() });

  const syllabus = loadSyllabus(code);
  writeStatus({ id: jobId, status: 'running', progress: 5, step: syllabus ? 'syllabus_loaded_extracting_pdf' : 'extracting_pdf', title, subject: subject || syllabus?.subject || '', language, pdfPath, mode, code, chapter, syllabusLoaded: !!syllabus });
  const pages = await pdfToPages(pdfPath);
  writeJson(path.join(jobDir, 'source-pages.json'), pages);
  let chunks = chunkPages(pages);
  if (mode === 'chapter' && !maxSections) chunks = chunks.slice(0, 8);
  if (maxSections > 0) chunks = chunks.slice(0, maxSections);
  writeStatus({ progress: 15, step: 'chunked', pages: pages.length, chunks: chunks.length });

  const sections = [];
  let totalWords = 0;
  const sylCtx = syllabusContext(syllabus, chapter);
  const topics = syllabusTopics(syllabus, chapter);
  const promptMeta = { title, subject: subject || syllabus?.subject || subject, language, mode, chapter, syllabusContext: sylCtx };
  writeJson(path.join(jobDir, 'syllabus-context.txt'), sylCtx);
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    writeStatus({ step: `generating_section_${i+1}_of_${chunks.length}`, progress: 15 + Math.round(((i) / Math.max(chunks.length,1)) * 75) });
    const prompt = buildPrompt(chunk, promptMeta, i, chunks.length);
    const system = 'You are an expert textbook editor and examiner. Write detailed, original, syllabus-aligned study notes in simple language, grounded only in the supplied source. Return one complete HTML fragment with substantial explanatory depth.';
    let html = '';
    try {
      html = await callOllama(prompt, system);
      if (wordCount(html) < Math.round(TARGET_WORDS * 0.5)) {
        writeStatus({ step: `expanding_section_${i+1}_of_${chunks.length}`, progress: 15 + Math.round(((i + 0.5) / Math.max(chunks.length,1)) * 75) });
        const expanded = await callOllama(buildExpandPrompt(chunk, promptMeta, html), system);
        if (wordCount(expanded) > wordCount(html)) html = expanded;
      }
    } catch (e) {
      html = `<h2>Section ${i+1} (Generation failed)</h2><p>Needs review: ${esc(e.message)}</p><p class="source-ref">Source reference: pages ${chunk.from}-${chunk.to}</p>`;
    }
    html = html.replace(/```html|```/g, '').trim();
    html = enrichSection(html, topics);
    const words = wordCount(html);
    totalWords += words;
    sections.push({ from: chunk.from, to: chunk.to, html, words });
    writeJson(path.join(jobDir, 'sections.json'), sections);
    writeStatus({ words: totalWords });
  }

  const meta = { id: jobId, title, subject: subject || syllabus?.subject || '', language, mode, code, chapter, generatedAt: new Date().toISOString(), pages: pages.length, chunks: chunks.length, words: totalWords, targetWords: TARGET_WORDS, maxTokens: MAX_TOKENS, model: MODEL, ollama: OLLAMA_BASE, syllabus: syllabus ? { code: syllabus.code, subject: syllabus.subject, units: (syllabus.units||[]).length, syllabusUrl: syllabus.syllabusUrl || null } : null };
  writeJson(path.join(jobDir, 'book.json'), { ...meta, sections, syllabusContext: sylCtx });
  const outHtml = wrapHtml(meta, sections, sylCtx);
  fs.writeFileSync(path.join(jobDir, 'draft.html'), outHtml);
  writeStatus({ status: 'done', progress: 100, step: 'done', outputHtml: `/api/ai/textbook-lab/jobs/${jobId}/draft.html`, pages: pages.length, chunks: chunks.length, words: totalWords });
  console.log(`✓ textbook lab draft: ${jobDir}`);
}

main().catch(err => {
  const jobId = arg('job');
  if (jobId) {
    try { writeJson(path.join(DATA_ROOT, jobId, 'status.json'), { id: jobId, status: 'error', error: err.message, updatedAt: new Date().toISOString() }); } catch {}
  }
  console.error(err);
  process.exit(1);
});
