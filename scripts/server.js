const express = require('express');
const fs = require('fs');
const path = require('path');
const { exec, execFile, execFileSync } = require('child_process');
const multer = require('multer');
const { PDF_CACHE_VERSION } = require('./ai_book/build_solution_page');
const app = express();
const PORT = process.env.PORT || 3001;
// This application exposes unauthenticated build, crawl, content-editing and
// AI-job APIs for local development. Never bind it to a LAN/public interface.
const HOST = '127.0.0.1';
if (process.env.HOST && !['127.0.0.1', 'localhost', '::1'].includes(process.env.HOST)) {
    throw new Error('Refusing to expose the private Khudkibook admin server outside localhost.');
}

app.disable('x-powered-by');
app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-XSS-Protection', '1; mode=block');
    next();
});

// The template is a build source, not a public page. Keep it unreachable in
// local development too; Firebase Hosting also excludes templates/**.
app.use(['/templates', '/admin-panel'], (_req, res) => res.sendStatus(404));

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// API responses must always reflect live admin/paper state (no browser caching).
app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    next();
});

const PUBLIC_DIR = path.join(__dirname, '../public');

// Clean URLs (mirrors Firebase Hosting "cleanUrls": true) — /login serves login.html
app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const q = req.url.indexOf('?');
    const pathname = q === -1 ? req.url : req.url.slice(0, q);
    const query = q === -1 ? '' : req.url.slice(q);
    if (path.extname(pathname)) return next();
    const rel = path.normalize(pathname).replace(/^[/\\]+/, '');
    const candidate = path.join(PUBLIC_DIR, rel + '.html');
    if (candidate.startsWith(PUBLIC_DIR) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        req.url = pathname.replace(/\/$/, '') + '.html' + query;
    }
    next();
});

// Serve the public folder for content (site_db.json, generated pages)
app.use(express.static(PUBLIC_DIR, {
    maxAge: 0,
    setHeaders: (res, filePath) => {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    }
}));

// Serve the Admin Panel at /admin (never cache admin HTML/JS so fixes show up immediately)
app.use('/admin', express.static(path.join(__dirname, '../admin-panel'), {
    setHeaders: (res) => {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    }
}));

const DATA_FILE = path.join(__dirname, '../data/site_db.json');
const PDF_LAB_ROOT = path.join(__dirname, '../data/ai_books_lab');
const PDF_LAB_UPLOADS = path.join(PDF_LAB_ROOT, 'uploads');
const PDF_LAB_MAX_MB = Math.max(1, Math.min(1000, parseInt(process.env.PDF_LAB_MAX_MB || '250', 10) || 250));
fs.mkdirSync(PDF_LAB_UPLOADS, { recursive: true });
const pdfLabUpload = multer({
    storage: multer.diskStorage({
        destination: (_req, _file, cb) => cb(null, PDF_LAB_UPLOADS),
        filename: (_req, file, cb) => {
            const safe = String(file.originalname || 'upload.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');
            cb(null, `${Date.now()}_${Math.random().toString(36).slice(2,8)}_${safe}`);
        }
    }),
    limits: { fileSize: PDF_LAB_MAX_MB * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
        const ok = file.mimetype === 'application/pdf' || /\.pdf$/i.test(file.originalname || '');
        cb(ok ? null : new Error('Only PDF files are allowed'), ok);
    }
});
const pdfLabJobs = new Map(); // jobId -> child

// Get Database Endpoint (Admin only)
app.get('/api/db', (req, res) => {
    if (fs.existsSync(DATA_FILE)) {
        res.sendFile(DATA_FILE);
    } else {
        res.status(404).json({ status: 'error', message: 'Database file not found at data/site_db.json' });
    }
});

// Save Database Endpoint
app.post('/api/save', (req, res) => {
    try {
        const newData = JSON.stringify(req.body, null, 2);
        fs.writeFileSync(DATA_FILE, newData);
        console.log("Database updated via Private Admin Panel.");
        res.json({ status: 'success', message: 'Database saved successfully!' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ status: 'error', message: err.message });
    }
});

// Build Site Endpoint
app.post('/api/build', (req, res) => {
    console.log("Triggering site generation...");
    exec('node scripts/generate.js', { maxBuffer: 10 * 1024 * 1024 }, (error, stdout, stderr) => {
        if (error) {
            console.error(error);
            return res.status(500).json({ status: 'error', message: stderr });
        }
        console.log(stdout);
        res.json({ status: 'success', message: 'Site generated successfully!' });
    });
});

// Import crawler lazily to keep startup cheap
let crawler = null;
function getCrawler() {
    if (!crawler) crawler = require('./crawler/gtu_crawler');
    return crawler;
}

function validateCrawlRequest(type, payload) {
    const allowed = {
        notices: ['limit'],
        syllabus: ['limit', 'subjectCodes', 'delay'],
        papers: ['limit', 'subjectCodes', 'years', 'extypes', 'delay'],
        sync: ['limit', 'subjectCodes', 'years', 'paperLimit', 'syllabusLimit', 'noticesLimit', 'skipNotices', 'skipSyllabus', 'skipPapers', 'delay']
    };
    const keys = allowed[type] || [];
    const clean = {};
    for (const k of keys) {
        if (payload[k] !== undefined) clean[k] = payload[k];
    }
    const intFields = ['limit', 'paperLimit', 'syllabusLimit', 'noticesLimit', 'delay'];
    for (const f of intFields) {
        if (clean[f] !== undefined && typeof clean[f] === 'string') clean[f] = parseInt(clean[f], 10);
    }
    return clean;
}

function streamCrawlLogs(res, logFn) {
    const logs = [];
    const send = (msg) => {
        logs.push(msg);
        try { res.write(`data: ${JSON.stringify({ log: msg })}\n\n`); } catch (e) { /* client closed */ }
    };
    const opts = { log: send };
    logFn(opts)
        .then(() => {
            try {
                res.write(`data: ${JSON.stringify({ status: 'done', logs })}\n\n`);
                res.end();
            } catch (e) { /* ignore */ }
        })
        .catch(err => {
            try {
                res.write(`data: ${JSON.stringify({ status: 'error', message: err.message, logs })}\n\n`);
                res.end();
            } catch (e) { /* ignore */ }
        });
}

function startCrawl(type, pay) {
    const c = getCrawler();
    switch (type) {
        case 'notices':
            return c.runNotices(pay).then(notices => ({ count: notices.length, notices }));
        case 'syllabus':
            return c.runSyllabus(pay).then(syllabus => ({ count: syllabus.length, syllabus }));
        case 'papers':
            return c.runPapers(pay).then(papers => ({ count: papers.length, papers }));
        case 'sync':
            return c.runSync(pay);
        default:
            throw new Error('Unknown crawl type');
    }
}

