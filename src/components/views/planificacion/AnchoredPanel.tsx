import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useDialogFocus } from '../../../hooks/useDialogFocus';
import './planner.css';

/** A small dialog that opens beside what was pressed. On narrow windows it rises from the bottom. */
export default function AnchoredPanel({ anchor, label, width = 340, onClose, children }: {
  anchor: DOMRect; label: string; width?: number; onClose: () => void; children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<React.CSSProperties>({ visibility: 'hidden' });
  const close = useRef(onClose);
  close.current = onClose;
  useDialogFocus(ref, true, onClose);

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const place = () => {
      if (window.innerWidth < 640) { setStyle({ left: 8, right: 8, bottom: 8, width: 'auto', transformOrigin: '50% 100%' }); return; }
      const { offsetWidth: w, offsetHeight: h } = node;
      const gap = 10;
      const right = anchor.right + gap + w <= window.innerWidth - gap;
      const left = anchor.left - gap - w >= gap;
      const x = right ? anchor.right + gap : left ? anchor.left - gap - w : Math.max(gap, Math.min(window.innerWidth - w - gap, anchor.left));
      const wanted = right || left ? anchor.top - 12 : anchor.bottom + gap;
      const y = Math.max(gap, Math.min(window.innerHeight - h - gap, wanted));
      setStyle({ left: x, top: y, transformOrigin: `${right ? '0' : left ? '100%' : '50%'} ${Math.max(0, Math.min(h, anchor.top + anchor.height / 2 - y))}px` });
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(node);
    window.addEventListener('resize', place);
    return () => { observer.disconnect(); window.removeEventListener('resize', place); };
  }, [anchor]);

  useEffect(() => {
    const outside = (event: PointerEvent) => {
      const target = event.target as Element;
      // Pickers open in their own layer above this one.
      if (ref.current?.contains(target) || target.closest?.('[data-west-picker], .west-time-panel, .w-pop, [role="listbox"]')) return;
      close.current();
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, []);

  return createPortal(
    <div ref={ref} className="wp-panel" role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} style={{ width, ...style }}>
      {children}
    </div>,
    document.body,
  );
}
