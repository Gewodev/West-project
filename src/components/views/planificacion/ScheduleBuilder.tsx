import React, { useState, useRef, useEffect } from 'react';
import { Image as ImageIcon, ZoomIn, ZoomOut, ChevronLeft, ChevronRight, Edit3, Check, Trash2, CalendarPlus, Loader2 } from 'lucide-react';
import { get, set } from 'idb-keyval';
import toast from 'react-hot-toast';
import { useApp } from '../../../store/AppContext';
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
  const { courses } = useApp();
  const [extracting, setExtracting] = useState(false);
  const [scheduleImages, setScheduleImages] = useState<ScheduleImageItem[]>(() => {
    try {
      const saved = localStorage.getItem('owa_sched_images_v3');
      if (saved) {
        const parsed: ScheduleImageItem[] = JSON.parse(saved);
        setTimeout(() => {
          set('owa_sched_images_v3', parsed).catch(() => {});
          localStorage.removeItem('owa_sched_images_v3');
        }, 0);
        return parsed;
      }
    } catch {}
    return [];
  });

  useEffect(() => {
    if (scheduleImages.length > 0) return;
    (async () => {
      try {
        const saved = await get<ScheduleImageItem[]>('owa_sched_images_v3');
        if (saved && saved.length > 0) setScheduleImages(saved);
      } catch {}
    })();
  }, []);

  const [activeImageIdx, setActiveImageIdx] = useState(() => {
    try { return Number(localStorage.getItem('owa_sched_active_image_idx') || '0'); }
    catch { return 0; }
  });

  const [editingTitleId, setEditingTitleId] = useState<string | null>(null);
  const [editTitleValue, setEditTitleValue] = useState('');

  useEffect(() => {
    const img = scheduleImages[activeImageIdx];
    const url = img ? img.dataUrl : null;
    if (url !== scheduleImageUrl) {
      onSetScheduleImage(url);
    }
    localStorage.setItem('owa_sched_active_image_idx', String(activeImageIdx));
  }, [scheduleImages, activeImageIdx]);

  useEffect(() => {
    set('owa_sched_images_v3', scheduleImages).catch(() => {});
  }, [scheduleImages]);

  const [imgScale, setImgScale] = useState(1);
  const imgContainerRef = useRef<HTMLDivElement>(null);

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
    <div className="bento-card" style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', padding: 0, border: '1px solid var(--border-default)' }}>
      {/* Header: HORARIO + nombre editable de la imagen */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '10px 20px', borderBottom: '1px solid var(--border-soft)', flexShrink: 0, background: 'color-mix(in srgb, var(--bg-elevated) 80%, transparent)', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 0 }}>
          {scheduleImages.length > 0 && (
            editingTitleId === scheduleImages[activeImageIdx]?.id ? (
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input
                  type="text"
                  value={editTitleValue}
                  onChange={e => setEditTitleValue(e.target.value)}
                  autoFocus
                  style={{ fontSize: 22, fontWeight: 300, background: 'var(--surface-elevated)', border: '1px solid var(--border-soft)', borderRadius: 10, padding: '8px 16px', color: 'var(--text-primary)', fontFamily: 'var(--font-primary)', outline: 'none', width: 320 }}
                  onKeyDown={e => { if (e.key === 'Enter') commitTitle(); if (e.key === 'Escape') setEditingTitleId(null); }}
                />
                <button onClick={commitTitle} className="btn-secondary" style={{ padding: '6px 12px', borderRadius: 8, fontSize: 12 }}><Check size={14} /></button>
              </div>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                <span style={{ fontSize: 22, fontWeight: 300, color: 'var(--text-primary)', fontFamily: 'var(--font-primary)', letterSpacing: '-0.02em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 340 }}>
                  {scheduleImages[activeImageIdx]?.title || 'Horario'}
                </span>
                <button
                  onClick={() => { setEditingTitleId(scheduleImages[activeImageIdx]?.id); setEditTitleValue(scheduleImages[activeImageIdx]?.title || ''); }}
                  className="btn-ghost"
                  style={{ padding: 6, color: 'var(--text-muted)', flexShrink: 0 }}
                >
                  <Edit3 size={14} />
                </button>
              </div>
            )
          )}
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexShrink: 0, flexWrap: 'wrap' }}>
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
              <button onClick={() => setActiveImageIdx(i => Math.max(0, i - 1))} disabled={activeImageIdx === 0} className="btn-secondary" style={{ padding: 8, height: 34, borderRadius: 9, opacity: activeImageIdx === 0 ? 0.3 : 1 }}>
                <ChevronLeft size={16} />
              </button>
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)', minWidth: 36, textAlign: 'center' }}>
                {activeImageIdx + 1}/{scheduleImages.length}
              </span>
              <button onClick={() => setActiveImageIdx(i => Math.min(scheduleImages.length - 1, i + 1))} disabled={activeImageIdx >= scheduleImages.length - 1} className="btn-secondary" style={{ padding: 8, height: 34, borderRadius: 9, opacity: activeImageIdx >= scheduleImages.length - 1 ? 0.3 : 1 }}>
                <ChevronRight size={16} />
              </button>
              <button onClick={() => setImgScale(s => Math.min(s + 0.2, 4))} className="btn-secondary" style={{ padding: 8, height: 34, borderRadius: 9 }}><ZoomIn size={16}/></button>
              <button onClick={() => setImgScale(s => Math.max(1, s - 0.2))} className="btn-secondary" style={{ padding: 8, height: 34, borderRadius: 9 }}><ZoomOut size={16}/></button>
            </>
          )}
          <button onClick={openFilePicker} className="btn-secondary" style={{ fontSize: 12.5, height: 34, padding: '0 14px', display: 'flex', alignItems: 'center', gap: 6, borderRadius: 9 }}>
            <ImageIcon size={15} /> {scheduleImages.length > 0 ? 'Añadir' : 'Subir'}
          </button>
          {scheduleImages.length > 0 && (
            <button onClick={() => { if (confirm('¿Eliminar esta imagen del horario?')) { const updated = scheduleImages.filter((_, i) => i !== activeImageIdx); setScheduleImages(updated); if (activeImageIdx >= updated.length && updated.length > 0) setActiveImageIdx(updated.length - 1); } }} className="btn-secondary" style={{ padding: 8, height: 34, borderRadius: 9, color: 'var(--accent)' }}>
              <Trash2 size={15} />
            </button>
          )}
        </div>
      </div>

      {/* Contenido: solo la imagen */}
      <div ref={imgContainerRef} style={{ flex: 1, minHeight: 0, position: 'relative', overflowY: 'auto', overscrollBehavior: 'contain', background: 'var(--bg-primary)' }}>
        {scheduleImages.length > 0 ? (
          <div style={{ width: '100%', height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column', position: 'relative' }}>
            <div style={{ flex: 1, minHeight: 0, overflow: 'auto', overscrollBehavior: 'contain', padding: 20 }}>
              <img
                src={scheduleImages[activeImageIdx]?.dataUrl}
                alt={scheduleImages[activeImageIdx]?.title || 'Horario'}
                draggable={false}
                style={{
                  transform: `scale(${imgScale})`,
                  transformOrigin: 'top left',
                  transition: 'transform 150ms',
                  width: '100%', display: 'block',
                  borderRadius: 8, boxShadow: '0 16px 48px rgba(0,0,0,0.4)'
                }}
              />
            </div>
          </div>
        ) : (
          <div onClick={openFilePicker} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16, position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', padding: 60, borderRadius: 20, border: '2px dashed var(--border-strong)', cursor: 'pointer', transition: 'border-color 200ms', maxWidth: 420 }}>
            <ImageIcon size={48} style={{ color: 'var(--text-muted)' }} />
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 16, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 8 }}>Sube la imagen de tu horario</div>
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>PNG o JPG de tu universidad. Luego podrás generar los bloques automáticamente.</div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
