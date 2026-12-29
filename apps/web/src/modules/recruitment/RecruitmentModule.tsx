import { Navigate, Route, Routes } from 'react-router';
import { useShell } from '../../app/shell-context.ts';
import { RecruitmentPage } from './pages/RecruitmentPage.tsx';

/**
 * Recrutamento (`/recruitment`, F04; `docs/spec/recrutamento.md`). Carregado sob demanda pela rota do módulo, que já
 * conferiu `recruitment:view`. As janelas (candidato, resultado, bases, importação e cadastro) abrem sobre a página.
 */
export function RecruitmentModule() {
  const { me } = useShell();
  return (
    <Routes>
      <Route index element={<RecruitmentPage me={me} />} />
      <Route path="*" element={<Navigate to="/recruitment" replace />} />
    </Routes>
  );
}
