import { useId } from 'react';
import { PERMISSION_MODULES, setLevel, type PermissionMatrix } from '../permissions.ts';

/**
 * Matriz de permissões por área: "Visualizar" e "Editar" de cada módulo (RN-05: editar inclui visualizar; módulo
 * somente leitura não tem "Editar"). As regras de nível ficam em `setLevel`.
 */
export function PermissionMatrixField({
  matrix,
  onChange,
  readOnly,
  error,
}: {
  matrix: PermissionMatrix;
  onChange: (matrix: PermissionMatrix) => void;
  readOnly: boolean;
  error?: string;
}) {
  const errorId = useId();
  return (
    <>
      <div className="permission-heading">
        <h3>Permissões por área</h3>
        <p>Editar inclui visualizar. Sem marcação, a área fica bloqueada.</p>
      </div>
      <div className="permission-matrix" role="group" aria-label="Permissões por área" aria-describedby={error ? errorId : undefined}>
        <div className="permission-row permission-labels" aria-hidden="true">
          <span>Área do sistema</span>
          <span>Visualizar</span>
          <span>Editar</span>
        </div>
        {PERMISSION_MODULES.map((module) => {
          const level = matrix[module.id];
          return (
            <div className="permission-row" key={module.id}>
              <div>
                <strong>{module.label}</strong>
                <small>{module.description}</small>
              </div>
              <label>
                <input
                  type="checkbox"
                  aria-label={`Visualizar ${module.label}`}
                  checked={level !== 'none'}
                  disabled={readOnly}
                  onChange={(event) => onChange(setLevel(matrix, module.id, event.target.checked ? 'view' : 'none'))}
                />
              </label>
              <label>
                {module.editable ? (
                  <input
                    type="checkbox"
                    aria-label={`Editar ${module.label}`}
                    checked={level === 'edit'}
                    disabled={readOnly}
                    onChange={(event) => onChange(setLevel(matrix, module.id, event.target.checked ? 'edit' : 'view'))}
                  />
                ) : (
                  <span title="Área somente de leitura">—</span>
                )}
              </label>
            </div>
          );
        })}
      </div>
      {error && (
        <p className="form-error" id={errorId}>
          {error}
        </p>
      )}
    </>
  );
}
