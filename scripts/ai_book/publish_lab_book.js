const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const LAB_ROOT = path.join(ROOT, 'data', 'ai_books_lab');
const PUBLIC_BOOKS = path.join(ROOT, 'public', 'books');
const DB_PATH = path.join(ROOT, 'data', 'site_db.json');
const DB_BACKUP = path.join(ROOT, 'data', 'site_db_backup.json');

function arg(name, def = null) {
    const i = process.argv.indexOf(`--${name}`);
    if (i === -1) return def;
    return process.argv[i + 1] ?? def;
}

function readJson(p, def) {
    try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (_) { return def; }
}

function writeJson(p, v) {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, `${JSON.stringify(v, null, 2)}\n`);
}

function esc(s = '') {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function wordCount(html) {
    return String(html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean).length;
}

function cleanHtml(html, index) {
    let out = String(html || '').replace(/```(?:html)?/gi, '').trim();
    out = out.replace(/<(script|style|iframe|object|embed|link|meta)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
    out = out.replace(/<(script|style|iframe|object|embed|link|meta)\b[^>]*\/?>/gi, '');
    out = out.replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
    out = out.replace(/(href|src)\s*=\s*(["'])javascript:[^"']*\2/gi, '');
    out = out.replace(/javascript:/gi, '');
    if (/Generation failed|Needs review:/i.test(out)) {
        throw new Error(`Section ${index + 1} still contains a generation failure — regenerate before publishing`);
    }
    const text = out.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (text.length < 120) {
        throw new Error(`Section ${index + 1} has too little usable content (${text.length} chars)`);
    }
    if (!/<h[23]\b/i.test(out)) out = `<h2>Section ${index + 1}</h2>\n${out}`;
    return out;
}

function buildPage(meta, sections, siteUrl) {
    const canonical = `${siteUrl}/books/${meta.code}/lab-${meta.jobId}.html`;
    const description = `${meta.title} — syllabus-aware simplified textbook notes for subject code ${meta.code}. Reviewed and published on KhudKibook.`;
    const toc = sections.map((s, i) => `<a class="toc-item" href="#section-${i + 1}"><span>Section ${i + 1}</span><small>${s.words} words · pages ${s.from}-${s.to}</small></a>`).join('\n');
    const body = sections.map((s, i) => `<section class="card" id="section-${i + 1}"><div class="section-label">Section ${i + 1} <span>Source pages ${s.from}-${s.to} · ${s.words} words</span></div>${s.html}</section>`).join('\n');
    const schema = JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'TechArticle',
        headline: meta.title,
        description,
        datePublished: meta.publishedAt,
        dateModified: meta.publishedAt,
        author: { '@type': 'Organization', name: 'KhudKibook' },
        publisher: { '@type': 'Organization', name: 'KhudKibook' },
        mainEntityOfPage: canonical,
        about: meta.subject || meta.title
    }).replace(/</g, '\\u003c');

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${esc(meta.title)} — KhudKibook</title>
<meta name="description" content="${esc(description)}" />
<meta name="robots" content="index,follow" />
<meta name="author" content="KhudKibook" />
<meta name="theme-color" content="#CD5D33" />
<link rel="canonical" href="${esc(canonical)}" />
<meta property="og:type" content="article" />
<meta property="og:site_name" content="KhudKibook" />
<meta property="og:title" content="${esc(meta.title)}" />
<meta property="og:description" content="${esc(description)}" />
<meta property="og:url" content="${esc(canonical)}" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${esc(meta.title)}" />
<meta name="twitter:description" content="${esc(description)}" />
<link rel="icon" type="image/png" sizes="32x32" href="/assets/brand/favicon-32x32.png?v=2" />
<link rel="apple-touch-icon" sizes="180x180" href="/assets/brand/khudkibook-logo.png?v=2" />
<link rel="stylesheet" href="/be619.css?v=2.1" />
<script type="application/ld+json">${schema}</script>
<style>
html{scroll-behavior:smooth}
body{margin:0;font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;line-height:1.7;color:var(--text,#1f2937);background:var(--bg,#f8fafc)}
header{background:linear-gradient(135deg,#CD5D33,#F0A66E);color:#fff;padding:30px 20px 26px}
header .inner{max-width:1040px;margin:0 auto}
.kicker{font-size:.76rem;letter-spacing:.12em;text-transform:uppercase;font-weight:800;opacity:.9}
h1{font-size:clamp(1.5rem,4vw,2.2rem);line-height:1.25;margin:6px 0}
.meta{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
.meta span{background:rgba(255,255,255,.16);border:1px solid rgba(255,255,255,.3);border-radius:999px;padding:5px 11px;font-size:.8rem;font-weight:700}
main{max-width:1040px;margin:0 auto;padding:22px 16px 70px;display:grid;grid-template-columns:230px 1fr;gap:22px}
nav{position:sticky;top:16px;align-self:start;background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:12px;max-height:calc(100vh - 32px);overflow:auto}
nav h2{font-size:.76rem;text-transform:uppercase;letter-spacing:.08em;margin:0 0 10px;color:#64748b}
.toc-item{display:flex;justify-content:space-between;gap:8px;padding:8px 10px;border-radius:9px;text-decoration:none;color:#334155;font-size:.88rem;font-weight:700}
.toc-item:hover{background:#fff7ed}
.toc-item small{color:#94a3b8;font-weight:600;white-space:nowrap}
.card{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:22px;margin-bottom:18px;overflow-wrap:anywhere}
.section-label{font-size:.76rem;text-transform:uppercase;letter-spacing:.08em;color:#CD5D33;font-weight:800;margin-bottom:12px}
.section-label span{color:#94a3b8;text-transform:none;letter-spacing:0;margin-left:8px}
.card h2{margin-top:0;color:#9a3412}
.card h3{color:#334155}
.card table{width:100%;border-collapse:collapse;margin:14px 0}
.card th,.card td{border:1px solid #cbd5e1;padding:8px 10px;vertical-align:top;text-align:left}
.card th{background:#f1f5f9}
blockquote{margin:14px 0;padding:10px 14px;border-left:4px solid #CD5D33;background:#fff7ed}
.diagram-placeholder{margin:14px 0;padding:14px;border:1px dashed #CD5D33;border-radius:10px;background:#fff7ed;color:#7c2d12}
.source-ref{font-size:.83rem;color:#64748b;border-left:3px solid #CD5D33;padding-left:10px;margin-top:16px}
footer{max-width:1040px;margin:0 auto;padding:0 16px 50px;color:#64748b;font-size:.84rem}
@media(max-width:800px){main{grid-template-columns:1fr}nav{position:static;max-height:none}}
@media print{header{background:#fff;color:#000}header .meta span{background:#eee;border-color:#ccc}nav,.no-print{display:none}.card{break-inside:avoid;border:0;padding:0}}
</style>
</head>
<body>
<header><div class="inner"><div class="kicker">KhudKibook · AI Textbook Lab</div><h1>${esc(meta.title)}</h1><div class="meta"><span>${esc(meta.subject || meta.code)}</span><span>Code ${esc(meta.code)}</span><span>${esc(meta.mode || 'full-book')}</span>${meta.chapter ? `<span>Chapter ${esc(meta.chapter)}</span>` : ''}<span>${esc(meta.words || 0)} words</span><span>Published ${esc(new Date(meta.publishedAt).toLocaleDateString('en-IN'))}</span></div></div></header>
<main>
<nav><h2>Contents</h2>${toc}</nav>
<div>${body}</div>
</main>
<footer>Reviewed and published by ${esc(meta.publishedBy || 'KHUDKIBOOK')}. Cross-check formulas, diagrams, and exam scope with your official syllabus before exams.</footer>
</body>
</html>`;
}

function runBuild(script, args = []) {
    return execFileSync(process.execPath, [path.join(ROOT, 'scripts', script), ...args], {
        cwd: ROOT,
        encoding: 'utf8',
        maxBuffer: 100 * 1024 * 1024,
        timeout: 20 * 60 * 1000
    }).trim();
}

function main() {
    const jobId = String(arg('job', '')).replace(/[^a-zA-Z0-9_-]/g, '');
    const approvedBy = String(arg('approved-by', 'KHUDKIBOOK')).slice(0, 80) || 'KHUDKIBOOK';
    if (!jobId) throw new Error('--job is required');

    const jobDir = path.join(LAB_ROOT, jobId);
    const statusPath = path.join(jobDir, 'status.json');
    const bookPath = path.join(jobDir, 'book.json');
    const status = readJson(statusPath, null);
    const book = readJson(bookPath, null);
    if (!status || !book) throw new Error('Job not found or not generated');
    if (!['done', 'published'].includes(String(status.status))) {
        throw new Error(`Job is ${status.status || 'unknown'} — only completed jobs can be published`);
    }

    const code = String(book.code || status.code || '').replace(/[^a-zA-Z0-9-]/g, '');
    if (!code) throw new Error('Job has no subject code — publish skipped');
    const rawSections = Array.isArray(book.sections) ? book.sections : readJson(path.join(jobDir, 'sections.json'), []);
    if (!Array.isArray(rawSections) || !rawSections.length) throw new Error('No generated sections to publish');
    const sections = rawSections.map((s, i) => {
        const html = cleanHtml(s.html, i);
        return {
            from: Number(s.from) || 1,
            to: Number(s.to) || Number(s.from) || 1,
            html,
            words: Number(s.words) || wordCount(html)
        };
    });
    const totalWords = sections.reduce((n, s) => n + s.words, 0);

    const db = readJson(DB_PATH, null);
    if (!db) throw new Error('site_db.json not found');
    const siteUrl = String((db.config && db.config.siteUrl) || 'https://khudkibook.in').replace(/\/$/, '');
    const placements = [];
    for (const u of db.universities || []) {
        for (const d of u.domains || []) {
            for (const b of d.branches || []) {
                for (const s of b.semesters || []) {
                    for (const sub of s.subjects || []) {
                        if (String(sub.code) !== code) continue;
                        placements.push({ sub, branchLabel: `${u.name || ''} ${d.name || d.shortName || ''}`.trim() });
                    }
                }
            }
        }
    }
    if (!placements.length) throw new Error(`Subject ${code} not found in site_db.json`);

    const now = new Date().toISOString();
    const jobDirName = `lab-${jobId}`;
    const fileName = `${jobDirName}.html`;
    const pagePath = path.join(PUBLIC_BOOKS, code, fileName);
    const publicUrl = `${siteUrl}/books/${code}/${fileName}`;
    const meta = {
        jobId,
        code,
        title: String(book.title || status.title || 'AI Textbook').slice(0, 180),
        subject: String(book.subject || status.subject || '').slice(0, 180),
        language: String(book.language || 'Simple English').slice(0, 60),
        mode: String(book.mode || 'full-book').slice(0, 40),
        chapter: String(book.chapter || '').slice(0, 180),
        words: Number(book.words) || totalWords,
        publishedAt: now,
        publishedBy: approvedBy
    };

    const page = buildPage(meta, sections, siteUrl);
    fs.mkdirSync(path.dirname(pagePath), { recursive: true });
    fs.writeFileSync(pagePath, page);
    writeJson(path.join(PUBLIC_BOOKS, code, `${jobDirName}.json`), {
        code,
        subject: meta.subject,
        title: meta.title,
        jobId,
        publicUrl,
        words: meta.words,
        publishedAt: now,
        publishedBy: approvedBy,
        model: book.model || null,
        sections
    });

    const manifestPath = path.join(PUBLIC_BOOKS, code, 'book.json');
    const manifest = readJson(manifestPath, { code, subject: meta.subject, title: meta.title, units: [], pages: [], full: null });
    manifest.code = code;
    manifest.subject = manifest.subject || meta.subject;
    manifest.title = manifest.title || meta.title;
    manifest.updatedAt = now;
    manifest.labBooks = (Array.isArray(manifest.labBooks) ? manifest.labBooks : []).filter(x => String(x.jobId) !== jobId);
    manifest.labBooks.push({ jobId, title: meta.title, file: fileName, url: publicUrl, sections: sections.length, words: meta.words, publishedAt: now, publishedBy: approvedBy });
    writeJson(manifestPath, manifest);

    fs.writeFileSync(DB_BACKUP, JSON.stringify(db, null, 1));
    for (const { sub, branchLabel } of placements) {
        sub.materials = (sub.materials || []).filter(m => String(m.labJobId || '') !== jobId);
        sub.materials.push({
            type: 'book',
            label: `AI Textbook Lab: ${meta.title}`,
            link: publicUrl,
            year: 'all',
            language: String(meta.language || '').toLowerCase().includes('gujarati') ? 'gujarati' : 'english',
            source: `AI Textbook Lab | ${jobId} | ${branchLabel}`,
            ai: true,
            labJobId: jobId,
            approvedBy,
            approvedAt: now,
            publishedAt: now
        });
    }
    fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 1));

    runBuild('generate.js');
    runBuild('sync_to_app.js', ['--check']);
    runBuild('sync_to_app.js');

    writeJson(statusPath, {
        ...status,
        status: 'published',
        published: true,
        publishedAt: now,
        publishedBy: approvedBy,
        publicUrl,
        words: meta.words,
        catalogUrl: `${siteUrl}/main.json`,
        approval: { status: 'approved', approvedBy, approvedAt: now }
    });

    console.log(`✓ Published lab job ${jobId}`);
    console.log(`  page: ${publicUrl}`);
    console.log(`  placements: ${placements.length}`);
    console.log('  site + app catalog rebuilt');
}

if (require.main === module) {
    try { main(); } catch (err) { console.error(`[publish failed] ${err.message}`); process.exit(1); }
}

module.exports = { main, buildPage, cleanHtml };
