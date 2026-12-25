import { useEffect, useRef, useState, type ReactNode } from 'react';

/** A button and the panel it opens. Closes with Escape, outside, or by calling `close`. */
export function Popover({ trigger, label, align = 'end', className = '', children }: {
  trigger: (props: { onClick: () => void; 'aria-expanded': boolean; 'aria-haspopup': 'dialog' }) => ReactNode;
  label: string;
  align?: 'start' | 'end';
  className?: string;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      // A list opened from the panel lives elsewhere on the page.
      if (event.target instanceof Element && !root.current?.contains(event.target) && !event.target.closest('[data-west-select-menu], [role="listbox"]')) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
      root.current?.querySelector('button')?.focus();
    };
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('keydown', escape);
    };
  }, [open]);
  return (
    <span ref={root} className="rec-popover">
      {trigger({ onClick: () => setOpen(value => !value), 'aria-expanded': open, 'aria-haspopup': 'dialog' })}
      {open && <div role="dialog" aria-label={label} className={`w-pop rec-pop ${className}`} data-align={align}>{children(() => setOpen(false))}</div>}
    </span>
  );
}
