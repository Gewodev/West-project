import { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Copy, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import {
  NEW_SCHEDULE_ID, normalizeScheduleCourseName, parseScheduleJsonImport, SCHEDULE_PROMPT_TEMPLATE,
  type ParsedScheduleImportResult, type ScheduleImportMode, type ScheduleStoreState,
} from '../../lib/scheduleProfiles';
import ScheduleWeek from '../views/planificacion/ScheduleWeek';
import { Button, IconButton, Segmented } from './kit';
import WestSelect from './WestSelect';
import '../views/planificacion/planner.css';

type Parsed = Extract<ParsedScheduleImportResult, { ok: true }>;
type CourseRef = { id: string; name: string; color?: string };
const CREATE = '__create__';

/** Takes the answer of an AI chat. Works offline, without any key. */
export function SchedulePasteDialog({ courses, onClose, onParsed }: {
  courses: readonly CourseRef[]; onClose: () => void; onParsed: (parsed: Parsed) => void;
}) {
  const ref = useRef<HTMLElement>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  useDialogFocus(ref, true, onClose);
  const copy = async () => {
    try { await navigator.clipboard.writeText(SCHEDULE_PROMPT_TEMPLATE); toast.success('Instrucciones copiadas'); }
    catch { toast.error('No se pudieron copiar las instrucciones.'); }
  };
  const submit = () => {
    const parsed = parseScheduleJsonImport(text, courses);
    if (parsed.ok) onParsed(parsed);
    else setError(parsed.error);
  };
  return createPortal(
    <div className="wp-backdrop" onPointerDown={event => { if (event.target === event.currentTarget) onClose(); }}>
      <section ref={ref} className="wp-dialog" role="dialog" aria-modal="true" aria-label="Pegar respuesta de una IA" style={{ width: 520 }}>
        <header><h2>Pegar respuesta de una IA</h2><IconButton label="Cerrar" size={30} variant="ghost" onClick={onClose}><X size={16} /></IconButton></header>
        <div className="wp-dialog-body">
          <ol className="wp-steps">
            <li><span>Copia las instrucciones y envíalas con tu horario a ChatGPT, Claude o Gemini.</span><Button size="sm" onClick={() => void copy()}><Copy size={13} />Copiar instrucciones</Button></li>
            <li><span>Pega aquí lo que te responda.</span></li>
          </ol>
          <textarea className="input-base wp-paste" rows={8} autoFocus value={text} spellCheck={false} aria-label="Respuesta de la IA"
            onChange={event => { setText(event.target.value); setError(''); }} placeholder="{ &quot;blocks&quot;: [ … ] }" />
          {error && <p role="alert" className="wp-error">{error}</p>}
        </div>
        <footer><Button variant="primary" disabled={!text.trim()} onClick={submit}>Ver horario</Button></footer>
      </section>
    </div>, document.body);
}

export default function ScheduleImportPreviewModal({ parsed, fallbackName, initialTargetId, courses = [], store, onCancel, onConfirm }: {
  parsed: Parsed;
  fallbackName?: string;
  /** Schedule the photo belongs to. Without it, a non-empty schedule is never the default target. */
  initialTargetId?: string;
  courses?: readonly CourseRef[];
  store: ScheduleStoreState;
  onCancel: () => void;
  onConfirm: (courseAssignments: Record<string, string>, targetProfileId: string, mode: ScheduleImportMode) => void;
}) {
  const ref = useRef<HTMLElement>(null);
  useDialogFocus(ref, true, onCancel);
  const active = store.profiles.find(profile => profile.id === store.activeProfileId);
  const [targetId, setTargetId] = useState(() => store.profiles.some(profile => profile.id === initialTargetId)
    ? initialTargetId! : active && !active.blocks.length ? active.id : NEW_SCHEDULE_ID);
  const target = store.profiles.find(profile => profile.id === targetId);
  const [mode, setMode] = useState<ScheduleImportMode>(initialTargetId ? 'replace' : 'append');
  const [assignments, setAssignments] = useState<Record<string, string>>(() => Object.fromEntries(parsed.detectedCourses
    .map(course => [normalizeScheduleCourseName(course.name), course.matchedCourseId || CREATE])
    .filter(([key]) => key)));

  const created = Object.values(assignments).filter(value => value === CREATE).length;
  const blocks = useMemo(() => parsed.blocks.map(block => {
    const assigned = assignments[block.detectedCourseKey || normalizeScheduleCourseName(block.title)];
    return assigned === undefined ? block : { ...block, courseId: assigned && assigned !== CREATE ? assigned : undefined };
  }), [parsed.blocks, assignments]);
  const newName = parsed.name || fallbackName || 'Horario';

  return createPortal(
    <div className="wp-backdrop" onPointerDown={event => { if (event.target === event.currentTarget) onCancel(); }}>
      <section ref={ref} className="wp-dialog wp-import" role="dialog" aria-modal="true" aria-label="Vista previa del horario detectado" tabIndex={-1}>
        <header>
          <div><h2>{newName}</h2><p>{blocks.length} {blocks.length === 1 ? 'clase' : 'clases'} por semana</p></div>
          <IconButton label="Cerrar vista previa" size={30} variant="ghost" onClick={onCancel}><X size={16} /></IconButton>
        </header>
        <div className="wp-import-body">
          <div className="wp-import-week"><ScheduleWeek label="Clases detectadas" blocks={blocks} /></div>
          <aside>
            <div className="wp-field">
              <span>Guardar en</span>
              <WestSelect ariaLabel="Horario de destino" value={target ? targetId : NEW_SCHEDULE_ID} style={{ width: '100%' }}
                onChange={id => { setTargetId(id); setMode('append'); }}
                options={[{ value: NEW_SCHEDULE_ID, label: 'Un horario nuevo' }, ...store.profiles.map(profile => ({ value: profile.id, label: profile.name }))]} />
            </div>
            {!!target?.blocks.length && (
              <Segmented block label="Qué hacer con las clases actuales" value={mode} onChange={setMode} options={[
                { value: 'append', label: `Sumar a las ${target.blocks.length}` }, { value: 'replace', label: 'Reemplazar' },
              ]} />
            )}
            {parsed.detectedCourses.length > 0 && (
              <div className="wp-field">
                <span>Cursos</span>
                <ul className="wp-import-courses">
                  {parsed.detectedCourses.map(course => {
                    const key = normalizeScheduleCourseName(course.name);
                    const value = assignments[key] ?? '';
                    const color = courses.find(item => item.id === value)?.color || course.color;
                    return (
                      <li key={key || course.name}>
                        <i className="wp-dot" style={{ background: color }} />
                        <span title={course.name}>{course.name}</span>
                        <WestSelect compact ariaLabel={`Curso para ${course.name}`} value={value} style={{ width: 132 }}
                          onChange={next => setAssignments(current => ({ ...current, [key]: next }))}
                          options={[{ value: CREATE, label: 'Crear curso' }, { value: '', label: 'Sin curso' }, ...courses.map(item => ({ value: item.id, label: item.name, color: item.color }))]} />
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
            {parsed.skipped.length > 0 && (
              <p className="wp-error" role="status">No se leyó bien el día o la hora de: {parsed.skipped.join(', ')}. Añádelas a mano después.</p>
            )}
          </aside>
        </div>
        <footer>
          {created > 0 && <span className="wp-hint">Se {created === 1 ? 'creará 1 curso' : `crearán ${created} cursos`}.</span>}
          <Button onClick={onCancel}>Cancelar</Button>
          <Button variant="primary" onClick={() => onConfirm(assignments, target ? targetId : NEW_SCHEDULE_ID, target?.blocks.length ? mode : 'replace')}>Guardar horario</Button>
        </footer>
      </section>
    </div>, document.body);
}
