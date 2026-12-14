// Orçamento de bundle do front (ADR-013 §2.12), sobre o build em dist/. Rode depois de `pnpm --filter web build`.
//
// - vendor (chunk "vendor": React, React DOM e as demais bibliotecas): até 100 KiB gzip;
// - carga inicial de cada rota (o entry, os chunks que ele importa e, para rota carregada sob demanda, o chunk dela e
//   os imports dele): até 150 KiB gzip.
// Só JavaScript, gzip nível 9 (a mesma medida da linha de base do ADR). Os scripts legados de public/legacy/ aparecem
// só como informação: somam-se à carga enquanto existirem e diminuem a cada F04.
import { readdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const KiB = 1024;
const LIMITS = { vendor: 100 * KiB, route: 150 * KiB };
const dist = new URL('../dist/', import.meta.url);

/** @type {Record<string, { file: string, name?: string, isEntry?: boolean, isDynamicEntry?: boolean, imports?: string[], dynamicImports?: string[] }>} */
let manifest;
try {
  manifest = JSON.parse(readFileSync(new URL('.vite/manifest.json', dist), 'utf8'));
} catch {
  console.error('dist/.vite/manifest.json não encontrado: rode `pnpm --filter web build` antes.');
  process.exit(1);
}

const gz = (path) => gzipSync(readFileSync(path), { level: 9 }).length;
const size = new Map();
const gzOf = (file) => {
  if (!size.has(file)) size.set(file, gz(new URL(file, dist)));
  return size.get(file);
};
const kib = (bytes) => (bytes / KiB).toFixed(1).padStart(6) + ' KiB';

/** Arquivos JS carregados junto com a chave dada: ela e os imports estáticos, recursivamente. */
function closure(key, seen = new Set()) {
  const chunk = manifest[key];
  if (!chunk || seen.has(chunk.file)) return seen;
  if (chunk.file.endsWith('.js')) seen.add(chunk.file);
  for (const dep of chunk.imports ?? []) closure(dep, seen);
  return seen;
}
const total = (files) => [...files].reduce((sum, file) => sum + gzOf(file), 0);

const failures = [];
console.log('Chunks JS (gzip nível 9):');
for (const [key, chunk] of Object.entries(manifest)) {
  if (chunk.file.endsWith('.js')) console.log(`  ${kib(gzOf(chunk.file))}  ${chunk.file}  (${chunk.name ?? key})`);
}

const vendor = Object.values(manifest).filter((c) => c.name === 'vendor' && c.file.endsWith('.js'));
const vendorSize = total(new Set(vendor.map((c) => c.file)));
console.log(`\nVendor: ${kib(vendorSize)} (limite ${kib(LIMITS.vendor).trim()})`);
if (vendorSize > LIMITS.vendor) failures.push(`vendor com ${kib(vendorSize).trim()}`);

console.log('Carga inicial por rota:');
for (const [key, chunk] of Object.entries(manifest)) {
  if (!chunk.isEntry) continue;
  const base = closure(key);
  const routes = [[key, base], ...(chunk.dynamicImports ?? []).map((d) => [d, closure(d, new Set(base))])];
  for (const [route, files] of routes) {
    const bytes = total(files);
    console.log(`  ${kib(bytes)}  ${route}`);
    if (bytes > LIMITS.route) failures.push(`rota ${route} com ${kib(bytes).trim()}`);
  }
}

const legacyDir = new URL('legacy/', dist);
let legacy = 0;
try {
  for (const name of readdirSync(legacyDir)) if (name.endsWith('.js')) legacy += gz(new URL(name, legacyDir));
} catch {
  // sem scripts legados: nada a informar
}
if (legacy) console.log(`\nScripts legados ainda carregados (só informação): ${kib(legacy)}`);

if (failures.length) {
  console.error(`\nOrçamento de bundle estourado (ADR-013 §2.12): ${failures.join('; ')}`);
  process.exit(1);
}
console.log('\nOrçamento de bundle: ok');
