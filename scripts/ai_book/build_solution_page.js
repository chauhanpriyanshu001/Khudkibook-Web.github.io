/**
 * Renders a GTU paper solution as a clean, print-ready HTML reader page
 * plus a JSON sidecar for the app/WebView.
 *
 * Usage:
 *   node scripts/ai_book/build_solution_page.js --code 3316301 --paper <paperId>
 *
 * Reads:  data/ai_papers/<code>/<paperId>/paperdef.json
 *         data/ai_papers/<code>/<paperId>/solution-<id>.md
 * Writes: data/ai_papers/<code>/<paperId>/paper.html
 *         data/ai_papers/<code>/<paperId>/paper.json
 * With --publish, also writes public/papers/<code>/<paperId>.html and
 * rebuilds the Paper Solutions index at public/paper-solutions.html.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { repairSource } = require('./mermaid_fix');
const { cleanUrl } = require('../lib/seo');

const ROOT = path.join(__dirname, '..', '..');
const SITE_URL = 'https://khudkibook.in';
const GTU_PAPER_REPOSITORY_URL = 'https://www.gtu.ac.in/student-corner/examination/question-paper-repository';
const PDF_CACHE_VERSION = '9';
const DATA_ROOT = path.join(ROOT, 'data', 'ai_papers');

function publishedCourseCodes() {
  try {
    const db = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'site_db.json'), 'utf8'));
    const domains = Array.isArray(db.config && db.config.publishedDomains)
      ? new Set(db.config.publishedDomains.map(String))
      : null;
    if (!domains) return null;
    const codes = new Set();
    for (const university of db.universities || []) {
      for (const domain of university.domains || []) {
        if (!domains.has(String(domain.id))) continue;
        for (const branch of domain.branches || []) {
          for (const semester of branch.semesters || []) {
            for (const subject of semester.subjects || []) {
              if (subject.code) codes.add(String(subject.code));
            }
          }
        }
      }
    }
    return codes;
  } catch (_) {
    return null;
  }
}

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

let mermaidBin;
function renderMermaidSvg(src) {
  if (mermaidBin === undefined) {
    const local = path.join(ROOT, 'node_modules', '.bin', process.platform === 'win32' ? 'mmdc.cmd' : 'mmdc');
    mermaidBin = fs.existsSync(local) ? local : null;
  }
  if (!mermaidBin) return null;
  const chrome = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ].filter(Boolean).find(p => fs.existsSync(p));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-mmd-'));
  const input = path.join(tmp, 'diagram.mmd');
  const output = path.join(tmp, 'diagram.svg');
  const config = path.join(tmp, 'puppeteer.json');
  const mermaidConfig = path.join(tmp, 'mermaid.json');
  fs.writeFileSync(input, src);
  fs.writeFileSync(mermaidConfig, JSON.stringify({ htmlLabels: false, theme: 'default' }));
  fs.writeFileSync(config, JSON.stringify({
    args: ['--no-sandbox', '--disable-gpu'],
    ...(chrome ? { executablePath: chrome } : {})
  }));
  const r = spawnSync(mermaidBin, ['-i', input, '-o', output, '-c', mermaidConfig, '-p', config], { encoding: 'utf8', timeout: 120000 });
  let svg = null;
  if (r.status === 0 && fs.existsSync(output)) {
    svg = fs.readFileSync(output, 'utf8')
      .replace(/<\?xml[^>]*\?>/g, '')
      .replace(/<!DOCTYPE[^>]*>/g, '')
      .replace(/<svg\b/, '<svg class="mermaid-svg"')
      .trim();
  } else {
    console.warn(`   ! Mermaid render failed: ${(r.stderr || r.error || 'unknown error').toString().trim().slice(0, 300)}`);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  return svg;
}

function inlineMd(t) {
  return String(t || '')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>')
    .trim();
}

function markdownToHtml(md) {
  const lines = String(md || '').split(/\r?\n/);
  const out = [];
  let inUl = false, inOl = false, inTable = false, inCode = false, codeBuf = [], codeLang = '';
  const closeLists = () => {
    if (inUl) { out.push('</ul>'); inUl = false; }
    if (inOl) { out.push('</ol>'); inOl = false; }
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) { closeLists(); if (inTable) { out.push('</table>'); inTable = false; } continue; }
    if (line.startsWith('```')) {
      closeLists();
      const lang = line.trim().replace(/^```/, '');
      if (inCode) {
        if (codeLang === 'mermaid') {
          const src = repairSource(codeBuf.join('\n'));
          const svg = renderMermaidSvg(src);
          const source = `<details><summary>Diagram source</summary><pre>${esc(src)}</pre></details>`;
          out.push(svg
            ? `<div class="diagram">${svg}${source}</div>`
            : `<div class="diagram"><div class="mermaid">${esc(src)}</div>${source}</div>`);
        } else if (codeBuf.length) out.push(`<pre><code>${esc(codeBuf.join('\n'))}</code></pre>`);
        codeBuf = []; inCode = false; codeLang = '';
      } else { inCode = true; codeLang = lang; }
      continue;
    }
    if (inCode) { codeBuf.push(line); continue; }

    const h = line.match(/^(#{2,5})\s+(.*)$/);
    if (h) {
      closeLists();
      const level = Math.min(5, h[1].length + 1);
      out.push(`<h${level}>${inlineMd(h[2].trim())}</h${level}>`);
      continue;
    }
    const sep = /^\s*\|?[\s:|-]+\|?\s*$/.test(line) && line.includes('-') && line.includes('|');
    if (inTable && sep) continue;
    if (line.trim().startsWith('|') && line.trim().endsWith('|')) {
      closeLists();
      const cells = line.trim().replace(/^\||\|$/g, '').split('|');
      if (!inTable) {
        out.push('<div class="table-wrap"><table><thead><tr>' + cells.map(c => `<th>${inlineMd(c)}</th>`).join('') + '</tr></thead><tbody>');
        if (i + 1 < lines.length && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1])) i++;
        inTable = true;
      } else {
        out.push('<tr>' + cells.map(c => `<td>${inlineMd(c)}</td>`).join('') + '</tr>');
      }
      continue;
    }
    if (inTable) { out.push('</tbody></table></div>'); inTable = false; }
    if (/^(-{3,}|\*{3,})$/.test(line.trim())) { closeLists(); out.push('<hr />'); continue; }
    if (line.trimStart().startsWith('>')) {
      closeLists();
      const bq = [];
      while (i < lines.length && lines[i].trimStart().startsWith('>')) { bq.push(lines[i].replace(/^\s*>\s?/, '')); i++; }
      i--;
      out.push(`<blockquote>${bq.map(inlineMd).join('<br />')}</blockquote>`);
      continue;
    }
    const ul = line.match(/^\s*[-•]\s+(.*)$/);
    if (ul) { if (!inUl) { closeLists(); out.push('<ul>'); inUl = true; } out.push(`<li>${inlineMd(ul[1])}</li>`); continue; }
    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (ol) { if (!inOl) { closeLists(); out.push('<ol>'); inOl = true; } out.push(`<li>${inlineMd(ol[1])}</li>`); continue; }
    closeLists();
    out.push(`<p>${inlineMd(line)}</p>`);
  }
  closeLists();
  if (inTable) out.push('</tbody></table></div>');
  if (inCode) out.push(`<pre><code>${esc(codeBuf.join('\n'))}</code></pre>`);
  return out.join('\n');
}

function page(def, items, published = false) {
  const reviewed = def.reviewed === true;
  // AI-assisted model solutions can be indexed once the publisher marks them
  // reviewed. Keep the review status in the sidecar and page metadata aligned.
  const title = `${def.subject} — ${def.label} (${def.code}) Solved Paper | KhudKibook`;
  const total = def.totalMarks || items.reduce((t, x) => t + (x.marks || 0), 0);
  const toc = items.map(x => `<a href="#q${esc(x.q.id)}"><span>Q${esc(x.q.id)}</span><em>${x.q.marks ? x.q.marks + ' marks' : '—'}</em></a>`).join('');
  const cards = items.map((x, i) => `
        <article class="qcard" id="q${esc(x.q.id)}">
          <div class="qhead">
            <span class="qnum">Q${esc(x.q.id)}</span>
            ${x.q.marks ? `<span class="qmarks">${x.q.marks} Marks</span>` : ''}
            ${(x.q.tags || []).map(t => `<span class="qtag">${esc(t)}</span>`).join('')}
            <span class="qnav noprint">
              ${i > 0 ? `<a href="#q${esc(items[i - 1].q.id)}" title="Previous question" aria-label="Previous question"><i class="fas fa-chevron-up" aria-hidden="true"></i></a>` : ''}
              ${i < items.length - 1 ? `<a href="#q${esc(items[i + 1].q.id)}" title="Next question" aria-label="Next question"><i class="fas fa-chevron-down" aria-hidden="true"></i></a>` : ''}
            </span>
            <button class="noprint top-link" onclick="window.scrollTo({top:0,behavior:'smooth'})" title="Back to top" aria-label="Back to top"><i class="fas fa-arrow-up" aria-hidden="true"></i></button>
          </div>
          <div class="qbody">
            <div class="qtext"><span class="qlabel">Question</span>${esc(x.q.text)}</div>
            <div class="answer">${x.html}</div>
          </div>
        </article>`).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)}</title>
<meta name="description" content="Step-by-step solved answers for ${esc(def.subject)} ${esc(def.label)} (${esc(def.code)}) GTU question paper, with marks-wise presentation and printable format." />
<meta name="robots" content="${reviewed ? 'index, follow, max-image-preview:large, max-snippet:-1' : 'noindex, follow'}" />
<meta name="theme-color" content="#CD5D33" />
<meta property="og:type" content="article" />
<meta property="og:site_name" content="Khudkibook" />
<meta property="og:locale" content="en_IN" />
<meta property="og:title" content="${esc(title)}" />
<meta property="og:description" content="Step-by-step solved answers for ${esc(def.subject)} ${esc(def.label)} (${esc(def.code)}) GTU question paper." />
<meta property="og:url" content="${SITE_URL}/papers/${def.code}/${def.paperId}" />
<meta name="twitter:card" content="summary" />
<link rel="canonical" href="${SITE_URL}/papers/${def.code}/${def.paperId}" />
<link rel="icon" type="image/svg+xml" href="/assets/brand/favicon.svg?v=2" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Outfit:wght@500;600;700;800&display=swap" rel="stylesheet" />
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.0.0/css/all.min.css" />
<link rel="stylesheet" href="/be619.css?v=20261202-nav" />
<link rel="stylesheet" href="/cd651.css?v=20261202-nav" />
<script type="application/ld+json">${JSON.stringify([
    {
      '@context': 'https://schema.org', '@type': 'Article', headline: `${def.subject} — ${def.label} Solved Paper`,
      author: { '@type': 'Organization', name: 'KhudKibook' }, publisher: { '@type': 'Organization', name: 'KhudKibook' },
      keywords: `${def.subject}, GTU, ${def.label}, solved paper, question paper solution`,
      datePublished: def.solvedAt || new Date().toISOString(), dateModified: def.reviewedAt || def.solvedAt || new Date().toISOString(),
      mainEntityOfPage: `${SITE_URL}/papers/${def.code}/${def.paperId}`
    },
    {
      '@context': 'https://schema.org', '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL },
        { '@type': 'ListItem', position: 2, name: 'Paper Solutions', item: `${SITE_URL}/paper-solutions` },
        { '@type': 'ListItem', position: 3, name: `${def.subject} — ${def.label}` }
      ]
    }
  ]).replace(/</g, '\\u003c')}</script>
<style>
:root{--bg:#0e1015;--card:#161a22;--ink:#e9edf5;--muted:#9aa3b2;--line:#2a2f3b;--accent:#ff9d00;--good:#69f0ae;--warn:#ffb86b}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font-family:'Outfit',system-ui,-apple-system,Segoe UI,Roboto,sans-serif;line-height:1.65}
.shell{max-width:1120px;margin:0 auto;padding:22px 18px 70px}
.topbar{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:12px}
.crumbs{font-size:.78rem;color:var(--muted);margin-bottom:16px}
.crumbs a{color:var(--muted);text-decoration:none}
.crumbs a:hover{color:var(--accent)}
.crumbs span[aria-current]{color:var(--ink)}
.brand{font-weight:800;letter-spacing:.04em;color:var(--accent);text-decoration:none;font-size:1.05rem}
.topbar .spacer{flex:1}
.btn{cursor:pointer;border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:9px;padding:8px 14px;font-size:.82rem;font-weight:600;text-decoration:none;display:inline-flex;gap:7px;align-items:center}
.btn:hover{border-color:var(--accent);color:var(--accent)}
.btn.primary{background:var(--accent);color:#14100a;border-color:var(--accent)}
.hero{background:linear-gradient(135deg,rgba(255,157,0,.14),rgba(124,77,255,.1));border:1px solid var(--line);border-radius:18px;padding:26px 28px;margin-bottom:18px}
.hero h1{margin:4px 0 8px;font-size:1.85rem;line-height:1.25}
.hero .meta{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}
.pill{font-size:.72rem;font-weight:700;padding:4px 11px;border-radius:999px;border:1px solid var(--line);color:var(--muted)}
.pill.status{border-color:rgba(255,157,0,.45);color:var(--accent)}
.pill.verified{border-color:rgba(105,240,174,.45);color:var(--good)}
.pill.ok{border-color:rgba(105,240,174,.4);color:var(--good)}
.disclaimer{border-left:3px solid var(--warn);background:rgba(255,184,107,.07);padding:12px 16px;border-radius:0 10px 10px 0;color:#f6d8b6;font-size:.82rem;margin-top:16px}
.note{margin-top:12px;font-size:.78rem;color:var(--muted)}
.note summary{cursor:pointer;color:var(--accent);font-weight:600}
.note p{margin:8px 0}
.report{color:var(--accent);text-decoration:none;font-weight:600}
.report:hover{text-decoration:underline}
.layout{display:grid;grid-template-columns:230px 1fr;gap:20px;align-items:start}
.toc{position:sticky;top:16px;background:var(--card);border:1px solid var(--line);border-radius:14px;padding:14px;max-height:80vh;overflow:auto}
.toc h3{margin:0 0 10px;font-size:.78rem;text-transform:uppercase;letter-spacing:.08em;color:var(--muted)}
.toc a{display:flex;justify-content:space-between;gap:8px;color:var(--ink);text-decoration:none;font-size:.8rem;padding:6px 8px;border-radius:7px}
.toc a:hover{background:rgba(255,157,0,.1);color:var(--accent)}
.toc em{color:var(--muted);font-style:normal;font-size:.68rem}
.qcard{background:var(--card);border:1px solid var(--line);border-radius:16px;margin-bottom:18px;overflow:hidden}
.qhead{display:flex;align-items:center;gap:9px;padding:13px 18px;border-bottom:1px solid var(--line);background:rgba(255,255,255,.02)}
.qnum{font-weight:800;color:var(--accent);font-size:.95rem}
.qmarks,.qtag{font-size:.68rem;font-weight:700;padding:3px 9px;border-radius:999px;border:1px solid var(--line);color:var(--muted)}
.qtag{border-color:rgba(124,77,255,.4);color:#b388ff}
.qnav{margin-left:auto;display:flex;gap:4px}
.qnav a,.top-link{background:transparent;border:0;color:var(--muted);cursor:pointer;text-decoration:none;padding:4px 7px;border-radius:6px}
.qnav a:hover,.top-link:hover{color:var(--accent);background:rgba(255,157,0,.1)}
.qbody{padding:18px 22px 24px}
.qtext{border-left:3px solid var(--accent);padding:6px 0 6px 14px;margin-bottom:16px;color:#ffd8a8;font-size:.95rem}
.qlabel{display:block;font-size:.62rem;text-transform:uppercase;letter-spacing:.1em;color:var(--accent);margin-bottom:3px}
.answer h3,.answer h4,.answer h5{color:#fff;margin:18px 0 8px;font-size:1rem}
.answer p{margin:8px 0}
.answer ul,.answer ol{padding-left:22px}
.answer li{margin:5px 0}
.answer strong{color:#fff}
.answer code{background:rgba(255,255,255,.08);padding:1px 5px;border-radius:4px;font-size:.85em}
.answer pre{background:#0a0c10;padding:14px;border-radius:10px;overflow:auto}
.answer blockquote{margin:12px 0;padding:10px 14px;background:rgba(255,157,0,.06);border-left:3px solid var(--accent);border-radius:0 8px 8px 0}
.table-wrap{overflow:auto;margin:14px 0}
table{border-collapse:collapse;width:100%;font-size:.82rem}
th,td{border:1px solid var(--line);padding:8px 10px;text-align:left}
th{background:rgba(255,255,255,.04);color:#fff}
.diagram{margin:12px 0;padding:10px;background:#fff;border-radius:10px;color:#111}
.diagram svg,.diagram .mermaid-svg{display:block;width:100%!important;max-width:100%!important;height:auto!important;margin:0 auto;overflow:visible}
.diagram details{margin-top:6px;font-size:.72rem}
footer{margin-top:26px;color:var(--muted);font-size:.75rem;text-align:center}
.kb-legal-footer{margin-top:30px;padding:20px 18px;border-top:1px solid var(--line);color:var(--muted);font-size:.78rem;text-align:center;line-height:1.6}
.kb-legal-footer nav{display:flex;gap:6px 14px;justify-content:center;flex-wrap:wrap;margin-bottom:8px}
.kb-legal-footer a{color:var(--muted);text-decoration:none}
.kb-legal-footer a:hover{color:var(--accent);text-decoration:underline}
.print-watermark{display:none}
@media(max-width:820px){.layout{grid-template-columns:1fr}.toc{position:static;max-height:none}.toc a{display:inline-flex;margin:2px}.hero h1{font-size:1.4rem}.qbody{padding:14px}}
@media print{
  :root{--bg:#fff;--card:#fff;--ink:#111;--muted:#555;--line:#ddd;--accent:#222}
  body{background:#fff;font-size:10.5pt}.noprint,.toc,.topbar,#nav,#footer,.navbar-root{display:none!important}
  .shell{max-width:none;padding:0}.hero{border:0;background:#fff;padding:0 0 10px}.hero h1{font-size:17pt}
  .qcard{break-inside:avoid;page-break-inside:avoid;border:1px solid #ddd;box-shadow:none;margin-bottom:12px}
  .answer h3,.answer h4{color:#111}.answer strong{color:#111}
  .print-watermark{display:block!important;position:fixed;inset:0;pointer-events:none;z-index:0;font-size:34pt;color:rgba(0,0,0,.045);transform:rotate(-30deg);white-space:nowrap;overflow:hidden;text-align:center;line-height:3.4}
  @page{margin:14mm 12mm}
}
</style>
</head>
<body>
<nav id="nav" class="navbar-root"></nav>
<div class="print-watermark">KHUDKIBOOK KHUDKIBOOK KHUDKIBOOK KHUDKIBOOK<br/>KHUDKIBOOK KHUDKIBOOK KHUDKIBOOK KHUDKIBOOK</div>
<div class="shell">
  <div class="topbar noprint">
    <a class="btn" href="${esc(def.subjectPage || '/')}"><i class="fas fa-arrow-left" aria-hidden="true"></i> Subject</a>
    ${published ? `<a class="btn" href="/paper-solutions"><i class="fas fa-file-check" aria-hidden="true"></i> All Solutions</a>` : ''}
    ${def.link ? `<a class="btn" href="${GTU_PAPER_REPOSITORY_URL}" target="_blank" rel="noopener"><i class="fas fa-file-pdf" aria-hidden="true"></i> Find paper on GTU</a>` : ''}
    <button class="btn primary" onclick="window.print()"><i class="fas fa-print" aria-hidden="true"></i> Print / Save PDF</button>
  </div>
  <nav class="crumbs noprint" aria-label="Breadcrumb"><a href="/">Home</a> / <a href="/paper-solutions">Paper Solutions</a> / <span aria-current="page">${esc(def.subject)} — ${esc(def.label)}</span></nav>
  <header class="hero kb-article">
    <span class="pill status"><i class="fas fa-file-circle-check" aria-hidden="true"></i> Paper Solution</span>
    <h1>${esc(def.subject)} — ${esc(def.label)}</h1>
    <div class="muted">AI-assisted paper solution for the original GTU question paper.</div>
    <div class="meta">
      <span class="pill">Subject code: ${esc(def.code)}</span>
      ${def.year ? `<span class="pill">Year: ${esc(def.year)}</span>` : ''}
      <span class="pill">${items.length} question${items.length === 1 ? '' : 's'}</span>
      <span class="pill ok">${total} marks</span>
      <span class="pill">${esc(def.branchLabel || 'GTU')}</span>
      ${reviewed && def.reviewedBy ? `<span class="pill">Reviewed by ${esc(def.reviewedBy)}</span>` : ''}
    </div>
    <div class="disclaimer"><i class="fas fa-circle-info"></i> This paper solution is a study aid. Verify important calculations and interpretations against the original paper, syllabus and a trusted textbook. It is not an official GTU answer key.</div>
    <details class="note noprint">
      <summary>About this solution & reporting an error</summary>
      <p>Answers are organised question-wise with marks, diagrams and printable formatting. If you find a wrong answer, a missing step or a broken diagram, please report it with the question number and paper id.</p>
      <p><a class="report" href="/contact.html"><i class="fas fa-flag"></i> Report an error</a></p>
    </details>
  </header>
  <div class="layout">
    <nav class="toc noprint"><h3>Questions</h3>${toc}</nav>
    <main>${cards}
      <footer>KhudKibook · Solved paper · ${esc(def.code)} / ${esc(def.paperId)}</footer>
    </main>
  </div>
</div>
<footer id="footer"></footer>
<script src="https://cdn.jsdelivr.net/npm/mermaid@10.9.1/dist/mermaid.min.js"></script>
<script>
  if (window.mermaid) mermaid.initialize({ startOnLoad: true, theme: 'default', securityLevel: 'loose' });
</script>
<script src="/ru444ts.js?v=20261219-nav-1"></script>
<script src="/cd751.js"></script>
</body>
</html>`;
}

function solutionBase(link) {
  const m = String(link || '').match(/\/papers\/([^/?#]+)\/([a-z0-9-]+)\.(?:pdf|html)/i);
  return m ? `/papers/${m[1]}/${m[2]}`.toLowerCase() : String(link || '').split('?')[0];
}

function publicSolutionEntries() {
  const root = path.join(ROOT, 'public', 'papers');
  const entries = [];
  const seen = new Set();
  const allowedCodes = publishedCourseCodes();
  let codes = [];
  try { codes = fs.readdirSync(root); } catch (_) { return entries; }
  for (const code of codes) {
    if (allowedCodes && !allowedCodes.has(String(code))) continue;
    const dir = path.join(root, code);
    try { if (!fs.statSync(dir).isDirectory()) continue; } catch (_) { continue; }
    let files = [];
    try { files = fs.readdirSync(dir); } catch (_) { continue; }
    for (const file of files) {
      const m = file.match(/^([a-z0-9-]+)\.html$/i);
      if (!m) continue;
      const paperId = m[1];
      const url = `/papers/${code}/${paperId}`;
      const key = solutionBase(url);
      if (seen.has(key)) continue;
      seen.add(key);
      let sidecar = {};
      try { sidecar = JSON.parse(fs.readFileSync(path.join(DATA_ROOT, code, paperId, 'paper.json'), 'utf8')); } catch (_) {}
      const hasOriginalPaper = typeof sidecar.link === 'string' &&
        /^https:\/\/gtu\.ac\.in\/api\/v1\/question-papers\/archive\/file\/[A-Za-z0-9/_-]+\.pdf\?download=1$/.test(sidecar.link);
      entries.push({
        code, paperId,
        subject: sidecar.subject || code,
        label: sidecar.label || paperId,
        year: sidecar.year || '',
        reviewed: sidecar.reviewed === true,
        updatedAt: sidecar.updatedAt || '',
        url,
        originalPaper: hasOriginalPaper ? GTU_PAPER_REPOSITORY_URL : '',
        hasPdf: Boolean(hasOriginalPaper)
      });
    }
  }
  entries.sort((a, b) => a.subject.localeCompare(b.subject) || String(b.year).localeCompare(String(a.year)) || a.label.localeCompare(b.label));
  return entries;
}

function refreshSearchIndex(entries) {
  const file = path.join(ROOT, 'public', 'search-index.json');
  if (!fs.existsSync(file)) return;
  let list;
  try { list = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return; }
  if (!Array.isArray(list)) return;
  const kept = list.filter(x => !(x && x.branch === 'Paper Solutions'));
  const reviewedEntries = entries.filter(e => e.reviewed);
  const hub = {
    name: 'GTU Paper Solutions', code: '', branch: 'Paper Solutions',
    sem: 'Solved previous year papers', url: '/paper-solutions', color: '#CD5D33'
  };
  const solutions = reviewedEntries.map(e => ({
    name: `${e.subject} — ${e.label} (Solved)`, code: e.code, branch: 'Paper Solutions',
    sem: e.year || '', url: e.url, color: '#CD5D33'
  }));
  fs.writeFileSync(file, JSON.stringify([...kept, ...(reviewedEntries.length ? [hub] : []), ...solutions]));
}

function writeRequestCatalog(entries) {
  let db;
  try { db = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'site_db.json'), 'utf8')); } catch (_) { return; }
  const publishedSolutionCodes = new Set((entries || []).map(entry => String(entry.code || '').trim().toUpperCase()).filter(Boolean));
  const publishedDomains = Array.isArray(db.config && db.config.publishedDomains)
    ? new Set(db.config.publishedDomains.map(String))
    : null;
  const branches = new Map();
  for (const university of db.universities || []) {
    for (const domain of university.domains || []) {
      if (publishedDomains && !publishedDomains.has(String(domain.id))) continue;
      for (const branch of domain.branches || []) {
        const branchKey = branch.shortName || branch.name;
        if (!branches.has(branchKey)) branches.set(branchKey, { id: branchKey, name: branch.name, sems: new Map() });
        const b = branches.get(branchKey);
        for (const sem of branch.semesters || []) {
          const semKey = sem.id || sem.name;
          if (!b.sems.has(semKey)) b.sems.set(semKey, { name: sem.name || semKey, subjects: new Map() });
          const s = b.sems.get(semKey);
          for (const subject of sem.subjects || []) {
            const code = String(subject.code || '').trim();
            const name = String(subject.name || '').trim();
            if (!code || !name || publishedSolutionCodes.has(code.toUpperCase())) continue;
            const subjectKey = `${code}||${name}`;
            if (!s.subjects.has(subjectKey)) s.subjects.set(subjectKey, [name, code]);
          }
        }
      }
    }
  }
  const catalog = {
    branches: [...branches.values()]
      .map(b => ({
        id: b.id,
        name: b.name,
        sems: [...b.sems.values()]
          .map(s => ({ name: s.name, subjects: [...s.subjects.values()] }))
          .filter(s => s.subjects.length)
          .sort((a, b2) => {
            const an = Number((a.name.match(/\d+/) || [99])[0]);
            const bn = Number((b2.name.match(/\d+/) || [99])[0]);
            return an - bn || a.name.localeCompare(b2.name);
          })
      }))
      .filter(b => b.sems.length)
      .sort((a, b) => a.name.localeCompare(b.name))
  };
  fs.writeFileSync(path.join(ROOT, 'public', 'paper-request-catalog.json'), JSON.stringify(catalog));
}

function urlBlock(loc, lastmod, priority) {
  const xmlLoc = String(loc).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  return `  <url>\n    <loc>${xmlLoc}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>monthly</changefreq>\n    <priority>${priority}</priority>\n  </url>`;
}

function refreshSitemapSolutions(entries) {
  const file = path.join(ROOT, 'public', 'sitemap.xml');
  if (!fs.existsSync(file)) return;
  const xml = fs.readFileSync(file, 'utf8');
  const blocks = [...xml.matchAll(/  <url>[\s\S]*?<\/url>/g)].map(m => m[0]);
  const isSolution = loc => new RegExp(`^${SITE_URL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/papers/[^/]+/[^/]+$`).test(loc);
  const locOf = block => {
    const m = /<loc>([^<]+)<\/loc>/.exec(block);
    return m ? m[1] : '';
  };
  const kept = blocks.filter(block => !isSolution(locOf(block)) && locOf(block) !== `${SITE_URL}/paper-solutions`);
  const solutionBlocks = entries.filter(e => e.reviewed).map(e => urlBlock(
    cleanUrl(`${SITE_URL}${e.url}`, SITE_URL),
    String(e.updatedAt || new Date().toISOString()).slice(0, 10),
    '0.8'
  ));
  const hasReviewedSolutions = entries.some(e => e.reviewed);
  const hubBlock = hasReviewedSolutions ? [urlBlock(`${SITE_URL}/paper-solutions`, new Date().toISOString().slice(0, 10), '0.9')] : [];
  const all = [...kept, ...hubBlock, ...solutionBlocks].sort((a, b) => locOf(a).localeCompare(locOf(b)));
  fs.writeFileSync(file, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${all.join('\n')}\n</urlset>\n`);
}

function buildIndex() {
  // Diploma paper solutions are publicly listed
  // for the index and sitemap.
  const entries = publicSolutionEntries();
  const reviewedCount = entries.filter(e => e.reviewed).length;
  const hubIndexable = entries.length > 0 && reviewedCount === entries.length;
  const groups = new Map();
  for (const e of entries) {
    const key = `${e.code}||${e.subject}`;
    if (!groups.has(key)) groups.set(key, { code: e.code, subject: e.subject, items: [] });
    groups.get(key).items.push(e);
  }
  const groupHtml = [...groups.values()].map(g => {
    const groupSearch = `${g.subject} (${g.code})`.toLowerCase();
    return `
    <section class="group" id="${esc(g.code)}" data-group-search="${esc(groupSearch)}">
      <div class="group-head">
        <h2><i class="fas fa-book-open" aria-hidden="true"></i> ${esc(g.subject)} <span class="code">${esc(g.code)}</span></h2>
        <span class="count">${g.items.length} solution${g.items.length === 1 ? '' : 's'}</span>
      </div>
      <div class="grid">${g.items.map(e => `
        <article class="card" data-search="${esc((groupSearch + ' ' + e.label + ' ' + e.year + ' ' + e.paperId + ' ' + e.updatedAt).toLowerCase())}" data-year="${esc(e.year || '')}">
          <div class="card-top">
            <span class="pill"><i class="fas fa-file-circle-check" aria-hidden="true"></i> Paper Solution</span>
            ${e.year ? `<span class="pill year">${esc(e.year)}</span>` : ''}
          </div>
          <h3>${esc(e.label)}</h3>
          <p class="subject">${esc(e.subject)}</p>
          <p class="meta" title="Paper ID: ${esc(e.paperId)}">Paper ID: <span>${esc(e.paperId)}</span>${e.updatedAt ? ` · Updated ${esc(String(e.updatedAt).slice(0, 10))}` : ''}</p>
          <div class="card-actions">
            <a class="btn primary" href="${esc(e.url)}"><i class="fas fa-book-reader" aria-hidden="true"></i> Read solution</a>
            ${e.hasPdf ? `<a class="btn" href="${esc(e.originalPaper)}" target="_blank" rel="noopener"><i class="fas fa-file-pdf" aria-hidden="true"></i> Find paper on GTU</a>` : ''}
          </div>
        </article>`).join('')}</div>
    </section>`;
  }).join('');

  const subjectNameCounts = new Map();
  for (const g of groups.values()) subjectNameCounts.set(g.subject, (subjectNameCounts.get(g.subject) || 0) + 1);
  const subjectChips = [...groups.values()]
    .map(g => {
      const label = subjectNameCounts.get(g.subject) > 1 ? `${g.subject} (${g.code})` : g.subject;
      return `<button class="chip" type="button" data-subject="${esc(g.code)}" aria-pressed="false" title="${esc(g.code)}">${esc(label)}</button>`;
    })
    .join('');
  const years = [...new Set(entries.map(e => String(e.year || '')).filter(Boolean))].sort((a, b) => b.localeCompare(a));
  const yearChips = years.map(y => `<button class="chip" type="button" data-year="${esc(y)}" aria-pressed="false">${esc(y)}</button>`).join('');
  const subjectList = [...groups.values()].map(g => `${g.subject} (${g.code})`).join(', ');
  const allReviewed = entries.length > 0 && reviewedCount === entries.length;
  const pageDescription = entries.length
    ? `Read ${entries.length} GTU Diploma model paper solutions across ${groups.size} subjects. Compare the worked answers with the original GTU paper and current syllabus.`
    : 'Request a GTU Diploma paper solution. The original syllabus and question papers remain the authority.';
  const fullDescription = `${pageDescription} Covers ${subjectList}.`;
  const dateModified = entries.map(e => String(e.updatedAt || '')).filter(Boolean).sort().pop();
  const faqItems = [
    {
      question: 'Are these official GTU answer keys?',
      answer: 'No. These are model solutions prepared by Khudkibook from the original GTU question papers. The question paper and the official syllabus remain the authority; use the answers as a study aid and confirm important steps with your textbook or faculty.'
    },
    {
      question: 'Are the paper solutions free?',
      answer: 'Yes. Every solution on this page can be read online without login or payment, and you can print it or save it as a PDF from the solution page.'
    },
    {
      question: 'Which subjects and years are covered?',
      answer: 'The index lists every published solution with its subject code and exam year. Coverage grows as new papers are solved; if a paper has no solution yet, its original question paper is still available in the Papers section.'
    },
    {
      question: 'How do I find a solution for my semester?',
      answer: 'Match the subject code on your GTU timetable or hall ticket with the codes listed here, then open the paper for the year you are preparing. You can also search by the subject name or code in the search box above.'
    },
    {
      question: 'What should I do if an answer is wrong?',
      answer: 'Open the solution page and use the Report an error link. Include the paper ID and question number so the editorial team can check and correct it.'
    }
  ];
  const structuredData = JSON.stringify([
    {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      '@id': `${SITE_URL}/paper-solutions#page`,
      name: 'GTU Paper Solutions',
      url: `${SITE_URL}/paper-solutions`,
      description: fullDescription,
      inLanguage: 'en-IN',
      isPartOf: { '@type': 'WebSite', '@id': `${SITE_URL}/#website`, name: 'Khudkibook', url: SITE_URL },
      ...(dateModified ? { dateModified } : {}),
      mainEntity: { '@id': `${SITE_URL}/paper-solutions#solutions` }
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL },
        { '@type': 'ListItem', position: 2, name: 'Paper Solutions', item: `${SITE_URL}/paper-solutions` }
      ]
    },
    {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      '@id': `${SITE_URL}/paper-solutions#solutions`,
      name: 'GTU solved previous year question papers',
      numberOfItems: entries.length,
      itemListElement: entries.map((e, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        name: `${e.subject} (${e.code}) — ${e.label}`,
        url: cleanUrl(e.url, SITE_URL)
      }))
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      '@id': `${SITE_URL}/paper-solutions#faq`,
      mainEntity: faqItems.map(item => ({
        '@type': 'Question',
        name: item.question,
        acceptedAnswer: { '@type': 'Answer', text: item.answer }
      }))
    }
  ]).replace(/</g, '\\u003c');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta http-equiv="X-UA-Compatible" content="IE=edge" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>GTU Diploma Paper Solutions | Khudkibook</title>
<meta name="description" content="${esc(pageDescription)}" />
<meta name="keywords" content="GTU paper solutions, GTU solved papers, GTU previous year solved question papers, diploma engineering paper solutions, GTU exam answer sheet, khudkibook solved papers" />
<meta name="robots" content="${hubIndexable ? 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1' : 'noindex, follow'}" />
<meta name="author" content="Khudkibook" />
<meta name="language" content="English" />
<meta name="geo.region" content="IN-GJ" />
<meta name="theme-color" content="#CD5D33" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="Khudkibook" />
<meta property="og:locale" content="en_IN" />
<meta property="og:title" content="GTU Diploma Paper Solutions | Khudkibook" />
<meta property="og:description" content="${esc(pageDescription)}" />
<meta property="og:url" content="${SITE_URL}/paper-solutions" />
<meta property="og:image" content="${SITE_URL}/assets/brand/khudkibook-logo.png" />
<meta property="og:image:alt" content="Khudkibook GTU Paper Solutions" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:site" content="@khudkibook" />
<meta name="twitter:title" content="GTU Diploma Paper Solutions | Khudkibook" />
<meta name="twitter:description" content="${esc(pageDescription)}" />
<meta name="twitter:image" content="${SITE_URL}/assets/brand/khudkibook-logo.png" />
<link rel="canonical" href="${SITE_URL}/paper-solutions" />
<script type="application/ld+json">${structuredData}</script>
<link rel="icon" type="image/svg+xml" href="/assets/brand/favicon.svg?v=2" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Outfit:wght@500;600;700;800&display=swap" rel="stylesheet" />
<link rel="stylesheet" href="/be619.css?v=20261202-nav" />
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.0.0/css/all.min.css" />
<style>
.solutions-page main{display:block;width:100%;max-width:1120px;margin:0 auto;padding:22px 18px 70px}
.solutions-page [hidden]{display:none!important}
.crumbs{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:16px;font-size:.8rem;color:var(--text-muted)}
.crumbs a{color:var(--text-secondary);text-decoration:none}
.crumbs a:hover{color:var(--accent)}
.crumbs span[aria-current]{color:var(--text-primary);font-weight:600}
.hero{background:linear-gradient(135deg,#ffffff 0%,#fff4ec 100%);border:1px solid var(--border);border-radius:18px;padding:26px 28px;margin-bottom:20px;box-shadow:var(--shadow-sm);text-align:center}
.eyebrow{display:inline-flex;align-items:center;gap:7px;font-size:.72rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--accent)}
.hero h1{margin:8px 0;color:var(--text-primary);font-size:2rem;line-height:1.2}
.hero p{margin:8px auto;color:var(--text-secondary);max-width:760px}
.hero-actions{display:flex;justify-content:center;gap:10px;flex-wrap:wrap;margin-top:18px}
.stats{display:flex;justify-content:center;gap:24px;flex-wrap:wrap;margin:18px auto 0;padding-top:16px;border-top:1px solid var(--border);max-width:420px}
.stats span{font-size:.82rem;color:var(--text-muted)}
.stats strong{display:block;color:var(--accent);font-size:1.25rem;line-height:1.2}
.request-card{margin:0 0 18px;padding:22px 24px;background:linear-gradient(135deg,#fff7f0 0%,var(--bg-surface) 70%);border:1px solid var(--border-accent);border-radius:16px;box-shadow:var(--shadow-sm);text-align:center}
.request-card h2{margin:0 0 6px;font-size:1.15rem;color:var(--text-primary)}
.request-card p{margin:0 auto 14px;color:var(--text-secondary);font-size:.88rem;line-height:1.6;max-width:720px}
.request-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:11px;margin-top:14px;text-align:left}
.request-grid label{display:flex;flex-direction:column;gap:5px;font-size:.72rem;font-weight:700;color:var(--text-muted)}
.request-grid input,.request-grid select,.request-grid textarea{width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid var(--border);border-radius:10px;background:var(--bg-surface);color:var(--text-primary);font:inherit;font-size:.86rem;outline:none}
.request-grid input:focus,.request-grid select:focus,.request-grid textarea:focus{border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-glow)}
.request-grid select:disabled{opacity:.55;cursor:not-allowed}
.request-grid textarea{grid-column:1/-1;min-height:74px;resize:vertical}
.request-actions{display:flex;justify-content:center;align-items:center;gap:12px;flex-wrap:wrap;margin-top:13px}
.request-status{font-size:.8rem;color:var(--text-muted)}
.request-status.ok{color:var(--success)}
.request-status.err{color:var(--danger,#c0392b)}
.jumpwrap{margin:0 0 16px;padding:14px 16px;background:var(--bg-surface);border:1px solid var(--border);border-radius:14px}
.jumpwrap h2{font-size:.78rem;text-transform:uppercase;letter-spacing:.07em;color:var(--text-muted);margin:0 0 10px}
.subject-filter summary{display:flex;align-items:center;gap:8px;cursor:pointer;list-style:none;font-size:.78rem;font-weight:700;text-transform:uppercase;letter-spacing:.07em;color:var(--text-muted)}
.subject-filter summary::-webkit-details-marker{display:none}
.subject-filter summary::after{content:'\\f078';font-family:'Font Awesome 6 Free';font-weight:900;margin-left:auto;transition:transform .2s}
.subject-filter[open] summary::after{transform:rotate(180deg)}
.subject-filter .jumps{margin-top:11px}
.jumps{display:flex;gap:8px;flex-wrap:wrap}
.jump{font-size:.78rem;font-weight:600;text-decoration:none;color:var(--text-secondary);background:var(--bg-page);border:1px solid var(--border);border-radius:999px;padding:7px 12px}
.jump:hover,.chip:hover{border-color:var(--accent);color:var(--accent)}
.jump span{color:var(--text-muted);font-weight:500}
.yearbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:0 2px 18px}
.yearbar>span{font-size:.75rem;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:.06em}
.chip{font-size:.76rem;font-weight:700;color:var(--text-secondary);background:var(--bg-surface);border:1px solid var(--border);border-radius:999px;padding:6px 12px;cursor:pointer;font-family:inherit}
.chip[aria-pressed="true"]{background:var(--accent);border-color:var(--accent);color:#fff}
.richblock{margin:34px 0;padding:24px 26px;background:var(--bg-surface);border:1px solid var(--border);border-radius:16px}
.richblock h2{margin:0 0 12px;font-size:1.2rem;color:var(--text-primary)}
.richblock p,.richblock li{color:var(--text-secondary);font-size:.9rem;line-height:1.7}
.richblock ol,.richblock ul{padding-left:20px;margin:10px 0 0}
.richblock li{margin-bottom:8px}
.richblock a{color:var(--accent);font-weight:600}
.richblock details{border-top:1px solid var(--border);padding:11px 0}
.richblock summary{cursor:pointer;font-weight:700;color:var(--text-primary);font-size:.9rem}
.richblock details p{margin:8px 0 0}
.searchbar{display:flex;align-items:center;gap:10px;background:var(--bg-surface);border:1px solid var(--border);border-radius:14px;padding:11px 15px;margin-bottom:8px;box-shadow:var(--shadow-sm)}
.searchbar:focus-within{border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-glow)}
.searchbar>i{color:var(--accent)}
.searchbar input{flex:1;min-width:0;background:transparent;border:0;outline:none;color:var(--text-primary);font:inherit;font-size:.95rem}
.searchbar .clear{border:0;background:transparent;color:var(--text-muted);cursor:pointer;font-size:.95rem;padding:4px 7px;border-radius:7px}
.searchbar .clear:hover{color:var(--accent);background:var(--bg-soft)}
.search-status{margin:4px 2px 22px;color:var(--text-muted);font-size:.8rem}
.group{margin-bottom:30px}
.group-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:13px}
.group h2{font-size:1.1rem;margin:0;display:flex;gap:9px;align-items:center;flex-wrap:wrap}
.group h2>i{color:var(--accent)}
.code{font-family:inherit;font-size:.7rem;font-weight:700;color:var(--text-muted);background:var(--bg-soft);padding:3px 9px;border-radius:999px}
.count{font-size:.78rem;color:var(--text-muted)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:14px}
.card{background:var(--bg-surface);border:1px solid var(--border);border-radius:14px;padding:17px;display:flex;flex-direction:column;gap:9px;box-shadow:var(--shadow-sm)}
.card:hover{border-color:var(--border-accent);box-shadow:var(--shadow-md)}
.card h3{font-size:1rem;margin:0;line-height:1.35}
.card .subject{font-size:.8rem;color:var(--text-secondary);margin:0}
.card-top{display:flex;gap:7px;flex-wrap:wrap}
.pill{display:inline-flex;align-items:center;gap:5px;font-size:.68rem;font-weight:700;padding:4px 10px;border-radius:999px;border:1px solid var(--border);color:var(--text-muted);background:var(--bg-page)}
.pill.verified{border-color:rgba(22,163,74,.35);color:var(--success);background:var(--success-soft)}
.meta{font-size:.72rem;color:var(--text-muted);margin:0;overflow-wrap:anywhere}
.card-actions{margin-top:auto;display:flex;gap:8px;flex-wrap:wrap}
.btn{display:inline-flex;align-items:center;gap:6px;font-size:.78rem;font-weight:700;text-decoration:none;color:var(--text-primary);border:1px solid var(--border);border-radius:9px;padding:9px 13px;background:var(--bg-surface)}
.btn:hover{border-color:var(--accent);color:var(--accent)}
.btn.primary{background:var(--accent);color:#fff;border-color:var(--accent)}
.btn.primary:hover{background:var(--accent-dark);color:#fff}
.empty{text-align:center;color:var(--text-muted);background:var(--bg-surface);border:1px dashed var(--border);border-radius:14px;padding:36px 18px}
.empty i{font-size:1.8rem;color:var(--accent);display:block;margin-bottom:10px}
@media(max-width:640px){.crumbs{font-size:.75rem}.hero{padding:20px 18px}.hero h1{font-size:1.55rem}.solutions-page main{padding:16px 12px 50px}.grid{grid-template-columns:1fr}}
</style>
</head>
<body class="solutions-page">
<nav id="nav" class="navbar-root"></nav>
<main>
  <nav class="crumbs" aria-label="Breadcrumb"><a href="/"><i class="fas fa-home" aria-hidden="true"></i> Home</a><span aria-hidden="true">/</span><span aria-current="page">Paper Solutions</span></nav>
  <header class="hero">
    <span class="eyebrow"><i class="fas fa-file-check" aria-hidden="true"></i> Diploma Paper Solutions</span>
    <h1>GTU Diploma Paper Solutions</h1>
    <p>${entries.length ? 'Browse Khudkibook paper solutions for GTU Diploma papers. Use them to compare your method after attempting the original paper and verify important steps against the syllabus and your textbook.' : 'No Diploma paper solutions are available yet. Request a subject below, or use the linked official syllabus and question papers to study now.'} These are study aids, not official GTU answer keys.</p>
    <div class="hero-actions">
      <a class="btn primary" href="/papers"><i class="fas fa-file-alt" aria-hidden="true"></i> Original question papers</a>
      <a class="btn" href="/"><i class="fas fa-book" aria-hidden="true"></i> Browse subjects</a>
    </div>
    <div class="stats"><span><strong>${entries.length}</strong> paper solution${entries.length === 1 ? '' : 's'}</span><span><strong>${groups.size}</strong> subject${groups.size === 1 ? '' : 's'}</span></div>
  </header>
  <section class="request-card" aria-labelledby="request-heading">
    <h2 id="request-heading"><i class="fas fa-envelope-open-text" aria-hidden="true"></i> Request the next paper solution</h2>
    <p id="request-help">Choose your branch, semester and subject so we know exactly which GTU paper to solve next. Subjects with published solutions are hidden. We read every request and prioritise the papers students ask for most.</p>
    <form id="solution-request-form" aria-labelledby="request-heading" aria-describedby="request-help">
      <div class="request-grid">
        <label for="req-branch"><span>1. Branch</span><select id="req-branch" name="branch" required aria-describedby="request-help"><option value="">Loading branches…</option></select></label>
        <label for="req-sem"><span>2. Semester</span><select id="req-sem" name="semester" required disabled aria-describedby="request-help"><option value="">Choose branch first</option></select></label>
        <label for="req-subject"><span>3. Subject</span><select id="req-subject" name="subject" required disabled aria-describedby="request-help"><option value="">Choose semester first</option></select></label>
        <label for="req-year"><span>Exam year</span><select id="req-year" name="year"><option value="">Any year</option>${years.map(y => `<option value="${esc(y)}">${esc(y)}</option>`).join('')}<option value="other">Other</option></select></label>
        <label for="req-message"><span>Anything else?</span><textarea id="req-message" name="message" maxlength="1000" placeholder="Paper title, year or a note for our team" spellcheck="true"></textarea></label>
      </div>
      <div class="request-actions">
        <button class="btn primary" id="req-submit" type="submit" aria-describedby="req-status"><i class="fas fa-paper-plane" aria-hidden="true"></i> Send request</button>
        <span class="request-status" id="req-status" role="status" aria-live="polite"></span>
      </div>
    </form>
  </section>
  <details class="jumpwrap subject-filter">
    <summary><i class="fas fa-layer-group" aria-hidden="true"></i> Filter by subject</summary>
    <div class="jumps" role="group" aria-label="Filter by subject"><button class="chip" type="button" data-subject="" aria-pressed="true">All subjects</button>${subjectChips}</div>
  </details>
  <label class="searchbar" for="solution-search"><i class="fas fa-search" aria-hidden="true"></i><input id="solution-search" type="search" placeholder="Search subject, code, paper or year…" autocomplete="off" /><button class="clear" id="solution-clear" type="button" aria-label="Clear search" hidden><i class="fas fa-xmark" aria-hidden="true"></i></button></label>
  ${years.length ? `<div class="yearbar" role="group" aria-label="Filter by year"><span>Filter by year</span><button class="chip" type="button" data-year="" aria-pressed="true">All years</button>${yearChips}</div>` : ''}
  <p id="solution-search-status" class="search-status" role="status" aria-live="polite"></p>
  <div id="solution-groups">${groupHtml || '<div class="empty"><i class="fas fa-file-circle-question" aria-hidden="true"></i>No paper solutions published yet.</div>'}</div>
  <div id="solution-no-results" class="empty" hidden><i class="fas fa-magnifying-glass" aria-hidden="true"></i>No solutions match your search. Try a subject name, subject code or year.</div>
  <section class="richblock" aria-labelledby="how-to-heading">
    <h2 id="how-to-heading">How to use GTU paper solutions</h2>
    <ol>
      <li>Find your subject code in the list above, or search by subject name, code or exam year.</li>
      <li>Open the original paper from the Papers section and attempt it under exam conditions, without looking at the answer.</li>
      <li>Open the matching solution here and compare your method question by question. Each answer is arranged by question number and marks, so you can see where marks are awarded.</li>
      <li>Use the Print / Save PDF button on the solution page to keep a copy for offline revision, and report any mistake using the link on that page.</li>
    </ol>
  </section>
  <section class="richblock" aria-labelledby="faq-heading">
    <h2 id="faq-heading">Questions about these solutions</h2>
    ${faqItems.map(item => `<details><summary>${esc(item.question)}</summary><p>${esc(item.answer)}</p></details>`).join('')}
  </section>
</main>
<footer id="footer"></footer>
<script src="/ru444ts.js?v=20261219-nav-1"></script>
<script>
(function(){
  function escHtml(value){
    return String(value == null ? '' : value).replace(/[&<>"']/g, function(ch){
      return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch];
    });
  }
  var input = document.getElementById('solution-search');
  var clear = document.getElementById('solution-clear');
  var status = document.getElementById('solution-search-status');
  var noResults = document.getElementById('solution-no-results');
  if (!input) return;
  var groups = Array.prototype.slice.call(document.querySelectorAll('#solution-groups .group'));
  var subjectChips = Array.prototype.slice.call(document.querySelectorAll('.jumpwrap .chip'));
  var subjectDetails = document.querySelector('.subject-filter');
  var yearChips = Array.prototype.slice.call(document.querySelectorAll('.yearbar .chip'));
  var subject = '';
  var subjectLabel = '';
  var year = '';
  function apply(){
    var raw = (input.value || '').trim();
    var q = raw.toLowerCase();
    var shown = 0;
    if (clear) clear.hidden = !q;
    groups.forEach(function(group){
      var any = 0;
      var subjectMatch = !subject || group.id === subject;
      Array.prototype.forEach.call(group.querySelectorAll('.card'), function(card){
        var match = subjectMatch && (!q || (card.dataset.search || '').indexOf(q) !== -1) && (!year || (card.dataset.year || '') === year);
        card.hidden = !match;
        if (match) { any++; shown++; }
      });
      group.hidden = !subjectMatch || !any;
    });
    var filters = [];
    if (subjectLabel) filters.push(subjectLabel);
    if (year) filters.push(year);
    var label = q ? ' for “' + raw + '”' : '';
    if (filters.length) label += (q ? ' and ' : ' for ') + filters.join(' and ');
    if (status) status.textContent = (q || filters.length) ? (shown ? 'Showing ' + shown + ' solution' + (shown === 1 ? '' : 's') + label : 'No solutions match' + label) : 'Showing all ' + shown + ' solutions';
    if (noResults) noResults.hidden = shown > 0 || (!q && !filters.length);
  }
  subjectChips.forEach(function(chip){
    chip.addEventListener('click', function(){
      subject = chip.dataset.subject || '';
      subjectLabel = subject ? chip.textContent.trim() : '';
      subjectChips.forEach(function(c){ c.setAttribute('aria-pressed', String(c === chip)); });
      apply();
      if (subjectDetails) subjectDetails.open = false;
    });
  });
  yearChips.forEach(function(chip){
    chip.addEventListener('click', function(){
      year = chip.dataset.year || '';
      yearChips.forEach(function(c){ c.setAttribute('aria-pressed', String(c === chip)); });
      apply();
    });
  });
  input.addEventListener('input', apply);
  if (clear) clear.addEventListener('click', function(){ input.value = ''; input.focus(); apply(); });
  apply();

  var requestForm = document.getElementById('solution-request-form');
  var requestStatus = document.getElementById('req-status');
  var requestSubmit = document.getElementById('req-submit');
  var branchSel = document.getElementById('req-branch');
  var semSel = document.getElementById('req-sem');
  var subjectSel = document.getElementById('req-subject');
  var yearSel = document.getElementById('req-year');
  var messageInput = document.getElementById('req-message');
  var catalog = null;
  var catalogPromise = null;
  function setRequestStatus(text, kind){
    if (!requestStatus) return;
    requestStatus.textContent = text;
    requestStatus.className = 'request-status' + (kind ? ' ' + kind : '');
  }
  function setRequestBusy(busy){
    if (requestSubmit) requestSubmit.disabled = busy;
    if (requestForm) requestForm.setAttribute('aria-busy', busy ? 'true' : 'false');
  }
  function resetDependentSelects(){
    if (semSel) {
      semSel.innerHTML = '<option value="">Choose branch first</option>';
      semSel.disabled = true;
    }
    if (subjectSel) {
      subjectSel.innerHTML = '<option value="">Choose semester first</option>';
      subjectSel.disabled = true;
    }
  }
  function ensureRequestCatalog(done){
    if (catalog) { done(true); return; }
    if (catalogPromise) { catalogPromise.then(done); return; }
    if (typeof fetch !== 'function') { setRequestStatus('Subject list could not be loaded. Please refresh the page.', 'err'); done(false); return; }
    setRequestBusy(true);
    setRequestStatus('Loading branch list…');
    catalogPromise = fetch('/paper-request-catalog.json', { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then(function(r){ if (!r.ok) throw new Error('catalog unavailable'); return r.json(); })
      .then(function(json){
        catalog = json && Array.isArray(json.branches) ? json : { branches: [] };
        if (!catalog.branches.length) throw new Error('catalog empty');
        setRequestStatus('');
        return true;
      })
      .catch(function(){
        catalogPromise = null;
        setRequestStatus('Subject list could not be loaded. Please refresh the page.', 'err');
        return false;
      });
    catalogPromise.then(function(ok){
      setRequestBusy(false);
      done(ok);
    });
  }
  function fillBranches(){
    if (!branchSel || !catalog) return;
    var opts = ['<option value="">Choose branch</option>'];
    catalog.branches.forEach(function(b){
      opts.push('<option value="' + escHtml(b.id) + '" data-name="' + escHtml(b.name) + '">' + escHtml(b.name) + '</option>');
    });
    branchSel.innerHTML = opts.join('');
  }
  function fillSems(){
    if (!branchSel || !semSel || !catalog) return;
    var branch = catalog.branches.filter(function(b){ return String(b.id) === branchSel.value; })[0];
    var opts = ['<option value="">Choose semester</option>'];
    if (branch) branch.sems.forEach(function(s){ opts.push('<option value="' + escHtml(s.name) + '">' + escHtml(s.name) + '</option>'); });
    semSel.innerHTML = opts.join('');
    semSel.disabled = !branch;
    if (subjectSel) { subjectSel.innerHTML = '<option value="">Choose semester first</option>'; subjectSel.disabled = true; }
  }
  function fillSubjects(){
    if (!branchSel || !semSel || !subjectSel || !catalog) return;
    var branch = catalog.branches.filter(function(b){ return String(b.id) === branchSel.value; })[0];
    var sem = branch ? branch.sems.filter(function(s){ return String(s.name) === semSel.value; })[0] : null;
    var opts = ['<option value="">Choose subject</option>'];
    if (sem) sem.subjects.forEach(function(pair){
      var name = String(pair[0] || '');
      var code = String(pair[1] || '');
      if (!name || !code) return;
      opts.push('<option value="' + escHtml(code + '|' + name) + '">' + escHtml(name + ' (' + code + ')') + '</option>');
    });
    subjectSel.innerHTML = opts.join('');
    subjectSel.disabled = !sem;
    setRequestStatus(sem ? sem.subjects.length + ' subjects available' : '', '');
  }
  if (branchSel) branchSel.addEventListener('focus', function(){
    ensureRequestCatalog(function(ok){ if (ok && branchSel.options.length <= 1) fillBranches(); });
  });
  if (branchSel) branchSel.addEventListener('change', function(){
    ensureRequestCatalog(function(ok){ if (ok) fillSems(); });
  });
  if (semSel) semSel.addEventListener('change', fillSubjects);
  if (requestForm) requestForm.addEventListener('submit', function(e){
    e.preventDefault();
    if (!branchSel || !semSel || !subjectSel) return;
    if (requestForm.checkValidity && !requestForm.checkValidity()) {
      requestForm.reportValidity();
      return;
    }
    ensureRequestCatalog(function(ok){
      if (!ok) return;
      var chosen = subjectSel.value || '';
      var sep = chosen.indexOf('|');
      if (!branchSel.value || !semSel.value || sep < 1) { setRequestStatus('Choose a branch, semester and subject.', 'err'); return; }
      var branchOption = branchSel.options[branchSel.selectedIndex];
      var branch = branchOption ? branchOption.getAttribute('data-name') || branchOption.text : '';
      var code = chosen.slice(0, sep);
      var subject = chosen.slice(sep + 1);
      if (typeof ensureFirebase !== 'function') { setRequestStatus('Requests are unavailable right now. Please try again later.', 'err'); return; }
      setRequestBusy(true);
      setRequestStatus('Sending request…');
      ensureFirebase(function(){
        try {
          if (!window.firebase || !firebase.firestore) throw new Error('Firestore unavailable');
          firebase.firestore().collection('solutionRequests').add({
            branch: branch,
            sem: semSel.value,
            subject: subject,
            code: code,
            year: (yearSel ? yearSel.value : '').trim(),
            email: '',
            message: (messageInput ? messageInput.value : '').trim(),
            status: 'new',
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
          }).then(function(){
            requestForm.reset();
            resetDependentSelects();
            setRequestStatus('Thanks! We will review your request.', 'ok');
          }).catch(function(){
            setRequestStatus('Could not send your request. Please try again.', 'err');
          }).finally(function(){
            setRequestBusy(false);
          });
        } catch (err) {
          setRequestStatus('Requests are unavailable right now. Please try again later.', 'err');
          setRequestBusy(false);
        }
      });
    });
  });
  if (branchSel && requestForm) {
    ensureRequestCatalog(function(ok){ if (ok && branchSel.options.length <= 1) fillBranches(); });
  }
})();
</script>
</body>
</html>`;
  const out = path.join(ROOT, 'public', 'paper-solutions.html');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, html);
  writeRequestCatalog(entries);
  refreshSearchIndex(entries);
  refreshSitemapSolutions(entries);
  console.log(`✓ Built ${out} (${entries.length} published solution${entries.length === 1 ? '' : 's'})`);
  return out;
}

function parseArgs() {
  const a = process.argv.slice(2);
  const o = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--code') o.code = a[++i];
    else if (a[i] === '--paper') o.paper = a[++i];
    else if (a[i] === '--publish') o.publish = true;
    else if (a[i] === '--dry-run') o.dry = true;
  }
  return o;
}

function main() {
  const o = parseArgs();
  if (!o.code || !o.paper) { console.error('Usage: node scripts/ai_book/build_solution_page.js --code <code> --paper <paperId>'); process.exit(1); }
  const code = String(o.code), paperId = String(o.paper);
  const dir = path.join(DATA_ROOT, code, paperId);
  const defPath = path.join(dir, 'paperdef.json');
  if (!fs.existsSync(defPath)) { console.error('Missing ' + defPath); process.exit(1); }
  const def = JSON.parse(fs.readFileSync(defPath, 'utf8'));
  const outDir = dir;
  const htmlPath = path.join(outDir, 'paper.html');
  const jsonPath = path.join(outDir, 'paper.json');
  if (o.dry) { console.log('[dry] would write ' + htmlPath); return; }

  const items = [];
  for (const q of def.questions || []) {
    const file = path.join(dir, `solution-${q.id}.md`);
    if (!fs.existsSync(file)) { console.log(`[skip] Q${q.id}: no solution yet`); continue; }
    items.push({ q, md: fs.readFileSync(file, 'utf8'), html: markdownToHtml(fs.readFileSync(file, 'utf8')) });
  }
  if (!items.length) { console.error('✗ No generated solutions found — run generate_solution.js first'); process.exit(1); }
  const missing = (def.questions || []).filter(q => !fs.existsSync(path.join(dir, `solution-${q.id}.md`)));
  if (missing.length && process.env.ALLOW_PARTIAL_SOLUTION !== '1') {
    console.error(`✗ ${missing.length} question(s) still unsolved (${missing.slice(0, 8).map(q => 'Q' + q.id).join(', ')}${missing.length > 8 ? '…' : ''}). Set ALLOW_PARTIAL_SOLUTION=1 only for a preview build.`);
    process.exit(1);
  }
  def.solvedAt = new Date().toISOString();
  fs.writeFileSync(htmlPath, page(def, items, o.publish === true));

  const sidecar = {
    code, paperId, subject: def.subject, label: def.label, year: def.year, link: def.link,
    subjectPage: def.subjectPage, branchLabel: def.branchLabel || '', totalMarks: def.totalMarks, ai: true,
    reviewed: def.reviewed === true, reviewedBy: def.reviewedBy || '', reviewedAt: def.reviewedAt || '',
    file: `${SITE_URL}/papers/${code}/${paperId}.pdf?v=${PDF_CACHE_VERSION}`, updatedAt: def.solvedAt,
    questions: items.map(x => ({ id: x.q.id, number: x.q.number, part: x.q.part, marks: x.q.marks || null, tags: x.q.tags || [], question: x.q.text, answerHtml: x.html }))
  };
  fs.writeFileSync(jsonPath, JSON.stringify(sidecar, null, 1));
  console.log(`✓ Built ${htmlPath} (${items.length} solved question${items.length === 1 ? '' : 's'})`);
  console.log(`✓ Sidecar ${jsonPath}`);

  if (o.publish === true) {
    const publicDir = path.join(ROOT, 'public', 'papers', code);
    fs.mkdirSync(publicDir, { recursive: true });
    const publicHtml = path.join(publicDir, `${paperId}.html`);
    fs.copyFileSync(htmlPath, publicHtml);
    console.log(`✓ Published ${publicHtml}`);
    if (process.env.SKIP_SOLUTION_INDEX !== '1') buildIndex();
  }
  return { htmlPath, jsonPath };
}

if (require.main === module) main();
module.exports = { main, markdownToHtml, page, buildIndex, PDF_CACHE_VERSION };
