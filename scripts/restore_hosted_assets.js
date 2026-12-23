#!/usr/bin/env node
/**
 * CI helper: before a repo-checkout deploy, copy the generated paper solution
 * files (gitignored locally) back from the live site so the deploy includes
 * them instead of wiping them from Firebase Hosting.
 *
 * Usage: node scripts/restore_hosted_assets.js [--base https://khudkibook.in]
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const args = process.argv.slice(2);
let base = process.env.KHUDKIBOOK_SITE_URL || 'https://khudkibook.in';
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--base') base = args[++i];
}
base = String(base).replace(/\/$/, '');

async function fetchText(url) {
  const res = await fetch(url, { headers: { 'Cache-Control': 'no-cache' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

async function fetchBuffer(url) {
  const res = await fetch(url, { headers: { 'Cache-Control': 'no-cache' } });
  if (!res.ok) return null;
  return Buffer.from(await res.arrayBuffer());
}

async function mapLimit(items, limit, fn) {
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
}

async function main() {
  const stamp = Date.now();
  const indexHtml = await fetchText(`${base}/paper-solutions?restore=${stamp}`);
  const htmlCount = (indexHtml.match(/class="card"/g) || []).length;
  console.log(`Hosted paper solutions listed: ${htmlCount}`);
  if (!htmlCount) throw new Error('Live paper-solutions page listed 0 papers — refusing to overwrite local assets');

  const indexOut = path.join(ROOT, 'public', 'paper-solutions.html');
  fs.writeFileSync(indexOut, indexHtml);

  const htmlLinks = new Set();
  const pdfLinks = new Set();
  for (const m of indexHtml.matchAll(/href="(\/papers\/[^"#?]+)"/g)) {
    const href = m[1];
    if (/\.pdf$/i.test(href)) pdfLinks.add(href);
    else htmlLinks.add(href);
  }
  // Every HTML card may also have a matching PDF even if the button was omitted.
  for (const href of htmlLinks) pdfLinks.add(`${href}.pdf`);

  let htmlSaved = 0;
  let pdfSaved = 0;
  const jobs = [];
  for (const href of htmlLinks) {
    jobs.push({ href: `${href}?restore=${stamp}`, rel: `${href}.html`, kind: 'html' });
  }
  for (const href of pdfLinks) {
    jobs.push({ href: `${href}?restore=${stamp}`, rel: href, kind: 'pdf' });
  }

  await mapLimit(jobs, 10, async (job) => {
    const buf = await fetchBuffer(base + job.href);
    if (!buf) return;
    const rel = job.rel.replace(/^\/+/, '');
    const out = path.join(ROOT, 'public', rel);
    if (path.relative(path.join(ROOT, 'public'), out).startsWith('..')) return;
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, buf);
    if (job.kind === 'html') htmlSaved++;
    else pdfSaved++;
  });

  console.log(`Restored ${htmlSaved} paper HTML page(s) and ${pdfSaved} PDF(s) from ${base}`);

  for (const name of ['search-index.json', 'sitemap.xml', 'paper-request-catalog.json']) {
    try {
      const txt = await fetchText(`${base}/${name}?restore=${stamp}`);
      fs.writeFileSync(path.join(ROOT, 'public', name), txt);
      console.log(`Restored public/${name}`);
    } catch (e) {
      console.warn(`Skipped public/${name}: ${e.message}`);
    }
  }
}

main().catch((e) => {
  console.error('restore_hosted_assets failed: ' + e.message);
  process.exit(1);
});
