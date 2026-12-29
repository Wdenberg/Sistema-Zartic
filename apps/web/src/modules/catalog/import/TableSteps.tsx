import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { Field } from '../../../components/Field.tsx';
import { formatDateTime } from '../../../lib/format.ts';
import { formatMarkup, MARKUP_ERROR, parseMarkup } from '../../../lib/markup.ts';
import { formatBrl } from '../../../lib/money.ts';
import type { Category, MarkupGroup, Supplier, TablePreview, TableRow } from '../api.ts';
import { CheckField } from '../components/parts.tsx';
import { Group } from './Group.tsx';
import { ProductPickerDialog } from './ProductPickerDialog.tsx';
import { fileProblem } from './review.ts';
import { canDecide, columnLabel, markupLabel, pendingMarkups, sectionCounts, splitSection, TABLE_FIELDS, TABLE_GROUPS, tableProblems, type CategoryPick, type TableDecisions, type TableMapping } from './table.ts';
import { VirtualTable } from './VirtualTable.tsx';

const many = (n: number) => n.toLocaleString('pt-BR');
const lines = (n: number) => `${many(n)} ${n === 1 ? 'linha' : 'linhas'}`;
type SetDecisions = (update: (current: TableDecisions) => TableDecisions) => void;
interface StepProps {
  preview: TablePreview;
  decisions: TableDecisions;
  setDecisions: SetDecisions;
  onBack: () => void;
  onContinue: () => void;
}

function Foot({ onBack, onContinue, disabled = false }: { onBack: () => void; onContinue: () => void; disabled?: boolean }) {
  return (
    <div className="import-foot">
      <button type="button" className="button secondary" onClick={onBack}>
        Voltar
      </button>
      <button type="button" className="button primary" disabled={disabled} onClick={onContinue}>
        Continuar
      </button>
    </div>
  );
}

/** O CSV perderia as fórmulas, de onde sai o markup. */
const tableProblem = (file: File) => (/\.csv$/i.test(file.name) ? 'Envie a planilha em .xlsx.' : fileProblem(file));

export function TableFileStep({ sending, error, onSubmit }: { sending: boolean; error: unknown; onSubmit: (file: File) => void }) {
  const id = useId();
  const [file, setFile] = useState<File | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (sending) return;
    const problem = file ? tableProblem(file) : 'Escolha a planilha.';
    setRefused(problem);
    if (file && !problem) onSubmit(file);
  }
  return (
    <form className="panel import-panel" onSubmit={submit} noValidate>
      <Field id={`${id}-file`} label="Tabela de preços" error={refused ?? undefined} hint=".xlsx, até 5 MB e 5.000 linhas. Com vários fornecedores na mesma planilha." required>
        {(props) => (
          <input
            {...props}
            type="file"
            accept=".xlsx"
            onChange={(event) => {
              const chosen = event.target.files?.[0] ?? null;
              setFile(chosen);
              setRefused(chosen && tableProblem(chosen));
            }}
          />
        )}
      </Field>
      {error ? <ErrorNotice error={error} /> : null}
      <div className="import-foot">
        <button type="submit" className="button primary" disabled={sending}>
          {sending ? 'Lendo a planilha…' : 'Continuar'}
        </button>
      </div>
    </form>
  );
}

