import { useSyncExternalStore } from 'react';
import { Copy, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { lyricMarks, studyText, type MarkedSong } from '../../lib/lyricMarks';
import { guessTargetLang, translateWords } from '../../lib/lyricsTranslate';

/** Words that still lack a meaning (highlighted without a connection) are looked up before copying. */
async function complete(trackId: string, song: MarkedSong): Promise<MarkedSong> {
  const missing = song.marks.filter(mark => !mark.meaning).map(mark => mark.word);
  if (!missing.length) return song;
  try {
    const into = guessTargetLang(song.marks.map(mark => mark.line));
    const meanings = await translateWords(missing, into, AbortSignal.timeout(5000));
    lyricMarks.setMeanings(trackId, Object.fromEntries(missing.map((word, i) => [word, meanings[i]])));
  } catch { /* the words are still worth copying */ }
  return lyricMarks.song(trackId) || song;
}

async function copy(trackId: string, withLines: boolean) {
  const song = lyricMarks.song(trackId);
  if (!song) return;
  try {
    const full = await complete(trackId, song);
    await navigator.clipboard.writeText(studyText(full, withLines));
    toast.success(full.marks.length === 1 ? 'Palabra copiada' : `${full.marks.length} palabras copiadas`);
    lyricMarks.offer('');
  } catch {
    toast.error('No se pudo copiar. Inténtalo otra vez.');
  }
}

/** Offers the highlighted words when a song finishes; it stays while the next one starts. */
export default function LyricStudyCard() {
  const trackId = useSyncExternalStore(lyricMarks.subscribe, lyricMarks.offered);
  const marks = useSyncExternalStore(lyricMarks.subscribe, () => lyricMarks.of(trackId));
  if (!trackId || !marks.length) return null;
  return (
    <aside className="lyrics-study" aria-label="Palabras resaltadas">
      <header>
        <div>
          <strong>{marks.length === 1 ? '1 palabra resaltada' : `${marks.length} palabras resaltadas`}</strong>
          <small>{lyricMarks.song(trackId)?.title}</small>
        </div>
        <button type="button" className="unstyled-btn" aria-label="Cerrar" title="Cerrar" onClick={() => lyricMarks.offer('')}><X size={15} /></button>
      </header>
      <ul>
        {marks.map(mark => (
          <li key={mark.key}>
            <button type="button" className="unstyled-btn" title="Quitar resaltado" onClick={() => lyricMarks.toggle(trackId, lyricMarks.song(trackId)!, mark.word, mark.line)}>
              <b>{mark.word}</b>{mark.meaning && <span>{mark.meaning}</span>}
            </button>
          </li>
        ))}
      </ul>
      <footer>
        <button type="button" className="btn-primary" onClick={() => void copy(trackId, false)}><Copy size={13} /> Copiar palabras</button>
        <button type="button" className="btn-secondary" onClick={() => void copy(trackId, true)}>Con sus versos</button>
      </footer>
    </aside>
  );
}
