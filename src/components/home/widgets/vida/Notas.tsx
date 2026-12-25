import { memo, useMemo } from 'react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { Plus } from 'lucide-react';
import { useAppSlice, type Note } from '../../../../store/AppContext';
import { useToday } from '../../data/clock';
import { dayKey } from '../../data/format';
import { FitList } from '../../FitList';
import type { WidgetProps } from '../../types';
import { WidgetCard, WidgetEmpty } from '../../WidgetCard';

/** Text of a note without its markup. Long notes are cut first: only the start shows. */
function excerpt(html: string): string {
  return html.slice(0, 1500).replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*(>|$)/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim().slice(0, 180);
}

function useRecentNotes(): Note[] {
  const { notes = [] } = useAppSlice(['notes']);
  return useMemo(() => notes.filter(note => !note.deletedAt && !note.isCoursePrivate && (note.title || note.content))
    .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')), [notes]);
}

function useOpenNote() {
  const { setNavigateTo } = useAppSlice(['setNavigateTo']);
  return {
    openNote: (id: string) => { sessionStorage.setItem('apheka_open_note', id); setNavigateTo('notas'); },
    openAll: () => setNavigateTo('notas'),
    newNote: () => { setNavigateTo('notas'); setTimeout(() => window.dispatchEvent(new Event('apheka:new-note')), 80); },
  };
}

function when(iso: string, today: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  if (dayKey(date) === today) return format(date, 'HH:mm');
  const days = Math.round((new Date(`${today}T12:00`).getTime() - new Date(`${dayKey(date)}T12:00`).getTime()) / 86_400_000);
  return days === 1 ? 'Ayer' : days > 1 && days < 7 ? format(date, 'EEE', { locale: es }).replace('.', '') : format(date, 'd MMM', { locale: es }).replace('.', '');
}

export const Notas = memo(function Notas({ h }: WidgetProps) {
  const notes = useRecentNotes();
  const today = useToday();
  const { openNote, newNote } = useOpenNote();
  const tall = h >= 3;
  const items = useMemo(() => notes.slice(0, 14).map(note => ({ note, text: excerpt(note.content || '') })), [notes]);
  return (
    <WidgetCard title="Notas recientes" className="wv-notes" action={{ label: 'Nueva nota', children: <Plus size={17} />, onClick: newNote }}>
      {items.length ? (
        <FitList items={items} row={tall ? 54 : 34} columnWidth={300} label="Notas" render={({ note, text }) => (
          <li key={note.id}>
            <button type="button" className="unstyled-btn wv-btn wv-hover wv-note" onClick={() => openNote(note.id)}>
              <span><b>{note.title || text || 'Sin título'}</b><time dateTime={note.updatedAt}>{when(note.updatedAt, today)}</time></span>
              {tall && <small>{text || note.course || 'Sin contenido todavía'}</small>}
            </button>
          </li>
        )} />
      ) : <WidgetEmpty action={<button type="button" className="btn-secondary" onClick={newNote}>Escribir una nota</button>}>Tus últimas notas aparecerán aquí.</WidgetEmpty>}
    </WidgetCard>
  );
});

export const StatNotas = memo(function StatNotas(_: WidgetProps) {
  const notes = useRecentNotes();
  const today = useToday();
  const { openAll } = useOpenNote();
  const last = notes[0];
  return (
    <WidgetCard title="Notas" className="wv-stat" onOpen={openAll} openLabel={`${notes.length} notas. Abrir Notas`}>
      <strong className="wh-num">{notes.length}</strong>
      <p>{last ? <>{last.title || 'Sin título'}<span>{when(last.updatedAt, today)}</span></> : 'Aún no hay notas'}</p>
    </WidgetCard>
  );
});
