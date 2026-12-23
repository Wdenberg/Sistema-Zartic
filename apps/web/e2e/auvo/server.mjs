/**
 * Auvo simulado do E2E (F07), só com `node:http`. Responde o que a API lê (RN-22): login, clientes, tarefas, chamados e a
 * ficha de uma OS, com dados fictícios fixos.
 * - Só a credencial abaixo entra; qualquer outra recebe 400, como no Auvo.
 * - Agosto de 2026: os chamados respondem 500 (falha parcial, RN-24). Setembro de 2026: tudo certo, tarefas em 2 páginas.
 * - `GET /requests` devolve método e caminho de tudo o que chegou, para o teste conferir que nada foi escrito.
 */
import { createServer } from 'node:http';

const API_KEY = 'chave-e2e';
const API_TOKEN = 'token-e2e';
const ACCESS = 'jwt-simulado-e2e';

const task = (id, day, title) => ({
  taskID: id, customerId: 'AT-E2E-1', orientation: title, taskDate: `2026-09-${day}T09:00:00`, creationDate: `2026-09-${day}T08:00:00`,
  taskStatus: 'Finalizada', finished: true, userToName: 'Técnica Simulada', taskTypeDescription: 'CFTV',
});
const TASK_PAGES = [[task(6001, '02', 'Visita simulada 1'), task(6002, '03', 'Visita simulada 2')], [task(6003, '04', 'Visita simulada 3')]];
const TICKETS = [{ id: 6101, customerId: 'AT-E2E-1', title: 'Chamado simulado', creationDate: '2026-09-05T10:00:00',
  statusDescription: 'Aguardando Atendimento', statusType: 'Abertura', priority: 'Média', endDate: '2026-09-05T10:00:00', userResponsableName: 'Central Simulada', taskIds: [] }];
const CUSTOMERS = [{ id: 'AT-E2E-1', name: 'Residencial Atendimento E2E', active: true, city: 'Recife' }];

const requests = [];

function answer(request, url, body) {
  if (url.pathname === '/v2/login') {
    if (request.method !== 'POST') return [405];
    const { apiKey, apiToken } = JSON.parse(body || '{}');
    if (apiKey !== API_KEY || apiToken !== API_TOKEN) return [400, { message: 'credencial inválida' }];
    return [200, { result: { authenticated: true, accessToken: ACCESS, expiration: new Date(Date.now() + 30 * 60_000).toISOString() } }];
  }
  if (request.method !== 'GET') return [405];
  if (request.headers.authorization !== `Bearer ${ACCESS}`) return [401];

  const page = Number(url.searchParams.get('page') ?? 1);
  const list = (pages) => [200, { result: { entityList: pages[page - 1] ?? [], pagedSearchReturnData: { totalPages: pages.length } } }];
  const month = String(JSON.parse(url.searchParams.get('paramFilter') || '{}').startDate ?? '').slice(0, 7);
  if (url.pathname === '/v2/customers') return list([CUSTOMERS]);
  if (url.pathname === '/v2/tasks') return list(month === '2026-09' ? TASK_PAGES : [[]]);
  if (url.pathname === '/v2/tickets') return month === '2026-08' ? [500, { message: 'falha simulada' }] : list(month === '2026-09' ? [TICKETS] : [[]]);
  const detail = /^\/v2\/tasks\/(\d+)$/.exec(url.pathname);
  const found = detail && TASK_PAGES.flat().find((item) => String(item.taskID) === detail[1]);
  if (!found) return [404];
  return [200, { result: { ...found, report: 'Relato simulado da visita.', checkInDate: '2026-09-02T09:05:00', checkOutDate: '2026-09-02T10:00:00' } }];
}

const server = createServer((request, response) => {
  const url = new URL(request.url ?? '/', 'http://auvo.invalid');
  let body = '';
  request.on('data', (chunk) => (body += chunk));
  request.on('end', () => {
    const own = url.pathname === '/health' || url.pathname === '/requests';
    if (!own) requests.push({ method: request.method, path: url.pathname });
    let result;
    try {
      result = own ? [200, url.pathname === '/requests' ? requests : { ok: true }] : answer(request, url, body);
    } catch {
      result = [400, { message: 'requisição inválida' }];
    }
    const [status, data] = result;
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(data === undefined ? '' : JSON.stringify(data));
  });
});
server.listen(8080);
