import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { fieldErrors } from '../../../api/errors.ts';
import { Dialog } from '../../../components/Dialog.tsx';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { MutationError } from '../../../components/MutationError.tsx';
import { ErrorState, LoadingState } from '../../../components/States.tsx';
import { rebaseParts, reloadedMessage } from '../../../lib/rebase.ts';
import { BASES, RECRUITMENT_LIMITS, recruitmentKeys, saveSettings, settingsQuery, type Settings } from '../api.ts';
import { DEFAULT_BASE_ADDRESS } from '../labels.ts';
import { Field } from '../../../components/Field.tsx';

const FORM_ID = 'recruitment-settings-form';
type Draft = { Olinda: string; Paiva: string };
const PARTS: readonly (readonly [keyof Draft, string])[] = BASES.map((b) => [b, b] as const);
/** Antes do primeiro `PUT`, Olinda já vem com o endereço que a versão Sites mostrava. */
const draftOf = (s: Settings): Draft => ({ Olinda: s.revision === null ? DEFAULT_BASE_ADDRESS.Olinda : s.Olinda, Paiva: s.Paiva });

/**
 * Endereços das bases da vaga. Sem registro, o `PUT` cria (sem `revision`); depois, atualiza com a `revision` lida.
 * O raio é fixo e salvar não calcula rotas. `409` recarrega sem perder o que foi digitado.
 */
export function SettingsDialog({ onClose, onSaved }: { onClose: () => void; onSaved: (message: string) => void }) {
  const settings = useQuery({ ...settingsQuery(), refetchOnMount: 'always', refetchOnWindowFocus: false });
  if (!settings.data) {
    return (
      <Dialog title="Bases da vaga" onClose={onClose}>
        {settings.isError ? <ErrorState error={settings.error} onRetry={() => void settings.refetch()} retrying={settings.isFetching} /> : <LoadingState label="Carregando as bases…" />}
      </Dialog>
    );
  }
  return <SettingsForm settings={settings.data} onClose={onClose} onSaved={onSaved} />;
}

function SettingsForm({ settings, onClose, onSaved }: { settings: Settings; onClose: () => void; onSaved: (message: string) => void }) {
  const queryClient = useQueryClient();
  const idPrefix = useId();
  const [opened, setOpened] = useState(() => ({ settings, draft: draftOf(settings) }));
  const [draft, setDraft] = useState<Draft>(opened.draft);
  const [notice, setNotice] = useState<string | null>(null);
  const [reloading, setReloading] = useState(false);
  const [reloadError, setReloadError] = useState<unknown>(null);
  const latestDraft = useRef(draft);
  useLayoutEffect(() => {
    latestDraft.current = draft;
  }, [draft]);

  const save = useMutation({
    mutationFn: () => saveSettings({ ...draft, ...(opened.settings.revision === null ? {} : { revision: opened.settings.revision }) }),
    onSuccess: (saved) => {
      queryClient.setQueryData(recruitmentKeys.settings, saved);
      onSaved('Bases da vaga salvas.');
    },
  });
  const errors = fieldErrors(save.error);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.isPending) return;
    setNotice(null);
    save.mutate();
  }

  async function reload() {
    setReloading(true);
    setReloadError(null);
    try {
      const fresh = await queryClient.fetchQuery({ ...settingsQuery(), staleTime: 0 });
      const result = rebaseParts(opened.draft, latestDraft.current, draftOf(fresh), PARTS);
      save.reset();
      setDraft(result.draft);
      setOpened({ settings: fresh, draft: draftOf(fresh) });
      setNotice(reloadedMessage(result));
    } catch (error) {
      setReloadError(error);
    } finally {
      setReloading(false);
    }
  }

  return (
    <Dialog
      title="Bases da vaga"
      subtitle="A distância exige endereço e trajeto confirmados."
      onClose={onClose}
      footer={
        <>
          <button type="button" className="button secondary" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" form={FORM_ID} className="button primary" disabled={save.isPending || reloading}>
            {save.isPending ? 'Salvando…' : 'Salvar bases'}
          </button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit} noValidate>
        {BASES.map((base) => (
          <Field key={base} id={`${idPrefix}-${base}`} label={base} error={errors[base]}>
            {(props) => (
              <input
                {...props}
                value={draft[base]}
                maxLength={RECRUITMENT_LIMITS.baseAddress}
                placeholder="Informe rua, número e unidade"
                onChange={(event) => setDraft((d) => ({ ...d, [base]: event.target.value }))}
              />
            )}
          </Field>
        ))}
        <p className="rc-muted">O raio permanece em {opened.settings.radiusKm} km. Salvar o endereço não calcula rotas automaticamente.</p>
        {notice && (
          <div className="notice blue" role="status">
            {notice}
          </div>
        )}
        {save.isError && !errors.Olinda && !errors.Paiva && <MutationError error={save.error} onReload={() => void reload()} reloading={reloading} />}
        {reloadError ? <ErrorNotice error={reloadError} /> : null}
      </form>
    </Dialog>
  );
}
