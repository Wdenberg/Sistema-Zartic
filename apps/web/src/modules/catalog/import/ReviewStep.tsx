import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { Field } from '../../../components/Field.tsx';
import { downloadText } from '../../../lib/download.ts';
import { formatBrl } from '../../../lib/money.ts';
import type { ApplyImport, Category, ImportPreview, ImportRow } from '../api.ts';
import { CheckField } from '../components/parts.tsx';
import { ProductPickerDialog } from './ProductPickerDialog.tsx';
import { errorsCsv, repeatedLinks, undecided, variation, withoutCategory, type Decision, type Decisions, type Groups } from './review.ts';
import { VirtualTable } from './VirtualTable.tsx';

const price = (cents: number | null) => (cents === null ? '—' : formatBrl(cents));

/** Linha do arquivo, nome e código, com os avisos da API. */
const item = (row: ImportRow) => (
  <>
    <strong title={row.name}>{row.name || '(sem nome)'}</strong>
    <small>{[`Linha ${row.line}`, row.supplierCode, row.brand].filter(Boolean).join(' · ')}</small>
    {row.warnings.length > 0 && <small className="import-warning" title={row.warnings.join(' ')}>{row.warnings.join(' ')}</small>}
  </>
);

function Group({ title, count, hint, open = true, children }: { title: string; count: number; hint?: ReactNode; open?: boolean; children: ReactNode }) {
  if (count === 0) return null;
  return (
    <details className="panel import-group" open={open}>
      <summary>
        {title} <span className="chip blue">{count.toLocaleString('pt-BR')}</span>
      </summary>
      {hint && <div className="import-hint">{hint}</div>}
      {children}
    </details>
  );
}

/** O prazo é da API (RN-116). O relógio do computador pode estar errado: por ele só se avisa, nunca se bloqueia. */
function Expiry({ expiresAt }: { expiresAt: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);
  const minutes = Math.min(60, Math.ceil((Date.parse(expiresAt) - now) / 60_000));
  if (minutes <= 0) return <p className="import-expiry late">O prazo desta conferência deve ter acabado. Se for recusada, é só refazer: suas escolhas ficam.</p>;
  return <p className={`import-expiry${minutes <= 10 ? ' late' : ''}`}>Esta conferência vale por mais {minutes} min.</p>;
}

