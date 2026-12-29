import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { ConfirmDialog } from '../../projects/components/parts.tsx';
import { bulkDelete, catalogKeys, type BulkKind, type BulkResult } from '../api.ts';
import { CheckField } from './parts.tsx';

/** Exclusão em lote das três listas do Catálogo (RF-113, RN-166). */

const TEXT = {
  products: { one: 'produto', many: 'produtos', end: 'o', extra: 'Os custos e o histórico de preços também serão excluídos.', stays: 'Produto que está em algum projeto não sai.', why: 'em projetos' },
  suppliers: { one: 'fornecedor', many: 'fornecedores', end: 'o', extra: 'Os custos que eles têm nos produtos e o histórico também serão excluídos. Os produtos ficam no catálogo.', stays: 'Fornecedor que está em algum projeto não sai.', why: 'em projetos' },
  categories: { one: 'categoria', many: 'categorias', end: 'a', extra: '', stays: 'Categoria com produtos ou em algum projeto não sai.', why: 'em uso por produtos ou projetos' },
} as const;

const BATCH = 100;
const NONE: ReadonlySet<string> = new Set();
const counted = (kind: BulkKind, n: number) => `${n.toLocaleString('pt-BR')} ${n === 1 ? TEXT[kind].one : TEXT[kind].many}`;

export function bulkMessage(kind: BulkKind, { deleted, kept }: BulkResult): string {
  const { one, end, why } = TEXT[kind];
  const done = deleted === 0 ? `Nenhum${end === 'a' ? 'a' : ''} ${one} excluíd${end}.` : `${counted(kind, deleted)} excluíd${end}${deleted === 1 ? '' : 's'}.`;
  if (kept.length === 0) return done;
  const names = kept.slice(0, 3).map((item) => item.name).join(', ');
  const more = kept.length > 3 ? ` e mais ${(kept.length - 3).toLocaleString('pt-BR')}` : '';
  return `${done} ${kept.length === 1 ? 'Ficou 1' : `Ficaram ${kept.length.toLocaleString('pt-BR')}`}, por estar${kept.length === 1 ? '' : 'em'} ${why}: ${names}${more}.`;
}

export type Selection = ReturnType<typeof useSelection>;

/** `scope`: a busca e os filtros. Quando mudam, a marcação zera: nada fora da lista à vista é excluído. */
export function useSelection(scope: string) {
  const [state, setState] = useState({ scope, ids: NONE, all: false });
  const { ids, all } = state.scope === scope ? state : { ids: NONE, all: false };
  return {
    ids,
    all,
    set: (next: Iterable<string>, everything = false) => setState({ scope, ids: new Set(next), all: everything }),
    clear: () => setState({ scope, ids: NONE, all: false }),
    toggle: (id: string) => {
      const next = new Set(ids);
      if (!next.delete(id)) next.add(id);
      setState({ scope, ids: next, all: false });
    },
  };
}

export function PickCell({ selection, id, name }: { selection: Selection; id: string; name: string }) {
  return (
    <td className="catalog-pick">
      <label>
        <input type="checkbox" aria-label={`Marcar ${name}`} checked={selection.ids.has(id)} onChange={() => selection.toggle(id)} />
      </label>
    </td>
  );
}

/** `loadIds`: todos os da busca atual, inclusive os que a lista ainda não carregou. */
export function BulkBar({ kind, selection, loadIds, busy = false, onDone }: { kind: BulkKind; selection: Selection; loadIds: () => Promise<string[]>; busy?: boolean; onDone: (message: string) => void }) {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const total = useRef<BulkResult>({ deleted: 0, kept: [] });
  const left = useRef<string[]>([]);
  // Estado próprio: a caixa responde ao clique na hora, e o `isPending` só muda depois.
  const [marking, setMarking] = useState(false);
  const markAll = useMutation({ mutationFn: loadIds, onSuccess: (ids) => selection.set(ids, true), onSettled: () => setMarking(false) });
  const { many, end, extra, stays } = TEXT[kind];
  const size = selection.ids.size;

  // Se um lote falhar, os anteriores já saíram: tentar de novo continua de onde parou.
  const run = async () => {
    while (left.current.length > 0) {
      const { deleted, kept } = await bulkDelete(kind, left.current.slice(0, BATCH));
      total.current = { deleted: total.current.deleted + deleted, kept: [...total.current.kept, ...kept] };
      left.current = left.current.slice(BATCH);
    }
  };
  const finish = () => {
    selection.clear();
    setConfirming(false);
    void queryClient.invalidateQueries({ queryKey: catalogKeys.all });
    onDone(bulkMessage(kind, total.current));
  };

  return (
    <>
      <div className="catalog-bulk">
        <CheckField
          label={marking ? 'Marcando…' : `Marcar tod${end}s`}
          describe={many}
          checked={selection.all || marking}
          disabled={busy}
          onChange={(checked) => {
            if (marking) return;
            if (checked) {
              setMarking(true);
              markAll.mutate();
            } else selection.clear();
          }}
        />
        <span role="status">{size > 0 && `${size.toLocaleString('pt-BR')} marcad${end}${size === 1 ? '' : 's'}`}</span>
        <button
          type="button"
          className="button danger"
          disabled={size === 0 || marking}
          onClick={() => {
            total.current = { deleted: 0, kept: [] };
            left.current = [...selection.ids];
            setConfirming(true);
          }}
        >
          Excluir marcad{end}s
        </button>
      </div>
      {markAll.isError && <ErrorNotice error={markAll.error} />}
      {confirming && (
        <ConfirmDialog
          title={`Excluir ${counted(kind, size)}?`}
          confirmLabel={`Excluir ${counted(kind, size)}`}
          danger
          action={run}
          onDone={finish}
          onClose={() => (left.current.length < size ? finish() : setConfirming(false))}
        >
          {extra} Não dá para desfazer. {stays}
        </ConfirmDialog>
      )}
    </>
  );
}
