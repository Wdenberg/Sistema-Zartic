import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { isApiError } from '../../../api/errors.ts';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { LeaveGuard } from '../../../components/LeaveGuard.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { ErrorState, LoadingState } from '../../../components/States.tsx';
import { applyTable, catalogKeys, categoriesQuery, markupGroupsQuery, previewTable, suppliersQuery, type TablePreview } from '../api.ts';
import { initialDecisions, keepTableDecisions, tableTotals, toTableBody, type TableDecisions, type TableMapping } from './table.ts';
import { TableColumnsStep, TableFileStep, TableGroupsStep, TableReviewStep, TableSuppliersStep } from './TableSteps.tsx';

const STEPS = ['Arquivo', 'Colunas', 'Fornecedores', 'Categorias e markup', 'Conferência', 'Confirmação'] as const;

function Numbers({ lines }: { lines: readonly (readonly [string, number])[] }) {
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
 * Importação da tabela de preços geral, com vários fornecedores (RF-110, RF-111). O arquivo fica na memória da página:
 * se o catálogo mudar antes de confirmar, a conferência é refeita e as escolhas ficam.
 */
export function TablePage() {
  const queryClient = useQueryClient();
  const categories = useQuery(categoriesQuery());
  const suppliers = useQuery(suppliersQuery());
  const markups = useQuery(markupGroupsQuery());
  const [step, setStep] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<TablePreview | null>(null);
  const [decisions, setDecisions] = useState<TableDecisions | null>(null);
  const [redone, setRedone] = useState(false);

  const read = useMutation({
    mutationFn: async ({ source, options }: { source: File; options: Parameters<typeof previewTable>[1] }) => {
      // Uma cópia: se o arquivo for alterado no disco, o navegador recusa ler o original de novo.
      const copy = source === file ? source : new File([await source.arrayBuffer()], source.name, { type: source.type });
      return { copy, result: await previewTable(copy, options) };
    },
    onSuccess: ({ copy, result }) => {
      setFile(copy);
      setPreview(result);
    },
  });
  const apply = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Parameters<typeof applyTable>[1] }) => applyTable(id, body),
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

  function go(next: number) {
    read.reset();
    apply.reset();
    setRedone(false);
    setStep(next);
  }
  const failed = [categories, suppliers, markups].find((query) => query.isError && !query.data);
  if (failed) return <ErrorState error={failed.error} onRetry={() => void failed.refetch()} retrying={failed.isFetching} />;
  if (!categories.data || !suppliers.data || !markups.data) return <LoadingState label="Carregando…" />;
  const cats = categories.data;

  const open = (source: File) => read.mutate({ source, options: null }, { onSuccess: () => { setDecisions(null); go(1); } });
  const changeSheet = (sheet: string) => read.mutate({ source: file!, options: { sheet, mapping: null } }, { onSuccess: () => setDecisions(null) });
  function associate(columns: TableMapping) {
    const same = Object.keys({ ...columns, ...preview!.mapping }).every((key) => columns[key as keyof TableMapping] === preview!.mapping[key as keyof TableMapping]);
    if (preview!.importId && same) {
      setDecisions((current) => current ?? initialDecisions(preview!, cats));
      return go(2);
    }
    // Outras colunas mudam o que cada linha é: as escolhas anteriores não valem.
    read.mutate({ source: file!, options: { sheet: preview!.sheet, mapping: { columns, headerLine: preview!.headerLine } } }, { onSuccess: ({ result }) => { setDecisions(initialDecisions(result, cats)); go(2); } });
  }
  function redo() {
    read.mutate(
      { source: file!, options: { sheet: preview!.sheet, mapping: { columns: preview!.mapping, headerLine: preview!.headerLine } } },
      {
        onSuccess: ({ result }) => {
          setDecisions((current) => (current ? keepTableDecisions(current, result, cats) : initialDecisions(result, cats)));
          go(3);
          setRedone(true);
        },
      },
    );
  }

  const conflict = isApiError(apply.error) && apply.error.status === 409;
  const shared = preview && decisions && { preview, decisions, setDecisions: (update: (current: TableDecisions) => TableDecisions) => setDecisions((current) => current && update(current)) };
  const totals = shared && step === 5 && !apply.isSuccess ? tableTotals(preview, decisions) : null;

  return (
    <>
      <LeaveGuard when={decisions !== null && !apply.isSuccess} />
      <Link className="text-link catalog-back" to="/catalog">
        ← Catálogo
      </Link>
      <PageHead
        eyebrow="CATÁLOGO"
        title="Importar tabela de preços"
        subtitle={preview && step > 0 ? preview.fileName : 'Traz da planilha geral os fornecedores, os produtos, os custos e o markup.'}
        actions={step === 0 && <Link className="button secondary" to="/catalog/importar">Planilha de um fornecedor</Link>}
      />
      <ol className="import-steps" aria-label="Passos da importação">
        {STEPS.map((label, i) => (
          <li key={label} aria-current={!apply.isSuccess && i === step ? 'step' : undefined} className={i < step || apply.isSuccess ? 'done' : undefined}>
            {i + 1}. {label}
          </li>
        ))}
      </ol>
      <h2 ref={headingRef} tabIndex={-1} className="catalog-heading">
        {apply.isSuccess ? 'Importação concluída' : STEPS[step]}
      </h2>
      {redone && (
        <div className="notice blue" role="status">
          Conferência refeita com o catálogo atual. Suas escolhas foram mantidas onde ainda cabem. Revise antes de continuar.
        </div>
      )}

      {apply.isSuccess ? (
        <section className="panel import-panel">
          <Numbers
            lines={[
              ['Fornecedores cadastrados', apply.data.suppliersCreated],
              ['Categorias criadas', apply.data.categoriesCreated],
              ['Produtos criados', apply.data.productsCreated],
              ['Custos incluídos', apply.data.offersCreated],
              ['Custos alterados', apply.data.pricesChanged],
              ['Sem mudança', apply.data.unchanged],
              ['Linhas de fora', apply.data.skipped],
              ['Linhas com erro', apply.data.errors],
            ]}
          />
          <div className="import-foot">
            <Link className="button secondary" to="/catalog/fornecedores">
              Ver os fornecedores
            </Link>
            <Link className="button primary" to="/catalog">
              Ver os produtos
            </Link>
          </div>
        </section>
      ) : step === 0 || !preview ? (
        <TableFileStep sending={read.isPending} error={read.error} onSubmit={open} />
      ) : step === 1 || !shared ? (
        <TableColumnsStep key={`${preview.sheet}-${preview.headerLine}`} preview={preview} sending={read.isPending} error={read.error} onBack={() => go(0)} onSheet={changeSheet} onSubmit={associate} />
      ) : step === 2 ? (
        <TableSuppliersStep {...shared} suppliers={suppliers.data} onBack={() => go(1)} onContinue={() => go(3)} />
      ) : step === 3 ? (
        <TableGroupsStep {...shared} categories={cats} markups={markups.data} onBack={() => go(2)} onContinue={() => go(4)} />
      ) : step === 4 ? (
        <TableReviewStep {...shared} onBack={() => go(3)} onContinue={() => go(5)} />
      ) : (
        <section className="panel import-panel">
          <p className="import-hint">Ao confirmar, tudo é gravado de uma vez. Se algo falhar, nada muda.</p>
          {totals && (
            <Numbers
              lines={[
                ['Fornecedores novos', totals.suppliers],
                ['Produtos novos', totals.products],
                ['Custos novos', totals.costs],
                ['Custos alterados', totals.changed],
              ]}
            />
          )}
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
            <button type="button" className="button secondary" disabled={apply.isPending || read.isPending} onClick={() => go(4)}>
              Voltar
            </button>
            <button type="button" className="button primary" disabled={apply.isPending || read.isPending || conflict} onClick={() => apply.mutate({ id: preview.importId!, body: toTableBody(preview, decisions!) })}>
              {apply.isPending ? 'Importando…' : 'Confirmar importação'}
            </button>
          </div>
        </section>
      )}
    </>
  );
}
