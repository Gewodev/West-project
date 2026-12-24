import { SECTIONS } from './sections';

export interface SettingsOption {
  /** Same id as the `data-setting` of its row. */
  id: string;
  section: string;
  label: string;
  /** Other words people use for it. */
  words?: string;
  /** Row to show when this one is hidden because its switch is off. */
  parent?: string;
}

const list = (section: string, rows: [id: string, label: string, words?: string, parent?: string][]): SettingsOption[] =>
  rows.map(([id, label, words, parent]) => ({ id, section, label, words, parent }));

/** Everything the search can find, in the order the pages show it. */
export const OPTIONS: readonly SettingsOption[] = [
];

export const optionById = (id: string) => OPTIONS.find(option => option.id === id);

export const plain = (text: string) => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export interface SearchHit { section: string; option?: string; label: string; place: string }

const INDEX = [
  ...SECTIONS.map(section => ({
    hit: { section: section.id, label: section.title, place: section.group ?? 'Tu cuenta' } as SearchHit,
    title: plain(section.title), text: plain(`${section.title} ${section.name ?? ''} ${section.words ?? ''}`),
  })),
  ...OPTIONS.map(option => {
    const place = SECTIONS.find(section => section.id === option.section)?.title ?? '';
    return {
      hit: { section: option.section, option: option.id, label: option.label, place } as SearchHit,
      title: plain(option.label), text: plain(`${option.label} ${option.words ?? ''} ${place}`),
    };
  }),
];

export function searchSettings(query: string): SearchHit[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return INDEX
    .map((entry, order) => {
      if (!words.every(word => entry.text.includes(word))) return null;
      // Names that start with the query first, then names that contain it, then related words.
      const rank = entry.title.startsWith(words[0]) ? 0 : words.every(word => entry.title.includes(word)) ? 1 : 2;
      return { hit: entry.hit, rank, order };
    })
    .filter(entry => entry !== null)
    .sort((a, b) => a.rank - b.rank || a.order - b.order)
    .map(entry => entry.hit);
}
