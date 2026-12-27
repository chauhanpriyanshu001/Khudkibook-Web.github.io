/**
 * Accuracy-focused AI model-solution generator for a real GTU question paper.
 *
 * Usage:
 *   node scripts/ai_book/generate_solution.js --code 3316301 --paper <paperId>
 *   node scripts/ai_book/generate_solution.js --code 3316301 --paper <paperId> --questions 1,2A --force
 *
 * Reads:  data/ai_papers/<code>/<paperId>/paperdef.json   (editable questions)
 * Writes: data/ai_papers/<code>/<paperId>/solution-<id>.md
 *         data/ai_papers/<code>/<paperId>/solutions.md
 *         data/ai_papers/<code>/<paperId>/solution-state.json
 */

const fs = require('fs');
const path = require('path');
const { callOllama } = require('./ollama_gen');
const { callOpenCode } = require('./opencode_client');
const { cleanLatexMath } = require('./tex_fix');
const { analyzeMermaid, repairMarkdown } = require('./mermaid_fix');
const { subjectMeta } = require('./parse_paper');

const ROOT = path.join(__dirname, '..', '..');
const DATA_ROOT = path.join(ROOT, 'data', 'ai_papers');
const SYLLABUS_CONTENT = path.join(ROOT, 'data', 'syllabus_content.json');
const MODEL = process.env.OLLAMA_MODEL || 'qwen2.5:7b';
const MAX_TOKENS_CAP = Math.max(256, parseInt(process.env.PAPER_SOLUTION_MAX_TOKENS || '4096', 10) || 4096);
const OPENCODE_MODEL = process.env.OPENCODE_MODEL || '';
const PROMPT_VERSION = 'paper-solution-v5-2026-12-13-mcq-short-answers';
const GUJARATI_TEST = /[\u0A80-\u0AFF]/;
const GUJARATI_G = /[\u0A80-\u0AFF]+/g;

function makeSolutionSystem() {
  return `You are a senior Gujarat Technological University (GTU) examiner writing the OFFICIAL MODEL SOLUTION for a previous-year examination paper.
Your single goal is a correct, complete, mark-scored answer to the exact question printed below.

ACCURACY RULES (highest priority):
- Answer ONLY what is asked. Do not add unrelated theory and do not omit any item/sub-question printed in the question.
- Respect the marks. Use the stated marks to size the answer:
  * 1-2 marks: direct answer or exact definition plus at most one key point.
  * 3 marks: exactly three short points, or three very short definitions.
  * 4 marks: exactly four short points, or a short table with at least three rows.
  * 7 marks: short definition + six clear points, or two headings with three points each.
  * 8+ marks: full step-by-step solution with given data, formula, substitution and conclusion.
- Use SIMPLE ENGLISH suitable for a first-year diploma student: short sentences, common words, one idea per point. Avoid long noun phrases, Latin words and heavy academic wording unless the exact technical term is required.
- If the question is an OR choice, solve the printed alternative fully and label it clearly as OR. If the paper shows both alternatives, solve BOTH and label them (1) and (2).
- If the question says "seven out of ten", "three out of four" etc., solve EVERY printed item; the reader will choose.
- For numerical problems write: Given → Formula → Substitution → Calculation → Final answer with correct units. Show the working; never jump to the result.
- For "Define" give the standard definition first, then one short example if useful.
- For "Explain / Describe / Discuss" use numbered points with a bold lead-in phrase per point.
- For "Differentiate / Compare" use a Markdown table with at least three comparison rows.
- For multiple-choice questions (options printed as A., B., C., D. or (A),(B),(C),(D)): choose exactly ONE option. Begin with "**Answer:**" then the chosen option letter and its full text, e.g. "**Answer:** **B. Large scale drawing** — one short reason." Then give one short reason sentence. Do not list the other options and do not add long theory.
- For grammar/blank-filling questions: give the answer for each numbered item on its own line, e.g. "1. ... → **answer** (reason)."
- For essay/report/letter questions: give a complete, correctly formatted answer with all essential parts/headings.
- Never invent data the question did not supply. If a value is genuinely missing, state the assumption in one short line and then solve.
- If PDF extraction left the wording unclear, answer the most likely intended question and begin with one line: "Assumption: ...".
- The paper is bilingual but the English version is authentic. Write the ENTIRE answer in ENGLISH only. Never use Gujarati script, even if the question text contains Gujarati.
- Do NOT mention being an AI, and do NOT add a preamble, greeting, summary of the paper, or any text after the answer.

FORMATTING RULES:
- Start directly with "**Answer:**" and then the solution. Use ### only for genuine sub-parts.
- Plain readable text/math only — no LaTeX, no \\( ... \\), no $...$, no \\times. Use unicode where helpful (e.g. ×, ÷, °, ≈, π).
- Use Markdown tables, bold key terms and short paragraphs. Keep lines reasonably short.
- Draw a Mermaid diagram ONLY when the question explicitly asks for a diagram/flowchart, or a diagram is essential to the answer. Put a one-line italic caption after any diagram.
    - Do not repeat the question text in your answer.`;
}

