/**
 * Shared URL and thin-content rules for indexing.
 *
 * Firebase serves this project with `cleanUrls: true`, so every on-disk
 * `foo.html` is ALSO reachable at `/foo` -- and the `.html` form 301s to it.
 * A canonical or a <loc> ending in `.html` therefore points at a redirect,
 * which Search Console reports as "Page with redirect" and costs a crawl hop
 * on every URL on the site. Every declared URL must go through cleanUrl() so
 * it is the one form that actually answers 200.
 *
 * The rules live here rather than in each caller so the sitemap, the canonical
 * tags and the noindex pass can never disagree about what counts as thin.
 */

const DEFAULT_SITE_URL = 'https://khudkibook.in';

// Hosts this project has ever been served from. A canonical left pointing at an
// old host (or the firebase .web.app alias) is rewritten onto the canonical host.
const KNOWN_HOSTS = /^(?:https?:)?\/\/(?:www\.)?(?:khudkibook\.in|khudkibook\.web\.app|khudkibook\.com)(?=\/|$)/i;

/**
 * Rewrite a site path or absolute URL to the form that returns 200.
 *
 *   /index.html                 -> /
 *   /about.html                 -> /about
 *   /BE/civil/sem1/index.html   -> /BE/civil/sem1
 *   /BE/civil/sem1/notes.html   -> /BE/civil/sem1/notes
 *   /blog/                      -> /blog
 *
 * `trailingSlash: false` means the slashless form is the canonical one, so a
 * trailing slash is dropped everywhere except the site root. Any query string
 * or fragment is preserved. Absolute URLs on a foreign host are returned
 * untouched -- they are not ours to rewrite.
 */
