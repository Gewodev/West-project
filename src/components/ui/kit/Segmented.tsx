import type { ReactNode } from 'react';

export interface SegmentedOption<T extends string | number> { value: T; label: ReactNode; title?: string }

export function Segmented<T extends string | number>({ label, options, value, onChange, size = 'md', block }: {
  label: string;
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  size?: 'sm' | 'md';
  /** Fill the available width with equal parts. */
  block?: boolean;
}) {
  return (
    <div className="w-seg" role="group" aria-label={label} data-size={size} data-block={block || undefined}>
      {options.map(option => (
        <button key={option.value} type="button" className="unstyled-btn" title={option.title}
          aria-label={option.title} aria-pressed={option.value === value} onClick={() => onChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}