/** Que coluna é o quê. As sem título aparecem pela letra do Excel e pelo conteúdo. */
export function TableColumnsStep({
  preview,
  sending,
  error,
  onBack,
  onSheet,
  onSubmit,
}: {
  preview: TablePreview;
  sending: boolean;
  error: unknown;
  onBack: () => void;
  onSheet: (sheet: string) => void;
  onSubmit: (mapping: TableMapping) => void;
}) {
  const id = useId();
  const [mapping, setMapping] = useState<TableMapping>(preview.mapping);
  const [refused, setRefused] = useState<Partial<Record<string, string>>>({});
  function submit(event: FormEvent) {
    event.preventDefault();
    if (sending) return;
    const used = Object.values(mapping).filter(Boolean);
    const found = Object.fromEntries(
      TABLE_FIELDS.flatMap(({ key, required }) => {
        const column = mapping[key];
        if (!column) return required ? [[key, 'Escolha a coluna.']] : [];
        return used.filter((other) => other === column).length > 1 ? [[key, 'Esta coluna já está em outro campo.']] : [];
      }),
    );
    setRefused(found);
    if (Object.keys(found).length === 0) onSubmit(mapping);
  }
  return (
    <form className="panel import-panel" onSubmit={submit} noValidate>
      <p className="import-hint">
        Títulos lidos na linha {preview.headerLine} de <strong>{preview.fileName}</strong>. As colunas sem título foram reconhecidas pelo conteúdo: confira cada uma.
      </p>
      <div className="form-grid">
        {preview.sheets.length > 1 && (
          <Field id={`${id}-sheet`} label="Aba da planilha" full>
            {(props) => (
              <select {...props} value={preview.sheet} disabled={sending} onChange={(event) => onSheet(event.target.value)}>
                {preview.sheets.map((sheet) => (
                  <option key={sheet}>{sheet}</option>
                ))}
              </select>
            )}
          </Field>
        )}
        {TABLE_FIELDS.map(({ key, label, required }) => (
          <Field key={key} id={`${id}-${key}`} label={required ? `${label} (obrigatório)` : label} error={refused[key]} required={required}>
            {(props) => (
              <select
                {...props}
                value={mapping[key] ?? ''}
                onChange={(event) => {
                  const { [key]: _old, ...rest } = mapping;
                  setMapping(event.target.value ? { ...rest, [key]: event.target.value } : rest);
                }}
              >
                <option value="">{required ? 'Escolha…' : 'Não importar'}</option>
                {preview.detectedColumns.map((column, i) =>
                  // Coluna vazia só atrapalha a escolha.
                  preview.columnSamples[i]!.length > 0 || mapping[key] === column ? (
                    <option key={column} value={column}>
                      {columnLabel(preview, i)}
                    </option>
                  ) : null,
                )}
              </select>
            )}
          </Field>
        ))}
      </div>
      {error ? <ErrorNotice error={error} /> : null}
      <div className="import-foot">
        <button type="button" className="button secondary" disabled={sending} onClick={onBack}>
          Voltar
        </button>
        <button type="submit" className="button primary" disabled={sending}>
          {sending ? 'Comparando com o catálogo…' : 'Continuar'}
        </button>
      </div>
    </form>
  );
}

export function TableSuppliersStep({ preview, decisions, setDecisions, suppliers, onBack, onContinue }: StepProps & { suppliers: readonly Supplier[] }) {
  // Primeiro os que têm nome parecido: são os que pedem atenção.
  const rows = [...preview.suppliers].sort((a, b) => Number(b.similar.length > 0) - Number(a.similar.length > 0) || a.name.localeCompare(b.name, 'pt-BR'));
  const registered = new Map(suppliers.map((s) => [s.id, `${s.code} · ${s.name}`]));
  const choose = (key: string, value: string) => setDecisions((current) => ({ ...current, suppliers: { ...current.suppliers, [key]: value } }));
  return (
    <>
      <section className="panel import-group">
        <p className="import-hint">
          Os novos entram com o código gerado na hora. Quando dois nomes são do mesmo fornecedor, escolha “É o mesmo que”. A escolha fica guardada para a próxima importação.
        </p>
        <VirtualTable
          caption="Fornecedores da planilha"
          head={['Nome na planilha', 'O que fazer']}
          rows={rows}
          render={(s) => {
            const suggested = new Set(s.similar.map((x) => x.supplierId));
            return {
              key: s.key,
              cells: [
                <>
                  <strong title={s.name}>{s.name}</strong>
                  <small>{lines(s.rows)}</small>
                  {s.similar.length > 0 && <small className="import-warning">Parecido com {s.similar.map((x) => x.name).join(', ')}</small>}
                </>,
                <div className="import-choice">
                  <select aria-label={`O que fazer com o fornecedor ${s.name}`} value={decisions.suppliers[s.key]} onChange={(event) => choose(s.key, event.target.value)}>
                    <option value="create">Cadastrar fornecedor</option>
                    <option value="skip">Ignorar as linhas dele</option>
                    {s.similar.map((x) =>
                      x.supplierId ? (
                        <option key={x.supplierId} value={`link:${x.supplierId}`}>
                          É o mesmo que {registered.get(x.supplierId) ?? x.name}
                        </option>
                      ) : (
                        <option key={x.key} value={`same:${x.key}`}>
                          É o mesmo que {x.name} (da planilha)
                        </option>
                      ),
                    )}
                    <optgroup label="Já cadastrados">
                      {suppliers
                        .filter((x) => !suggested.has(x.id))
                        .map((x) => (
                          <option key={x.id} value={`link:${x.id}`}>
                            {registered.get(x.id)}
                          </option>
                        ))}
                    </optgroup>
                  </select>
                </div>,
              ],
            };
          }}
        />
      </section>
      <Foot onBack={onBack} onContinue={onContinue} />
    </>
  );
}

