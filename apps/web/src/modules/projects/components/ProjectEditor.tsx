import { keepPreviousData, useInfiniteQuery, useMutation, useQueries, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { fieldErrors } from '../../../api/errors.ts';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { LeaveGuard } from '../../../components/LeaveGuard.tsx';
import { MutationError } from '../../../components/MutationError.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { EmptyState, ErrorState, LoadingState, LoadMore } from '../../../components/States.tsx';
import { formatBrl } from '../../../lib/money.ts';
import { reloadedMessage } from '../../../lib/rebase.ts';
import { useDebouncedValue } from '../../../lib/use-debounced-value.ts';
import { CheckField, Flash } from '../../catalog/components/parts.tsx';
import { finalizeProject, getProject, OFFERS_BATCH, offersQuery, productsQuery, projectsKeys, refreshPrices, reopenProject, updateProject, type PricesRefresh, type Project } from '../api.ts';
import { draftOf, gridGroups, includedItems, isDirty, itemErrors, MAX_ITEMS, rebaseProject, repricedMessage, subtotals, textErrors, toBody, type DraftItem, type ProjectDraft, type ProjectTexts } from '../draft.ts';
import { CustomerLink, ProjectFields } from './CustomerFields.tsx';
import { ExportMenu, ExportsList, useExport } from './Exports.tsx';
import { ItemsGrid } from './ItemsGrid.tsx';
import { MarkupPanel } from './MarkupPanel.tsx';
import { ConfirmDialog, StatusChip } from './parts.tsx';

const REASON = { label: 'Justificativa', hint: 'De 10 a 500 caracteres. Fica registrada na auditoria.', min: 10, max: 500 };

/** O resultado de "Atualizar preços" (RN-127). */
function RefreshResult({ result, onClose }: { result: PricesRefresh; onClose: () => void }) {
  const { changed, unavailable } = result;
  return (
    <div className="panel project-refresh" role="status">
      <strong>{changed.length ? `${changed.length === 1 ? '1 preço atualizado' : `${changed.length} preços atualizados`}.` : 'Os preços já estavam atualizados.'}</strong>
      {changed.length > 0 && (
        <ul>
          {changed.map((item) => (
            <li key={item.productId}>
              {item.productName}: {formatBrl(item.oldCatalogUnitPriceCents)} → {formatBrl(item.catalogUnitPriceCents)}
              {item.oldUnitPriceCents === item.unitPriceCents && ` (o valor editado, ${formatBrl(item.unitPriceCents)}, foi mantido)`}
            </li>
          ))}
        </ul>
      )}
      {unavailable.length > 0 && (
        <>
          <p>Sem oferta ativa, ficaram com o preço que tinham:</p>
          <ul>
            {unavailable.map((item) => (
              <li key={item.productId}>
                {item.productName} ({item.supplierName})
              </li>
            ))}
          </ul>
        </>
      )}
      <button type="button" className="text-link" onClick={onClose}>
        Fechar
      </button>
    </div>
  );
}

/**
 * A tela do projeto (RF-122 a RF-127). Edita uma cópia da versão salva; Próxima, Exportar, Finalizar e Atualizar preços
 * só valem sem nada pendente. Num `409`, a versão atual entra por baixo do que a pessoa mudou.
 */
export function ProjectEditor({ opened, canEdit, canLinkCustomer }: { opened: Project; canEdit: boolean; canLinkCustomer: boolean }) {
  const queryClient = useQueryClient();
  const location = useLocation();
  const searchId = useId();
  const reasonId = useId();
  const root = useRef<HTMLDivElement>(null);
  const [saved, setSaved] = useState(opened);
  const savedDraft = useMemo(() => draftOf(saved), [saved]);
  const [draft, setDraft] = useState<ProjectDraft>(savedDraft);
  const [flash, setFlash] = useState<string | null>(null);
  const [refreshed, setRefreshed] = useState<PricesRefresh | null>(null);
  const [asking, setAsking] = useState<'reopen' | 'discard' | null>(null);
  const [search, setSearch] = useState('');
  const [onlyIncluded, setOnlyIncluded] = useState(savedDraft.items.length > 0);
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  /** Muda a cada Salvar recusado: o foco vai ao primeiro campo com erro. */
  const [refused, setRefused] = useState(0);
  const q = useDebouncedValue(search.trim());
  // A pessoa pode continuar digitando enquanto a gravação corre: o rascunho é o do último desenho.
  const latest = useRef(draft);
  useLayoutEffect(() => {
    latest.current = draft;
  }, [draft]);

  const finalized = saved.status === 'finalized';
  const readOnly = finalized || !canEdit;
  const dirty = useMemo(() => isDirty(draft, savedDraft), [draft, savedDraft]);

  /** A versão nova da API entra; o que mudou desde `from` fica. */
  function adopt(fresh: Project, from: ProjectDraft) {
    const result = rebaseProject(from, latest.current, draftOf(fresh));
    setSaved(fresh);
    // Ir às fotos e voltar usa o cache: sem isto, a tela reabriria com a versão antiga. Se a tela já
    // saiu, não recria o cache: o projeto é lido de novo ao abrir.
    queryClient.setQueryData<Project>(projectsKeys.project(fresh.id), (current) => current && fresh);
    void queryClient.invalidateQueries({ queryKey: projectsKeys.lists });
    return result;
  }
  const save = useMutation({
    mutationFn: ({ sent }: { sent: ProjectDraft }) => updateProject(saved.id, toBody(sent, saved.revision)),
    onSuccess: (fresh, { sent }) => {
      const { draft: next } = adopt(fresh, sent);
      // Os desmarcados saem da grade; o que foi desmarcado durante a gravação ainda está por salvar.
      const wasIn = new Set(includedItems(sent).map((item) => item.productId));
      setDraft({ ...next, items: next.items.filter((item) => item.included || wasIn.has(item.productId)) });
      setFlash(`Projeto salvo.${repricedMessage(sent, draftOf(fresh))}`);
    },
  });
  const act = useMutation({
    mutationFn: async (kind: 'refresh' | 'finalize') => (kind === 'refresh' ? refreshPrices(saved.id, saved.revision) : { project: await finalizeProject(saved.id, saved.revision) }),
    onSuccess: (result) => {
      setDraft(adopt(result.project, savedDraft).draft);
      if ('changed' in result) setRefreshed(result);
      else setFlash('Projeto finalizado. Os dados e os itens ficam só para leitura.');
    },
  });
  const reload = useMutation({
    mutationFn: () => getProject(saved.id),
    onSuccess: (fresh) => {
      const result = adopt(fresh, savedDraft);
      setDraft(result.draft);
      save.reset();
      act.reset();
      setFlash(fresh.status === 'finalized' && !finalized ? 'O projeto foi finalizado em outra sessão. Reabra-o para salvar o que você mudou.' : reloadedMessage(result));
    },
  });
  const exporting = useExport(saved.id);
  const busy = save.isPending || act.isPending || reload.isPending;

  // ── grade ──
  const searching = !readOnly && !onlyIncluded;
  const products = useInfiniteQuery({ ...productsQuery(q), enabled: searching, placeholderData: keepPreviousData });
  const found = useMemo(() => (searching ? (products.data?.pages.flatMap((page) => page.items) ?? []) : null), [searching, products.data]);
  const batches = useMemo(() => {
    const ids = readOnly ? [] : savedDraft.items.map((item) => item.productId).sort();
    return Array.from({ length: Math.ceil(ids.length / OFFERS_BATCH) }, (_, i) => ids.slice(i * OFFERS_BATCH, (i + 1) * OFFERS_BATCH).join(','));
  }, [readOnly, savedDraft]);
  const offers = useQueries({ queries: batches.map((ids) => offersQuery(ids)), combine: (results) => ({ items: results.flatMap((r) => r.data ?? []), error: results.find((r) => r.error)?.error ?? null }) });
  const productsById = useMemo(() => new Map([...(found ?? []), ...offers.items].map((product) => [product.productId, product])), [found, offers.items]);
  const groups = useMemo(() => gridGroups(draft.items, found, q), [draft.items, found, q]);
  const savedById = useMemo(() => new Map(savedDraft.items.map((item) => [item.productId, item])), [savedDraft]);
  const totals = useMemo(() => subtotals(draft.items), [draft.items]);
  const included = includedItems(draft);
  const badItems = included.filter((item) => Object.keys(itemErrors(item)).length > 0).length;

  const onItem = useCallback((next: DraftItem) => {
    setDraft((current) => {
      const at = current.items.findIndex((item) => item.productId === next.productId);
      return { ...current, items: at < 0 ? [...current.items, next] : current.items.with(at, next) };
    });
  }, []);
  const onTexts = (patch: Partial<ProjectTexts>) => setDraft((current) => ({ ...current, ...patch }));
  const onToggle = (categoryId: string, open: boolean) =>
    setClosed((current) => {
      if (current.has(categoryId) !== open) return current;
      const next = new Set(current);
      if (open) next.delete(categoryId);
      else next.add(categoryId);
      return next;
    });

  // ── erros ──
  const fromApi = fieldErrors(save.error);
  const sentItems = save.variables ? includedItems(save.variables.sent) : [];
  const serverErrors = new Map(
    Object.entries(fromApi).flatMap(([field, message]) => {
      const at = /^items\.(\d+)\./.exec(field)?.[1];
      const item = at === undefined ? undefined : sentItems[Number(at)];
      return item ? [[item.productId, message] as const] : [];
    }),
  );
  const missing = textErrors(draft);
  useEffect(() => {
    if (refused > 0) root.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [refused]);

  function submit() {
    if (busy) return;
    setFlash(null);
    setRefreshed(null);
    save.reset();
    if (badItems > 0) {
      // O item com erro pode estar fora da busca ou num grupo fechado.
      setSearch('');
      setOnlyIncluded(true);
      setClosed(new Set());
    }
    if (badItems > 0 || Object.keys(missing).length > 0) setRefused((count) => count + 1);
    else if (included.length <= MAX_ITEMS) save.mutate({ sent: draft });
  }
  function run(kind: 'refresh' | 'finalize') {
    setFlash(null);
    setRefreshed(null);
    act.mutate(kind);
  }

  const pending = !readOnly && dirty;
  const blocked = dirty || busy;
  const back = (location.state as { search?: string } | null)?.search ?? '';
  const hint =
    finalized && dirty
      ? 'Reabra o projeto para salvar o que você mudou.'
      : included.length > MAX_ITEMS
        ? `São ${included.length} itens. O limite é de ${MAX_ITEMS} por projeto.`
        : badItems > 0
          ? `${badItems === 1 ? '1 item precisa' : `${badItems} itens precisam`} de correção antes de salvar.`
          : dirty
            ? 'Há alterações por salvar. Salve para avançar, exportar ou finalizar.'
            : null;

  return (
    <div ref={root}>
      <LeaveGuard when={dirty} />
      <Link className="text-link catalog-back" to={`/projects${back}`}>
        ← Projetos
      </Link>
      <PageHead
        eyebrow={`PROJETO ${saved.number}`}
        title={saved.name}
        subtitle={saved.customer.name}
        actions={
          canEdit &&
          (finalized ? (
            <button type="button" className="button secondary" disabled={busy} onClick={() => setAsking('reopen')}>
              Reabrir
            </button>
          ) : (
            <>
              <button type="button" className="button secondary" aria-describedby={dirty ? reasonId : undefined} disabled={blocked || saved.groups.length === 0} onClick={() => run('refresh')}>
                <Icon name="refresh" size={15} /> Atualizar preços
              </button>
              <button type="button" className="button secondary" aria-describedby={dirty ? reasonId : undefined} disabled={blocked} onClick={() => run('finalize')}>
                Finalizar
              </button>
            </>
          ))
        }
      />
      <p className="project-status">
        <StatusChip project={saved} />
        {readOnly && <span>{finalized ? 'Finalizado: dados e itens só para leitura.' : 'Você pode consultar, mas não alterar.'}</span>}
      </p>
      <Flash>{flash}</Flash>
      {refreshed && <RefreshResult result={refreshed} onClose={() => setRefreshed(null)} />}
      {[save.error, act.error].map((error, i) => error && <MutationError key={i} error={error} onReload={() => reload.mutate()} reloading={reload.isPending} conflictHint="O que você mudou continua na tela. Recarregue para trazer a versão atual antes de salvar de novo." />)}
      {reload.error && <ErrorNotice error={reload.error} />}
      {exporting.error && <ErrorNotice error={exporting.error} />}

      <section className="panel project-data">
        <h2 className="catalog-heading">Dados do cliente</h2>
        {!readOnly && canLinkCustomer && <CustomerLink customerId={draft.customerId} onChange={onTexts} />}
        <ProjectFields draft={draft} readOnly={readOnly} errors={{ ...fromApi, ...(refused > 0 ? missing : {}) }} onChange={onTexts} />
      </section>

      <section className="project-section">
        <h2 className="catalog-heading">Itens</h2>
        <div className="toolbar">
          <label className="search-wrap" htmlFor={searchId}>
            <Icon name="search" size={18} />
            <span className="sr-only">Buscar produtos</span>
            <input id={searchId} type="search" value={search} onChange={(event) => setSearch(event.target.value)} maxLength={120} placeholder="Buscar por nome, marca, modelo, EAN ou código…" autoComplete="off" />
          </label>
          {!readOnly && (
            <div className="project-archived">
              <CheckField label="Só incluídos" checked={onlyIncluded} onChange={setOnlyIncluded} />
            </div>
          )}
        </div>
        {!readOnly && <MarkupPanel items={draft.items} onItems={(change) => setDraft((current) => ({ ...current, items: change(current.items) }))} />}
        {searching && !products.isPending && (products.isPlaceholderData || search.trim() !== q) && (
          <p className="search-status" role="status">
            Buscando…
          </p>
        )}
        {offers.error && <ErrorNotice error={offers.error} />}
        {searching && products.isError && !products.data && <ErrorState error={products.error} onRetry={() => void products.refetch()} retrying={products.isFetching} />}
        <ItemsGrid groups={groups} closed={closed} onToggle={onToggle} savedById={savedById} productsById={productsById} serverErrors={serverErrors} readOnly={readOnly} onItem={onItem} />
        {searching && products.isPending ? (
          <LoadingState label="Carregando produtos…" />
        ) : (
          groups.length === 0 &&
          !products.isError && (
            <EmptyState title={q ? 'Nenhum item encontrado.' : searching ? 'O catálogo ainda não tem produtos com preço.' : 'O projeto não tem itens.'} icon="search">
              {!readOnly && onlyIncluded ? 'Desmarque “Só incluídos” para buscar no catálogo.' : null}
            </EmptyState>
          )
        )}
        {searching && <LoadMore hasNextPage={products.hasNextPage} isFetchingNextPage={products.isFetchingNextPage} fetchNextPage={products.fetchNextPage} error={products.isFetchNextPageError ? products.error : null} />}
      </section>

      <ExportsList projectId={saved.id} revision={saved.revision} />

      <div className="project-foot" role="region" aria-label="Subtotais e ações">
        <dl>
          <div>
            <dt>Subtotal Gold</dt>
            <dd>{formatBrl(dirty ? totals.gold : saved.subtotalGoldCents)}</dd>
          </div>
          <div>
            <dt>Subtotal Premium</dt>
            <dd>{formatBrl(dirty ? totals.premium : saved.subtotalPremiumCents)}</dd>
          </div>
        </dl>
        <p id={reasonId} className={badItems > 0 ? 'form-error' : 'project-hint'} role="status">
          {hint}
        </p>
        <div className="project-foot-actions">
          {dirty && (
            <button type="button" className="button secondary" disabled={busy} onClick={() => setAsking('discard')}>
              Descartar
            </button>
          )}
          {canEdit && <ExportMenu disabled={blocked} run={exporting} reasonId={dirty ? reasonId : undefined} />}
          {blocked ? (
            <button type="button" className="button secondary" aria-describedby={dirty ? reasonId : undefined} disabled>
              Próxima
            </button>
          ) : (
            <Link className="button secondary" to={`/projects/${saved.id}/fotos`}>
              Próxima
            </Link>
          )}
          {!readOnly && (
            <button type="button" className="button primary" disabled={!pending || busy} onClick={submit}>
              {save.isPending ? 'Salvando…' : 'Salvar'}
            </button>
          )}
        </div>
      </div>

      {asking === 'reopen' && (
        <ConfirmDialog
          title="Reabrir o projeto?"
          confirmLabel="Reabrir projeto"
          reason={REASON}
          action={async (reason) => {
            const fresh = await reopenProject(saved.id, saved.revision, reason);
            setDraft(adopt(fresh, savedDraft).draft);
          }}
          onDone={() => {
            setAsking(null);
            setFlash('Projeto reaberto. Os dados e os itens podem ser alterados.');
          }}
          onClose={() => setAsking(null)}
        >
          Ele volta a rascunho{saved.archivedAt ? ' e para a lista de projetos' : ''}. As exportações já feitas continuam no histórico.
        </ConfirmDialog>
      )}
      {asking === 'discard' && (
        <ConfirmDialog
          title="Descartar as alterações?"
          confirmLabel="Descartar alterações"
          danger
          action={async () => {
            setDraft(savedDraft);
            setRefused(0);
            save.reset();
          }}
          onDone={() => setAsking(null)}
          onClose={() => setAsking(null)}
        >
          O projeto volta a ficar como foi salvo da última vez.
        </ConfirmDialog>
      )}
    </div>
  );
}
