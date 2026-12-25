import { get, set } from 'idb-keyval';
import type { ScheduleProfile } from './scheduleProfiles';

export interface ScheduleImageItem {
  id: string;
  title: string;
  dataUrl: string;
}

export const SCHEDULE_IMAGES_KEY = 'owa_sched_images_v3';
export const SCHEDULE_IMAGES_EVENT = 'west:schedule-images-changed';

let images: ScheduleImageItem[] | null = null;
let reading: Promise<ScheduleImageItem[]> | null = null;

function readMirror(): ScheduleImageItem[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(SCHEDULE_IMAGES_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Rejects when the saved photos cannot be read, so callers never save an empty list over them. */
export function loadScheduleImages(): Promise<ScheduleImageItem[]> {
  if (images) return Promise.resolve(images);
  reading ??= get<ScheduleImageItem[]>(SCHEDULE_IMAGES_KEY)
    .then(saved => (images ??= saved?.length ? saved : readMirror()))
    .finally(() => { reading = null; });
  return reading;
}

export async function updateScheduleImages(
  change: (list: ScheduleImageItem[]) => ScheduleImageItem[]
): Promise<ScheduleImageItem[]> {
  const next = change(await loadScheduleImages());
  await set(SCHEDULE_IMAGES_KEY, next);
  images = next;
  try { localStorage.removeItem(SCHEDULE_IMAGES_KEY); } catch { /* IndexedDB already has them */ }
  window.dispatchEvent(new Event(SCHEDULE_IMAGES_EVENT));
  return next;
}

/** The photo of a schedule: the linked one, or the one saved with its same name before links existed. */
export function imageForSchedule(
  profile: Pick<ScheduleProfile, 'id' | 'name' | 'imageId'>,
  list: readonly ScheduleImageItem[],
  profiles: readonly Pick<ScheduleProfile, 'id' | 'imageId'>[]
): ScheduleImageItem | undefined {
  const linked = list.find(image => image.id === profile.imageId);
  if (linked) return linked;
  const taken = new Set(profiles.map(p => p.imageId));
  const free = list.filter(image => !taken.has(image.id));
  const name = profile.name.trim().toLowerCase();
  return free.find(image => image.title.trim().toLowerCase() === name)
    ?? (profiles.length === 1 && free.length === 1 ? free[0] : undefined);
}
