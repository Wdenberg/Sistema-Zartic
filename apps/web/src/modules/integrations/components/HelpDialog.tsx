import { Dialog } from '../../../components/Dialog.tsx';

/** Texto para o suporte do Auvo, o mesmo do legado: só se houver bloqueio ou campo indisponível. */
const STEPS = [
  'Se a conexão com as credenciais de Menu > Integração for recusada, verificar o acesso à API V2 na conta Zartic.',
  'Confirmar a consulta de todos os clientes, incluindo ID, unidades e situação ativa/inativa.',
  'Indicar os campos de abertura do ticket, primeiro atendimento remoto/presencial, responsável, status, prazo, pendências e encerramento.',
  'Confirmar o vínculo ticket–cliente–OS/tarefa, inclusive múltiplas visitas por chamado, sem confundir check-out com solução.',
  'Confirmar período histórico disponível, paginação, limites e possíveis eventos para sincronização futura.',
];

export function HelpDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog
      title="Ajuda com a integração Auvo"
      subtitle="Procure o suporte apenas se houver bloqueio ou campos indisponíveis."
      onClose={onClose}
      footer={
        <button type="button" className="button secondary" onClick={onClose}>
          Fechar
        </button>
      }
    >
      <div className="article-reading">
        <p>
          Precisamos integrar o Auvo e o AuvoDesk ao sistema interno Zartic 360°, inicialmente somente para leitura e relatórios mensais por
          cliente.
        </p>
        <ol>
          {STEPS.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <p>
          Os clientes continuarão usando a Central do Cliente do AuvoDesk. O Zartic 360° será interno e produzirá relatórios para apresentação
          mensal.
        </p>
      </div>
    </Dialog>
  );
}
