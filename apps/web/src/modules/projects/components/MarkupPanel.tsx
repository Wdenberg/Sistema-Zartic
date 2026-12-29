import { useId } from 'react';
import { MARKUP_ERROR, parseMarkup } from '../../../lib/markup.ts';
import { applyGroupMarkup, markupGroups, type DraftItem } from '../draft.ts';

/** RN-135: um número por grupo, aplicado a todos os itens incluídos dele. Na grade, cada item pode ter outro. */
export function MarkupPanel({ items, onItems }: { items: readonly DraftItem[]; onItems: (change: (items: readonly DraftItem[]) => DraftItem[]) => void }) {
  const id = useId();
  const groups = markupGroups(items);
  if (!groups.length) return null;
  return (
    <fieldset className="panel project-markups">
      <legend>Markup dos itens incluídos</legend>
      {groups.map(({ name, count, markup }, i) => {
        const invalid = markup !== null && parseMarkup(markup) === null;
        return (
          <div key={name ?? ''}>
            <label htmlFor={`${id}-${i}`}>
              {name ?? 'Sem grupo'} <small>({count === 1 ? '1 item' : `${count} itens`})</small>
            </label>
            <input
              id={`${id}-${i}`}
              inputMode="decimal"
              autoComplete="off"
              maxLength={6}
              value={markup ?? ''}
              placeholder="vários"
              aria-invalid={invalid ? true : undefined}
              aria-describedby={invalid ? `${id}-${i}-error` : undefined}
              onChange={(event) => onItems((current) => applyGroupMarkup(current, name, event.target.value))}
            />
            {invalid && (
              <p className="form-error" id={`${id}-${i}-error`}>
                {MARKUP_ERROR}
              </p>
            )}
          </div>
        );
      })}
    </fieldset>
  );
}
