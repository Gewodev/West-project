import React, { useState, useEffect, useRef } from 'react';
import { Image as ImageIcon, ZoomIn, ZoomOut, ChevronLeft, ChevronRight, Edit3, Check, Trash2, CalendarPlus, Loader2 } from 'lucide-react';
import { get, set } from 'idb-keyval';
import toast from 'react-hot-toast';
import '../../ui/study-workspace.css';
import { useAppSlice } from '../../../store/AppContext';
import { parseScheduleImageWithAi } from '../../../lib/westAi';
import ScheduleImportPreviewModal from '../../ui/ScheduleImportPreviewModal';
import WestSelect from '../../ui/WestSelect';
import {
  SCHEDULE_IMAGE_CHANGE_EVENT,
  SCHEDULE_STORE_EVENT,
  applyScheduleImportWithCourses,
  compressScheduleImageDataUrl,
  hydrateActiveScheduleImageRef,
  hydrateScheduleStoreFromBackup,
  loadScheduleStore,
  parseScheduleJsonImport,
  readActiveScheduleImageRef,
  resolveActiveScheduleImageIndex,
  saveActiveScheduleImageRef,
  setActiveScheduleProfile,
  type ParsedScheduleImportResult,
  type ScheduleImportMode,
  type ScheduleStoreState,
} from '../../../lib/scheduleProfiles';

export interface ScheduleImageItem {
  id: string;
  title: string;
  dataUrl: string;
}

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

interface ScheduleBuilderProps {
  scheduleImageUrl: string | null;
  onSetScheduleImage: (url: string | null) => void;
  imgInputRef: React.RefObject<HTMLInputElement | null>;
}

