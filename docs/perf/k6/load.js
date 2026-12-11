// Teste de carga da API (B11, RNF-07): leituras paginadas, relatório do cliente antigo e login.
// Roda contra a API direto (sem o proxy), num ambiente de ensaio com a massa fictícia de seed.sql.
// Roteiro e resultados: docs/perf/README.md.
//
//   k6 run -e BASE=http://api:3333 -e ORIGIN=https://zartic360.empresa.local -e PASSWORD=... \
//          -e OLD_CUSTOMER_ID=<uuid> docs/perf/k6/load.js
//
// O login usa os 200 usuários carga-NNN@perf.invalid e um IP de origem diferente em X-Forwarded-For a cada tentativa
// (a API precisa confiar no IP do k6 em TRUST_PROXY): o limite de 10/min por IP das rotas de credencial é o
// esperado em produção e não é o que se mede aqui.
import http from 'k6/http';
import { check, fail } from 'k6';

const BASE = __ENV.BASE || 'http://api:3333';
const ORIGIN = __ENV.ORIGIN || 'https://localhost';
const PASSWORD = __ENV.PASSWORD;
const OLD_CUSTOMER_ID = __ENV.OLD_CUSTOMER_ID;
const USERS = Number(__ENV.USERS || 200);
// Carga esperada (é a que vale para o RNF-07): taxa constante, acima do pico estimado de 50 pessoas usando ao mesmo tempo.
const READ_RATE = Number(__ENV.READ_RATE || 30); // leituras por segundo
const LOGIN_RATE = Number(__ENV.LOGIN_RATE || 2); // logins por segundo (120/min)
// Saturação (informativa): usuários virtuais sem pausa, para achar o limite da máquina.
const SATURATION_VUS = Number(__ENV.SATURATION_VUS || 20);

const READ_NAMES = ['customers', 'customers_search', 'operations', 'operations_page2', 'operations_month', 'operations_customer',
  'audit', 'audit_page2', 'users', 'processes', 'recruitment'];

