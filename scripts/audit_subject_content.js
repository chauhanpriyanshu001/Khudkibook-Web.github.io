#!/usr/bin/env node
/**
 * Build a canonical map for *every* subject code and measure how much real
 * content the primary page carries.
 *
 * Why
 * ---
 * scripts/dedupe_subjects.js only groups pages that are already indexable, so it
 * knows about 24 codes but not the ~8,128 unique subjects that exist. Before we
 * decide which pages can be made valuable we need:
 *
 *   1. one canonical page per course code (so duplicates never count as value),
 *   2. a measurement of the real, subject-specific content on that page
 *      (syllabus units, topics, lecture hours, papers, textbooks, editorial).
 *
 * This pass is read-only: it never edits a page. It writes the map to
 * data/subject_canonicals_all.json and prints the distribution.
 *
 * Usage: node scripts/audit_subject_content.js [--verbose]
 */

'use strict';

const fs = require('fs');
const path = require('path');
const {
    cleanUrl,
    isSubjectPage,
    hasRealBook,
    hasRealPapers,
    hasOriginalEditorial,
    visibleWordCount,
    DEFAULT_SITE_URL
} = require('./lib/seo');

const ROOT_DIR = process.env.KB_ROOT || path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const OUT_PATH = path.join(ROOT_DIR, 'data', 'subject_canonicals_all.json');
const SYLLABUS_FILE = path.join(ROOT_DIR, 'data', 'syllabus_content.json');

const VERBOSE = process.argv.includes('--verbose');
const SKIP_DIRS = new Set(['templates', 'data', 'assets', 'icons']);

