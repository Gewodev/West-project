import { lazy, memo, useState, type ComponentProps, type ComponentType } from 'react';

/**
 * Like React.lazy, but once the code of a view has arrived it opens at once. With plain `lazy`, the
 * first visit always shows the spinner, and React keeps a spinner on screen for about 300 ms.
 */
export function lazyView<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  let ready: T | null = null;
  let pending: Promise<{ default: T }> | null = null;
  const fetchCode = () => pending ??= load().then(
    module => { ready = module.default; return module; },
    error => { pending = null; throw error; },
  );
  const Deferred = lazy(fetchCode);
  function View(props: ComponentProps<T>) {
    // Chosen once per mount, so an open view is never swapped for another component and remounted.
    const [Content] = useState(() => (ready ?? Deferred) as ComponentType<any>);
    return <Content {...props} />;
  }
  return Object.assign(memo(View), { preload: () => { void fetchCode().catch(() => {}); } });
}

/** Fetches the code of each view, one per idle moment, after the first screen has settled. */
export function preloadWhenIdle(views: readonly { preload: () => void }[]) {
  let index = 0, timer = 0, idle = 0;
  const schedule = (wait: number) => {
    timer = window.setTimeout(() => {
      if (window.requestIdleCallback) idle = window.requestIdleCallback(next, { timeout: 3000 });
      else next();
    }, wait);
  };
  const next = () => {
    views[index++]?.preload();
    if (index < views.length) schedule(250);
  };
  schedule(1500);
  return () => {
    window.clearTimeout(timer);
    if (idle) window.cancelIdleCallback?.(idle);
  };
}
