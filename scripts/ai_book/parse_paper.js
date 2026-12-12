/**
 * GTU previous-year paper parser for the AI paper-solution pipeline.
 *
 * Usage:
 *   node scripts/ai_book/parse_paper.js --code 4360302 --paper w2019-1a2b3c
 *   node scripts/ai_book/parse_paper.js --code 4360302 --link https://gtu.ac.in/.../3316301.pdf --year 2019 --label "Winter 2019 Exam Paper"
 *   node scripts/ai_book/parse_paper.js --code 4360302 --pdf ./paper.pdf
 *
 * Writes:
 *   data/ai_papers/<code>/<paperId>/paper.txt      (cached extracted text)
 *   data/ai_papers/<code>/<paperId>/paperdef.json  (editable question definition)
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..', '..');
const DB_PATH = path.join(ROOT, 'data', 'site_db.json');
const DATA_ROOT = path.join(ROOT, 'data', 'ai_papers');

function loadJson(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (_) { return null; }
}

function slug(s) {
  return String(s == null ? '' : s).toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 44) || 'paper';
}

// Stable id derived from the real paper link so admin, job runner and site
// patch all agree on the same output file name.
function paperId(label, year, link) {
  const h = crypto.createHash('sha1').update(String(link || '')).digest('hex').slice(0, 6);
  return `${slug([year, label].filter(Boolean).join(' '))}-${h}`;
}

// First site_db placement is enough for shared subject metadata.
function subjectMeta(code) {
  const db = loadJson(DB_PATH) || {};
  for (const u of db.universities || []) {
    for (const d of u.domains || []) {
      for (const b of d.branches || []) {
        for (const s of b.semesters || []) {
          for (const sub of s.subjects || []) {
            if (String(sub.code) !== String(code)) continue;
            const prefix = b.urlPrefix ? `/${b.urlPrefix}` : '';
            const syllabus = (sub.materials || []).find(m => String(m.type || '').toLowerCase() === 'syllabus') || {};
            return {
              subject: sub.name || `Subject ${code}`,
              slug: sub.slug || String(code),
              branchLabel: `${u.name || ''} ${b.name || b.shortName || ''} ${s.name || ''}`.trim(),
              page: `${prefix}/${b.id}/${s.id}/${sub.slug || sub.code}.html`,
              syllabusUrl: syllabus.link || '',
              categories: sub.categories || ''
            };
          }
        }
      }
    }
  }
  return { subject: `Subject ${code}`, slug: String(code), branchLabel: 'GTU', page: '/' };
}

// All real GTU question papers for a subject, deduplicated by link, with the
// id used by the generator and a solved flag from published output.
function listPapers(code) {
  const db = loadJson(DB_PATH) || {};
  const byLink = new Map();
  for (const u of db.universities || []) {
    for (const d of u.domains || []) {
      for (const b of d.branches || []) {
        for (const s of b.semesters || []) {
          for (const sub of s.subjects || []) {
            if (String(sub.code) !== String(code)) continue;
            for (const m of sub.materials || []) {
              if (String(m.type || '').toLowerCase() !== 'paper') continue;
              const link = String(m.link || '').trim();
              if (!/^https?:/i.test(link) || byLink.has(link)) continue;
              byLink.set(link, {
                label: m.label || 'Exam Paper',
                year: String(m.year || ''),
                link,
                id: paperId(m.label || 'Exam Paper', m.year, link)
              });
            }
          }
        }
      }
    }
  }
  const papers = [...byLink.values()];
  for (const p of papers) {
    p.solved = fs.existsSync(path.join(DATA_ROOT, String(code), p.id, 'paper.html'));
    p.queued = fs.existsSync(path.join(DATA_ROOT, String(code), p.id, 'solutions.md'));
    const defPath = path.join(DATA_ROOT, String(code), p.id, 'paperdef.json');
    if (fs.existsSync(defPath)) {
      try {
        const def = JSON.parse(fs.readFileSync(defPath, 'utf8'));
        p.questions = (def.questions || []).length;
        p.reviewed = def.reviewed === true;
        p.reviewedBy = def.reviewedBy || '';
      } catch (_) { p.questions = 0; }
    } else p.questions = 0;
  }
  return papers;
}

function findPaper(code, id) {
  return listPapers(String(code)).find(p => p.id === id) || null;
}

async function pdfToText(pdfBytes) {
  const { PDFParse } = require(path.join(ROOT, 'node_modules', 'pdf-parse', 'dist', 'pdf-parse', 'cjs', 'index.cjs'));
  const parser = new PDFParse({ data: pdfBytes });
  try {
    const res = await parser.getText();
    return (res && res.text) || '';
  } finally {
    try { parser.destroy(); } catch (_) { /* noop */ }
  }
}

