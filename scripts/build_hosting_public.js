#!/usr/bin/env node
/**
 * Build a filtered Firebase Hosting tree without changing `public/`.
 *
 * Source HTML and data stay in public/. This output contains only pages that
 * pass the current publishing gate and is rebuilt before every Hosting deploy.
 */

const fs = require('fs');
const path = require('path');
const cheerio = require('cheerio');
const {
  isSubjectPage,
  isLowValueSubjectPage,
  isThinPlaceholder,
  visibleWordCount
} = require('./lib/seo');
const { rewriteUnavailableBookUi } = require('./lib/material_availability');

const ROOT = path.join(__dirname, '..');
const SOURCE = path.join(ROOT, 'public');
const DEST = path.join(ROOT, '.firebase-hosting');
const DRY_RUN = process.argv.includes('--dry-run');
const SITE_HOSTS = new Set(['khudkibook.in', 'www.khudkibook.in', 'khudkibook.web.app', 'www.khudkibook.web.app', 'khudkibook.com', 'www.khudkibook.com']);
const LOCAL_HOSTS = new Set(['khudkibook.in', 'www.khudkibook.in']);
const SKIP_STAGE_DIRS = new Set();
const HUB_PATH = /(?:^|\/)[^/]*homepage\.html$/i;
const SEMESTER_HUB_PATH = /(?:^|\/)sem\d+\/(?:index|homepage)\.html$/i;
const SEMESTER_SUBJECT_PATH = /(?:^|\/)sem\d+\/[^/]+\.html$/i;
const SOLUTION_PATH = /^papers\/[^/]+\/[^/]+\.html$/i;
const BOOK_CONTENT_PATH = /^books\/[^/]+\/.+\.html?$/i;
const STALE_TEXTBOOK_ARTICLE_PATH = 'blog/how-to-download-gtu-textbooks-free.html';
const STALE_PAPER_DIRECTORY_PATH = 'papers.html';
const EXCLUDED_PAPER_DIRS = new Set(['3130006', '3170721', '3700002']);
const MIN_HUB_WORDS = 300;
const BE_CSS_VERSION = '20261221-ad-placements-1';
const AD_INJECTOR_VERSION = '20261221-ad-placements-1';
const CALENDAR_DATA_FILE = path.join(SOURCE, 'data', 'gtu_academic_calendar.json');

// These are literal authoring instructions left in an answer. Ordinary uses of
// "undefined", "NULL", and "sample text" in explanations or code examples are
// intentionally not treated as unfinished content.
const UNFINISHED_DIAGRAM = /\[\s*insert\b[^\]]{0,300}\b(?:diagram|figure|sketch)\b[^\]]*\]/i;
// Keep model-solution pages with literal fake assets or unanswered prompts out
// of the public build. These remain in `public/` for later editorial repair.
const INCOMPLETE_SOLUTION_CONTENT = /(?:https?:\/\/example\.com\/[^\s"'<>]+|formulas provided are placeholders and not actual formulas|no specific question or task is provided|please provide a specific question or task to solve|the diagrams are placeholders\.?\s+in a real exam)/i;

function walk(dir, out = [], relBase = '') {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (SKIP_STAGE_DIRS.has(entry.name) || (relBase === 'papers' && EXCLUDED_PAPER_DIRS.has(entry.name))) continue;
      walk(path.join(dir, entry.name), out, rel);
    } else if (entry.isFile()) {
      out.push({ rel: rel.split(path.sep).join('/'), abs: path.join(dir, entry.name) });
    }
  }
  return out;
}

function routeOfFile(rel) {
  let route = '/' + rel.replace(/\\/g, '/');
  if (/\/index\.html?$/i.test(route)) route = route.replace(/\/index\.html?$/i, '') || '/';
  else route = route.replace(/\.html?$/i, '');
  route = route.replace(/\/{2,}/g, '/').replace(/\/$/, '') || '/';
  return route;
}

