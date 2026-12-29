// Orçamento de bundle do front (ADR-013 §2.12), sobre o build em dist/. Rode depois de `pnpm --filter web build`.
//
// - vendor (chunk "vendor": React, React DOM e as demais bibliotecas): até 100 KiB gzip;
// - carga inicial de cada rota (o entry, os chunks que ele importa e, para rota carregada sob demanda, o chunk dela e
//   os imports dele): até 150 KiB gzip;
// - código próprio de cada módulo (o que a rota carrega além do entry e do vendor) e o do shell (o entry sem o vendor):
//   até 10% acima da linha de base de 2026-12-21. É a decisão do mantenedor sobre o limite de +15% da F06 (ADR-013
//   §2.12): os tamanhos da migração foram aceitos e ficam travados aqui. Passar da trava, ou criar um módulo novo, pede
//   uma decisão dele, registrada ao mudar BASELINE abaixo.
// Só JavaScript, gzip nível 9 (a mesma medida da linha de base do ADR). Desde o último F04 não há scripts legados.
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const KiB = 1024;
const LIMITS = { vendor: 100 * KiB, route: 150 * KiB };

/** Linha de base (KiB gzip, medida em 2026-12-21, antes da F06) do shell e do código próprio de cada rota sob demanda. */
const BASELINE = {
  shell: 11.25,
  'src/modules/overview/pages/OverviewPage.tsx': 3.3,
  // 2,33 até a tela de edição (RF-72 a RF-74), decisão do mantenedor em 2026-12-24.
  'src/modules/articles/ArticlesModule.tsx': 8.6,
  // 13,07 até os rótulos de auditoria do catálogo e dos projetos (B12 a B14), decisão do mantenedor em 2026-12-25.
  'src/modules/admin/AdminModule.tsx': 14.4,
  // 11,8 até dividir código com Projetos (F11); 13,0 até o código do fornecedor e a exclusão (RN-139, RN-104); 15,2 até o bloco na cotação (RN-168), decisões do mantenedor em 2026-12-29.
  'src/modules/catalog/CatalogModule.tsx': 15.3,
  // Carregada à parte (F10). 7,4 até a confirmação ao sair (F11); 8,2 até dividir código com a tabela geral, decisão do mantenedor em 2026-12-29.
  'src/modules/catalog/import/ImportPage.tsx': 9.5,
  // Tela nova, carregada à parte (RF-111), decisão do mantenedor em 2026-12-29.
  'src/modules/catalog/import/TablePage.tsx': 11.3,
  // Tela nova, carregada à parte (RF-112), decisão do mantenedor em 2026-12-29.
  'src/modules/catalog/pages/MarkupPage.tsx': 2.4,
  // Módulo novo (F11), decisão do mantenedor em 2026-12-25.
  'src/modules/projects/ProjectsModule.tsx': 19.8,
  // Tela nova, carregada à parte (F12), decisão do mantenedor em 2026-12-25; de 5,3 para 5,9 com as correções da revisão, no mesmo dia.
  'src/modules/projects/photos/PhotosPage.tsx': 5.9,
  'src/modules/customers/CustomersModule.tsx': 7.93,
  'src/modules/operations/OperationsModule.tsx': 9.68,
  'src/modules/integrations/IntegrationsModule.tsx': 9.19,
  'src/modules/reports/ReportsModule.tsx': 23.49,
  'src/modules/processes/ProcessesModule.tsx': 12.32,
  'src/modules/recruitment/RecruitmentModule.tsx': 14.73,
};
const GROWTH = 1.1;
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

const vendorFiles = new Set(vendor.map((c) => c.file));
const own = [];
console.log('Carga inicial por rota:');
for (const [key, chunk] of Object.entries(manifest)) {
  if (!chunk.isEntry) continue;
  const base = closure(key);
  own.push(['shell', total([...base].filter((file) => !vendorFiles.has(file)))]);
  const routes = [[key, base]];
  // Também a tela que um módulo carrega sob demanda (a importação do Catálogo): medida além do que o módulo já trouxe.
  const add = (parent, loaded) => {
    for (const d of manifest[parent]?.dynamicImports ?? []) {
      if (routes.some(([route]) => route === d)) continue;
      const files = closure(d, new Set(loaded));
      routes.push([d, files, loaded]);
      add(d, files);
    }
  };
  add(key, base);
  for (const [route, files, loaded] of routes) {
    const bytes = total(files);
    console.log(`  ${kib(bytes)}  ${route}`);
    if (bytes > LIMITS.route) failures.push(`rota ${route} com ${kib(bytes).trim()}`);
    if (route !== key) own.push([route, total([...files].filter((file) => !loaded.has(file)))]);
  }
}

console.log(`\nCódigo próprio (sem o vendor; o módulo sem o shell), contra a linha de base + ${Math.round((GROWTH - 1) * 100)}%:`);
for (const [name, bytes] of own) {
  const baseline = BASELINE[name];
  if (baseline === undefined) {
    console.log(`  ${kib(bytes)}  ${name}  (sem linha de base)`);
    failures.push(`${name} sem linha de base em BASELINE (módulo novo: decisão do mantenedor)`);
    continue;
  }
  const limit = baseline * GROWTH * KiB;
  const delta = Math.round((bytes / (baseline * KiB) - 1) * 1000) / 10 || 0;
  console.log(`  ${kib(bytes)}  ${name}  (base ${baseline.toFixed(2)} KiB, ${delta > 0 ? '+' : ''}${delta.toFixed(1)}%, limite ${kib(limit).trim()})`);
  if (bytes > limit) failures.push(`${name} com ${kib(bytes).trim()}, acima de ${kib(limit).trim()}`);
}

if (failures.length) {
  console.error(`\nOrçamento de bundle estourado (ADR-013 §2.12): ${failures.join('; ')}`);
  process.exit(1);
}
console.log('\nOrçamento de bundle: ok');
