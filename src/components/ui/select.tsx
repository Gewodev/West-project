import React from 'react';
import WestSelect from './WestSelect';

export interface SelectProps {
  label?: string;
  value?: string | number | readonly string[];
  onChange?: (e: { target: { value: string } }) => void;
  options: { value: string; label: string }[];
  error?: string;
  disabled?: boolean;
  style?: React.CSSProperties;
  'aria-label'?: string;
}

export const Select = ({ label, options, error, style, value, onChange, disabled, 'aria-label': ariaLabel }: SelectProps) => (
  <div style={{ width: '100%' }}>
    {label && (
      <label style={{ display: 'block', fontSize: 11, fontWeight: 500, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 6 }}>
        {label}
      </label>
    )}
    <WestSelect
      ariaLabel={ariaLabel || label || 'Seleccionar'}
      value={String(value ?? '')}
      disabled={disabled}
      onChange={next => onChange?.({ target: { value: next } })}
      options={options}
      style={{
        width: '100%',
        ...(error ? { borderColor: 'var(--error)' } : {}),
        ...style,
      }}
    />
    {error && <p style={{ marginTop: 4, fontSize: 11, color: 'var(--error)' }}>{error}</p>}
  </div>
);
