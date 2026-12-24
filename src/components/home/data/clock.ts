import { useCallback, useContext, useSyncExternalStore } from 'react';
import { ViewActivity } from '../../../lib/viewActivity';
import { wallClock } from '../../../lib/wallClock';

/** Current time, rendering only when the chosen step changes. Stops while Inicio is hidden. */
export function useNow(step: 'second' | 'minute' = 'minute'): Date {
  const active = useContext(ViewActivity);
  const size = step === 'second' ? 1000 : 60_000;
  const subscribe = useCallback((listener: () => void) => (active ? wallClock.subscribe(listener) : () => {}), [active]);
  const snapshot = useCallback(() => Math.floor(wallClock.getSnapshot() / size) * size, [size]);
  return new Date(useSyncExternalStore(subscribe, snapshot, snapshot));
}

/** Local calendar day as yyyy-MM-dd. */
export function useToday(): string {
  const active = useContext(ViewActivity);
  const subscribe = useCallback((listener: () => void) => (active ? wallClock.subscribe(listener) : () => {}), [active]);
  return useSyncExternalStore(subscribe, todayKey, todayKey);
}

function todayKey(): string {
  const now = new Date(wallClock.getSnapshot());
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
