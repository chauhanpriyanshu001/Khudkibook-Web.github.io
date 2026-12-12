#!/usr/bin/env node
/**
 * One-off migration: bring the already-committed pages in public/ in line with
 * the indexing rules in scripts/lib/seo.js.
 *
 * The site is deployed from committed HTML, not built on CI, so fixing the
 * generators alone would not change a single live URL until someone next ran
 * `node scripts/generate.js` -- and that only covers the pages it owns, not the
 * hand-written top-level pages or the blog. This rewrites every committed page
 * in place:
 *
 *   1. canonical / og:url / twitter:url  -> the clean, non-redirecting URL
 *   2. robots meta                      -> index the enriched catalog hubs that
 *                                          clear the word floor; keep thin
 *                                          shells and unreviewed subject pages
 *                                          noindex, follow
 *   3. same-site links                  -> clean form, dropping a 301 per link
 *
 * Safe to re-run: every rewrite is idempotent, and a file whose content does not
 * change is not rewritten (mtime preserved, so git sees no phantom churn).
 *
 * Usage: node scripts/fix_indexing.js [--dry] [--verbose]
 */

const fs = require('fs');
const path = require('path');
const { cleanUrl, cleanInternalLinks, isThinPlaceholder, isLowValueSubjectPage, isSubjectPage, visibleWordCount, DEFAULT_SITE_URL } = require('./lib/seo');

const ROOT_DIR = process.env.KB_ROOT || path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const CANONICAL_MAP_FILE = path.join(ROOT_DIR, 'data', 'subject_canonicals.json');

// One canonical primary per GTU course code, written by dedupe_subjects.js.
// Used to point legacy subject copies (and pages that never got a canonical)
// at the page that is already the chosen indexable version for that code.
let canonicalMap = {};
try {
    canonicalMap = JSON.parse(fs.readFileSync(CANONICAL_MAP_FILE, 'utf8')).codes || {};
} catch (_) {
    canonicalMap = {};
}

const DRY = process.argv.includes('--dry');
const VERBOSE = process.argv.includes('--verbose');

// Same directories gen_sitemap.js ignores: templates are the source of every
// page, not pages themselves, and the rest hold no HTML.
const SKIP_DIRS = new Set(['templates', 'data', 'assets', 'icons']);

function walk(dir, out = []) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (SKIP_DIRS.has(entry.name)) continue;
        const abs = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(abs, out);
        else if (entry.isFile() && entry.name.toLowerCase().endsWith('.html')) out.push(abs);
    }
    return out;
}

const ROBOTS_DEFAULT = 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';
const ROBOTS_THIN = 'noindex, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';

// A branch / semester hub must carry at least this much visible copy before it
// is treated as a search landing page. The enriched hubs sit around 300-700
// words; the empty generated shells fall well below this, so the floor keeps the
// shells noindex without a path allowlist that would rot.
const MIN_INDEX_WORDS = 300;