const CANONICAL_RE = /<link\s+rel=["']canonical["']\s+href=["']([^"']+)["']/i;
const ROBOTS_RE = /<meta\s+name=["']robots["']\s+content=["']([^"']*)["']/i;

function walk(dir, out = []) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (SKIP_DIRS.has(entry.name)) continue;
        const abs = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(abs, out);
        else if (entry.isFile() && entry.name.toLowerCase().endsWith('.html')) out.push(abs);
    }
    return out;
}

function attr(html, re) {
    const m = re.exec(html);
    return m ? m[1] : null;
}

function selfCanonical(relPosix) {
    let p = relPosix;
    if (/\/index\.html$/i.test(p)) p = p.slice(0, -'index.html'.length);
    else if (/\.html$/i.test(p)) p = p.slice(0, -'.html'.length);
    return cleanUrl('/' + p, DEFAULT_SITE_URL);
}

function isSlugFile(relPosix) {
    const base = path.posix.basename(relPosix, '.html');
    return !/^[0-9]/.test(base) && !/^C[0-9]/.test(base) && !/^DI[0-9]/.test(base);
}

function usableTopic(t) {
    const words = String(t || '').split(/\s+/).filter(Boolean);
    if (words.length < 2) return false;
    return words.filter((w) => /[a-z]{2}/i.test(w)).length >= 2;
}

function loadSyllabus() {
    try {
        return JSON.parse(fs.readFileSync(SYLLABUS_FILE, 'utf8'));
    } catch (e) {
        return {};
    }
}

const syllabus = loadSyllabus();

function syllabusFacts(code) {
    const entry = syllabus[code];
    if (!entry || !Array.isArray(entry.units)) {
        return { units: 0, topics: 0, hours: 0, hoursUnits: 0 };
    }
    let topics = 0;
    let hours = 0;
    let hoursUnits = 0;
    for (const u of entry.units) {
        topics += (u.topics || []).filter(usableTopic).length;
        if (Number.isFinite(Number(u.hours)) && Number(u.hours) > 0) {
            hours += Number(u.hours);
            hoursUnits += 1;
        }
    }
    return { units: entry.units.length, topics, hours, hoursUnits };
}

function score(page) {
    let s = 0;
    if (page.editorial) s += 10000;
    if (page.realBook) s += 1000;
    if (page.realPapers) s += 300;
    if (page.hasSyllabus) s += 200;
    if (isSlugFile(page.rel)) s += 100;
    s -= (page.rel.split('/').length - 1) * 10;
    s += Math.min(page.words, 800) / 10;
    return s;
}

const groups = new Map();
let scanned = 0;

for (const file of walk(PUBLIC_DIR)) {
    const rel = path.relative(PUBLIC_DIR, file).split(path.sep).join('/');
    if (!/\/sem\d+\/[^/]+\.html$/i.test('/' + rel)) continue;
    if (/(?:\/index|\/homepage)\.html$/i.test('/' + rel)) continue;

    const html = fs.readFileSync(file, 'utf8');
    if (!isSubjectPage(html)) continue;
    const code = attr(html, /"courseCode"\s*:\s*"([^"]*)"/);
    if (!code) continue;

    scanned += 1;
    const robots = attr(html, ROBOTS_RE) || '';
    const page = {
        file,
        rel,
        code,
        noindex: /noindex/i.test(robots),
        canonical: attr(html, CANONICAL_RE),
        editorial: hasOriginalEditorial(html),
        realBook: hasRealBook(html),
        realPapers: hasRealPapers(html),
        hasSyllabus: /class="kb-syllabus"/i.test(html),
        words: visibleWordCount(html)
    };
    if (!groups.has(code)) groups.set(code, []);
    groups.get(code).push(page);
}

const map = {};
const stats = {
    scanned,
    codes: 0,
    duplicateFiles: 0,
    withSyllabus: 0,
    withPapers: 0,
    withBook: 0,
    withEditorial: 0,
    buckets: { lt300: 0, ge300: 0, ge600: 0, ge900: 0, ge1200: 0 }
};

for (const [code, list] of groups) {
    stats.codes += 1;
    stats.duplicateFiles += list.length - 1;
    list.sort((a, b) => score(b) - score(a) || a.rel.localeCompare(b.rel));
    const primary = list[0];
    const facts = syllabusFacts(code);

    const entry = {
        primary: primary.canonical
            ? cleanUrl(primary.canonical, DEFAULT_SITE_URL)
            : selfCanonical(primary.rel),
        primaryPage: primary.rel,
        duplicates: list.slice(1).map((p) => p.rel),
        fileCount: list.length,
        noindex: primary.noindex,
        editorial: primary.editorial,
        realBook: primary.realBook,
        realPapers: primary.realPapers,
        hasSyllabus: primary.hasSyllabus,
        words: primary.words,
        units: facts.units,
        topics: facts.topics,
        lectureHours: facts.hours,
        hoursUnits: facts.hoursUnits
    };
    map[code] = entry;

    if (entry.hasSyllabus) stats.withSyllabus += 1;
    if (entry.realPapers) stats.withPapers += 1;
    if (entry.realBook) stats.withBook += 1;
    if (entry.editorial) stats.withEditorial += 1;

    if (entry.words < 300) stats.buckets.lt300 += 1;
    if (entry.words >= 300) stats.buckets.ge300 += 1;
    if (entry.words >= 600) stats.buckets.ge600 += 1;
    if (entry.words >= 900) stats.buckets.ge900 += 1;
    if (entry.words >= 1200) stats.buckets.ge1200 += 1;

    if (VERBOSE) {
        console.log(
            `${code} ${String(entry.words).padStart(5)}w units=${entry.units} topics=${entry.topics} ` +
            `syl=${entry.hasSyllabus ? 'y' : 'n'} papers=${entry.realPapers ? 'y' : 'n'} ` +
            `book=${entry.realBook ? 'y' : 'n'} ed=${entry.editorial ? 'y' : 'n'} ${entry.primaryPage}`
        );
    }
}

const out = {
    generatedAt: new Date().toISOString(),
    note: 'One canonical page per GTU course code (all codes, not only indexable) with real-content measurements.',
    codes: map
};
fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
fs.writeFileSync(OUT_PATH, JSON.stringify(out, null, 2));

console.log('audit subject content (read-only)');
console.log(`  subject files scanned : ${stats.scanned}`);
console.log(`  unique course codes   : ${stats.codes}`);
console.log(`  redundant files       : ${stats.duplicateFiles}`);
console.log(`  primary has syllabus  : ${stats.withSyllabus}`);
console.log(`  primary has papers    : ${stats.withPapers}`);
console.log(`  primary has textbook  : ${stats.withBook}`);
console.log(`  primary has editorial : ${stats.withEditorial}`);
console.log('  primary visible words :');
console.log(`    < 300               : ${stats.buckets.lt300}`);
console.log(`    >= 300              : ${stats.buckets.ge300}`);
console.log(`    >= 600              : ${stats.buckets.ge600}`);
console.log(`    >= 900              : ${stats.buckets.ge900}`);
console.log(`    >= 1200             : ${stats.buckets.ge1200}`);
console.log(`  map                   : ${path.relative(ROOT_DIR, OUT_PATH)}`);
