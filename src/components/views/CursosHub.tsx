import type {BannerCrop} from '../../lib/bannerCrop';
import {useTaskPresentationSlice} from "../../store/AppContext";
import {courseStudySeconds} from '../../lib/courseStudy';
import BannerField from '../ui/BannerField';
import WorkspaceHeader from '../ui/WorkspaceHeader';
import {beginBrainDrag,finishBrainDrag,cancelBrainDrag} from '../../lib/brainDrop';
import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  GraduationCap, PlusCircle, Upload, Download,
  X, Image as ImageIcon, Pencil,
} from 'lucide-react';
import { DndContext, closestCorners, useSensor, useSensors, PointerSensor, DragEndEvent } from '@dnd-kit/core';
import { SortableContext, rectSortingStrategy, useSortable, arrayMove } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useApp, Course } from '../../store/AppContext';
import NotificationBell from '../ui/NotificationBell';
import ImageEditorModal from '../ui/ImageEditorModal';
import toast from 'react-hot-toast';
import { format } from "date-fns";
import { es } from "date-fns/locale";

const EASE = "cubic-bezier(0.16, 1, 0.3, 1)";
const LONG_PRESS_MS = 300;
interface CursosHubProps {
  onSelectCourse: (courseId: string) => void;
  onTabSelect?: (courseId: string, tab: 'tareas' | 'notas' | 'archivos') => void;
}

