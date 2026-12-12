/**
 * End-to-end AI paper-solution pipeline for one real GTU question paper.
 *
 * Steps (idempotent / resumable — cached work is skipped):
 *   1  parse     parse_paper.js          -> data/ai_papers/<code>/<id>/paperdef.json
 *   2  generate  generate_solution.js    -> .../solution-<qid>.md
 *   3  build     build_solution_page.js  -> private paper.html/.json + published HTML + index
 *   4  pdf       build_app_solution_pdf.js -> static PDF (app-only)
 *   5  patch     site_db.json materials  (adds type:"solution", dedupe by link)
 *   6  rebuild   node scripts/generate.js
 *   7  sync      sync_to_app.js            -> app catalog with solution asset links
 *   8  manifest  data/ai_papers/<code>/solutions.json
 *
 * Usage:
 *   node scripts/ai_book/run_paper.js --code 3316301 --paper <paperId>
  *   node scripts/ai_book/run_paper.js --code 3316301 --paper <paperId> --questions 1,2A --steps generate,build
  *   node scripts/ai_book/run_paper.js --code 3316301 --paper <paperId> --steps build,patch,manifest
 *   node scripts/ai_book/run_paper.js --code 3316301 --link https://gtu.ac.in/... --label "Winter 2019 Exam Paper" --year 2019
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { subjectMeta, paperId } = require('./parse_paper');

const ROOT = path.join(__dirname, '..', '..');
const SITE_URL = (process.env.KHUDKIBOOK_SITE_URL || 'https://khudkibook.in').replace(/\/$/, '');
const PDF_CACHE_VERSION = '9';
const node = process.execPath;
const SCRIPT = p => path.join(ROOT, 'scripts', 'ai_book', p);
const ALL_STEPS = ['parse', 'generate', 'build', 'pdf', 'patch', 'rebuild', 'sync', 'manifest'];
let OPTS = {};

function parseArgs() {
  const a = process.argv.slice(2);
  const o = { force: false, reparse: false, dry: false };
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--code') o.code = a[++i];
    else if (a[i] === '--paper') o.paper = a[++i];
    else if (a[i] === '--link') o.link = a[++i];
    else if (a[i] === '--label') o.label = a[++i];
    else if (a[i] === '--year') o.year = a[++i];
    else if (a[i] === '--steps') o.steps = String(a[++i]).split(',');
    else if (a[i] === '--questions') o.questions = a[++i];
    else if (a[i] === '--force') o.force = true;
    else if (a[i] === '--reparse') o.reparse = true;
    else if (a[i] === '--dry-run') o.dry = true;
  }
  return o;
}

function run(label, args, { dryOk = false } = {}) {
  console.log(`\n── ${label} ──`);
  if (OPTS.dry) return console.log('[dry] node ' + args.map(x => `"${x}"`).join(' '));
  const r = spawnSync(node, args, { stdio: 'inherit', cwd: ROOT });
  if (r.status !== 0 && !dryOk) { console.error(`✗ ${label} failed (exit ${r.status})`); process.exit(1); }
}

function dataDir() { return path.join(ROOT, 'data', 'ai_papers', String(OPTS.code), String(OPTS.paper)); }
function defPath() { return path.join(dataDir(), 'paperdef.json'); }
function readDef() {
  if (!fs.existsSync(defPath())) { console.error('✗ Missing ' + defPath() + ' — run the parse step first'); process.exit(1); }
  return JSON.parse(fs.readFileSync(defPath(), 'utf8'));
}

function patchSiteDb(def) {
  const p = path.join(ROOT, 'data', 'site_db.json');
  const db = JSON.parse(fs.readFileSync(p, 'utf8'));
  const link = `${SITE_URL}/papers/${def.code}/${def.paperId}.pdf?v=${PDF_CACHE_VERSION}`;
  const solutionKey = (value) => {
    const s = String(value || '');
    const m = s.match(/\/papers\/([^/?#]+)\/([a-z0-9-]+)\.(?:pdf|html)/i);
    return m ? `/papers/${m[1]}/${m[2]}`.toLowerCase() : s.split('?')[0];
  };
  const legacyLinks = [
    `/papers/${def.code}/${def.paperId}.html`,
    `/api/ai/papers/${def.code}/${def.paperId}/pdf`,
    `asset:solutions/${def.code}-${def.paperId}.pdf`
  ];
  const isRetiredSolution = (m) => {
    if ((m.type || '').toLowerCase() !== 'solution' && m.solution !== true) return false;
    const s = String(m.link || '');
    return solutionKey(s) === solutionKey(link) || legacyLinks.some(x => s === x || s === `${SITE_URL}${x}`);
  };
  const meta = subjectMeta(def.code);
  fs.writeFileSync(path.join(ROOT, 'data', 'site_db_backup.json'), JSON.stringify(db, null, 1));
  let placements = 0;
  for (const u of db.universities || []) for (const d of u.domains || []) for (const b of d.branches || []) for (const s of b.semesters || []) {
    for (const sub of s.subjects || []) {
      if (String(sub.code) !== String(def.code)) continue;
      sub.materials = sub.materials || [];
      sub.materials = sub.materials.filter(m => !isRetiredSolution(m));
      sub.materials.push({
        type: 'solution',
        label: `Solved ${def.label}${def.year ? ' ' + def.year : ''}`,
        link,
        year: def.year || 'all',
        language: 'english',
        source: `GTU Paper | ${meta.branchLabel}`,
        ai: true,
        solution: true,
        reviewed: def.reviewed === true
      });
      placements++;
    }
  }
  if (!placements) { console.warn('Subject ' + def.code + ' not found in site_db.json — skipping patch'); return; }
  fs.writeFileSync(p, JSON.stringify(db, null, 1));
  console.log(`✓ site_db.json patched for ${def.code} (${placements} placement(s))`);
}

function updateManifest(def) {
  const outDir = path.join(ROOT, 'data', 'ai_papers', String(def.code));
  fs.mkdirSync(outDir, { recursive: true });
  const mp = path.join(outDir, 'solutions.json');
  const m = fs.existsSync(mp) ? JSON.parse(fs.readFileSync(mp, 'utf8')) : {};
  m.code = String(def.code);
  m.subject = def.subject;
  m.branchLabel = def.branchLabel || '';
  m.subjectPage = def.subjectPage || '/';
  m.papers = m.papers || [];
  const entry = {
    paperId: def.paperId,
    label: def.label,
    year: def.year,
    link: def.link,
    file: `${SITE_URL}/papers/${def.code}/${def.paperId}.pdf?v=${PDF_CACHE_VERSION}`,
    jsonFile: `data/ai_papers/${def.code}/${def.paperId}/paper.json`,
    totalMarks: def.totalMarks || 0,
    questions: (def.questions || []).length,
    ai: true,
    reviewed: def.reviewed === true
  };
  m.papers = m.papers.filter(x => x.paperId !== def.paperId);
  m.papers.push(entry);
  m.updatedAt = new Date().toISOString();
  fs.writeFileSync(mp, JSON.stringify(m, null, 1));
  console.log('✓ solutions.json manifest updated (' + m.papers.length + ' paper(s))');
}

function main() {
  const o = parseArgs();
  if (!o.code || (!o.paper && !o.link)) {
    console.error('Usage: node scripts/ai_book/run_paper.js --code <code> --paper <id> | --link <url> [--steps …]');
    process.exit(1);
  }
  if (!o.paper && o.link) o.paper = paperId(o.label, o.year, o.link);
  OPTS = o;
  const want = o.steps || ALL_STEPS;
  const valid = new Set(ALL_STEPS);
  for (const s of want) if (!valid.has(s)) { console.error('Unknown step:', s, '(valid:', ALL_STEPS.join(', ') + ')'); process.exit(1); }
  const steps = new Set(o.steps ? want : ALL_STEPS);

  const parseArgsList = [SCRIPT('parse_paper.js'), '--code', String(o.code)];
  if (o.paper) parseArgsList.push('--paper', String(o.paper));
  if (o.link) parseArgsList.push('--link', o.link);
  if (o.label) parseArgsList.push('--label', o.label);
  if (o.year) parseArgsList.push('--year', o.year);
  if (o.reparse) parseArgsList.push('--force');

  const genArgs = [SCRIPT('generate_solution.js'), '--code', String(o.code), '--paper', String(o.paper)];
  if (o.force) genArgs.push('--force');
  if (o.questions) genArgs.push('--questions', String(o.questions));
  const buildArgs = [SCRIPT('build_solution_page.js'), '--code', String(o.code), '--paper', String(o.paper), '--publish'];
  const pdfArgs = [SCRIPT('build_app_solution_pdf.js'), '--code', String(o.code), '--paper', String(o.paper)];

  const map = {
    parse: () => run('Parse paper', parseArgsList),
    generate: () => run('Generate solutions', genArgs),
    build: () => run('Build solution page', buildArgs),
    pdf: () => run('Build offline solution PDF', pdfArgs),
    patch: () => o.dry ? console.log('[dry] patch site_db') : patchSiteDb(readDef()),
    rebuild: () => o.dry ? console.log('[dry] node scripts/generate.js') : run('Rebuild site', [path.join(ROOT, 'scripts', 'generate.js')]),
    sync: () => o.dry ? console.log('[dry] sync app catalog') : run('Sync app catalog', [path.join(ROOT, 'scripts', 'sync_to_app.js')]),
    manifest: () => o.dry ? console.log('[dry] update solutions.json') : updateManifest(readDef())
  };
  for (const s of ALL_STEPS) if (steps.has(s)) map[s]();
  console.log('\n✓ run_paper complete for ' + o.code + '/' + o.paper);
}

if (require.main === module) main();
module.exports = { ALL_STEPS, patchSiteDb, updateManifest };
