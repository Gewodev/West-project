import { useEffect, useState, useSyncExternalStore } from 'react';
import { Check, Copy, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { lyricMarks, markKey, studyText, type LyricMark } from '../../lib/lyricMarks';
import { guessTargetLang, translateWords } from '../../lib/lyricsTranslate';

async function writeClipboardFast(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      /* fallback below */
    }
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  area.style.pointerEvents = 'none';
  document.body.appendChild(area);
  area.select();
  const ok = document.execCommand('copy');
  area.remove();
  if (!ok) throw new Error('copy failed');
}

function singleWordText(mark: LyricMark): string {
  const meaning = mark.meaning && markKey(mark.meaning) !== mark.key ? ` — ${mark.meaning}` : '';
  return `${mark.word}${meaning}`;
}

/** Offers the highlighted words when a song finishes; it stays while the next one starts. */
export default function LyricStudyCard() {
  const trackId = useSyncExternalStore(lyricMarks.subscribe, lyricMarks.offered);
  const marks = useSyncExternalStore(lyricMarks.subscribe, () => lyricMarks.of(trackId));
  const [copiedMode, setCopiedMode] = useState<'words' | 'lines' | null>(null);

  // Pre-fetch missing meanings in the background so copying never waits on network.
  useEffect(() => {
    if (!trackId || !marks.length) return;
    const missing = marks.filter(mark => !mark.meaning).map(mark => mark.word);
    if (!missing.length) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 10000);
    const into = guessTargetLang(marks.map(mark => mark.line));
    void translateWords(missing, into, controller.signal)
      .then(meanings => {
        if (controller.signal.aborted) return;
        lyricMarks.setMeanings(trackId, Object.fromEntries(missing.map((word, i) => [word, meanings[i]])));
      })
      .catch(() => {})
      .finally(() => window.clearTimeout(timer));
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [trackId, marks]);

  useEffect(() => {
    setCopiedMode(null);
  }, [trackId]);

  const copyAll = async (withLines: boolean) => {
    const song = lyricMarks.song(trackId);
    if (!song) return;
    try {
      await writeClipboardFast(studyText(song, withLines));
      setCopiedMode(withLines ? 'lines' : 'words');
      toast.success(song.marks.length === 1 ? 'Palabra copiada' : `${song.marks.length} palabras copiadas`);
      window.setTimeout(() => lyricMarks.offer(''), 280);
    } catch {
      toast.error('No se pudo copiar. Inténtalo otra vez.');
    }
  };

  const copyOne = async (mark: LyricMark) => {
    try {
      await writeClipboardFast(singleWordText(mark));
      toast.success(`Copiado: ${mark.word}`);
    } catch {
      toast.error('No se pudo copiar. Inténtalo otra vez.');
    }
  };

  if (!trackId || !marks.length) return null;
  const song = lyricMarks.song(trackId);
  return (
    <aside className="lyrics-study" aria-label="Palabras resaltadas">
      <header>
        <div>
          <strong>{marks.length === 1 ? '1 palabra resaltada' : `${marks.length} palabras resaltadas`}</strong>
          <small>{song?.title}</small>
        </div>
        <button type="button" className="unstyled-btn" aria-label="Cerrar" title="Cerrar" onClick={() => lyricMarks.offer('')}><X size={15} /></button>
      </header>
      <ul>
        {marks.map(mark => (
          <li key={mark.key} className="lyrics-study-chip">
            <button type="button" className="unstyled-btn lyrics-study-copy" title="Copiar palabra" onClick={() => void copyOne(mark)}>
              <b>{mark.word}</b>{mark.meaning && <span>{mark.meaning}</span>}
            </button>
            <button
              type="button"
              className="unstyled-btn lyrics-study-remove"
              aria-label={`Quitar ${mark.word}`}
              title="Quitar resaltado"
              onClick={() => song && lyricMarks.toggle(trackId, song, mark.word, mark.line)}
            >
              <X size={12} />
            </button>
          </li>
        ))}
      </ul>
      <footer>
        <button type="button" className="btn-primary" onClick={() => void copyAll(false)}>
          {copiedMode === 'words' ? <Check size={13} /> : <Copy size={13} />}
          {copiedMode === 'words' ? 'Copiado' : 'Copiar palabras'}
        </button>
        <button type="button" className="btn-secondary" onClick={() => void copyAll(true)}>
          {copiedMode === 'lines' ? 'Copiado' : 'Con sus versos'}
        </button>
      </footer>
    </aside>
  );
}
