const fs = require('fs');
const path = require('path');
const { cleanUrl, cleanInternalLinks, isThinPlaceholder, isLowValueSubjectPage, visibleWordCount } = require('./lib/seo');
const { renderSyllabusSection } = require('./lib/syllabus_render');
const { renderSubjectEditorial } = require('./lib/subject_editorial');
const { renderSubjectGuide } = require('./lib/subject_guide');
const { renderBranchBlock, renderSemesterBlock } = require('./lib/rich_content');
const { renderMissingBookActions } = require('./lib/material_availability');

// Configuration
const ROOT_DIR = path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const DATA_FILE = path.join(ROOT_DIR, 'data/site_db.json');
const TEMPLATE_FILE = path.join(PUBLIC_DIR, 'templates/base.html');
const CANONICAL_MAP_FILE = path.join(ROOT_DIR, 'data/subject_canonicals.json');
const DEFAULT_SITE_URL = 'https://khudkibook.in';
const DEFAULT_AD_PUB_ID = 'ca-pub-4211827566541334';
const CALENDAR_DATA_FILE = path.join(PUBLIC_DIR, 'data/gtu_academic_calendar.json');
// Branch/semester hubs join the index once their curated rich-content block
// clears the same word floor fix_indexing.js uses, so a rebuild and the
// committed-tree pass agree on what is a search landing page.
const MIN_CATALOG_WORDS = 300;

/**
 * Main function to generate the site.
 */
