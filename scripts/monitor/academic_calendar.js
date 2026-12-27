/**
 * Builds a normalized GTU academic calendar dataset from GTU circular notices.
 *
 * Source of truth: official GTU "Academic Calendar" circular PDFs (S3 links)
 * discovered via the existing GTU circular feed/monitor. This module:
 *  - picks relevant academic-calendar notices
 *  - downloads PDFs (cached on disk)
 *  - extracts dated rows (program/semester/term/exam/result)
 *  - emits data/gtu_academic_calendar.json and public/data/gtu_academic_calendar.json
 *
 * It never invents dates; when parsing fails we keep the PDF link entry.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { apiGet, CIRCULARS_PATH, normalizeNotice } = require('./gtu_source');

const ROOT = process.env.KB_ROOT || path.join(__dirname, '../..');
const DATA_DIR = path.join(ROOT, 'data');
const PUBLIC_DIR = path.join(ROOT, 'public');
const CACHE_DIR = path.join(DATA_DIR, 'calendar_pdf_cache');
const OUT_DATA = path.join(DATA_DIR, 'gtu_academic_calendar.json');
const OUT_PUBLIC = path.join(PUBLIC_DIR, 'data', 'gtu_academic_calendar.json');
const NOTICES_FILE = path.join(DATA_DIR, 'gtu_notices.json');
const CACHE_NOTICES_FILE = path.join(DATA_DIR, 'gtu_academic_calendar_notices.json');
const ACADEMIC_CALENDAR_CATEGORY_ID = 16;
const CALENDAR_SOURCE_PAGE = 'https://gtu.ac.in/academics/academic-calendar';
const DATE_TOKEN = '[0-9tTlLrRiIfFoOsSDdGgQqPp+?-]';
const DATE_RE = new RegExp(`\\b${DATE_TOKEN}{1,2}[-/.=]${DATE_TOKEN}{1,2}[-/.=]20\\d{2}\\b|\\b${DATE_TOKEN}{1,2}[-/.=]${DATE_TOKEN}{1,2}20\\d{2}\\b`, 'g');

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';

function readJSON(file, fallback) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return fallback; } }
function writeJSON(file, data) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(data, null, 2)); }
function writeJSONIfChanged(file, data) {
  const next = JSON.stringify(data, null, 2);
  try {
    if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === next) return false;
  } catch (_) {}
  writeJSON(file, data);
  return true;
}
function sha1(s) { return crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 16); }

function normSpace(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }
function cleanPdfText(s) {
  return String(s || '')
    .replace(/\u00A0/g, ' ')
    .replace(/[“”]/g, '"')
    .replace(/[’]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeOcrNumber(token, isDay) {
  const t = String(token || '').toLowerCase();
  if (isDay && t === '7+') return '21';
  let out = '';
  for (const ch of t) {
    if (/[0-9]/.test(ch)) out += ch;
    else if ('tli r+f'.includes(ch)) out += '1';
    else if (ch === 's') out += '5';
    else if ('od'.includes(ch)) out += '0';
    else if ('gq'.includes(ch)) out += '9';
    else if (ch === 'p') out += isDay ? '7' : '9';
    else if (ch === '?') out += '1';
  }
  return out;
}

function parseDmy(s) {
  const raw = String(s || '').replace(/[–—]/g, '-').replace(/[.,]/g, '-').replace(/=/g, '-').replace(/\s+/g, '');
  const m = raw.match(new RegExp(`^(${DATE_TOKEN}{1,2})[-/](${DATE_TOKEN}{1,2})[-/](20\\d{2})$`, 'i')) ||
    raw.match(new RegExp(`^(${DATE_TOKEN}{1,2})[-/](${DATE_TOKEN}{1,2})(20\\d{2})$`, 'i'));
  if (!m) return null;
  const dd = Number(normalizeOcrNumber(m[1], true));
  const mm = Number(normalizeOcrNumber(m[2], false));
  const yyyy = Number(m[3]);
  if (!Number.isInteger(dd) || !Number.isInteger(mm) || dd < 1 || dd > 31 || mm < 1 || mm > 12) return null;
  const d = new Date(Date.UTC(yyyy, mm - 1, dd));
  if (d.getUTCFullYear() !== yyyy || d.getUTCMonth() !== mm - 1 || d.getUTCDate() !== dd) return null;
  return `${yyyy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

function ayFromTitle(title) {
  const m = String(title || '').match(/A\.?\s*Y\.?\s*(20\d{2})\s*[-–]\s*(\d{2,4})/i);
  if (!m) return null;
  const start = m[1];
  let end = m[2];
  if (end.length === 2) end = start.slice(0, 2) + end;
  return `${start}-${end.slice(-2)}`;
}

function termFromTitle(title) {
  const t = String(title || '').toLowerCase();
  if (/\bodd\b/.test(t)) return 'odd';
  if (/\beven\b/.test(t)) return 'even';
  if (/\byearly\b/.test(t)) return 'yearly';
  return null;
}

function cycleFromTitle(title) {
  const t = String(title || '').toLowerCase();
  if (/january cycle/.test(t)) return 'january';
  if (/july cycle/.test(t)) return 'july';
  return null;
}

function isCalendarNotice(n) {
  const t = normSpace((n && (n.title || n.rawTitle)) || '').toLowerCase();
  const topic = (n && n.topic && n.topic.type) || n.topic || '';
  const category = String((n && (n.category || n.categoryName)) || '').toLowerCase();
  return Number(n && n.categoryId) === ACADEMIC_CALENDAR_CATEGORY_ID ||
    category === 'academic-calendar' || category === 'academic calendar' ||
    topic === 'academic-calendar' || /\bacademic\s+calendar\b/.test(t) ||
    /\btentative\s+(examination\s+)?dates\b/.test(t);
}

function noticeType(n) {
  const t = normSpace((n && (n.title || n.rawTitle)) || '').toLowerCase();
  if (/\bamendment\b|\brevised\b|\bcorrigendum\b/.test(t)) return 'amendment';
  if (/summer vacation|vacation/.test(t)) return 'vacation';
  return 'calendar';
}

function programInfo(name) {
  const t = normSpace(name).toLowerCase();
  let sem = (t.match(/\b(?:sem|semester)\s*[-:]?\s*(\d{1,2})\b/i) || [])[1];
  if (!sem) sem = (t.match(/(?:^|[\s)])([1-9]|1[0-2])\s*$/) || [])[1];
  const year = (t.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s*year\b/i) || [])[1];
  let program = 'other', domainId = null, label = name;
  const map = [
    [/diploma in engineering|diploma engineering|\bde\b/, 'diploma-engineering', 'diploma', 'Diploma Engineering'],
    [/\bbachelor of engineering\b|\bbachelo(?:r)?\b.*\bprofessional|\bbe\b/, 'be', 'be', 'Bachelor of Engineering'],
    [/\bmaster of engineering\b|\bme\b/, 'me', 'me', 'Master of Engineering'],
    [/\bmba\b|master of business administration/, 'mba', null, 'MBA'],
    [/\bmca\b|master of computer application/, 'mca', null, 'MCA'],
    [/\bbca\b|bachelor of computer application/, 'bca', null, 'BCA'],
    [/\bb\.?\s*pharm|bachelor of pharmacy/, 'bpharm', null, 'B.Pharm'],
    [/\bm\.?\s*pharm|master of pharmacy/, 'mpharm', null, 'M.Pharm'],
    [/\bd\.?\s*pharm|diploma in pharmacy/, 'dpharm', null, 'D.Pharm'],
    [/\bpharm\.?\s*d\b|doctor of pharmacy/, 'pharmd', null, 'Pharm.D'],
    [/\bb\.?\s*arch|bachelor of architecture/, 'barch', null, 'B.Arch'],
    [/\bd\.?\s*arch|diploma in architecture/, 'darch', null, 'D.Arch'],
    [/\bbhmct\b|hotel management/, 'bhmct', null, 'BHMCT'],
    [/\bintegrated mca|imca\b/, 'imca', null, 'Integrated MCA'],
    [/\bintegrated mba|imba\b/, 'imba', null, 'Integrated MBA'],
    [/\bbba\b|bachelor of business administration/, 'bba', null, 'BBA'],
    [/\bb\.?\s*voc|bachelor of vocation/, 'bvoc', null, 'B.Voc'],
    [/\bd\.?\s*voc|diploma in vocation/, 'dvoc', null, 'D.Voc'],
    [/\bmsc\b|master of science/, 'msc', null, 'M.Sc'],
    [/\bbsc\b|bachelor of science/, 'bsc', null, 'B.Sc']
  ];
  for (const [re, p, d, l] of map) { if (re.test(t)) { program = p; domainId = d; label = l; break; } }
  return { program, domainId, programLabel: label, semester: sem ? Number(sem) : null, year: year ? Number(year) : null };
}

async function downloadPdf(url) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const name = sha1(url) + '.pdf';
  const file = path.join(CACHE_DIR, name);
  if (fs.existsSync(file) && fs.statSync(file).size > 1000) return file;
  const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept': 'application/pdf,*/*' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(file, buf);
  return file;
}