function readJsonSafe(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return fallback; }
}

function readSnippet(file, maxChars) {
  try { return fs.readFileSync(file, 'utf8').replace(/\s+/g, ' ').trim().slice(0, maxChars); } catch (_) { return ''; }
}

function wordTokens(text) {
  return String(text || '').toLowerCase().match(/[a-z][a-z-]{3,}/g) || [];
}

const OPTION_MARK_RE = /(?:^|[\s;])(?:\([A-Da-d]\)|[A-Da-d][).])\s+\S/g;

// Objective / short-answer papers legitimately produce one-line answers, so
// length checks must not treat them like full 4-7 mark theory questions.
function questionKind(q) {
  const text = String((q && q.text) || '');
  if (/choose the correct option|select the correct option|tick the correct option|multiple choice questions?/i.test(text)) return 'mcq';
  if ((text.match(OPTION_MARK_RE) || []).length >= 3) return 'mcq';
  const marks = Number(q && q.marks);
  if (Number.isFinite(marks) && marks >= 3) return 'long';
  if (/^\s*(?:define|list|state|name|give|write short note|fill in the blank|true or false|match the following|expand|abbreviate|one word)/i.test(text)) return 'short';
  return 'long';
}

function hasOptionMark(text) {
  const t = String(text || '');
  return /(?:\([A-Da-d]\)|\b[A-D][.)])/.test(t) || /\boption\s+[A-D]\b/i.test(t);
}

function joinItems(items, max) {
  return (items || []).map(x => String(x).replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, max).join('; ');
}

function subjectContext(code, def, q) {
  const syllabus = readJsonSafe(SYLLABUS_CONTENT, {})[String(code)] || {};
  const meta = subjectMeta(code);
  const units = Array.isArray(syllabus.units) ? syllabus.units : [];
  const qWords = new Set(wordTokens(q.text));
  const ranked = units.map((u, i) => {
    const hay = wordTokens([u.title, ...(u.topics || []), ...(u.uos || [])].join(' '));
    return { u, i, score: hay.reduce((n, w) => n + (qWords.has(w) ? 1 : 0), 0) };
  }).sort((a, b) => b.score - a.score || a.i - b.i).slice(0, 3);
  const chosen = ranked.length ? ranked.map(x => x.u) : units.slice(0, 3);
  const chosenNums = new Set(chosen.map(u => u.n));
  const lines = [];

  lines.push(`Subject: ${def.subject || meta.subject} (${code}). Branch/semester: ${def.branchLabel || meta.branchLabel}.`);
  lines.push(`Official syllabus: ${syllabus.syllabusUrl || def.syllabusUrl || 'not available'}.`);
  if (units.length) {
    lines.push('Use these syllabus units and learning outcomes as the authoritative academic scope:');
    for (const u of chosen) {
      lines.push(`Unit ${u.n} — ${u.title || 'Untitled'}`);
      const topics = joinItems(u.topics, 8);
      const outcomes = joinItems(u.uos, 6);
      if (topics) lines.push(`  Topics: ${topics}`);
      if (outcomes) lines.push(`  Learning outcomes: ${outcomes}`);
    }
    const others = units.filter(u => !chosenNums.has(u.n)).map(u => `${u.n}. ${u.title || 'Untitled'}`);
    if (others.length) lines.push(`Other syllabus units: ${others.join(' | ')}`);
  }

  const bookDirs = [
    path.join(ROOT, 'data', 'ai_books', String(code)),
    path.join(ROOT, 'data', 'ai_books', String(def.slug || meta.slug || code))
  ];
  for (const dir of bookDirs) {
    if (!fs.existsSync(dir)) continue;
    const syllabusNotes = readSnippet(path.join(dir, 'syllabus.txt'), 1800);
    if (syllabusNotes) lines.push(`Syllabus notes from study material: ${syllabusNotes}`);
    for (const u of chosen) {
      const notes = readSnippet(path.join(dir, `unit-${u.n}.md`), 2200);
      if (notes) lines.push(`Study-material notes for unit ${u.n}: ${notes}`);
    }
    break;
  }

  return lines.join('\n').slice(0, 9000);
}

