/**
 * Render a data-derived study guide for a subject page.
 *
 * Unlike scripts/lib/subject_editorial.js (hand-written, reviewed copy), this
 * block is compiled from facts the site already holds for the code:
 *
 *   - the official GTU syllabus cache (units, topics, lecture hours),
 *   - the previous-year paper links rendered into the page,
 *   - the credits / semester / branch badges.
 *
 * Nothing is invented. The guide reorganises that data into a revision
 * checklist and a preparation plan so a syllabus-only page gives students
 * something to act on, not just a dump of unit text. It is deliberately a
 * different marker from `kb-subject-editorial` so the indexing policy can treat
 * "compiled from data" separately from "reviewed by an editor".
 */

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.join(__dirname, '..', '..');
const SYLLABUS_FILE = path.join(ROOT_DIR, 'data', 'syllabus_content.json');

let cache = null;

function loadSyllabus() {
    if (cache) return cache;
    try {
        cache = JSON.parse(fs.readFileSync(SYLLABUS_FILE, 'utf8'));
    } catch (e) {
        cache = {};
    }
    return cache;
}

function esc(s) {
    return String(s == null ? '' : s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function usableTopic(t) {
    const words = String(t || '').split(/\s+/).filter(Boolean);
    if (words.length < 2) return false;
    return words.filter((w) => /[a-z]{2}/i.test(w)).length >= 2;
}

/**
 * Syllabus titles are extracted from PDFs and can carry page furniture
 * ("GUJARAT TECHNOLOGICAL UNIVERSITY ... Subject Code ... Page 2") or a whole
 * paragraph. Keep the readable start and drop the noise.
 */
function cleanTitle(raw) {
    let t = String(raw || '').replace(/\s+/g, ' ').trim();
    t = t.replace(/\s*(?:GUJARAT TECHNOLOGICAL UNIVERSITY|Subject Code\s*:|Course Code\s*:|https?:\/\/|Page\s+\d+).*$/i, '').trim();
    // Unit titles frequently carry the exam objective on the same line,
    // e.g. "Documentation and Presentation tools 2a) Write steps for ..." or
    // "Network Theorems 1a Define the various ...". Only cut when there is a
    // real title before the numbering and a full objective clause after it.
    const objRe = /\s+\d+[a-z]?[).]?\s+((?:Define|Explain|Describe|Discuss|State|List|Write|Compare|Differentiate|Calculate|Draw|Illustrate|Identify|Demonstrate|Derive|Justify|Classify|Design|Develop|Apply|Analyse|Analyze|Give|Show|Name|Enlist)\b[\s\S]*)$/i;
    const cut = objRe.exec(t);
    if (cut && cut.index >= 8 && cut[1].length >= 20) t = t.slice(0, cut.index).trim();
    t = t.replace(/^[\s\-–—:.,;]+/, '').replace(/[\s\-–—:.,;]+$/, '').trim();
    if (t.length > 110) {
        t = t.slice(0, 107).replace(/[\s,;:.\-–—]+$/, '') + '…';
    }
    return t;
}

function cleanName(raw) {
    let t = String(raw || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    t = t.replace(/\s*Syllabus\s*[—-].*$/i, '').trim();
    return t;
}

function parseFacts(html) {
    const name = cleanName(
        (/ "@type"\s*:\s*"Course"[\s\S]*?"name"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(html) || [])[1]
        || (/<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html) || [])[1]
        || ''
    );

    const badges = [];
    const re = /<span class="badge[^"]*">([^<]+)<\/span>/gi;
    let m;
    while ((m = re.exec(html))) badges.push(m[1].replace(/\s+/g, ' ').trim());

    let credits = '';
    let semester = '';
    let branch = '';
    for (const b of badges) {
        const cm = /^Credits?\s*:\s*(.+)$/i.exec(b);
        if (cm) { credits = cm[1].trim(); continue; }
        const sm = /^Semester\s+(.+)$/i.exec(b);
        if (sm) { semester = sm[1].trim(); continue; }
        if (!/^Code\s*:/i.test(b)) branch = b;
    }

    const eff = /applies from the <strong>([^<]+)<\/strong> intake/i.exec(html);

    return { name, credits, semester, branch, effectiveFrom: eff ? eff[1].trim() : '' };
}