async function extractPdfText(file) {
  const { PDFParse } = require('pdf-parse');
  const parser = new PDFParse({ data: fs.readFileSync(file) });
  const out = await parser.getText();
  await parser.destroy();
  return String(out && out.text || '');
}

function splitDateCells(line) {
  return (String(line || '').match(DATE_RE) || []).map(parseDmy).filter(Boolean);
}

// Calendar tables use this date order: term start/end, exam start/end, result.
// OCR sometimes turns a neighbouring cell into a plausible but misplaced date.
// Reject rows whose extracted dates run backwards instead of publishing them.
function hasChronologicalCalendarDates(row) {
  const dates = [row.termStart, row.termEnd, row.examStart, row.examEnd, row.resultDate]
    .filter(Boolean)
    .map(value => String(value).slice(0, 10));
  if (dates.length < 3 || dates.some(value => !/^20\d{2}-\d{2}-\d{2}$/.test(value))) return false;
  return dates.every((value, index) => index === 0 || value >= dates[index - 1]);
}

function firstDateIndex(line) {
  DATE_RE.lastIndex = 0;
  const m = DATE_RE.exec(String(line || ''));
  return m ? m.index : -1;
}

function cleanProgramName(text, contextTitle) {
  let name = normSpace(text || '');
  name = name.replace(/^[0-9J$lI|]+\s*/, '');
  const firstDateIdx = firstDateIndex(name);
  if (firstDateIdx >= 0) name = name.slice(0, firstDateIdx);
  name = name
    .replace(/\b(Sr\.?\s*No\.?|Program\s*Name|Semester|Start Date|End Date|Tentitive.*|Tentative.*)\b/ig, ' ')
    .replace(/[|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return name.length >= 4 ? name : normSpace(contextTitle || '');
}

function parseRowsFromText(text, contextTitle = '') {
  const lines = String(text || '').split(/\r?\n/).map(l => cleanPdfText(l)).filter(Boolean);
  const headerRe = /^(page|sr|program|semester|start|end|tent|academic calendar|gtu|index|contents|note|subject)/i;
  const pending = [];
  const rows = [];
  const titleSems = Array.from(String(contextTitle || '').matchAll(/\bsem(?:ester)?\s*[-:]?\s*(\d{1,2})\b/gi))
    .map(m => Number(m[1]))
    .filter(n => Number.isFinite(n));
  let rowSeq = 0;
  for (const line of lines) {
    const dates = splitDateCells(line);
    if (dates.length >= 3) {
      const combined = [...pending, line].join(' ');
      const name = cleanProgramName(combined, contextTitle);
      const info = programInfo(name || contextTitle);
      if (titleSems.length > 1 && (!info.semester || name === normSpace(contextTitle))) info.semester = titleSems[Math.min(rowSeq, titleSems.length - 1)];
      const row = {
        programName: name,
        ...info,
        termStart: dates[0] || null,
        termEnd: dates[1] || null,
        examStart: dates[2] || null,
        examEnd: dates[3] || null,
        resultDate: dates[4] || null,
        allDates: dates,
        programs: info.program ? [info.program] : []
      };
      if (row.termStart && name.length >= 4 && hasChronologicalCalendarDates(row)) rows.push(row);
      pending.length = 0;
      rowSeq++;
      continue;
    }
    if (dates.length === 0) {
      if (line.length > 3 && !headerRe.test(line)) {
        pending.push(line);
        if (pending.length > 4) pending.shift();
      }
      continue;
    }
    if (pending.length && line.length < 120) pending.push(line);
  }
  const seen = new Set();
  return rows.filter(r => {
    const k = [r.programName, r.semester, r.year, r.termStart, r.termEnd, r.examStart, r.examEnd].join('|').toLowerCase();
    if (seen.has(k)) return false; seen.add(k); return true;
  });
}

function rowsToEvents(rows, meta) {
  const events = [];
  for (const r of rows) {
    const base = {
      ay: meta.ay || null,
      term: meta.term || null,
      cycle: meta.cycle || null,
      program: r.program,
      domainId: r.domainId,
      programLabel: r.programLabel,
      programName: r.programName,
      semester: r.semester,
      year: r.year,
      programs: r.programs || (r.program ? [r.program] : []),
      sourcePdf: meta.pdfUrl,
      sourceTitle: meta.title,
      noticeId: meta.noticeId,
      updatedAt: meta.updatedAt
    };
    const mk = (type, date, endDate, label) => {
      if (!date) return;
      events.push({
        id: sha1([type, base.ay, base.term, base.program, base.semester, base.year, date, endDate, meta.pdfUrl].join('|')),
        type,
        label,
        date,
        endDate: endDate || '',
        sourceKind: meta.kind || 'calendar',
        // The circular title qualifies examination dates, not term dates.
        tentative: type === 'result_tentative' ||
          ((type === 'exam_start' || type === 'exam_end') &&
            (/tentative|tentitive/i.test(meta.title || '') || /tentative|tentitive/i.test(meta.textSample || ''))),
        ...base
      });
    };
    const semLabel = r.semester ? `Sem ${r.semester}` : (r.year ? `Year ${r.year}` : '');
    const who = [r.programLabel, semLabel].filter(Boolean).join(' ');
    mk('term_start', r.termStart, null, `${who} term starts`);
    mk('term_end', r.termEnd, null, `${who} term ends`);
    mk('exam_start', r.examStart, r.examEnd || null, `${who} exam${r.examEnd ? ' window' : ' starts'}`);
    if (r.examEnd && r.examEnd !== r.examStart) mk('exam_end', r.examEnd, null, `${who} exam ends`);
    mk('result_tentative', r.resultDate, null, `${who} result (tentative)`);
  }
  // dedupe events
  const seen = new Set();
  return events.filter(e => { if (seen.has(e.id)) return false; seen.add(e.id); return true; });
}

function pickCalendarNotices(notices) {
  return (notices || [])
    .filter(isCalendarNotice)
    .filter(n => n && (n.pdfUrl || n.link || (n.documents && n.documents[0] && n.documents[0].url)))
    .map(n => {
      const pdfUrl = n.pdfUrl || (n.documents && n.documents[0] && n.documents[0].url) || n.link;
      const title = normSpace(n.rawTitle || n.title || '');
      return {
        noticeId: n.id || n.noticeId || null,
        title,
        date: n.date || '',
        postedAt: n.postedAt || '',
        categoryId: n.categoryId || null,
        pdfUrl,
        sourcePage: n.sourcePage || CALENDAR_SOURCE_PAGE,
        ay: n.ay || ayFromTitle(title),
        term: n.term || termFromTitle(title),
        cycle: n.cycle || cycleFromTitle(title),
        kind: n.kind || noticeType(n),
        important: !!n.important
      };
    })
    // newest first, keep a reasonable window
    .sort((a, b) => String(b.postedAt || b.date || '').localeCompare(String(a.postedAt || a.date || '')));
}

function inferApplies(meta, rows) {
  const programs = Array.from(new Set(rows.map(r => r.program).filter(Boolean)));
  const domains = Array.from(new Set(rows.map(r => r.domainId).filter(Boolean)));
  const semesters = Array.from(new Set(rows.map(r => r.semester).filter(Number.isFinite))).sort((a,b)=>a-b);
  return { programs, domains, semesters };
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function fetchCalendarNotices({ log = () => {}, limit = 40 } = {}) {
  const pageSize = 50;
  const pages = Math.max(1, Math.ceil(limit / pageSize));
  const out = [];
  let meta = null;
  for (let page = 1; page <= pages; page++) {
    const qs = new URLSearchParams({
      page_number: String(page),
      page_size: String(pageSize),
      category: String(ACADEMIC_CALENDAR_CATEGORY_ID)
    });
    const json = await apiGet(`${CIRCULARS_PATH}?${qs.toString()}`, { retries: 3, timeoutMs: 20000, minDelayMs: 900 });
    if (!json || json.success === false) throw new Error(`Unexpected calendar feed response: ${JSON.stringify(json).slice(0, 200)}`);
    const rows = Array.isArray(json.data) ? json.data : [];
    meta = json.meta || meta;
    log(`[calendar] feed page ${page}: ${rows.length} notice(s) (total ${meta && meta.total ? meta.total : '?'})`);
    for (const raw of rows) out.push(normalizeNotice(raw));
    if (!meta || !meta.has_next || out.length >= limit) break;
    await sleep(800);
  }
  return pickCalendarNotices(out).slice(0, limit);
}

function mergeNotices(groups) {
  const byId = new Map();
  const byPdf = new Map();
  const result = [];
  for (const group of groups) {
    for (const n of group || []) {
      if (!n || !n.pdfUrl) continue;
      const idKey = n.noticeId ? `id:${n.noticeId}` : `pdf:${n.pdfUrl}`;
      const pdfKey = n.pdfUrl;
      if (byId.has(idKey) || byPdf.has(pdfKey)) continue;
      byId.set(idKey, n);
      byPdf.set(pdfKey, n);
      result.push(n);
    }
  }
  return result.sort((a, b) => String(b.postedAt || b.date || '').localeCompare(String(a.postedAt || a.date || '')));
}

function payloadWithoutGeneratedAt(payload) {
  const copy = JSON.parse(JSON.stringify(payload));
  delete copy.generatedAt;
  return copy;
}

async function buildCalendar({ log = () => {}, limit = 40, force = false, notices: noticeInput = null, dryRun = false } = {}) {
  const archive = readJSON(NOTICES_FILE, []);
  const cached = pickCalendarNotices(readJSON(CACHE_NOTICES_FILE, []));
  let direct = [];
  if (Array.isArray(noticeInput)) {
    direct = pickCalendarNotices(noticeInput);
  } else {
    try {
      direct = await fetchCalendarNotices({ log, limit });
    } catch (e) {
      log(`[calendar] live feed unavailable, using cached notices: ${String(e && e.message || e)}`);
    }
  }
  if (direct.length && !dryRun) writeJSONIfChanged(CACHE_NOTICES_FILE, direct);
  const sourceNotices = direct.length ? direct : cached;
  const picked = mergeNotices([sourceNotices, cached, pickCalendarNotices(archive)]).slice(0, limit);
  log(`[calendar] ${picked.length} academic-calendar notice(s) (live ${direct.length}, cached ${cached.length})`);

  const prev = readJSON(OUT_DATA, null);
  const prevByPdf = new Map(((prev && prev.entries) || []).map(e => [e.pdfUrl, e]));

  const entries = [];
  let parsedCount = 0;
  for (const meta of picked) {
    const existing = prevByPdf.get(meta.pdfUrl);
    if (!force && existing) {
      const rows = (Array.isArray(existing.rows) ? existing.rows : []).filter(hasChronologicalCalendarDates);
      const parsed = rows.length > 0;
      const updatedAt = existing.updatedAt || new Date().toISOString();
      entries.push({
        ...existing,
        ...meta,
        rows,
        events: rowsToEvents(rows, { ...meta, textSample: existing.textSample || '', updatedAt }),
        applies: existing.applies || inferApplies(meta, rows),
        parsed,
        parseError: parsed ? null : (existing.parseError || 'no-valid-rows-detected'),
        textSample: existing.textSample || '',
        updatedAt
      });
      if (parsed) parsedCount++;
      continue;
    }
    const entry = { ...meta, rows: [], events: [], applies: inferApplies(meta, []), parsed: false, parseError: null, updatedAt: new Date().toISOString() };
    try {
      const file = await downloadPdf(meta.pdfUrl);
      const text = await extractPdfText(file);
      entry.textSample = cleanPdfText(text).slice(0, 400);
      const rows = parseRowsFromText(text, meta.title);
      entry.rows = rows;
      entry.events = rowsToEvents(rows, { ...meta, textSample: entry.textSample, updatedAt: entry.updatedAt });
      entry.applies = inferApplies(meta, rows);
      entry.parsed = rows.length > 0;
      if (entry.parsed) parsedCount++;
      else entry.parseError = 'no-rows-detected';
      log(`[calendar] ${entry.parsed ? 'parsed' : 'kept-pdf'} ${rows.length} rows — ${meta.title.slice(0, 90)}`);
    } catch (e) {
      entry.parseError = String(e && e.message || e);
      log(`[calendar] parse failed: ${entry.parseError} — ${meta.title.slice(0, 80)}`);
    }
    entries.push(entry);
  }

  const allEvents = [];
  for (const e of entries) for (const ev of (e.events || [])) allEvents.push({ ...ev, sourceKind: e.kind });
  const byKey = new Map();
  for (const ev of allEvents) {
    const k = [ev.ay, ev.term, ev.program, ev.semester, ev.year, ev.type].join('|');
    const prevEv = byKey.get(k);
    if (!prevEv) { byKey.set(k, ev); continue; }
    const prevIsAmend = prevEv.sourceKind === 'amendment';
    const curIsAmend = ev.sourceKind === 'amendment';
    if (curIsAmend && !prevIsAmend) byKey.set(k, ev);
    else if (curIsAmend === prevIsAmend && String(ev.updatedAt || '') >= String(prevEv.updatedAt || '')) byKey.set(k, ev);
  }
  // The public Hosting target is Diploma-only. Retain parsed Diploma rows in
  // the public calendar payload and keep the wider GTU feed in its source
  // archive for future programme releases.
  const diplomaEvents = Array.from(byKey.values())
    .filter(ev => ev.domainId === 'diploma' || ev.program === 'diploma-engineering')
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  const diplomaEntries = entries
    .map(entry => ({
      ...entry,
      events: (entry.events || []).filter(ev => ev.domainId === 'diploma' || ev.program === 'diploma-engineering'),
      rows: (entry.rows || []).filter(row => row.domainId === 'diploma' || row.program === 'diploma-engineering'),
      applies: { programs: ['diploma-engineering'], domains: ['diploma'], semesters: (entry.applies && entry.applies.semesters) || [] }
    }))
    .filter(entry => entry.events.length);

  const candidate = {
    version: 1,
    generatedAt: new Date().toISOString(),
    source: CALENDAR_SOURCE_PAGE,
    feedCategoryId: ACADEMIC_CALENDAR_CATEGORY_ID,
    count: diplomaEntries.length,
    parsedCount: diplomaEntries.filter(entry => entry.parsed).length,
    notices: diplomaEntries,
    entries: diplomaEntries,
    events: diplomaEvents
  };
  const unchanged = !!prev && JSON.stringify(payloadWithoutGeneratedAt(prev)) === JSON.stringify(payloadWithoutGeneratedAt(candidate));
  const payload = unchanged ? prev : candidate;
  const written = [];
  if (!dryRun) {
    if (writeJSONIfChanged(OUT_DATA, payload)) written.push(path.relative(ROOT, OUT_DATA));
    fs.mkdirSync(path.dirname(OUT_PUBLIC), { recursive: true });
    if (writeJSONIfChanged(OUT_PUBLIC, payload)) written.push(path.relative(ROOT, OUT_PUBLIC));
  }
  log(`[calendar] ${unchanged ? 'no calendar changes' : 'wrote calendar'} — ${diplomaEntries.length} Diploma notice(s), ${diplomaEvents.length} event(s)`);
  return {
    entries: diplomaEntries.length,
    notices: diplomaEntries.length,
    parsed: diplomaEntries.filter(entry => entry.parsed).length,
    events: diplomaEvents.length,
    out: OUT_PUBLIC,
    unchanged,
    changed: !unchanged,
    written
  };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const force = args.includes('--force') || args.includes('-f');
  const dryRun = args.includes('--dry-run');
  const limitArg = args.find(a => /^--limit(?:=|$)/.test(a));
  const limit = limitArg && limitArg.includes('=') ? Number(limitArg.split('=')[1]) : Number(args[args.indexOf(limitArg) + 1]);
  buildCalendar({ log: console.log, limit: Number.isFinite(limit) && limit > 0 ? limit : 60, force, dryRun })
    .then(result => console.log(JSON.stringify(result)))
    .catch(err => { console.error(err.stack || String(err)); process.exit(1); });
}

module.exports = {
  buildCalendar,
  fetchCalendarNotices,
  mergeNotices,
  pickCalendarNotices,
  parseDmy,
  parseRowsFromText,
  hasChronologicalCalendarDates,
  rowsToEvents,
  programInfo,
  ayFromTitle,
  termFromTitle,
  ACADEMIC_CALENDAR_CATEGORY_ID
};
