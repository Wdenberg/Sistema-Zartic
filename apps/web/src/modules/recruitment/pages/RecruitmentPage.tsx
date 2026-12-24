import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { hasScope, type Me } from '../../../auth/session.ts';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { downloadBlob } from '../../../lib/download.ts';
import { useDebouncedValue } from '../../../lib/use-debounced-value.ts';
import { useSearchParam } from '../../../lib/use-search-param.ts';
import {
  BASES,
  CANDIDATE_STATUSES,
  CRITERIA,
  exportCandidates,
  recruitmentKeys,
  SEARCH_MAX,
  selectionsQuery,
  settingsQuery,
  summaryQuery,
  type Base,
  type Criterion,
  type TriageFilters,
} from '../api.ts';
import { AssessmentDialog } from '../components/AssessmentDialog.tsx';
import { CandidateDialog } from '../components/CandidateDialog.tsx';
import { CandidateList } from '../components/CandidateList.tsx';
import { CreateCandidateDialog } from '../components/CreateCandidateDialog.tsx';
import { ImportDialog } from '../components/ImportDialog.tsx';
import { ImportHistory } from '../components/ImportHistory.tsx';
import { QuestionnairesPanel } from '../components/QuestionnairesPanel.tsx';
import { SettingsDialog } from '../components/SettingsDialog.tsx';
import { DEFAULT_BASE_ADDRESS, RADIUS_NOTE } from '../labels.ts';

type Open = { kind: 'candidate' | 'assessment'; id: string } | { kind: 'settings' | 'import' | 'create' } | null;

const SELECTION_ID = /^[A-Za-z0-9._:-]{1,100}$/;
const ROLE_ID = /^[A-Za-z0-9_-]{1,60}$/;

/** Os filtros da URL: só ids e valores conhecidos (um valor estranho vale como "todos"). Nada do candidato vai na URL. */
export function filtersOf(params: URLSearchParams): TriageFilters & { role: string } {
  const selection = params.get('selection') ?? '';
  const status = params.get('status') ?? '';
  const base = params.get('base') ?? '';
  const criterion = params.get('criterion') ?? '';
  const role = params.get('role') ?? '';
  return {
    selection: SELECTION_ID.test(selection) ? selection : '',
    reviewStatus: (CANDIDATE_STATUSES as readonly string[]).includes(status) ? status : '',
    base: (BASES as readonly string[]).includes(base) ? (base as Base) : 'Olinda',
    criterion: CRITERIA.some(([id]) => id === criterion) ? (criterion as Criterion) : 'all',
    role: ROLE_ID.test(role) ? role : '',
  };
}

/**
 * Recrutamento (RF-60 a RF-64): os questionários por vaga e a triagem dos candidatos, com os filtros enviados à API e
 * a ordem da RN-54 calculada nela. Seleção, base, critério, etapa e vaga ficam na URL; o texto da busca (RF-65), não: é
 * dado pessoal, fica só na tela e vai no corpo da chamada. O CSV segue os filtros, sem a busca.
 * Revisar, cadastrar, importar e salvar as bases pedem `recruitment:edit`, como na API.
 */
