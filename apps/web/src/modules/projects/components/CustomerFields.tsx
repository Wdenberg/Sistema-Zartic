import { useId, useState } from 'react';
import { Field } from '../../../components/Field.tsx';
import type { CustomerOption } from '../../operations/api.ts';
import { CustomerFilter } from '../../operations/components/CustomerFilter.tsx';
import type { ProjectTexts } from '../draft.ts';

type Texts = Omit<ProjectTexts, 'customerId'>;

/** Os dados do cadastro que o projeto copia (RN-132). O que falta no cadastro não apaga o que já foi digitado. */
export function fillFrom(customer: CustomerOption): Partial<ProjectTexts> {
  const address = [customer.address, customer.city].filter(Boolean).join(', ');
  const contact = customer.contact || customer.phone;
  return {
    customerId: customer.id,
    customerName: customer.name.slice(0, 180),
    ...(address ? { address: address.slice(0, 300) } : {}),
    ...(contact ? { contact: contact.slice(0, 120) } : {}),
    ...(customer.email ? { email: customer.email } : {}),
  };
}

/** Vínculo opcional com um cliente cadastrado: escolher preenche os campos, e eles continuam editáveis. */
export function CustomerLink({ customerId, onChange }: { customerId: string | null; onChange: (patch: Partial<ProjectTexts>) => void }) {
  const [name, setName] = useState<string | null>(null);
  return (
    <div className="project-link">
      <CustomerFilter
        selected={customerId ? { id: customerId, name: name ?? 'Vinculado a um cliente cadastrado' } : null}
        label="Buscar cliente cadastrado"
        placeholder="Cliente cadastrado (opcional): nome, documento ou cidade…"
        clearLabel="Desvincular"
        onSelect={(customer) => {
          setName(customer?.name ?? null);
          onChange(customer ? fillFrom(customer) : { customerId: null });
        }}
      />
    </div>
  );
}

/** Nome do projeto, dados do cliente e observações. */
export function ProjectFields({
  draft,
  errors,
  readOnly,
  onChange,
}: {
  draft: Texts;
  errors: Record<string, string | undefined>;
  readOnly: boolean;
  onChange: (patch: Partial<ProjectTexts>) => void;
}) {
  const id = useId();
  const field = (key: keyof Texts, label: string, path: string, max: number, options: { full?: boolean; required?: boolean; multiline?: boolean; numeric?: boolean } = {}) => (
    <Field id={`${id}-${key}`} label={label} error={errors[path]} full={options.full ?? false} required={options.required ?? false}>
      {(props) => {
        const common = { ...props, maxLength: max, readOnly, value: draft[key], onChange: (event: { target: { value: string } }) => onChange({ [key]: event.target.value }) };
        return options.multiline ? <textarea {...common} rows={2} /> : <input {...common} autoComplete="off" {...(options.numeric ? { inputMode: 'numeric' as const } : {})} />;
      }}
    </Field>
  );
  return (
    <div className="form-grid">
      {field('name', 'Nome do projeto', 'name', 180, { required: true })}
      {field('customerName', 'Nome do cliente', 'customer.name', 180, { required: true })}
      {field('attention', 'Aos cuidados de (opcional)', 'customer.attention', 120)}
      {field('address', 'Endereço (opcional)', 'customer.address', 300)}
      {field('contact', 'Contato (opcional)', 'customer.contact', 120)}
      {field('email', 'E-mail (opcional)', 'customer.email', 254)}
      {field('apartments', 'Apartamentos (opcional)', 'customer.apartmentsCount', 6, { numeric: true })}
      {field('notes', 'Observações internas (opcional)', 'notes', 2000, { full: true, multiline: true })}
    </div>
  );
}