export default function ScheduleBuilder({
  scheduleImageUrl,
  onSetScheduleImage,
  imgInputRef: _imgInputRef,
}: ScheduleBuilderProps) {
  const { courses, addCourse } = useAppSlice(['courses', 'addCourse']);
  const [aiPreview, setAiPreview] = useState<{
    parsed: Extract<ParsedScheduleImportResult, { ok: true }>;
    fallbackName?: string;
  } | null>(null);
  const [extracting, setExtracting] = useState(false);
  const activeImageRef = useRef(readActiveScheduleImageRef());
  const [scheduleStore, setScheduleStore] = useState<ScheduleStoreState>(() => loadScheduleStore());
  const [scheduleImages, setScheduleImages] = useState<ScheduleImageItem[]>(() => {
    try {
      const saved = localStorage.getItem('owa_sched_images_v3');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });
  const [imagesReady, setImagesReady] = useState(scheduleImages.length > 0);
  const scheduleImagesRef = useRef<ScheduleImageItem[]>(scheduleImages);
  scheduleImagesRef.current = scheduleImages;

  const [activeImageIdx, setActiveImageIdx] = useState(() =>
    scheduleImages.length > 0
      ? resolveActiveScheduleImageIndex(scheduleImages, activeImageRef.current)
      : activeImageRef.current.index
  );

  const selectImageIndex = (nextIdx: number, list: ScheduleImageItem[] = scheduleImagesRef.current) => {
    const clamped = list.length > 0 ? Math.max(0, Math.min(nextIdx, list.length - 1)) : 0;
    const ref = saveActiveScheduleImageRef(clamped, list[clamped]?.id);
    activeImageRef.current = ref;
    setActiveImageIdx(clamped);
  };

  useEffect(() => {
    let active = true;
    void hydrateScheduleStoreFromBackup().then(hydrated => {
      if (active && hydrated && Array.isArray(hydrated.profiles)) {
        setScheduleStore(hydrated);
      }
    });
    const onStoreChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<ScheduleStoreState>).detail;
      if (detail && Array.isArray(detail.profiles)) setScheduleStore(detail);
      else setScheduleStore(loadScheduleStore());
    };
    const onImageRefChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<ReturnType<typeof readActiveScheduleImageRef>>).detail;
      const nextRef = detail && typeof detail.index === 'number' ? detail : readActiveScheduleImageRef();
      activeImageRef.current = nextRef;
      const list = scheduleImagesRef.current;
      if (list.length > 0) {
        setActiveImageIdx(resolveActiveScheduleImageIndex(list, nextRef));
      } else {
        setActiveImageIdx(nextRef.index);
      }
    };
    window.addEventListener(SCHEDULE_STORE_EVENT, onStoreChanged);
    window.addEventListener(SCHEDULE_IMAGE_CHANGE_EVENT, onImageRefChanged);
    window.addEventListener('storage', onStoreChanged);

    (async () => {
      try {
        const hydratedRef = await hydrateActiveScheduleImageRef();
        if (hydratedRef) activeImageRef.current = hydratedRef;
        if (scheduleImagesRef.current.length === 0) {
          const saved = await get<ScheduleImageItem[]>('owa_sched_images_v3');
          if (active && Array.isArray(saved) && saved.length > 0) {
            scheduleImagesRef.current = saved;
            setScheduleImages(saved);
            setActiveImageIdx(resolveActiveScheduleImageIndex(saved, activeImageRef.current));
          }
        } else if (active) {
          setActiveImageIdx(resolveActiveScheduleImageIndex(scheduleImagesRef.current, activeImageRef.current));
        }
      } catch { /* keep the current in-memory selection */ }
      finally { if (active) setImagesReady(true); }
    })();
    return () => {
      active = false;
      window.removeEventListener(SCHEDULE_STORE_EVENT, onStoreChanged);
      window.removeEventListener(SCHEDULE_IMAGE_CHANGE_EVENT, onImageRefChanged);
      window.removeEventListener('storage', onStoreChanged);
    };
  }, []);

  const [editingTitleId, setEditingTitleId] = useState<string | null>(null);
  const [editTitleValue, setEditTitleValue] = useState('');

  const safeImageIdx = scheduleImages.length > 0
    ? Math.max(0, Math.min(activeImageIdx, scheduleImages.length - 1))
    : 0;

  useEffect(() => {
    if (!imagesReady) return;
    const img = scheduleImages[safeImageIdx];
    const url = img ? img.dataUrl : null;
    if (url !== scheduleImageUrl) {
      onSetScheduleImage(url);
    }
  }, [imagesReady, scheduleImages, safeImageIdx]);

  useEffect(() => {
    if (!imagesReady) return;
    set('owa_sched_images_v3', scheduleImages).then(() => {
      localStorage.removeItem('owa_sched_images_v3');
    }).catch(() => {});
  }, [imagesReady, scheduleImages]);

  const [imgScale, setImgScale] = useState(1);

  const openFilePicker = () => {
    const d = document.createElement('input');
    d.type = 'file';
    d.accept = 'image/*';
    d.onchange = () => {
      const f = d.files?.[0];
      if (f) {
        const r = new FileReader();
        r.onload = () => {
          const dataUrl = r.result as string;
          const prev = scheduleImagesRef.current;
          const dup = prev.findIndex(img => img.dataUrl === dataUrl);
          if (dup >= 0) {
            selectImageIndex(dup, prev);
            return;
          }
          const created: ScheduleImageItem = { id: crypto.randomUUID(), title: f.name.replace(/\.[^.]+$/, ''), dataUrl };
          const nextList = [...prev, created];
          scheduleImagesRef.current = nextList;
          setScheduleImages(nextList);
          setImagesReady(true);
          selectImageIndex(nextList.length - 1, nextList);
        };
        r.readAsDataURL(f);
      }
    };
    d.click();
  };

  const handleExtractActiveImage = async () => {
    const activeImg = scheduleImages[safeImageIdx];
    if (!activeImg?.dataUrl || extracting) return;
    setExtracting(true);
    try {
      const compactUrl = await compressScheduleImageDataUrl(activeImg.dataUrl, 1600, 0.86);
      const result = await parseScheduleImageWithAi(compactUrl, courses);
      const parsed = parseScheduleJsonImport(JSON.stringify(result), courses);
      if (!parsed.ok) {
        toast.error(parsed.error);
        return;
      }
      setAiPreview({ parsed, fallbackName: activeImg.title });
    } catch (err) {
      const msg = typeof err === 'string' ? err : err instanceof Error ? err.message : String(err);
      toast.error(msg || 'No se pudo analizar la imagen del horario.');
    } finally {
      setExtracting(false);
    }
  };

  const confirmAiPreview = (createMissingCourses: boolean, courseAssignments: Record<string, string>, targetProfileId: string, mode: ScheduleImportMode) => {
    if (!aiPreview) return;
    try {
      const applied = applyScheduleImportWithCourses(aiPreview.parsed, {
        createMissingCourses,
        fallbackProfileName: aiPreview.fallbackName,
        courses,
        courseAssignments,
        addCourse,
        targetProfileId,
        mode,
      });
      setAiPreview(null);
      const coursesNote = applied.createdCourseCount > 0 ? ` y ${applied.createdCourseCount} cursos nuevos` : '';
      toast.success(applied.blocks.length ? `Horario importado (${applied.blocks.length} bloques${coursesNote})` : 'Estos bloques ya están en el horario.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo importar el horario.');
    }
  };

  const commitTitle = () => {
    setScheduleImages(prev => prev.map(img => img.id === editingTitleId ? { ...img, title: editTitleValue } : img));
    setEditingTitleId(null);
  };

  return (
    <div className="bento-card west-schedule-view">
      <header className="west-schedule-image-header">
        <div className="west-schedule-image-title">
          {!scheduleImages.length && <h2>Horario</h2>}
          {scheduleImages.length > 0 && (
            editingTitleId === scheduleImages[safeImageIdx]?.id ? (
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input
                  type="text"
                  value={editTitleValue}
                  onChange={e => setEditTitleValue(e.target.value)}
                  autoFocus
                  aria-label="Nombre del horario"
                  style={{ fontSize: 15, fontWeight: 600, background: 'var(--surface-elevated)', border: '1px solid var(--border-soft)', borderRadius: 10, padding: '8px 16px', color: 'var(--text-primary)', fontFamily: 'var(--font-primary)', outline: 'none' }}
                  onKeyDown={e => { if (e.key === 'Enter') commitTitle(); if (e.key === 'Escape') setEditingTitleId(null); }}
                />
                <button onClick={commitTitle} className="btn-secondary" style={{ padding: '6px 12px', borderRadius: 8, fontSize: 12 }}><Check size={14} /></button>
              </div>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                <h2 title={scheduleImages[safeImageIdx]?.title}>{scheduleImages[safeImageIdx]?.title || 'Horario'}</h2>
                <button
                  onClick={() => { setEditingTitleId(scheduleImages[safeImageIdx]?.id); setEditTitleValue(scheduleImages[safeImageIdx]?.title || ''); }}
                  className="btn-ghost"
                  aria-label="Editar nombre del horario"
                  style={{ padding: 6, color: 'var(--text-muted)', flexShrink: 0 }}
                >
                  <Edit3 size={14} />
                </button>
              </div>
            )
          )}
        </div>

        <div className="west-schedule-image-actions">
          {scheduleStore.profiles.length > 1 && (
            <WestSelect
              compact
              ariaLabel="Horario activo"
              value={scheduleStore.activeProfileId}
              style={{ minWidth: 0, maxWidth: 160, height: 34, minHeight: 34 }}
              options={scheduleStore.profiles.map(p => ({ value: p.id, label: p.name }))}
              onChange={val => {
                const saved = setActiveScheduleProfile(val);
                setScheduleStore(saved);
              }}
            />
          )}
          {scheduleImages.length > 0 && (
            <>
              <button
                type="button"
                disabled={extracting}
                onClick={() => void handleExtractActiveImage()}
                className="btn-primary"
                title="Leer esta imagen y generar automáticamente el horario interactivo en JSON"
                style={{ fontSize: 12.5, height: 34, padding: '0 14px', display: 'inline-flex', alignItems: 'center', gap: 6, borderRadius: 9 }}
              >
                {extracting ? <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> : <CalendarPlus size={14} />}
                <span>{extracting ? 'Analizando imagen…' : 'Generar horario'}</span>
              </button>
              {scheduleImages.length > 1 && <>
              <button aria-label="Horario anterior" onClick={() => selectImageIndex(safeImageIdx - 1)} disabled={safeImageIdx === 0} className="btn-secondary" style={{ padding: 8, height: 34, borderRadius: 9, opacity: safeImageIdx === 0 ? 0.3 : 1 }}>
                <ChevronLeft size={16} />
              </button>
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)', minWidth: 36, textAlign: 'center' }}>
                {safeImageIdx + 1}/{scheduleImages.length}
              </span>
              <button aria-label="Horario siguiente" onClick={() => selectImageIndex(safeImageIdx + 1)} disabled={safeImageIdx >= scheduleImages.length - 1} className="btn-secondary" style={{ padding: 8, height: 34, borderRadius: 9, opacity: safeImageIdx >= scheduleImages.length - 1 ? 0.3 : 1 }}>
                <ChevronRight size={16} />
              </button>
              </>}
              <button aria-label="Ampliar imagen" onClick={() => setImgScale(s => Math.min(s + 0.2, 4))} className="btn-secondary" style={{ padding: 8, height: 34, borderRadius: 9 }}><ZoomIn size={16}/></button>
              <button aria-label="Reducir imagen" onClick={() => setImgScale(s => Math.max(1, s - 0.2))} className="btn-secondary" style={{ padding: 8, height: 34, borderRadius: 9 }}><ZoomOut size={16}/></button>
            </>
          )}
          {scheduleImages.length > 0 && (
            <>
            <button type="button" onClick={openFilePicker} className="btn-secondary" style={{ fontSize: 12.5, height: 34, padding: '0 14px', display: 'flex', alignItems: 'center', gap: 6, borderRadius: 9 }}>
              <ImageIcon size={15} /> Añadir
            </button>
            <button aria-label="Eliminar imagen del horario" onClick={() => { if (confirm('¿Eliminar esta imagen del horario?')) { const currentId = scheduleImages[safeImageIdx]?.id; const updated = scheduleImages.filter((_, i) => i !== safeImageIdx); scheduleImagesRef.current = updated; setScheduleImages(updated); const fallbackIdx = resolveActiveScheduleImageIndex(updated, { index: Math.min(safeImageIdx, Math.max(0, updated.length - 1)), id: currentId }); selectImageIndex(fallbackIdx, updated); } }} className="btn-secondary" style={{ padding: 8, height: 34, borderRadius: 9, color: 'var(--accent)' }}>
              <Trash2 size={15} />
            </button>
            </>
          )}
        </div>
      </header>

      <div
        className="west-schedule-sheet"
        role="region"
        aria-label="Vista de la imagen del horario"
        tabIndex={scheduleImages.length ? 0 : undefined}
        onKeyDown={e => {
          if (scheduleImages.length <= 1) return;
          if (e.key === 'ArrowLeft') { e.preventDefault(); selectImageIndex(safeImageIdx - 1); }
          else if (e.key === 'ArrowRight') { e.preventDefault(); selectImageIndex(safeImageIdx + 1); }
        }}
      >
        {scheduleImages.length > 0 ? (
          <img src={scheduleImages[safeImageIdx]?.dataUrl} alt={scheduleImages[safeImageIdx]?.title || 'Horario'} draggable={false}
            style={{ width: `${imgScale*100}%` }}/>
        ) : (
          <button type="button" className="west-schedule-sheet-empty unstyled-btn" onClick={openFilePicker}>
            <ImageIcon size={24} aria-hidden="true" />
            <strong>Sube la imagen de tu horario</strong>
            <span>PNG o JPG</span>
          </button>
        )}
      </div>
      {aiPreview && (
        <ScheduleImportPreviewModal
          parsed={aiPreview.parsed}
          fallbackName={aiPreview.fallbackName}
          courses={courses}
          store={scheduleStore}
          onCancel={() => setAiPreview(null)}
          onConfirm={confirmAiPreview}
        />
      )}
    </div>
  );
}
