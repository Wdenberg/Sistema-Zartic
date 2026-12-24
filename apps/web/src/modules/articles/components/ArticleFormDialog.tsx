import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { fieldErrors, isApiError } from '../../../api/errors.ts';
import { Dialog } from '../../../components/Dialog.tsx';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { Field } from '../../../components/Field.tsx';
import { MutationError } from '../../../components/MutationError.tsx';
import { rebaseParts, reloadedMessage } from '../../../lib/rebase.ts';
import { articlesKeys, createArticle, deleteFile, getArticle, updateArticle, uploadFile, type Article } from '../api.ts';
import { ArticleFilesField } from './ArticleFilesField.tsx';
import { draftErrors, draftOf, EMPTY_DRAFT, EMPTY_SECTION, LIMITS, PARTS, toInput, type ArticleDraft, type SectionDraft } from '../draft.ts';

const FORM_ID = 'article-form';

const ICONS: readonly (readonly [string, string])[] = [
  ['book', 'Livro'],
  ['access', 'Porta'],
  ['camera', 'Câmera'],
  ['network', 'Rede'],
  ['ticket', 'Chamado'],
  ['shield', 'Escudo'],
  ['lock', 'Cadeado'],
  ['users', 'Pessoas'],
  ['clock', 'Relógio'],
  ['calendar', 'Calendário'],
  ['building', 'Prédio'],
  ['info', 'Informação'],
];

/**
 * Criar (RF-72) ou alterar (RF-73) um artigo. Alterar envia a `revision` lida; no `409`, "Recarregar" traz a versão
 * atual e reaplica o rascunho parte a parte. Fechar com texto não salvo pede confirmação: um clique fora da janela não
 * pode custar o artigo.
 *
 * Salvar grava o texto, remove os arquivos tirados e envia os novos, um por vez (RF-75). Se um arquivo falhar, o texto já
 * está salvo: a janela fica aberta com o que falta, e salvar de novo continua dali, sem criar outro artigo.
 */
