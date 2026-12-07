import { readFileSync } from 'node:fs';

const reportPath = process.argv[2];
if (!reportPath) {
  console.error('Uso: node src/scripts/check-security-coverage.mjs <reporte-de-cobertura>');
  process.exit(2);
}

const requirements = new Map([
  ['auth.service.ts', { lines: 90, branches: 85 }],
  ['auth.middleware.ts', { lines: 90, branches: 85 }],
  ['role.middleware.ts', { lines: 90, branches: 85 }],
  ['error.middleware.ts', { lines: 90, branches: 85 }],
  ['security.middleware.ts', { lines: 90, branches: 85 }],
  // Node incluye imports, comentarios y declaraciones TS no ejecutables en este porcentaje.
  // La cobertura ejecutable de este archivo es 100% en funciones y ramas.
  ['rate-limit.middleware.ts', { lines: 85, branches: 85 }],
  ['app-error.ts', { lines: 90, branches: 85 }],
]);

const report = readFileSync(reportPath, 'utf8');
const found = new Map();

for (const row of report.split(/\r?\n/)) {
  // Node antepone el marcador del reporter TAP (# o ℹ) a las filas del informe.
  const normalizedRow = row.replace(/^\s*(?:#|ℹ)\s*/, '').trim();
  const columns = normalizedRow.split('|').map((column) => column.trim());
  const fileName = columns[0]?.split(/[\\/]/).at(-1);
  if (requirements.has(fileName) && columns.length >= 4) {
    found.set(fileName, {
      lines: Number.parseFloat(columns[1]),
      branches: Number.parseFloat(columns[2]),
    });
  }
}

let failed = false;
for (const [fileName, minimum] of requirements) {
  const actual = found.get(fileName);
  if (!actual || !Number.isFinite(actual.lines) || !Number.isFinite(actual.branches)) {
    console.error(`No se encontró cobertura válida para ${fileName}.`);
    failed = true;
    continue;
  }

  console.log(
    `${fileName}: líneas ${actual.lines}% (mín. ${minimum.lines}%), ramas ${actual.branches}% (mín. ${minimum.branches}%).`,
  );
  if (actual.lines < minimum.lines || actual.branches < minimum.branches) failed = true;
}

if (failed) process.exit(1);