const NOISE_RE = /^(?:page\s*\d+\s*(?:of\s*\d+)?|gtu|gujarat\s*technological\s*university|question\s*paper|winter[\s-]?\d{4}|summer[\s-]?\d{4}|instructions?[:.]?|[_-]{3,}|total\s*marks?\s*[:.]?\s*\d+|time\s*[:.]?\s*\d+)\s*$/i;

function cleanLines(raw) {
  return String(raw || '').replace(/\r/g, '')
    .split('\n')
    .map(l => l.replace(/[\t ]+/g, ' ').trim())
    .filter(l => l && !NOISE_RE.test(l));
}

function marksFrom(text, { header = false } = {}) {
  const patterns = [
    /\[\s*(\d{1,2})\s*(?:marks?|m)\s*\]/gi,
    /\(\s*(\d{1,2})\s*(?:marks?|m)\s*\)/gi,
    /\b(\d{1,2})\s*marks?\b/gi
  ];
  for (const re of patterns) {
    const all = [...String(text).matchAll(re)];
    if (all.length) return parseInt(all[all.length - 1][1], 10);
  }
  // GTU bilingual papers often put marks on their own line after the English
  // and Gujarati wording. Prefer the last standalone 1-2 digit line.
  const raw = String(text);
  const standalone = [...raw.matchAll(/(?:^|\n)\s*(\d{1,2})[ \t]*(?=\n|$)/g)].filter(m => {
    const at = m.index + m[0].length;
    const before = raw.slice(Math.max(0, m.index - 30), m.index);
    const after = raw.slice(at, at + 30);
    return !/(?:--|of)[ \t]*$/i.test(before) && !/^[ \t]*(?:of|--)/i.test(after);
  });
  if (standalone.length) return parseInt(standalone[standalone.length - 1][1], 10);
  // GTU papers also put the marks as a bare trailing number on the question line.
  if (header) {
    const tail = String(text).match(/\b(\d{1,2})\s*\)?\s*$/);
    if (tail) return parseInt(tail[1], 10);
  }
  return null;
}

function tagsFrom(text) {
  const tags = [];
  for (const m of String(text).matchAll(/\b(?:CO\s*-?\s*\d+|BLO\s*-?\s*\d+|BTL\s*-?\s*\d+)\b/gi)) {
    tags.push(m[0].toUpperCase().replace(/\s+/g, ''));
  }
  return [...new Set(tags)];
}

function stripMeta(text) {
  return String(text || '')
    .replace(/\[\s*\d{1,2}\s*(?:marks?|m)\s*\]/gi, ' ')
    .replace(/\(\s*\d{1,2}\s*marks?\s*\)/gi, ' ')
    .replace(/\b\d{1,2}\s*marks?\b/gi, ' ')
    .replace(/\s+/g, ' ').trim();
}

const PART_RE = /^\s*\(?\s*([A-Da-d])\s*(?:\)|\.)\s*(.+)$/;
const GUJARATI_RE = /[\u0A80-\u0AFF]/;
const GUJARATI_G = /[\u0A80-\u0AFF]+/g;

// The GTU bilingual papers state "English version is authentic". Keep only
// English lines so questions stay readable and the generator never mirrors
// the Gujarati half into an answer.
function englishOnlyLines(lines) {
  return lines.filter(l => !GUJARATI_RE.test(l) && !/^\d{1,2}\s*$/.test(l.trim()) && !/^\d{1,2}\s*\/\s*\d{1,2}\s*$/.test(l.trim()) && !/^--\s*\d+\s*of\s*\d+\s*--$/i.test(l.trim()) && !/^OR$/i.test(l.trim()) && !/^\*{3,}$/.test(l.trim()))
    .join(' ').replace(/\s+/g, ' ').trim();
}