for (const type of ['notices', 'syllabus', 'papers', 'sync']) {
    app.post(`/api/crawl/${type}`, (req, res) => {
        console.log(`/api/crawl/${type} triggered`);
        const pay = validateCrawlRequest(type, req.body || {});
        const acceptSSE = (req.headers.accept || '').includes('text/event-stream');
        if (acceptSSE) {
            res.setHeader('Content-Type', 'text/event-stream');
            res.setHeader('Cache-Control', 'no-cache');
            res.setHeader('Connection', 'keep-alive');
            res.flushHeaders();
            streamCrawlLogs(res, (opts) => startCrawl(type, { ...pay, ...opts }));
        } else {
            startCrawl(type, pay)
                .then(result => res.json({ status: 'success', ...result }))
                .catch(err => res.status(500).json({ status: 'error', message: err.message }));
        }
    });
}

// Academic calendar sync: rebuild from official GTU academic-calendar circulars.
app.post('/api/calendar/sync', (req, res) => {
    console.log('/api/calendar/sync triggered');
    const { buildCalendar } = require('./monitor/academic_calendar');
    buildCalendar({ log: (m) => console.log(String(m)), limit: 60, force: !!req.body?.force })
        .then(result => res.json({ status: 'success', ...result }))
        .catch(err => res.status(500).json({ status: 'error', message: err.message }));
});

// ============================ Phase 4: AI Book Job Runner ============================
const { spawn } = require('child_process');
const crypto = require('crypto');

const AI_JOBS_FILE = path.join(__dirname, '../data/ai_jobs.json');
const AI_CONFIG_FILE = path.join(__dirname, '../data/server-config.json');
const AI_RUN_SCRIPT = path.join(__dirname, 'ai_book', 'run_subject.js');
const AI_BOOK_DEFS = path.join(__dirname, '../data/ai_books');
const AI_PUBLIC_BOOKS = path.join(__dirname, '../public/books');
const { analyzeMermaid, repairMarkdown } = require('./ai_book/mermaid_fix');
const { listPapers, paperId, subjectMeta } = require('./ai_book/parse_paper');

function loadAiConfig() {
  try { return JSON.parse(fs.readFileSync(AI_CONFIG_FILE, 'utf8')); } catch (_) {
    return { ai: { backend: 'local', local: { host: 'http://localhost:11434', model: 'qwen2.5:7b', paperModel: 'qwen2.5:3b', paperMaxTokens: 900, guModel: 'aya-expanse:8b', retryBrokenDiagrams: true }, race: { host: '', model: 'qwen2.5:14b', paperModel: 'qwen2.5:14b', paperMaxTokens: 900, guModel: 'aya-expanse:8b', retryBrokenDiagrams: true } } };
  }
}
let aiConfig = loadAiConfig();
function saveAiConfig() { fs.writeFileSync(AI_CONFIG_FILE, JSON.stringify(aiConfig, null, 2)); }

// Resolve the effective Ollama host/model for a job backend.
function backendSettings(job) {
  const backend = String(job.backend === 'race' ? 'race' : 'local');
  const cfg = (aiConfig.ai && aiConfig.ai[backend]) || {};
  const host = cfg.host || (backend === 'race' ? '' : 'http://localhost:11434');
  const isPaper = job && job.type === 'papersolution';
  return {
    backend,
    host,                       // '' for race = not configured yet
    model: (isPaper && cfg.paperModel) || cfg.model || process.env.OLLAMA_MODEL || 'qwen2.5:7b',
    paperMaxTokens: Math.max(256, Math.min(4096, parseInt(cfg.paperMaxTokens, 10) || 900)),
    guModel: cfg.guModel || process.env.OLLAMA_GU_MODEL || 'aya-expanse:8b',
    retry: cfg.retryBrokenDiagrams
  };
}