export const options = {
  discardResponseBodies: false,
  scenarios: {
    reads: { executor: 'constant-arrival-rate', exec: 'reads', rate: READ_RATE, timeUnit: '1s', duration: '60s',
      preAllocatedVUs: 20, maxVUs: 100, startTime: '0s' },
    // Relatório do cliente antigo, uma pessoa por vez: "frio" = período novo a cada pedido (sem cache), "quente" = repetido.
    report_cold: { executor: 'constant-vus', exec: 'reportCold', vus: 1, duration: '40s', startTime: '62s' },
    report_warm: { executor: 'constant-vus', exec: 'reportWarm', vus: 1, duration: '20s', startTime: '104s' },
    login: { executor: 'constant-arrival-rate', exec: 'login', rate: LOGIN_RATE, timeUnit: '1s', duration: '60s',
      preAllocatedVUs: 10, maxVUs: 40, startTime: '126s' },
    reads_saturation: { executor: 'constant-vus', exec: 'reads', vus: SATURATION_VUS, duration: '30s', startTime: '188s' },
    login_saturation: { executor: 'constant-vus', exec: 'login', vus: 8, duration: '30s', startTime: '220s' },
  },
  thresholds: {
    // RNF-07: leituras paginadas < 300 ms; escritas simples (o login grava sessão e auditoria) < 800 ms.
    'http_req_duration{scenario:reads}': ['p(95)<300'],
    'http_req_duration{scenario:login}': ['p(95)<800'],
    // O relatório não é leitura paginada: as metas do RNF-07 valem como referência (pendência do B06).
    'http_req_duration{scenario:report_cold}': ['p(95)<800'],
    'http_req_duration{scenario:report_warm}': ['p(95)<300'],
    // Informativos: aparecem no resumo, por rota e na saturação.
    ...Object.fromEntries(READ_NAMES.map((n) => [`http_req_duration{scenario:reads,name:${n}}`, ['p(95)<300']])),
    'http_req_duration{scenario:reads_saturation}': ['p(95)<100000'],
    'http_req_duration{scenario:login_saturation}': ['p(95)<100000'],
    'http_reqs{scenario:reads_saturation}': ['count>0'],
    'http_reqs{scenario:login_saturation}': ['count>0'],
    'data_received{scenario:report_warm}': ['count>0'],
    checks: ['rate>0.99'],
  },
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

const ip = () => `10.${1 + Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 256)}.${1 + Math.floor(Math.random() * 254)}`;
const pick = (list) => list[Math.floor(Math.random() * list.length)];

function doLogin(n) {
  const email = `carga-${String(n).padStart(3, '0')}@perf.invalid`;
  return http.post(`${BASE}/api/auth/login`, JSON.stringify({ email, password: PASSWORD }), {
    headers: { 'content-type': 'application/json', origin: ORIGIN, 'x-forwarded-for': ip() },
    tags: { name: 'login', kind: 'login' },
  });
}

function cookieHeader(res) {
  return Object.entries(res.cookies).map(([name, values]) => `${name}=${values[0].value}`).join('; ');
}

export function setup() {
  if (!PASSWORD || !OLD_CUSTOMER_ID) fail('defina PASSWORD e OLD_CUSTOMER_ID');
  const res = doLogin(1);
  if (res.status !== 200) fail(`login de preparo: ${res.status} ${res.body}`);
  const cookie = cookieHeader(res);
  const get = (path) => http.get(`${BASE}${path}`, { headers: { cookie }, tags: { name: 'setup' } }).json();
  const customers = get('/api/customers?limit=100').items.map((c) => c.id);
  const auditCursor = get('/api/admin/audit?limit=50').nextCursor;
  const operationsCursor = get('/api/operations?limit=50').nextCursor;
  return { cookie, customers, auditCursor, operationsCursor };
}

export function reads(data) {
  const month = `2026-${String(1 + Math.floor(Math.random() * 12)).padStart(2, '0')}`;
  const paths = {
    customers: '/api/customers?limit=50',
    customers_search: `/api/customers?limit=50&q=${encodeURIComponent('Fictício 1')}`,
    operations: '/api/operations?limit=50',
    operations_page2: `/api/operations?limit=50&cursor=${encodeURIComponent(data.operationsCursor)}`,
    operations_month: `/api/operations?limit=50&from=${month}-01&to=${month}-28`,
    operations_customer: `/api/operations?limit=50&customerId=${pick(data.customers)}`,
    audit: '/api/admin/audit?limit=50',
    audit_page2: `/api/admin/audit?limit=50&cursor=${encodeURIComponent(data.auditCursor)}`,
    users: '/api/admin/users?limit=50',
    processes: '/api/processes?limit=50',
    recruitment: '/api/recruitment?limit=50',
  };
  const name = pick(READ_NAMES);
  const res = http.get(`${BASE}${paths[name]}`, { headers: { cookie: data.cookie }, tags: { name, kind: 'read' } });
  check(res, { 'leitura 200': (r) => r.status === 200 });
}

// Cliente antigo (60 meses de histórico): cada período diferente é uma chave de cache diferente, então o "frio"
// mede o cálculo sem cache e o "quente" mede o mesmo período repetido. Período de até 12 meses (RN do relatório).
let coldSeq = 0;
export function reportCold(data) {
  coldSeq += 1;
  const month = 1 + (coldSeq % 12);
  const day = 1 + (Math.floor(coldSeq / 12) % 28);
  const mm = String(month).padStart(2, '0');
  const from = month === 12 ? '2026-01-01' : `2025-${String(month + 1).padStart(2, '0')}-01`;
  const to = `2026-${mm}-${String(day).padStart(2, '0')}`;
  const res = http.get(`${BASE}/api/reports/${OLD_CUSTOMER_ID}?from=${from}&to=${to}`, {
    headers: { cookie: data.cookie }, tags: { name: 'report_cold' }, timeout: '60s',
  });
  check(res, { 'relatório 200': (r) => r.status === 200 });
}

export function reportWarm(data) {
  const res = http.get(`${BASE}/api/reports/${OLD_CUSTOMER_ID}?from=2026-01-01&to=2026-11-30`, {
    headers: { cookie: data.cookie }, tags: { name: 'report_warm' }, timeout: '60s',
  });
  check(res, { 'relatório 200': (r) => r.status === 200 });
}

export function login() {
  const res = doLogin(1 + Math.floor(Math.random() * USERS));
  check(res, { 'login 200': (r) => r.status === 200 });
}