/** Exam sessions linked in the papers modal, e.g. "Summer 2025 Exam Paper". */
function parsePapers(html) {
    const labels = [];
    const seen = new Set();
    const re = /<a\b[^>]*>([\s\S]*?)<\/a>/gi;
    let m;
    while ((m = re.exec(html))) {
        if (/href=["'][^"']*\/papers\//i.test(m[0])) continue;
        const text = m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        if (!/Exam Paper|Question Paper/i.test(text)) continue;
        if (/Coming Soon/i.test(text)) continue;
        if (seen.has(text)) continue;
        seen.add(text);
        labels.push(text);
    }
    // The generator emits the solutions modal only for editor-reviewed answers.
    const solved = /id="modal-solutions"/i.test(html);
    return { labels, solved };
}

function unitsFor(code) {
    const entry = loadSyllabus()[String(code || '').trim()];
    if (!entry || !Array.isArray(entry.units)) return [];
    return entry.units
        .map((u) => ({
            n: u.n || '',
            title: cleanTitle(u.title),
            topics: (u.topics || []).filter(usableTopic).length,
            hours: Number(u.hours) > 0 ? Number(u.hours) : null
        }))
        .filter((u) => u.title || u.topics);
}

function stripSubjectGuide(html) {
    if (!html) return html;
    return html.replace(/<section class="kb-subject-guide"[\s\S]*?<\/section>\s*/i, '');
}

function joinList(items) {
    if (items.length <= 1) return items.join('');
    if (items.length === 2) return `${items[0]} and ${items[1]}`;
    return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/**
 * @param {string} code GTU course code
 * @param {string} html the current page (to read facts/papers)
 * @returns {string} the guide section, or '' when there is nothing to compile
 */
function renderSubjectGuide(code, html) {
    const units = unitsFor(code);
    const papers = parsePapers(html || '');
    if (!units.length && !papers.labels.length) return '';

    const facts = parseFacts(html || '');
    const name = facts.name || 'this subject';
    const totalTopics = units.reduce((n, u) => n + u.topics, 0);
    const totalHours = units.reduce((n, u) => n + (u.hours || 0), 0);
    const hoursUnits = units.filter((u) => u.hours).length;
    const place = [facts.branch, facts.semester ? `Semester ${facts.semester}` : ''].filter(Boolean).join(' · ');

    const leadBits = [];
    if (units.length) {
        leadBits.push(`${units.length} unit${units.length === 1 ? '' : 's'}`);
        if (totalTopics) leadBits.push(`${totalTopics} listed topic${totalTopics === 1 ? '' : 's'}`);
        if (totalHours) leadBits.push(`${totalHours} lecture hours`);
    }
    if (papers.labels.length) leadBits.push(`${papers.labels.length} previous-year paper${papers.labels.length === 1 ? '' : 's'}`);

    const source = units.length
        ? `the official GTU syllabus for code ${esc(code)}${papers.labels.length ? ' and the question papers linked on this page' : ''}`
        : `the question papers linked on this page for code ${esc(code)}`;
    const lead = `This page organises the ${leadBits.length ? joinList(leadBits) : 'available material'} published for <strong>${esc(name)}</strong>${place ? ` (${esc(place)})` : ''} into a revision checklist. Course facts, unit titles and paper labels come from ${source}; the preparation suggestions are general Khudkibook guidance.`;

    const factsRow = `
                <dl class="kb-subject-guide-facts">
                    <div><dt>Course code</dt><dd>${esc(code)}</dd></div>
                    ${facts.semester ? `<div><dt>Semester</dt><dd>${esc(facts.semester)}</dd></div>` : ''}
                    ${facts.branch ? `<div><dt>Branch</dt><dd>${esc(facts.branch)}</dd></div>` : ''}
                    ${facts.credits ? `<div><dt>Credits</dt><dd>${esc(facts.credits)}</dd></div>` : ''}
                    ${units.length ? `<div><dt>Units</dt><dd>${units.length}</dd></div>` : ''}
                    ${totalTopics ? `<div><dt>Listed topics</dt><dd>${totalTopics}</dd></div>` : ''}
                    ${totalHours ? `<div><dt>Lecture hours</dt><dd>${totalHours}${hoursUnits < units.length ? '*' : ''}</dd></div>` : ''}
                    ${papers.labels.length ? `<div><dt>Papers linked</dt><dd>${papers.labels.length}</dd></div>` : ''}
                </dl>${totalHours && hoursUnits < units.length ? `\n                <p class="kb-subject-guide-aside">* Lecture hours are published for ${hoursUnits} of ${units.length} units in the syllabus; the total covers only those units.</p>` : ''}`;

    let checklist = '';
    if (units.length) {
        const byTopics = [...units].filter((u) => u.topics).sort((a, b) => b.topics - a.topics);
        const biggest = byTopics.slice(0, 2);
        const biggestNote = biggest.length
            ? `<p>${biggest.length === 1 ? 'The heaviest unit is' : 'The two heaviest units are'} ${joinList(biggest.map((u) => `<strong>Unit ${esc(u.n)}</strong>${u.title ? ` (${esc(u.title)})` : ''} with ${u.topics} topic${u.topics === 1 ? '' : 's'}`))}. Give ${biggest.length === 1 ? 'it' : 'them'} the first revision slot while you still have the most energy.</p>`
            : '';

        checklist = `
                <h3>Revision checklist</h3>
                <p>Work down this list and tick a unit only when you can explain its topics without opening the book. The topic count shows how much reading each unit carries.</p>
                ${biggestNote}
                <ol class="kb-subject-guide-units">
                    ${units.map((u) => `<li><strong>${u.n ? `Unit ${esc(u.n)}` : 'Unit'}:</strong> ${esc(u.title || 'See the official syllabus PDF for this unit')}${u.topics ? ` <span class="kb-subject-guide-meta">(${u.topics} topic${u.topics === 1 ? '' : 's'}${u.hours ? `, ${u.hours} hours` : ''})</span>` : u.hours ? ` <span class="kb-subject-guide-meta">(${u.hours} hours)</span>` : ''}</li>`).join('\n                    ')}
                </ol>`;
    }

    let paperBlock = '';
    if (papers.labels.length) {
        const recent = papers.labels.slice(0, 3);
        paperBlock = `
                <h3>Practice with the previous-year papers</h3>
                <p>This page links ${papers.labels.length} paper${papers.labels.length === 1 ? '' : 's'}${recent.length ? `, starting with ${esc(joinList(recent))}` : ''}. Attempt the most recent paper using its printed duration and marking guidance. Review mistakes against the syllabus, then use older linked papers to practise weaker topics.${papers.solved ? ' An editor-reviewed solution is linked on this page for checking your working.' : ''}</p>`;
    } else {
        paperBlock = `
                <h3>Practice with the previous-year papers</h3>
                <p>No paper is linked for this code yet. Check the official GTU question-paper archive as each exam season is published, and start with the most recent paper once it appears — it shows the current marking style better than an older one.</p>`;
    }

    const planSteps = [];
    planSteps.push(units.length
        ? 'Open the official syllabus PDF linked above once and read only the unit titles and topic lines, so you know exactly what is in scope and what is not.'
        : 'Open the official syllabus PDF linked above so you know exactly which units are in scope before you start practising papers.');
    if (units.length) {
        planSteps.push(`Build a one-page summary for each of the ${units.length} units, listing every topic you must be able to define, derive or apply.`);
        planSteps.push('Revise in the order of the checklist above, starting with the heaviest units and leaving the shortest unit for the final pass.');
    }
    if (papers.labels.length) {
        planSteps.push('Attempt the latest linked paper in one sitting, follow the duration stated on that paper, and list every topic that cost you marks.');
        planSteps.push(`Use the remaining ${Math.max(papers.labels.length - 1, 0)} paper${papers.labels.length - 1 === 1 ? '' : 's'} for timed practice, and re-read the matching syllabus topics after each attempt.`);
    } else {
        planSteps.push('Write your own short-answer questions from the topic list and answer them without notes before the exam.');
    }

    return `<section class="kb-subject-guide" data-subject-code="${esc(code)}">
            <div class="kb-subject-guide-inner">
                <h2>How to study ${esc(name)} (${esc(code)})</h2>
                <p class="kb-subject-guide-lead">${lead}</p>
                ${factsRow}
                ${checklist}
                ${paperBlock}
                <h3>Preparation plan</h3>
                <ol class="kb-subject-guide-plan">
                    ${planSteps.map((s) => `<li>${esc(s)}</li>`).join('\n                    ')}
                </ol>
                <p class="kb-subject-guide-note">The course details and linked paper labels are compiled from GTU material for code ${esc(code)}. Revision suggestions are general guidance, not official GTU instructions. Check the linked PDFs for current syllabus wording and exam details.</p>
            </div>
        </section>

        `;
}

module.exports = {
    renderSubjectGuide,
    stripSubjectGuide,
    parsePapers,
    parseFacts,
    unitsFor
};
