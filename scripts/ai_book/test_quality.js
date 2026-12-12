const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { cleanLatexMath } = require('./tex_fix');
const { repairSource, validateMermaid } = require('./mermaid_fix');
const { validatePdf } = require('./build_app_solution_pdf');

const formula = cleanLatexMath(String.raw`\mathbf{A} \times \mathbf{B} = \begin{vmatrix} \mathbf{i} & \mathbf{j} \\ 3 & 4 \end{vmatrix}; Z\*; \-1; \frac{a}{b}`);
assert(!/\\(?:text|mathbf|mathrm|frac|begin|end)|\\-[0-9]/.test(formula), `raw LaTeX leaked: ${formula}`);
assert(formula.includes('×') && formula.includes('[ i j ; 3 4 ]') && formula.includes('-1'), formula);

const diagram = repairSource('flowchart TD\n  A[Input / Output (I/O)] --> B[Result: 100%]');
assert(validateMermaid(diagram).ok, `diagram still invalid: ${diagram}`);
assert(diagram.includes('Input / Output') && diagram.includes('I/O'));

const papersDir = path.join(__dirname, '..', '..', 'public', 'papers');

function findPdfs(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return findPdfs(full);
    return entry.isFile() && entry.name.endsWith('.pdf') ? [full] : [];
  });
}

async function checkPdfs() {
  const pdfs = findPdfs(papersDir);
  for (const pdf of pdfs) {
    const code = path.basename(path.dirname(pdf));
    const pages = await validatePdf(pdf, code);
    console.log(`  ok PDF ${path.relative(path.dirname(papersDir), pdf)} (${pages} pages)`);
  }
  return pdfs.length;
}

checkPdfs().then(count => {
  console.log(`quality tests passed (${count} PDF(s) validated)`);
}).catch(e => {
  console.error(e.stack || e.message);
  process.exit(1);
});