/**
 * Papers with numbered MCQs plus lettered subparts ("Q.2 (a)", "Q.2 (b)" …)
 * need their repeated Q headers kept together; the generic letter splitter
 * otherwise treats MCQ options as subquestions and drops the real parts.
 */
function parseNumberedGtuPaper(lines) {
  const groups = [];
  let cur = null;
  for (const line of lines) {
    const h = line.match(/^\s*(?:Q|Question)\s*\.?\s*(?:No\.?)?\s*(\d{1,2})(?!\d)\s*[.):-]?\s*(.*)$/i);
    if (h) {
      const number = parseInt(h[1], 10);
      if (!cur || cur.number !== number) {
        cur = { number, lines: [] };
        groups.push(cur);
      }
      cur.lines.push(h[2] || '');
    } else if (cur) {
      cur.lines.push(line);
    }
  }

  const questions = [];
  const HEAD_NUM = /^\s*\(?(\d{1,2})[.)]\s*(.*)$/;
  const SUB_PART = /^\s*\(?\s*([A-Da-d])\s*(?:\)|\.)\s*(.*)$/;
  for (const g of groups) {
    const numbered = g.lines.filter(l => HEAD_NUM.test(l));
    const mcq = numbered.length >= 3 && /choose the correct option/i.test(g.lines[0]);

    if (mcq) {
      for (let i = 0; i < g.lines.length; i++) {
        const m = g.lines[i].match(HEAD_NUM);
        if (!m) continue;
        const item = parseInt(m[1], 10);
        const chunk = [m[2]];
        for (let j = i + 1; j < g.lines.length && !HEAD_NUM.test(g.lines[j]); j++) chunk.push(g.lines[j]);
        const text = stripMeta(englishOnlyLines(chunk)).slice(0, 4000);
        if (text.length < 12) continue;
        questions.push({
          id: `${g.number}-${item}`, number: g.number, part: String(item), text,
          marks: 1,
          tags: [...new Set([...tagsFrom(g.lines[0]), ...tagsFrom(chunk.join(' '))])]
        });
      }
      continue;
    }

    const subIdx = [];
    for (let i = 0; i < g.lines.length; i++) {
      const p = g.lines[i].match(SUB_PART);
      if (p) subIdx.push({ i, key: p[1].toUpperCase(), head: g.lines[i] });
    }
    if (subIdx.length) {
      for (let s = 0; s < subIdx.length; s++) {
        const sub = subIdx[s];
        const chunk = g.lines.slice(sub.i + 1, s + 1 < subIdx.length ? subIdx[s + 1].i : g.lines.length);
        const text = stripMeta(englishOnlyLines([sub.head, ...chunk])).slice(0, 4000);
        if (text.length < 12) continue;
        questions.push({
          id: `${g.number}${sub.key}`, number: g.number, part: sub.key, text,
          marks: marksFrom(sub.head, { header: true }) || marksFrom(chunk.join('\n')) || marksFrom(g.lines[0], { header: true }) || null,
          tags: [...new Set([...tagsFrom(sub.head), ...tagsFrom(chunk.join(' '))])]
        });
      }
    } else {
      const text = stripMeta(englishOnlyLines(g.lines)).slice(0, 4000);
      if (text.length >= 12) questions.push({
        id: String(g.number), number: g.number, part: null, text,
        marks: marksFrom(g.lines[0], { header: true }) || marksFrom(text, { header: true }) || null,
        tags: tagsFrom(g.lines.join(' '))
      });
    }
  }
  const seen = new Set();
  return questions.filter(q => !seen.has(q.id) && (seen.add(q.id), true));
}

/**
 * Heuristic GTU paper parser. Output is written to paperdef.json and is
 * intentionally editable: if a PDF reflows badly, fix the JSON before running
 * the generator — every downstream stage reads that file as source of truth.
 */