function generateSite() {
    if (!fs.existsSync(DATA_FILE)) {
        console.error("No database found at " + DATA_FILE);
        return;
    }

    const db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
    // This source tree keeps Diploma, B.E. and M.E. material side by side.
    // publishedDomains is the public release switch: it filters generated
    // navigation/search data without deleting any source pages.
    const publishedDomainIds = Array.isArray(db.config && db.config.publishedDomains)
        ? new Set(db.config.publishedDomains.map(String))
        : null;
    const getDomainList = unv => {
        const domains = unv.domains || [];
        return publishedDomainIds ? domains.filter(d => publishedDomainIds.has(String(d.id))) : domains;
    };
    const SITE_URL = (db.config && db.config.siteUrl) || DEFAULT_SITE_URL;
    const AD_PUB_ID = (db.config && db.config.adPubId) || DEFAULT_AD_PUB_ID;
    let subjectCanonicals = {};
    try {
        if (fs.existsSync(CANONICAL_MAP_FILE)) {
            subjectCanonicals = JSON.parse(fs.readFileSync(CANONICAL_MAP_FILE, 'utf-8')).codes || {};
        }
    } catch (e) {
        console.warn('Ignoring unreadable subject canonical map:', e.message);
    }
    const template = fs.readFileSync(TEMPLATE_FILE, 'utf-8').replace(/ca-pub-\d{16}/g, AD_PUB_ID);

    // Firebase cleanUrls 301s the `.html` form of every page, so a canonical
    // ending in `.html` points at a redirect and shows up in Search Console as
    // "Page with redirect". Build every declared URL through cleanUrl() so the
    // canonical is the one form that answers 200.
    const canonicalFor = (relPath) => cleanUrl(`${SITE_URL}${relPath}`, SITE_URL);

    // Subject pages with no real material are thin "Coming Soon" stubs. They are
    // still linked from the semester index (and the PDFs they name are still
    // worth crawling), so they get `noindex, follow` rather than being blocked.
    const ROBOTS_DEFAULT = 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';
    const ROBOTS_THIN = 'noindex, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';
    // Every page goes out through here: thin stubs get `noindex, follow`, and
    // same-site links are pointed at the clean (non-redirecting) form.
    //
    // `indexable: false` is for pages that are deliberately the SECOND copy of
    // something already generated -- the `homepage.html` twin of a semester
    // `index.html`, and the GTU-code twin of a subject slug. Those carry a
    // canonical that points at their better twin, so they must not also compete
    // for it: left indexable they turn one subject into three or four indexable
    // URLs for identical content, which is what produced the AdSense
    // "low value content" finding. See scripts/dedupe_canonicals.js.
    const finish = (html, { indexable = true, canonicalUrl = null } = {}) => {
        // Keep the generated pages, committed-tree pass, hosting filter and
        // sitemap aligned on the shared substantive-material gate in seo.js.
        // A missing book alone does not disqualify a page with useful papers or
        // a multi-unit syllabus guide.
        const robots = (!indexable || isThinPlaceholder(html) || isLowValueSubjectPage(html)) ? ROBOTS_THIN : ROBOTS_DEFAULT;
        let out = html.replace(/<meta name="robots" content="[^"]*" \/>/i, `<meta name="robots" content="${robots}" />`);
        if (canonicalUrl) {
            out = out.replace(/<link rel="canonical" href="[^"]*" \/>/i, `<link rel="canonical" href="${canonicalUrl}" />`);
            out = out.replace(/(<meta property="og:url" content=")[^"]*(")/i, `$1${canonicalUrl}$2`);
            out = out.replace(/(<meta name="twitter:url" content=")[^"]*(")/i, `$1${canonicalUrl}$2`);
        }
        return cleanInternalLinks(out, SITE_URL);
    };

    // Insert the compiled study guide into the fully rendered subject page so it
    // can read the real syllabus units, paper links and badges. Pages that carry
    // reviewed editorial keep only the editorial block (same rule as the enrich
    // pass). Kept idempotent for re-generation.
    function injectSubjectGuide(html, code) {
        if (/class="kb-subject-editorial"/i.test(html)) return html;
        const block = renderSubjectGuide(code, html);
        if (!block) return html;
        const at = html.indexOf('<section class="kb-syllabus"');
        if (at === -1) return html;
        return html.slice(0, at) + block + html.slice(at);
    }

    console.log("Starting site generation with 100% design consistency, SEO & AdSense...");

    // Convert an ALL-CAPS data name into a clean Title Case display name
    function titleCase(str) {
        const stop = new Set(['a', 'an', 'and', 'or', 'of', 'for', 'in', 'on', 'at', 'to', 'with', 'the', 'vs']);
        return String(str || '')
            .toLowerCase()
            .split(/\s+/)
            .map(w => {
                if (!w) return w;
                if (stop.has(w)) return w;
                if ((w.match(/[a-z]/g) || []).length <= 3) return w.toUpperCase();
                return w.charAt(0).toUpperCase() + w.slice(1);
            })
            .join(' ');
    }

    // Helper to get branches from domain or unv
    function getBranchList(unv) {
        if (unv.domains && unv.domains.length > 0) {
            const list = [];
            getDomainList(unv).forEach(d => {
                (d.branches || []).forEach(b => {
                    list.push({ ...b, domainId: d.id, domainName: d.name, urlPrefix: d.urlPrefix || '' });
                });
            });
            return list;
        }
        return publishedDomainIds ? [] : (unv.branches || []);
    }

    // Short degree qualifier for a domain name, used to give each level of study
    // its own <title>: "Diploma Engineering" -> "Diploma",
    // "Bachelor of Engineering test" -> "B.E.", "Master of Engineering / M.Tech" ->
    // "M.E.". Anything unrecognised returns '' and titles are left as they were.
    // The stray " test" suffix on the BE domain name is dropped rather than
    // surfaced to readers.
    function degreeLevel(domainName) {
        const d = String(domainName || '').toLowerCase().replace(/\btest\b/g, '').trim();
        if (!d) return '';
        if (/^diploma/.test(d)) return 'Diploma';
        if (/bachelor|\bb\.?e\b/.test(d)) return 'B.E.';
        if (/master|\bm\.?e\b|m\.tech/.test(d)) return 'M.E.';
        return '';
    }

    function isCatalogLink(link) {
        return /^(?:https?:\/\/|asset:)/i.test(String(link || '').trim());
    }

    // Default generic placeholder used when no real image exists
    const DEFAULT_COVER = 'https://chauhanpriyanshu001.github.io/pic.github.io/bg.webp';
    let calendarData = null;
    try {
        if (fs.existsSync(CALENDAR_DATA_FILE)) {
            calendarData = JSON.parse(fs.readFileSync(CALENDAR_DATA_FILE, 'utf-8'));
        }
    } catch (e) {
        console.warn('Ignoring unreadable academic calendar data:', e.message);
    }

    const escapeCalendarHtml = value => String(value == null ? '' : value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

    const formatCalendarDate = value => {
        const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
        if (!match) return 'Date announced';
        const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
        if (Number.isNaN(date.getTime())) return 'Date announced';
        return date.toLocaleDateString('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
    };

    const calendarTypeMeta = type => {
        switch (type) {
            case 'term_start': return { label: 'Term starts', cls: 'term' };
            case 'term_end': return { label: 'Term ends', cls: 'term' };
            case 'exam_start': return { label: 'Exam window opens', cls: 'exam' };
            case 'exam_end': return { label: 'Exams end', cls: 'exam' };
            case 'result_tentative': return { label: 'Result (tentative)', cls: 'result' };
            case 'holiday': return { label: 'Holiday', cls: 'holiday' };
            default: return { label: 'Academic date', cls: 'academic' };
        }
    };

    const calendarSemesterNumber = sem => {
        const source = `${sem && sem.id ? sem.id : ''} ${sem && sem.name ? sem.name : ''}`;
        const named = source.match(/(?:sem|semester|year)\s*[-_: ]*(\d+)/i);
        const found = named ? named[1] : (String((sem && sem.id) || '').match(/(\d+)/) || [])[1];
        return found ? Number(found) : null;
    };

    const calendarNoticeDate = notice => String((notice && (notice.date || notice.postedAt)) || '').slice(0, 10);

    const latestCalendarFor = (domainId, semNumber) => {
        if (!calendarData) return { notice: null, events: [], ay: '', term: '' };
        const notices = calendarData.notices || calendarData.entries || [];
        const events = calendarData.events || [];
        const byNotice = new Map();

        events.forEach(event => {
            if (domainId && event.domainId !== domainId) return;
            if (semNumber && Number(event.semester) !== semNumber) return;
            if (!event.noticeId) return;
            if (!byNotice.has(event.noticeId)) byNotice.set(event.noticeId, []);
            byNotice.get(event.noticeId).push(event);
        });

        const noticeById = new Map(notices.map(notice => [notice.noticeId, notice]));
        const compareNotices = (a, b) => {
            const left = noticeById.get(a) || {};
            const right = noticeById.get(b) || {};
            return calendarNoticeDate(right).localeCompare(calendarNoticeDate(left)) || ((right.noticeId || 0) - (left.noticeId || 0));
        };
        const relevantNoticeIds = Array.from(byNotice.keys()).sort(compareNotices);
        let notice = null;
        let selected = [];

        if (relevantNoticeIds.length) {
            notice = noticeById.get(relevantNoticeIds[0]) || { noticeId: relevantNoticeIds[0] };
            selected = byNotice.get(relevantNoticeIds[0]) || [];
        } else {
            notice = notices
                .filter(item => item.kind === 'calendar' || String(item.categoryId) === '16')
                .sort((a, b) => calendarNoticeDate(b).localeCompare(calendarNoticeDate(a)) || ((b.noticeId || 0) - (a.noticeId || 0)))[0] || notices[0] || null;
        }

        const seen = new Set();
        const uniqueEvents = selected
            .slice()
            .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || String(a.type || '').localeCompare(String(b.type || '')))
            .filter(event => {
                const key = [event.type, event.date, event.endDate, event.label].join('|');
                if (seen.has(key)) return false;
                seen.add(key);
                return true;
            });

        return {
            notice,
            events: uniqueEvents,
            ay: (notice && notice.ay) || (uniqueEvents[0] && uniqueEvents[0].ay) || '',
            term: (notice && notice.term) || (uniqueEvents[0] && uniqueEvents[0].term) || ''
        };
    };

    const renderCalendarMonth = events => {
        const dated = events
            .filter(event => /^\d{4}-\d{2}-\d{2}$/.test(String(event.date || '')))
            .sort((a, b) => String(a.date).localeCompare(String(b.date)));
        if (!dated.length) return '';

        const todayIso = new Date().toISOString().slice(0, 10);
        const focus = dated.find(event => String(event.date) >= todayIso) || dated[dated.length - 1];
        const parts = focus.date.split('-');
        const year = Number(parts[0]);
        const month = Number(parts[1]);
        const monthLabel = new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString('en-IN', { timeZone: 'UTC', month: 'long', year: 'numeric' });
        const leading = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
        const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
        let cells = '';

        for (let i = 0; i < leading; i += 1) {
            cells += '<div class="kb-cal-day kb-cal-day-empty" aria-hidden="true"></div>';
        }
        for (let day = 1; day <= daysInMonth; day += 1) {
            const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
            const dayEvents = events.filter(event => {
                const start = String(event.date || '');
                const end = String(event.endDate || start);
                return start <= iso && iso <= end;
            });
            const dots = dayEvents.slice(0, 4).map(event => {
                const meta = calendarTypeMeta(event.type);
                return `<i class="kb-cal-dot kb-cal-dot-${meta.cls}" title="${escapeCalendarHtml(event.label)}"></i>`;
            }).join('');
            cells += `<div class="kb-cal-day${dayEvents.length ? ' kb-cal-day-has-event' : ''}${iso === todayIso ? ' kb-cal-day-today' : ''}"><span class="kb-cal-day-num">${day}</span>${dayEvents.length ? `<span class="kb-cal-dots">${dots}</span>` : ''}</div>`;
        }

        return `<div class="kb-cal-month"><div class="kb-cal-month-title"><i class="fas fa-calendar-alt"></i> ${escapeCalendarHtml(monthLabel)}</div><div class="kb-cal-weekdays" aria-hidden="true"><span>Sun</span><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span></div><div class="kb-cal-grid">${cells}</div></div>`;
    };

    const renderCalendarSummary = events => {
        const find = type => events.find(event => event.type === type);
        const cards = [
            { icon: 'fa-play-circle', label: 'Term starts', event: find('term_start') },
            { icon: 'fa-flag-checkered', label: 'Term ends', event: find('term_end') },
            { icon: 'fa-file-signature', label: 'Exam window', event: find('exam_start') },
            { icon: 'fa-clipboard-check', label: 'Tentative result', event: find('result_tentative') }
        ].filter(card => card.event);

        return cards.map(card => `<div class="kb-cal-mini"><span><i class="fas ${card.icon}"></i> ${card.label}</span><strong>${escapeCalendarHtml(formatCalendarDate(card.event.date))}</strong><small>${escapeCalendarHtml(card.event.label)}</small></div>`).join('');
    };

    const renderCalendarTimeline = events => {
        if (!events.length) {
            return '<div class="kb-cal-empty"><i class="fas fa-circle-info"></i> No dated rows for this semester were extracted from the latest available circular. Open the official PDF below for the complete table.</div>';
        }
        return `<ol class="kb-cal-events">${events.map(event => {
            const meta = calendarTypeMeta(event.type);
            const end = event.endDate && event.endDate !== event.date ? `<small>to ${escapeCalendarHtml(formatCalendarDate(event.endDate))}</small>` : '';
            return `<li class="kb-cal-event"><div class="kb-cal-event-date"><time datetime="${escapeCalendarHtml(event.date)}">${escapeCalendarHtml(formatCalendarDate(event.date))}</time>${end}</div><div class="kb-cal-event-body"><strong>${escapeCalendarHtml(event.label || meta.label)}</strong><span class="kb-cal-pill kb-cal-pill-${meta.cls}">${meta.label}</span></div></li>`;
        }).join('')}</ol>`;
    };

    const renderCalendarSchema = ({ branchName, semName, semUrl, context }) => {
        const canonical = cleanUrl(semUrl, SITE_URL);
        const schema = {
            '@context': 'https://schema.org',
            '@type': 'CollectionPage',
            '@id': `${canonical}#academic-calendar`,
            name: `GTU ${branchName} ${semName} Academic Calendar`,
            url: canonical,
            inLanguage: 'en-IN',
            isPartOf: { '@type': 'WebSite', name: 'Khudkibook', url: SITE_URL },
            dateModified: String((context.notice && context.notice.date) || ''),
            about: `Latest GTU academic calendar dates for ${branchName} ${semName}`
        };
        return `<script type="application/ld+json">${JSON.stringify(schema).replace(/</g, '\\u003c')}</script>`;
    };

    const renderSemesterCalendar = ({ branch, branchName, branchDisplay, branchLevel, domainName, sem, semUrl }) => {
        const semNumber = calendarSemesterNumber(sem);
        const domainId = branch.domainId || '';
        const context = latestCalendarFor(domainId, semNumber);
        const events = context.events;
        const query = new URLSearchParams();
        if (domainId) query.set('course', domainId);
        if (branch.id) query.set('branch', branch.id);
        if (semNumber) query.set('sem', String(semNumber));
        if (context.ay) query.set('ay', context.ay);
        if (context.term) query.set('term', context.term);
        const fullCalendarHref = `/academic-calendar?${query.toString()}`;
        const pdfUrl = context.notice && context.notice.pdfUrl ? context.notice.pdfUrl : '';
        const sessionLabel = [context.ay && `A.Y. ${context.ay}`, context.term && `${context.term[0].toUpperCase()}${context.term.slice(1)} Term`].filter(Boolean).join(' · ');
        const sourceTitle = context.notice && context.notice.title ? context.notice.title : 'official GTU circular archive';
        const sourceDate = calendarNoticeDate(context.notice) ? formatCalendarDate(calendarNoticeDate(context.notice)) : '';
        const programmeLabel = branchLevel || domainName || 'GTU programme';
        const summary = renderCalendarSummary(events);
        const month = renderCalendarMonth(events);
        const timeline = renderCalendarTimeline(events);
        const sourceLink = pdfUrl
            ? `<a href="${escapeCalendarHtml(pdfUrl)}" target="_blank" rel="noopener noreferrer">Official GTU circular <i class="fas fa-arrow-up-right-from-square"></i></a>`
            : `<a href="${fullCalendarHref}">All GTU calendars <i class="fas fa-arrow-right"></i></a>`;

        return {
            html: `<section class="kb-sem-cal" id="academic-calendar" aria-labelledby="kb-sem-cal-title-${escapeCalendarHtml(sem.id)}">
                <div class="kb-sem-cal-head">
                    <div>
                        <span class="kb-sem-cal-eyebrow"><i class="fas fa-calendar-check"></i> Latest GTU calendar</span>
                        <h2 id="kb-sem-cal-title-${escapeCalendarHtml(sem.id)}">${escapeCalendarHtml(branchDisplay)} ${escapeCalendarHtml(sem.name)} Academic Calendar</h2>
                        <p>Official term dates, exam windows and tentative result dates for ${escapeCalendarHtml(branchDisplay)} ${escapeCalendarHtml(sem.name)} students. GTU publishes programme-level circulars, so these dates apply to ${escapeCalendarHtml(programmeLabel)} and are shown here for this branch and semester.</p>
                    </div>
                    <div class="kb-sem-cal-badges">
                        ${sessionLabel ? `<span class="kb-sem-cal-badge"><i class="fas fa-layer-group"></i> ${escapeCalendarHtml(sessionLabel)}</span>` : ''}
                        ${sourceDate ? `<span class="kb-sem-cal-badge"><i class="fas fa-clock-rotate-left"></i> Updated ${escapeCalendarHtml(sourceDate)}</span>` : ''}
                    </div>
                </div>
                ${summary ? `<div class="kb-sem-cal-summary">${summary}</div>` : ''}
                <div class="kb-sem-cal-main">
                    ${month || `<div class="kb-cal-empty"><i class="fas fa-circle-info"></i> The latest circular has no dated rows for this semester yet.</div>`}
                    <div class="kb-cal-list">
                        <h3><i class="fas fa-list-ul"></i> Dated events</h3>
                        ${timeline}
                        <div class="kb-cal-note">Holidays and special days are not separately listed in the parsed circulars; verify them in the official PDF before planning.</div>
                    </div>
                </div>
                <div class="kb-sem-cal-foot">
                    <span><i class="fas fa-file-pdf"></i> ${escapeCalendarHtml(sourceTitle)}</span>
                    <div class="kb-sem-cal-links"><a href="${fullCalendarHref}">Open filtered calendar <i class="fas fa-arrow-right"></i></a>${sourceLink}</div>
                </div>
                ${renderExamTimetable(branch, sem, branchDisplay)}
            </section>`,
            schema: renderCalendarSchema({ branchName: branchDisplay, semName: sem.name, semUrl, context })
        };
    };

    function renderExamTimetable(branch, sem, branchDisplay) {
        const timetablePath = path.join(PUBLIC_DIR, 'data', 'gtu_exam_timetables.json');
        let timetableData = { notices: [] };
        if (fs.existsSync(timetablePath)) {
            try { timetableData = JSON.parse(fs.readFileSync(timetablePath, 'utf-8')); } catch (_) {}
        }

        const level = String(branch.level || '').toUpperCase();
        const programMap = {
            DE: ['diploma engineering', 'diploma', 'd.e', 'de'],
            BE: ['bachelor of engineering', 'b.e', 'be', 'degree engineering'],
            ME: ['master of engineering', 'm.e', 'me']
        };
        const aliases = programMap[level] || [level.toLowerCase()];
        const semNumber = String(sem.id || '').match(/(\d+)/)?.[1] || '';

        const filtered = (timetableData.notices || [])
            .filter(n => {
                const p = String(n.program || '').toLowerCase();
                const progOk = !level || aliases.some(a => p.includes(a)) || p === level.toLowerCase();
                const semOk = !semNumber || String(n.semester || '') === semNumber;
                return progOk && semOk;
            })
            .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

        if (!filtered.length) return '';

        const rows = filtered.slice(0, 5).map(n => {
            const date = n.date || '—';
            const session = n.session || '—';
            const year = (String(n.session || n.date || '').match(/\d{4}/) || ['—'])[0];
            const title = n.title || 'Exam schedule notice';
            const link = n.link || '#';
            return `
                <tr>
                    <td>${session}</td>
                    <td><a href="${link}" target="_blank" rel="noopener">${title}</a></td>
                    <td>${date}</td>
                    <td>${year}</td>
                </tr>`;
        }).join('');

        return `
        <div class="kb-sem-timetable">
            <h3><i class="fas fa-clock"></i> Exam Timetable</h3>
            <p class="kb-sem-timetable-note">Latest GTU exam schedule notices for ${branchDisplay} ${sem.name} (year/session shown where available).</p>
            <table class="kb-table">
                <thead>
                    <tr>
                        <th>Session</th>
                        <th>Exam Details</th>
                        <th>Notice Date</th>
                        <th>Year</th>
                    </tr>
                </thead>
                <tbody>${rows}</tbody>
            </table>
            <p class="kb-sem-timetable-note smaller"><a href="/data/gtu_exam_timetables.json">View all exam timetable entries</a></p>
        </div>`;
    }

    // Deterministic cover gradient palette derived from a string seed
    function coverGradient(seed) {
        const palettes = [
            ['linear-gradient(160deg,#CD5D33 0%,#F8C885 55%,#4A3A2C 140%)', '#CD5D33'],
            ['linear-gradient(160deg,#C7643B 0%,#EFAE78 55%,#4A3A2C 140%)', '#C7643B'],
            ['linear-gradient(160deg,#A84E2A 0%,#E3915A 55%,#3E352B 140%)', '#A84E2A'],
            ['linear-gradient(160deg,#B9532C 0%,#F0B877 55%,#4A3A2C 140%)', '#B9532C'],
            ['linear-gradient(160deg,#C05A32 0%,#E89A5E 55%,#4A3A2C 140%)', '#C05A32'],
            ['linear-gradient(160deg,#B0532B 0%,#DD8950 55%,#3E352B 140%)', '#B0532B'],
            ['linear-gradient(160deg,#C65E36 0%,#EFAA75 55%,#4A3A2C 140%)', '#C65E36'],
            ['linear-gradient(160deg,#A94F29 0%,#E08A4F 55%,#3E352B 140%)', '#A94F29']
        ];
        let h = 0;
        for (let i = 0; i < (seed || '').length; i++) h = (h * 31 + (seed.charCodeAt(i) || 0)) >>> 0;
        return palettes[h % palettes.length];
    }

    // Decide whether to use a real <img> or the CSS-generated cover
    function hasRealImage(src) {
        if (!src) return false;
        if (src === DEFAULT_COVER || src === 'https://chauhanpriyanshu001.github.io/pic.github.io/bg.webp') return false;
        return true;
    }

    // Build CSS-generated book cover markup (realistic book)
    function coverHTML(book) {
        const [grad, color] = coverGradient(book.name || book.code);
        const title = (book.name || 'GTU Book').toUpperCase();
        const code = book.code || '';
        const short = (book.name || '').split(' ').slice(0, 3).join(' ').toUpperCase();
        return `
            <div class="bookcover" style="background:${grad};">
                <div class="bookcover-ribbon">GTU Study</div>
                <div class="bookcover-top"><span class="bookcover-brand">KHUDKIBOOK</span></div>
                <div class="bookcover-middle">
                    <span class="bookcover-title">${short || title}</span>
                    <span class="bookcover-meta">${code}</span>
                </div>
                <div class="bookcover-bottom">
                    <span>FREE PDF</span>
                    <span class="bc-rule"></span>
                    <span>${code || 'GTU'}</span>
                </div>
            </div>`;
    }

    // Renders the cover area: real image if available, else CSS book cover
    function coverArea(book, imgClass, alt) {
        if (hasRealImage(book.image)) {
            return `<img class="${imgClass}" src="${book.image}" alt="${alt}" loading="lazy" />`;
        }
        return coverHTML(book);
    }

    // Helper to render book card thumbnail
    function renderBookCard(book, href) {
        return `
            <a href="${href}" class="rec-book-card" style="text-decoration: none;">
                <div class="rec-card-cover">
                    ${coverHTML(book)}
                </div>
                <div class="rec-card-info">
                    <h4 class="rec-card-title">${book.name}</h4>
                    <div class="rec-card-meta">
                        <span class="rec-meta-badge">Code: ${book.code || 'N/A'}</span>
                        <span class="rec-meta-credit">Credit: ${book.credit || 4}</span>
                    </div>
                    <span class="rec-card-btn">Open &rarr;</span>
                </div>
            </a>
        `;
    }

    // In-content Ad Slot HTML (ads temporarily disabled — empty template)
    const inContentAdHTML = ``;

    // Iterate through Universities
    db.universities.forEach(unv => {
        const branches = getBranchList(unv);
        branches.forEach(branch => {
            const branchHomeRel = branch.urlPrefix ? `/${branch.urlPrefix}/${branch.id}homepage.html` : `/${branch.id}homepage.html`;
            const branchHomeFilePath = branch.urlPrefix ? 
                path.join(PUBLIC_DIR, branch.urlPrefix, `${branch.id}homepage.html`) : 
                path.join(PUBLIC_DIR, `${branch.id}homepage.html`);
            
            // Ensure parent dir exists
            fs.mkdirSync(path.dirname(branchHomeFilePath), { recursive: true });

            const branchName = titleCase(branch.name);
            const branchDisplay = branch.shortName || branchName;

            // The same branch name exists at all three levels of study, so
            // `/computerhomepage`, `/BE/computerhomepage` and
            // `/ME/computer-engineeringhomepage` are three different pages that
            // all rendered the identical <title> "GTU Computer Engineering - Free
            // Books...". They are not duplicates -- their subject lists differ --
            // but three indexable pages sharing one title reads as templated
            // content to both Search Console and AdSense, so the degree level is
            // folded into the title to give each page its own.
            const branchLevel = degreeLevel(branch.domainName || '');
            const branchTitleName = branchLevel ? `${branchName} (${branchLevel})` : branchName;

            // --- 0. Generate Branch Homepage (e.g. ithomepage.html) ---
            const allBranchSubjects = [];
            (branch.semesters || []).forEach(s => {
                (s.subjects || []).forEach(sub => allBranchSubjects.push({ ...sub, semId: s.id, semName: s.name }));
            });

            // Curated editorial block (data/rich_content.json). Prepended to the
            // content so the original text sits above the link lists -- the same
            // block scripts/enrich_pages.js stamps onto the committed tree.
            const branchLevelWord = branch.urlPrefix === 'BE' ? 'degree' : branch.urlPrefix === 'ME' ? 'postgraduate' : 'diploma';
            const branchRichBlock = renderBranchBlock({
                branchId: branch.id,
                branchName,
                level: branchLevel === 'Diploma' ? 'Diploma' : branchLevel === 'M.E.' ? 'ME' : 'BE Degree',
                levelWord: branchLevelWord,
                subjectNames: allBranchSubjects.map(sub => sub.name).filter(Boolean),
                semesters: (branch.semesters || []).map(s => ({ id: s.id, name: s.name, nSubjects: (s.subjects || []).length })),
                nSubjects: allBranchSubjects.length,
                semesterHrefPrefix: `${branch.urlPrefix ? branch.urlPrefix + '/' : ''}${branch.id}/`
            });

            let branchContent = `
                <div style="width: 100%; max-width: 1100px; margin-bottom: 40px;">
                    <h2 class="kl789123"><i class="fas fa-graduation-cap" style="color: var(--accent); margin-right: 8px;"></i> Select Your Semester</h2>
                    <div class="maniwrraper">
                        ${(branch.semesters || []).map(s => {
                            const semLink = `/${branch.urlPrefix ? branch.urlPrefix + '/' : ''}${branch.id}/${s.id}/index.html`;
                            return `
                                <a href="${semLink}" class="navlink sem-card-link" style="text-decoration: none;">
                                    <div>
                                        <div class="sem-card-title"><i class="fas fa-book-open"></i> ${s.name}</div>
                                        <div class="sem-card-sub">${(s.subjects || []).length} Subjects Included &rarr;</div>
                                    </div>
                                </a>
                            `;
                        }).join('')}
                    </div>
                </div>

                ${inContentAdHTML}

                <div style="width: 100%; max-width: 1100px; margin-top: 20px;">
                    <h2 class="kl789123"><i class="fas fa-star" style="color: var(--accent); margin-right: 8px;"></i> Popular ${branchDisplay} Subjects</h2>
                    <div class="rec-grid">
                        ${allBranchSubjects.slice(0, 8).map(sub => {
                            const subHref = `/${branch.urlPrefix ? branch.urlPrefix + '/' : ''}${branch.id}/${sub.semId}/${sub.slug || sub.code}.html`;
                            return renderBookCard(sub, subHref);
                        }).join('')}
                    </div>
                </div>

                ${branchRichBlock}
            `;

            let branchBreadcrumbs = `
                <a class="nvi751" href="/index.html"><i class="fas fa-home"></i> Home</a>
                <span class="nvsep729"> / </span>
                <span id="atnvli953">${branchDisplay}</span>
            `;

            const branchBreadcrumbJson = {
                "@context": "https://schema.org",
                "@type": "BreadcrumbList",
                "itemListElement": [
                    { "@type": "ListItem", "position": 1, "name": "Home", "item": `${SITE_URL}/index.html` },
                    { "@type": "ListItem", "position": 2, "name": branchDisplay, "item": `${SITE_URL}${branchHomeRel}` }
                ]
            };

            const branchSchema = {
                "@context": "https://schema.org",
                "@type": "EducationalOccupationalProgram",
                "name": `GTU ${branchName} Engineering Study Material`,
                "description": `Free GTU textbooks, syllabus, and solved papers for ${branchName} all semesters at Khudkibook.`,
                "provider": {
                    "@type": "EducationalOrganization",
                    "name": "Khudkibook",
                    "url": SITE_URL
                }
            };

            let branchRendered = template
                .replace(/{{TITLE}}/g, `GTU ${branchTitleName} - Free Books, Syllabus & Solved Papers | Khudkibook`)
                .replace(/{{KEYWORDS}}/g, `gtu ${branchName.toLowerCase()}, gtu ${branchDisplay.toLowerCase()}${branchLevel ? `, gtu ${branchLevel.toLowerCase()} ${branchName.toLowerCase()}` : ''}, ${branchLevel ? branchLevel.toLowerCase() + ' ' : ''}engineering books, syllabus, papers`)
                .replace(/{{DESCRIPTION}}/g, `Download free GTU study material for ${branchTitleName}. Textbooks, notes, previous year question papers, and official syllabus.`)
                .replace(/{{CANONICAL_URL}}/g, canonicalFor(branchHomeRel))
                .replace(/{{OG_IMAGE}}/g, branch.image || DEFAULT_COVER)
                .replace(/{{SCHEMA_JSON}}/g, `<script type="application/ld+json">${JSON.stringify(branchSchema)}</script><script type="application/ld+json">${JSON.stringify(branchBreadcrumbJson)}</script>`)
                .replace(/{{PAGE_HEADER}}/g, `GTU ${branchTitleName}`)
                .replace(/{{BREADCRUMBS}}/g, branchBreadcrumbs)
                .replace(/{{CONTENT}}/g, branchContent)
                .replace(/{{SCRIPTS}}/g, "");

            fs.writeFileSync(branchHomeFilePath, finish(branchRendered, {
                indexable: visibleWordCount(branchRendered) >= MIN_CATALOG_WORDS
            }));
            console.log(`Generated Branch Homepage: ${branchHomeRel}`);

            // Iterate through Semesters
            (branch.semesters || []).forEach(sem => {
                const semDirPath = branch.urlPrefix ? 
                    path.join(PUBLIC_DIR, branch.urlPrefix, branch.id, sem.id) : 
                    path.join(PUBLIC_DIR, branch.id, sem.id);
                fs.mkdirSync(semDirPath, { recursive: true });

                const branchHome = branch.urlPrefix ? `/${branch.urlPrefix}/${branch.id}homepage.html` : `/${branch.id}homepage.html`;
                const semUrl = `${SITE_URL}/${branch.urlPrefix ? branch.urlPrefix + '/' : ''}${branch.id}/${sem.id}/index.html`;
                const semesterCalendar = renderSemesterCalendar({
                    branch,
                    branchName,
                    branchDisplay,
                    branchLevel,
                    domainName: branch.domainName || '',
                    sem,
                    semUrl
                });

                // --- 1. Generate Semester Index Page ---
                const semSubjects = (sem.subjects || []);

                // Curated editorial block for this semester (data/rich_content.json),
                // prepended so original text sits above the subject table -- the same
                // block scripts/enrich_pages.js stamps onto the committed tree.
                const semRichBlock = renderSemesterBlock({
                    branchId: branch.id,
                    branchName,
                    levelWord: branchLevelWord,
                    semId: sem.id,
                    semName: sem.name,
                    subjects: semSubjects.map(sub => ({ code: sub.code, name: sub.name, credit: sub.credit }))
                });

                const semSubjectsSorted = [...semSubjects].sort((a, b) => {
                    const ya = String(a.effFrom || '').match(/\d{4}/);
                    const yb = String(b.effFrom || '').match(/\d{4}/);
                    const na = ya ? parseInt(ya[0], 10) : 0;
                    const nb = yb ? parseInt(yb[0], 10) : 0;
                    if (nb !== na) return nb - na;
                    return String(a.code || '').localeCompare(String(b.code || ''));
                });
                const yearValues = [...new Set(semSubjectsSorted
                    .map(s => (String(s.effFrom || '').match(/\d{4}/) || [])[0])
                    .filter(Boolean))].sort((a,b) => Number(b) - Number(a));
                const yearFilterHTML = yearValues.length ? `
                        <div class="kb-yearbar" data-yearbar role="group" aria-label="Filter by effective year" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:0 0 14px;">
                            <span style="font-size:.75rem;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:.06em;">Year</span>
                            <button type="button" class="kb-ychip" data-year="" aria-pressed="true" style="padding:6px 12px;border-radius:999px;border:1px solid var(--border);background:var(--accent);color:#fff;font:inherit;font-size:.8rem;font-weight:700;cursor:pointer;">All</button>
                            ${yearValues.map(y => `<button type="button" class="kb-ychip" data-year="${y}" aria-pressed="false" style="padding:6px 12px;border-radius:999px;border:1px solid var(--border);background:transparent;color:var(--text-muted);font:inherit;font-size:.8rem;font-weight:700;cursor:pointer;">${y}</button>`).join('')}
                        </div>` : '';

                let semesterContent = `
                    <div class="sydrp">
                        <div class="syhdd">
                            <span><i class="fas fa-book-open" style="color: var(--accent); margin-right: 8px;"></i> Official Syllabus & Subjects</span>
                            <span style="font-size: 0.85rem; color: var(--text-muted);">${semSubjectsSorted.length} Subjects Included</span>
                        </div>
                        ${yearFilterHTML}
                        <div class="kb-table-wrap">
                            <table id="table" class="kb-subject-table">
                                <thead>
                                    <tr>
                                        <th>Subject Code</th>
                                        <th>Subject Name</th>
                                        <th>Effective From</th>
                                        <th>Credits</th>
                                        <th>Total Marks</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    ${semSubjectsSorted.map(sub => {
                                        const subHref = `/${branch.urlPrefix ? branch.urlPrefix + '/' : ''}${branch.id}/${sem.id}/${sub.slug || sub.code}.html`;
                                        const eff = sub.effFrom || '—';
                                        const year = (String(sub.effFrom || '').match(/\d{4}/) || [''])[0];
                                        return `
                                        <tr data-subject data-year="${year}" data-eff="${eff}">
                                            <td><strong>${sub.code || 'N/A'}</strong></td>
                                            <td><a class="ssn" href="${subHref}">${sub.name}</a></td>
                                            <td>${eff}</td>
                                            <td>${sub.credit || 4}</td>
                                            <td>${sub.marks || 100}</td>
                                        </tr>
                                    `;}).join('')}
                                </tbody>
                            </table>
                        </div>
                    </div>

                    ${semesterCalendar.html}

                    ${inContentAdHTML}

                    <div style="width: 100%; max-width: 1100px; margin-top: 30px;">
                        <h2 class="kl789123" style="margin-bottom: 25px;"><i class="fas fa-layer-group" style="color: var(--accent); margin-right: 8px;"></i> Available Books & Materials</h2>
                        <div id="sem-cards" class="rec-grid">
                            ${semSubjectsSorted.map(sub => {
                                const subHref = `/${branch.urlPrefix ? branch.urlPrefix + '/' : ''}${branch.id}/${sem.id}/${sub.slug || sub.code}.html`;
                                const year = (String(sub.effFrom || '').match(/\d{4}/) || [''])[0];
                                return `
                                <div class="sem-card" data-year="${year}">${renderBookCard(sub, subHref)}</div>
                            `;}).join('')}
                        </div>
                    </div>

                    ${semRichBlock}
                `;

                let semBreadcrumbs = `
                    <a class="nvi751" href="/index.html"><i class="fas fa-home"></i> Home</a>
                    <span class="nvsep729"> / </span>
                    <a class="nvi751" href="${branchHome}">${branchDisplay}</a>
                    <span class="nvsep729"> / </span>
                    <span id="atnvli953">${sem.name}</span>
                `;

                const semBreadcrumbJson = {
                    "@context": "https://schema.org",
                    "@type": "BreadcrumbList",
                    "itemListElement": [
                        { "@type": "ListItem", "position": 1, "name": "Home", "item": `${SITE_URL}/index.html` },
                        { "@type": "ListItem", "position": 2, "name": branchDisplay, "item": `${SITE_URL}${branchHome}` },
                        { "@type": "ListItem", "position": 3, "name": sem.name, "item": semUrl }
                    ]
                };

                const semSchema = {
                    "@context": "https://schema.org",
                    "@type": "EducationalOccupationalProgram",
                    "name": `GTU ${branchName} ${sem.name} Study Material`,
                    "description": sem.seo.description || `Free study materials, textbooks, question papers, and syllabus for GTU ${branchName} ${sem.name}.`,
                    "provider": {
                        "@type": "EducationalOrganization",
                        "name": "Khudkibook",
                        "url": SITE_URL
                    }
                };

                // Be explicit about the programme level so the B.E. and Diploma
                // semester hubs (which share branch and semester names) never
                // produce identical <title> tags.
                const baseSemTitle = sem.seo.title || `GTU ${branchName} ${sem.name} - Books, Syllabus & Papers | Khudkibook`;
                const semTitle = branchLevel && !baseSemTitle.includes(branchLevel)
                    ? (/^GTU\s+/.test(baseSemTitle)
                        ? baseSemTitle.replace(/^GTU\s+/, `GTU ${branchLevel} `)
                        : `${branchLevel} ${baseSemTitle}`)
                    : baseSemTitle;

                const baseSemKeywords = sem.seo.keywords || `gtu ${branchName.toLowerCase()}, ${sem.name.toLowerCase()}, gtu diploma books, gtu old papers`;
                const semKeywords = /academic calendar/i.test(baseSemKeywords)
                    ? baseSemKeywords
                    : `${baseSemKeywords}, gtu academic calendar, gtu ${branchDisplay.toLowerCase()} ${sem.name.toLowerCase()} dates`;
                const baseSemDescription = sem.seo.description || `Download free study material for GTU ${branchName} ${sem.name}. Books, Notes, Papers, Solutions & More.`;
                const shortCalendarDescription = `GTU ${branchDisplay} ${sem.name} books, syllabus and papers, plus the latest academic calendar dates and exam schedule.`;
                const combinedSemDescription = `${baseSemDescription.replace(/\.\s*$/, '')}. ${shortCalendarDescription}`;
                const semDescription = /academic calendar/i.test(baseSemDescription)
                    ? baseSemDescription
                    : (combinedSemDescription.length <= 180 ? combinedSemDescription : shortCalendarDescription);

                let semRendered = template
                    .replace(/{{TITLE}}/g, semTitle)
                    .replace(/{{KEYWORDS}}/g, semKeywords)
                    .replace(/{{DESCRIPTION}}/g, semDescription)
                    .replace(/{{CANONICAL_URL}}/g, cleanUrl(semUrl, SITE_URL))
                    .replace(/{{OG_IMAGE}}/g, branch.image || DEFAULT_COVER)
                    .replace(/{{SCHEMA_JSON}}/g, `<script type="application/ld+json">${JSON.stringify(semSchema)}</script><script type="application/ld+json">${JSON.stringify(semBreadcrumbJson)}</script>${semesterCalendar.schema}`)
                    .replace(/{{PAGE_HEADER}}/g, `GTU ${branchDisplay} - ${sem.name}`)
                    .replace(/{{BREADCRUMBS}}/g, semBreadcrumbs)
                    .replace(/{{CONTENT}}/g, semesterContent)
                    .replace(/{{SCRIPTS}}/g, `
                            <script>
                            (function(){
                              var bar=document.querySelector('[data-yearbar]');
                              if(!bar) return;
                              var chips=[].slice.call(bar.querySelectorAll('[data-year]'));
                              function apply(year){
                                chips.forEach(function(c){
                                  var on=(c.getAttribute('data-year')||'')===year;
                                  c.setAttribute('aria-pressed', on ? 'true' : 'false');
                                  c.style.background = on ? 'var(--accent)' : 'transparent';
                                  c.style.color = on ? '#fff' : 'var(--text-muted)';
                                });
                                [].forEach.call(document.querySelectorAll('tr[data-subject][data-year], .sem-card[data-year]'), function(el){
                                  var y=el.getAttribute('data-year')||'';
                                  el.style.display = (!year || y===year) ? '' : 'none';
                                });
                              }
                              chips.forEach(function(c){ c.addEventListener('click', function(){ apply(c.getAttribute('data-year')||''); }); });
                            })();
                            </script>`);

                fs.writeFileSync(path.join(semDirPath, 'index.html'), finish(semRendered, {
                    indexable: visibleWordCount(semRendered) >= MIN_CATALOG_WORDS
                }));
                // Also write homepage.html for complete backward compatibility.
                // With cleanUrls, `/<branch>/<sem>` is served by index.html, so
                // homepage.html is reachable only at `/<branch>/<sem>/homepage`
                // and is a pure copy of index.html under the same canonical.
                // noindex so the semester is one URL, not two.
                fs.writeFileSync(path.join(semDirPath, 'homepage.html'), finish(semRendered, { indexable: false }));
                console.log(`Generated Semester: /${unv.id}/${branch.id}/${sem.id}/index.html`);

                // --- 2. Generate Individual Subject (Book) Pages ---
                (sem.subjects || []).forEach(sub => {
                    if (!sub.code && !sub.name && !sub.slug) return;
                    const subFile = sub.slug || sub.code || 'subject';
                    const subUrl = `${SITE_URL}/${branch.urlPrefix ? branch.urlPrefix + '/' : ''}${branch.id}/${sem.id}/${subFile}.html`;

                    // Recommendations
                    const sameSemSubjects = (sem.subjects || []).filter(s => (s.code || s.slug) !== (sub.code || sub.slug));
                    
                    // Build clean semester switcher pills
                    const semSwitcherHTML = (branch.semesters || []).map(s => {
                        const isCurrent = s.id === sem.id;
                        const sUrl = `/${branch.urlPrefix ? branch.urlPrefix + '/' : ''}${branch.id}/${s.id}/index.html`;
                        return `<a href="${sUrl}" class="sem-switcher-pill ${isCurrent ? 'active' : ''}"><i class="fas fa-layer-group"></i> ${s.name}</a>`;
                    }).join('');

                    let recommendedHTML = `
                        <section class="rec-module">
                            ${sameSemSubjects.length > 0 ? `
                                <h2 class="kl789123"><i class="fas fa-book-reader" style="color: var(--accent); margin-right: 8px;"></i> More Subjects in ${sem.name}</h2>
                                <div class="rec-grid">
                                    ${sameSemSubjects.map(s => {
                                        const sHref = `/${branch.urlPrefix ? branch.urlPrefix + '/' : ''}${branch.id}/${sem.id}/${s.slug || s.code}.html`;
                                        return renderBookCard(s, sHref);
                                    }).join('')}
                                </div>
                            ` : ''}
                            
                            <div class="sem-switcher-section">
                                <h3 class="sem-switcher-title"><i class="fas fa-compass" style="color: var(--accent); margin-right: 8px;"></i> Explore Other Semesters (${branchDisplay})</h3>
                                <div class="sem-switcher-pills">
                                    ${semSwitcherHTML}
                                </div>
                            </div>
                        </section>
                    `;

                // Group materials
                const allMaterials = (sub.materials || []).slice().sort((a,b) => {
                    const ya = String(a.year || a.effectiveFrom || '').match(/\d{4}/);
                    const yb = String(b.year || b.effectiveFrom || '').match(/\d{4}/);
                    const na = ya ? parseInt(ya[0],10) : 0;
                    const nb = yb ? parseInt(yb[0],10) : 0;
                    return nb - na;
                });
                const isGujMat = (m) => ((m.label || '').toLowerCase().includes('gujarati') || m.language === 'gujarati');
                const isSyllabusRef = (m) => {
                    const lbl = (m.label || '').toLowerCase();
                    const link = (m.link || '').toLowerCase();
                    return /syllabus/.test(lbl) || /syallbus/.test(link) || link.includes('/syllabus/');
                };
                const engBooks = allMaterials.filter(m => (m.type || '').toLowerCase() === 'book' && !isGujMat(m) && !isSyllabusRef(m));
                const gujBooks = allMaterials.filter(m => (m.type || '').toLowerCase() === 'book' && isGujMat(m));
                const papers = allMaterials.filter(m => (m.type || '').toLowerCase() === 'paper' || (m.label || '').match(/^(?:SU|WE|\d{4}|Summer|Winter)/i));
                const solutionKey = (m) => {
                    const link = String(m.link || '');
                    const match = link.match(/\/papers\/([^/?#]+)\/([a-z0-9-]+)\.(?:pdf|html)/i);
                    return match ? `/papers/${match[1]}/${match[2]}`.toLowerCase() : link.split('?')[0];
                };
                const solutionVersion = (m) => Number((String(m.link || '').match(/[?&]v=(\d+)/) || [])[1] || 0);
                const dedupeSolutions = (list) => {
                    const byKey = new Map();
                    for (const m of list) {
                        const key = solutionKey(m);
                        const prev = byKey.get(key);
                        if (!prev || solutionVersion(m) >= solutionVersion(prev)) byKey.set(key, m);
                    }
                    return [...byKey.values()];
                };
                const isSolutionMaterial = m => (m.type || '').toLowerCase() === 'solution' || m.solution === true;
                const solutions = dedupeSolutions(allMaterials
                    .filter(m => isSolutionMaterial(m) && /\/papers\/[^/]+\/[a-z0-9-]+\.(?:pdf|html)(?:[?#]|$)/i.test(String(m.link || '')))
                    .map(m => ({
                        ...m,
                        label: m.reviewed === true
                            ? `${m.label || 'Solved paper'} — verified model answer`
                            : `${m.label || 'Solved paper'} — model answer`
                    })));
                const syllabusList = allMaterials.filter(m => (m.type || '').toLowerCase() === 'syllabus' || isSyllabusRef(m));
                const syllabusMat = syllabusList.find(m => (m.type || '').toLowerCase() === 'syllabus') || syllabusList[0] || null;
                const otherMats = allMaterials.filter(m => !engBooks.includes(m) && !gujBooks.includes(m) && !papers.includes(m) && !isSolutionMaterial(m) && !syllabusList.includes(m));

                    // Empty states should tell students exactly what is missing
                    // and point to resources they can use now.
                    const modalEmptyState = (label) => {
                        const isPaperList = /paper/i.test(label);
                        const heading = isPaperList
                            ? 'No verified question papers are listed yet'
                            : 'No verified English textbook is available yet';
                        const message = isPaperList
                            ? 'Check the official GTU question-paper archive for newly published papers. The course syllabus and any available study guide remain linked on this page.'
                            : 'Use the course syllabus and available previous-year papers on this page to plan revision. You can also request a verified textbook link from the Khudkibook team.';
                        const action = isPaperList
                            ? '<a href="https://www.gtu.ac.in/student-corner/examination/question-paper-repository" target="_blank" rel="noopener noreferrer">Open GTU question-paper archive</a>'
                            : renderMissingBookActions();
                        return `
                        <div style="text-align:center; padding:30px 15px;">
                            <i class="fas ${isPaperList ? 'fa-file-circle-question' : 'fa-book-open'}" style="font-size:2.2rem; color:var(--accent); opacity:0.8; margin-bottom:12px; display:block;"></i>
                            <h4 style="margin:0 0 8px; color:var(--text); font-size:1.1rem;">${heading}</h4>
                            <p style="color:var(--text-muted); font-size:0.9rem; margin:0 0 18px;">${message}</p>
                            ${action}
                        </div>`;
                    };

                    function solutionLink(link) {
                        const m = String(link || '').match(/\/papers\/([^/]+)\/([a-z0-9-]+)\.pdf/i);
                        return m ? `/papers/${m[1]}/${m[2]}.html` : String(link || '');
                    }
                    function modalRow(m, solution = false) {
                        const href = solution ? solutionLink(m.link) : m.link;
                        const icon = solution ? 'fa-file-check' : 'fa-file-pdf';
                        return `
                                    <a href="${href}" target="_blank" rel="noopener noreferrer"><i class="fas ${icon}" style="margin-right: 8px;"></i> ${m.label || 'Material'}</a>
                                `;
                    }
                    // Deduplicate materials by link while preserving order.
                    function dedupeByLink(list) {
                        return [...new Map(list.filter(m => isCatalogLink(m.link)).map(m => [m.link, m])).values()];
                    }
                    function modalLinks(list, solution = false) {
                        return dedupeByLink(list).map(m => modalRow(m, solution)).join('');
                    }
                    // Put the complete textbook first, then chapters in order.
                    function orderBooks(list) {
                        return [...list].sort((a, b) => {
                            const al = (a.label || '').toLowerCase();
                            const bl = (b.label || '').toLowerCase();
                            const aFull = al.includes('full-book') ? 0 : 1;
                            const bFull = bl.includes('full-book') ? 0 : 1;
                            if (aFull !== bFull) return aFull - bFull;
                            return al.localeCompare(bl);
                        });
                    }

                    // Modal 1: English Book
                    const engModalHTML = engBooks.length > 0 ? `
                        <div class="m741852" id="modal-book">
                            <div class="mc7913">
                                <span class="mc718293">&times;</span>
                                <h3><i class="fas fa-book" style="margin-right: 8px;"></i> English Book & Chapters</h3>
                                <div class="yr-body">
                                    ${modalLinks(orderBooks(engBooks))}
                                </div>
                            </div>
                        </div>
                    ` : `
                        <div class="m741852" id="modal-book">
                            <div class="mc7913">
                                <span class="mc718293">&times;</span>
                                <h3><i class="fas fa-book" style="margin-right: 8px;"></i> English Book & Chapters</h3>
                                ${modalEmptyState('English Book')}
                            </div>
                        </div>
                    `;

                    const gujModalHTML = gujBooks.length > 0 ? `
                        <div class="m741852" id="modal-gujbook">
                            <div class="mc7913">
                                <span class="mc718293">&times;</span>
                                <h3><i class="fas fa-language" style="margin-right: 8px;"></i> Gujarati Book & Chapters</h3>
                                <div class="yr-body">
                                    ${modalLinks(orderBooks(gujBooks))}
                                </div>
                            </div>
                        </div>
                    ` : '';

                    // Modal 3: Papers (all papers shown, no year filter)
                    const papersModalHTML = papers.length > 0 ? `
                        <div class="m741852" id="modal-papers">
                            <div class="mc7913">
                                <span class="mc718293">&times;</span>
                                <h3><i class="fas fa-scroll" style="margin-right: 8px;"></i> GTU Previous Year Papers</h3>
                                <div class="yr-body">
                                    ${modalLinks(papers)}
                                </div>
                            </div>
                        </div>
                    ` : `
                        <div class="m741852" id="modal-papers">
                            <div class="mc7913">
                                <span class="mc718293">&times;</span>
                                <h3><i class="fas fa-scroll" style="margin-right: 8px;"></i> GTU Previous Year Papers</h3>
                                ${modalEmptyState('Papers')}
                            </div>
                        </div>
                    `;

                    // Paper-solution modal: separate from Books and Papers.
                    const solutionsModalHTML = solutions.length > 0 ? `
                        <div class="m741852" id="modal-solutions">
                            <div class="mc7913">
                                <span class="mc718293">&times;</span>
                                <h3><i class="fas fa-file-check" style="margin-right: 8px;"></i> Paper Solutions</h3>
                                <p style="margin:0 0 12px;color:var(--text-muted);font-size:.84rem;line-height:1.55;">These independent model answers are study aids, not official GTU answer keys. Compare them with the original paper, current syllabus and your textbook.</p>
                                <div class="yr-body">
                                    ${modalLinks(solutions, true)}
                                </div>
                                <p style="margin-top:12px;"><a href="/paper-solutions" style="color:var(--accent);">Browse all paper solutions →</a></p>
                            </div>
                        </div>
                    ` : '';

                    // More study material modal (all materials shown, no year filter)
                    const otherModalHTML = otherMats.length > 0 ? `
                        <div class="m741852" id="modal-other">
                            <div class="mc7913">
                                <span class="mc718293">&times;</span>
                                <h3><i class="fas fa-folder-open" style="margin-right: 8px;"></i> More Study Material</h3>
                                <div class="yr-body">
                                    ${modalLinks(otherMats)}
                                </div>
                            </div>
                        </div>
                    ` : '';

                    // Action buttons: SvgDefs
                    let buttonsHTML = '';
                    if (engBooks.length > 0) {
                        buttonsHTML += `<button class="mdbtn" data-modal-id="modal-book"><i class="fas fa-book"></i> ENG-Book</button>`;
                    } else {
                        buttonsHTML += `<button class="mdbtn" data-modal-id="modal-book"><i class="fas fa-book"></i> Book (Coming Soon)</button>`;
                    }

                    if (gujBooks.length > 0) {
                        buttonsHTML += `<button class="mdbtn" data-modal-id="modal-gujbook"><i class="fas fa-language"></i> GUJ-Book</button>`;
                    }

                    if (syllabusMat && syllabusMat.link) {
                        buttonsHTML += `<a href="${syllabusMat.link}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;"><button class="mdbtn"><i class="fas fa-graduation-cap"></i> Syllabus</button></a>`;
                    }

                    if (papers.length > 0) {
                        buttonsHTML += `<button class="mdbtn" data-modal-id="modal-papers"><i class="fas fa-file-alt"></i> Paper</button>`;
                    } else {
                        buttonsHTML += `<button class="mdbtn" data-modal-id="modal-papers"><i class="fas fa-file-alt"></i> Papers (not listed)</button>`;
                    }

                    if (solutions.length > 0) {
                        buttonsHTML += `<button class="mdbtn" data-modal-id="modal-solutions"><i class="fas fa-file-check"></i> Paper Solution</button>`;
                    }

                    if (otherMats.length > 0) {
                        buttonsHTML += `<button class="mdbtn" data-modal-id="modal-other"><i class="fas fa-folder-open"></i> Materials</button>`;
                    }

                    buttonsHTML += `<button class="shrbtn" onclick="shareBook()"><i class="fas fa-share-alt"></i> Share</button>`;

                    let subjectContent = `
                        <article class="mc759351">
                            <div class="mc759351body">
                            <div class="mc7593512">
                                ${hasRealImage(sub.image)
                                    ? `<img class="mc7593512345" src="${sub.image}" alt="${sub.name} - GTU Book Free Download" />`
                                    : `<div class="kb-showcase-cover" id="kb-showcase-cover">${coverHTML(sub)}</div>`}
                            </div>
                            <div class="mac75935">
                                <div class="badge-group">
                                    <span class="badge badge-accent">Code: ${sub.code || 'N/A'}</span>
                                    <span class="badge">Credits: ${sub.credit || 4}</span>
                                    ${sub.effFrom ? `<span class="badge">From: ${sub.effFrom}</span>` : ''}
                                    <span class="badge">${sem.name}</span>
                                    <span class="badge">${branchDisplay}</span>
                                </div>
                                <h1>${sub.name}</h1>
                                <p style="color: var(--text-muted); font-size: 0.95rem; line-height: 1.5;">
                                    Get the full GTU study material for this subject: official syllabus, textbook links (Gujarati-medium books included where available), and previous year question papers.
                                </p>
                                
                                <div class="materials-section">
                                    ${buttonsHTML}
                                </div>
                                ${engModalHTML}
                                ${gujModalHTML}
                                 ${papersModalHTML}
                                 ${solutionsModalHTML}
                                 ${otherModalHTML}

                                ${renderSubjectEditorial(sub.code, { name: sub.name })}
                                ${renderSyllabusSection(sub.code, { branch: branchDisplay, semester: sem.name, effFrom: sub.effFrom })}
                                ${renderExamTimetable(branch, sem, branchDisplay)}

                                <div class="kb-contribs-section" data-subject-contribs="${sub.code || ''}"></div>

                                <div style="margin-top: 25px; padding-top: 15px; border-top: 1px solid var(--border);">
                                    <p style="font-size: 0.85rem; color: var(--text-muted); margin-bottom: 8px;">Study on Android App:</p>
                                    <a href="https://play.google.com/store/apps/details?id=web.app.khudkibook" target="_blank" rel="noopener noreferrer">
                                        <img src="https://chauhanpriyanshu001.github.io/pic.github.io/downloadplaystore.png" style="width: 200px; border-radius: 8px;" alt="Download Khudkibook on Google Play Store" />
                                    </a>
                                </div>
                            </div>
                            </div>
                        </article>

                        ${inContentAdHTML}

                        ${recommendedHTML}
                    `;

                    const semIndexUrl = `/${branch.urlPrefix ? branch.urlPrefix + '/' : ''}${branch.id}/${sem.id}/index.html`;
                    let subBreadcrumbs = `
                        <a class="nvi751" href="/index.html"><i class="fas fa-home"></i> Home</a>
                        <span class="nvsep729"> / </span>
                        <a class="nvi751" href="${branchHome}">${branchDisplay}</a>
                        <span class="nvsep729"> / </span>
                        <a class="nvi751" href="${semIndexUrl}">${sem.name}</a>
                        <span class="nvsep729"> / </span>
                        <span id="atnvli953">${sub.name}</span>
                    `;

                    const subBreadcrumbJson = {
                        "@context": "https://schema.org",
                        "@type": "BreadcrumbList",
                        "itemListElement": [
                            { "@type": "ListItem", "position": 1, "name": "Home", "item": `${SITE_URL}/index.html` },
                            { "@type": "ListItem", "position": 2, "name": branchDisplay, "item": `${SITE_URL}${branchHome}` },
                            { "@type": "ListItem", "position": 3, "name": sem.name, "item": `${SITE_URL}/${branch.urlPrefix ? branch.urlPrefix + '/' : ''}${branch.id}/${sem.id}/index.html` },
                            { "@type": "ListItem", "position": 4, "name": sub.name, "item": subUrl }
                        ]
                    };

                    // Schema.org Course & Book Schema
                    const subjectSchema = {
                        "@context": "https://schema.org",
                        "@type": "Course",
                        "name": sub.name,
                        "description": sub.seo?.description || `Download ${sub.name} GTU Diploma and Degree engineering study material, textbooks, and past papers.`,
                        "courseCode": sub.code || "",
                        "provider": {
                            "@type": "EducationalOrganization",
                            "name": "Khudkibook",
                            "url": SITE_URL
                        },
                        "educationalCredentialAwarded": "GTU Engineering Credit",
                        "hasCourseInstance": {
                            "@type": "CourseInstance",
                            "courseMode": "Online",
                            "instructor": {
                                "@type": "Organization",
                                "name": unv.name
                            }
                        }
                    };

                    let subRendered = template
                        .replace(/{{TITLE}}/g, sub.seo?.title || `${sub.name} (${sub.code}) - GTU ${branchDisplay} Free Books | Khudkibook`)
                        .replace(/{{KEYWORDS}}/g, sub.seo?.keywords || `gtu ${sub.name.toLowerCase()}, ${sub.code}, ${branchDisplay.toLowerCase()}, diploma engineering books`)
                        .replace(/{{DESCRIPTION}}/g, sub.seo?.description || `Download free ${sub.name} study material for GTU ${branchDisplay} ${sem.name}. Books, Notes, Papers, Solutions & More at Khudkibook.`)
                        .replace(/{{CANONICAL_URL}}/g, cleanUrl(subUrl, SITE_URL))
                        .replace(/{{OG_IMAGE}}/g, sub.image || DEFAULT_COVER)
                        .replace(/{{SCHEMA_JSON}}/g, `<script type="application/ld+json">${JSON.stringify(subjectSchema)}</script><script type="application/ld+json">${JSON.stringify(subBreadcrumbJson)}</script>`)
                        .replace(/{{PAGE_HEADER}}/g, `${sub.name}`)
                        .replace(/{{BREADCRUMBS}}/g, subBreadcrumbs)
                        .replace(/{{CONTENT}}/g, subjectContent)
                        .replace(/{{SCRIPTS}}/g, `
                            <script>
                                function shareBook() {
                                    var data = {
                                        title: document.title,
                                        text: "{$} - Download FREE GTU study material (Book, Syllabus, Papers) on Khudkibook.",
                                        url: window.location.href
                                    };
                                    if (navigator.share) {
                                        navigator.share(data).catch(function() {});
                                    } else if (navigator.clipboard && navigator.clipboard.writeText) {
                                        navigator.clipboard.writeText(data.url).then(function() {
                                            alert("Link copied! Share it with your friends.");
                                        }).catch(function() {
                                            window.open("https://wa.me/?text=" + encodeURIComponent(data.text + " " + data.url), "_blank", "noopener,noreferrer");
                                        });
                                    } else {
                                        window.open("https://wa.me/?text=" + encodeURIComponent(data.text + " " + data.url), "_blank", "noopener,noreferrer");
                                    }
                                }
                            </script>
                            <!-- Student contributions via app only -->
                        `);

                    subRendered = injectSubjectGuide(subRendered, sub.code);

                    const slugFile = path.join(semDirPath, `${subFile}.html`);
                    const slugRel = path.relative(PUBLIC_DIR, slugFile).split(path.sep).join('/');
                    const canonicalEntry = sub.code ? subjectCanonicals[sub.code] : null;
                    const mappedPrimary = canonicalEntry ? canonicalEntry.primary : null;
                    const slugIsDuplicate = !!canonicalEntry && canonicalEntry.primaryPage !== slugRel;

                    fs.writeFileSync(slugFile, finish(subRendered, {
                        indexable: !slugIsDuplicate,
                        canonicalUrl: slugIsDuplicate ? mappedPrimary : null
                    }));
                    // Also write code.html if slug is different from code.
                    // GTU lists the same subject under several code schemes
                    // (4xxxxx, legacy 3xxxxx, C4xxxxx, DI0xxxxxx paper code), so
                    // this file is usually one of several byte-identical copies
                    // of the slug page above. It always canonicalises to the one
                    // indexable page chosen by scripts/dedupe_subjects.js.
                    if (sub.code && sub.code !== subFile) {
                        // Usually the code twin is a duplicate of the slug page,
                        // but dedupe_subjects.js may have chosen the numeric twin
                        // as the one indexable copy for this code. Honour that so
                        // a rebuild never leaves a code with no indexable page.
                        const codeRel = path.relative(PUBLIC_DIR, path.join(semDirPath, `${sub.code}.html`)).split(path.sep).join('/');
                        const codeIsPrimary = !!canonicalEntry && canonicalEntry.primaryPage === codeRel;
                        fs.writeFileSync(path.join(semDirPath, `${sub.code}.html`), finish(subRendered, {
                            indexable: codeIsPrimary,
                            canonicalUrl: mappedPrimary || null
                        }));
                    }
                    console.log(`Generated Subject: /${unv.id}/${branch.id}/${sem.id}/${subFile}.html`);
                });
            });
        });
    });

    // --- 3. Generate main.json for App Compatibility ---
    const mainJsonData = {};
    const appSolutions = {};
    db.universities.forEach(unv => {
        const branches = getBranchList(unv);
        branches.forEach(branch => {
            if (!mainJsonData[branch.id]) {
                mainJsonData[branch.id] = [];
            }
            (branch.semesters || []).forEach(sem => {
                (sem.subjects || []).forEach(sub => {
                    const materials = sub.materials || [];
                    const bookMaterials = materials.filter(m => {
                        if ((m.type || '').toLowerCase() !== 'book') return false;
                        if (!isCatalogLink(m.link)) return false;
                        if ((m.label || '').toLowerCase().includes('gujarati') || m.language === 'gujarati') return false;
                        const lbl = (m.label || '').toLowerCase();
                        const link = (m.link || '').toLowerCase();
                        return !(/syllabus/.test(lbl) || /syallbus/.test(link) || link.includes('/syllabus/'));
                    });
                    const gujBookMaterials = materials.filter(m =>
                        (m.type || '').toLowerCase() === 'book' &&
                        isCatalogLink(m.link) &&
                        ((m.label || '').toLowerCase().includes('gujarati') || m.language === 'gujarati'));
                    const booksLink = bookMaterials.map(m => m.link);
                    const booksLinkLabels = bookMaterials.map(m => m.label || '');
                    const gujBooksLink = gujBookMaterials.map(m => m.link);
                    const gujBooksLinkLabels = gujBookMaterials.map(m => m.label || '');
                    const bookPapers = [];
                    materials
                        .filter(m => (m.type || '').toLowerCase() === 'paper' && isCatalogLink(m.link))
                        .forEach(m => {
                            bookPapers.push(m.link, m.label || 'Paper');
                        });
                    const solutionLinks = [];
                    const seenSolutions = new Set();
                    materials
                        .filter(m => ((m.type || '').toLowerCase() === 'solution' || m.solution === true) && /\/papers\/[^/]+\/[a-z0-9-]+\.(?:pdf|html)(?:[?#]|$)/i.test(String(m.link || '')))
                        .forEach(m => {
                            const link = String(m.link || '');
                            const dedupeKey = link.split('?')[0];
                            if (!link || seenSolutions.has(dedupeKey)) return;
                            if (!/^(?:asset:|https?:\/\/)/i.test(link)) return;
                            seenSolutions.add(dedupeKey);
                            const label = m.reviewed === true
                                ? `${m.label || 'Solved Paper'} — verified model answer`
                                : `${m.label || 'Solved Paper'} — model answer`;
                            solutionLinks.push(link, label);
                        });
                    const syllabusMat = materials.find(m => (m.type || '').toLowerCase() === 'syllabus' && isCatalogLink(m.link));
                    const syllabusLink = syllabusMat ? syllabusMat.link : '#';

                    const prefix = branch.urlPrefix ? `/${branch.urlPrefix}` : '';
                    const bookUrl = sub.slug ? 
                        `${prefix}/${branch.id}/${sem.id}/${sub.slug}.html` : 
                        `${prefix}/${branch.id}/${sem.id}/${sub.code}.html`;

                    if (solutionLinks.length) appSolutions[bookUrl] = solutionLinks;

                    const mainEntry = {
                        bookName: sub.name,
                        bookCode: sub.code,
                        bookImage: sub.image || 'https://chauhanpriyanshu001.github.io/pic.github.io/bg.webp',
                        bookCredit: (sub.credit || 0).toString(),
                        sem: sem.id,
                        effFrom: sub.effFrom || '',
                        bookLink: bookUrl,
                        booksLink: booksLink,
                        booksLinkLabels: booksLinkLabels,
                        GujbooksLink: gujBooksLink,
                        GujbooksLinkLabels: gujBooksLinkLabels,
                        bookPapers: bookPapers,
                        syllabus: syllabusLink
                    };
                    if (solutionLinks.length) mainEntry.solutions = solutionLinks;
                    mainJsonData[branch.id].push(mainEntry);
                });
            });
        });
    });
    
    // Add a 'home' section for top featured books
    mainJsonData['home'] = mainJsonData['it'] ? mainJsonData['it'].slice(0, 8) : [];

    fs.writeFileSync(path.join(ROOT_DIR, 'data', 'app_solutions.json'), JSON.stringify(appSolutions, null, 2));
    console.log(`Wrote data/app_solutions.json (${Object.keys(appSolutions).length} app-only solution placement(s))`);

    fs.writeFileSync(path.join(PUBLIC_DIR, 'main.json'), JSON.stringify(mainJsonData, null, 2));
    console.log("Generated main.json successfully with valid links!");

    // Generate ultra-lightweight home_books.json (1.5KB vs 302KB main.json)
    fs.mkdirSync(path.join(PUBLIC_DIR, 'data'), { recursive: true });
    fs.writeFileSync(path.join(PUBLIC_DIR, 'data/home_books.json'), JSON.stringify(mainJsonData['home'], null, 2));
    console.log("Generated data/home_books.json for fast homepage LCP!");

    // --- 4. Generate data/branches.json for dynamic navbar, homepage & filters ---
    const fsDir = path.join(PUBLIC_DIR, 'data');
    fs.mkdirSync(fsDir, { recursive: true });

    const priorityNames = ['civil', 'computer', 'mechanical', 'electrical', 'it'];
    function sortBranchesPriority(list) {
        return [...list].sort((a, b) => {
            const aLower = (a.name || '').toLowerCase();
            const bLower = (b.name || '').toLowerCase();
            const aPri = priorityNames.findIndex(p => p === 'it' ? /(^|\s)it($|\s)|information technology/.test(aLower) : aLower.includes(p));
            const bPri = priorityNames.findIndex(p => p === 'it' ? /(^|\s)it($|\s)|information technology/.test(bLower) : bLower.includes(p));
            const aScore = aPri >= 0 ? aPri : priorityNames.length;
            const bScore = bPri >= 0 ? bPri : priorityNames.length;
            if (aScore !== bScore) return aScore - bScore;
            return aLower.localeCompare(bLower);
        });
    }

    const branchesData = {
        config: db.config || {},
        domains: db.universities.flatMap(unv => getDomainList(unv).map(dom => {
            const domUrlPrefix = dom.urlPrefix || '';
            const domPrefix = domUrlPrefix ? `/${domUrlPrefix}` : '';
            const branches = sortBranchesPriority((dom.branches || []).map(branch => {
                const semesters = (branch.semesters || []).map(sem => ({
                    id: sem.id,
                    name: sem.name,
                    subjectCount: (sem.subjects || []).length
                }));
                return {
                    id: branch.id,
                    name: titleCase(branch.name),
                    shortName: branch.shortName || titleCase(branch.name),
                    urlPrefix: domUrlPrefix,
                    homepage: `${domPrefix}/${branch.id}homepage.html`,
                    semesters: semesters
                };
            }).filter(b => b.semesters.length > 0));
            return {
                id: dom.id,
                name: dom.name,
                urlPrefix: domUrlPrefix,
                branches: branches
            };
        })).filter(d => d.branches.length > 0),
        universities: (db.universities || []).map(unv => ({
            id: unv.id,
            name: unv.name,
            shortName: unv.shortName || '',
            domains: getDomainList(unv).map(dom => {
                const domUrlPrefix = dom.urlPrefix || '';
                const domPrefix = domUrlPrefix ? `/${domUrlPrefix}` : '';
                const branches = sortBranchesPriority((dom.branches || []).map(branch => {
                    const semesters = (branch.semesters || []).map(sem => ({
                        id: sem.id,
                        name: sem.name,
                        subjectCount: (sem.subjects || []).length
                    }));
                    return {
                        id: branch.id,
                        name: titleCase(branch.name),
                        shortName: branch.shortName || titleCase(branch.name),
                        urlPrefix: domUrlPrefix,
                        homepage: `${domPrefix}/${branch.id}homepage.html`,
                        semesters: semesters
                    };
                }).filter(b => b.semesters.length > 0))
                return {
                    id: dom.id,
                    name: dom.name,
                    urlPrefix: domUrlPrefix,
                    branches: branches
                };
            }).filter(d => d.branches.length > 0)
        })).filter(u => u.domains.length > 0)
    };

    // Generate domain landing pages (Diploma/BE/ME homepage links)
    branchesData.domains.forEach(dom => {
        const prefix = dom.urlPrefix ? `/${dom.urlPrefix}` : '';
        const landingPath = dom.urlPrefix ? path.join(PUBLIC_DIR, dom.urlPrefix, `${dom.id}homepage.html`) : path.join(PUBLIC_DIR, `${dom.id}homepage.html`);
        const landingRel = landingPath.replace(PUBLIC_DIR, '');
        const landingUrl = `${SITE_URL}${landingRel}`;
        // Some source domain names carry a stray " test" suffix; never show that
        // to readers or put it in metadata.
        const domName = String(dom.name || '').replace(/\s*\btest\b\s*/gi, ' ').replace(/\s+/g, ' ').trim();
        const title = `GTU ${domName} - All Branches, Semesters & Study Material | Khudkibook`;
        const headPrefix = dom.urlPrefix === 'BE' ? 'Bachelor of Engineering (BE)' : dom.urlPrefix === 'ME' ? 'Master of Engineering (ME)' : 'GTU Diploma';

        const branchCards = dom.branches.map(b => `
            <div class="dropdown-branch-item" style="background: var(--card-bg); border: 1px solid var(--border); border-radius: 14px; padding: 16px 18px; margin-bottom: 14px;">
                <a href="${b.homepage}" class="branch-title" style="font-size: 1.05rem; font-weight: 800; color: var(--accent); text-decoration: none; display: flex; align-items: center; gap: 8px;">
                    <i class="fas fa-graduation-cap"></i> ${b.name}
                </a>
                <div class="sem-quick-links" style="margin-top: 10px; display: flex; flex-wrap: wrap; gap: 8px;">
                    ${b.semesters.map(s => `<a href="${prefix}/${b.id}/${s.id}/index.html" style="font-size: 0.83rem; padding: 5px 12px; border-radius: 8px; background: rgba(59,130,246,0.08); color: var(--text); text-decoration: none;">${s.name.replace('sem','Sem ')}</a>`).join('')}
                </div>
            </div>
        `).join('');

        const content = `
            <div style="width: 100%; max-width: 1100px; margin-bottom: 40px;">
                <h2 class="kl789123" style="margin-bottom: 20px;"><i class="fas fa-university" style="color: var(--accent); margin-right: 8px;"></i> ${headPrefix} - All Branches</h2>
                <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 16px;">
                    ${branchCards}
                </div>
            </div>
        `;

        const landingBreadcrumbJson = {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            "itemListElement": [
                { "@type": "ListItem", "position": 1, "name": "Home", "item": `${SITE_URL}/index.html` },
                { "@type": "ListItem", "position": 2, "name": headPrefix, "item": landingUrl }
            ]
        };

        const page = template
            .replace(/{{TITLE}}/g, title)
            .replace(/{{KEYWORDS}}/g, `gtu ${domName.toLowerCase()}, gtu ${dom.urlPrefix.toLowerCase()} branches, gtu engineering books, gtu syllabus, gtu papers`)
            .replace(/{{DESCRIPTION}}/g, `Browse all ${domName} branches at Khudkibook. Free GTU textbooks, syllabus curricula, and previous year solved question papers for every branch & semester.`)
            .replace(/{{CANONICAL_URL}}/g, cleanUrl(landingUrl, SITE_URL))
            .replace(/{{OG_IMAGE}}/g, DEFAULT_COVER)
            .replace(/{{SCHEMA_JSON}}/g, `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "Organization", "name": "Khudkibook", "description": `GTU ${domName} study material`, "url": SITE_URL })}</script><script type="application/ld+json">${JSON.stringify(landingBreadcrumbJson)}</script>`)
            .replace(/{{PAGE_HEADER}}/g, headPrefix)
            .replace(/{{BREADCRUMBS}}/g, `<a class="nvi751" href="/index.html"><i class="fas fa-home"></i> Home</a><span class="nvsep729"> / </span><span id="atnvli953">${headPrefix}</span>`)
            .replace(/{{CONTENT}}/g, content)
            .replace(/{{SCRIPTS}}/g, "");

        fs.mkdirSync(path.dirname(landingPath), { recursive: true });
        fs.writeFileSync(landingPath, finish(page));
        console.log(`Generated Domain Landing: ${landingPath.replace(PUBLIC_DIR, '')}`);
    });

    fs.writeFileSync(path.join(fsDir, 'branches.json'), JSON.stringify(branchesData, null, 2));
    console.log("Generated data/branches.json with all branches for dynamic navigation!");

    // --- 5. Generate lightweight search-index.json for global site search ---
    const searchIndex = [];
    db.universities.forEach(unv => {
        const branches = getBranchList(unv);
        branches.forEach(branch => {
            const prefix = branch.urlPrefix ? `/${branch.urlPrefix}` : '';
            (branch.semesters || []).forEach(sem => {
                (sem.subjects || []).forEach(sub => {
                    if (!sub.name) return;
                    const subFile = sub.slug || sub.code || 'subject';
                    const [, color] = coverGradient(sub.name);
                    searchIndex.push({
                        name: sub.name,
                        code: sub.code || '',
                        branch: branch.shortName || branch.name,
                        sem: sem.name,
                        url: `${prefix}/${branch.id}/${sem.id}/${subFile}.html`,
                        color
                    });
                });
            });
        });
    });
    searchIndex.push({
      name: 'GTU Academic Calendar',
      code: '',
      branch: 'GTU Updates',
      sem: 'Term dates, exam schedule and results',
      url: '/academic-calendar',
      color: '#CD5D33'
    });
    const publishedCourseCodes = new Set();
    db.universities.forEach(unv => getBranchList(unv).forEach(branch =>
        (branch.semesters || []).forEach(sem => (sem.subjects || []).forEach(sub => {
            if (sub.code) publishedCourseCodes.add(String(sub.code));
        }))));
    let reviewedSolutionCount = 0;
    const papersRoot = path.join(ROOT_DIR, 'data', 'ai_papers');
    try {
      for (const code of fs.readdirSync(papersRoot)) {
        const codeDir = path.join(papersRoot, code);
        if (!fs.statSync(codeDir).isDirectory()) continue;
        for (const paperId of fs.readdirSync(codeDir)) {
          const sidecarPath = path.join(codeDir, paperId, 'paper.json');
          if (!fs.existsSync(sidecarPath)) continue;
          const sidecar = JSON.parse(fs.readFileSync(sidecarPath, 'utf-8'));
          if (publishedDomainIds && !publishedCourseCodes.has(String(code))) continue;
          if (sidecar.reviewed !== true) continue;
          reviewedSolutionCount++;
          searchIndex.push({
            name: `${sidecar.subject || code} — ${sidecar.label || paperId} (Solved)`,
            code: code,
            branch: 'Paper Solutions',
            sem: sidecar.year || '',
            url: `/papers/${code}/${paperId}`,
            color: '#CD5D33'
          });
        }
      }
    } catch (e) {
      console.warn('Could not index paper solutions for site search:', e.message);
    }
    if (reviewedSolutionCount) searchIndex.push({
      name: 'GTU Diploma Paper Solutions', code: '', branch: 'Paper Solutions',
      sem: 'Reviewed previous-year paper solutions', url: '/paper-solutions', color: '#CD5D33'
    });
    fs.writeFileSync(path.join(PUBLIC_DIR, 'search-index.json'), JSON.stringify(searchIndex));
    console.log(`Generated search-index.json with ${searchIndex.length} entries for site search!`);

    console.log("Site generation complete!");
}

generateSite();