function cleanUrl(input, siteUrl = DEFAULT_SITE_URL) {
    if (input == null) return input;
    let rest = String(input).trim();
    if (!rest) return rest;

    const host = KNOWN_HOSTS.exec(rest);
    if (host) {
        rest = rest.slice(host[0].length);
    } else if (/^(?:https?:)?\/\//i.test(rest)) {
        return rest;
    }

    // Peel off query/fragment before touching the path.
    let suffix = '';
    const qi = rest.search(/[?#]/);
    if (qi !== -1) {
        suffix = rest.slice(qi);
        rest = rest.slice(0, qi);
    }

    if (/\/index\.html?$/i.test(rest)) {
        rest = rest.slice(0, -'index.html'.length);
    } else if (/\.html?$/i.test(rest)) {
        rest = rest.slice(0, -'.html'.length);
    }

    rest = rest.replace(/\/{2,}/g, '/').replace(/\/+$/, '');
    if (!rest) rest = '/';

    const base = String(siteUrl).replace(/\/+$/, '');
    return base + rest + suffix;
}

/**
 * Structural markers the generator emits for a subject page.
 *
 * A subject page is built from three independent pieces of content: the
 * textbook, the previous-year question papers, and the unit-wise syllabus
 * breakdown. When a subject has none of them, `generate.js` still emits the
 * page so the semester index and the ~15k internal links pointing at it stay
 * valid, but the body collapses to a title, a breadcrumb, a Syllabus button
 * and two "Coming Soon" empty states.
 *
 * These markers are read off that structure rather than off whether the page
 * merely *links* a PDF. Two earlier attempts used link matching and both were
 * wrong in opposite directions:
 *
 *  - A bare-host Drive check matched the `//drive.google.com` dns-prefetch hint
 *    that every page carries, so it exempted the entire site and filtered
 *    nothing.
 *  - A stricter material-host list (the syllabus PDF on the S3 bucket counted)
 *    flagged 20,266 pages, 20,264 of which did link a working syllabus. All
 *    20,266 were then noindexed and dropped from the sitemap, which left the
 *    site looking near-empty to AdSense and is what produced the "low value
 *    content" verdict.
 *
 * A missing textbook link alone does not make a subject page empty. A real book,
 * paper links, a multi-unit syllabus guide, or reviewed subject-specific copy
 * gives the page useful content. Canonical aliases and empty shells remain out
 * of search.
 */
const SUBJECT_PAGE = /class="materials-section"/;
const NO_BOOK = />\s*(?:ENG-)?Book\s*\((?:Coming\s+Soon|Soon|not listed)\)\s*</i;
const NO_PAPERS = />\s*Papers?\s*\((?:Coming\s+Soon|Soon|not listed)\)\s*</i;

/**
 * True when a generated subject page has no substantial material at all.
 * A book marked Coming Soon is not by itself a reason to noindex a page that
 * has papers, a useful multi-unit syllabus guide, or reviewed editorial copy.
 */
function isThinPlaceholder(html) {
    if (!html) return false;
    // Only generated subject pages qualify. Blog posts, indexes and notices may
    // legitimately say "Coming Soon" or ship that string inside inline scripts.
    if (!SUBJECT_PAGE.test(html)) return false;
    return !hasSubstantiveSubjectContent(html);
}

// A subject page that carries hand-written (or reviewed) editorial copy. The
// marker is emitted by scripts/lib/subject_editorial.js and generate.js, so the
// indexing pass, the sitemap and the ad guard all agree on what counts as
// "original value on this page".
const SUBJECT_EDITORIAL = /class="kb-subject-editorial"/;
const SUBJECT_GUIDE = /class="kb-subject-guide"/;
const SUBJECT_UNIT = /class="kb-unit"/g;
const MIN_PARSED_UNITS = 3;

/** True when the textbook button is not an empty-state placeholder. */
function hasRealBook(html) {
    if (!html || !SUBJECT_PAGE.test(html)) return false;
    return !NO_BOOK.test(html);
}

function hasRealPapers(html) {
    if (!html || !SUBJECT_PAGE.test(html)) return false;
    return !NO_PAPERS.test(html);
}

function hasOriginalEditorial(html) {
    return !!html && SUBJECT_EDITORIAL.test(html);
}

// A subject page carrying the compiled study guide. It can help a student use
// the listed course material, but it is not reviewed editorial work.
function hasSubjectGuide(html) {
    return !!html && SUBJECT_GUIDE.test(html);
}

// Number of parsed, per-subject syllabus units rendered on the page.
function parsedUnitCount(html) {
    if (!html) return 0;
    return (html.match(SUBJECT_UNIT) || []).length;
}

/**
 * Content that is useful to students without relying only on repeated shell
 * copy: reviewed editorial, a real book or paper, or a guide with several
 * syllabus units. Duplicate URL aliases are handled separately by canonicals.
 */
function hasSubstantiveSubjectContent(html) {
    if (!html || !SUBJECT_PAGE.test(html)) return false;
    return hasOriginalEditorial(html)
        || hasRealBook(html)
        || hasRealPapers(html)
        || (hasSubjectGuide(html) && parsedUnitCount(html) >= MIN_PARSED_UNITS);
}

function isSubjectPage(html) {
    return !!html && SUBJECT_PAGE.test(html);
}

/**
 * The content-quality gate used by indexing, the sitemap, and hosting builds.
 * Pages with substantive study material can be indexed even without a textbook
 * or separately reviewed editorial. Canonical duplicate aliases are excluded by
 * their own canonical checks.
 */
function isLowValueSubjectPage(html) {
    if (!html || !SUBJECT_PAGE.test(html)) return false;
    return !hasSubstantiveSubjectContent(html);
}

/**
 * Visible word count of the page body, ignoring scripts, styles and markup.
 * Used by the audit and quality gate. Not a ranking signal by itself -- a short
 * page can still be valuable -- but it catches empty generated shells.
 */
function visibleWordCount(html) {
    if (!html) return 0;
    const body = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(html);
    const text = (body ? body[1] : html)
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<!--[\s\S]*?-->/g, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&[a-z#0-9]+;/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    return text ? text.split(' ').length : 0;
}

/**
 * Rewrite every same-site link in a page to the form that answers 200.
 *
 * With cleanUrls on, an `<a href="/x/y.html">` costs the crawler a 301 before it
 * can follow the link, and the site carries well over a million internal links.
 * Only root-relative hrefs are touched: assets, `?v=` cache-busters, external
 * hosts, `mailto:` and in-page anchors are all left exactly as they are.
 */
function cleanInternalLinks(html, siteUrl = DEFAULT_SITE_URL) {
    if (!html) return html;
    const base = String(siteUrl).replace(/\/+$/, '');
    return html.replace(/href="(\/[^"#?]*\.html)(#[^"]*)?"/gi, (match, path, hash) => {
        const clean = cleanUrl(path, base);
        if (!clean.startsWith(base)) return match;
        return `href="${clean.slice(base.length)}${hash || ''}"`;
    });
}

module.exports = {
    cleanUrl,
    cleanInternalLinks,
    isThinPlaceholder,
    isLowValueSubjectPage,
    isSubjectPage,
    hasRealBook,
    hasRealPapers,
    hasOriginalEditorial,
    hasSubjectGuide,
    parsedUnitCount,
    visibleWordCount,
    DEFAULT_SITE_URL
};
