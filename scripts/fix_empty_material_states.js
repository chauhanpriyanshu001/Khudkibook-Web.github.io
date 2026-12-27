#!/usr/bin/env node
/**
 * Standardize missing textbook labels and actions across generated subject pages.
 *
 * Usage: node scripts/fix_empty_material_states.js [--dry]
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { renderMissingBookActions, rewriteUnavailableBookUi } = require('./lib/material_availability');

const ROOT_DIR = process.env.KB_ROOT || path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const DRY = process.argv.includes('--dry');
const SKIP_DIRS = new Set(['templates', 'data', 'assets', 'icons']);

function walk(dir, out = []) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const abs = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            if (!SKIP_DIRS.has(entry.name)) walk(abs, out);
        } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.html')) {
            out.push(abs);
        }
    }
    return out;
}

const emptyState = /<div style="text-align:center; padding:30px 15px;">[\s\S]*?<h4[^>]*>(English Book|Papers?) Coming Soon<\/h4>[\s\S]*?Follow on Instagram for Updates\s*<\/a>\s*<\/div>/gi;
const stats = { scanned: 0, updated: 0, bookStates: 0, paperStates: 0, labels: 0, instagramLinks: 0 };

for (const file of walk(PUBLIC_DIR)) {
    const before = fs.readFileSync(file, 'utf8');
    if (!/class="materials-section"/i.test(before) || !/id=["']modal-book["']/i.test(before)) continue;
    stats.scanned++;

    let after = before.replace(emptyState, (_match, label) => {
        const isPaper = /^papers?$/i.test(label);
        if (isPaper) stats.paperStates++;
        else stats.bookStates++;
        const heading = isPaper
            ? 'No verified question papers are listed yet'
            : 'No verified English textbook is available yet';
        const message = isPaper
            ? 'Check the official GTU question-paper archive for newly published papers. The course syllabus and any available study guide remain linked on this page.'
            : 'Use the course syllabus and available previous-year papers on this page to plan revision. You can also request a verified textbook link from the Khudkibook team.';
        const action = isPaper
            ? '<a href="https://www.gtu.ac.in/student-corner/examination/question-paper-repository" target="_blank" rel="noopener noreferrer">Open GTU question-paper archive</a>'
            : renderMissingBookActions();
        return `<div style="text-align:center; padding:30px 15px;">
                            <i class="fas ${isPaper ? 'fa-file-alt' : 'fa-book'}" style="font-size:2.2rem; color:var(--accent); opacity:0.8; margin-bottom:12px; display:block;"></i>
                            <h4 style="margin:0 0 8px; color:var(--text); font-size:1.1rem;">${heading}</h4>
                            <p style="color:var(--text-muted); font-size:0.9rem; margin:0 0 18px;">${message}</p>
                            ${action}
                        </div>`;
    });

    const availability = rewriteUnavailableBookUi(after);
    after = availability.html;
    stats.labels += availability.changes.labels;
    stats.bookStates += availability.changes.headings;
    stats.instagramLinks += availability.changes.instagram;

    if (after === before) continue;

    if (!DRY) fs.writeFileSync(file, after);
    stats.updated++;
}

console.log(`${DRY ? '[dry] ' : ''}updated ${stats.updated} course pages from ${stats.scanned} candidates`);
console.log(`  textbook empty states : ${stats.bookStates}`);
console.log(`  question paper states : ${stats.paperStates}`);
console.log(`  resource button labels: ${stats.labels}`);
console.log(`  Instagram actions added: ${stats.instagramLinks}`);