// Fast, read-only quality probe used by the admin catalog. It intentionally
// checks the source files and the rendered full book, not just job status:
// cached generations can be "done" while a malformed diagram or raw LaTeX is
// still present.
function scanBookQuality(code) {
  const dataDir = path.join(AI_BOOK_DEFS, String(code));
  const publicDir = path.join(AI_PUBLIC_BOOKS, String(code));
  const sourceFiles = [];
  try {
    for (const f of fs.readdirSync(dataDir)) if (/\.md$/i.test(f)) sourceFiles.push(path.join(dataDir, f));
  } catch (_) {}
  const raw = sourceFiles.map(p => { try { return fs.readFileSync(p, 'utf8'); } catch (_) { return ''; } }).join('\n');
    const rawLatex = /\\(?:text|mathbf|mathrm|frac|begin\{|end\{|times|cdot)|\\-[0-9]/.test(raw);
  let diagrams = 0, brokenDiagrams = 0;
  try {
    const report = analyzeMermaid(repairMarkdown(raw).md);
    diagrams = report.count;
    brokenDiagrams = report.blocks.filter(b => !b.ok).length;
  } catch (_) {}
  const full = path.join(publicDir, 'full-book.html');
  let hasCover = false, hasFrontMatter = false;
  try {
    const html = fs.readFileSync(full, 'utf8');
    hasCover = html.includes('kb-book-cover') && html.includes('KHUDKIBOOK');
    hasFrontMatter = html.includes('kb-overview') && html.includes('kb-syllabus');
  } catch (_) {}
  const issues = [];
  if (rawLatex) issues.push('raw-formula');
  if (brokenDiagrams) issues.push(`${brokenDiagrams}-diagram${brokenDiagrams === 1 ? '' : 's'}`);
  if (fs.existsSync(full) && !hasCover) issues.push('missing-cover');
  if (fs.existsSync(full) && !hasFrontMatter) issues.push('missing-overview');
  return { status: issues.length ? 'review' : 'ready', issues, diagrams, brokenDiagrams, hasCover, hasFrontMatter };
}

const AI_STEP_SETS = {
    syllabus: ['syllabus'],
    fullbook: ['syllabus', 'generate', 'translate', 'build', 'fullbook', 'patch', 'rebuild', 'manifest'],
    unit: ['generate', 'build', 'patch', 'manifest'],
    regen: ['generate', 'build', 'patch', 'manifest'],
    gu: ['translate', 'build', 'manifest'],
    papersolution: ['parse', 'generate', 'build'],
    publish: ['pdf', 'patch', 'rebuild', 'sync', 'manifest']
};

const AI_LOG_LIMIT = 300;
let aiJobs = [];
let aiRunning = null;
let aiPublishRunning = null;
const aiListeners = {};   // jobId -> Set of callbacks
const aiChilds = {};      // jobId -> child process

function loadAiJobs() {
    try {
        aiJobs = JSON.parse(fs.readFileSync(AI_JOBS_FILE, 'utf8'));
        let trimmed = false;
        for (const j of aiJobs) {
            if (Array.isArray(j.logs) && j.logs.length > AI_LOG_LIMIT) {
                j.logs = j.logs.slice(-AI_LOG_LIMIT);
                trimmed = true;
            }
        }
        if (trimmed) saveAiJobs();
    } catch (_) { aiJobs = []; }
}
function saveAiJobs() {
    fs.mkdirSync(path.dirname(AI_JOBS_FILE), { recursive: true });
    fs.writeFileSync(AI_JOBS_FILE, JSON.stringify(aiJobs, null, 1));
}
loadAiJobs();
// A server restart orphans any "running" job — mark it interrupted so the
// single slot frees up and stale jobs never wedge the queue.
for (const j of aiJobs) {
    if (j.status === 'running') {
        j.status = 'interrupted';
        j.error = 'Server restarted — job interrupted';
        j.finishedAt = new Date().toISOString();
    }
}
if (aiJobs.some(j => j.status === 'interrupted')) saveAiJobs();

function emitAi(id, patch) {
    const fns = aiListeners[id];
    if (fns) [...fns].forEach(f => { try { f(patch, id); } catch (_) { /* ignore */ } });
}
function attachAi(id, fn) {
    (aiListeners[id] = aiListeners[id] || new Set()).add(fn);
    return () => (aiListeners[id] || new Set()).delete(fn);
}
function aiLog(job, msg) {
    job.logs = [...(job.logs || []), msg].slice(-AI_LOG_LIMIT);
    emitAi(job.id, { logs: [msg], progress: job.progress, stepLabel: job.stepLabel, status: job.status });
}
function jobTick(job, patch) {
    Object.assign(job, patch);
    saveAiJobs();
    emitAi(job.id, patch);
}

function wipeUnitCache(code, units) {
    const dataDir = path.join(AI_BOOK_DEFS, String(code));
    if (!fs.existsSync(dataDir)) return;
    const statePath = path.join(dataDir, 'state.json');
    let state = {};
    try { state = JSON.parse(fs.readFileSync(statePath, 'utf8')); } catch (_) { /* ignore */ }
    for (const n of units) {
        const prefix = `unit${n}:`;
        const toDelete = new Set([]);
        for (const k of Object.keys(state)) {
            if (!k.startsWith(prefix)) continue;
            const fileKey = `${k}:file`;
            if (state[fileKey] && String(state[fileKey]).startsWith('part-')) toDelete.add(state[fileKey]);
            delete state[k]; delete state[fileKey];
        }
        toDelete.forEach(f => { const p = path.join(dataDir, f); if (fs.existsSync(p)) fs.unlinkSync(p); });
        for (const f of [`unit-${n}.md`, `unit-${n}.gu.md`]) {
            const p = path.join(dataDir, f); if (fs.existsSync(p)) fs.unlinkSync(p);
        }
    }
    fs.writeFileSync(statePath, JSON.stringify(state, null, 2));
}

function runJobArgs(job) {
    if (job.type === 'papersolution' || job.type === 'publish') {
        const args = ['scripts/ai_book/run_paper.js', '--code', String(job.code), '--paper', String(job.paper || paperId(job.label, job.year, job.link))];
        if (job.link) args.push('--link', String(job.link));
        if (job.label) args.push('--label', String(job.label));
        if (job.year) args.push('--year', String(job.year));
        if (job.regen && job.type === 'papersolution') args.push('--force');
        const steps = job.type === 'publish' ? AI_STEP_SETS.publish : AI_STEP_SETS.papersolution;
        args.push('--steps', steps.join(','));
        return args;
    }
    const args = ['scripts/ai_book/run_subject.js', '--code', String(job.code)];
    if (job.gu) args.push('--gu');
    if (job.units && job.units.length) args.push('--units', job.units.join(','));
    args.push('--steps', (job.steps || AI_STEP_SETS[job.type] || []).join(','));
    return args;
}

function finishAiJob(job, status, message, offline = false) {
    job.status = status;
    job.finishedAt = new Date().toISOString();
    job.stepLabel = message || job.stepLabel;
    if (status === 'done') job.progress = 100;
    job.error = (status === 'error' || status === 'cancelled') ? message : undefined;
    delete aiChilds[job.id];
    saveAiJobs();
    emitAi(job.id, { status: job.status, finishedAt: job.finishedAt, progress: job.progress, error: job.error, stepLabel: job.stepLabel });
    if (offline) {
        aiPublishRunning = null;
        sweepOffline();
    } else {
        aiRunning = null;
        sweepAi();
    }
}

function enqueuePublishJob(job) {
    const duplicate = aiJobs.find(j => j.type === 'publish' && j.code === job.code && j.paper === job.paper && ['queued', 'running'].includes(j.status));
    if (duplicate) return duplicate;
    const publish = {
        id: 'ai_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8),
        type: 'publish',
        code: job.code,
        paper: job.paper,
        link: job.link || null,
        label: job.label || null,
        year: job.year || null,
        regen: false,
        backend: 'local',
        status: 'queued',
        progress: 0,
        stepIndex: 0,
        stepCount: AI_STEP_SETS.publish.length,
        stepLabel: 'queued',
        logs: [],
        steps: AI_STEP_SETS.publish,
        createdAt: new Date().toISOString(),
        cancelRequested: false,
        sourceJobId: job.id
    };
    aiJobs.push(publish);
    saveAiJobs();
    sweepOffline();
    return publish;
}

function spawnAiJob(job) {
    const offline = job.type === 'publish';
    if (job.type === 'regen' && job.units) wipeUnitCache(job.code, job.units);
    job.status = 'running';
    job.progress = 0;
    job.stepIndex = 0;
    job.stepCount = Math.max(1, (job.steps || []).length);
    job.stepLabel = 'starting';
    job.startedAt = new Date().toISOString();
    job.logs = job.logs || [];
    saveAiJobs();

    const settings = backendSettings(job);
    if (settings.backend === 'race' && !settings.host) {
      return finishAiJob(job, 'error', 'Race GPU host not configured — add ai.race.host in data/server-config.json (e.g. http://<pod-ip>:11434)');
    }

    const args = runJobArgs(job);
    const childEnv = {
      ...process.env,
      OLLAMA_HOST: settings.host,
      OLLAMA_MODEL: settings.model,
      OLLAMA_GU_MODEL: settings.guModel,
      PAPER_SOLUTION_MAX_TOKENS: String(settings.paperMaxTokens),
      PAPER_SOLUTION_VERIFY: process.env.PAPER_SOLUTION_VERIFY || '0',
      RETRY_BROKEN_DIAGRAMS: settings.retry ? '1' : '0'
    };
    const child = spawn(process.execPath, args, { cwd: path.join(__dirname, '..'), env: childEnv });
    aiChilds[job.id] = child;

    emitAi(job.id, { status: 'running', startedAt: job.startedAt });

    const outBuf = { data: '' };
    child.stdout.on('data', d => {
        outBuf.data += d.toString();
        const lines = outBuf.data.split('\n');
        outBuf.data = lines.pop();
        for (const raw of lines) {
            const line = raw.trim();
            if (!line) continue;
            const m = line.match(/^── (.+?) ──$/);
            if (m) {
                job.stepIndex = Math.min(job.stepIndex + 1, job.stepCount);
                jobTick(job, { stepLabel: m[1], progress: Math.min(95, Math.round((job.stepIndex / job.stepCount) * 100)) });
            }
            aiLog(job, line);
        }
        if (job.cancelRequested) child.kill('SIGTERM');
    });
    child.stderr.on('data', d => aiLog(job, d.toString().trim()));

    child.on('error', err => finishAiJob(job, 'error', err.message || 'spawn error', offline));
    child.on('close', code => {
        if (job.cancelRequested) return finishAiJob(job, 'cancelled', 'Cancelled by admin', offline);
        const ok = code === 0 && statusLine(job) !== 'error';
        if (ok && job.type === 'papersolution') {
            const publish = enqueuePublishJob(job);
            aiLog(job, `Offline publish queued: ${publish.id}`);
        }
        finishAiJob(job, ok ? 'done' : 'error', code === 0 ? 'completed' : `exit code ${code}`, offline);
    });
}
function statusLine(job) { return job.error || ''; }

function sweepAi() {
    if (aiRunning) {
        const cur = aiJobs.find(j => j.id === aiRunning);
        if (!cur) aiRunning = null; // job list changed
        else if (!aiChilds[cur.id]) {
            // child never spawned (crash/restart orphan) — close it out
            aiRunning = null;
            finishAiJob(cur, 'interrupted', 'Job process lost — interrupted');
        } else return;
    }
    const next = aiJobs.find(j => j.status === 'queued' && !j.cancelRequested && j.type !== 'publish');
    if (!next) return;
    aiRunning = next.id;
    spawnAiJob(next);
}
setInterval(sweepAi, 4000);

function sweepOffline() {
    if (aiPublishRunning) {
        const cur = aiJobs.find(j => j.id === aiPublishRunning);
        if (!cur) aiPublishRunning = null;
        else if (!aiChilds[cur.id]) {
            aiPublishRunning = null;
            finishAiJob(cur, 'interrupted', 'Job process lost — interrupted', true);
        } else return;
    }
    const next = aiJobs.find(j => j.status === 'queued' && !j.cancelRequested && j.type === 'publish');
    if (!next) return;
    aiPublishRunning = next.id;
    spawnAiJob(next);
}
setInterval(sweepOffline, 4000);

function enqueueAiJob(body) {
    const types = new Set(Object.keys(AI_STEP_SETS));
    const type = String(body.type || '');
    if (!types.has(type)) return { error: `type must be one of: ${[...types].join(', ')}` };
    const code = String(body.code || '').trim();
    // Numeric diploma codes (4300001) and alphanumeric degree codes (BE02000011) are both valid.
    if (!/^[A-Za-z][A-Za-z0-9\-]{0,14}$/.test(code) && !/^\d{5,8}$/.test(code)) {
        return { error: 'code must be a GTU subject code, e.g. 4360302 (diploma) or BE02000011 (degree)' };
    }
    if (type === 'fullbook' && body.units) return { error: 'fullbook generates every unit — do not pass units' };
    const units = body.units && body.units.length ? body.units.map(Number).filter(Boolean) : null;
    if (type !== 'fullbook' && type !== 'syllabus' && type !== 'papersolution' && type !== 'publish' && (!units || !units.length)) return { error: `type ${type} needs --units (comma separated unit numbers)` };
    if (type === 'gu' && !body.gu) body.gu = true; // gu jobs imply gu
    if ((type === 'papersolution' || type === 'publish') && !body.paper && !body.link) return { error: `${type} needs a paper id (from /api/ai/papers/:code) or a PDF link` };

    const id = 'ai_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
    const backend = type === 'publish' ? 'local' : String(body.backend === 'race' ? 'race' : (aiConfig.ai && aiConfig.ai.backend) || 'local');
    const job = {
        id,
        type,
        code,
        units,
        gu: !!body.gu,
        paper: body.paper ? String(body.paper) : (body.link ? paperId(body.label, body.year, body.link) : null),
        link: body.link ? String(body.link) : null,
        label: body.label ? String(body.label) : null,
        year: body.year ? String(body.year) : null,
        regen: !!body.regen,
        backend,
        status: 'queued',
        progress: 0,
        stepIndex: 0,
        stepCount: (AI_STEP_SETS[type] || []).length,
        stepLabel: 'queued',
        logs: [],
        steps: AI_STEP_SETS[type],
        createdAt: new Date().toISOString(),
        cancelRequested: false
    };
    aiJobs.push(job);
    saveAiJobs();
    if (type === 'publish') sweepOffline(); else sweepAi();
    return { job };
}

function buildAiCatalog() {
    const db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    // memoized dir scan of generated books
    let booksDir;
    try { booksDir = fs.readdirSync(AI_PUBLIC_BOOKS); } catch (_) { booksDir = []; }
    const aiState = {};
    for (const code of booksDir) {
        let files = [];
        try { files = fs.readdirSync(path.join(AI_PUBLIC_BOOKS, code)); } catch (_) { /* ignore */ }
        aiState[code] = {
            units: files.filter(f => /^unit-\d+\.html$/.test(f)).map(f => +f.match(/^unit-(\d+)\.html$/)[1]).sort((a, b) => a - b),
            gu: files.filter(f => /^unit-\d+-gu\.html$/.test(f)).map(f => +f.match(/^unit-(\d+)-gu\.html$/)[1]).sort((a, b) => a - b),
            full: files.includes('full-book.html'),
            fullGu: files.includes('full-book-gu.html')
        };
    }

    // unitdef.json (parsed syllabus) is the source of truth for the unit list
    let aiDefs = {};
    try { for (const code of fs.readdirSync(AI_BOOK_DEFS)) {
        const p = path.join(AI_BOOK_DEFS, code, 'unitdef.json');
        if (!fs.existsSync(p)) continue;
        try { const d = JSON.parse(fs.readFileSync(p, 'utf8')); if (d && Array.isArray(d.units) && d.units.length) aiDefs[code] = d; } catch (_) { /* ignore */ }
    } } catch (_) { /* ignore */ }

    // Group placements by subject code. The same code (e.g. BE02000011 across
    // 41 branches) shares ONE book and ONE syllabus — never clone per branch.
    const groups = new Map();
    for (const u of db.universities || []) for (const d of u.domains || []) for (const b of d.branches || []) for (const s of b.semesters || []) {
        for (const sub of s.subjects || []) {
            const code = String(sub.code || '').trim();
            if (!code) continue;
            let g = groups.get(code);
            if (!g) {
                g = { code, name: sub.name || `Subject ${code}`, slug: sub.slug || code, page: null, placements: 0, realBook: false, hasSyllabus: false, hasPapers: false, hasSolutions: false, solutionCount: 0, paperLinks: new Set(), branchList: [], placementList: [] };
                groups.set(code, g);
            }
            g.placements++;
            const mats = sub.materials || [];
            if (mats.some(m => m.type === 'book' && !/syallbus/i.test(m.link || '') && !/syllabus/i.test(m.label || ''))) g.realBook = true;
            if (mats.some(m => /syallbus|syllabus/i.test((m.link || '') + ' ' + (m.label || '')))) g.hasSyllabus = true;
            if (mats.some(m => m.type === 'paper' || /paper/i.test(m.label || ''))) g.hasPapers = true;
            for (const m of mats) {
                if (m.type === 'paper' && m.link) g.paperLinks.add(m.link);
                if ((m.type === 'solution' || m.solution === true) && m.ai === true) { g.hasSolutions = true; g.solutionCount++; }
            }
            if (g.page === null) g.page = `/${b.id || ''}/${s.id || ''}/${(sub.slug || code)}.html`;
            const branchLabel = `${u.name || ''} ${b.name || b.shortName || ''}  ·  ${s.name || ''}`.trim();
            if (g.branchList.length < 60 && !g.branchList.includes(branchLabel)) g.branchList.push(branchLabel);
            const placementKey = `${u.id || u.name}|${d.id || d.name}|${b.id || b.name}|${s.id || s.name}`;
            if (!g.placementList.some(p => p.key === placementKey)) g.placementList.push({
                key: placementKey,
                universityId: u.id || '', university: u.name || '',
                domainId: d.id || '', domain: d.name || '',
                branchId: b.id || '', branch: b.name || b.shortName || '',
                semesterId: s.id || '', semester: s.name || ''
            });
        }
    }

    const out = [];
    for (const g of groups.values()) {
        const code = g.code;
        const ai = aiState[code] || { units: [], gu: [], full: false, fullGu: false };
        out.push({
            ...g,
            page: g.page || `#`,
            branch: g.branchList.join(' · '),
            branchCount: g.placements,
            kind: /^\d+$/.test(code) ? 'diploma' : 'degree',
            aiUnits: ai.units,
            aiGu: ai.gu,
            aiFull: ai.full,
            hasSolutions: !!g.hasSolutions,
            solutionCount: g.solutionCount,
            paperCount: g.paperLinks.size,
            aiFullGu: ai.fullGu,
            unitsKnown: !!aiDefs[code],
            unitCount: aiDefs[code] ? aiDefs[code].units.length : (ai.units.length ? Math.max(...ai.units) : 0),
            unitTitles: aiDefs[code] ? aiDefs[code].units.map(x => ({ n: x.n, title: x.title, marks: x.marks || null })) : []
            ,quality: scanBookQuality(code)
        });
    }
    return out;
}

// ---- endpoints ----
// Lightweight branch/semester index for the paper-solution browser. Keep this
// separate from the AI book catalog: that catalog also scans every generated
// book for quality issues and is much heavier than this navigation view needs.
app.get('/api/ai/paper-browser', (req, res) => {
    try {
        const db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
        const domainId = String(req.query.domain || '');
        const branchId = String(req.query.branch || '');
        const semesterId = String(req.query.semester || '');
        const withPapers = !!(domainId && branchId && semesterId);
        const groups = new Map();
        for (const u of db.universities || []) for (const d of u.domains || []) for (const b of d.branches || []) for (const s of b.semesters || []) {
            if (domainId && String(d.id || d.name) !== domainId) continue;
            if (branchId && String(b.id || b.name) !== branchId) continue;
            if (semesterId && String(s.id || s.name) !== semesterId) continue;
            for (const sub of s.subjects || []) {
                const code = String(sub.code || '').trim();
                if (!code) continue;
                let g = groups.get(code);
                if (!g) { g = { code, name: sub.name || `Subject ${code}`, placementList: [] }; groups.set(code, g); }
                const key = `${u.id || u.name}|${d.id || d.name}|${b.id || b.name}|${s.id || s.name}`;
                if (!g.placementList.some(p => p.key === key)) g.placementList.push({
                    key, universityId: u.id || '', university: u.name || '',
                    domainId: d.id || '', domain: d.name || '',
                    branchId: b.id || '', branch: b.name || b.shortName || '',
                    semesterId: s.id || '', semester: s.name || ''
                });
            }
        }
        const subjects = [...groups.values()].sort((a, b) => a.name.localeCompare(b.name) || a.code.localeCompare(b.code));
        if (withPapers) for (const subject of subjects) subject.papers = listPapers(subject.code);
        res.json({ status: 'success', subjects });
    } catch (err) {
        res.status(500).json({ status: 'error', message: err.message });
    }
});

app.get('/api/ai/catalog', (req, res) => {
    try {
        let cat = buildAiCatalog();
        const q = String(req.query.q || '').toLowerCase();
        if (q) cat = cat.filter(x => String(x.code).toLowerCase().includes(q) || x.name.toLowerCase().includes(q) || x.branch.toLowerCase().includes(q));
        const filter = String(req.query.filter || '');
        if (filter === 'missing') cat = cat.filter(x => !x.aiUnits.length);
        else if (filter === 'core') cat = cat.filter(x => x.realBook || x.aiUnits.length || x.hasSyllabus);
        else if (filter === 'diploma') cat = cat.filter(x => x.kind === 'diploma');
        else if (filter === 'degree') cat = cat.filter(x => x.kind === 'degree');
        const want = req.query.badge ? String(req.query.badge) : null;
        if (want === 'papers') cat = cat.filter(x => x.hasPapers);
        if (want === 'solutions') cat = cat.filter(x => x.hasSolutions);
        if (want === 'ai') cat = cat.filter(x => x.aiUnits.length);
        if (want === 'full') cat = cat.filter(x => x.aiFull);
        if (want === 'syllabus') cat = cat.filter(x => x.hasSyllabus);
        if (want === 'real') cat = cat.filter(x => x.realBook);
        cat.sort((a, b) => (b.realBook || 0) - (a.realBook || 0) || (b.aiUnits.length || 0) - (a.aiUnits.length || 0) || (b.branchCount || 0) - (a.branchCount || 0) || a.code.localeCompare(b.code));
        const limit = Math.max(1, Math.min(2000, parseInt(req.query.limit, 10) || 300));
        const placements = cat.reduce((t, x) => t + (x.branchCount || 0), 0);
        res.json({ status: 'success', total: cat.length, placements, subjects: cat.slice(0, limit) });
    } catch (err) {
        res.status(500).json({ status: 'error', message: err.message });
    }
});

app.get('/api/ai/papers/:code', (req, res) => {
    try {
        const code = String(req.params.code);
        const meta = subjectMeta(code);
        res.json({ status: 'success', code, subject: meta.subject || '', papers: listPapers(code) });
    } catch (err) {
        res.status(500).json({ status: 'error', message: err.message });
    }
});

app.get('/api/ai/papers/:code/:paper/pdf', (req, res) => {
    const code = String(req.params.code);
    const paper = String(req.params.paper);
    if (!/^[a-z0-9-]+$/i.test(code) || !/^[a-z0-9-]+$/i.test(paper)) {
        return res.status(400).json({ status: 'error', message: 'Invalid subject code or paper id' });
    }
    const pdf = path.join(__dirname, '../public/papers', code, `${paper}.pdf`);
    if (!fs.existsSync(pdf)) {
        return res.status(404).json({ status: 'error', message: 'Solution PDF is not generated yet' });
    }
    res.set('Content-Type', 'application/pdf');
    res.set('Cache-Control', 'private, max-age=3600');
    res.set('X-Content-Type-Options', 'nosniff');
    return res.sendFile(pdf);
});

app.post('/api/ai/deploy-hosting', (req, res) => {
    execFile(process.execPath, [path.join(__dirname, 'deploy_hosting.js')], {
        cwd: path.join(__dirname, '..'), maxBuffer: 20 * 1024 * 1024, encoding: 'utf8'
    }, (err, stdout, stderr) => {
        const out = String(stdout || '').trim();
        const errOut = String(stderr || '').trim();
        if (err) {
            const tail = (errOut || out || err.message).split('\n').slice(-6).join('\n');
            return res.status(500).json({ status: 'error', message: tail || 'Hosting deploy failed' });
        }
        const lines = (out + '\n' + errOut).trim().split('\n').filter(Boolean);
        const summary = lines.find(l => l.includes('Deployed hosting:main')) || lines.slice(-1)[0] || 'Hosting deployed';
        res.json({ status: 'success', message: summary, output: lines.slice(-4) });
    });
});

app.post('/api/ai/papers/:code/review', (req, res) => {
    try {
        const code = String(req.params.code);
        const paper = String(req.body.paper || '');
        if (!/^[a-z0-9-]+$/i.test(code) || !/^[a-z0-9-]+$/i.test(paper)) {
            return res.status(400).json({ status: 'error', message: 'Invalid subject code or paper id' });
        }
        const defPath = path.join(__dirname, '../data/ai_papers', code, paper, 'paperdef.json');
        if (!fs.existsSync(defPath)) return res.status(404).json({ status: 'error', message: 'Paper not generated yet' });
        const def = JSON.parse(fs.readFileSync(defPath, 'utf8'));
        def.reviewed = req.body.reviewed !== false;
        def.reviewedBy = String(req.body.reviewedBy || 'KHUDKIBOOK').slice(0, 80);
        def.reviewedAt = new Date().toISOString();
        fs.writeFileSync(defPath, JSON.stringify(def, null, 2));

        const dbPath = path.join(__dirname, '../data/site_db.json');
        if (fs.existsSync(dbPath)) {
            const db = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
            let changed = false;
            const siteUrl = String((db.config && db.config.siteUrl) || 'https://khudkibook.in').replace(/\/$/, '');
            const link = `${siteUrl}/papers/${code}/${paper}.pdf?v=${PDF_CACHE_VERSION}`;
            const solutionKey = (value) => {
                const s = String(value || '');
                const m = s.match(/\/papers\/([^/?#]+)\/([a-z0-9-]+)\.(?:pdf|html)/i);
                return m ? `/papers/${m[1]}/${m[2]}`.toLowerCase() : s.split('?')[0];
            };
            const legacyLinks = [
                `/papers/${code}/${paper}.html`,
                `/api/ai/papers/${code}/${paper}/pdf`,
                `asset:solutions/${code}-${paper}.pdf`
            ];
            const isSolutionLink = (value) => {
                const s = String(value || '');
                return solutionKey(s) === solutionKey(link) || legacyLinks.some(x => s === x || s === `${siteUrl}${x}`);
            };
            for (const u of db.universities || []) for (const d of u.domains || []) for (const b of d.branches || []) for (const s of b.semesters || []) for (const sub of s.subjects || []) {
                if (!(sub.materials || []).some(m => m.solution === true && isSolutionLink(m.link))) continue;
                const kept = new Set();
                sub.materials = sub.materials.filter(m => {
                    if (m.solution !== true || !isSolutionLink(m.link)) return true;
                    if (kept.has('solution')) return false;
                    kept.add('solution');
                    const cleanedLabel = String(m.label || '').replace(/ \(AI\)$/, '');
                    if (m.link !== link || m.label !== cleanedLabel) {
                        m.link = link;
                        m.label = cleanedLabel;
                        changed = true;
                    }
                    return true;
                });
            }
            if (changed) fs.writeFileSync(dbPath, JSON.stringify(db, null, 1));
        }

        const output = execFileSync(process.execPath, [path.join(__dirname, 'ai_book', 'build_solution_page.js'), '--code', code, '--paper', paper, '--publish'], {
            cwd: path.join(__dirname, '..'), encoding: 'utf8'
        });
        const pdfOutput = execFileSync(process.execPath, [path.join(__dirname, 'ai_book', 'build_app_solution_pdf.js'), '--code', code, '--paper', paper], {
            cwd: path.join(__dirname, '..'), encoding: 'utf8'
        });
        execFileSync(process.execPath, [path.join(__dirname, 'generate.js')], {
            cwd: path.join(__dirname, '..'), encoding: 'utf8'
        });
        execFileSync(process.execPath, [path.join(__dirname, 'sync_to_app.js')], {
            cwd: path.join(__dirname, '..'), encoding: 'utf8'
        });
        res.json({ status: 'success', paper, reviewed: def.reviewed, reviewedBy: def.reviewedBy, output: [...output.trim().split('\n').slice(-2), ...pdfOutput.trim().split('\n').slice(-1)] });
    } catch (err) {
        res.status(500).json({ status: 'error', message: err.stderr ? String(err.stderr).trim() : err.message });
    }
});

app.get('/api/ai/books/:code/quality', (req, res) => {
    try {
        res.json({ status: 'success', code: String(req.params.code), quality: scanBookQuality(req.params.code) });
    } catch (err) {
        res.status(500).json({ status: 'error', message: err.message });
    }
});

app.get('/api/ai/jobs', (req, res) => res.json({
    status: 'success',
    running: aiRunning,
    jobs: aiJobs.map(j => {
        const { logs, ...meta } = j;
        return meta;
    })
}));

// ---- AI config (backend toggle: local vs race) ----
app.get('/api/ai/config', (req, res) => {
    res.json({ status: 'success', config: aiConfig });
});

app.get('/api/ai/config/test', async (req, res) => {
    const backend = String(req.query.backend || (aiConfig.ai && aiConfig.ai.backend) || 'local') === 'race' ? 'race' : 'local';
    const cfg = (aiConfig.ai && aiConfig.ai[backend]) || {};
    const host = cfg.host || (backend === 'race' ? '' : 'http://localhost:11434');
    if (!host) return res.status(400).json({ status: 'error', message: 'Host is not configured for this backend' });
    try {
        const url = new URL('/api/tags', host);
        const r = await fetch(url, { signal: AbortSignal.timeout(6000) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const data = await r.json();
        const models = (data.models || []).map(m => m.name).filter(Boolean);
        res.json({ status: 'success', backend, host, models });
    } catch (err) {
        res.status(502).json({ status: 'error', backend, host, message: `Cannot reach Ollama at ${host}: ${err.message}` });
    }
});

app.post('/api/ai/config', (req, res) => {
    try {
        const body = req.body || {};
        const ai = body.ai || {};
        const cur = aiConfig.ai || {};
        // sanitise: accept only known keys and valid backend
        if (ai.backend !== undefined) {
            if (!['local', 'race'].includes(ai.backend)) return res.status(400).json({ status: 'error', message: 'backend must be local or race' });
            cur.backend = ai.backend;
        }
        for (const which of ['local', 'race']) {
            if (ai[which] && typeof ai[which] === 'object') {
                const s = cur[which] || (cur[which] = {});
                if (ai[which].host !== undefined) s.host = String(ai[which].host).trim();
                if (ai[which].model !== undefined) s.model = String(ai[which].model).trim();
                if (ai[which].guModel !== undefined) s.guModel = String(ai[which].guModel).trim();
                if (ai[which].paperModel !== undefined) s.paperModel = String(ai[which].paperModel).trim();
                if (ai[which].paperMaxTokens !== undefined) {
                    const n = parseInt(ai[which].paperMaxTokens, 10);
                    s.paperMaxTokens = Math.max(256, Math.min(4096, Number.isFinite(n) ? n : 900));
                }
                if (ai[which].retryBrokenDiagrams !== undefined) s.retryBrokenDiagrams = !!ai[which].retryBrokenDiagrams;
            }
        }
        aiConfig.ai = cur;
        saveAiConfig();
        res.json({ status: 'success', config: aiConfig });
    } catch (err) {
        res.status(500).json({ status: 'error', message: err.message });
    }
});

app.post('/api/ai/jobs', (req, res) => {
    const r = enqueueAiJob(req.body || {});
    if (r.error) return res.status(400).json({ status: 'error', message: r.error });
    console.log(`[AI] enqueued ${r.job.type} job ${r.job.id} for ${r.job.code}`);
    res.json({ status: 'success', job: r.job });
});

app.post('/api/ai/jobs/:id/cancel', (req, res) => {
    const job = aiJobs.find(j => j.id === req.params.id);
    if (!job) return res.status(404).json({ status: 'error', message: 'job not found' });
    if (job.status === 'queued') return finishAiJob(job, 'cancelled', 'Cancelled by admin') || res.json({ status: 'success', job });
    if (job.status === 'running') {
        job.cancelRequested = true;
        saveAiJobs();
        const child = aiChilds[job.id];
        if (child) { try { child.kill('SIGTERM'); } catch (_) { /* ignore */ } }
        return res.json({ status: 'success', message: 'cancel requested' });
    }
    res.json({ status: 'success', message: 'job already finished' });
});

app.post('/api/ai/jobs/:id/retry', (req, res) => {
    const job = aiJobs.find(j => j.id === req.params.id);
    if (!job) return res.status(404).json({ status: 'error', message: 'job not found' });
    job.status = 'queued';
    job.cancelRequested = false;
    job.error = undefined;
    job.finishedAt = null;
    job.logs = [];
    saveAiJobs();
    sweepAi();
    res.json({ status: 'success', job });
});

app.delete('/api/ai/jobs/finished', (req, res) => {
    const done = j => ['done', 'error', 'cancelled', 'interrupted'].includes(j.status);
    const removed = aiJobs.filter(done).length;
    aiJobs = aiJobs.filter(j => !done(j));
    saveAiJobs();
    res.json({ status: 'success', removed });
});

app.get('/api/ai/jobs/:id/events', (req, res) => {
    const job = aiJobs.find(j => j.id === req.params.id);
    if (!job) return res.status(404).json({ status: 'error', message: 'job not found' });
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();
    const detach = attachAi(job.id, (patch) => {
        try { res.write(`data: ${JSON.stringify(patch)}\n\n`); } catch (_) { detach(); }
    });
    emitAi(job.id, { snapshot: true, status: job.status, progress: job.progress, stepLabel: job.stepLabel, logs: job.logs, error: job.error, finishedAt: job.finishedAt });
    req.on('close', detach);
});

// ============================ PDF Textbook Lab (MVP) ============================
function pdfLabStatusPath(jobId) { return path.join(PDF_LAB_ROOT, jobId, 'status.json'); }
function readPdfLabStatus(jobId) {
    try { return JSON.parse(fs.readFileSync(pdfLabStatusPath(jobId), 'utf8')); } catch (_) { return null; }
}
function writePdfLabStatus(jobId, patch) {
    const p = pdfLabStatusPath(jobId);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    let cur = {};
    try { cur = JSON.parse(fs.readFileSync(p, 'utf8')); } catch (_) {}
    const next = { ...cur, ...patch, id: jobId, updatedAt: new Date().toISOString() };
    fs.writeFileSync(p, JSON.stringify(next, null, 2));
    return next;
}
function listPdfLabJobs() {
    try {
        return fs.readdirSync(PDF_LAB_ROOT)
            .filter(n => !['uploads'].includes(n))
            .map(id => readPdfLabStatus(id) || { id, status: 'unknown' })
            .sort((a,b) => String(b.updatedAt||b.createdAt||'').localeCompare(String(a.updatedAt||a.createdAt||'')));
    } catch (_) { return []; }
}

app.get('/api/ai/textbook-lab/jobs', (_req, res) => {
    res.json({ status: 'success', jobs: listPdfLabJobs() });
});

app.get('/api/ai/textbook-lab/jobs/:id', (req, res) => {
    const id = String(req.params.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const st = readPdfLabStatus(id);
    if (!st) return res.status(404).json({ status: 'error', message: 'Job not found' });
    res.json({ status: 'success', job: st });
});

app.get('/api/ai/textbook-lab/jobs/:id/draft.html', (req, res) => {
    const id = String(req.params.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const file = path.join(PDF_LAB_ROOT, id, 'draft.html');
    if (!fs.existsSync(file)) return res.status(404).send('Draft not ready');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.sendFile(file);
});

app.post('/api/ai/textbook-lab/syllabus', (req, res) => {
    const code = String(req.body.code || '').trim();
    if (!code) return res.status(400).json({ status: 'error', message: 'code is required' });
    const force = !!req.body.force;
    const script = path.join(__dirname, 'ai_book', 'parse_syllabus.js');
    const args = [script, '--code', code];
    if (force) args.push('--force');
    const child = spawn(process.execPath, args, { cwd: path.join(__dirname, '..'), env: { ...process.env } });
    let out = '', errOut = '';
    child.stdout.on('data', d => out += d.toString());
    child.stderr.on('data', d => errOut += d.toString());
    child.on('close', (exitCode) => {
        const defPath = path.join(AI_BOOK_DEFS, code, 'unitdef.json');
        if (exitCode !== 0 || !fs.existsSync(defPath)) {
            return res.status(500).json({ status: 'error', message: (errOut || out || `syllabus parse failed (${exitCode})`).slice(-500) });
        }
        try { res.json({ status: 'success', syllabus: JSON.parse(fs.readFileSync(defPath, 'utf8')) }); }
        catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
    });
});

app.post('/api/ai/textbook-lab/jobs', (req, res) => {
    pdfLabUpload.single('pdf')(req, res, (err) => {
        if (err) {
            const message = err.code === 'LIMIT_FILE_SIZE' ? `PDF is larger than ${PDF_LAB_MAX_MB} MB` : err.message;
            return res.status(400).json({ status: 'error', message });
        }
        try {
            const file = req.file;
            if (!file) return res.status(400).json({ status: 'error', message: 'PDF file required (field: pdf)' });
            const mode = ['full-book','chapter'].includes(String(req.body.mode)) ? String(req.body.mode) : 'full-book';
            const code = String(req.body.code || '').trim().slice(0, 40);
            const chapter = String(req.body.chapter || '').slice(0, 180);
            const title = String(req.body.title || path.basename(file.originalname, '.pdf')).slice(0, 180);
            const subject = String(req.body.subject || code || '').slice(0, 180);
            const language = String(req.body.language || 'Simple English').slice(0, 60);
            const maxSections = Math.max(0, Math.min(80, parseInt(req.body.maxSections || '0', 10) || 0));
            const id = 'tbl_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
            const jobDir = path.join(PDF_LAB_ROOT, id);
            fs.mkdirSync(jobDir, { recursive: true });
            writePdfLabStatus(id, {
                status: 'queued', progress: 0, step: 'queued', mode, code, chapter, title, subject, language,
                pdfFile: file.filename, originalName: file.originalname, maxSections,
                createdAt: new Date().toISOString()
            });
            const args = [path.join(__dirname, 'ai_book', 'pdf_textbook_lab.js'), '--job', id, '--pdf', file.path, '--title', title, '--subject', subject, '--lang', language, '--max-sections', String(maxSections), '--mode', mode, '--code', code, '--chapter', chapter];
            const child = spawn(process.execPath, args, { cwd: path.join(__dirname, '..'), env: { ...process.env } });
            pdfLabJobs.set(id, child);
            child.on('close', () => pdfLabJobs.delete(id));
            child.on('error', (e) => writePdfLabStatus(id, { status: 'error', error: e.message }));
            res.json({ status: 'success', job: readPdfLabStatus(id) });
        } catch (e) {
            res.status(500).json({ status: 'error', message: e.message });
        }
    });
});

app.post('/api/ai/textbook-lab/jobs/:id/publish', (req, res) => {
    const id = String(req.params.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!id) return res.status(400).json({ status: 'error', message: 'Invalid job id' });
    const st = readPdfLabStatus(id);
    if (!st) return res.status(404).json({ status: 'error', message: 'Job not found' });
    if (req.body.approved !== true) return res.status(400).json({ status: 'error', message: 'Explicit approval is required' });
    const approvedBy = String(req.body.approvedBy || 'KHUDKIBOOK').slice(0, 80) || 'KHUDKIBOOK';
    try {
        const output = execFileSync(process.execPath, [
            path.join(__dirname, 'ai_book', 'publish_lab_book.js'), '--job', id, '--approved-by', approvedBy
        ], { cwd: path.join(__dirname, '..'), encoding: 'utf8', maxBuffer: 100 * 1024 * 1024, timeout: 20 * 60 * 1000 });
        res.json({ status: 'success', job: readPdfLabStatus(id), output: output.trim().split('\n').slice(-4) });
    } catch (err) {
        res.status(500).json({ status: 'error', message: String(err.stderr || err.message).trim().slice(-800) });
    }
});

app.listen(PORT, HOST, () => {
    console.log(`
    =========================================
    KHUDKIBOOK PRIVATE ADMIN SYSTEM ACTIVE
    Access: http://${HOST}:${PORT}
    =========================================
    `);
});
