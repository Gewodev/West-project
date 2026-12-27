import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Menu from '@radix-ui/react-dropdown-menu';
import {
  BookOpen, BookPlus, CalendarPlus, CopyPlus, Download, Eraser, ImagePlus, Images, Link2, Loader2, MessageSquareText,
  MoreHorizontal, Pencil, Plus, Trash2, TriangleAlert, Unlink, ZoomIn, ZoomOut,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useAppSlice } from '../../../store/AppContext';
import { useScheduleImages, useScheduleStore } from '../../../hooks/useScheduleStore';
import { parseScheduleImageWithAi } from '../../../lib/westAi';
import { imageForSchedule, loadScheduleImages, updateScheduleImages, type ScheduleImageItem } from '../../../lib/scheduleImages';
import {
  applyScheduleImportWithCourses, compressScheduleImageDataUrl, DAY_LABELS_FULL, getPlannerScheduleProfileIds, loadScheduleStore,
  newBlockId, normalizeScheduleCourseName, parseScheduleJsonImport, saveScheduleStore, setActiveScheduleProfile, withNewSchedule,
  withoutSchedule, withPlannerLink, withScheduleBlocks, type ParsedScheduleImportResult, type ScheduleProfile, type ScheduleStoreState,
} from '../../../lib/scheduleProfiles';
import { endMinutes, toClock, toMinutes } from '../../../lib/timeGrid';
import ScheduleImportPreviewModal, { SchedulePasteDialog } from '../../ui/ScheduleImportPreviewModal';
import { Button, IconButton, Segmented, Switch } from '../../ui/kit';
import AnchoredPanel from './AnchoredPanel';
import ScheduleBlockEditor, { type ScheduleBlockDraft } from './ScheduleBlockEditor';
import ScheduleFreeTime from './ScheduleFreeTime';
import ScheduleWeek from './ScheduleWeek';
import type { GridSpan } from './TimeGrid';
import './planner.css';

export interface ScheduleClass {
  id: string;
  title: string;
  courseId?: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  room?: string;
  teacher?: string;
  color: string;
  type?: 'class' | 'break' | 'meal';
  source?: { profileId: string; blockId: string };
}

type Parsed = Extract<ParsedScheduleImportResult, { ok: true }>;
const errorText = (error: unknown, fallback: string) => (typeof error === 'string' ? error : error instanceof Error ? error.message : '') || fallback;

function MenuItem({ icon, danger, disabled, onSelect, children }: {
  icon: React.ReactNode; danger?: boolean; disabled?: boolean; onSelect: () => void; children: React.ReactNode;
}) {
  return <Menu.Item className="w-menu-item" data-tone={danger ? 'danger' : undefined} disabled={disabled} onSelect={onSelect}>{icon}<span>{children}</span></Menu.Item>;
}

/** Subjects of the week: how many hours each one takes and which course it belongs to. */
function subjectsOf(profile: ScheduleProfile) {
  const subjects = new Map<string, { key: string; name: string; courseId?: string; color: string; minutes: number; ids: string[] }>();
  for (const block of profile.blocks) {
    const key = block.courseId || normalizeScheduleCourseName(block.title) || block.id;
    const start = toMinutes(block.startTime);
    const subject = subjects.get(key) || { key, name: block.title, courseId: block.courseId, color: block.color, minutes: 0, ids: [] };
    subject.minutes += endMinutes(block.endTime, start) - start;
    subject.ids.push(block.id);
    subjects.set(key, subject);
  }
  return [...subjects.values()].sort((a, b) => b.minutes - a.minutes);
}

function clashesOf(profile: ScheduleProfile): string[] {
  const clashes: string[] = [];
  const blocks = [...profile.blocks].sort((a, b) => a.day - b.day || a.startTime.localeCompare(b.startTime));
  blocks.forEach((block, index) => {
    for (const other of blocks.slice(index + 1)) {
      if (other.day !== block.day || other.startTime >= block.endTime) break;
      clashes.push(`${block.title} y ${other.title}, ${DAY_LABELS_FULL[block.day].toLowerCase()} a las ${other.startTime}`);
    }
  });
  return clashes;
}

const hoursLabel = (minutes: number) => `${Number((minutes / 60).toFixed(1)).toLocaleString('es')} h`;