function userPrompt(def, q, context) {
  const marks = q.marks ? `${q.marks} marks` : 'marks not printed — write a concise complete answer';
  const tags = (q.tags || []).length ? `\nBloom/CO tags from paper: ${q.tags.join(', ')}` : '';
  return `Subject: ${def.subject} (${def.code}) — ${def.label || 'GTU exam paper'} ${def.year || ''}.
Question to solve: Q${q.id}
Marks awarded: ${marks}${tags}

SUBJECT / SYLLABUS CONTEXT (authoritative scope — use it to choose correct terminology, definitions, methods and depth; do not add unrelated content):
---
${context || '(no additional subject context available)'}
---

Exact question text from the paper (solve all printed items):
---
${q.text}
---

Write the model solution now. Follow every accuracy and formatting rule; match the marks exactly; do not restate the question. Answer in ENGLISH only — no Gujarati script.`;
}

function delay(ms) { return new Promise(r => setTimeout(r, ms)); }

// Final safety net: never publish Gujarati script in an English model answer.
function englishOnlyAnswer(md) {
  return String(md || '').split('\n').map(line => {
    const gujarati = (line.match(GUJARATI_G) || []).join('').length;
    if (gujarati > line.length * 0.25) return '';
    return line.replace(GUJARATI_G, ' ');
  }).filter(line => line.trim()).join('\n').replace(/[ \t]{2,}/g, ' ').trim();
}

