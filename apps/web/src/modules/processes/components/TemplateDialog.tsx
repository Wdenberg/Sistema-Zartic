import { Dialog } from '../../../components/Dialog.tsx';
import type { ProcessTemplate } from '../api.ts';

/** As etapas de um modelo, como no catálogo: orientação, documento exigido e dependência. */
export function TemplateDialog({
  template,
  canStart,
  onClose,
  onStart,
}: {
  template: ProcessTemplate;
  canStart: boolean;
  onClose: () => void;
  onStart: () => void;
}) {
  return (
    <Dialog
      title={template.name}
      subtitle={`${template.sector} · ${template.steps.length} etapas`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="button secondary" onClick={onClose}>
            Fechar
          </button>
          {canStart && (
            <button type="button" className="button primary" onClick={onStart}>
              Iniciar este processo
            </button>
          )}
        </>
      }
    >
      <p className="p-muted">Todos os responsáveis ficam em aberto. Os prazos são definidos durante o uso, etapa por etapa.</p>
      <ol className="p-model-steps">
        {template.steps.map((step) => (
          <li key={step.id}>
            <strong>{step.title}</strong>
            <p>{step.guidance}</p>
            <small>
              <b>Documento:</b> {step.evidence}
            </small>
            <small>
              <b>Dependência:</b> {step.dependency}
            </small>
          </li>
        ))}
      </ol>
    </Dialog>
  );
}