function routeOfHref(href, baseRoute = '/') {
  if (!href || /^(?:#|mailto:|tel:|javascript:|data:)/i.test(href.trim())) return null;
  let url;
  const base = baseRoute === '/' ? 'https://khudkibook.in/' : `https://khudkibook.in${baseRoute}`;
  try { url = new URL(href.trim(), base); } catch (_) { return null; }
  if (!SITE_HOSTS.has(url.hostname.toLowerCase())) return null;
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch (_) { pathname = url.pathname; }
  let route = pathname.replace(/\/index\.html?$/i, '').replace(/\.html?$/i, '');
  route = route.replace(/\/{2,}/g, '/').replace(/\/$/, '') || '/';
  return route;
}

function linkedSemesterSubjectRoutes(files) {
  const fileRels = new Set(files.map(file => file.rel));
  const routes = new Set();
  for (const file of files) {
    if (!SEMESTER_HUB_PATH.test(file.rel)) continue;
    const html = fs.readFileSync(file.abs, 'utf8');
    const $ = cheerio.load(html);
    const baseRoute = routeOfFile(file.rel);
    $('table#table a.ssn[href]').each((_, el) => {
      const route = routeOfHref($(el).attr('href'), baseRoute);
      if (!route || !/\/sem\d+\/[^/]+$/i.test(route)) return;
      if (fileRels.has(`${route.slice(1)}.html`)) routes.add(route);
    });
  }
  return routes;
}

function localPathOfHref(href, baseRoute = '/') {
  if (!href || /^(?:#|mailto:|tel:|javascript:|data:)/i.test(href.trim())) return null;
  const base = baseRoute === '/' ? 'https://khudkibook.in/' : `https://khudkibook.in${baseRoute}`;
  let url;
  try { url = new URL(href.trim(), base); } catch (_) { return null; }
  if (!LOCAL_HOSTS.has(url.hostname.toLowerCase())) return null;
  try { return decodeURIComponent(url.pathname); } catch (_) { return url.pathname; }
}

function visibleText(html) {
  return String(html || '')
    .replace(/<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function isHub(rel) {
  return HUB_PATH.test(rel) || SEMESTER_HUB_PATH.test(rel);
}

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatCalendarDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  if (!match) return '';
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
    .toLocaleDateString('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
}

function semesterOneCalendarData() {
  try {
    const data = JSON.parse(fs.readFileSync(CALENDAR_DATA_FILE, 'utf8'));
    const notices = data.notices || [];
    const notice = notices
      .filter(item => /semester\s*[-–]?\s*1/i.test(item.title || '') && /2026\s*[-–]\s*27/.test(item.title || ''))
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))[0];
    if (!notice) return null;
    const row = (notice.rows || []).find(item =>
      item.domainId === 'diploma' && /diploma\s+in\s+engineering/i.test(item.programName || '') &&
      item.termStart && item.termEnd && item.examStart && item.examEnd && item.resultDate
    );
    if (!row) return null;
    return { notice, row };
  } catch (_) {
    return null;
  }
}

const SEM1_CALENDAR = semesterOneCalendarData();

function renderSemesterOneCalendar(existingSection, calendar) {
  const $ = cheerio.load(existingSection, { decodeEntities: false });
  const heading = $('h2').first().text().trim().replace(/\s+/g, ' ') || 'Diploma Semester 1 Academic Calendar';
  const title = escapeHtml(heading);
  const { notice, row } = calendar;
  const termStart = formatCalendarDate(row.termStart);
  const termEnd = formatCalendarDate(row.termEnd);
  const examStart = formatCalendarDate(row.examStart);
  const examEnd = formatCalendarDate(row.examEnd);
  const resultDate = formatCalendarDate(row.resultDate);
  const sourceDate = formatCalendarDate(notice.date);
  const sourceTitle = escapeHtml(notice.title);
  const sourceUrl = escapeHtml(notice.pdfUrl);
  const eventRows = [
    [row.termStart, 'Diploma Engineering Semester 1 term starts', 'term'],
    [row.termEnd, 'Diploma Engineering Semester 1 term ends', 'term'],
    [row.examStart, 'Semester 1 examination window opens', 'exam', row.examEnd],
    [row.examEnd, 'Semester 1 examination window closes', 'exam'],
    [row.resultDate, 'Tentative result date', 'result']
  ].map(([date, label, type, endDate]) => {
    const end = endDate ? `<small>to ${escapeHtml(formatCalendarDate(endDate))}</small>` : '';
    const pill = type === 'term' ? 'Term date' : type === 'exam' ? 'Exam window' : 'Tentative result';
    return `<li class="kb-cal-event"><div class="kb-cal-event-date"><time datetime="${escapeHtml(date)}">${escapeHtml(formatCalendarDate(date))}</time>${end}</div><div class="kb-cal-event-body"><strong>${escapeHtml(label)}</strong><span class="kb-cal-pill kb-cal-pill-${type}">${pill}</span></div></li>`;
  }).join('');

  // The next upcoming milestone is the January 2027 examination window. Keep
  // the month grid compact; the adjacent dated list provides the full range.
  const year = 2027;
  const month = 1;
  const leading = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  let cells = '<div class="kb-cal-day kb-cal-day-empty" aria-hidden="true"></div>'.repeat(leading);
  for (let day = 1; day <= days; day += 1) {
    const iso = `${year}-01-${String(day).padStart(2, '0')}`;
    const isExam = iso >= row.examStart && iso <= row.examEnd;
    cells += `<div class="kb-cal-day${isExam ? ' kb-cal-day-has-event' : ''}"><span class="kb-cal-day-num">${day}</span>${isExam ? '<span class="kb-cal-dots"><i class="kb-cal-dot kb-cal-dot-exam" title="GTU examination window"></i></span>' : ''}</div>`;
  }
  const filteredCalendar = '/academic-calendar?course=diploma&sem=1&ay=2026-27&term=odd';
  return `<section class="kb-sem-cal" id="academic-calendar" aria-labelledby="kb-sem-cal-title-sem1">
    <div class="kb-sem-cal-head"><div><span class="kb-sem-cal-eyebrow"><i class="fas fa-calendar-check"></i> Official GTU calendar</span><h2 id="kb-sem-cal-title-sem1">${title}</h2><p>GTU’s published 2026–27 Semester 1 dates for Diploma Engineering. Examination and result dates are tentative; check the official circular for any later amendments.</p></div><div class="kb-sem-cal-badges"><span class="kb-sem-cal-badge"><i class="fas fa-layer-group"></i> A.Y. 2026–27 · Odd Term</span><span class="kb-sem-cal-badge"><i class="fas fa-clock-rotate-left"></i> Updated ${escapeHtml(sourceDate)}</span></div></div>
    <div class="kb-sem-cal-summary"><div class="kb-cal-mini"><span><i class="fas fa-play-circle"></i> Term starts</span><strong>${escapeHtml(termStart)}</strong><small>Diploma Engineering Semester 1</small></div><div class="kb-cal-mini"><span><i class="fas fa-flag-checkered"></i> Term ends</span><strong>${escapeHtml(termEnd)}</strong><small>Diploma Engineering Semester 1</small></div><div class="kb-cal-mini"><span><i class="fas fa-file-signature"></i> Exam window</span><strong>${escapeHtml(examStart)} – ${escapeHtml(examEnd)}</strong><small>Tentative dates</small></div><div class="kb-cal-mini"><span><i class="fas fa-clipboard-check"></i> Tentative result</span><strong>${escapeHtml(resultDate)}</strong><small>Indicative result date</small></div></div>
    <div class="kb-sem-cal-main"><div class="kb-cal-month"><div class="kb-cal-month-title"><i class="fas fa-calendar-alt"></i> January 2027</div><div class="kb-cal-weekdays" aria-hidden="true"><span>Sun</span><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span></div><div class="kb-cal-grid">${cells}</div></div><div class="kb-cal-list"><h3><i class="fas fa-list-ul"></i> Key dates</h3><ol class="kb-cal-events">${eventRows}</ol><div class="kb-cal-note">GTU may revise tentative dates. Please confirm before making travel or examination plans.</div></div></div>
    <div class="kb-sem-cal-foot"><span><i class="fas fa-file-pdf"></i> ${sourceTitle}</span><div class="kb-sem-cal-links"><a href="${filteredCalendar}">Open filtered calendar <i class="fas fa-arrow-right"></i></a><a href="${sourceUrl}" target="_blank" rel="noopener noreferrer">Official GTU circular <i class="fas fa-arrow-up-right-from-square"></i></a></div></div>
  </section>`;
}

function updateSemesterOneCalendar(html, rel) {
  if (!SEM1_CALENDAR || !/\/sem1\/(?:index|homepage)\.html?$/i.test(`/${rel}`)) return html;
  const $ = cheerio.load(html, { decodeEntities: false });
  const section = $('section.kb-sem-cal').first();
  if (!section.length || !/2025\s*[-–]\s*26|2026-02-05|5\s+Feb\s+2026/i.test(section.text())) return html;
  const updated = cheerio.load(renderSemesterOneCalendar($.html(section), SEM1_CALENDAR), { decodeEntities: false })('section').first();
  section.replaceWith(updated);
  $('script[type="application/ld+json"]').each((_, el) => {
    const script = $(el);
    try {
      const schema = JSON.parse(script.html() || script.text());
      if (String(schema['@id'] || '').endsWith('#academic-calendar')) {
        schema.dateModified = String(SEM1_CALENDAR.notice.date || '2026-06-23');
        schema.about = `Latest GTU Diploma Engineering Semester 1 academic calendar for ${SEM1_CALENDAR.notice.ay || '2026-27'}`;
        script.text(JSON.stringify(schema));
      }
    } catch (_) {}
  });
  return $.html();
}

function isMissingLocalTarget(href, baseRoute, routes, assetPaths) {
  const pathname = localPathOfHref(href, baseRoute);
  if (!pathname) return false;
  // A malformed href such as `.html` resolves to `/semester/.html`. Stripping
  // the extension would incorrectly make that look like the semester hub.
  if (/(?:^|\/)\.html?$/i.test(pathname)) return true;
  // Firebase routes exam-paper PDFs to GTU's official repository, even when the
  // legacy copied PDF is absent from this deploy tree.
  if (/^\/papers\/.*\.pdf$/i.test(pathname)) return false;
  if (assetPaths.has(pathname)) return false;
  return !routes.has(routeOfHref(href, baseRoute));
}

function pruneMissingInternalLinks(dest, stats) {
  const files = walk(dest);
  const htmlFiles = files.filter(file => /\.html?$/i.test(file.rel));
  const routes = new Set(htmlFiles.map(file => routeOfFile(file.rel)));
  const assetPaths = new Set(files
    .filter(file => !/\.html?$/i.test(file.rel))
    .map(file => '/' + file.rel.replace(/\\/g, '/')));
  const candidatePages = [];

  // Cheaply shortlist files first; CheerIO is only needed for pages that have
  // at least one href whose destination is absent from the deploy tree.
  for (const file of htmlFiles) {
    const html = fs.readFileSync(file.abs, 'utf8');
    const baseRoute = routeOfFile(file.rel);
    if (parseAnchorHrefs(html).some(href => isMissingLocalTarget(href, baseRoute, routes, assetPaths))) {
      candidatePages.push(file);
    }
  }

  for (const file of candidatePages) {
    const original = fs.readFileSync(file.abs, 'utf8');
    const $ = cheerio.load(original, { decodeEntities: false });
    const baseRoute = routeOfFile(file.rel);
    $('a[href]').each((_, el) => {
      const anchor = $(el);
      if (!isMissingLocalTarget(anchor.attr('href') || '', baseRoute, routes, assetPaths)) return;
      const card = anchor.closest('.rec-book-card, .sem-card-link, .solution-card, .paper-solution-card, .solution-item, .paper-card, .navlink');
      if (card.length) {
        card.remove();
        stats.deadRecommendationCardsRemoved++;
      } else {
        anchor.replaceWith(anchor.contents());
      }
      stats.deadInternalLinksUnlinked++;
    });
    const updated = $.html();
    if (updated !== original) safelyWriteStage(file.abs, updated);
  }
  stats.deadInternalLinkPagesChecked = candidatePages.length;
}

function isNoindexPage(html) {
  const m = /<meta\s+name=["']robots["']\s+content=["']([^"']+)["']/i.exec(html || '');
  return !!m && /noindex/i.test(m[1]);
}

function canonicalRoute(html) {
  const m = /<link\s+rel=["']canonical["']\s+href=["']([^"']+)["']/i.exec(html || '');
  return m ? routeOfHref(m[1]) : null;
}

function parseAnchorHrefs(html) {
  const matches = [];
  const re = /<a\b[^>]*\bhref\s*=\s*(["'])(.*?)\1/gi;
  let match;
  while ((match = re.exec(html))) matches.push(match[2]);
  return matches;
}

function hasBlockedAnchor(html, blockedRoutes) {
  for (const href of parseAnchorHrefs(html)) {
    const route = routeOfHref(href);
    if (isRouteBlocked(route, blockedRoutes)) return true;
  }
  return false;
}

function isRouteBlocked(route, blockedRoutes) {
  return !!route && blockedRoutes.has(route);
}

function pruneAnchors(html, blockedRoutes, stats, emptySemesterHubRoutes = new Set(), canonicalAliasRoutes = new Map()) {
  if (!html || !html.includes('<a') || !hasBlockedAnchor(html, blockedRoutes)) return html;

  const $ = cheerio.load(html, { decodeEntities: false });
  $('a[href]').each((_, el) => {
    const anchor = $(el);
    const route = routeOfHref(anchor.attr('href'));
    if (!isRouteBlocked(route, blockedRoutes)) return;

    const canonicalAlias = route && canonicalAliasRoutes.get(route);
    if (canonicalAlias) {
      const currentHref = anchor.attr('href') || '';
      const suffixIndex = currentHref.search(/[?#]/);
      const suffix = suffixIndex < 0 ? '' : currentHref.slice(suffixIndex);
      anchor.attr('href', `${canonicalAlias}${suffix}`);
      stats.canonicalAliasLinksRewritten++;
      return;
    }

    if (route && emptySemesterHubRoutes.has(route)) {
      const card = anchor.closest('.sem-card-link');
      if (card.length) {
        card.remove();
        stats.emptySemesterCardsRemoved = (stats.emptySemesterCardsRemoved || 0) + 1;
      } else {
        anchor.replaceWith(anchor.contents());
        stats.linksUnlinked = (stats.linksUnlinked || 0) + 1;
      }
      return;
    }

    const isSolution = route.startsWith('/papers/');
    if (isSolution) {
      const wrapper = anchor.closest('.solution-card, .paper-solution-card, .solution-item, .paper-card, .card');
      if (wrapper.length) {
        wrapper.remove();
        stats.solutionCardsRemoved = (stats.solutionCardsRemoved || 0) + 1;
      } else {
        // Never remove a subject/content article; just unlink the missing solution.
        anchor.replaceWith(anchor.contents());
        stats.linksUnlinked = (stats.linksUnlinked || 0) + 1;
      }
    } else {
      // Keep subject names, codes, credits and syllabus rows visible. Removing
      // only the unavailable page link preserves the semester catalog instead
      // of leaving a blank table with a stale "Subjects Included" count.
      anchor.replaceWith(anchor.contents());
      stats.linksUnlinked = (stats.linksUnlinked || 0) + 1;
    }
  });
  return $.html();
}

function routeIsExcluded(route, blockedRoutes) {
  return isRouteBlocked(route, blockedRoutes);
}

function filterJsonValue(value, blockedRoutes, parentKey = '') {
  if (Array.isArray(value)) {
    const kept = [];
    for (const entry of value) {
      if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
        const target = ['url', 'href', 'path', 'canonical'].map(k => entry[k]).find(v => typeof v === 'string');
        if (target && routeIsExcluded(routeOfHref(target), blockedRoutes)) continue;
      }
      const next = filterJsonValue(entry, blockedRoutes, parentKey);
      if (next !== undefined) kept.push(next);
    }
    return kept;
  }
  if (!value || typeof value !== 'object') {
    if (typeof value === 'string' && ['url', 'href', 'path', 'canonical'].includes(parentKey.toLowerCase())
      && routeIsExcluded(routeOfHref(value), blockedRoutes)) return undefined;
    return value;
  }
  const target = ['url', 'href', 'path', 'canonical'].map(k => value[k]).find(v => typeof v === 'string');
  if (target && routeIsExcluded(routeOfHref(target), blockedRoutes)) return undefined;
  const out = Array.isArray(value) ? [] : {};
  for (const [key, child] of Object.entries(value)) {
    const next = filterJsonValue(child, blockedRoutes, key);
    if (next !== undefined) out[key] = next;
  }
  return out;
}

function filterSitemap(xml, blockedRoutes, stats) {
  return xml.replace(/<url\b[^>]*>[\s\S]*?<\/url>/gi, block => {
    const m = /<loc>\s*([^<]+)\s*<\/loc>/i.exec(block);
    if (!m) return block;
    const route = routeOfHref(m[1].replace(/&amp;/g, '&'));
    if (route && /^\/books(?:\/|$)/i.test(route)) {
      stats.bookSitemapUrlsRemoved++;
      return '';
    }
    if (!routeIsExcluded(route, blockedRoutes)) return block;
    stats.sitemapUrlsRemoved++;
    return '';
  });
}

function buildExcluded(files) {
  const excluded = new Set();
  const emptySemesterHubRoutes = new Set();
  const linkedSemesterSubjects = linkedSemesterSubjectRoutes(files);
  const stats = {
    thinSubjectPagesRemoved: 0,
    bookPagesForcedNoindex: 0,
    staleTextbookArticlesRemoved: 0,
    stalePaperDirectoryRemoved: 0,
    legacyNoindexSubjectPagesRemoved: 0,
    noindexBlogPagesRemoved: 0,
    staleDdcetPagesRemoved: 0,
    staleRewardsPagesRemoved: 0,
    emptySubjectStubs: 0,
    canonicalDuplicatePages: 0,
    unfinishedSolutions: 0,
    thinHubs: 0,
    tinyNoindexPages: 0,
    emptySemesterCatalogs: 0
  };

  for (const file of files) {
    const rel = file.rel;
    if (!/\.html?$/i.test(rel)) continue;
    let cachedHtml;
    const getHtml = () => cachedHtml || (cachedHtml = fs.readFileSync(file.abs, 'utf8'));

    if (rel === STALE_TEXTBOOK_ARTICLE_PATH) {
      excluded.add(rel);
      stats.staleTextbookArticlesRemoved++;
      continue;
    }

    if (rel === STALE_PAPER_DIRECTORY_PATH) {
      excluded.add(rel);
      stats.stalePaperDirectoryRemoved++;
      continue;
    }

    if (rel === 'ddcet.html') {
      // The last DDCET date block is for the completed 2026 cycle. Keep it out
      // of the live site until the next official schedule is published.
      excluded.add(rel);
      stats.staleDdcetPagesRemoved++;
      continue;
    }

    if (rel === 'rewards.html') {
      // This noindex sponsor/rewards page contains stale indexed-page claims.
      excluded.add(rel);
      stats.staleRewardsPagesRemoved++;
      continue;
    }

    if (rel.startsWith('blog/') && isNoindexPage(getHtml())) {
      excluded.add(rel);
      stats.noindexBlogPagesRemoved++;
      continue;
    }

    if (SEMESTER_HUB_PATH.test(rel)) {
      const html = getHtml();
      if (/\b0\s+subjects?\s+included\b/i.test(html) && cheerio.load(html)('tr[data-subject]').length === 0) {
        excluded.add(rel);
        emptySemesterHubRoutes.add(routeOfFile(rel));
        stats.emptySemesterCatalogs++;
        continue;
      }
    }

    if (SEMESTER_SUBJECT_PATH.test(rel) && !/(?:^|\/)(?:index|homepage)\.html?$/i.test(rel)) {
      const html = getHtml();
      const noindex = isNoindexPage(html);
      const selfRoute = routeOfFile(rel);
      const canonical = canonicalRoute(html);
      const canonicalDuplicate = canonical && canonical !== selfRoute;
      const subjectPage = isSubjectPage(html);
      const substantiveSubject = subjectPage && !isLowValueSubjectPage(html);
      const linkedSubject = linkedSemesterSubjects.has(selfRoute);
      if (subjectPage && !substantiveSubject && !linkedSubject) {
        // Keep genuinely empty subject shells out of the hosted tree. The shared
        // SEO gate admits pages with real materials or a substantial syllabus
        // guide even when their textbook is still marked Coming Soon.
        excluded.add(rel);
        stats.thinSubjectPagesRemoved++;
        if (isThinPlaceholder(html)) stats.emptySubjectStubs++;
      } else if (!subjectPage && noindex) {
        // Legacy semester detail pages without the current subject structure
        // are noindex and lack the current generated subject-page structure.
        excluded.add(rel);
        stats.legacyNoindexSubjectPagesRemoved++;
      } else if (canonicalDuplicate && !linkedSubject) {
        // A reviewed page can still be a duplicate alias. Keep only its
        // declared canonical version in the hosted tree.
        excluded.add(rel);
        stats.canonicalDuplicatePages++;
      }
      continue;
    }

    if (SOLUTION_PATH.test(rel)) {
      const html = getHtml();
      const text = visibleText(html);
      if (UNFINISHED_DIAGRAM.test(text) || INCOMPLETE_SOLUTION_CONTENT.test(text)) {
        excluded.add(rel);
        stats.unfinishedSolutions++;
      }
    }

    if (rel !== '404.html') {
      const html = getHtml();
      const canonical = canonicalRoute(html);
      if (canonical && canonical !== routeOfFile(rel)) {
        excluded.add(rel);
        stats.canonicalDuplicatePages++;
        continue;
      }
      if (isNoindexPage(html) && visibleWordCount(html) < 100) {
        // Remove tiny noindex shells, while keeping short self-canonical tools.
        excluded.add(rel);
        stats.tinyNoindexPages++;
        continue;
      }
    }

    if (isHub(rel)) {
      const html = getHtml();
      if (visibleWordCount(html) < MIN_HUB_WORDS) {
        excluded.add(rel);
        stats.thinHubs++;
      }
    }
  }
  return { excluded, stats, emptySemesterHubRoutes };
}

function routeGroups(files) {
  const map = new Map();
  for (const file of files) {
    if (!/\.html?$/i.test(file.rel)) continue;
    const route = routeOfFile(file.rel);
    if (!map.has(route)) map.set(route, []);
    map.get(route).push(file.rel);
  }
  return map;
}

function computeBlockedRoutes(files, excluded, stats) {
  const groups = routeGroups(files);
  const blocked = new Set();
  for (const [route, rels] of groups) {
    if (rels.every(rel => excluded.has(rel))) blocked.add(route);
  }
  // Older public JSON inventories still contain Bachelor/Master links. These
  // directories are excluded from the Diploma-only Hosting target as well.
  return blocked;
}

function expandBlockedDirectoryRoutes(blocked) {
  return new Set(blocked);
}

function updateThinHubs(files, excluded, stats, emptySemesterHubRoutes) {
  let changed = true;
  while (changed) {
    changed = false;
    const blocked = expandBlockedDirectoryRoutes(computeBlockedRoutes(files, excluded, stats));
    for (const file of files) {
      if (!isHub(file.rel) || excluded.has(file.rel)) continue;
      const original = fs.readFileSync(file.abs, 'utf8');
      const filtered = pruneAnchors(original, blocked, stats, emptySemesterHubRoutes);
      if (visibleWordCount(filtered) < MIN_HUB_WORDS) {
        excluded.add(file.rel);
        stats.thinHubs++;
        changed = true;
      }
    }
  }
}

function cleanHubBoilerplate(html, rel, stats) {
  if (!isHub(rel)) return html;
  const $ = cheerio.load(html, { decodeEntities: false });
  const isSemesterHub = SEMESTER_HUB_PATH.test(rel);

  $('.kb-rich-faq-wrap').each((_, el) => {
    const previousHeading = $(el).prev('h2.kb-rich-h2');
    if (/questions gtu students ask/i.test(previousHeading.text())) previousHeading.remove();
    $(el).remove();
    stats.repeatedHubFaqBlocksRemoved++;
  });

  if (isSemesterHub) {
    $('h2.kb-rich-h2').each((_, el) => {
      if (!/about the papers on this page/i.test($(el).text())) return;
      const note = $(el).next('p.kb-rich-note');
      if (note.length) {
        note.text('Use the subject code in this semester directory to find matching worked answers in Paper Solutions. Check the exam year and session, and confirm current syllabus details against GTU’s official circulars.');
        stats.semesterPaperNotesUpdated++;
      }
    });

    $('p.kb-rich-note').each((_, el) => {
      if (/coming soon|official syllabus pdf is available on every subject page/i.test($(el).text())) {
        $(el).remove();
        stats.unverifiedAvailabilityNotesRemoved++;
      }
    });
  } else {
    $('.kb-rich-cols .kb-rich-col').each((columnIndex, column) => {
      if (columnIndex === 0) {
        $(column).find('.kb-rich-point').each((_, el) => {
          const item = $(el);
          const heading = item.find('h4').first().text().trim();
          if (/previous year question papers/i.test(heading)) {
            item.find('h4').first().text('Question papers and worked answers');
            item.find('p').first().text('Paper Solutions contains worked answers for selected GTU Diploma exam sessions. Match the subject code and exam session with your timetable before using a solution.');
          } else {
            item.remove();
            stats.outdatedBranchClaimsRemoved++;
          }
        });
      } else if (columnIndex === 1) {
        $(column).find('p.kb-rich-note').first().text('Each semester opens a directory of GTU subject names, codes, credits and total marks. Use the subject code to find matching worked answers in Paper Solutions.');
      }
    });

    $('h2.kb-rich-h2').each((_, el) => {
      const heading = $(el);
      if (!/how to use this page/i.test(heading.text())) return;
      const steps = heading.next('ol.kb-rich-steps');
      heading.remove();
      if (steps.length) {
        steps.remove();
        stats.outdatedBranchHowToBlocksRemoved++;
      }
    });
  }

  return $.html();
}

function annotateSolutionTemplates(html, rel, stats) {
  if (!SOLUTION_PATH.test(rel)) return html;
  const $ = cheerio.load(html, { decodeEntities: false });
  const text = visibleText($.html());
  if (!/\[\s*(?:your\s+name|insert\s+date|insert\s+phone|phone\s+number|email\s+address|contact\s+information|your\s+position|company\s+name|college\s+name|school\s+name|your\s+address|address)\b/i.test(text)) return html;
  if ($('.kb-solution-template-note').length) return html;
  const firstCard = $('main .qcard').first();
  if (!firstCard.length) return html;
  firstCard.before('<p class="kb-solution-template-note" role="note"><strong>Template note:</strong> Bracketed names, dates and contact details in sample letters are fields for students to personalize; they are not missing solution content.</p>');
  stats.solutionTemplateNotesAdded++;
  return $.html();
}

function buildSyllabusDirectoryData(files, excluded) {
  const branchNames = new Map();
  try {
    const database = JSON.parse(fs.readFileSync(path.join(SOURCE, 'data', 'site_db.json'), 'utf8'));
    for (const university of database.universities || []) {
      for (const domain of university.domains || []) {
        if (domain.id !== 'diploma') continue;
        for (const branch of domain.branches || []) branchNames.set(branch.id, branch.name);
      }
    }
  } catch (_) {}

  const branches = new Map();
  for (const file of files) {
    if (excluded.has(file.rel)) continue;
    const match = /^([^/]+)\/sem(\d+)\/index\.html?$/i.exec(file.rel);
    if (!match) continue;
    const [, id, semester] = match;
    const entries = branches.get(id) || new Map();
    entries.set(Number(semester), routeOfFile(file.rel));
    branches.set(id, entries);
  }

  return [...branches.entries()]
    .map(([id, semesters]) => ({
      id,
      name: branchNames.get(id) || id.replace(/-/g, ' ').replace(/\b\w/g, char => char.toUpperCase()),
      semesters: [...semesters.entries()]
        .sort(([a], [b]) => a - b)
        .map(([number, route]) => ({ number, label: `Semester ${number}`, route }))
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function buildBookCatalogData(files) {
  const availableHtml = new Set(files
    .filter(file => BOOK_CONTENT_PATH.test(file.rel))
    .map(file => file.rel));
  const catalog = [];

  for (const file of files) {
    const match = /^books\/([^/]+)\/book\.json$/i.exec(file.rel);
    if (!match) continue;
    let manifest;
    try { manifest = JSON.parse(fs.readFileSync(file.abs, 'utf8')); } catch (_) { continue; }
    const id = match[1];
    const units = (manifest.units || []).filter(unit => unit && unit.file && availableHtml.has(`books/${id}/${unit.file}`))
      .map(unit => ({
        label: unit.label || `Unit ${unit.n}`,
        href: `/books/${id}/${unit.file}`
      }));
    const fullHref = manifest.full && availableHtml.has(`books/${id}/${manifest.full}`)
      ? `/books/${id}/${manifest.full}` : '';
    const labs = (manifest.labBooks || []).filter(book => book && book.file && availableHtml.has(`books/${id}/${book.file}`))
      .map(book => ({ label: book.title || 'Practical study material', href: `/books/${id}/${book.file}` }));
    if (!fullHref && units.length === 0 && labs.length === 0) continue;
    catalog.push({
      id,
      code: String(manifest.code || id),
      title: manifest.title || manifest.subject || id,
      branch: String(manifest.branchLabel || '').replace(/^Gujarat Technological University\s+/i, ''),
      fullHref,
      units,
      labs
    });
  }
  return catalog.sort((a, b) => a.title.localeCompare(b.title) || a.code.localeCompare(b.code));
}

function forceBookPagesNoindex(html, rel, stats) {
  if (!BOOK_CONTENT_PATH.test(rel)) return html;
  const $ = cheerio.load(html, { decodeEntities: false });
  const robots = $('meta[name="robots"]').first();
  const alreadyNoindex = /\bnoindex\b/i.test(robots.attr('content') || '');
  if (robots.length) robots.attr('content', 'noindex, nofollow');
  else $('head').append('<meta name="robots" content="noindex, nofollow">');
  if (!alreadyNoindex) stats.bookPagesForcedNoindex++;
  return $.html();
}

function addLocalBookLinkToSubjectPage(html, rel, bookCatalogData, stats) {
  if (!SEMESTER_SUBJECT_PATH.test(rel) || /(?:^|\/)(?:index|homepage)\.html?$/i.test(rel)) return html;
  const $ = cheerio.load(html, { decodeEntities: false });
  if ($('.kb-local-study-book-link').length) return html;
  const subjectTitle = $('h1').first().text().replace(/\s+/g, ' ').trim().toLocaleLowerCase();
  if (!subjectTitle) return html;
  const book = bookCatalogData.find(item =>
    item.fullHref && item.title.replace(/\s+/g, ' ').trim().toLocaleLowerCase() === subjectTitle &&
    !/^C\d/i.test(item.code)
  );
  if (!book) return html;
  const resourceList = $('a').filter((_, el) => /Full-Book\s*\(Complete Textbook\)/i.test($(el).text())).first().closest('.yr-body');
  if (!resourceList.length) return html;
  resourceList.append(`<div class="kb-local-study-book-link" style="margin-top:.65rem;padding:.7rem 0;border-top:1px solid #e5e7eb"><p><strong>Khudkibook self-study book</strong> — AI-assisted supplementary material, not an official GTU textbook.</p><a rel="nofollow" href="${escapeHtml(book.fullHref)}">Read the Khudkibook study book</a></div>`);
  stats.localSubjectBookLinksAdded++;
  return $.html();
}

function rewriteCorePageCopy(html, rel, stats, syllabusDirectoryData = []) {
  if (!['index.html', 'blog/index.html', 'syllabus.html'].includes(rel)) return html;
  const $ = cheerio.load(html, { decodeEntities: false });

  if (rel === 'index.html') {
    const cards = [
      ['Complete Syllabus', 'Browse Diploma branch and semester tables for course codes, credits and total marks. Check GTU’s current syllabus documents for complete unit-level requirements.'],
      ['Organized By Subject', 'Use a subject code in the semester directory to find worked answers for selected past papers in Paper Solutions.'],
      ['Previous Papers', 'GTU question papers and independent, step-by-step model answers for selected exam sessions.'],
      ['Fast & Free', 'Browse the available course directories and model answers at no cost. Material availability varies by course.']
    ];
    for (const [heading, copy] of cards) {
      $('h3').each((_, el) => {
        if ($(el).text().trim() === heading) $(el).next('p').text(copy);
      });
    }

    $('details.kb-rich-faq').each((_, el) => {
      const item = $(el);
      const question = item.find('summary').first().text().trim();
      const answer = item.find('p').first();
      if (/why does some material say coming soon/i.test(question)) {
        item.remove();
        stats.staleAvailabilityFaqsRemoved++;
      } else if (/is khudkibook free to use/i.test(question)) {
        answer.text('Khudkibook is free to browse; no account or payment is required. Published materials vary by branch, course and exam session.');
      } else if (/are the question papers official gtu papers/i.test(question)) {
        answer.text('Where an original question paper is linked, it points to GTU’s question-paper repository. Khudkibook model answers are independent study aids, not official answer keys.');
      } else if (/do you provide solutions or notes for the papers/i.test(question)) {
        answer.text('Paper Solutions lists worked answers for selected GTU Diploma exam sessions. Match the subject code and session, and use the original question paper and current GTU syllabus as your authority.');
      }
    });
  }

  if (rel === 'blog/index.html' || rel === 'syllabus.html') {
    $('.kb-rich-faq-wrap').each((_, el) => {
      const previousHeading = $(el).prev('h2.kb-rich-h2');
      if (/questions gtu students ask/i.test(previousHeading.text())) previousHeading.remove();
      $(el).remove();
      stats.repeatedCoreFaqBlocksRemoved++;
    });
  }

  if (rel === 'syllabus.html') {
    const title = 'GTU Diploma Subject Directory | Syllabus Codes and Semester Lists | Khudkibook';
    const description = 'Browse GTU Diploma branches and semesters by subject code, credits and marks. Open an available semester directory and find worked answers for selected past papers.';
    $('title').text(title);
    $('meta[name="description"], meta[property="og:description"], meta[name="twitter:description"]').attr('content', description);
    $('meta[property="og:title"], meta[name="twitter:title"]').attr('content', title);
    $('h1').first().text('GTU Diploma subjects by branch and semester');
    const leadHeading = $('.kb-rich-head h2').first();
    const icon = leadHeading.find('i').first().prop('outerHTML') || '';
    leadHeading.html(`${icon} Browse Diploma Branches and Semesters`);
    $('.kb-rich-head .kb-rich-lead').first().text('Choose a Diploma branch and an available semester to open its subject directory. The directory lists GTU subject codes, credits and total marks. Use each code to identify current official syllabus documents and find worked answers for selected past papers in Paper Solutions.');

    const lastSyllabusTip = $('.kb-rich-points li').filter((_, el) => /where a subject page shows a unit-wise breakdown/i.test($(el).text())).first();
    if (lastSyllabusTip.length) {
      lastSyllabusTip.find('p').text('Use the current GTU syllabus document for the official unit-by-unit requirements. If any study aid differs, the university document is authoritative.');
    }

    $('.kb-rich-steps li').each((index, el) => {
      const step = $(el);
      const headings = ['Choose a Diploma branch and semester', 'Find the official GTU syllabus', 'Turn the unit list into a plan', 'Practise with selected past papers'];
      const copies = [
        'Open a branch and semester directory to see its subject codes, credits and total marks.',
        'Use the course code to locate the current GTU syllabus document, and check for revised circulars.',
        'Read the official unit list before you revise, then turn it into a checklist you can work through.',
        'Use Paper Solutions for selected previous papers and compare model answers with the original question and official syllabus.'
      ];
      step.find('h4').first().text(headings[index] || '');
      step.find('p').first().text(copies[index] || '');
    });

    const branchSelect = $('#branch');
    const semesterSelect = $('#semester');
    branchSelect.empty().append($('<option>', { value: '', text: 'Choose a Diploma branch' }));
    for (const branch of syllabusDirectoryData) {
      branchSelect.append($('<option>', { value: branch.id, text: branch.name }));
    }
    semesterSelect.empty().append($('<option>', { value: '', text: 'Choose a semester' })).prop('disabled', true);
    $('#submit').attr('type', 'button').val('Open semester directory');
    $('.contentrow').remove();
    const tableSection = $('#table').closest('section');
    if (tableSection.length) {
      tableSection.replaceWith('<section class="kb-syllabus-directory-status"><p id="directory-status" role="status" aria-live="polite">Choose a branch and semester to open its subject directory.</p></section>');
    }

    const safeJson = JSON.stringify(syllabusDirectoryData).replace(/</g, '\\u003c');
    $('body').append(`<script type="application/json" id="kb-diploma-directory-data">${safeJson}</script>`);
    const directoryScript = $('script[src="/syllabus.js"]').last();
    if (directoryScript.length) {
      // The route data is embedded after the page's existing scripts. Defer
      // execution until parsing is complete, and version the URL so browsers
      // cannot keep an older selector script from the long-lived JS cache.
      directoryScript.attr('defer', 'defer').attr('src', '/syllabus.js?v=20261219-diploma-directory-2');
    }
  }

  return $.html();
}

function filterPaperSolutionStructuredData(html, keptRoutes, stats) {
  const $ = cheerio.load(html, { decodeEntities: false });
  $('script[type="application/ld+json"]').each((_, el) => {
    const script = $(el);
    try {
      const schema = JSON.parse(script.html() || script.text());
      const filterLists = node => {
        if (Array.isArray(node)) return node.map(filterLists);
        if (!node || typeof node !== 'object') return node;
        if (node['@type'] === 'ItemList' && Array.isArray(node.itemListElement)) {
          const before = node.itemListElement.length;
          node.itemListElement = node.itemListElement.filter(item => {
            const href = item && (item.url || (item.item && (item.item.url || item.item)));
            const route = href ? routeOfHref(href) : null;
            return !route || !/^\/papers\//i.test(route) || keptRoutes.has(route);
          });
          stats.solutionSchemaItemsRemoved += before - node.itemListElement.length;
          node.itemListElement.forEach((item, index) => {
            if (item && typeof item === 'object' && item['@type'] === 'ListItem') item.position = index + 1;
          });
        }
        for (const [key, value] of Object.entries(node)) node[key] = filterLists(value);
        return node;
      };
      script.text(JSON.stringify(filterLists(schema)));
    } catch (_) {
      // Leave unrelated or malformed structured data untouched.
    }
  });
  return $.html();
}

function safelyWriteStage(dest, content) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const temp = `${dest}.kbtmp-${process.pid}`;
  fs.writeFileSync(temp, content);
  fs.renameSync(temp, dest);
}

function hardlinkOrCopy(src, dest, stats) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  try {
    fs.linkSync(src, dest);
    stats.hardlinks++;
  } catch (_) {
    fs.copyFileSync(src, dest);
    stats.copies++;
  }
}

function buildCanonicalAliasRoutes(files, excluded, keptRoutes) {
  const aliases = new Map();
  for (const file of files) {
    if (!excluded.has(file.rel) || !SEMESTER_SUBJECT_PATH.test(file.rel)) continue;
    const canonical = canonicalRoute(fs.readFileSync(file.abs, 'utf8'));
    const alias = routeOfFile(file.rel);
    if (canonical && canonical !== alias && keptRoutes.has(canonical)) aliases.set(alias, canonical);
  }
  return aliases;
}

function main() {
  const files = walk(SOURCE);
  const built = buildExcluded(files);
  updateThinHubs(files, built.excluded, built.stats, built.emptySemesterHubRoutes);
  const blocked = expandBlockedDirectoryRoutes(computeBlockedRoutes(files, built.excluded, built.stats));
  const keptHtmlRoutes = new Set();
  const solutionRoutes = [];
  const solutionSubjects = new Set();

  for (const file of files) {
    if (!/\.html?$/i.test(file.rel) || built.excluded.has(file.rel)) continue;
    const route = routeOfFile(file.rel);
    keptHtmlRoutes.add(route);
    if (SOLUTION_PATH.test(file.rel) && file.rel.startsWith('papers/')) {
      const parts = file.rel.split('/');
      if (!EXCLUDED_PAPER_DIRS.has(parts[1])) {
        solutionRoutes.push(route);
        solutionSubjects.add(parts[1]);
      }
    }
  }

  const canonicalAliasRoutes = buildCanonicalAliasRoutes(files, built.excluded, keptHtmlRoutes);
  if (keptHtmlRoutes.has('/paper-solutions')) canonicalAliasRoutes.set('/papers', '/paper-solutions');
  const syllabusDirectoryData = buildSyllabusDirectoryData(files, built.excluded);
  const bookCatalogData = buildBookCatalogData(files);

  const outputStats = {
    ...built.stats,
    files: files.length,
    htmlFiles: files.filter(f => /\.html?$/i.test(f.rel)).length,
    excludedHtml: built.excluded.size,
    blockedRoutes: blocked.size,
    linksUnlinked: 0,
    catalogRowsRemoved: 0,
    solutionCardsRemoved: 0,
    solutionSchemaItemsRemoved: 0,
    emptySemesterCardsRemoved: 0,
    deadInternalLinksUnlinked: 0,
    deadRecommendationCardsRemoved: 0,
    deadInternalLinkPagesChecked: 0,
    repeatedHubFaqBlocksRemoved: 0,
    staleAvailabilityFaqsRemoved: 0,
    repeatedCoreFaqBlocksRemoved: 0,
    unverifiedAvailabilityNotesRemoved: 0,
    semesterPaperNotesUpdated: 0,
    outdatedBranchClaimsRemoved: 0,
    outdatedBranchHowToBlocksRemoved: 0,
    solutionTemplateNotesAdded: 0,
    canonicalAliasLinksRewritten: 0,
    sitemapUrlsRemoved: 0,
    bookSitemapUrlsRemoved: 0,
    searchEntriesRemoved: 0,
    bookPagesKept: files.filter(file => BOOK_CONTENT_PATH.test(file.rel)).length,
    bookPagesForcedNoindex: 0,
    localSubjectBookLinksAdded: 0,
    bookAvailabilityLabelsUpdated: 0,
    bookAvailabilityHeadingsUpdated: 0,
    bookRequestActionsUpdated: 0,
    bookInstagramActionsAdded: 0,
    hardlinks: 0,
    copies: 0,
    solutionPagesKept: solutionRoutes.length,
    solutionSubjectsKept: solutionSubjects.size,
    syllabusBranchesAvailable: syllabusDirectoryData.length,
    syllabusSemestersAvailable: syllabusDirectoryData.reduce((sum, branch) => sum + branch.semesters.length, 0)
  };

  if (DRY_RUN) {
    console.log('[dry] Filtered Hosting output summary');
    console.log(JSON.stringify(outputStats, null, 2));
    return;
  }

  fs.rmSync(DEST, { recursive: true, force: true });
  fs.mkdirSync(DEST, { recursive: true });
  for (const file of files) {
    if (built.excluded.has(file.rel)) continue;
    const dest = path.join(DEST, file.rel);
    const ext = path.extname(file.rel).toLowerCase();

    if (ext === '.html') {
      const original = fs.readFileSync(file.abs, 'utf8');
      let html = original;
      html = pruneAnchors(html, blocked, outputStats, built.emptySemesterHubRoutes, canonicalAliasRoutes);
      const availability = rewriteUnavailableBookUi(html);
      html = availability.html;
      outputStats.bookAvailabilityLabelsUpdated += availability.changes.labels;
      outputStats.bookAvailabilityHeadingsUpdated += availability.changes.headings;
      outputStats.bookRequestActionsUpdated += availability.changes.requests;
      outputStats.bookInstagramActionsAdded += availability.changes.instagram;
      html = cleanHubBoilerplate(html, file.rel, outputStats);
      html = rewriteCorePageCopy(html, file.rel, outputStats, syllabusDirectoryData);
      html = addLocalBookLinkToSubjectPage(html, file.rel, bookCatalogData, outputStats);
      html = annotateSolutionTemplates(html, file.rel, outputStats);
      html = forceBookPagesNoindex(html, file.rel, outputStats);
      html = html.replace(/href=(["'])(\/be619\.css)(?:\?v=[^"']*)?\1/gi, `href="$2?v=${BE_CSS_VERSION}"`);
      html = html.replace(/src=(["'])(\/ad-injector\.js)(?:\?v=[^"']*)?\1/gi, `src="$2?v=${AD_INJECTOR_VERSION}"`);
      html = updateSemesterOneCalendar(html, file.rel);
      if (file.rel === 'paper-solutions.html') {
        // Keep the directory counts aligned with the cards left in the hosted copy.
        html = html.replace(/\b533\b/g, String(outputStats.solutionPagesKept));
        html = html.replace(/\b103\b/g, String(outputStats.solutionSubjectsKept));
        html = filterPaperSolutionStructuredData(html, keptHtmlRoutes, outputStats);
      }
      if (html !== original) safelyWriteStage(dest, html);
      else hardlinkOrCopy(file.abs, dest, outputStats);
      continue;
    }

    if (file.rel === 'sitemap.xml') {
      const original = fs.readFileSync(file.abs, 'utf8');
      const xml = filterSitemap(original, blocked, outputStats);
      if (xml !== original) safelyWriteStage(dest, xml);
      else hardlinkOrCopy(file.abs, dest, outputStats);
      continue;
    }

    if (ext === '.json') {
      try {
        const before = fs.readFileSync(file.abs, 'utf8');
        const parsed = JSON.parse(before);
        let filtered;
        if (file.rel === 'search-index.json' && Array.isArray(parsed)) {
          filtered = parsed.filter(entry => {
            const href = entry && typeof entry === 'object' && (entry.url || entry.href);
            const route = href ? routeOfHref(href) : null;
            const keep = !route || (!/^\/books(?:\/|$)/i.test(route) && keptHtmlRoutes.has(route));
            if (!keep) outputStats.searchEntriesRemoved++;
            return keep;
          });
        } else {
          filtered = filterJsonValue(parsed, blocked);
        }
        const after = JSON.stringify(filtered);
        if (after !== JSON.stringify(parsed)) safelyWriteStage(dest, after);
        else hardlinkOrCopy(file.abs, dest, outputStats);
      } catch (_) {
        hardlinkOrCopy(file.abs, dest, outputStats);
      }
      continue;
    }

    hardlinkOrCopy(file.abs, dest, outputStats);
  }

  pruneMissingInternalLinks(DEST, outputStats);

  console.log('Filtered Firebase Hosting output ready');
  console.log(JSON.stringify(outputStats, null, 2));
}

main();
