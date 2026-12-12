#!/usr/bin/env node
/**
 * Add the data-derived study guide to the canonical page for every subject code
 * that has real syllabus or paper data.
 *
 * Uses data/subject_canonicals_all.json (written by
 * scripts/audit_subject_content.js) so only the one canonical page per course
 * code is touched — never the duplicates.
 *
 * Pages that already carry the hand-reviewed `kb-subject-editorial` block are
 * skipped, because that copy already includes preparation guidance.
 *
 * Idempotent: the block is stripped and re-inserted.
 *
 * Usage:
 *   node scripts/enrich_subject_data.js [--dry] [--verbose] [--limit N] [--codes a,b,c]
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { renderSubjectGuide, stripSubjectGuide } = require('./lib/subject_guide');
const { cleanUrl, visibleWordCount, DEFAULT_SITE_URL } = require('./lib/seo');

const ROOT_DIR = process.env.KB_ROOT || path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const MAP_PATH = path.join(ROOT_DIR, 'data', 'subject_canonicals_all.json');

const DRY = process.argv.includes('--dry');
const VERBOSE = process.argv.includes('--verbose');
const STRIP = process.argv.includes('--strip');

function argValue(name) {
    const i = process.argv.indexOf(name);
    return i !== -1 ? process.argv[i + 1] : '';
}

const LIMIT = Number(argValue('--limit')) || 0;
const CODES = argValue('--codes')
    ? new Set(argValue('--codes').split(',').map((c) => c.trim()).filter(Boolean))
    : null;

function insertBlock(html, block) {
    const syllabus = /<section\s+class="kb-syllabus"/i.exec(html);
    if (syllabus) return html.slice(0, syllabus.index) + block + html.slice(syllabus.index);

    const contribs = /<div class="kb-contribs-section"/i.exec(html);
    if (contribs) return html.slice(0, contribs.index) + block + html.slice(contribs.index);

    const closeMain = html.lastIndexOf('</main>');
    if (closeMain !== -1) return html.slice(0, closeMain) + block + html.slice(closeMain);
    return null;
}

if (!fs.existsSync(MAP_PATH)) {
    console.error(`Missing ${path.relative(ROOT_DIR, MAP_PATH)}. Run: node scripts/audit_subject_content.js`);
    process.exit(1);
}

const map = JSON.parse(fs.readFileSync(MAP_PATH, 'utf8')).codes || {};

/**
 * The audit map records one "primary" page per course code, but for codes with
 * a slug and a numeric twin the recorded page can itself canonicalise to the
 * slug. Inserting the guide there would leave the page noindex (its canonical
 * names another URL). Follow the canonical to the page that actually answers
 * the URL, so the guide lands on the indexable copy.
 */
function resolvePrimaryFile(entry) {
    const direct = path.join(PUBLIC_DIR, entry.primaryPage);
    if (!fs.existsSync(direct)) return direct;
    let canonical = null;
    try {
        const html = fs.readFileSync(direct, 'utf8');
        const m = /<link\s+rel=["']canonical["']\s+href=["']([^"']+)["']/i.exec(html);
        canonical = m ? m[1] : null;
    } catch (e) {
        return direct;
    }
    if (!canonical) return direct;
    const selfRel = entry.primaryPage.split(path.sep).join('/');
    const selfUrl = cleanUrl(`/${selfRel}`, DEFAULT_SITE_URL);
    const canonUrl = cleanUrl(canonical, DEFAULT_SITE_URL);
    if (canonUrl === selfUrl) return direct;

    const rel = canonUrl.replace(DEFAULT_SITE_URL, '').replace(/^\/+/, '');
    if (!rel) return direct;
    const asFile = path.join(PUBLIC_DIR, `${rel}.html`);
    if (fs.existsSync(asFile)) return asFile;
    const asIndex = path.join(PUBLIC_DIR, rel, 'index.html');
    if (fs.existsSync(asIndex)) return asIndex;
    return direct;
}

const stats = {
    codes: 0,
    skippedEditorial: 0,
    skippedNoData: 0,
    rewritten: 0,
    unchanged: 0,
    missingPage: 0,
    wordsBefore: 0,
    wordsAfter: 0
};
const buckets = { lt300: 0, ge300: 0, ge600: 0, ge900: 0, ge1200: 0 };

let processed = 0;
for (const [code, entry] of Object.entries(map)) {
    if (CODES && !CODES.has(code)) continue;
    if (LIMIT && processed >= LIMIT) break;
    processed += 1;
    stats.codes += 1;

    const file = resolvePrimaryFile(entry);
    if (!fs.existsSync(file)) { stats.missingPage += 1; continue; }
    const rel = path.relative(PUBLIC_DIR, file).split(path.sep).join('/');

    const before = fs.readFileSync(file, 'utf8');

    if (STRIP) {
        const stripped = stripSubjectGuide(before);
        if (stripped !== before) {
            stats.rewritten += 1;
            if (!DRY) fs.writeFileSync(file, stripped);
            if (VERBOSE) console.log(`  - ${rel} (${code})`);
        } else {
            stats.unchanged += 1;
        }
        continue;
    }

    if (/class="kb-subject-editorial"/i.test(before)) { stats.skippedEditorial += 1; continue; }

    const block = renderSubjectGuide(code, before);
    if (!block) { stats.skippedNoData += 1; continue; }

    const stripped = stripSubjectGuide(before);
    const after = insertBlock(stripped, block);
    if (!after) { stats.skippedNoData += 1; continue; }

    const wb = visibleWordCount(before);
    const wa = visibleWordCount(after);
    stats.wordsBefore += wb;
    stats.wordsAfter += wa;

    if (wa < 300) buckets.lt300 += 1;
    if (wa >= 300) buckets.ge300 += 1;
    if (wa >= 600) buckets.ge600 += 1;
    if (wa >= 900) buckets.ge900 += 1;
    if (wa >= 1200) buckets.ge1200 += 1;

    if (after !== before) {
        stats.rewritten += 1;
        if (!DRY) fs.writeFileSync(file, after);
        if (VERBOSE) console.log(`  + ${rel} (${code}) ${wb}w -> ${wa}w`);
    } else {
        stats.unchanged += 1;
    }
}

console.log(`${DRY ? '[dry] ' : ''}enrich canonical subject pages with data-derived study guides`);
console.log(`  canonical pages examined : ${stats.codes}`);
console.log(`  skipped (reviewed copy)  : ${stats.skippedEditorial}`);
console.log(`  skipped (no data)        : ${stats.skippedNoData}`);
console.log(`  missing page             : ${stats.missingPage}`);
console.log(`  rewritten                : ${stats.rewritten}`);
console.log(`  unchanged                : ${stats.unchanged}`);
console.log(`  avg words before/after   : ${(stats.wordsBefore / Math.max(stats.rewritten + stats.unchanged, 1)).toFixed(0)} -> ${(stats.wordsAfter / Math.max(stats.rewritten + stats.unchanged, 1)).toFixed(0)}`);
console.log('  post-enrichment visible words:');
console.log(`    < 300                  : ${buckets.lt300}`);
console.log(`    >= 300                 : ${buckets.ge300}`);
console.log(`    >= 600                 : ${buckets.ge600}`);
console.log(`    >= 900                 : ${buckets.ge900}`);
console.log(`    >= 1200                : ${buckets.ge1200}`);
