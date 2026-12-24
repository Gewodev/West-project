import type { CSSProperties, ReactNode } from 'react';

/** Progress ring. value goes from 0 to 1. */
export function Ring({ value, size, stroke = 8, tone, label, children }: {
  value: number; size: number; stroke?: number; tone?: string; label?: string; children?: ReactNode;
}) {
  const radius = (size - stroke) / 2;
  const length = 2 * Math.PI * radius;
  const filled = Math.max(0, Math.min(1, value));
  const center = size / 2;
  return (
    <span style={{ position: 'relative', display: 'grid', placeItems: 'center', width: size, height: size, flex: 'none' }}>
      <svg className="w-ring" width={size} height={size} style={tone ? { '--tone': tone } as CSSProperties : undefined}
        role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
        <circle className="t" cx={center} cy={center} r={radius} strokeWidth={stroke} />
        {filled > 0 && <circle className="v" cx={center} cy={center} r={radius} strokeWidth={stroke}
          strokeDasharray={length} strokeDashoffset={length * (1 - filled)} />}
      </svg>
      {children && <span style={{ position: 'absolute' }}>{children}</span>}
    </span>
  );
}
