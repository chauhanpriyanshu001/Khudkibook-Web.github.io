const fs = require('fs');
const path = require('path');

const checkOnly = process.argv.includes('--check');
const webMain = path.join(__dirname, '..', 'public', 'main.json');
const appMain = path.join(__dirname, '..', '..', 'khudkibook', 'assets', 'catalog', 'main.json');
const appOverrides = path.join(__dirname, '..', '..', 'khudkibook', 'assets', 'catalog', 'overrides.json');
const appSolutionsFile = path.join(__dirname, '..', 'data', 'app_solutions.json');

if (!fs.existsSync(webMain)) {
  console.error('public/main.json not found. Run generate first.');
  process.exit(1);
}

const src = JSON.parse(fs.readFileSync(webMain, 'utf8'));
const appSolutions = fs.existsSync(appSolutionsFile)
  ? JSON.parse(fs.readFileSync(appSolutionsFile, 'utf8'))
  : {};
let injected = 0;
for (const list of Object.values(src)) {
  if (!Array.isArray(list)) continue;
  for (const entry of list) {
    const solutions = appSolutions[String(entry.bookLink || '').trim()];
    if (!Array.isArray(solutions) || solutions.length < 2) continue;
    entry.solutions = solutions;
    injected++;
  }
}

const isAppLink = (link) => /^(?:https?:\/\/|asset:)/i.test(String(link || '').trim());
const violations = [];
const flag = (branch, entry, message) => {
  violations.push(`${branch} / ${entry?.bookName || '?'} (${entry?.bookCode || '?'}): ${message}`);
};

for (const [branch, list] of Object.entries(src)) {
  if (!Array.isArray(list)) continue;
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    for (const [linksKey, labelsKey] of [
      ['booksLink', 'booksLinkLabels'],
      ['GujbooksLink', 'GujbooksLinkLabels']
    ]) {
      const links = Array.isArray(entry[linksKey]) ? entry[linksKey] : [];
      const labels = Array.isArray(entry[labelsKey]) ? entry[labelsKey] : [];
      if (links.length !== labels.length) {
        flag(branch, entry, `${linksKey}/${labelsKey} length mismatch (${links.length} vs ${labels.length})`);
      }
      links.forEach((link, i) => {
        if (!isAppLink(link)) flag(branch, entry, `${linksKey}[${i}] is not an app-safe link: ${link}`);
      });
    }
    const papers = Array.isArray(entry.bookPapers) ? entry.bookPapers : [];
    if (papers.length % 2 !== 0) flag(branch, entry, 'bookPapers has an unpaired label');
    for (let i = 0; i < papers.length; i += 2) {
      if (!isAppLink(papers[i])) flag(branch, entry, `bookPapers[${i}] is not an app-safe link: ${papers[i]}`);
    }
    const syllabus = String(entry.syllabus || '').trim();
    if (syllabus && syllabus !== '#' && !isAppLink(syllabus)) {
      flag(branch, entry, `syllabus is not an app-safe link: ${syllabus}`);
    }
    if (Array.isArray(entry.solutions)) {
      if (entry.solutions.length % 2 !== 0) flag(branch, entry, 'solutions has an unpaired label');
      for (let i = 0; i < entry.solutions.length; i += 2) {
        if (!isAppLink(entry.solutions[i])) {
          flag(branch, entry, `solutions[${i}] is not an app-safe link: ${entry.solutions[i]}`);
        }
      }
    }
  }
}

if (violations.length) {
  console.error(`Catalog link check FAILED — ${violations.length} violation(s):`);
  for (const v of violations.slice(0, 30)) console.error(`  - ${v}`);
  if (violations.length > 30) console.error(`  ... and ${violations.length - 30} more`);
  process.exit(1);
}
if (checkOnly) {
  console.log(`Catalog link check passed (${injected} solution placement(s) validated).`);
  process.exit(0);
}

fs.mkdirSync(path.dirname(appMain), { recursive: true });
fs.writeFileSync(appMain, `${JSON.stringify(src, null, 2)}\n`);
console.log(`Synced app catalog -> khudkibook/assets/catalog/main.json (${injected} solution placement(s))`);

const overrides = {};
for (const [branch, list] of Object.entries(src)) {
  if (!Array.isArray(list)) continue;
  for (const entry of list) {
    const solutions = Array.isArray(entry.solutions) ? entry.solutions : [];
    if (solutions.length < 2) continue;
    const link = String(entry.bookLink || '').trim();
    const byLink = link || `${branch}|${entry.bookCode}|${entry.sem}|${entry.bookName}`;
    const bySubject = `${entry.bookCode}|${entry.sem}|${entry.bookName}`;
    overrides[byLink] = solutions;
    overrides[bySubject] = solutions;
  }
}

fs.writeFileSync(appOverrides, `${JSON.stringify(overrides, null, 2)}\n`);
console.log(`Wrote ${Object.keys(overrides).length} catalog override keys -> khudkibook/assets/catalog/overrides.json`);