export default function ScheduleBuilder() {
  const { courses, addCourse, navigateToCourse } = useAppSlice(['courses', 'addCourse', 'navigateToCourse']);
  const store = useScheduleStore();
  const { images, status: imagesStatus } = useScheduleImages();
  const profile = store.profiles.find(item => item.id === store.activeProfileId) || store.profiles[0];
  const connected = getPlannerScheduleProfileIds(store);
  const image = imageForSchedule(profile, images, store.profiles);

  const [views, setViews] = useState<Record<string, 'week' | 'image'>>({});
  const view = views[profile.id] ?? (!profile.blocks.length && image ? 'image' : 'week');
  const [editor, setEditor] = useState<{ block: ScheduleBlockDraft; anchor: DOMRect } | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [freeTime, setFreeTime] = useState(false);
  const [reading, setReading] = useState(false);
  const [preview, setPreview] = useState<{ parsed: Parsed; image?: ScheduleImageItem; targetId?: string } | null>(null);
  const [zoom, setZoom] = useState(1);
  const fileInput = useRef<HTMLInputElement>(null);
  const imageOwner = useRef<string | undefined>(undefined);
  const moreButton = useRef<HTMLButtonElement>(null);
  const activeTab = useRef<HTMLButtonElement>(null);

  const subjects = useMemo(() => subjectsOf(profile), [profile]);
  const clashes = useMemo(() => clashesOf(profile), [profile]);
  const courseById = useMemo(() => new Map(courses.map(course => [course.id, course])), [courses]);

  useEffect(() => { setEditor(null); setRenaming(false); setZoom(1); activeTab.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [profile.id]);

  const show = useCallback((id: string, next: 'week' | 'image') => setViews(current => ({ ...current, [id]: next })), []);
  const attempt = (change: () => void) => {
    try { change(); } catch (error) { toast.error(errorText(error, 'No se pudo guardar el horario.')); }
  };
  const undoable = (text: string, next: ScheduleStoreState, restore: (current: ScheduleStoreState) => ScheduleStoreState) => {
    saveScheduleStore(next);
    toast(t => (
      <span className="wp-undo">{text}
        <button type="button" onClick={() => { saveScheduleStore(restore(loadScheduleStore())); toast.dismiss(t.id); }}>Deshacer</button>
      </span>
    ), { duration: 6000 });
  };
  const clearBlocks = () => {
    const { id, blocks } = profile;
    undoable('Clases quitadas', withScheduleBlocks(store, id, () => []), current => withScheduleBlocks(current, id, added => [...blocks, ...added]));
  };
  const deleteSchedule = () => {
    const index = store.profiles.indexOf(profile);
    const wasConnected = connected.includes(profile.id);
    undoable(`«${profile.name}» eliminado`, withoutSchedule(store, profile.id), current => {
      const others = current.profiles.filter(item => item.blocks.length || item.id !== 'default');
      return { ...withPlannerLink(current, profile.id, wasConnected), activeProfileId: profile.id, profiles: [...others.slice(0, index), profile, ...others.slice(index)] };
    });
  };

  // ── Photo ──────────────────────────────────────────────────────────────
  // The photo goes to the schedule that asked for it, or to the open one while it is
  // empty. Otherwise it starts another schedule, so nothing loaded before is replaced.
  const addImage = useCallback(async (file: File, forSchedule?: string) => {
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      const saved = await loadScheduleImages();
      const current = loadScheduleStore();
      const known = saved.find(item => item.dataUrl === dataUrl);
      const owner = known && current.profiles.find(item => item.imageId === known.id);
      if (owner && !forSchedule) { setActiveScheduleProfile(owner.id); show(owner.id, 'image'); return; }
      const photo = known ?? { id: crypto.randomUUID(), title: file.name.replace(/\.[^.]+$/, '').replace(/^image$/i, '') || 'Horario', dataUrl };
      const open = current.profiles.find(item => item.id === (forSchedule ?? current.activeProfileId)) || current.profiles[0];
      const useOpen = !!forSchedule || (!open.blocks.length && !imageForSchedule(open, saved, current.profiles));
      const created = useOpen ? null : withNewSchedule(current, photo.title, { imageId: photo.id });
      if (!known) await updateScheduleImages(list => [...list, photo]);
      saveScheduleStore(created?.store ?? {
        ...withPlannerLink(current, open.id, true),
        profiles: current.profiles.map(item => item.id === open.id ? { ...item, imageId: photo.id } : item),
      });
      show(created?.profile.id ?? open.id, 'image');
      toast.success('Imagen guardada. Pulsa «Generar horario» para detectar tus clases.');
    } catch (error) {
      toast.error(errorText(error, 'No se pudo guardar la imagen. Inténtalo otra vez.'));
    }
  }, [show]);
  const chooseImage = (forSchedule?: string) => { imageOwner.current = forSchedule; fileInput.current?.click(); };

  const linkImage = (item: ScheduleImageItem) => {
    const current = loadScheduleStore();
    saveScheduleStore({ ...current, profiles: current.profiles.map(p => p.id === profile.id ? { ...p, imageId: item.id } : p) });
  };
  const deleteImage = async (item: ScheduleImageItem) => {
    try {
      await updateScheduleImages(list => list.filter(other => other.id !== item.id));
      toast(t => (
        <span className="wp-undo">Imagen eliminada
          <button type="button" onClick={() => { void updateScheduleImages(list => [...list, item]); toast.dismiss(t.id); }}>Deshacer</button>
        </span>
      ), { duration: 6000 });
    } catch { toast.error('No se pudo eliminar la imagen.'); }
  };

  useEffect(() => {
    const paste = (event: ClipboardEvent) => {
      if ((event.target as Element)?.closest?.('input, textarea, [contenteditable="true"]') || document.querySelector('[role=dialog][aria-modal=true]')) return;
      const file = [...(event.clipboardData?.files || [])].find(item => item.type.startsWith('image/'));
      if (file) { event.preventDefault(); void addImage(file); }
    };
    document.addEventListener('paste', paste);
    return () => document.removeEventListener('paste', paste);
  }, [addImage]);

  const readImage = async () => {
    if (!image || reading) return;
    const targetId = profile.id;
    setReading(true);
    try {
      const small = await compressScheduleImageDataUrl(image.dataUrl, 1600, 0.86);
      const parsed = parseScheduleJsonImport(JSON.stringify(await parseScheduleImageWithAi(small, courses)), courses);
      if (!parsed.ok) toast.error(parsed.error);
      else setPreview({ parsed, image, targetId });
    } catch (error) {
      toast.error(errorText(error, 'No se pudo leer la imagen del horario.'));
    } finally {
      setReading(false);
    }
  };

  // ── Classes ────────────────────────────────────────────────────────────
  const openBlock = useCallback((id: string, anchor: DOMRect) => {
    const block = profile.blocks.find(item => item.id === id);
    if (block) setEditor({ block, anchor });
  }, [profile]);
  const createBlock = useCallback((span: GridSpan, anchor: DOMRect) => {
    setEditor({ block: { day: span.column, startTime: toClock(span.start), endTime: toClock(span.end) }, anchor });
  }, []);
  const changeBlock = useCallback((id: string, span: GridSpan) => {
    saveScheduleStore(withScheduleBlocks(loadScheduleStore(), profile.id, blocks => blocks.map(block =>
      block.id === id ? { ...block, day: span.column, startTime: toClock(span.start), endTime: toClock(span.end) } : block)));
  }, [profile.id]);

  const linkSubject = (ids: string[], courseId: string | undefined, color?: string) => {
    saveScheduleStore(withScheduleBlocks(loadScheduleStore(), profile.id, blocks => blocks.map(block =>
      ids.includes(block.id) ? { ...block, courseId, color: color || block.color } : block)));
  };
  const createCourse = (subject: ReturnType<typeof subjectsOf>[number]) => {
    const id = addCourse({ name: subject.name, color: subject.color, progress: 0, totalTasks: 0, completedTasks: 0, hoursStudied: 0, studyTopics: [] });
    if (id) { linkSubject(subject.ids, id); toast.success(`Curso «${subject.name}» creado y vinculado`); }
  };

  // ── Schedules ──────────────────────────────────────────────────────────
  const createEmpty = () => attempt(() => {
    const created = withNewSchedule(loadScheduleStore());
    saveScheduleStore(created.store);
    show(created.profile.id, 'week');
  });
  const duplicate = () => attempt(() => {
    const { id: _id, name, ...rest } = profile;
    saveScheduleStore(withNewSchedule(loadScheduleStore(), name, { ...rest, blocks: profile.blocks.map(block => ({ ...block, id: newBlockId() })) }).store);
  });
  const rename = (name: string) => {
    setRenaming(false);
    if (!name.trim() || name.trim() === profile.name) return;
    const current = loadScheduleStore();
    // Keep the photo that was found by name before the name changes.
    saveScheduleStore({ ...current, profiles: current.profiles.map(p => p.id === profile.id ? { ...p, name: name.trim(), imageId: p.imageId ?? image?.id } : p) });
  };
  const setConnected = (on: boolean) => {
    saveScheduleStore(withPlannerLink(loadScheduleStore(), profile.id, on));
  };
  const exportJson = async () => {
    const data = { name: profile.name, blocks: profile.blocks.map(({ id: _id, courseId, coverImage: _cover, detectedCourseKey: _key, ...block }) => ({ ...block, courseName: courseById.get(courseId || '')?.name })), temporalities: profile.temporalities };
    try { await navigator.clipboard.writeText(JSON.stringify(data, null, 2)); toast.success('Horario copiado. Pégalo en otro West con «Pegar respuesta».'); }
    catch { toast.error('No se pudo copiar el horario.'); }
  };

  const confirmImport = (assignments: Record<string, string>, targetProfileId: string, mode: 'append' | 'replace') => {
    if (!preview) return;
    attempt(() => {
      const applied = applyScheduleImportWithCourses(preview.parsed, {
        createMissingCourses: false, courses, courseAssignments: assignments, addCourse, targetProfileId, mode,
        fallbackProfileName: preview.image?.title, imageId: preview.image?.id,
      });
      setActiveScheduleProfile(applied.profileId);
      show(applied.profileId, 'week');
      setPreview(null);
      const extra = applied.createdCourseCount ? ` y ${applied.createdCourseCount} ${applied.createdCourseCount === 1 ? 'curso nuevo' : 'cursos nuevos'}` : '';
      toast.success(applied.blocks.length ? `${applied.blocks.length} clases añadidas${extra}` : 'Estas clases ya estaban en el horario.');
    });
  };

  const addMenu = (
    <>
      <MenuItem icon={<ImagePlus size={15} />} onSelect={() => chooseImage()}>Cargar imagen</MenuItem>
      <MenuItem icon={<MessageSquareText size={15} />} onSelect={() => setPasting(true)}>Pegar respuesta de una IA</MenuItem>
      <MenuItem icon={<CalendarPlus size={15} />} onSelect={createEmpty}>Horario vacío</MenuItem>
    </>
  );
  const isConnected = connected.includes(profile.id);
  const freeImages = images.filter(item => !store.profiles.some(p => p.imageId === item.id));

  return (
    <section className="wp-schedule" aria-label="Horario">
      <header className="wp-bar">
        <div className="wp-tabs" role="group" aria-label="Horarios guardados">
          {store.profiles.map(item => {
            const active = item.id === profile.id;
            const linked = connected.includes(item.id);
            if (active && renaming) {
              return <input key={item.id} className="wp-tab-input" autoFocus defaultValue={item.name} aria-label="Nombre del horario"
                onFocus={event => event.target.select()} onBlur={event => rename(event.target.value)}
                onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); if (event.key === 'Escape') { event.stopPropagation(); setRenaming(false); } }} />;
            }
            return (
              <button key={item.id} ref={active ? activeTab : undefined} type="button" className="wp-tab unstyled-btn" aria-pressed={active}
                title={`${item.name} · ${item.blocks.length} clases${linked ? ' · en el calendario' : ''}`}
                onClick={() => { if (!active) setActiveScheduleProfile(item.id); }} onDoubleClick={() => active && setRenaming(true)}>
                <span>{item.name}</span>
                {linked && <i aria-label="En el calendario" />}
              </button>
            );
          })}
          <Menu.Root>
            <Menu.Trigger asChild><IconButton label="Añadir horario" size={30}><Plus size={16} /></IconButton></Menu.Trigger>
            <Menu.Portal><Menu.Content className="w-pop wp-menu" align="start" sideOffset={6}>{addMenu}</Menu.Content></Menu.Portal>
          </Menu.Root>
        </div>
        <div className="wp-bar-actions">
          <label className="wp-switch"><span>En el calendario</span><Switch label="Mostrar este horario en el calendario" checked={isConnected} onChange={setConnected} /></label>
          <Segmented label="Ver como" size="sm" value={view} onChange={next => show(profile.id, next)}
            options={[{ value: 'week', label: 'Semana' }, { value: 'image', label: 'Imagen' }]} />
          <Menu.Root>
            <Menu.Trigger asChild><IconButton ref={moreButton} label="Más opciones del horario" size={30} variant="ghost"><MoreHorizontal size={17} /></IconButton></Menu.Trigger>
            <Menu.Portal>
              <Menu.Content className="w-pop wp-menu" align="end" sideOffset={6}>
                <MenuItem icon={<Pencil size={15} />} onSelect={() => window.setTimeout(() => setRenaming(true))}>Cambiar nombre</MenuItem>
                <MenuItem icon={<CopyPlus size={15} />} onSelect={duplicate}>Duplicar</MenuItem>
                <MenuItem icon={<MessageSquareText size={15} />} onSelect={() => setFreeTime(true)}>Mensajes de tiempo libre</MenuItem>
                <MenuItem icon={<Download size={15} />} disabled={!profile.blocks.length} onSelect={() => void exportJson()}>Copiar para compartir</MenuItem>
                <div className="w-menu-sep" />
                <MenuItem icon={<Eraser size={15} />} disabled={!profile.blocks.length} onSelect={clearBlocks}>Quitar todas las clases</MenuItem>
                <MenuItem danger icon={<Trash2 size={15} />} onSelect={deleteSchedule}>Eliminar horario</MenuItem>
              </Menu.Content>
            </Menu.Portal>
          </Menu.Root>
        </div>
      </header>

      {view === 'week' ? (
        <>
          <ScheduleWeek label={`Semana de ${profile.name}`} blocks={profile.blocks} selectedId={editor?.block.id} onOpen={openBlock} onCreate={createBlock} onChange={changeBlock} />
          {!profile.blocks.length && (
            <div className="wp-empty">
              <h3>Este horario está vacío</h3>
              <p>Arrastra sobre la semana para añadir una clase, o carga una foto de tu horario.</p>
              <div>
                <Button variant="primary" onClick={() => chooseImage(profile.id)}><ImagePlus size={15} />Cargar imagen</Button>
                <Button onClick={() => setPasting(true)}>Pegar respuesta de una IA</Button>
              </div>
            </div>
          )}
          {subjects.length > 0 && (
            <footer className="wp-subjects">
              {subjects.map(subject => {
                const course = subject.courseId ? courseById.get(subject.courseId) : undefined;
                return (
                  <Menu.Root key={subject.key}>
                    <Menu.Trigger asChild>
                      <button type="button" className="wp-subject unstyled-btn" data-linked={!!course || undefined}
                        aria-label={`${subject.name}, ${hoursLabel(subject.minutes)} por semana, ${course ? 'vinculado a un curso' : 'sin curso'}`}>
                        <i style={{ background: course?.color || subject.color }} />
                        <span>{course?.name || subject.name}</span>
                        <small>{hoursLabel(subject.minutes)}</small>
                        {!course && <Link2 size={12} aria-hidden="true" />}
                      </button>
                    </Menu.Trigger>
                    <Menu.Portal>
                      <Menu.Content className="w-pop wp-menu" side="top" align="start" sideOffset={6}>
                        {course && <MenuItem icon={<BookOpen size={15} />} onSelect={() => navigateToCourse(course.id)}>Abrir curso</MenuItem>}
                        {!course && <MenuItem icon={<BookPlus size={15} />} onSelect={() => createCourse(subject)}>Crear curso «{subject.name}»</MenuItem>}
                        {course && <MenuItem icon={<Unlink size={15} />} onSelect={() => linkSubject(subject.ids, undefined)}>Quitar vínculo</MenuItem>}
                        {courses.some(item => item.id !== course?.id) && <>
                          <div className="w-menu-sep" />
                          <div className="wp-menu-label">Vincular a</div>
                          <div className="wp-menu-scroll">
                            {courses.filter(item => item.id !== course?.id).map(item => (
                              <MenuItem key={item.id} icon={<i className="wp-dot" style={{ background: item.color }} />} onSelect={() => linkSubject(subject.ids, item.id, item.color)}>{item.name}</MenuItem>
                            ))}
                          </div>
                        </>}
                      </Menu.Content>
                    </Menu.Portal>
                  </Menu.Root>
                );
              })}
              {clashes.length > 0 && <span className="wp-clash" title={clashes.join('\n')}><TriangleAlert size={13} aria-hidden="true" />{clashes.length === 1 ? `Se cruzan ${clashes[0]}` : `${clashes.length} cruces de horario`}</span>}
            </footer>
          )}
        </>
      ) : image ? (
        <>
          <div className="wp-image" role="region" aria-label="Imagen del horario" tabIndex={0}>
            <img src={image.dataUrl} alt={image.title || profile.name} draggable={false} style={{ width: `${zoom * 100}%` }} />
          </div>
          <footer className="wp-image-bar">
            <Button variant="primary" disabled={reading} onClick={() => void readImage()}>
              {reading ? <Loader2 size={15} className="wp-spin" /> : <CalendarPlus size={15} />}
              {reading ? 'Leyendo la imagen…' : profile.blocks.length ? 'Volver a leer la imagen' : 'Generar horario'}
            </Button>
            <span style={{ flex: 1 }} />
            <IconButton label="Reducir imagen" disabled={zoom <= 0.5} onClick={() => setZoom(value => Math.max(0.5, value - 0.25))}><ZoomOut size={16} /></IconButton>
            <IconButton label="Ampliar imagen" disabled={zoom >= 4} onClick={() => setZoom(value => Math.min(4, value + 0.25))}><ZoomIn size={16} /></IconButton>
            <Button onClick={() => chooseImage(profile.id)}>Cambiar</Button>
            <IconButton label="Eliminar imagen del horario" onClick={() => void deleteImage(image)}><Trash2 size={16} /></IconButton>
          </footer>
        </>
      ) : (
        <div className="wp-image-empty">
          {imagesStatus === 'loading' ? <p role="status">Cargando imágenes…</p> : imagesStatus === 'error' ? <p role="alert">No se pudieron leer las imágenes guardadas. Siguen en tu equipo; vuelve a abrir esta vista.</p> : <>
            <Images size={26} aria-hidden="true" />
            <h3>Sin imagen para este horario</h3>
            <p>Carga una foto o captura, o pégala con Ctrl + V. West puede convertirla en clases.</p>
            <Button variant="primary" onClick={() => chooseImage(profile.id)}><ImagePlus size={15} />Cargar imagen</Button>
            {freeImages.length > 0 && (
              <div className="wp-thumbs">
                <span>O elige una que ya cargaste</span>
                <div>{freeImages.map(item => (
                  <button key={item.id} type="button" className="unstyled-btn" onClick={() => linkImage(item)} title={item.title}>
                    <img src={item.dataUrl} alt="" loading="lazy" /><small>{item.title}</small>
                  </button>
                ))}</div>
              </div>
            )}
          </>}
        </div>
      )}

      <input ref={fileInput} type="file" accept="image/*" hidden aria-label="Imagen del horario"
        onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void addImage(file, imageOwner.current); }} />

      {editor && (
        <AnchoredPanel anchor={editor.anchor} label={editor.block.id ? 'Editar clase' : 'Nueva clase'} onClose={() => setEditor(null)}>
          <ScheduleBlockEditor key={editor.block.id || `${editor.block.day}-${editor.block.startTime}`} profileId={profile.id} block={editor.block} onDone={() => setEditor(null)} />
        </AnchoredPanel>
      )}
      {freeTime && moreButton.current && (
        <AnchoredPanel anchor={moreButton.current.getBoundingClientRect()} label="Mensajes de tiempo libre" width={360} onClose={() => setFreeTime(false)}>
          <ScheduleFreeTime profileId={profile.id} />
        </AnchoredPanel>
      )}
      {pasting && <SchedulePasteDialog courses={courses} onClose={() => setPasting(false)} onParsed={parsed => { setPasting(false); setPreview({ parsed }); }} />}
      {preview && (
        <ScheduleImportPreviewModal parsed={preview.parsed} fallbackName={preview.image?.title} initialTargetId={preview.targetId}
          courses={courses} store={store} onCancel={() => setPreview(null)} onConfirm={confirmImport} />
      )}
    </section>
  );
}
