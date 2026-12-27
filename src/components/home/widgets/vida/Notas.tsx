import { memo, useMemo } from 'react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { Plus } from 'lucide-react';
import { fmtClock, useAppSlice, type Note } from '../../../../store/AppContext';
import { Button } from '../../../ui/kit';
import { useToday } from '../../data/clock';
import { dayKey } from '../../data/format';
import { FitList } from '../../FitList';
import type { WidgetProps } from '../../types';
import { WidgetCard, WidgetEmpty } from '../../WidgetCard';
import { tone, useTimeFormat } from '../agenda/shared';

function decodeEntities(raw: string): string {
  return raw
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number.parseInt(num, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&nbsp;/g, ' ')
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
    .replace(/&hellip;/g, '…')
    .replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/&lsquo;|&rsquo;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
}

/** Text of a note without its markup or repeated heading. */
function excerpt(html: string, title?: string): string {
  const plain = decodeEntities(
    html
      .slice(0, 1800)
      .replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<\/(?:p|div|li|h[1-6]|blockquote|tr)>|<br\s*\/?>/gi, ' ')
      .replace(/<[^>]*(>|$)/g, '')
  )
    .replace(/(?:^|\s)#{1,6}\s+/g, ' ')
    .replace(/-\s*\[[ xX]\]\s*/g, '')
    .replace(/(\*\*|__|`|~~)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const cleanTitle = (title || '').trim();
  if (cleanTitle && plain.toLocaleLowerCase().startsWith(cleanTitle.toLocaleLowerCase())) {
    return plain.slice(cleanTitle.length).replace(/^[\s.:·—–-]+/, '').slice(0, 180);
  }
  return plain.slice(0, 180);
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

function when(iso: string, today: string, timeFormat?: '12h' | '24h'): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  if (dayKey(date) === today) return fmtClock(format(date, 'HH:mm'), timeFormat);
  const days = Math.round((new Date(`${today}T12:00`).getTime() - new Date(`${dayKey(date)}T12:00`).getTime()) / 86_400_000);
  return days === 1 ? 'Ayer' : days > 1 && days < 7 ? format(date, 'EEE', { locale: es }).replace('.', '') : format(date, 'd MMM', { locale: es }).replace('.', '');
}

export const Notas = memo(function Notas({ h }: WidgetProps) {
  const { courses = [] } = useAppSlice(['courses']);
  const notes = useRecentNotes();
  const today = useToday();
  const timeFormat = useTimeFormat();
  const { openNote, newNote } = useOpenNote();
  const tall = h >= 3;
  const courseColors = useMemo(
    () => new Map(courses.map(course => [course.name.trim().toLocaleLowerCase(), course.color])),
    [courses],
  );
  const items = useMemo(() => notes.slice(0, 14).map(note => {
    const title = note.title?.trim() || '';
    const text = excerpt(note.content || '', title);
    const courseName = note.course?.trim() || '';
    const courseColor = courseName ? courseColors.get(courseName.toLocaleLowerCase()) : undefined;
    return {
      note,
      heading: title || text || 'Sin título',
      preview: title ? text : '',
      courseName,
      courseColor,
    };
  }), [notes, courseColors]);

  return (
    <WidgetCard title="Notas recientes" className="wv-notes" action={{ label: 'Nueva nota', children: <Plus size={17} />, onClick: newNote }}>
      {items.length ? (
        <FitList items={items} row={tall ? 56 : 36} columnWidth={300} label="Notas" render={({ note, heading, preview, courseName, courseColor }) => {
          const time = when(note.updatedAt, today, timeFormat);
          const showMeta = tall && (courseName || preview);
          return (
            <li key={note.id}>
              <button type="button" className="unstyled-btn wv-btn wv-hover wv-note" onClick={() => openNote(note.id)}>
                <span><b>{heading}</b>{time && <time dateTime={note.updatedAt || undefined}>{time}</time>}</span>
                {showMeta && (
                  <small className="wv-note-meta">
                    {courseName && (
                      <span className="wv-note-course">
                        <i className="wh-dot" style={tone(courseColor)} />
                        <span>{courseName}</span>
                      </span>
                    )}
                    {preview && <span className="wv-note-excerpt">{preview}</span>}
                  </small>
                )}
              </button>
            </li>
          );
        }} />
      ) : <WidgetEmpty action={<Button size="sm" onClick={newNote}>Escribir una nota</Button>}>Tus últimas notas aparecerán aquí.</WidgetEmpty>}
    </WidgetCard>
  );
});

export const StatNotas = memo(function StatNotas(_: WidgetProps) {
  const notes = useRecentNotes();
  const today = useToday();
  const timeFormat = useTimeFormat();
  const { openAll } = useOpenNote();
  const last = notes[0];
  return (
    <WidgetCard title="Notas" className="wv-stat" onOpen={openAll} openLabel={`${notes.length} notas. Abrir Notas`}>
      <strong className="wh-num">{notes.length}</strong>
      <p>{last ? <>{last.title || 'Sin título'}<span>{when(last.updatedAt, today, timeFormat)}</span></> : 'Aún no hay notas'}</p>
    </WidgetCard>
  );
});
