#!/usr/bin/env node
/**
 * Publish the local site + every generated paper solution to Firebase Hosting.
 *
 * Generated papers live in public/papers (gitignored, so a deploy from the
 * repo checkout would otherwise drop them). This script rebuilds the public
 * Paper Solutions index from the files that are actually present locally, then
 * builds the filtered Hosting tree and deploys it to the main Firebase Hosting site.
 *
 * Usage:
 *   node scripts/deploy_hosting.js
 *   node scripts/deploy_hosting.js --dry-run
 *   node scripts/deploy_hosting.js --no-index
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const skipIndex = args.includes('--no-index');
const skipDeploy = process.env.KHUDKIBOOK_SKIP_DEPLOY === '1';

function countPaperFiles() {
  const root = path.join(ROOT, 'public', 'papers');
  let html = 0;
  let pdf = 0;
  try {
    for (const code of fs.readdirSync(root)) {
      const dir = path.join(root, code);
      let files = [];
      try { files = fs.readdirSync(dir); } catch (_) { continue; }
      for (const f of files) {
        if (/\.html$/i.test(f)) html++;
        else if (/\.pdf$/i.test(f)) pdf++;
      }
    }
  } catch (_) { /* no papers dir */ }
  return { html, pdf };
}

function rebuildIndex() {
  if (skipIndex) return;
  try {
    const { buildIndex } = require('./ai_book/build_solution_page');
    buildIndex();
  } catch (e) {
    console.warn('Could not rebuild paper-solutions index: ' + e.message);
  }
}

function buildHostingPublic() {
  const script = path.join(ROOT, 'scripts', 'build_hosting_public.js');
  const r = spawnSync(process.execPath, [script], { cwd: ROOT, stdio: 'inherit' });
  if (r.error) {
    console.error('✗ Could not build the filtered Hosting tree: ' + r.error.message);
    process.exit(1);
  }
  if (r.status !== 0) {
    console.error(`✗ Hosting tree build failed (exit ${r.status})`);
    process.exit(r.status || 1);
  }
}

function findFirebaseCommand() {
  const explicit = process.env.FIREBASE_BIN;
  if (explicit) return { cmd: explicit, prefixArgs: [] };
  const probe = spawnSync('firebase', ['--version'], { encoding: 'utf8' });
  if (!probe.error && probe.status === 0) return { cmd: 'firebase', prefixArgs: [] };
  return { cmd: 'npx', prefixArgs: ['--yes', 'firebase-tools@13'] };
}

function main() {
  const papers = countPaperFiles();
  console.log(`Local paper files: ${papers.html} HTML, ${papers.pdf} PDF`);
  rebuildIndex();
  buildHostingPublic();

  const deployArgs = [
    'deploy', '--only', 'hosting:main', '--project', 'khudkibook-7c412', '--non-interactive'
  ];
  if (process.env.FIREBASE_ACCOUNT) deployArgs.push('--account', process.env.FIREBASE_ACCOUNT);
  const { cmd, prefixArgs } = findFirebaseCommand();
  const fullArgs = [...prefixArgs, ...deployArgs];

  if (dryRun || skipDeploy) {
    console.log(`[dry] ${cmd} ${fullArgs.join(' ')}`);
    return;
  }

  let saFile = null;
  const env = { ...process.env };
  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    saFile = path.join(os.tmpdir(), `kb-firebase-sa-${process.pid}.json`);
    fs.writeFileSync(saFile, process.env.FIREBASE_SERVICE_ACCOUNT);
    env.GOOGLE_APPLICATION_CREDENTIALS = saFile;
  }

  console.log(`Deploying hosting:main (${papers.html} papers)…`);
  try {
    const r = spawnSync(cmd, fullArgs, { cwd: ROOT, stdio: 'inherit', env });
    if (r.error) {
      console.error('✗ Firebase deploy failed to start: ' + r.error.message);
      process.exit(1);
    }
    if (r.status !== 0) {
      console.error(`✗ Firebase deploy failed (exit ${r.status})`);
      process.exit(r.status || 1);
    }
    console.log(`✓ Deployed hosting:main with ${papers.html} paper solution page(s)`);
  } finally {
    if (saFile) { try { fs.unlinkSync(saFile); } catch (_) { /* ignore */ } }
  }
}

if (require.main === module) main();
module.exports = { countPaperFiles, rebuildIndex, buildHostingPublic };
