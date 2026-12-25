import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { isApiError } from '../../../api/errors.ts';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { LeaveGuard } from '../../../components/LeaveGuard.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { ErrorState, LoadingState } from '../../../components/States.tsx';
import { applyImport, catalogKeys, categoriesQuery, previewImport, type ApplyImport, type ImportMapping, type ImportPreview, type ImportResult, type Supplier } from '../api.ts';
import { ColumnsStep } from './ColumnsStep.tsx';
import { FileStep } from './FileStep.tsx';
import { groupRows, keepDecisions, planTotals, toApplyBody, type Decisions } from './review.ts';
import { ReviewStep } from './ReviewStep.tsx';

const STEPS = ['Fornecedor e arquivo', 'Colunas', 'Conferência', 'Confirmação'] as const;

/** O que a importação vai fazer (antes) ou fez (depois): os mesmos números, com os mesmos nomes. */
function Totals({ totals }: { totals: ImportResult }) {
  const lines: readonly (readonly [string, number])[] = [
    ['Produtos criados', totals.productsCreated],
    ['Ofertas novas', totals.offersCreated],
    ['Preços alterados', totals.pricesChanged],
    ['Ofertas reativadas', totals.offersReactivated],
    ['Ofertas desativadas', totals.offersDeactivated],
    ['Sem mudança', totals.unchanged],
    ['Linhas ignoradas', totals.skipped],
    ['Linhas com erro, fora da importação', totals.errors],
  ];
  return (
    <dl className="catalog-details">
      {lines.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value.toLocaleString('pt-BR')}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Importação da planilha de um fornecedor, em quatro passos (RF-107 a RF-109). O arquivo fica na memória da página: dá
 * para refazer a conferência, se ela expirar ou o catálogo mudar, sem perder as escolhas.
 */
export function ImportPage() {
  const queryClient = useQueryClient();
  const categories = useQuery(categoriesQuery());
  const [step, setStep] = useState(0);
  const [source, setSource] = useState<{ supplier: Supplier; file: File } | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [decisions, setDecisions] = useState<Decisions>({});
  const [missingOffers, setMissingOffers] = useState<ApplyImport['missingOffers']>('keep');
  const [defaultCategoryId, setDefaultCategoryId] = useState('');
  const [redone, setRedone] = useState<'kept' | 'reset' | null>(null);
  const groups = useMemo(() => groupRows(preview?.rows ?? []), [preview]);

  const read = useMutation({
    mutationFn: async ({ supplier, file, mapping }: { supplier: Supplier; file: File; mapping: Parameters<typeof previewImport>[2] }) => {
      // Uma cópia: se o arquivo for alterado no disco, o navegador recusa ler o original de novo.
      const copy = source?.file === file ? file : new File([await file.arrayBuffer()], file.name, { type: file.type });
      return { supplier, file: copy, preview: await previewImport(supplier.id, copy, mapping) };
    },
    onSuccess: (result) => {
      setSource({ supplier: result.supplier, file: result.file });
      setPreview(result.preview);
    },
  });
  const apply = useMutation({
    mutationFn: ({ id, body }: { id: string; body: ApplyImport }) => applyImport(id, body),
    // Também na falha: sem resposta, a importação pode ter sido gravada.
    onSettled: () => queryClient.invalidateQueries({ queryKey: catalogKeys.all }),
  });

  // Cada passo começa pelo título dele, para o teclado e o leitor de tela. Na abertura, o foco fica com o navegador.
  const headingRef = useRef<HTMLHeadingElement>(null);
  const position = apply.isSuccess ? 'done' : step;
  const shown = useRef<typeof position>(0);
  useEffect(() => {
    if (shown.current !== position) headingRef.current?.focus();
    shown.current = position;
  }, [position]);

  // Ao voltar para as colunas, as escolhas feitas ainda valem.
  const unsaved = (step >= 2 || Object.keys(decisions).length > 0) && !apply.isSuccess;

  function go(next: number) {
    read.reset();
    apply.reset();
    setRedone(null);
    setStep(next);
  }

  function start(supplier: Supplier, file: File) {
    read.mutate(
      { supplier, file, mapping: null },
      {
        onSuccess: () => {
          setDecisions({});
          setMissingOffers('keep');
          setDefaultCategoryId('');
          go(1);
        },
      },
    );
  }

  function associate(columns: ImportMapping) {
    if (!source || !preview) return;
    const same = Object.keys({ ...columns, ...preview.mapping }).every((key) => columns[key as keyof ImportMapping] === preview.mapping[key as keyof ImportMapping]);
    if (preview.importId && same) return go(2);
    // Outras colunas mudam o que cada linha é: as escolhas anteriores não valem.
    read.mutate({ ...source, mapping: { columns, headerLine: preview.headerLine } }, { onSuccess: () => { setDecisions({}); setMissingOffers('keep'); go(2); } });
  }

  function redo() {
    if (!source || !preview) return;
    read.mutate(
      { ...source, mapping: { columns: preview.mapping, headerLine: preview.headerLine } },
      {
        onSuccess: (result) => {
          setDecisions((current) => keepDecisions(current, result.preview));
          // "Desativar todas" foi escolhido para a lista de antes.
          const offers = (list: ImportPreview) => list.missingOffers.map((offer) => offer.offerId).sort().join();
          const reset = missingOffers === 'deactivate' && offers(preview) !== offers(result.preview);
          if (reset) setMissingOffers('keep');
          go(2);
          setRedone(reset ? 'reset' : 'kept');
        },
      },
    );
  }

  const conflict = isApiError(apply.error) && apply.error.status === 409;
  const title = apply.isSuccess ? 'Importação concluída' : STEPS[step]!;

  return (
    <>
      <LeaveGuard when={unsaved} />
      <Link className="text-link catalog-back" to="/catalog">
        ← Catálogo
      </Link>
      <PageHead eyebrow="CATÁLOGO" title="Importar planilha" subtitle={source && step > 0 ? `Preços de ${source.supplier.name}.` : 'Atualize os preços de um fornecedor pela planilha dele.'} />
      <ol className="import-steps" aria-label="Passos da importação">
        {STEPS.map((label, i) => (
          <li key={label} aria-current={!apply.isSuccess && i === step ? 'step' : undefined} className={i < step || apply.isSuccess ? 'done' : undefined}>
            {i + 1}. {label}
          </li>
        ))}
      </ol>
      <h2 ref={headingRef} tabIndex={-1} className="catalog-heading">
        {title}
      </h2>

      {apply.isSuccess ? (
        <section className="panel import-panel">
          <Totals totals={apply.data} />
          <div className="import-foot">
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                setSource(null);
                setPreview(null);
                setDecisions({});
                go(0);
              }}
            >
              Importar outra planilha
            </button>
            <Link className="button primary" to={`/catalog?supplierId=${source?.supplier.id ?? ''}`}>
              Ver os produtos do fornecedor
            </Link>
          </div>
        </section>
      ) : step === 0 || !preview || !source ? (
        <FileStep initial={source?.supplier ?? null} sending={read.isPending} error={read.error} onSubmit={start} />
      ) : step === 1 ? (
        <ColumnsStep preview={preview} sending={read.isPending} error={read.error} onBack={() => go(0)} onSubmit={associate} />
      ) : categories.isPending ? (
        <LoadingState label="Carregando categorias…" />
      ) : !categories.data ? (
        <ErrorState error={categories.error} onRetry={() => void categories.refetch()} retrying={categories.isFetching} />
      ) : step === 2 ? (
        <>
          {redone && (
            <div className="notice blue" role="status">
              Conferência refeita com o catálogo atual. Suas escolhas foram mantidas onde ainda cabem.{redone === 'reset' && ' A lista de ofertas que não vieram na planilha mudou: escolha de novo se quer desativá-las.'} Revise antes de continuar.
            </div>
          )}
          <ReviewStep
            preview={preview}
            groups={groups}
            supplierId={source.supplier.id}
            categories={categories.data}
            decisions={decisions}
            setDecisions={setDecisions}
            missingOffers={missingOffers}
            setMissingOffers={setMissingOffers}
            defaultCategoryId={defaultCategoryId}
            setDefaultCategoryId={setDefaultCategoryId}
            onBack={() => go(1)}
            onContinue={() => go(3)}
          />
        </>
      ) : (
        <section className="panel import-panel">
          <p className="import-hint">
            Ao confirmar, tudo é gravado de uma vez. Se algo falhar, nada muda.
          </p>
          <Totals totals={planTotals(groups, decisions, preview.missingOffers.length, missingOffers)} />
          {apply.isError && (
            <ErrorNotice error={apply.error}>
              {conflict && (
                <>
                  <p>Nada foi gravado agora. Refaça a conferência com o mesmo arquivo: suas escolhas ficam.</p>
                  <button type="button" className="button secondary" disabled={read.isPending} onClick={redo}>
                    {read.isPending ? 'Refazendo…' : 'Refazer a conferência'}
                  </button>
                </>
              )}
            </ErrorNotice>
          )}
          {read.isError && <ErrorNotice error={read.error} />}
          <div className="import-foot">
            <button type="button" className="button secondary" disabled={apply.isPending || read.isPending} onClick={() => go(2)}>
              Voltar
            </button>
            <button
              type="button"
              className="button primary"
              disabled={apply.isPending || read.isPending || conflict}
              onClick={() => apply.mutate({ id: preview.importId!, body: toApplyBody(preview.rows, decisions, missingOffers, defaultCategoryId) })}
            >
              {apply.isPending ? 'Importando…' : 'Confirmar importação'}
            </button>
          </div>
        </section>
      )}
    </>
  );
}
