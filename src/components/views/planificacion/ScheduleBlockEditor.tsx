import React, { useState } from 'react';
import { Copy, ImagePlus, Trash2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAppSlice } from '../../../store/AppContext';
import WestSelect from '../../ui/WestSelect';
import WestTimePicker from '../../ui/WestTimePicker';
import { Button, IconButton } from '../../ui/kit';
import {
  compressScheduleImageDataUrl, DAY_LABELS_FULL, DAY_LABELS_SHORT, findBestCourseMatch, loadScheduleStore, newBlockId,
  saveScheduleStore, SCHEDULE_BLOCK_COLORS, withScheduleBlocks, type ScheduleBlock,
} from '../../../lib/scheduleProfiles';
import { DAY_MINUTES, endMinutes, toClock, toMinutes } from '../../../lib/timeGrid';
import './planner.css';

export type ScheduleBlockDraft = Partial<ScheduleBlock> & Pick<ScheduleBlock, 'day' | 'startTime' | 'endTime'>;

const readFile = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});

/** Creates or edits one class. Several days save the same class on each of them. */
export default function ScheduleBlockEditor({ profileId, block, onDone }: {
  profileId: string;
  block: ScheduleBlockDraft;
  onDone: () => void;
}) {
  const { courses } = useAppSlice(['courses']);
  const editing = !!block.id;
  const [title, setTitle] = useState(block.title || '');
  const [courseId, setCourseId] = useState(block.courseId || '');
  const [courseChosen, setCourseChosen] = useState(editing);
  const [days, setDays] = useState([block.day]);
  const [start, setStart] = useState(block.startTime);
  const [end, setEnd] = useState(block.endTime);
  const [room, setRoom] = useState(block.room || '');
  const [teacher, setTeacher] = useState(block.teacher || '');
  const [color, setColor] = useState(block.color || SCHEDULE_BLOCK_COLORS[0]);
  const [cover, setCover] = useState(block.coverImage);
  const [error, setError] = useState('');

  const linkCourse = (id: string) => {
    const course = courses.find(item => item.id === id);
    setCourseId(id);
    if (!course) return;
    if (course.color) setColor(course.color);
    if (!title.trim()) setTitle(course.name);
    if (!room.trim() && course.room) setRoom(course.room);
    if (!teacher.trim() && (course.teacherName || course.teacher)) setTeacher(course.teacherName || course.teacher || '');
  };
  const rename = (value: string) => {
    setTitle(value);
    setError('');
    if (courseChosen) return;
    const match = findBestCourseMatch(value, courses);
    setCourseId(match?.id || '');
    if (match?.color) setColor(match.color);
  };
  // Changing the start keeps the length of the class, as in any calendar.
  const changeStart = (value: string) => {
    const length = Math.max(15, endMinutes(end, toMinutes(start)) - toMinutes(start));
    setStart(value);
    setEnd(toClock(Math.min(DAY_MINUTES, toMinutes(value) + length)));
    setError('');
  };
  const toggleDay = (day: number) => setDays(current => current.includes(day)
    ? current.length > 1 ? current.filter(item => item !== day) : current
    : [...current, day].sort((a, b) => a - b));

  const pickCover = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try { setCover(await compressScheduleImageDataUrl(await readFile(file), 640)); }
    catch { toast.error('No se pudo leer la imagen.'); }
  };

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    if (!title.trim()) { setError('Escribe el nombre de la clase.'); return; }
    const from = toMinutes(start);
    const until = end === '00:00' ? DAY_MINUTES : toMinutes(end);
    if (until <= from) { setError('La hora de fin debe ser posterior a la de inicio.'); return; }
    const store = loadScheduleStore();
    const profile = store.profiles.find(item => item.id === profileId);
    if (!profile || (editing && !profile.blocks.some(item => item.id === block.id))) {
      toast.error('Esta clase ya no está en el horario.');
      onDone();
      return;
    }
    const data = {
      title: title.trim(), startTime: start, endTime: toClock(until), color, courseId: courseId || undefined,
      room: room.trim() || undefined, teacher: teacher.trim() || undefined, coverImage: cover,
    };
    const home = days.includes(block.day) ? block.day : days[0];
    saveScheduleStore(withScheduleBlocks(store, profileId, blocks => [
      ...blocks.map(item => item.id === block.id ? { ...item, ...data, day: home } : item),
      ...days.filter(day => !editing || day !== home).map(day => ({ ...data, day, id: newBlockId() })),
    ]));
    onDone();
  };

  const remove = () => {
    const before = loadScheduleStore();
    const removed = before.profiles.find(item => item.id === profileId)?.blocks.find(item => item.id === block.id);
    if (!removed) { onDone(); return; }
    saveScheduleStore(withScheduleBlocks(before, profileId, blocks => blocks.filter(item => item.id !== removed.id)));
    onDone();
    toast(t => (
      <span className="wp-undo">«{removed.title}» eliminada
        <button type="button" onClick={() => {
          saveScheduleStore(withScheduleBlocks(loadScheduleStore(), profileId, blocks => [...blocks, removed]));
          toast.dismiss(t.id);
        }}>Deshacer</button>
      </span>
    ), { duration: 6000 });
  };

  const swatches = [...new Set([color.toUpperCase(), ...SCHEDULE_BLOCK_COLORS])].slice(0, 9);

  return (
    <form className="wp-editor" onSubmit={save} style={{ '--tone': color } as React.CSSProperties}>
      <header>
        <h3>{editing ? 'Editar clase' : 'Nueva clase'}</h3>
        <IconButton label="Cerrar" size={28} variant="ghost" onClick={onDone}><X size={15} /></IconButton>
      </header>
      <label className="wp-field">
        <span>Nombre</span>
        <input className="input-base" autoFocus value={title} onChange={event => rename(event.target.value)} placeholder="Cálculo II" />
      </label>
      <div className="wp-field">
        <span>Curso</span>
        <WestSelect
          ariaLabel="Curso vinculado"
          value={courseId}
          placeholder="Sin curso vinculado"
          onChange={id => { setCourseChosen(true); linkCourse(id); }}
          options={[{ value: '', label: 'Sin curso vinculado' }, ...courses.map(course => ({ value: course.id, label: course.name, color: course.color }))]}
          style={{ width: '100%' }}
        />
      </div>
      <div className="wp-days" role="group" aria-label="Días">
        {DAY_LABELS_SHORT.map((letter, day) => (
          <button key={day} type="button" className="unstyled-btn" aria-label={DAY_LABELS_FULL[day]} aria-pressed={days.includes(day)} onClick={() => toggleDay(day)}>{letter}</button>
        ))}
      </div>
      <div className="wp-field-row">
        <div className="wp-field"><span>Inicio</span><WestTimePicker ariaLabel="Hora de inicio" value={start} onChange={changeStart} /></div>
        <div className="wp-field"><span>Fin</span><WestTimePicker ariaLabel="Hora de fin" value={end} onChange={value => { setEnd(value); setError(''); }} /></div>
      </div>
      <div className="wp-field-row">
        <label className="wp-field"><span>Aula</span><input className="input-base" value={room} onChange={event => setRoom(event.target.value)} placeholder="Opcional" /></label>
        <label className="wp-field"><span>Docente</span><input className="input-base" value={teacher} onChange={event => setTeacher(event.target.value)} placeholder="Opcional" /></label>
      </div>
      <div className="wp-look">
        <div className="wp-swatches" role="group" aria-label="Color">
          {swatches.map(hex => (
            <button key={hex} type="button" className="unstyled-btn" aria-label={`Color ${hex}`} aria-pressed={hex === color.toUpperCase()} style={{ background: hex }} onClick={() => setColor(hex)} />
          ))}
        </div>
        <label className="wp-cover" title={cover ? 'Cambiar portada' : 'Añadir portada'} style={cover ? { backgroundImage: `url(${JSON.stringify(cover)})` } : undefined}>
          {!cover && <ImagePlus size={15} aria-hidden="true" />}
          <input type="file" accept="image/png,image/jpeg,image/webp,image/avif" aria-label={cover ? 'Cambiar portada' : 'Añadir portada'} onChange={event => void pickCover(event)} />
        </label>
        {cover && <IconButton label="Quitar portada" size={24} variant="ghost" type="button" onClick={() => setCover(undefined)}><X size={13} /></IconButton>}
      </div>
      {error && <p role="alert" className="wp-error">{error}</p>}
      <footer>
        {editing && <IconButton label="Eliminar clase" type="button" variant="ghost" onClick={remove}><Trash2 size={16} /></IconButton>}
        <Button type="submit" variant="primary" style={{ marginLeft: 'auto' }}>
          {editing && days.length > 1 ? <><Copy size={14} aria-hidden="true" />Guardar en {days.length} días</> : editing ? 'Guardar' : days.length > 1 ? `Añadir a ${days.length} días` : 'Añadir'}
        </Button>
      </footer>
    </form>
  );
}
