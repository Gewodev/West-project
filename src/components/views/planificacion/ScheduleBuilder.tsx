import React, { useState, useEffect } from 'react';
import { Image as ImageIcon, ZoomIn, ZoomOut, ChevronLeft, ChevronRight, Edit3, Check, Trash2, CalendarPlus, Loader2 } from 'lucide-react';
import { get, set } from 'idb-keyval';
import toast from 'react-hot-toast';
import '../../ui/study-workspace.css';
import { useAppSlice } from '../../../store/AppContext';
import { parseScheduleImageWithAi } from '../../../lib/westAi';
import {
  DEFAULT_TEMPORALITIES,
  loadScheduleStore,
  parseScheduleJsonImport,
  saveScheduleStore,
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
  const { courses } = useAppSlice(['courses']);
  const [extracting, setExtracting] = useState(false);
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

  useEffect(() => {
    if (scheduleImages.length > 0) return;
    let active = true;
    (async () => {
      try {
        const saved = await get<ScheduleImageItem[]>('owa_sched_images_v3');
        if (active && Array.isArray(saved) && saved.length > 0) {
          setScheduleImages(current => current.length ? current : saved);
        }
      } catch { /* keep the current in-memory selection */ }
      finally { if (active) setImagesReady(true); }
    })();
    return () => { active = false; };
  }, []);

  const [activeImageIdx, setActiveImageIdx] = useState(() => {
    try { return Number(localStorage.getItem('owa_sched_active_image_idx') || '0'); }
    catch { return 0; }
  });

  const [editingTitleId, setEditingTitleId] = useState<string | null>(null);
  const [editTitleValue, setEditTitleValue] = useState('');

  useEffect(() => {
    if (!imagesReady) return;
    const img = scheduleImages[activeImageIdx];
    const url = img ? img.dataUrl : null;
    if (url !== scheduleImageUrl) {
      onSetScheduleImage(url);
    }
    localStorage.setItem('owa_sched_active_image_idx', String(activeImageIdx));
  }, [imagesReady, scheduleImages, activeImageIdx]);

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
          setScheduleImages(prev => {
            const dup = prev.findIndex(img => img.dataUrl === dataUrl);
            if (dup >= 0) { setActiveImageIdx(dup); return prev; }
            setActiveImageIdx(prev.length);
            return [...prev, { id: crypto.randomUUID(), title: f.name.replace(/\.[^.]+$/, ''), dataUrl }];
          });
        };
        r.readAsDataURL(f);
      }
    };
    d.click();
  };

  const handleExtractActiveImage = async () => {
    const activeImg = scheduleImages[activeImageIdx];
    if (!activeImg?.dataUrl || extracting) return;
    setExtracting(true);
    try {
      const result = await parseScheduleImageWithAi(activeImg.dataUrl, courses);
      const parsed = parseScheduleJsonImport(JSON.stringify(result));
      if (!parsed.ok) {
        toast.error(parsed.error);
        return;
      }
      const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
      const enrichedBlocks = parsed.blocks.map((blk, i) => {
        const rawCourse = result.blocks[i]?.courseName;
        const matched = courses.find(
          c =>
            (rawCourse && norm(c.name) === norm(rawCourse)) ||
            norm(c.name) === norm(blk.title) ||
            norm(blk.title).includes(norm(c.name))
        );
        return matched ? { ...blk, courseId: matched.id, color: matched.color || blk.color } : blk;
      });
      const store = loadScheduleStore();
      const targetId = store.profiles.some(p => p.id === store.activeProfileId)
        ? store.activeProfileId
        : store.profiles[0]?.id;
      const next = {
        ...store,
        profiles: store.profiles.map(p =>
          p.id === targetId
            ? {
                ...p,
                name: parsed.name || activeImg.title || p.name,
                blocks: enrichedBlocks,
                temporalities: parsed.temporalities || p.temporalities || { ...DEFAULT_TEMPORALITIES },
              }
            : p
        ),
      };
      saveScheduleStore(next);
      toast.success(`Horario generado automáticamente (${enrichedBlocks.length} bloques sincronizados con Inicio y Ajustes)`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(msg || 'No se pudo analizar la imagen del horario.');
    } finally {
      setExtracting(false);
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
            editingTitleId === scheduleImages[activeImageIdx]?.id ? (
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
                <h2 title={scheduleImages[activeImageIdx]?.title}>{scheduleImages[activeImageIdx]?.title || 'Horario'}</h2>
                <button
                  onClick={() => { setEditingTitleId(scheduleImages[activeImageIdx]?.id); setEditTitleValue(scheduleImages[activeImageIdx]?.title || ''); }}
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
              <button aria-label="Horario anterior" onClick={() => setActiveImageIdx(i => Math.max(0, i - 1))} disabled={activeImageIdx === 0} className="btn-secondary" style={{ padding: 8, height: 34, borderRadius: 9, opacity: activeImageIdx === 0 ? 0.3 : 1 }}>
                <ChevronLeft size={16} />
              </button>
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)', minWidth: 36, textAlign: 'center' }}>
                {activeImageIdx + 1}/{scheduleImages.length}
              </span>
              <button aria-label="Horario siguiente" onClick={() => setActiveImageIdx(i => Math.min(scheduleImages.length - 1, i + 1))} disabled={activeImageIdx >= scheduleImages.length - 1} className="btn-secondary" style={{ padding: 8, height: 34, borderRadius: 9, opacity: activeImageIdx >= scheduleImages.length - 1 ? 0.3 : 1 }}>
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
            <button aria-label="Eliminar imagen del horario" onClick={() => { if (confirm('¿Eliminar esta imagen del horario?')) { const updated = scheduleImages.filter((_, i) => i !== activeImageIdx); setScheduleImages(updated); if (activeImageIdx >= updated.length && updated.length > 0) setActiveImageIdx(updated.length - 1); } }} className="btn-secondary" style={{ padding: 8, height: 34, borderRadius: 9, color: 'var(--accent)' }}>
              <Trash2 size={15} />
            </button>
            </>
          )}
        </div>
      </header>

      <div className="west-schedule-sheet" role="region" aria-label="Vista de la imagen del horario" tabIndex={scheduleImages.length ? 0 : undefined}>
        {scheduleImages.length > 0 ? (
          <img src={scheduleImages[activeImageIdx]?.dataUrl} alt={scheduleImages[activeImageIdx]?.title || 'Horario'} draggable={false}
            style={{ width: `${imgScale*100}%` }}/>
        ) : (
          <button type="button" className="west-schedule-sheet-empty unstyled-btn" onClick={openFilePicker}>
            <ImageIcon size={24} aria-hidden="true" />
            <strong>Sube la imagen de tu horario</strong>
            <span>PNG o JPG</span>
          </button>
        )}
      </div>
    </div>
  );
}