/** Passo 3: o que muda, em grupos. Nada foi gravado ainda (RN-113). */
export function ReviewStep({
  preview,
  groups,
  supplierId,
  categories,
  decisions,
  setDecisions,
  missingOffers,
  setMissingOffers,
  defaultCategoryId,
  setDefaultCategoryId,
  onBack,
  onContinue,
}: {
  preview: ImportPreview;
  groups: Groups;
  supplierId: string;
  categories: readonly Category[];
  decisions: Decisions;
  setDecisions: (update: (current: Decisions) => Decisions) => void;
  missingOffers: ApplyImport['missingOffers'];
  setMissingOffers: (value: ApplyImport['missingOffers']) => void;
  defaultCategoryId: string;
  setDefaultCategoryId: (id: string) => void;
  onBack: () => void;
  onContinue: () => void;
}) {
  const id = useId();
  const [picking, setPicking] = useState<ImportRow | null>(null);
  const active = categories.filter((category) => category.active);
  const waiting = undecided(groups, decisions);
  const uncategorized = withoutCategory(groups, decisions);
  const repeated = useMemo(() => repeatedLinks(preview, decisions), [preview, decisions]);
  const blocked = waiting.length > 0 || repeated.size > 0 || (uncategorized > 0 && !defaultCategoryId);

  const decide = (line: number, decision: Decision | null) =>
    setDecisions((current) => {
      const { [line]: _old, ...rest } = current;
      return decision ? { ...rest, [line]: decision } : rest;
    });
  const decideRest = (decision: Decision) => setDecisions((current) => ({ ...current, ...Object.fromEntries(waiting.map((row) => [row.line, decision])) }));
  const skip = (row: ImportRow) => (
    <CheckField label={<>Ignorar<span className="sr-only"> a linha {row.line}</span></>} checked={decisions[row.line]?.action === 'skip'} onChange={(on) => decide(row.line, on ? { action: 'skip' } : null)} />
  );

  function choice(row: ImportRow) {
    const decision = decisions[row.line];
    const problem = repeated.get(row.line);
    const links = row.suggestions.map(({ productId, name, brand }) => ({ id: productId, name: brand ? `${name} (${brand})` : name }));
    if (decision?.action === 'link' && !links.some((link) => link.id === decision.productId)) links.push({ id: decision.productId, name: decision.productName });
    return (
      <div className="import-choice">
        <select
          aria-label={`O que fazer com a linha ${row.line}, ${row.name}`}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? `${id}-repeated-${row.line}` : undefined}
          value={!decision ? '' : decision.action === 'link' ? decision.productId : decision.action}
          onChange={({ target: { value } }) => {
            const link = links.find((candidate) => candidate.id === value);
            decide(row.line, link ? { action: 'link', productId: link.id, productName: link.name } : value === 'create' || value === 'skip' ? { action: value } : null);
          }}
        >
          <option value="">Escolha…</option>
          <option value="create">Criar produto novo</option>
          {links.map((link) => (
            <option key={link.id} value={link.id}>
              Vincular a {link.name}
            </option>
          ))}
          <option value="skip">Ignorar</option>
        </select>
        {decision?.action === 'create' ? (
          <select
            aria-label={`Categoria do produto da linha ${row.line}`}
            value={decision.categoryId ?? ''}
            onChange={({ target: { value } }) => decide(row.line, { action: 'create', ...(value ? { categoryId: value } : {}) })}
          >
            <option value="">{categories.find((category) => category.id === row.categoryId)?.name ?? 'Categoria padrão'}</option>
            {active
              .filter((category) => category.id !== row.categoryId)
              .map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
          </select>
        ) : (
          <button type="button" className="button secondary" aria-label={`Buscar produto para a linha ${row.line}`} onClick={() => setPicking(row)}>
            Buscar
          </button>
        )}
        {problem && (
          <small className="form-error" id={`${id}-repeated-${row.line}`}>
            {problem}
          </small>
        )}
      </div>
    );
  }

  return (
    <>
      <p className="import-hint">
        <strong>{preview.fileName}</strong>: {preview.summary.total.toLocaleString('pt-BR')} linhas. Nada foi gravado ainda.
      </p>
      {preview.expiresAt && <Expiry expiresAt={preview.expiresAt} />}

      <Group title="Sem correspondência" count={groups.unmatched.length} hint="Não estão no catálogo. Crie o produto, vincule a um que já existe ou ignore a linha.">
        <div className="import-bulk">
          <span role="status">{waiting.length === 0 ? 'Todas escolhidas.' : waiting.length === 1 ? 'Falta 1 escolha.' : `Faltam ${waiting.length.toLocaleString('pt-BR')} escolhas.`}</span>
          {waiting.length > 0 && (
            <>
              <button type="button" className="button secondary" onClick={() => decideRest({ action: 'create' })}>
                Criar as que faltam
              </button>
              <button type="button" className="button secondary" onClick={() => decideRest({ action: 'skip' })}>
                Ignorar as que faltam
              </button>
            </>
          )}
        </div>
        {uncategorized > 0 && (
          <Field
            id={`${id}-category`}
            label="Categoria padrão"
            hint={`Para ${uncategorized === 1 ? 'o produto novo' : `os ${uncategorized.toLocaleString('pt-BR')} produtos novos`} sem categoria reconhecida na planilha.`}
            required
          >
            {(props) => (
              <select {...props} value={defaultCategoryId} onChange={(event) => setDefaultCategoryId(event.target.value)}>
                <option value="">Escolha…</option>
                {active.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        <VirtualTable caption="Sem correspondência" head={['Item da planilha', 'Preço', 'O que fazer']} rows={groups.unmatched} render={(row) => ({ key: row.line, cells: [item(row), price(row.priceCents), choice(row)] })} />
      </Group>

      <Group title="Preços alterados" count={groups.priceChanged.length}>
        <VirtualTable
          caption="Preços alterados"
          head={['Item da planilha', 'Preço atual', 'Preço novo', 'Variação', 'O que fazer']}
          rows={groups.priceChanged}
          render={(row) => ({
            key: row.line,
            cells: [
              item(row),
              price(row.oldPriceCents),
              <strong>{price(row.priceCents)}</strong>,
              <>
                {variation(row.oldPriceCents, row.priceCents)}
                {row.reactivates && <small>Reativa a oferta</small>}
              </>,
              skip(row),
            ],
          })}
        />
      </Group>

      <Group title="Ofertas novas" count={groups.newOffers.length} hint="Produtos que já estão no catálogo e ainda não tinham preço deste fornecedor.">
        <VirtualTable
          caption="Ofertas novas"
          head={['Item da planilha', 'Produto no catálogo', 'Preço', 'O que fazer']}
          rows={groups.newOffers}
          render={(row) => ({
            key: row.line,
            cells: [
              item(row),
              <>
                <strong title={row.productName ?? undefined}>{row.productName}</strong>
                <small>Reconhecido {row.matchedBy === 'ean' ? 'pelo EAN' : 'pela marca e modelo'}</small>
              </>,
              price(row.priceCents),
              skip(row),
            ],
          })}
        />
      </Group>

      <Group title="Ofertas que voltam a ficar ativas" count={groups.reactivated.length} hint="Estavam desativadas e voltaram na planilha, com o mesmo preço.">
        <VirtualTable caption="Ofertas que voltam a ficar ativas" head={['Item da planilha', 'Preço', 'O que fazer']} rows={groups.reactivated} render={(row) => ({ key: row.line, cells: [item(row), price(row.priceCents), skip(row)] })} />
      </Group>

      <Group
        title="Linhas com erro"
        count={groups.errors.length}
        hint={
          <>
            Ficam de fora. Corrija na planilha e envie de novo quando quiser.{' '}
            <button type="button" className="link-button" onClick={() => downloadText('erros-da-importacao.csv', errorsCsv(groups.errors))}>
              Baixar a lista de erros
            </button>
          </>
        }
      >
        <VirtualTable caption="Linhas com erro" head={['Item da planilha', 'Motivo']} rows={groups.errors} render={(row) => ({ key: row.line, cells: [item(row), row.error] })} />
      </Group>

      <Group title="Ofertas que não vieram na planilha" count={preview.missingOffers.length} hint="O fornecedor tem preço destes produtos no catálogo, mas eles não estão no arquivo.">
        <fieldset className="import-missing">
          <legend className="sr-only">O que fazer com as ofertas ausentes</legend>
          {(['keep', 'deactivate'] as const).map((value) => (
            <label key={value} className="catalog-check">
              <input type="radio" name={`${id}-missing`} checked={missingOffers === value} onChange={() => setMissingOffers(value)} />
              <span>{value === 'keep' ? 'Manter como estão' : 'Desativar todas'}</span>
            </label>
          ))}
        </fieldset>
        <VirtualTable
          caption="Ofertas que não vieram na planilha"
          head={['Produto', 'Código', 'Preço']}
          rows={preview.missingOffers}
          render={(offer) => ({ key: offer.offerId, cells: [<strong title={offer.productName}>{offer.productName}</strong>, offer.supplierCode, price(offer.priceCents)] })}
        />
      </Group>

      <Group title="Sem mudança" count={groups.unchanged.length} open={false}>
        <VirtualTable caption="Sem mudança" head={['Item da planilha', 'Preço']} rows={groups.unchanged} render={(row) => ({ key: row.line, cells: [item(row), price(row.priceCents)] })} />
      </Group>

      {blocked && (
        <p className="import-hint" id={`${id}-blocked`}>
          Para continuar, {waiting.length > 0 ? 'escolha o que fazer com cada item sem correspondência' : repeated.size > 0 ? `troque o vínculo repetido ${repeated.size === 1 ? 'da linha' : 'das linhas'} ${[...repeated.keys()].slice(0, 10).join(', ')}${repeated.size > 10 ? '…' : ''}` : 'escolha a categoria padrão'}.
        </p>
      )}
      <div className="import-foot">
        <button type="button" className="button secondary" onClick={onBack}>
          Voltar
        </button>
        <button type="button" className="button primary" disabled={blocked} aria-describedby={blocked ? `${id}-blocked` : undefined} onClick={onContinue}>
          Continuar
        </button>
      </div>
      {picking && (
        <ProductPickerDialog
          row={picking}
          supplierId={supplierId}
          onClose={() => setPicking(null)}
          onPick={(product) => {
            decide(picking.line, { action: 'link', productId: product.id, productName: product.name });
            setPicking(null);
          }}
        />
      )}
    </>
  );
}