// Collapse repeated "Answer:" prefixes/headings the model sometimes stacks.
function normalizeAnswerHeading(md) {
  let s = String(md || '').trim();
  for (let i = 0; i < 5; i++) {
    const next = s.replace(/^(?:\s|\n)*(?:\*\*Answer:\*\*|###+\s*Answer:?|Answer:)\s*/i, '');
    if (next === s) break;
    s = next.trim();
  }
  return s;
}

function parseArgs() {
  const a = process.argv.slice(2);
  const o = { force: false };
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--code') o.code = a[++i];
    else if (a[i] === '--paper') o.paper = a[++i];
    else if (a[i] === '--questions') o.questions = String(a[++i]).split(',').map(s => s.trim()).filter(Boolean);
    else if (a[i] === '--force') o.force = true;
    else if (a[i] === '--dry-run') o.dry = true;
  }
  return o;
}

async function generateOne(def, q, dir, system, state, force) {
  const key = `q:${q.id}`;
  const versionKey = `${key}:promptVersion`;
  const file = path.join(dir, `solution-${q.id}.md`);
  if (!force && state[versionKey] === PROMPT_VERSION && state[key] && fs.existsSync(file)) {
    console.log(`  [cached] Q${q.id}`);
    return fs.readFileSync(file, 'utf8');
  }
  const user = userPrompt(def, q, subjectContext(String(def.code || ''), def, q));
  const kind = questionKind(q);
  const marks = q.marks || (kind === 'mcq' ? 1 : 4);
  const maxTokens = kind === 'mcq'
    ? Math.min(MAX_TOKENS_CAP, 512)
    : Math.min(MAX_TOKENS_CAP, Math.max(900, 500 + marks * 200));
  const kindLabel = kind === 'mcq' ? ' (MCQ)' : kind === 'short' ? ' (short answer)' : '';
  console.log(`\n[Q${q.id}] ${marks} marks${kindLabel} · ${q.text.slice(0, 90)}…`);
  console.log(`    generating with ${OPENCODE_MODEL || MODEL} (max ${maxTokens} tokens)`);

  let text = OPENCODE_MODEL
    ? await callOpenCode(OPENCODE_MODEL, system, user)
    : await callOllama(user, { system, maxTokens, temperature: 0.25, retries: 3 });

  const minChars = kind === 'mcq' ? 4 : kind === 'short' ? 30 : 60 + marks * 12;
  const bad = (s) => {
    const t = String(s || '').trim();
    if (t.length < minChars) return true;
    if (GUJARATI_TEST.test(t)) return true;
    if (/\b(?:as an ai|i cannot|unable to answer|i don't know)\b/i.test(t)) return true;
    if (kind === 'mcq' && !hasOptionMark(t)) return true;
    return false;
  };
  if (GUJARATI_TEST.test(text || '')) console.log('   ! Gujarati detected — retrying in English only');
  if (bad(text)) {
    console.log(`   ! answer too short/uncertain (${(text || '').trim().length} chars, need ≥${minChars}) — retrying strictly`);
    const strict = kind === 'mcq'
      ? user + `\n\nIMPORTANT: answer this multiple-choice question with EXACTLY ONE option in this form: "**Answer:** **<letter>. <option text>** — one short reason." English only. Do not list other options.`
      : user + `\n\nIMPORTANT: your previous answer was too short, evasive, or used Gujarati script. Produce the COMPLETE solution for every printed item now, with all required steps, in ENGLISH ONLY. Do not apologise and do not explain why.`;
    let retry = OPENCODE_MODEL
      ? await callOpenCode(OPENCODE_MODEL, system, strict)
      : await callOllama(strict, { system, maxTokens, temperature: 0.15, retries: 2 });
    if (!bad(retry)) text = retry;
    else console.log('   ! retry still weak — keeping best available answer for admin review');
  }

  if (process.env.PAPER_SOLUTION_VERIFY === '1') {
    const verify = user + `\n\nHere is your draft solution:\n---\n${text}\n---\n` +
      `Audit it strictly against the question: every printed item answered? correct facts/units/steps? no invented data? ` +
      `If it is fully correct and complete, reply with exactly OK. Otherwise return the complete corrected solution starting with **Answer:**.`;
    try {
      const reviewed = OPENCODE_MODEL
        ? await callOpenCode(OPENCODE_MODEL, system, verify)
        : await callOllama(verify, { system, maxTokens, temperature: 0.1, retries: 2 });
      if (!/^OK[.\s]*$/i.test(reviewed.trim())) {
        text = reviewed.trim();
        console.log('   ✓ second-pass audit applied corrections');
      } else console.log('   ✓ second-pass audit: no changes needed');
    } catch (e) { console.log('   ! audit failed, keeping first answer: ' + e.message); }
  }

  text = englishOnlyAnswer(text);
  text = cleanLatexMath(text || '').trim();
  text = normalizeAnswerHeading(text);
  const check = analyzeMermaid(text);
  if (check.count && check.blocks.some(b => !b.ok)) {
    console.log('   ! repaired malformed Mermaid in this answer');
    text = repairMarkdown(text).md;
  }
  if (!/^\*\*Answer:/i.test(text)) text = `**Answer:**\n${text}`;

  fs.writeFileSync(file, text);
  state[key] = new Date().toISOString();
  state[`${key}:file`] = file;
  state[versionKey] = PROMPT_VERSION;
  state.promptVersion = PROMPT_VERSION;
  fs.writeFileSync(path.join(dir, 'solution-state.json'), JSON.stringify(state, null, 2));
  console.log(`   ✓ Q${q.id} -> ${text.trim().length} chars`);
  await delay(1200);
  return text;
}

async function main() {
  const o = parseArgs();
  if (!o.code || !o.paper) {
    console.error('Usage: node scripts/ai_book/generate_solution.js --code <code> --paper <paperId> [--questions 1,2A] [--force]');
    process.exit(1);
  }
  const code = String(o.code);
  const dir = path.join(DATA_ROOT, code, String(o.paper));
  const defPath = path.join(dir, 'paperdef.json');
  if (!fs.existsSync(defPath)) {
    console.error(`✗ Missing ${defPath} — run parse_paper.js first`);
    process.exit(1);
  }
  const def = JSON.parse(fs.readFileSync(defPath, 'utf8'));
  const statePath = path.join(dir, 'solution-state.json');
  const state = fs.existsSync(statePath) ? JSON.parse(fs.readFileSync(statePath, 'utf8')) : {};
  const system = makeSolutionSystem();
  const all = def.questions || [];
  const queue = o.questions && o.questions.length ? all.filter(q => o.questions.includes(q.id)) : all;
  if (!queue.length) { console.error('No matching questions in paperdef.json'); process.exit(1); }
  console.log(`\n=== Solving ${def.subject} · ${def.label} ${def.year} (${queue.length}/${all.length} questions, ${OPENCODE_MODEL || MODEL}) ===`);

  const answers = new Map();
  for (const q of queue) answers.set(q.id, await generateOne(def, q, dir, system, state, !!o.force));

  const assembled = all.map(q => {
    const ans = answers.get(q.id);
    if (ans) return `## Question ${q.id} (${q.marks || '?'} marks)\n\n${ans}`;
    const old = path.join(dir, `solution-${q.id}.md`);
    return fs.existsSync(old) ? `## Question ${q.id} (${q.marks || '?'} marks)\n\n${fs.readFileSync(old, 'utf8')}` : '';
  }).filter(Boolean).join('\n\n---\n\n');
  fs.writeFileSync(path.join(dir, 'solutions.md'), assembled);
  console.log(`\n✓ Solutions written for ${code}/${o.paper} (${assembled.length} chars)`);
  return { dir, def };
}

if (require.main === module) {
  main().catch(e => { console.error('[FATAL]', e.message); process.exit(1); });
}

module.exports = { main, makeSolutionSystem, userPrompt, subjectContext, questionKind, PROMPT_VERSION };
