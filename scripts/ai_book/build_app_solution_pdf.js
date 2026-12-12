const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { spawnSync } = require('child_process');
const cheerio = require('cheerio');
const { PDFParse } = require('pdf-parse');

const ROOT = path.join(__dirname, '..', '..');

function parseArgs() {
  const a = process.argv.slice(2);
  const o = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--code') o.code = a[++i];
    else if (a[i] === '--paper') o.paper = a[++i];
  }
  if (!o.code || !o.paper) {
    console.error('Usage: node scripts/ai_book/build_app_solution_pdf.js --code <code> --paper <paperId>');
    process.exit(1);
  }
  return o;
}

function chromeExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ].filter(Boolean);
  return candidates.find(p => fs.existsSync(p)) || null;
}

function renderWeasyPrint(tempHtml, outPdf) {
  const python = 'from weasyprint import HTML\nimport sys\nHTML(filename=sys.argv[1]).write_pdf(sys.argv[2])';
  const result = spawnSync('python3', ['-c', python, tempHtml, outPdf], { encoding: 'utf8', timeout: 180000 });
  if (result.status !== 0) {
    throw new Error((result.stderr || result.error || 'unknown error').toString().trim());
  }
  return 'WeasyPrint';
}

function renderChrome(tempHtml, outPdf) {
  const exe = chromeExecutable();
  if (!exe) throw new Error('Chrome not found');
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--no-pdf-header-footer',
    `--print-to-pdf=${outPdf}`,
    pathToFileURL(tempHtml).href
  ];
  const result = spawnSync(exe, args, { encoding: 'utf8', timeout: 180000 });
  if (result.status !== 0) {
    throw new Error((result.stderr || result.error || 'unknown error').toString().trim());
  }
  return 'Chrome';
}

async function validatePdf(outPdf, code) {
  if (!fs.existsSync(outPdf)) throw new Error('renderer did not create a file');
  const buf = fs.readFileSync(outPdf);
  if (buf.length < 5000) throw new Error('PDF is too small (' + buf.length + ' bytes)');
  if (buf.subarray(0, 5).toString() !== '%PDF-') throw new Error('file is not a PDF');

  const parser = new PDFParse({ data: buf });
  let info;
  try {
    info = await parser.getText();
  } finally {
    if (typeof parser.destroy === 'function') await parser.destroy();
  }

  const pages = info.pages ? info.pages.length : info.total;
  const text = String(info.text || '');
  if (!pages || pages < 1) throw new Error('PDF has no readable pages');
  if (pages > 200) throw new Error('PDF has too many pages (' + pages + ')');
  if (text.length < 800) throw new Error('PDF has too little extractable text (' + text.length + ' chars)');
  if (!text.includes(code)) throw new Error('PDF text does not contain paper code ' + code);
  if (!/(Model Solution|Solution|Step-by-step)/i.test(text)) throw new Error('PDF text has no solution marker');

  const badTokens = ['NaN', '[object Object]', '<html', '{{'];
  const bad = badTokens.find(t => text.includes(t));
  if (bad) throw new Error('PDF text contains bad token: ' + bad);
  return pages;
}

