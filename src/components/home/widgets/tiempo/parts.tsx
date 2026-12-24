import { useLayoutEffect, useRef, useState } from 'react';

/** 95 minutes as the big number of a card: 1 h 35 min, with small units. */
export function BigTime({ minutes, className = '' }: { minutes: number; className?: string }) {
  const total = Math.max(0, Math.round(minutes));
  const hours = Math.floor(total / 60), rest = total % 60;
  return (
    <strong className={`wh-num wt-time ${className}`}>
      {hours > 0 && <span>{hours}<small>h</small></span>}
      {(rest > 0 || !hours) && <span>{rest}<small>min</small></span>}
    </strong>
  );
}

/** Content size of an element in whole px. Renders only when it changes. */
export function useBox<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      const width = element.clientWidth, height = element.clientHeight;
      setBox(old => (old.width === width && old.height === height ? old : { width, height }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, box] as const;
}
