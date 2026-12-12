const fs = require('fs');
const path = require('path');
const crawler = require('./gtu_crawler.js');

const ROOT = path.resolve(__dirname, '..', '..');
const DATA_DIR = path.join(ROOT, 'data');
const PUBLIC_DIR = path.join(ROOT, 'public');
const PROGRESS_FILE = path.join(DATA_DIR, 'gtu_full_papers_progress.json');
const CRAWLED_FILE = path.join(DATA_DIR, 'crawled_gtu_papers.json');
const MAIN_FILE = path.join(PUBLIC_DIR, 'main.json');
const HOME_BOOKS_FILE = path.join(PUBLIC_DIR, 'data', 'home_books.json');
const APP_MAIN_FILE = path.resolve(ROOT, '..', 'khudkibook', 'assets', 'catalog', 'main.json');

const API_BASE = 'https://gtu.ac.in/api/v1/question-papers/archive/search/?page_size=100';
const GTU_ORIGIN = 'https://gtu.ac.in';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';
const DOMAIN_COURSES = { be: 'BE', me: 'ME', diploma: 'DI' };
const CONCURRENCY = 8;

function parseArgs(argv) {
  const opts = { dryRun: false, snapshot: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--dry-run') opts.dryRun = true;
    else if (argv[i] === '--snapshot') opts.snapshot = path.resolve(String(argv[++i] || ''));
  }
  return opts;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchJson(url, retries = 5) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const response = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'Accept-Language': 'en-US,en;q=0.9',
          Referer: 'https://gtu.ac.in/student-corner/examination/question-paper-repository',
          'User-Agent': UA
        }
      });
      const text = await response.text();
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${text.slice(0, 120)}`);
      let json;
      try {
        json = JSON.parse(text);
      } catch (error) {
        throw new Error(`Non-JSON response: ${text.slice(0, 120)}`);
      }
      if (!json.success || !json.data || !Array.isArray(json.data.papers)) {
        throw new Error(`Unexpected response: ${text.slice(0, 120)}`);
      }
      return json;
    } catch (error) {
      lastError = error;
      if (attempt < retries) await sleep(1000 * (attempt + 1));
    }
  }
  throw lastError;
}

async function fetchArchive() {
  const first = await fetchJson(`${API_BASE}&page=1`);
  const totalPages = first.data.total_pages;
  const total = first.data.total;
  const pages = [first];

  for (let start = 2; start <= totalPages; start += CONCURRENCY) {
    const batch = [];
    for (let page = start; page < Math.min(start + CONCURRENCY, totalPages + 1); page++) {
      batch.push(page);
    }
    const results = await Promise.all(batch.map((page) => fetchJson(`${API_BASE}&page=${page}`)));
    pages.push(...results);
    console.log(`[fetch] ${Math.min(start + batch.length - 1, totalPages)}/${totalPages} pages`);
  }

  pages.sort((a, b) => a.data.page - b.data.page);
  const papers = pages.flatMap((page) => page.data.papers);
  if (papers.length !== total) {
    throw new Error(`Expected ${total} papers but fetched ${papers.length}`);
  }
  return papers;
}

function sessionRank(session) {
  const raw = String(session || '');
  const year = parseInt(raw.replace(/^[SW]/i, ''), 10) || 0;
  return year * 2 + (/^W/i.test(raw) ? 1 : 0);
}

function sessionLabel(session) {
  const raw = String(session || '');
  const year = raw.replace(/^[SW]/i, '');
  const season = /^W/i.test(raw) ? 'Winter' : 'Summer';
  return `${season} ${year} Exam Paper`;
}

function normalizePaper(raw, extype) {
  const session = String(raw.session || '').trim();
  const linkPath = String(raw.download_url || raw.file_url || '').trim();
  if (!session || !linkPath) return null;
  return {
    subjectCode: String(raw.subject_code || '').trim(),
    session,
    course: String(raw.course || '').trim(),
    extype,
    year: session.replace(/^[SW]/i, ''),
    label: sessionLabel(session),
    link: new URL(linkPath, GTU_ORIGIN).href,
    type: 'paper'
  };
}

function dedupe(papers) {
  const seen = new Set();
  return papers
    .filter((paper) => paper && paper.subjectCode && paper.link)
    .sort((a, b) => sessionRank(b.session) - sessionRank(a.session) || a.course.localeCompare(b.course) || a.link.localeCompare(b.link))
    .filter((paper) => {
      if (seen.has(paper.link)) return false;
      seen.add(paper.link);
      return true;
    });
}

function collectContexts(db) {
  const contexts = [];
  const codes = new Set();
  for (const university of db.universities || []) {
    for (const domain of university.domains || []) {
      for (const branch of domain.branches || []) {
        for (const semester of branch.semesters || []) {
          for (const subject of semester.subjects || []) {
            const code = String(subject.code || '').trim();
            if (!code) continue;
            codes.add(code);
            contexts.push({ domain: domain.id, code, subject });
          }
        }
      }
    }
  }
  return { contexts, codes };
}

function groupByCode(papers) {
  const grouped = new Map();
  for (const paper of papers) {
    const code = String(paper.subject_code || '').trim();
    if (!code) continue;
    if (!grouped.has(code)) grouped.set(code, []);
    grouped.get(code).push(paper);
  }
  return grouped;
}

function replacePaperMaterials(subject, materials) {
  const before = [];
  const after = [];
  let sawPaper = false;
  for (const material of subject.materials || []) {
    if (String(material.type || '').toLowerCase() === 'paper') {
      sawPaper = true;
    } else if (sawPaper) {
      after.push(material);
    } else {
      before.push(material);
    }
  }
  subject.materials = [...before, ...materials, ...after];
}

function buildMaterialIndex(db) {
  const byKey = new Map();
  const byCode = new Map();
  for (const university of db.universities || []) {
    for (const domain of university.domains || []) {
      for (const branch of domain.branches || []) {
        for (const semester of branch.semesters || []) {
          for (const subject of semester.subjects || []) {
            const code = String(subject.code || '').trim();
            if (!code) continue;
            const key = `${branch.id}|${semester.id}|${code}`;
            const materials = (subject.materials || [])
              .filter((material) => String(material.type || '').toLowerCase() === 'paper')
              .map((material) => ({ link: material.link, label: material.label || 'Paper' }));
            if (!byKey.has(key)) byKey.set(key, materials);
            if (!byCode.has(code)) byCode.set(code, materials);
          }
        }
      }
    }
  }
  return { byKey, byCode };
}

function buildArchiveUrlMap(papers) {
  const map = new Map();
  for (const paper of papers) {
    const key = `${paper.session}/${paper.course}/${paper.file_name}`.replace(/\.pdf$/i, '').toUpperCase();
    if (!map.has(key)) {
      map.set(key, new URL(String(paper.download_url || paper.file_url), GTU_ORIGIN).href);
    }
  }
  return map;
}

function patchMainJson(index) {
  const main = JSON.parse(fs.readFileSync(MAIN_FILE, 'utf-8'));
  let entries = 0;
  let links = 0;
  for (const [branchId, list] of Object.entries(main)) {
    if (branchId === 'home') continue;
    for (const entry of list || []) {
      const code = String(entry.bookCode || '').trim();
      const sem = String(entry.sem || '').trim();
      const materials = index.byKey.get(`${branchId}|${sem}|${code}`) || index.byCode.get(code) || [];
      entry.bookPapers = materials.flatMap((material) => [material.link, material.label]);
      entries++;
      links += materials.length;
    }
  }
  main.home = (main.it || []).slice(0, 8);
  return { main, entries, links };
}

function walkFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(file, out);
    else out.push(file);
  }
  return out;
}

function patchHtmlFiles(urlMap) {
  const files = walkFiles(PUBLIC_DIR).filter((file) => file.toLowerCase().endsWith('.html'));
  const pattern = /<a\s+href="(https?:\/\/(?:old26\.)?gtu\.ac\.in\/uploads\/([A-Z]\d{4})\/([A-Z]{1,4})\/([A-Z]?\d{7})\.pdf)"([^>]*)>([\s\S]*?)<\/a>/gi;
  const stats = { changedFiles: 0, links: 0, removed: 0 };
  for (const file of files) {
    const before = fs.readFileSync(file, 'utf8');
    const after = before.replace(pattern, (full, url, session, course, code, attrs, inner) => {
      const replacement = urlMap.get(`${session}/${course}/${code}`.toUpperCase());
      if (!replacement) {
        stats.removed++;
        return '';
      }
      stats.links++;
      return `<a href="${replacement}"${attrs}>${inner}</a>`;
    });
    if (after !== before) {
      fs.writeFileSync(file, after);
      stats.changedFiles++;
    }
  }
  return stats;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const rawPapers = opts.snapshot
    ? JSON.parse(fs.readFileSync(opts.snapshot, 'utf-8')).papers
    : null;

  const run = async () => {
    const papers = rawPapers || await fetchArchive();
    const db = crawler.loadDatabase();
    const byCode = groupByCode(papers);
    const { contexts, codes } = collectContexts(db);

    const stats = {
      archivePapers: papers.length,
      archiveCodes: byCode.size,
      subjectContexts: contexts.length,
      contextsChanged: 0,
      oldPaperMaterials: 0,
      newPaperMaterials: 0,
      contextsWithPapers: 0
    };

    const progressRecords = new Map();
    const crawledRecords = new Map();

    for (const context of contexts) {
      const raw = byCode.get(context.code) || [];
      const expectedCourse = DOMAIN_COURSES[context.domain];
      let selected = expectedCourse ? raw.filter((paper) => paper.course === expectedCourse) : [];
      if (!selected.length) selected = raw;
      const normalized = dedupe(selected.map((paper) => normalizePaper(paper, expectedCourse || '')));
      const materials = normalized.map((paper) => ({
        type: 'paper',
        label: paper.label,
        link: paper.link,
        year: paper.year
      }));

      const existing = (context.subject.materials || []).filter((material) => String(material.type || '').toLowerCase() === 'paper');
      stats.oldPaperMaterials += existing.length;
      stats.newPaperMaterials += materials.length;
      if (materials.length) stats.contextsWithPapers++;
      if (JSON.stringify(existing) !== JSON.stringify(materials)) stats.contextsChanged++;
      replacePaperMaterials(context.subject, materials);

      for (const paper of normalized) {
        if (!progressRecords.has(paper.link)) progressRecords.set(paper.link, paper);
        const key = `${context.code}|${paper.link}`;
        if (!crawledRecords.has(key)) {
          crawledRecords.set(key, Object.assign({}, paper, { verified: true, scrapedAt: new Date().toISOString() }));
        }
      }
    }

    const progress = { queried: {}, papersByCode: {} };
    for (const code of codes) {
      progress.queried[code] = true;
      progress.papersByCode[code] = [];
    }
    for (const paper of progressRecords.values()) {
      if (!progress.papersByCode[paper.subjectCode]) progress.papersByCode[paper.subjectCode] = [];
      progress.papersByCode[paper.subjectCode].push(Object.assign({}, paper));
    }

    console.log(JSON.stringify(stats, null, 2));
    console.log(`progress codes: ${Object.keys(progress.papersByCode).length}; progress papers: ${progressRecords.size}`);

    if (opts.dryRun) {
      console.log('Dry run; no files written.');
      return;
    }

    crawler.saveDatabase(db);
    fs.writeFileSync(PROGRESS_FILE, JSON.stringify(progress, null, 2));
    fs.writeFileSync(CRAWLED_FILE, JSON.stringify(Array.from(crawledRecords.values()), null, 2));

    const mainPatch = patchMainJson(buildMaterialIndex(db));
    fs.writeFileSync(MAIN_FILE, JSON.stringify(mainPatch.main, null, 2));
    fs.mkdirSync(path.dirname(HOME_BOOKS_FILE), { recursive: true });
    fs.writeFileSync(HOME_BOOKS_FILE, JSON.stringify(mainPatch.main.home, null, 2));
    fs.mkdirSync(path.dirname(APP_MAIN_FILE), { recursive: true });
    fs.copyFileSync(MAIN_FILE, APP_MAIN_FILE);

    const htmlPatch = patchHtmlFiles(buildArchiveUrlMap(papers));
    console.log(`Patched main.json entries: ${mainPatch.entries}; paper links: ${mainPatch.links}`);
    console.log(`Patched HTML files: ${htmlPatch.changedFiles}; paper links: ${htmlPatch.links}; removed stale links: ${htmlPatch.removed}`);
    console.log('Updated site_db.json, paper caches, public JSON, HTML paper links, and app catalog.');
  };

  run().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

main();
