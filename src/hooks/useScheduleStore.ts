import { useEffect, useState } from 'react';
import { hydrateScheduleStoreFromBackup, loadScheduleStore, SCHEDULE_STORE_EVENT, type ScheduleStoreState } from '../lib/scheduleProfiles';
import { loadScheduleImages, SCHEDULE_IMAGES_EVENT, type ScheduleImageItem } from '../lib/scheduleImages';

/** Saved schedules, kept in step with every other view and window. */
export function useScheduleStore(): ScheduleStoreState {
  const [store, setStore] = useState(loadScheduleStore);
  useEffect(() => {
    let alive = true;
    const sync = (event: Event) => setStore((event as CustomEvent<ScheduleStoreState>).detail || loadScheduleStore());
    window.addEventListener(SCHEDULE_STORE_EVENT, sync);
    void hydrateScheduleStoreFromBackup().then(saved => { if (alive && saved) setStore(saved); });
    return () => { alive = false; window.removeEventListener(SCHEDULE_STORE_EVENT, sync); };
  }, []);
  return store;
}

export function useScheduleImages(): { images: ScheduleImageItem[]; status: 'loading' | 'ready' | 'error' } {
  const [state, setState] = useState<{ images: ScheduleImageItem[]; status: 'loading' | 'ready' | 'error' }>({ images: [], status: 'loading' });
  useEffect(() => {
    let alive = true;
    const read = () => loadScheduleImages().then(
      images => { if (alive) setState({ images, status: 'ready' }); },
      () => { if (alive) setState(current => ({ ...current, status: 'error' })); },
    );
    void read();
    window.addEventListener(SCHEDULE_IMAGES_EVENT, read);
    return () => { alive = false; window.removeEventListener(SCHEDULE_IMAGES_EVENT, read); };
  }, []);
  return state;
}
