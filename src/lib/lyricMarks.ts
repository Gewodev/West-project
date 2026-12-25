/** Words the listener highlights in a song, to study them later. Kept across restarts. */

export type LyricMark = { key: string; word: string; line: string; meaning?: string };
export type MarkedSong = { title: string; artist: string; marks: LyricMark[]; at: number };

const STORE = 'west_lyric_marks_v1';
const MAX_SONGS = 300;
const NONE: LyricMark[] = [];

let book: Record<string, MarkedSong> | null = null;
/** The song whose study list is being offered, or ''. It survives the change to the next song. */
let offered = '';
const listeners = new Set<() => void>();

function read(): Record<string, MarkedSong> {
  if (book) return book;
  try {
    const value = JSON.parse(localStorage.getItem(STORE) || '{}');
    book = value && typeof value === 'object' ? value : {};
  } catch {
    book = {};
  }
  return book!;
}

const emit = () => listeners.forEach(listener => listener());

function save(trackId: string, song: MarkedSong) {
  const next = { ...read(), [trackId]: song };
  if (!song.marks.length) delete next[trackId];
  book = Object.fromEntries(Object.entries(next).sort((a, b) => b[1].at - a[1].at).slice(0, MAX_SONGS));
  try { localStorage.setItem(STORE, JSON.stringify(book)); } catch { /* quota: stays for this session */ }
  emit();
}

/** The word without its punctuation, so every appearance of it lights up. */
export function markKey(word: string): string {
  return word.toLocaleLowerCase().replace(/[’‘]/g, "'").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
}

export const lyricMarks = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  of: (trackId?: string): LyricMark[] => (trackId && read()[trackId]?.marks) || NONE,
  song: (trackId: string): MarkedSong | undefined => read()[trackId],
  offered: () => offered,
  offer(trackId: string) {
    if (offered === trackId) return;
    offered = trackId;
    emit();
  },
  /** Highlights a word, or clears it if it already was. Returns the word when it was added. */
  toggle(trackId: string, song: { title: string; artist: string }, text: string, line: string): string | null {
    const key = markKey(text);
    if (!key) return null;
    const marks = lyricMarks.of(trackId);
    const has = marks.some(mark => mark.key === key);
    const word = text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').toLocaleLowerCase();
    save(trackId, {
      ...song,
      at: Date.now(),
      marks: has ? marks.filter(mark => mark.key !== key) : [...marks, { key, word, line: line.trim() }],
    });
    return has ? null : word;
  },
  setMeanings(trackId: string, meanings: Record<string, string>) {
    const song = read()[trackId];
    if (!song) return;
    save(trackId, {
      ...song,
      marks: song.marks.map(mark => (meanings[mark.word] ? { ...mark, meaning: meanings[mark.word] } : mark)),
    });
  },
};

/** The list as it goes to the clipboard. */
export function studyText(song: MarkedSong, withLines: boolean): string {
  const rows = song.marks.map(mark => {
    const meaning = mark.meaning && markKey(mark.meaning) !== mark.key ? ` — ${mark.meaning}` : '';
    return `${mark.word}${meaning}${withLines && mark.line ? `\n    “${mark.line}”` : ''}`;
  });
  return `${song.title} — ${song.artist}\n\n${rows.join(withLines ? '\n\n' : '\n')}`;
}