export default function CursosHub({ onSelectCourse, onTabSelect }: CursosHubProps) {
  const { courses = [], tasks, studySessions, addCourse, updateCourse, reorderCourses } = useTaskPresentationSlice(["courses","tasks","studySessions","addCourse","updateCourse","reorderCourses"]);
  const studyTotals=useMemo(()=>courseStudySeconds(courses,tasks,studySessions),[courses,tasks,studySessions]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const [showAddModal, setShowAddModal] = useState(false);
  const [courseName, setCourseName] = useState('');
  const [courseColor, setCourseColor] = useState('#758bfa');
  const [courseCover, setCourseCover] = useState<string | undefined>(undefined);
  const [editorSrc, setEditorSrc] = useState<string | null>(null);
  const [courseOriginal,setCourseOriginal]=useState<string|undefined>();
  const [courseCrop,setCourseCrop]=useState<BannerCrop|undefined>();
  const [timeStr, setTimeStr] = useState(() => format(new Date(), "HH:mm"));
  const [secStr, setSecStr] = useState(() => format(new Date(), "ss"));
  const [dragActive, setDragActive] = useState(false);

  useEffect(() => {
    const tick = () => { const now = new Date(); setTimeStr(format(now, "HH:mm")); setSecStr(format(now, "ss")); };
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!showAddModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setShowAddModal(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showAddModal]);

  const dateStr = useMemo(() => {
    try {
      const d = format(new Date(), "EEEE, d 'de' MMMM 'de' yyyy", { locale: es });
      return d.charAt(0).toUpperCase() + d.slice(1);
    } catch { return ""; }
  }, []);

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => { setEditorSrc(event.target?.result as string); };
    reader.readAsDataURL(file);
    if (e.target) e.target.value = '';
  };

  const handleEditorConfirm = (dataUrl: string,crop:BannerCrop) => {
    setCourseOriginal(previous=>previous||editorSrc||undefined);setCourseCrop(crop);
    setCourseCover(dataUrl);
    setEditorSrc(null);
    toast.success('Imagen aplicada');
  };

  const handleCreate = () => {
    const name = courseName.trim();
    if (!name) { toast.error('El nombre es obligatorio'); return; }
    if (courses.some(c => c.name.toLowerCase() === name.toLowerCase())) { toast.error('Ya existe'); return; }
    addCourse({ name, color: courseColor, progress: 0, totalTasks: 0, completedTasks: 0, hoursStudied: 0, coverImage: courseCover, coverUrl: courseCover,coverOriginal:courseOriginal,coverCrop:courseCrop, groups: [], studyTopics: [] });
    setCourseName(''); setCourseColor('#758bfa'); setCourseCover(undefined);setCourseOriginal(undefined);setCourseCrop(undefined); setEditorSrc(null); setShowAddModal(false);
    toast.success('Asignatura creada');
  };


  const handleExport = async () => {
    try {
      const { saveTextWithDialog } = await import('../../lib/fileExport');
      const dataStr = JSON.stringify(courses, null, 2);
      const ok = await saveTextWithDialog(dataStr, {
        defaultName: `owa-asignaturas-${new Date().toISOString().split('T')[0]}.json`,
        filters: [{ name: 'JSON', extensions: ['json'] }],
        title: 'Exportar asignaturas',
      });
      if (ok) toast.success('Asignaturas exportadas');
    } catch { toast.error('Error al exportar'); }
  };

  // ─── Drag & drop DINÁMICO con @dnd-kit/sortable (long-press 300ms) ───
  // La cuadrícula se desplaza EN VIVO durante el arrastre: los vecinos se
  // apartan (rectSortingStrategy) y al soltar se persiste el nuevo orden.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { delay: LONG_PRESS_MS, tolerance: 8 } }));
  const hubDragRef = useRef(false);
  const coursesRef = useRef(courses);
  const onSelectRef = useRef(onSelectCourse);
  coursesRef.current = courses;
  onSelectRef.current = onSelectCourse;

  const handleHubDragEnd = useCallback((event: DragEndEvent) => {
    const { active, over } = event;
    if(finishBrainDrag()){setDragActive(false);setTimeout(()=>{hubDragRef.current=false;},80);return;}
    setDragActive(false);
    setTimeout(() => { hubDragRef.current = false; }, 80);
    if (!over) return;
    const ids = coursesRef.current.map(c => c.id);
    const fromIdx = ids.indexOf(String(active.id));
    const toIdx = ids.indexOf(String(over.id));
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0) return;
    reorderCourses(arrayMove(ids, fromIdx, toIdx));
  }, [reorderCourses]);

  const startDrag = useCallback(() => {
    hubDragRef.current = true;
    setDragActive(true);
  }, []);

  const endDrag = useCallback(() => {
    setDragActive(false);
    setTimeout(() => { hubDragRef.current = false; }, 80);
  }, []);

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const importedData = JSON.parse(event.target?.result as string);
        if (Array.isArray(importedData)) {
          importedData.forEach((c: Course) => {
            if (!courses.some(x => x.name.toLowerCase() === c.name.toLowerCase())) {
              addCourse({ name: c.name, color: c.color || '#758bfa', progress: 0, totalTasks: 0, completedTasks: 0, hoursStudied: 0, coverImage: c.coverImage || c.coverUrl, coverUrl: c.coverImage || c.coverUrl,coverOriginal:c.coverOriginal,coverCrop:c.coverCrop, groups: c.groups || [], studyTopics: c.studyTopics || [] });
            }
          });
          toast.success('Importado correctamente');
        } else toast.error('Formato inválido');
      } catch { toast.error('Error al parsear'); }
    };
    reader.readAsText(file);
    if (e.target) e.target.value = '';
  };

  return (
    <div className="page-container" style={{
      display: "flex", flexDirection: "column", height: "100%",
      overflow: "hidden", gap: 16, padding: "16px 24px 18px",
    }}>
      <WorkspaceHeader title="Cursos" />
      <div className="workspace-toolbar">
        <span className="workspace-toolbar-label">Biblioteca de cursos</span>
        <div className="workspace-actions">
          <button data-ui-control="" className="btn-secondary" onClick={() => importInputRef.current?.click()}><Upload size={15} /> Importar</button>
          <button data-ui-control="" className="btn-secondary" onClick={handleExport}><Download size={15} /> Exportar</button>
          <button data-ui-control="" className="btn-primary" onClick={() => setShowAddModal(true)}><PlusCircle size={16} /> Añadir curso</button>
        </div>
      </div>

      <input type="file" ref={importInputRef} style={{ display: 'none' }} accept=".json" onChange={handleImport} />

      <div style={{ flex: 1, minHeight: 0, minWidth: 0, overflow: "auto", paddingRight: 4, paddingTop: 4 }}>
        {courses.length === 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '92px 20px', textAlign: 'center', gap: 10 }}>
            <div style={{ width: 44, height: 44, borderRadius: 11, border: '1px solid var(--line)', background: 'var(--surface-1)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--ink-3)', marginBottom: 4 }}>
              <GraduationCap size={20} strokeWidth={1.6} />
            </div>
            <h3 style={{ fontSize: 15, fontWeight: 560, color: 'var(--ink)', fontFamily: 'var(--font-primary)', margin: 0 }}>Aún no tienes cursos</h3>
            <p style={{ fontSize: 12.5, color: 'var(--ink-3)', maxWidth: 340, lineHeight: 1.5, margin: 0 }}>Agrega tu primer curso para organizar temas, tareas y recursos de estudio.</p>
            <button type="button" data-ui-control="" className="btn-primary" onClick={() => setShowAddModal(true)} style={{ marginTop: 6, display: 'inline-flex', alignItems: 'center', gap: 6, height: 30, minHeight: 30, padding: '0 12px', borderRadius: 7, fontSize: 12 }}>
              <PlusCircle size={14} /> Añadir primer curso
            </button>
          </div>
        ) : (
          <>
          <DndContext sensors={sensors} collisionDetection={closestCorners}
            onDragStart={event=>{startDrag();beginBrainDrag('courses',String(event.active.id));}}
            onDragEnd={handleHubDragEnd}
            onDragCancel={()=>{cancelBrainDrag();endDrag();}}
          >
            <SortableContext items={courses.map(c => c.id)} strategy={rectSortingStrategy}>
              <div className="course-workspace-grid" style={{ userSelect: dragActive ? 'none' : undefined }}>
                {courses.map((course) => (
                  <CourseTile key={course.id} course={course} activeTasks={tasks.filter(t=>t.course===course.name&&t.status!=="completado").length} studyHours={(studyTotals[course.id]||0)/3600} onSelect={onSelectRef.current} dragGuard={() => hubDragRef.current} />
                ))}
              </div>
            </SortableContext>
          </DndContext>
          </>
        )}
      </div>

      {/* Top-Layer Add Modal */}
      {showAddModal && typeof document !== 'undefined' && createPortal(
        <div className="west-modal-backdrop" role="dialog" aria-modal="true" aria-label="Nueva asignatura" onClick={() => setShowAddModal(false)}>
          <div className="west-modal-dialog course-create-dialog" onClick={e => e.stopPropagation()}>
            <div className="west-modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span className="west-modal-icon">
                  <GraduationCap size={17} style={{ color: courseColor || 'var(--accent)' }} />
                </span>
                <div>
                  <h3>Nueva Asignatura</h3>
                  <p>Crea una asignatura para organizar tus cursos</p>
                </div>
              </div>
              <button
                type="button"
                data-ui-control=""
                className="west-modal-close-btn"
                onClick={() => setShowAddModal(false)}
                title="Cerrar (Esc)"
                aria-label="Cerrar"
              >
                <X size={15} />
              </button>
            </div>
            <div className="west-modal-body">
              <div>
                <label className="west-field-label">Nombre</label>
                <input
                  aria-label="Nombre de la asignatura"
                  value={courseName}
                  onChange={e => setCourseName(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') handleCreate(); }}
                  className="input-base"
                  style={{ width: '100%', height: 42, fontSize: 13.5, padding: '0 13px', boxSizing: 'border-box' }}
                  placeholder="Ej: Cálculo, Biología..."
                  autoFocus
                />
              </div>
              <div>
                <label className="west-field-label">Color identificador</label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {['#E11D48','#3B82F6','#10B981','#F59E0B','#8B5CF6','#EC4899','#06B6D4','#84CC16','#F97316','#6366F1','#14B8A6','#D946EF','#0EA5E9','#22C55E','#EAB308','#A855F7','#758bfa','#6B7280'].map(c => {
                    const sel = courseColor === c;
                    return (
                      <button
                        type="button"
                        className="color-swatch-btn"
                        key={c}
                        onClick={() => setCourseColor(c)}
                        title={c}
                        style={{
                          width: 24, height: 24, borderRadius: '50%',
                          border: sel ? '2px solid var(--canvas)' : '2px solid transparent',
                          background: c, cursor: 'pointer',
                          outline: sel ? `2px solid ${c}` : 'none',
                          outlineOffset: 1,
                          transition: 'transform 140ms ' + EASE,
                          transform: sel ? 'scale(1.1)' : 'scale(1)',
                          padding: 0,
                        }}
                      />
                    );
                  })}
                </div>
              </div>
              <BannerField value={courseCover} onChange={value=>{setCourseCover(value);setCourseOriginal(value);setCourseCrop(undefined);}} onEdit={value=>setEditorSrc(courseOriginal||value)}/>
              <div className="west-modal-footer">
                <button
                  type="button"
                  data-ui-control=""
                  className="btn-secondary"
                  style={{ height: 38, padding: '0 16px' }}
                  onClick={() => setShowAddModal(false)}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  data-ui-control=""
                  className="btn-primary"
                  onClick={handleCreate}
                  disabled={!courseName.trim()}
                  style={{ height: 38, padding: '0 18px' }}
                >
                  Crear Asignatura
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Editor de imagen del banner (se abre al subir o al pulsar el lápiz) */}
      {editorSrc && (
        <ImageEditorModal src={editorSrc} initialCrop={courseCrop} title="Banner de la asignatura"
          onConfirm={handleEditorConfirm} onCancel={() => setEditorSrc(null)} />
      )}

    </div>
  );
}

// ─── Tarjeta de curso SORTABLE: sigue al cursor y los vecinos se apartan ───
function CourseTile({ course, activeTasks, studyHours, onSelect, dragGuard }: {
  course: Course;
  activeTasks: number;
  studyHours: number;
  onSelect: (id: string) => void;
  dragGuard: () => boolean;
}) {
  const cover = course.coverUrl || course.coverImage;
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: course.id });
  const [longPressing, setLongPressing] = useState(false);
  const pressTimerRef = useRef<number | null>(null);
  const pressStartRef = useRef<{ x: number; y: number } | null>(null);
  const longPressFiredRef = useRef(false);

  const cancelLongPress = () => {
    if (pressTimerRef.current !== null) {
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
    pressStartRef.current = null;
    setLongPressing(false);
  };

  useEffect(() => {
    if (isDragging) cancelLongPress();
    return () => {
      if (pressTimerRef.current !== null) {
        window.clearTimeout(pressTimerRef.current);
        pressTimerRef.current = null;
      }
    };
  }, [isDragging]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    listeners?.onPointerDown?.(e);
    if (e.button !== 0) return;
    longPressFiredRef.current = false;
    pressStartRef.current = { x: e.clientX, y: e.clientY };
    setLongPressing(true);
    if (pressTimerRef.current !== null) window.clearTimeout(pressTimerRef.current);
    pressTimerRef.current = window.setTimeout(() => {
      pressTimerRef.current = null;
      if (dragGuard()) {
        setLongPressing(false);
        return;
      }
      longPressFiredRef.current = true;
      setLongPressing(false);
      try {
        sessionStorage.setItem('west_course_open_mode', 'temas_archivos');
      } catch { /* ignore */ }
      onSelect(course.id);
    }, 460);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pressStartRef.current) return;
    const dx = e.clientX - pressStartRef.current.x;
    const dy = e.clientY - pressStartRef.current.y;
    if (Math.hypot(dx, dy) > 6) {
      cancelLongPress();
    }
  };

  return (
    <div className="course-workspace-tile"
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      data-course-tile={course.id}
      data-long-pressing={longPressing ? '1' : undefined}
      role="button" tabIndex={0} aria-label={`Abrir curso ${course.name} (mantén pulsado para Vista Bloques)`}
      title="Clic para abrir · Mantén pulsado para abrir en Vista Bloques"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={cancelLongPress}
      onPointerCancel={cancelLongPress}
      onPointerLeave={cancelLongPress}
      onKeyDown={e => {
        if (e.key === 'Enter') {
          if (e.shiftKey) {
            try { sessionStorage.setItem('west_course_open_mode', 'temas_archivos'); } catch { /* ignore */ }
          }
          onSelect(course.id);
        }
      }}
      onClick={() => {
        if (longPressFiredRef.current) {
          longPressFiredRef.current = false;
          return;
        }
        if (dragGuard()) return;
        onSelect(course.id);
      }}
      onContextMenu={(e) => { if (isDragging) e.preventDefault(); }}
      style={{
        position: 'relative', overflow: 'hidden',
        borderRadius: 12,
        border: isDragging
          ? `1.5px dashed ${course.color}`
          : longPressing
            ? `1.5px solid ${course.color || 'var(--accent)'}`
            : '1px solid var(--line)',
        background: isDragging
          ? 'color-mix(in srgb, var(--accent) 6%, var(--surface-1))'
          : 'var(--surface-1)',
        cursor: isDragging ? 'grabbing' : 'pointer',
        outline: isDragging ? '1.5px dashed var(--accent)' : 'none',
        outlineOffset: isDragging ? 0 : 2,
        transition: isDragging ? 'none' : [transition, 'border-color 140ms ease-out, transform 140ms ease-out'].filter(Boolean).join(', '),
        aspectRatio: '16/10',
        opacity: isDragging ? 0.45 : 1,
        zIndex: isDragging ? 5 : 1,
        transform: transform
          ? CSS.Transform.toString(transform)
          : longPressing
            ? 'scale(0.985)'
            : 'none',
        boxShadow: longPressing ? `0 0 0 3px color-mix(in srgb, ${course.color || 'var(--accent)'} 22%, transparent)` : 'none',
        touchAction: 'none',
        userSelect: 'none',
        WebkitUserSelect: 'none',
      }}
    >
      {/* Full-bleed cover */}
      {cover ? (
        <img src={cover} alt="" draggable={false}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', transition: "transform 700ms " + EASE, pointerEvents: 'none' }}
        />
      ) : (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 0, pointerEvents: 'none' }}>
          <span className="course-monogram" style={{ color: course.color }}>{course.name.split(/\s+/).map(word => word[0]).slice(0, 2).join('').toUpperCase()}</span>
        </div>
      )}

      {/* Dark overlay for cover images */}
      {cover && (
        <div style={{
          position: 'absolute', inset: 0,
          background: 'linear-gradient(to bottom, transparent 30%, rgba(0,0,0,0.75) 100%)',
          pointerEvents: 'none', zIndex: 1,
        }} />
      )}

      {/* Subtle Vista Bloques badge while holding */}
      {longPressing && (
        <div style={{
          position: 'absolute', top: 10, right: 10, zIndex: 3, pointerEvents: 'none',
          padding: '3px 8px', borderRadius: 999,
          background: 'rgba(15, 17, 23, 0.72)',
          backdropFilter: 'blur(6px)',
          border: '1px solid rgba(255,255,255,0.16)',
          color: '#fff', fontSize: 10, fontFamily: 'var(--font-mono)', fontWeight: 560,
        }}>
          Vista Bloques…
        </div>
      )}

      {/* Course name */}
      <div style={{
        position: 'absolute', bottom: 0, left: 0, right: 0,
        padding: '16px 18px', zIndex: 2, pointerEvents: 'none',
      }}>
        <span style={{
          fontSize: 24, fontWeight: 500,
          color: cover ? '#fff' : `var(--text-primary)`,
          fontFamily: 'var(--font-heading)',
          letterSpacing: '-0.03em', lineHeight: 1.15,
          display: 'block',
          textShadow: cover ? '0 2px 16px rgba(0,0,0,0.6)' : 'none',
          whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
        }}>{course.name}</span>
        <div className="course-tile-summary" style={{ color: cover ? '#ececf0' : 'var(--text-secondary)' }}>
          <span>{activeTasks} tareas activas</span>
          <span>{Math.round(studyHours * 10) / 10} h de estudio</span>
        </div>
      </div>
    </div>
  );
}