export function RecruitmentPage({ me }: { me: Me }) {
  const queryClient = useQueryClient();
  const ids = useId();
  const editable = hasScope(me.scopes, 'recruitment', 'edit');
  const [params, setParam] = useSearchParam();
  const { role, ...filters } = filtersOf(params);
  const selections = useQuery(selectionsQuery());
  const settings = useQuery(settingsQuery());
  const summary = useQuery(summaryQuery(filters.selection, filters.base));
  const [search, setSearch] = useState('');
  const q = useDebouncedValue(search.trim());
  const [open, setOpen] = useState<Open>(null);
  const [flash, setFlash] = useState<string | null>(null);

  const exportCsv = useMutation({
    mutationFn: () => exportCandidates(filters),
    onSuccess: ({ fileName, blob }) => downloadBlob(fileName, blob),
  });

  const done = (message: string) => {
    setOpen(null);
    setFlash(message);
  };

  const current = selections.data?.find((s) => s.id === filters.selection);
  const address = settings.data?.[filters.base] || DEFAULT_BASE_ADDRESS[filters.base];
  const count = (value: number | undefined) => (value === undefined ? '…' : value.toLocaleString('pt-BR'));
  const stats: [string, string][] = [
    [count(summary.data?.total), 'Candidatos únicos'],
    [count(summary.data?.stable), 'Com vínculo de 24+ meses'],
    [count(summary.data?.directOperations), 'Experiência operacional direta'],
    [count(summary.data?.distancePending), 'Distâncias a confirmar'],
  ];

  return (
    <section className="rc">
      <PageHead
        eyebrow="PESSOAS · RECRUTAMENTO"
        title="Encontre quem combina com a operação."
        subtitle="Análises por seleção, evidências do currículo e revisão humana para cada decisão."
        actions={
          <>
            <button type="button" className="button secondary" onClick={() => void queryClient.invalidateQueries({ queryKey: recruitmentKeys.all })}>
              <Icon name="refresh" size={15} /> Atualizar
            </button>
            <button type="button" className="button secondary" disabled={exportCsv.isPending} onClick={() => exportCsv.mutate()}>
              {exportCsv.isPending ? 'Exportando…' : 'Exportar CSV'}
            </button>
            {editable && (
              <>
                <button type="button" className="button secondary" onClick={() => setOpen({ kind: 'settings' })}>
                  Bases
                </button>
                <button type="button" className="button secondary" onClick={() => setOpen({ kind: 'import' })}>
                  Importar resultados
                </button>
                <button type="button" className="button primary" onClick={() => setOpen({ kind: 'create' })}>
                  <Icon name="plus" size={15} /> Cadastrar candidato
                </button>
              </>
            )}
          </>
        }
      />
      {exportCsv.isError && <ErrorNotice error={exportCsv.error} />}
      {flash && (
        <div className="notice blue" role="status">
          <Icon name="circlecheck" size={15} />
          <span>{flash}</span>
        </div>
      )}

      <QuestionnairesPanel role={role} onRole={(next) => setParam('role', next)} onOpen={(id) => setOpen({ kind: 'assessment', id })} />

      <div className="rc-info">
        <b>Importação assistida</b>
        <span>Os candidatos chegam pelo robô de importação, que lê os e-mails da vaga. O botão Atualizar consulta a base salva; não busca novos e-mails.</span>
      </div>

      <div className="rc-controls">
        <div className="field">
          <label htmlFor={`${ids}-selection`}>Seleção</label>
          <select id={`${ids}-selection`} value={filters.selection} onChange={(event) => setParam('selection', event.target.value)}>
            <option value="">Todas as seleções</option>
            {(selections.data ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
        </div>
        <div>
          <span className="rc-label" id={`${ids}-base`}>
            Base da vaga
          </span>
          <div className="rc-base" role="group" aria-labelledby={`${ids}-base`}>
            {BASES.map((b) => (
              <button key={b} type="button" aria-pressed={filters.base === b} className={filters.base === b ? 'active' : ''} onClick={() => setParam('base', b === 'Olinda' ? '' : b)}>
                {b}
              </button>
            ))}
          </div>
        </div>
      </div>
      {selections.isError && <ErrorNotice error={selections.error} message="Não foi possível carregar as seleções. Os candidatos continuam disponíveis." />}
      <p className="rc-muted">
        <b>{filters.base}:</b> {address}. {RADIUS_NOTE}
      </p>

      <div className="rc-stats">
        {stats.map(([value, label]) => (
          <div key={label}>
            <strong>{value}</strong>
            <span>{label}</span>
          </div>
        ))}
      </div>
      {summary.isError && <ErrorNotice error={summary.error} />}

      <div className="field rc-search">
        <label htmlFor={`${ids}-search`}>Buscar candidato</label>
        <input
          id={`${ids}-search`}
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          maxLength={SEARCH_MAX}
          placeholder="Nome, bairro, resumo ou e-mail…"
          autoComplete="off"
          aria-describedby={search.trim() ? `${ids}-search-note` : undefined}
        />
        {search.trim() && (
          <small className="field-hint" id={`${ids}-search-note`}>
            Os contadores e o CSV seguem os filtros da tela, sem a busca.
          </small>
        )}
      </div>
      <div className="rc-bar">
        <div className="field">
          <label htmlFor={`${ids}-criterion`}>Critério</label>
          <select id={`${ids}-criterion`} value={filters.criterion} onChange={(event) => setParam('criterion', event.target.value === 'all' ? '' : event.target.value)}>
            {CRITERIA.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={`${ids}-status`}>Etapa</label>
          <select id={`${ids}-status`} value={filters.reviewStatus} onChange={(event) => setParam('status', event.target.value)}>
            <option value="">Todas</option>
            {CANDIDATE_STATUSES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>
        <details>
          <summary>Como funciona a ordem</summary>
          <p>
            Primeiro distância confirmada até 10 km; depois pendentes; por último acima de 10 km. Em cada grupo: experiência operacional até 45 pontos, ao menos
            um vínculo de 24 meses 40 pontos, superior concluído 15 ou cursando 10. Empates em ordem alfabética. A pontuação é uma regra de triagem, não uma
            previsão de desempenho.
          </p>
          <p>
            As durações são declaradas no currículo, não verificadas com empregadores. Promoções internas são agrupadas; temporários, aprendizagem e trabalho
            autônomo são contextualizados no parecer. Idade, foto, gênero e estado civil não pontuam. Ausências geram pendência; nenhuma recusa é automática.
          </p>
        </details>
      </div>
      {current && (
        <p className="rc-muted">
          Recorte: {current.periodLabel || current.since} · {current.messageCount ?? '—'} mensagens examinadas
          {current.notes ? ` · ${current.notes}` : ''}.
        </p>
      )}

      <CandidateList filters={filters} q={q} onOpen={(id) => setOpen({ kind: 'candidate', id })} />
      <ImportHistory selections={selections.data ?? []} />

      {open?.kind === 'candidate' && <CandidateDialog id={open.id} base={filters.base} editable={editable} onClose={() => setOpen(null)} onSaved={done} />}
      {open?.kind === 'assessment' && <AssessmentDialog id={open.id} editable={editable} onClose={() => setOpen(null)} onSaved={done} />}
      {open?.kind === 'settings' && <SettingsDialog onClose={() => setOpen(null)} onSaved={done} />}
      {open?.kind === 'import' && (
        <ImportDialog onClose={() => setOpen(null)} onImported={(r) => done(`${r.added} novos resultados; ${r.existing} já existentes preservados.`)} />
      )}
      {open?.kind === 'create' && (
        <CreateCandidateDialog selections={selections.data ?? []} onClose={() => setOpen(null)} onCreated={(name) => done(`${name} cadastrado na etapa A revisar.`)} />
      )}
    </section>
  );
}