function parseQuestions(raw) {
  const lines = cleanLines(raw);
  if (lines.filter(l => /^\s*\(?\d{1,2}[.)]\s/.test(l)).length >= 3 &&
      lines.some(l => /^\s*\([a-d]\)\s/i.test(l)) &&
      lines.some(l => /choose the correct option/i.test(l))) {
    return parseNumberedGtuPaper(lines);
  }
  const headers = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s*(?:Q|Question)\s*\.?\s*(?:No\.?)?\s*(\d{1,2})(?!\d)\s*[.):-]?\s*(.*)$/i);
    if (m) headers.push({ i, number: parseInt(m[1], 10), head: m[2] || '' });
  }

  const questions = [];
  if (headers.length) {
    for (let h = 0; h < headers.length; h++) {
      const cur = headers[h];
      const body = lines.slice(cur.i + 1, h + 1 < headers.length ? headers[h + 1].i : lines.length);
      const marks = marksFrom(cur.head, { header: true });
      const tags = tagsFrom(cur.head);
      const leadPart = cur.head.match(PART_RE);
      const scan = leadPart ? [cur.head, ...body] : body;
      const subIdx = [];
      for (let i = 0; i < scan.length; i++) {
        const p = scan[i].match(PART_RE);
        const inlineOptions = (p ? p[2].match(/\([a-d]\)\s/gi) || [] : []).length > 1;
        if (p && !inlineOptions && !/^(?:a|an|the)\s/i.test(p[2])) subIdx.push({ i, key: p[1].toUpperCase(), head: p[2] });
      }

      if (subIdx.length >= 2) {
        for (let s = 0; s < subIdx.length; s++) {
          const sub = subIdx[s];
          const chunk = scan.slice(sub.i + 1, s + 1 < subIdx.length ? subIdx[s + 1].i : scan.length);
          const rawText = [sub.head, ...chunk].join('\n');
          const text = stripMeta(englishOnlyLines([sub.head, ...chunk])).slice(0, 4000);
          if (text.length < 12) continue;
          questions.push({
            id: `${cur.number}${sub.key}`,
            number: cur.number,
            part: sub.key,
            text,
            marks: marksFrom(sub.head, { header: true }) || marksFrom(rawText, { header: true }) || marks,
            tags: [...new Set([...tags, ...tagsFrom(rawText)])]
          });
        }
      } else {
        const rawText = [cur.head, ...body].join('\n');
        const text = stripMeta(englishOnlyLines([cur.head, ...body])).slice(0, 4000);
        if (text.length >= 12) questions.push({ id: String(cur.number), number: cur.number, part: null, text, marks: marksFrom(cur.head, { header: true }) || marksFrom(rawText, { header: true }) || marksFrom(text, { header: true }) || marks, tags });
      }
    }
  }

  if (questions.length < 3) {
    const chunks = String(raw || '').split(/(?:\n|^)\s*(?:Q\.?\s*(?:No\.?)?\s*)?(\d{1,2})\s*[.):-]\s*/i);
    for (let i = 1; i + 1 < chunks.length; i += 2) {
      const n = parseInt(chunks[i], 10);
      const raw = chunks[i + 1].split(/\n\s*(?:Q\.?\s*)?\d{1,2}\s*[.):-]/)[0];
      const text = stripMeta(englishOnlyLines(raw.split('\n'))).slice(0, 4000);
      if (text.length > 12) questions.push({ id: String(n), number: n, part: null, text, marks: marksFrom(raw), tags: tagsFrom(raw) });
    }
  }

  const seen = new Set();
  return questions.filter(q => !seen.has(q.id) && (seen.add(q.id), true));
}

function parseArgs() {
  const a = process.argv.slice(2);
  const o = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--code') o.code = a[++i];
    else if (a[i] === '--paper') o.paper = a[++i];
    else if (a[i] === '--link') o.link = a[++i];
    else if (a[i] === '--year') o.year = a[++i];
    else if (a[i] === '--label') o.label = a[++i];
    else if (a[i] === '--pdf') o.pdf = a[++i];
    else if (a[i] === '--text') o.text = a[++i];
    else if (a[i] === '--force') o.force = true;
    else if (a[i] === '--from-cache') o.fromCache = true;
  }
  return o;
}