async function main() {
  const { code, paper } = parseArgs();
  const source = path.join(ROOT, 'data', 'ai_papers', code, paper, 'paper.html');
  if (!fs.existsSync(source)) {
    console.error('Missing ' + source + ' — run build_solution_page.js first.');
    process.exit(1);
  }

  const $ = cheerio.load(fs.readFileSync(source, 'utf8'));
  $('script').remove();
  $('link[rel="canonical"], link[href*="cdnjs"], link[href*="jsdelivr"]').remove();
  $('.noprint, .no-print, .toc, .topbar, .qnav, footer, .print-watermark, .diagram details').remove();
  $('.layout').replaceWith($('.layout').contents());
  $('main').replaceWith($('main').contents());
  for (const selector of ['.qcard', '.qbody', '.answer']) {
    $(selector).toArray().forEach((el) => $(el).replaceWith($(el).contents()));
  }
  const maxDiagramWidth = 182;
  const maxDiagramHeight = 190;
  $('.diagram svg').each((_, svg) => {
    const vb = String($(svg).attr('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    if (vb.length !== 4 || !vb[2] || !vb[3]) return;
    const scale = Math.min(maxDiagramWidth / vb[2], maxDiagramHeight / vb[3]);
    const width = (vb[2] * scale).toFixed(2);
    const height = (vb[3] * scale).toFixed(2);
    $(svg).attr('style', `display:block!important;width:${width}mm!important;height:${height}mm!important;max-width:none!important;margin:0 auto!important;overflow:visible!important;background-color:#fff!important;`);
  });
  $('head').append(`<style>
    @page { size: A4; margin: 16mm 14mm; }
    html, body { background: #fff !important; color: #000 !important; }
    body { font-family: Arial, Helvetica, sans-serif; font-size: 10.5pt; line-height: 1.35; }
    * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    .shell { max-width: none !important; padding: 0 !important; }
    .hero { border: 0 !important; border-bottom: 1px solid #000 !important; border-radius: 0 !important; background: none !important; padding: 0 0 4mm !important; margin: 0 0 5mm !important; }
    .hero h1 { color: #000 !important; font-size: 14pt !important; line-height: 1.25 !important; margin: 0 0 1.5mm !important; }
    .hero .muted { color: #222 !important; font-size: 9pt !important; }
    .hero .meta { display: block !important; margin-top: 2mm !important; }
    .pill { display: inline !important; border: 0 !important; border-radius: 0 !important; padding: 0 !important; margin: 0 4mm 0 0 !important; background: none !important; color: #000 !important; font-size: 9pt !important; font-weight: 400 !important; }
    .pill i { display: none !important; }
    .disclaimer { border: 0 !important; background: none !important; border-radius: 0 !important; padding: 0 !important; margin-top: 2mm !important; color: #333 !important; font-size: 8.5pt !important; }
    .layout { display: block !important; }
    .qcard { border: 0 !important; border-bottom: 0.5pt solid #bbb !important; border-radius: 0 !important; box-shadow: none !important; background: none !important; overflow: visible !important; padding: 0 0 4mm !important; margin: 0 0 4mm !important; break-inside: auto !important; page-break-inside: auto !important; orphans: 2; widows: 2; }
    .qhead { display: inline !important; padding: 0 !important; margin: 0 !important; border: 0 !important; background: none !important; break-after: auto !important; }
    .qhead span, .qtext span { display: inline !important; }
    .qnum { color: #000 !important; font-size: 10.5pt !important; font-weight: 700 !important; }
    .qmarks, .qtag { border: 0 !important; border-radius: 0 !important; padding: 0 !important; background: none !important; color: #000 !important; font-size: 9pt !important; }
    .qbody { padding: 0 !important; }
    .qtext { display: inline !important; border: 0 !important; padding: 0 !important; margin: 0 !important; color: #000 !important; font-size: 10.5pt !important; font-weight: 600 !important; break-after: auto !important; }
    .qlabel { display: none !important; }
    .answer { break-inside: auto !important; page-break-inside: auto !important; }
    .answer p, .answer li, .answer td, .answer th { color: #000 !important; font-size: 10.5pt !important; }
    .answer p { margin: 1.5mm 0 !important; break-after: auto !important; page-break-after: auto !important; orphans: 1 !important; widows: 1 !important; }
    .answer ul, .answer ol { margin: 1.5mm 0 !important; padding-left: 6mm !important; break-inside: auto !important; page-break-inside: auto !important; }
    .answer li { margin: 0.5mm 0 !important; break-inside: auto !important; page-break-inside: auto !important; orphans: 1 !important; widows: 1 !important; }
    .answer h3, .answer h4, .answer h5 { color: #000 !important; font-size: 10.5pt !important; font-weight: 700 !important; margin: 3mm 0 1mm !important; break-after: avoid-page !important; }
    .answer strong, .answer th { color: #000 !important; }
    .answer code, .answer pre { font-family: "Courier New", Courier, monospace !important; font-size: 9pt !important; }
    .answer pre { white-space: pre-wrap !important; word-break: break-word !important; overflow: visible !important; background: #f5f5f5 !important; padding: 2mm !important; break-inside: auto !important; }
    .answer blockquote { border-left: 1pt solid #999 !important; background: none !important; border-radius: 0 !important; margin: 2mm 0 !important; padding: 0 0 0 3mm !important; color: #333 !important; break-inside: auto !important; }
    .table-wrap { overflow: visible !important; margin: 3mm 0 !important; }
    table { border-collapse: collapse !important; width: 100% !important; font-size: 9.5pt !important; break-inside: auto !important; }
    th, td { border: 0.5pt solid #999 !important; padding: 1.5mm 2mm !important; text-align: left !important; }
    th { background: #eee !important; }
    thead { display: table-header-group !important; }
    .diagram { border: 0 !important; border-radius: 0 !important; background: #fff !important; padding: 0 !important; margin: 3mm 0 !important; text-align: center !important; break-inside: auto !important; page-break-inside: auto !important; }
    .diagram svg, .diagram .mermaid-svg { display: block !important; margin: 0 auto !important; overflow: visible !important; }
    h1, h2, h3, h4, h5 { break-after: avoid-page !important; }
    html body *[class], html body article, html body header, html body main, html body div, html body span, html body p, html body li, html body ul, html body ol, html body h1, html body h2, html body h3, html body h4, html body h5, html body table, html body thead, html body tbody, html body tr, html body td, html body th, html body pre, html body blockquote, html body svg { break-after: auto !important; page-break-after: auto !important; break-before: auto !important; page-break-before: auto !important; break-inside: auto !important; page-break-inside: auto !important; orphans: 1 !important; widows: 1 !important; }
  </style>`);

  const tempHtml = path.join(os.tmpdir(), `kb-solution-${code}-${paper}-${process.pid}.html`);
  fs.writeFileSync(tempHtml, $.html());

  const outDir = path.join(ROOT, 'public', 'papers', code);
  fs.mkdirSync(outDir, { recursive: true });
  const outPdf = path.join(outDir, `${paper}.pdf`);

  const renderers = [{ name: 'WeasyPrint', run: renderWeasyPrint }];
  if (chromeExecutable()) renderers.push({ name: 'Chrome', run: renderChrome });

  let lastError;
  for (const renderer of renderers) {
    try {
      if (fs.existsSync(outPdf)) fs.unlinkSync(outPdf);
      renderer.run(tempHtml, outPdf);
      const pages = await validatePdf(outPdf, code);
      fs.unlinkSync(tempHtml);
      const size = fs.statSync(outPdf).size;
      console.log(`✓ Built app-only PDF ${outPdf} (${size} bytes, ${pages} pages, ${renderer.name})`);
      return outPdf;
    } catch (e) {
      lastError = e;
      if (fs.existsSync(outPdf)) fs.unlinkSync(outPdf);
      console.warn(`PDF render/validation failed with ${renderer.name}: ${e.message}`);
    }
  }

  fs.unlinkSync(tempHtml);
  console.error('PDF render failed after all renderers: ' + (lastError || new Error('unknown error')).message);
  process.exit(1);
}

if (require.main === module) main().catch(e => { console.error(e.stack || e.message); process.exit(1); });
module.exports = { main, validatePdf };
