import vm from 'node:vm';import {readFileSync} from 'node:fs';import assert from 'node:assert/strict';
// Ponte ausente (o módulo do app falhou ao carregar): os api() legados dão uma mensagem em PT-BR, nunca o TypeError cru.
const MISSING=/Não foi possível carregar o aplicativo\. Atualize a página\./;
const internal=readFileSync('public/legacy/internal.js','utf8').split(/\r?\n/);
// Uma função de topo do internal.js: a linha que começa com `start` e, se ela não fecha a função, até a linha `}`.
const block=start=>{const i=internal.findIndex(l=>l.startsWith(start));assert.ok(i>=0,start);if(internal[i].endsWith('}'))return internal[i];return internal.slice(i,internal.indexOf('}',i)+1).join('\n');};

const bare=vm.createContext({window:{}});vm.runInContext(block('async function api('),bare);
await assert.rejects(vm.runInContext('api("data")',bare),MISSING);

// A sincronização com o Auvo saiu do legado (F04): o status do Auvo em `details.upstreamStatus` é conferido em
// src/modules/integrations/sync-state.test.ts.
console.log('Missing bridge message in internal.');