async function main() {
  const o = parseArgs();
  if (!o.code) { console.error('Usage: node scripts/ai_book/parse_paper.js --code <code> [--paper <id> | --link <url> | --pdf <file>]'); process.exit(1); }
  const code = String(o.code);
  let paper = o.paper ? findPaper(code, o.paper) : null;
  if (!paper && o.link) {
    paper = { id: o.paper || paperId(o.label, o.year, o.link), label: o.label || 'Exam Paper', year: o.year || '', link: o.link };
  }
  if (!paper && o.pdf) {
    paper = { id: o.paper || paperId(o.label || path.basename(o.pdf), o.year, o.pdf), label: o.label || path.basename(o.pdf), year: o.year || '', link: o.pdf };
  }
  if (!paper && !o.paper && !o.link && !o.pdf) {
    console.log(`Available papers for ${code}:`);
    for (const p of listPapers(code)) console.log(`  ${p.id}  ${p.label} (${p.year})`);
    return null;
  }
  if (!paper) {
    console.error(`Paper ${o.paper || ''} not found for ${code}. Available papers:`);
    for (const p of listPapers(code)) console.error(`  ${p.id}  ${p.label} (${p.year})`);
    process.exit(1);
  }

  const dir = path.join(DATA_ROOT, code, paper.id);
  fs.mkdirSync(dir, { recursive: true });
  const txtPath = path.join(dir, 'paper.txt');
  const defPath = path.join(dir, 'paperdef.json');

  let text;
  if (o.text) {
    text = fs.readFileSync(o.text, 'utf8');
  } else if (o.pdf) {
    text = await pdfToText(fs.readFileSync(o.pdf));
  } else if ((!o.force || o.fromCache) && fs.existsSync(txtPath)) {
    console.log('Using cached paper text:', txtPath);
    text = fs.readFileSync(txtPath, 'utf8');
  } else {
    console.log('Downloading paper:', paper.link);
    const headers = {
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
      'Referer': 'https://gtu.ac.in/',
      'Accept': 'application/pdf,*/*'
    };
    let res = await fetch(paper.link, { headers });
    if (!res.ok) {
      const alt = String(paper.link).replace(/\?download=1$/, '');
      if (alt !== paper.link) {
        console.log(`   retrying without query string (${res.status})`);
        res = await fetch(alt, { headers });
      }
    }
    if (!res.ok) throw new Error(`Paper download failed (${res.status}) for ${paper.link}`);
    text = await pdfToText(Buffer.from(await res.arrayBuffer()));
  }
  fs.writeFileSync(txtPath, text);

  if (!o.force && fs.existsSync(defPath)) {
    console.log('[exists] paperdef.json — keeping edited questions (pass --force to reparse)');
    const def = JSON.parse(fs.readFileSync(defPath, 'utf8'));
    console.log(`✓ ${def.questions.length} question(s) ready for ${code}/${paper.id}`);
    return { defPath, def };
  }

  const questions = parseQuestions(text);
  if (!questions.length) {
    console.error('✗ No questions parsed. Inspect ' + txtPath + ' and add questions manually to ' + defPath);
    process.exit(1);
  }
  const meta = subjectMeta(code);
  const def = {
    code,
    paperId: paper.id,
    label: paper.label,
    year: paper.year,
    link: paper.link,
    subject: meta.subject,
    branchLabel: meta.branchLabel,
    subjectPage: meta.page,
    syllabusUrl: meta.syllabusUrl || '',
    categories: meta.categories || '',
    extractedAt: new Date().toISOString(),
    totalMarks: questions.reduce((t, q) => t + (q.marks || 0), 0),
    questions
  };
  fs.writeFileSync(defPath, JSON.stringify(def, null, 2));
  console.log(`✓ Parsed ${questions.length} question(s), ${def.totalMarks} marks -> ${defPath}`);
  questions.forEach(q => console.log(`   Q${q.id} [${q.marks || '?'} marks] ${q.text.slice(0, 110)}`));
  return { defPath, def };
}

if (require.main === module) {
  main().catch(e => { console.error('[FATAL]', e.message); process.exit(1); });
}

module.exports = { paperId, listPapers, findPaper, subjectMeta, parseQuestions, main };