const reCanonical = /(<link\s+rel=["']canonical["']\s+href=["'])([^"']+)(["'])/i;
const reOgUrl = /(<meta\s+property=["']og:url["']\s+content=["'])([^"']+)(["'])/i;
const reTwitterUrl = /(<meta\s+name=["']twitter:url["']\s+content=["'])([^"']+)(["'])/i;
const reRobots = /(<meta\s+name=["']robots["']\s+content=["'])([^"']+)(["'])/i;

const stats = {
    files: 0, changed: 0, canonicalFixed: 0, urlsFixed: 0,
    linksFixed: 0, indexed: 0, noindexed: 0, skippedNoindex: 0
};

for (const file of walk(PUBLIC_DIR)) {
    stats.files++;
    const before = fs.readFileSync(file, 'utf8');
    let after = before;
    let touched = false;

    // 1. Canonical and the social mirrors of it must name the same URL, so all
    //    three go through cleanUrl together.
    const cm = reCanonical.exec(after);
    if (cm) {
        const clean = cleanUrl(cm[2], DEFAULT_SITE_URL);
        if (clean !== cm[2]) {
            after = after.replace(reCanonical, `$1${clean}$3`);
            after = after.replace(reOgUrl, (m, a, u, c) => (u === cm[2] ? `${a}${clean}${c}` : m));
            after = after.replace(reTwitterUrl, (m, a, u, c) => (u === cm[2] ? `${a}${clean}${c}` : m));
            stats.canonicalFixed++;
            touched = true;
        }
    } else {
        // A page with no canonical at all lets the .html and slashless forms be
        // indexed as separate URLs. Point it at the best equivalent, in order:
        //   1. the deduped primary for its GTU course code,
        //   2. the current tree when this is a legacy `diploma/` copy,
        //   3. its own clean URL.
        // 404/error pages are left bare: they are noindex and must not claim a
        // canonical.
        const rel = path.relative(PUBLIC_DIR, file).split(path.sep).join('/');
        if (!/(?:^|\/)404\.html$/i.test(rel)) {
            let derived = null;
            const code = (after.match(/"courseCode"\s*:\s*"([^"]*)"/) || [])[1];
            if (code && canonicalMap[code] && canonicalMap[code].primary) {
                derived = canonicalMap[code].primary;
            } else if (rel.startsWith('diploma/')) {
                const stripped = rel.slice('diploma/'.length);
                const abs = path.join(PUBLIC_DIR, stripped);
                const exists = fs.existsSync(abs)
                    || fs.existsSync(`${abs}.html`)
                    || fs.existsSync(path.join(abs, 'index.html'));
                if (exists) derived = cleanUrl(`/${stripped}`, DEFAULT_SITE_URL);
            }
            if (!derived) derived = cleanUrl(`/${rel}`, DEFAULT_SITE_URL);

            const link = `  <link rel="canonical" href="${derived}" />`;
            const anchor = after.match(/<meta\s+charset=[^>]*>/i) || after.match(/<head[^>]*>/i);
            if (anchor) {
                after = after.replace(anchor[0], `${anchor[0]}\n${link}`);
                stats.canonicalFixed++;
                touched = true;
                if (VERBOSE) console.log(`  + canonical ${derived} (${rel})`);
            }
        }
    }

    // 2. Indexing gate.
    //    Branch landings and semester hubs become search landing pages once they
    //    carry the per-page editorial copy (MIN_INDEX_WORDS) and a canonical;
    //    empty generated shells stay noindex. Subject pages are re-evaluated from
    //    their current content (editorial, or a compiled guide over papers +
    //    syllabus) so adding a guide to a committed page can index it without a
    //    full regenerate. Everything else keeps whatever directive it has, so
    //    deliberately noindexed utility/orphan pages are never resurrected.
    //    This pass never deletes or redirects.
    const rel = path.relative(PUBLIC_DIR, file).split(path.sep).join('/');
    const isBranchLanding = /(?:^|\/)[^/]*homepage\.html$/i.test(rel);
    const isSemesterIndex = /(?:^|\/)sem\d+\/(?:index|homepage)\.html$/i.test(rel);
    const isCatalogIndex = isBranchLanding || isSemesterIndex;
    const hasCanonical = reCanonical.test(after);
    const words = visibleWordCount(after);

    // An alias/twin page whose canonical names another URL must never be
    // indexable, however good its body is -- that would recreate the duplicate
    // URLs this pass exists to remove.
    const selfUrl = cleanUrl(`/${rel}`, DEFAULT_SITE_URL);
    const canonicalHref = (reCanonical.exec(after) || [])[2];
    const isSelfCanonical = !!canonicalHref && cleanUrl(canonicalHref, DEFAULT_SITE_URL) === selfUrl;

    const catalogIsIndexable = isCatalogIndex && hasCanonical && isSelfCanonical && words >= MIN_INDEX_WORDS
        && !isThinPlaceholder(after) && !isLowValueSubjectPage(after);
    const subjectIsIndexable = isSubjectPage(after) && isSelfCanonical
        && !isThinPlaceholder(after) && !isLowValueSubjectPage(after);

    const rm = reRobots.exec(after);
    const current = rm ? rm[2] : null;

    let target = current;
    if (isCatalogIndex) {
        target = catalogIsIndexable ? ROBOTS_DEFAULT : ROBOTS_THIN;
    } else if (isSubjectPage(after)) {
        target = subjectIsIndexable ? ROBOTS_DEFAULT : ROBOTS_THIN;
    }

    if (current !== null && target !== current) {
        after = after.replace(reRobots, `$1${target}$3`);
        touched = true;
        if (target === ROBOTS_DEFAULT) {
            stats.indexed++;
            if (VERBOSE) console.log(`  ^ index ${rel} (${words} words)`);
        } else {
            stats.noindexed++;
        }
    } else if (current !== null && target === ROBOTS_THIN) {
        stats.skippedNoindex++;
    }

    // 3. Same-site links. Anchors, assets and external hosts are untouched.
    const linked = cleanInternalLinks(after, DEFAULT_SITE_URL);
    if (linked !== after) {
        const count = (after.match(/href="\/[^"#?]*\.html(?:#[^"]*)?"/gi) || []).length;
        stats.linksFixed += count;
        after = linked;
        touched = true;
    }

    if (after !== before) {
        stats.changed++;
        if (!DRY) fs.writeFileSync(file, after);
    }
}

console.log(`${DRY ? '[dry] ' : ''}scanned ${stats.files} pages`);
console.log(`  rewrote        ${stats.changed}`);
console.log(`  canonical/url  ${stats.canonicalFixed}`);
console.log(`  index enabled  ${stats.indexed}`);
console.log(`  noindex added  ${stats.noindexed}`);
console.log(`  links cleaned  ${stats.linksFixed}`);
console.log(`  already noindex ${stats.skippedNoindex}`);