/** Uma categoria que já existe ou o nome de uma nova. */
function CategoryChoice({ label, pick, categories, blank, onChange }: { label: string; pick: CategoryPick; categories: readonly Category[]; blank?: { value: string; text: string }; onChange: (pick: CategoryPick) => void }) {
  return (
    <div className="import-choice">
      <select aria-label={`Categoria ${label}`} value={pick.value} onChange={(event) => onChange({ ...pick, value: event.target.value })}>
        {blank && <option value={blank.value}>{blank.text}</option>}
        <option value="new">Criar categoria…</option>
        {categories.map((category) => (
          <option key={category.id} value={category.id}>
            {category.name}
          </option>
        ))}
      </select>
      {pick.value === 'new' && <input aria-label={`Nome da categoria ${label}`} maxLength={80} autoComplete="off" value={pick.name} onChange={(event) => onChange({ ...pick, name: event.target.value })} />}
    </div>
  );
}

export function TableGroupsStep({ preview, decisions, setDecisions, categories, markups, onBack, onContinue }: StepProps & { categories: readonly Category[]; markups: readonly MarkupGroup[] }) {
  const id = useId();
  const [split, setSplit] = useState('');
  const active = categories.filter((category) => category.active);
  const counts = sectionCounts(preview, decisions.sections);
  const sections = decisions.sections.map((section, i) => ({ ...section, i, count: counts[i]! })).filter((section) => section.count > 0);
  const problems = tableProblems(preview, decisions);
  const pending = pendingMarkups(preview);
  const line = Number(split);
  const canSplit = Number.isInteger(line) && line > preview.headerLine && line <= (preview.rows.at(-1)?.line ?? 0) && !decisions.sections.some((s) => s.line === line);

  return (
    <>
      <p className="import-expiry">Valem só para os produtos novos. Os que já estão no catálogo mantêm a categoria e o markup.</p>
      <Group title="Categoria de cada parte da planilha" count={sections.length} hint="Cada título da planilha começa uma parte. O nome sugerido pode ser trocado.">
        <VirtualTable
          caption="Categoria de cada parte da planilha"
          head={['Parte da planilha', 'Categoria']}
          rows={sections}
          render={(section) => ({
            key: section.line,
            cells: [
              <>
                <strong title={section.title}>{section.title}</strong>
                <small>
                  A partir da linha {section.line} · {many(section.count)} {section.count === 1 ? 'produto novo' : 'linhas de produto novo'}
                </small>
              </>,
              <CategoryChoice
                label={`da parte ${section.title}, linha ${section.line}`}
                pick={section}
                categories={active}
                {...(section.i > 0 ? { blank: { value: 'previous', text: 'A mesma da parte de cima' } } : {})}
                onChange={(pick) => setDecisions((current) => ({ ...current, sections: current.sections.map((s, i) => (i === section.i ? { ...s, value: pick.value, name: pick.name } : s)) }))}
              />,
            ],
          })}
        />
        <div className="import-bulk import-choice">
          <label htmlFor={`${id}-split`}>Falta uma divisão? Começar outra parte na linha</label>
          <input id={`${id}-split`} inputMode="numeric" maxLength={5} autoComplete="off" value={split} onChange={(event) => setSplit(event.target.value)} />
          <button
            type="button"
            className="button secondary"
            disabled={!canSplit}
            onClick={() => {
              setDecisions((current) => ({ ...current, sections: splitSection(current.sections, line) }));
              setSplit('');
            }}
          >
            Dividir
          </button>
        </div>
      </Group>

      <Group title="Tipos da planilha" count={preview.types.length} hint="Se escolhida, a categoria do tipo vale mais que a da parte.">
        <VirtualTable
          caption="Tipos da planilha"
          head={['Tipo', 'Categoria']}
          rows={preview.types}
          render={({ type, rows }) => ({
            key: type,
            cells: [
              <>
                <strong>{type}</strong>
                <small>{lines(rows)}</small>
              </>,
              <CategoryChoice
                label={`do tipo ${type}`}
                pick={decisions.types[type]!}
                categories={active}
                blank={{ value: '', text: 'A da parte da planilha' }}
                onChange={(pick) => setDecisions((current) => ({ ...current, types: { ...current.types, [type]: pick } }))}
              />,
            ],
          })}
        />
      </Group>

      <Group title="Markup dos produtos novos" count={pending.length} hint="Cada fórmula de venda da planilha usa uma célula de markup. Diga quanto ela vale.">
        <VirtualTable
          caption="Markup dos produtos novos"
          head={['Na planilha', 'Markup']}
          rows={pending}
          render={({ key, rows, examples }) => {
            const label = markupLabel(key);
            const choice = decisions.markups[key]!;
            const change = (patch: Partial<typeof choice>) => setDecisions((current) => ({ ...current, markups: { ...current.markups, [key]: { ...choice, ...patch } } }));
            const invalid = choice.value === 'own' && parseMarkup(choice.own) === null;
            return {
              key,
              cells: [
                <>
                  <strong>{label.charAt(0).toUpperCase() + label.slice(1)}</strong>
                  <small>{lines(rows)}</small>
                  <small title={examples.join(' · ')}>Ex.: {examples.join(' · ')}</small>
                </>,
                <>
                  <div className="import-choice">
                    <select aria-label={`Markup: ${label}`} value={choice.value} onChange={(event) => change({ value: event.target.value })}>
                      <option value="">Escolha…</option>
                      <option value="own">Digitar o número</option>
                      <option value="none">Sem markup</option>
                      {markups.map((group) => (
                        <option key={group.id} value={group.id}>
                          {group.name} ({formatMarkup(group.markupMillis)})
                        </option>
                      ))}
                    </select>
                    {choice.value === 'own' && <input aria-label={`Número do markup: ${label}`} aria-invalid={invalid || undefined} inputMode="decimal" maxLength={6} autoComplete="off" placeholder="1,6" value={choice.own} onChange={(event) => change({ own: event.target.value })} />}
                  </div>
                  {invalid && choice.own !== '' && <small className="form-error">{MARKUP_ERROR}</small>}
                </>,
              ],
            };
          }}
        />
      </Group>
      {problems.length > 0 && (
        <div className="import-hint" role="status">
          Para continuar:
          <ul className="import-problems">
            {problems.slice(0, 5).map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
            {problems.length > 5 && <li>e mais {problems.length - 5}.</li>}
          </ul>
        </div>
      )}
      <Foot onBack={onBack} onContinue={onContinue} disabled={problems.length > 0} />
    </>
  );
}

const cost = (cents: number | null) => (cents === null ? '—' : formatBrl(cents));

export function TableReviewStep({ preview, decisions, setDecisions, onBack, onContinue }: StepProps) {
  const [picking, setPicking] = useState<TableRow | null>(null);
  /** Os buscados não estão nas sugestões da linha: o nome vem da escolha. */
  const [names, setNames] = useState<Record<string, string>>({});
  const suppliers = new Map(preview.suppliers.map((s) => [s.name, s]));
  const decide = (line: number, value: string) =>
    setDecisions((current) => {
      const { [line]: _old, ...rest } = current.rows;
      return { ...current, rows: value ? { ...rest, [line]: value } : rest };
    });

  function action(row: TableRow): ReactNode {
    if (!canDecide(row)) return row.reason ?? '—';
    const chosen = decisions.rows[row.line] ?? '';
    if (row.status !== 'new_product') {
      return <CheckField label={<>Ignorar<span className="sr-only"> a linha {row.line}</span></>} checked={chosen === 'skip'} onChange={(on) => decide(row.line, on ? 'skip' : '')} />;
    }
    const options = row.suggestions.map((s) => [s.productId, s.brand ? `${s.name} (${s.brand})` : s.name] as const);
    return (
      <div className="import-choice">
        <select aria-label={`O que fazer com a linha ${row.line}, ${row.name}`} value={chosen} onChange={(event) => decide(row.line, event.target.value)}>
          <option value="">Criar produto</option>
          {options.map(([productId, name]) => (
            <option key={productId} value={productId}>
              Vincular a {name}
            </option>
          ))}
          {chosen && chosen !== 'skip' && !options.some(([productId]) => productId === chosen) && <option value={chosen}>Vincular a {names[chosen]}</option>}
          <option value="skip">Ignorar</option>
        </select>
        <button type="button" className="button secondary" aria-label={`Buscar produto para a linha ${row.line}`} onClick={() => setPicking(row)}>
          Buscar
        </button>
      </div>
    );
  }

  return (
    <>
      <p className="import-expiry">
        <strong>{preview.fileName}</strong>: {lines(preview.summary.total)}. Nada foi gravado ainda.
        {preview.expiresAt && ` Esta conferência vale até ${formatDateTime(preview.expiresAt)}.`}
      </p>
      {TABLE_GROUPS.map(({ status, title, hint, open }) => {
        const rows = preview.rows.filter((row) => row.status === status);
        return (
          <Group key={status} title={title} count={rows.length} hint={hint} open={open}>
            <VirtualTable
              caption={title}
              head={['Item da planilha', 'Fornecedor', 'Custo', status === 'new_product' || status === 'new_offer' || status === 'price_changed' ? 'O que fazer' : 'Motivo']}
              rows={rows}
              render={(row) => ({
                key: row.line,
                cells: [
                  <>
                    <strong title={row.name}>{row.name || '(sem nome)'}</strong>
                    <small>{[`Linha ${row.line}`, row.note].filter(Boolean).join(' · ')}</small>
                    {row.warnings.length > 0 && (
                      <small className="import-warning" title={row.warnings.join(' ')}>
                        {row.warnings.join(' ')}
                      </small>
                    )}
                  </>,
                  row.supplier || '—',
                  <>
                    <strong>{cost(row.costCents)}</strong>
                    {row.oldPriceCents !== null && row.oldPriceCents !== row.costCents && <small>No catálogo: {cost(row.oldPriceCents)}</small>}
                    <small>{row.date ? `Cotação de ${row.date.split('-').reverse().join('/')}` : 'Sem data'}</small>
                  </>,
                  action(row),
                ],
              })}
            />
          </Group>
        );
      })}
      <Foot onBack={onBack} onContinue={onContinue} />
      {picking && (
        <ProductPickerDialog
          row={picking}
          supplierId={suppliers.get(picking.supplier)?.supplierId ?? null}
          onClose={() => setPicking(null)}
          onPick={(product) => {
            setNames((current) => ({ ...current, [product.id]: product.name }));
            decide(picking.line, product.id);
            setPicking(null);
          }}
        />
      )}
    </>
  );
}