export function ArticleFormDialog({ article, onClose, onSaved }: { article: Article | null; onClose: () => void; onSaved: (article: Article) => void }) {
  const queryClient = useQueryClient();
  const idPrefix = useId();
  const [opened, setOpened] = useState(() => ({ id: article?.id ?? null, revision: article?.revision ?? 0, files: article?.files ?? [], draft: article ? draftOf(article) : EMPTY_DRAFT }));
  const [draft, setDraft] = useState<ArticleDraft>(opened.draft);
  const [removed, setRemoved] = useState<string[]>([]);
  const [pending, setPending] = useState<File[]>([]);
  const [fileFailed, setFileFailed] = useState(false);
  const [missing, setMissing] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [reloading, setReloading] = useState(false);
  const [reloadError, setReloadError] = useState<unknown>(null);
  const [discarding, setDiscarding] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const latestDraft = useRef(draft);
  useLayoutEffect(() => {
    latestDraft.current = draft;
  }, [draft]);

  const save = useMutation({
    mutationFn: async (input: ReturnType<typeof toInput>) => {
      const saved = await (opened.id ? updateArticle(opened.id, { ...input, revision: opened.revision }) : createArticle({ ...input, active: true }));
      setOpened((o) => ({ id: saved.id, revision: saved.revision, files: o.files, draft: draftOf(saved) }));
      setDraft(draftOf(saved));
      setFileFailed(true);
      for (const fileId of removed) {
        // Já removido em outra sessão: era o que se queria.
        await deleteFile(saved.id, fileId).catch((error: unknown) => {
          if (!isApiError(error) || error.code !== 'NOT_FOUND') throw error;
        });
        setRemoved((ids) => ids.filter((id) => id !== fileId));
        setOpened((o) => ({ ...o, files: o.files.filter((f) => f.id !== fileId) }));
      }
      for (const file of pending) {
        const sent = await uploadFile(saved.id, file);
        setPending((files) => files.filter((f) => f !== file));
        setOpened((o) => ({ ...o, files: [...o.files, sent] }));
      }
      return saved;
    },
    onSuccess: onSaved,
    onSettled: () => void queryClient.invalidateQueries({ queryKey: articlesKeys.all }),
  });
  const refused = fileFailed ? {} : fieldErrors(save.error);
  const errors: Record<string, string> = { ...refused, ...missing };
  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [save.error, missing]);

  const set = <K extends keyof ArticleDraft>(key: K, value: ArticleDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const setSection = (index: number, patch: Partial<SectionDraft>) =>
    setDraft((d) => ({ ...d, sections: d.sections.map((s, i) => (i === index ? { ...s, ...patch } : s)) }));

  // Incluir leva o foco à seção nova; remover some com o botão clicado, e o foco vai para "Adicionar seção".
  const focusSection = useRef(false);
  const lastTitle = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focusSection.current) lastTitle.current?.focus();
    focusSection.current = false;
  }, [draft.sections.length]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.isPending || reloading) return;
    setNotice(null);
    setDiscarding(false);
    setFileFailed(false);
    save.reset();
    const found = draftErrors(draft);
    setMissing(found);
    if (Object.keys(found).length === 0) save.mutate(toInput(draft));
  }

  function close() {
    if (save.isPending) return;
    if (!pending.length && !removed.length && JSON.stringify(draft) === JSON.stringify(opened.draft)) onClose();
    else setDiscarding(true);
  }

  async function reload(id: string) {
    setReloading(true);
    setReloadError(null);
    try {
      const fresh = await getArticle(id);
      const result = rebaseParts(opened.draft, latestDraft.current, draftOf(fresh), PARTS);
      save.reset();
      setDraft(result.draft);
      setOpened({ id: fresh.id, revision: fresh.revision, files: fresh.files, draft: draftOf(fresh) });
      setNotice(reloadedMessage(result));
    } catch (error) {
      setReloadError(error);
    } finally {
      setReloading(false);
    }
  }

  const text = (key: 'title' | 'category' | 'summary' | 'intro', label: string, options: { full?: boolean; rows?: number; hint?: string } = {}) => (
    <Field id={`${idPrefix}-${key}`} label={label} error={errors[key]} hint={options.hint} full={options.full ?? false} required>
      {(props) =>
        options.rows ? (
          <textarea {...props} rows={options.rows} maxLength={LIMITS[key]} value={draft[key]} onChange={(event) => set(key, event.target.value)} />
        ) : (
          <input {...props} maxLength={LIMITS[key]} autoComplete="off" value={draft[key]} onChange={(event) => set(key, event.target.value)} />
        )
      }
    </Field>
  );
  const icons = ICONS.some(([value]) => value === draft.icon) ? ICONS : [...ICONS, [draft.icon, draft.icon] as const];

  return (
    <Dialog
      title={article ? 'Editar artigo' : 'Novo artigo'}
      subtitle={article ? 'O endereço do artigo não muda, nem com outro título.' : 'O artigo aparece para a equipe assim que for salvo.'}
      onClose={close}
      footer={
        discarding ? (
          <>
            <span role="alert" className="article-discard">
              Descartar o que você escreveu?
            </span>
            <button type="button" className="button secondary" autoFocus onClick={() => setDiscarding(false)}>
              Continuar editando
            </button>
            <button type="button" className="button danger" onClick={onClose}>
              Descartar
            </button>
          </>
        ) : (
          <>
            <button type="button" className="button secondary" onClick={close}>
              Cancelar
            </button>
            <button type="submit" form={FORM_ID} className="button primary" disabled={save.isPending || reloading}>
              {save.isPending ? 'Salvando…' : 'Salvar artigo'}
            </button>
          </>
        )
      }
    >
      <form id={FORM_ID} ref={formRef} onSubmit={onSubmit} noValidate>
        <div className="form-grid">
          {text('title', 'Título', { full: true })}
          {text('category', 'Categoria')}
          <Field id={`${idPrefix}-minutes`} label="Minutos de leitura" error={errors.minutes} required>
            {(props) => <input {...props} type="number" min={1} max={LIMITS.minutes} value={draft.minutes} onChange={(event) => set('minutes', event.target.value)} />}
          </Field>
          <Field id={`${idPrefix}-icon`} label="Ícone" error={errors.icon}>
            {(props) => (
              <select {...props} value={draft.icon} onChange={(event) => set('icon', event.target.value)}>
                {icons.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field id={`${idPrefix}-color`} label="Cor do cartão" error={errors.color}>
            {(props) => (
              <select {...props} value={draft.color} onChange={(event) => set('color', event.target.value as ArticleDraft['color'])}>
                <option value="">Azul</option>
                <option value="gold">Dourado</option>
                <option value="mint">Verde</option>
              </select>
            )}
          </Field>
          {text('summary', 'Resumo', { full: true, rows: 2, hint: 'Aparece no cartão, na lista de artigos.' })}
          {text('intro', 'Introdução', { full: true, rows: 4 })}
        </div>

        {draft.sections.map((section, i) => {
          const id = `${idPrefix}-section-${i}`;
          return (
            <fieldset key={i} className="article-section">
              <legend>Seção {i + 1}</legend>
              <div className="form-grid">
                <Field id={`${id}-title`} label="Título da seção" error={errors[`sections.${i}.title`]} required>
                  {(props) => (
                    <input
                      {...props}
                      ref={i === draft.sections.length - 1 ? lastTitle : undefined}
                      maxLength={LIMITS.sectionTitle}
                      autoComplete="off"
                      value={section.title}
                      onChange={(event) => setSection(i, { title: event.target.value })}
                    />
                  )}
                </Field>
                <Field id={`${id}-kind`} label="Formato">
                  {(props) => (
                    <select {...props} value={section.kind} onChange={(event) => setSection(i, { kind: event.target.value as SectionDraft['kind'] })}>
                      <option value="text">Parágrafo</option>
                      <option value="items">Lista de passos</option>
                    </select>
                  )}
                </Field>
                <Field id={`${id}-body`} label={section.kind === 'items' ? 'Passos (um por linha)' : 'Texto'} error={errors[`sections.${i}.body`]} full required>
                  {(props) => <textarea {...props} rows={5} value={section.body} onChange={(event) => setSection(i, { body: event.target.value })} />}
                </Field>
              </div>
              {draft.sections.length > 1 && (
                <button
                  type="button"
                  className="link-button danger-link"
                  aria-label={`Remover seção ${i + 1}`}
                  onClick={() => {
                    setMissing({});
                    setDraft((d) => ({ ...d, sections: d.sections.filter((_, index) => index !== i) }));
                    addRef.current?.focus();
                  }}
                >
                  Remover seção
                </button>
              )}
            </fieldset>
          );
        })}
        <button
          ref={addRef}
          type="button"
          className="button secondary"
          // Não usa `disabled`: o foco ficaria perdido ao incluir a última.
          aria-disabled={draft.sections.length >= LIMITS.sections || undefined}
          onClick={() => {
            if (draft.sections.length >= LIMITS.sections) return;
            focusSection.current = true;
            set('sections', [...draft.sections, EMPTY_SECTION]);
          }}
        >
          Adicionar seção
        </button>

        <ArticleFilesField
          saved={opened.files.filter((f) => !removed.includes(f.id))}
          pending={pending}
          disabled={save.isPending}
          onRemoveSaved={(id) => setRemoved((ids) => [...ids, id])}
          onPending={setPending}
        />

        {notice && (
          <div className="notice blue" role="status">
            {notice}
          </div>
        )}
        {save.isError && fileFailed && (
          <div className="notice" role="status">
            O texto do artigo foi salvo, mas os arquivos não terminaram. Confira a lista e salve de novo.
          </div>
        )}
        {save.isError && <MutationError error={save.error} {...(opened.id ? { onReload: () => void reload(opened.id!) } : {})} reloading={reloading} />}
        {reloadError ? <ErrorNotice error={reloadError} /> : null}
      </form>
    </Dialog>
  );
}
