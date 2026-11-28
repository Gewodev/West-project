import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  Check,
  Clock,
  ClipboardPaste,
  Copy,
  Image as ImageIcon,
  Loader2,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { isTauri } from '@tauri-apps/api/core';
import { open as openFileDialog } from '@tauri-apps/plugin-dialog';
import { useApp } from '../../store/AppContext';
import { parseScheduleImagePathWithAi, parseScheduleImageWithAi } from '../../lib/westAi';
import {
  DAY_LABELS_FULL,
  DAY_LABELS_SHORT,
  DEFAULT_TEMPORALITIES,
  MAX_SCHEDULE_PROFILES,
  SCHEDULE_BLOCK_COLORS,
  SCHEDULE_PROMPT_TEMPLATE,
  SCHEDULE_STORE_EVENT,
  hydrateScheduleStoreFromBackup,
  loadScheduleStore,
  parseScheduleJsonImport,
  parseTimeToMinutes,
  saveScheduleStore,
  type ScheduleBlock,
  type ScheduleProfile,
  type ScheduleStoreState,
  type ScheduleTemporalities,
} from '../../lib/scheduleProfiles';

function compressImageToDataUrl(file: File, maxW = 640): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer la imagen.'));
    reader.onload = () => {
      const src = String(reader.result || '');
      const img = new Image();
      img.onerror = () => resolve(src);
      img.onload = () => {
        const scale = Math.min(1, maxW / Math.max(1, img.width));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(src);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        try {
          resolve(canvas.toDataURL('image/jpeg', 0.8));
        } catch {
          resolve(src);
        }
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}

export default function ScheduleManagerSettings() {
  const { courses } = useApp();
  const [store, setStore] = useState<ScheduleStoreState>(() => loadScheduleStore());
  const storeRef = useRef<ScheduleStoreState>(store);
  storeRef.current = store;
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [selectedDay, setSelectedDay] = useState<number>(() => {
    const d = new Date().getDay();
    return d === 0 ? 6 : d - 1;
  });

  // Profile rename state
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  // Prompt / Paste JSON import state
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteDraft, setPasteDraft] = useState('');
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [extractingImage, setExtractingImage] = useState(false);
  const scheduleImageInputRef = useRef<HTMLInputElement>(null);

  // Add / Edit block form
  const [editingBlockId, setEditingBlockId] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formDays, setFormDays] = useState<number[]>([selectedDay]);
  const [formStart, setFormStart] = useState('08:00');
  const [formEnd, setFormEnd] = useState('09:30');
  const [formRoom, setFormRoom] = useState('');
  const [formColor, setFormColor] = useState(SCHEDULE_BLOCK_COLORS[0]);
  const [formCourseId, setFormCourseId] = useState('');
  const [formCover, setFormCover] = useState<string | undefined>(undefined);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const freeCoverInputRef = useRef<HTMLInputElement>(null);

  // Temporalities toggle
  const [tempsOpen, setTempsOpen] = useState(false);

  // Hydrate from disk/IndexedDB backup on mount and listen to cross-view updates
  useEffect(() => {
    let active = true;
    void hydrateScheduleStoreFromBackup().then(hydrated => {
      if (active && hydrated && Array.isArray(hydrated.profiles)) {
        storeRef.current = hydrated;
        setStore(hydrated);
      }
    });
    const onSync = (ev: Event) => {
      const detail = (ev as CustomEvent<ScheduleStoreState>).detail;
      if (detail && Array.isArray(detail.profiles)) {
        storeRef.current = detail;
        setStore(detail);
      } else {
        const latest = loadScheduleStore();
        storeRef.current = latest;
        setStore(latest);
      }
    };
    window.addEventListener(SCHEDULE_STORE_EVENT, onSync);
    return () => {
      active = false;
      window.removeEventListener(SCHEDULE_STORE_EVENT, onSync);
    };
  }, []);

  // Keep formDays synced with selectedDay when creating a new block so blocks always save to the viewed day
  useEffect(() => {
    if (!editingBlockId) {
      setFormDays([selectedDay]);
    }
  }, [selectedDay, editingBlockId]);

  const commit = (next: ScheduleStoreState) => {
    const saved = saveScheduleStore(next);
    storeRef.current = saved;
    setStore(saved);
    setLastSavedAt(Date.now());
  };

  const activeProfile: ScheduleProfile = useMemo(
    () => store.profiles.find(p => p.id === store.activeProfileId) || store.profiles[0],
    [store]
  );

  const updateActiveProfile = (updater: (p: ScheduleProfile) => ScheduleProfile) => {
    const current = storeRef.current;
    const targetId = current.profiles.some(p => p.id === current.activeProfileId)
      ? current.activeProfileId
      : current.profiles[0]?.id;
    commit({
      ...current,
      profiles: current.profiles.map(p => (p.id === targetId ? updater(p) : p)),
    });
  };

  const handleCreateProfile = () => {
    const current = storeRef.current;
    if (current.profiles.length >= MAX_SCHEDULE_PROFILES) {
      toast.error(`Máximo ${MAX_SCHEDULE_PROFILES} horarios guardados.`);
      return;
    }
    const idx = current.profiles.length + 1;
    const newProfile: ScheduleProfile = {
      id: `sched-${Date.now().toString(36)}`,
      name: `Horario ${idx}`,
      startHour: 6,
      endHour: 22,
      blocks: [],
      temporalities: { ...DEFAULT_TEMPORALITIES },
    };
    commit({
      activeProfileId: newProfile.id,
      profiles: [...current.profiles, newProfile],
    });
    setEditingBlockId(null);
    toast.success(`${newProfile.name} creado`);
  };

  const handleDeleteProfile = (id: string) => {
    const current = storeRef.current;
    if (current.profiles.length <= 1) return;
    const remaining = current.profiles.filter(p => p.id !== id);
    commit({
      activeProfileId: current.activeProfileId === id ? remaining[0].id : current.activeProfileId,
      profiles: remaining,
    });
    setEditingBlockId(null);
    toast.success('Horario eliminado');
  };

  const handleCommitRename = () => {
    if (!renamingId) return;
    const current = storeRef.current;
    const trimmed = renameDraft.trim();
    if (trimmed) {
      commit({
        ...current,
        profiles: current.profiles.map(p => (p.id === renamingId ? { ...p, name: trimmed } : p)),
      });
      toast.success('Nombre guardado');
    }
    setRenamingId(null);
    setRenameDraft('');
  };

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(SCHEDULE_PROMPT_TEMPLATE);
      setCopiedPrompt(true);
      toast.success('Prompt copiado. Pégalo junto a tu horario y luego usa «Pegar respuesta».');
      window.setTimeout(() => setCopiedPrompt(false), 2200);
    } catch {
      toast.error('No se pudo copiar al portapapeles.');
    }
  };

  const handlePasteImport = () => {
    const res = parseScheduleJsonImport(pasteDraft);
    if (!res.ok) {
      setPasteError(res.error);
      return;
    }
    setPasteError(null);
    updateActiveProfile(p => ({
      ...p,
      name: res.name || p.name,
      blocks: res.blocks,
      temporalities: res.temporalities || p.temporalities || { ...DEFAULT_TEMPORALITIES },
    }));
    setPasteDraft('');
    setPasteOpen(false);
    toast.success(`Horario importado (${res.blocks.length} bloques)`);
  };

  const applyParsedScheduleResult = (parsed: unknown, toastId: string) => {
    const res = parseScheduleJsonImport(JSON.stringify(parsed));
    if (!res.ok) {
      setPasteDraft(JSON.stringify(parsed, null, 2));
      setPasteOpen(true);
      setPasteError(res.error);
      toast.error(res.error, { id: toastId });
      return;
    }
    const normalizedBlocks: ScheduleBlock[] = res.blocks.map(blk => {
      const lowerTitle = blk.title.trim().toLowerCase();
      const matched = courses.find(
        c =>
          c.name.trim().toLowerCase() === lowerTitle ||
          lowerTitle.includes(c.name.trim().toLowerCase()) ||
          c.name.trim().toLowerCase().includes(lowerTitle),
      );
      return matched
        ? { ...blk, courseId: matched.id, color: matched.color || blk.color }
        : blk;
    });
    updateActiveProfile(p => ({
      ...p,
      name: res.name || p.name,
      blocks: normalizedBlocks,
      temporalities: res.temporalities || p.temporalities || { ...DEFAULT_TEMPORALITIES },
    }));
    toast.success(`Horario generado (${normalizedBlocks.length} bloques sincronizados)`, { id: toastId });
  };

  const handlePickScheduleImage = async () => {
    if (extractingImage) return;
    if (!isTauri()) {
      scheduleImageInputRef.current?.click();
      return;
    }
    try {
      const picked = await openFileDialog({
        multiple: false,
        title: 'Elegir imagen de horario',
        filters: [{ name: 'Imágenes', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp'] }],
      });
      if (typeof picked !== 'string' || !picked.trim()) return;
      setExtractingImage(true);
      setPasteError(null);
      const toastId = toast.loading('Analizando imagen de horario…');
      try {
        const parsed = await parseScheduleImagePathWithAi(picked, courses);
        applyParsedScheduleResult(parsed, toastId);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        toast.error(msg || 'No se pudo analizar la imagen del horario.', { id: toastId });
      } finally {
        setExtractingImage(false);
      }
    } catch {
      scheduleImageInputRef.current?.click();
    }
  };

  const handleExtractScheduleImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || extractingImage) return;
    setExtractingImage(true);
    setPasteError(null);
    const toastId = toast.loading('Analizando imagen de horario…');
    try {
      const dataUrl = await compressImageToDataUrl(file, 1400);
      const parsed = await parseScheduleImageWithAi(dataUrl, courses);
      applyParsedScheduleResult(parsed, toastId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(msg || 'No se pudo analizar la imagen del horario.', { id: toastId });
    } finally {
      setExtractingImage(false);
    }
  };

  const resetBlockForm = (dayOverride?: number) => {
    setEditingBlockId(null);
    setFormTitle('');
    setFormDays([dayOverride ?? selectedDay]);
    setFormStart('08:00');
    setFormEnd('09:30');
    setFormRoom('');
    setFormColor(SCHEDULE_BLOCK_COLORS[Math.floor(Math.random() * SCHEDULE_BLOCK_COLORS.length)]);
    setFormCourseId('');
    setFormCover(undefined);
  };

  const startEditBlock = (blk: ScheduleBlock) => {
    setEditingBlockId(blk.id);
    setFormTitle(blk.title);
    setFormDays([blk.day]);
    setFormStart(blk.startTime);
    setFormEnd(blk.endTime);
    setFormRoom(blk.room || '');
    setFormColor(blk.color || SCHEDULE_BLOCK_COLORS[0]);
    setFormCourseId(blk.courseId || '');
    setFormCover(blk.coverImage);
    setSelectedDay(blk.day);
  };

  const handleSaveBlock = () => {
    const title = formTitle.trim();
    if (!title) {
      toast.error('Escribe el nombre del bloque o clase.');
      return;
    }
    if (parseTimeToMinutes(formEnd) <= parseTimeToMinutes(formStart)) {
      toast.error('La hora de fin debe ser mayor a la hora de inicio.');
      return;
    }
    const targetDays = formDays.length > 0 ? formDays : [selectedDay];

    if (editingBlockId) {
      updateActiveProfile(p => ({
        ...p,
        blocks: p.blocks.map(b =>
          b.id === editingBlockId
            ? {
                ...b,
                title,
                day: targetDays[0],
                startTime: formStart,
                endTime: formEnd,
                color: formColor,
                room: formRoom.trim() || undefined,
                courseId: formCourseId || undefined,
                coverImage: formCover,
              }
            : b
        ),
      }));
      toast.success('Bloque actualizado');
      resetBlockForm(targetDays[0]);
      return;
    }

    const created: ScheduleBlock[] = targetDays.map((d, i) => ({
      id: `blk-${Date.now().toString(36)}-${i}-${Math.random().toString(36).slice(2, 5)}`,
      title,
      day: d,
      startTime: formStart,
      endTime: formEnd,
      color: formColor,
      room: formRoom.trim() || undefined,
      courseId: formCourseId || undefined,
      coverImage: formCover,
    }));

    updateActiveProfile(p => ({
      ...p,
      blocks: [...p.blocks, ...created],
    }));
    toast.success(
      created.length === 1 ? 'Bloque añadido al horario' : `${created.length} bloques añadidos`
    );
    resetBlockForm(targetDays[0]);
  };

  const handleDeleteBlock = (blockId: string) => {
    updateActiveProfile(p => ({
      ...p,
      blocks: p.blocks.filter(b => b.id !== blockId),
    }));
    if (editingBlockId === blockId) resetBlockForm();
  };

  const handlePickBlockCover = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) {
      toast.error('Usa una imagen de hasta 6 MB.');
      return;
    }
    try {
      const dataUrl = await compressImageToDataUrl(file, 640);
      setFormCover(dataUrl);
    } catch {
      toast.error('No se pudo procesar la portada.');
    }
  };

  const handlePickFreeCover = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressImageToDataUrl(file, 720);
      updateActiveProfile(p => ({
        ...p,
        temporalities: {
          ...(p.temporalities || DEFAULT_TEMPORALITIES),
          freeCoverImage: dataUrl,
        },
      }));
      toast.success('Portada de tiempo libre guardada');
    } catch {
      toast.error('No se pudo procesar la imagen.');
    }
  };

  const updateTemporality = (field: keyof ScheduleTemporalities, value: string) => {
    updateActiveProfile(p => ({
      ...p,
      temporalities: {
        ...(p.temporalities || DEFAULT_TEMPORALITIES),
        [field]: value,
      },
    }));
  };

  const dayBlocks = useMemo(
    () =>
      [...(activeProfile.blocks || [])]
        .filter(b => b.day === selectedDay)
        .sort((a, b) => parseTimeToMinutes(a.startTime) - parseTimeToMinutes(b.startTime)),
    [activeProfile.blocks, selectedDay]
  );

  const temps = activeProfile.temporalities || DEFAULT_TEMPORALITIES;

  return (
    <div
      className="bento-card"
      style={{
        padding: '22px',
        border: '1px solid var(--border-subtle)',
        display: 'flex',
        flexDirection: 'column',
        gap: 16,
      }}
    >
      {/* Header + Copiar Prompt / Pegar Respuesta */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <CalendarDays size={15} style={{ color: 'var(--accent)' }} />
            <h3 style={{ fontSize: 15, fontWeight: 620, color: 'var(--ink)', margin: 0 }}>
              Horarios inteligentes (hasta {MAX_SCHEDULE_PROFILES})
            </h3>
            <span
              style={{
                fontSize: 10.5,
                fontFamily: 'var(--font-mono)',
                color: 'var(--ink-3)',
                background: 'var(--surface-2)',
                border: '1px solid var(--line)',
                borderRadius: 999,
                padding: '1px 7px',
              }}
            >
              {store.profiles.length}/{MAX_SCHEDULE_PROFILES}
            </span>
            {lastSavedAt && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  fontSize: 10.5,
                  fontWeight: 560,
                  color: '#10b981',
                  background: 'color-mix(in srgb, #10b981 12%, transparent)',
                  border: '1px solid color-mix(in srgb, #10b981 30%, transparent)',
                  borderRadius: 999,
                  padding: '1px 8px',
                }}
              >
                <Check size={10.5} /> Guardado
              </span>
            )}
          </div>
          <p style={{ fontSize: 12, color: 'var(--ink-3)', margin: '4px 0 0' }}>
            Crea hasta {MAX_SCHEDULE_PROFILES} horarios intercambiables y modificables, importa con JSON en segundos y añade portada o curso a cada bloque. Todos los cambios se guardan y sincronizan al instante con Inicio y Planificador.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <input
            ref={scheduleImageInputRef}
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={e => void handleExtractScheduleImage(e)}
          />
          <button
            type="button"
            className="btn-primary"
            disabled={extractingImage}
            style={{ height: 30, padding: '0 11px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 }}
            onClick={() => void handlePickScheduleImage()}
            title="Sube una foto o captura de tu horario y West extraerá tus bloques automáticamente"
          >
            {extractingImage ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <Upload size={13} />
            )}
            <span>{extractingImage ? 'Analizando…' : 'Cargar imagen'}</span>
          </button>
          <button
            type="button"
            className="btn-secondary"
            style={{ height: 30, padding: '0 10px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 }}
            onClick={() => void handleCopyPrompt()}
          >
            {copiedPrompt ? <Check size={13} style={{ color: '#10b981' }} /> : <Copy size={13} />}
            <span>{copiedPrompt ? 'Prompt copiado' : 'Copiar Prompt'}</span>
          </button>
          <button
            type="button"
            className={pasteOpen ? 'btn-primary' : 'btn-secondary'}
            style={{ height: 30, padding: '0 10px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 }}
            onClick={() => {
              setPasteOpen(v => !v);
              setPasteError(null);
            }}
          >
            <ClipboardPaste size={13} />
            <span>Pegar respuesta</span>
          </button>
        </div>
      </div>

      {/* Multi-Schedule Switcher Bar (up to 20 schedules) */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 7,
          flexWrap: 'wrap',
          maxHeight: 160,
          overflowY: 'auto',
          padding: store.profiles.length > 6 ? '6px 4px 6px 0' : 0,
        }}
      >
        {store.profiles.map(p => {
          const isActive = p.id === activeProfile.id;
          const isRenaming = renamingId === p.id;
          return (
            <div
              key={p.id}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '4px 10px',
                borderRadius: 9,
                border: isActive
                  ? '1px solid var(--accent)'
                  : '1px solid var(--line)',
                background: isActive
                  ? 'color-mix(in srgb, var(--accent) 12%, var(--surface-1))'
                  : 'var(--surface-1)',
              }}
            >
              {isRenaming ? (
                <input
                  autoFocus
                  value={renameDraft}
                  onChange={e => setRenameDraft(e.target.value)}
                  onBlur={handleCommitRename}
                  onKeyDown={e => {
                    if (e.key === 'Enter') handleCommitRename();
                    if (e.key === 'Escape') setRenamingId(null);
                  }}
                  style={{
                    width: 118,
                    height: 22,
                    fontSize: 12,
                    padding: '0 6px',
                    borderRadius: 5,
                    border: '1px solid var(--accent)',
                    background: 'var(--canvas)',
                    color: 'var(--ink)',
                  }}
                />
              ) : (
                <button
                  type="button"
                  className="unstyled-btn"
                  onClick={() => commit({ ...store, activeProfileId: p.id })}
                  style={{
                    fontSize: 12.5,
                    fontWeight: isActive ? 620 : 500,
                    color: isActive ? 'var(--ink)' : 'var(--ink-2)',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <span>{p.name}</span>
                  <span style={{ fontSize: 10.5, fontFamily: 'var(--font-mono)', color: 'var(--ink-3)' }}>
                    {p.blocks.length}
                  </span>
                </button>
              )}

              {!isRenaming && (
                <button
                  type="button"
                  className="unstyled-btn"
                  title="Renombrar horario"
                  aria-label={`Renombrar ${p.name}`}
                  onClick={() => {
                    setRenamingId(p.id);
                    setRenameDraft(p.name);
                  }}
                  style={{ color: 'var(--ink-3)', cursor: 'pointer', display: 'inline-flex' }}
                >
                  <Pencil size={11} />
                </button>
              )}

              {store.profiles.length < MAX_SCHEDULE_PROFILES && !isRenaming && (
                <button
                  type="button"
                  className="unstyled-btn"
                  title="Duplicar horario"
                  aria-label={`Duplicar ${p.name}`}
                  onClick={() => {
                    const copyProfile: ScheduleProfile = {
                      ...p,
                      id: `sched-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
                      name: `${p.name} (copia)`,
                      blocks: (p.blocks || []).map((b, i) => ({
                        ...b,
                        id: `blk-${Date.now().toString(36)}-${i}-${Math.random().toString(36).slice(2, 5)}`,
                      })),
                      temporalities: { ...(p.temporalities || DEFAULT_TEMPORALITIES) },
                    };
                    commit({
                      activeProfileId: copyProfile.id,
                      profiles: [...store.profiles, copyProfile],
                    });
                    toast.success(`Horario duplicado (${store.profiles.length + 1}/${MAX_SCHEDULE_PROFILES})`);
                  }}
                  style={{ color: 'var(--ink-3)', cursor: 'pointer', display: 'inline-flex' }}
                >
                  <Copy size={11} />
                </button>
              )}

              {store.profiles.length > 1 && !isRenaming && (
                <button
                  type="button"
                  className="unstyled-btn"
                  title="Eliminar horario"
                  aria-label={`Eliminar ${p.name}`}
                  onClick={() => handleDeleteProfile(p.id)}
                  style={{ color: 'var(--ink-3)', cursor: 'pointer', display: 'inline-flex' }}
                >
                  <X size={11.5} />
                </button>
              )}
            </div>
          );
        })}

        {store.profiles.length < MAX_SCHEDULE_PROFILES && (
          <button
            type="button"
            className="btn-secondary"
            style={{ height: 30, padding: '0 10px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 }}
            onClick={handleCreateProfile}
          >
            <Plus size={13} />
            <span>Nuevo horario ({store.profiles.length}/{MAX_SCHEDULE_PROFILES})</span>
          </button>
        )}
      </div>

      {/* Expandable JSON Paste Importer */}
      {pasteOpen && (
        <div
          style={{
            padding: 14,
            borderRadius: 10,
            border: '1px solid color-mix(in srgb, var(--accent) 40%, var(--line))',
            background: 'var(--surface-1)',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div style={{ fontSize: 12, color: 'var(--ink-2)', lineHeight: 1.5 }}>
            1. Pulsa <strong>Copiar Prompt</strong> y envíalo junto con tu horario (imagen, tabla o texto).
            2. Pega aquí el JSON recibido para cargar todos tus bloques en <strong>{activeProfile.name}</strong>.
          </div>
          <textarea
            value={pasteDraft}
            onChange={e => {
              setPasteDraft(e.target.value);
              if (pasteError) setPasteError(null);
            }}
            placeholder='{"name": "Semestre 2026-II", "blocks": [{"title": "Cálculo II", "days": [0, 2, 4], "startTime": "08:00", "endTime": "10:00", "room": "Aula 302", "color": "#3B82F6"}]}'
            rows={5}
            style={{
              width: '100%',
              resize: 'vertical',
              padding: 10,
              borderRadius: 8,
              border: '1px solid var(--line)',
              background: 'var(--canvas)',
              color: 'var(--ink)',
              fontFamily: 'var(--font-mono)',
              fontSize: 11.5,
              boxSizing: 'border-box',
            }}
          />
          {pasteError && (
            <div style={{ fontSize: 12, color: '#ef4444' }}>{pasteError}</div>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button
              type="button"
              className="btn-secondary"
              style={{ height: 30, fontSize: 12 }}
              onClick={() => setPasteOpen(false)}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="btn-primary"
              style={{ height: 30, fontSize: 12 }}
              onClick={handlePasteImport}
            >
              Importar horario JSON
            </button>
          </div>
        </div>
      )}

      {/* Day Filter Tabs */}
      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
        {DAY_LABELS_FULL.map((lbl, idx) => {
          const count = activeProfile.blocks.filter(b => b.day === idx).length;
          const active = selectedDay === idx;
          return (
            <button
              key={lbl}
              type="button"
              className={`west-chip-btn ${active ? 'active' : ''}`}
              style={{ height: 29, padding: '0 10px', fontSize: 12 }}
              onClick={() => {
                setSelectedDay(idx);
                if (!editingBlockId) setFormDays([idx]);
              }}
            >
              <span>{lbl.slice(0, 3)}</span>
              {count > 0 && (
                <span style={{ fontSize: 10, opacity: 0.72, fontFamily: 'var(--font-mono)' }}>{count}</span>
              )}
            </button>
          );
        })}
      </div>

      {/* Blocks of Selected Day */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
        {dayBlocks.length === 0 ? (
          <div
            style={{
              padding: '14px 16px',
              borderRadius: 10,
              border: '1px dashed var(--line)',
              background: 'var(--surface-1)',
              fontSize: 12,
              color: 'var(--ink-3)',
              textAlign: 'center',
            }}
          >
            Sin bloques para {DAY_LABELS_FULL[selectedDay]}. Añade uno abajo o pega un JSON.
          </div>
        ) : (
          dayBlocks.map(blk => {
            const linkedCourse = blk.courseId ? courses.find(c => c.id === blk.courseId) : undefined;
            return (
              <div
                key={blk.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '9px 12px',
                  borderRadius: 10,
                  border:
                    editingBlockId === blk.id
                      ? '1px solid var(--accent)'
                      : '1px solid var(--line)',
                  background: 'var(--surface-1)',
                }}
              >
                {blk.coverImage ? (
                  <img
                    src={blk.coverImage}
                    alt=""
                    style={{
                      width: 44,
                      height: 36,
                      borderRadius: 7,
                      objectFit: 'cover',
                      border: `1.5px solid ${blk.color}`,
                      flexShrink: 0,
                    }}
                  />
                ) : (
                  <span
                    style={{
                      width: 8,
                      height: 32,
                      borderRadius: 99,
                      background: blk.color,
                      flexShrink: 0,
                    }}
                  />
                )}

                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink)' }}>
                      {blk.title}
                    </span>
                    {linkedCourse && (
                      <span
                        style={{
                          fontSize: 10.5,
                          padding: '1px 7px',
                          borderRadius: 999,
                          background: `color-mix(in srgb, ${linkedCourse.color || blk.color} 18%, transparent)`,
                          color: linkedCourse.color || blk.color,
                          fontWeight: 560,
                        }}
                      >
                        {linkedCourse.name}
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--ink-3)', fontFamily: 'var(--font-mono)', marginTop: 2 }}>
                    {blk.startTime} – {blk.endTime}
                    {blk.room ? ` · ${blk.room}` : ''}
                  </div>
                </div>

                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <button
                    type="button"
                    className="west-mini-ctrl"
                    title="Editar bloque"
                    aria-label={`Editar ${blk.title}`}
                    onClick={() => startEditBlock(blk)}
                  >
                    <Pencil size={11} />
                  </button>
                  <button
                    type="button"
                    className="west-mini-ctrl"
                    title="Eliminar bloque"
                    aria-label={`Eliminar ${blk.title}`}
                    onClick={() => handleDeleteBlock(blk.id)}
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Add / Edit Block Form */}
      <div
        style={{
          padding: 14,
          borderRadius: 10,
          border: '1px solid var(--line)',
          background: 'var(--canvas)',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: 12, fontWeight: 620, color: 'var(--ink)' }}>
            {editingBlockId ? 'Editando bloque' : 'Añadir bloque horario'}
          </span>
          {editingBlockId && (
            <button
              type="button"
              className="unstyled-btn"
              onClick={() => resetBlockForm()}
              style={{ fontSize: 11.5, color: 'var(--ink-3)', cursor: 'pointer' }}
            >
              Cancelar edición
            </button>
          )}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(150px, 1.4fr) minmax(110px, 1fr) 92px 92px', gap: 8 }}>
          <input
            className="input-base"
            value={formTitle}
            onChange={e => setFormTitle(e.target.value)}
            placeholder="Materia o actividad (ej. Cálculo II)"
            style={{ height: 32, padding: '0 10px', fontSize: 12.5 }}
          />
          <input
            className="input-base"
            value={formRoom}
            onChange={e => setFormRoom(e.target.value)}
            placeholder="Aula / nota (opcional)"
            style={{ height: 32, padding: '0 10px', fontSize: 12.5 }}
          />
          <input
            type="time"
            aria-label="Hora inicio"
            className="input-base"
            value={formStart}
            onChange={e => setFormStart(e.target.value)}
            style={{ height: 32, padding: '0 7px', fontSize: 12 }}
          />
          <input
            type="time"
            aria-label="Hora fin"
            className="input-base"
            value={formEnd}
            onChange={e => setFormEnd(e.target.value)}
            style={{ height: 32, padding: '0 7px', fontSize: 12 }}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
          {/* Days multi-select (single day when editing) */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            {DAY_LABELS_SHORT.map((letter, idx) => {
              const picked = formDays.includes(idx);
              return (
                <button
                  key={letter + idx}
                  type="button"
                  onClick={() => {
                    if (editingBlockId) {
                      setFormDays([idx]);
                    } else {
                      setFormDays(prev =>
                        prev.includes(idx)
                          ? prev.length > 1
                            ? prev.filter(d => d !== idx)
                            : prev
                          : [...prev, idx].sort((a, b) => a - b)
                      );
                    }
                  }}
                  style={{
                    width: 26,
                    height: 26,
                    borderRadius: 6,
                    border: picked ? '1px solid var(--accent)' : '1px solid var(--line)',
                    background: picked ? 'var(--accent)' : 'var(--surface-1)',
                    color: picked ? 'var(--accent-text, #fff)' : 'var(--ink-2)',
                    fontSize: 11,
                    fontWeight: 600,
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  {letter}
                </button>
              );
            })}
          </div>

          {/* Course link */}
          <select
            aria-label="Curso vinculado"
            className="input-base"
            value={formCourseId}
            onChange={e => {
              const cid = e.target.value;
              setFormCourseId(cid);
              const found = courses.find(c => c.id === cid);
              if (found?.color) setFormColor(found.color);
              if (found && !formTitle.trim()) setFormTitle(found.name);
            }}
            style={{ height: 28, padding: '0 8px', fontSize: 11.5, minWidth: 140 }}
          >
            <option value="">Sin curso vinculado</option>
            {courses.map(c => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          {/* Block cover photo picker */}
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <input
              ref={coverInputRef}
              type="file"
              hidden
              accept="image/png,image/jpeg,image/webp,image/avif"
              onChange={e => void handlePickBlockCover(e)}
            />
            <button
              type="button"
              className="btn-secondary"
              style={{ height: 28, padding: '0 9px', fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 5 }}
              onClick={() => coverInputRef.current?.click()}
            >
              <ImageIcon size={12.5} />
              <span>{formCover ? 'Cambiar portada' : 'Foto portada'}</span>
            </button>
            {formCover && (
              <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
                <img
                  src={formCover}
                  alt="Portada del bloque"
                  style={{ width: 28, height: 28, borderRadius: 6, objectFit: 'cover', border: '1px solid var(--line)' }}
                />
                <button
                  type="button"
                  className="unstyled-btn"
                  title="Quitar portada"
                  onClick={() => setFormCover(undefined)}
                  style={{
                    marginLeft: 3,
                    color: 'var(--ink-3)',
                    cursor: 'pointer',
                    display: 'inline-flex',
                  }}
                >
                  <X size={12} />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Color swatches + Save button */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {SCHEDULE_BLOCK_COLORS.map(hex => (
              <button
                key={hex}
                type="button"
                className="angu-swatch-circle"
                aria-label={`Color ${hex}`}
                onClick={() => setFormColor(hex)}
                style={{
                  width: 18,
                  height: 18,
                  borderRadius: '50%',
                  background: hex,
                  border: formColor.toLowerCase() === hex.toLowerCase() ? '2px solid var(--ink)' : '1px solid transparent',
                  cursor: 'pointer',
                  padding: 0,
                }}
              />
            ))}
          </div>

          <button
            type="button"
            className="btn-primary"
            style={{ height: 30, padding: '0 14px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 }}
            onClick={handleSaveBlock}
          >
            {editingBlockId ? <Check size={13} /> : <Plus size={13} />}
            <span>{editingBlockId ? 'Guardar cambios' : 'Añadir bloque'}</span>
          </button>
        </div>
      </div>

      {/* Customizable Free-Time Temporalities */}
      <div style={{ borderTop: '1px solid var(--line-soft)', paddingTop: 10 }}>
        <button
          type="button"
          className="unstyled-btn"
          onClick={() => setTempsOpen(v => !v)}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            width: '100%',
            cursor: 'pointer',
            color: 'var(--ink-2)',
            fontSize: 12.5,
            fontWeight: 560,
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Clock size={13} style={{ color: 'var(--accent)' }} />
            Temporalidades de tiempo libre (mensajes y portada cuando no hay clase)
          </span>
          <span style={{ fontSize: 11, color: 'var(--ink-3)' }}>{tempsOpen ? 'Ocultar' : 'Personalizar'}</span>
        </button>

        {tempsOpen && (
          <div style={{ marginTop: 12, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11.5, color: 'var(--ink-2)' }}>
              <span>Mañana libre (05:00 – 12:59)</span>
              <input
                className="input-base"
                value={temps.morningFree}
                onChange={e => updateTemporality('morningFree', e.target.value)}
                style={{ height: 30, padding: '0 9px', fontSize: 12 }}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11.5, color: 'var(--ink-2)' }}>
              <span>Tarde libre (13:00 – 18:59)</span>
              <input
                className="input-base"
                value={temps.afternoonFree}
                onChange={e => updateTemporality('afternoonFree', e.target.value)}
                style={{ height: 30, padding: '0 9px', fontSize: 12 }}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11.5, color: 'var(--ink-2)' }}>
              <span>Noche libre (19:00 – 04:59)</span>
              <input
                className="input-base"
                value={temps.eveningFree}
                onChange={e => updateTemporality('eveningFree', e.target.value)}
                style={{ height: 30, padding: '0 9px', fontSize: 12 }}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11.5, color: 'var(--ink-2)' }}>
              <span>Fin de semana</span>
              <input
                className="input-base"
                value={temps.weekendFree}
                onChange={e => updateTemporality('weekendFree', e.target.value)}
                style={{ height: 30, padding: '0 9px', fontSize: 12 }}
              />
            </label>
            <div style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: 10, paddingTop: 4 }}>
              <input
                ref={freeCoverInputRef}
                type="file"
                hidden
                accept="image/png,image/jpeg,image/webp,image/avif"
                onChange={e => void handlePickFreeCover(e)}
              />
              <button
                type="button"
                className="btn-secondary"
                style={{ height: 28, padding: '0 10px', fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 5 }}
                onClick={() => freeCoverInputRef.current?.click()}
              >
                <Sparkles size={12} />
                <span>{temps.freeCoverImage ? 'Cambiar portada de tiempo libre' : 'Añadir portada para tiempo libre'}</span>
              </button>
              {temps.freeCoverImage && (
                <>
                  <img
                    src={temps.freeCoverImage}
                    alt=""
                    style={{ width: 40, height: 26, borderRadius: 5, objectFit: 'cover', border: '1px solid var(--line)' }}
                  />
                  <button
                    type="button"
                    className="unstyled-btn"
                    style={{ fontSize: 11.5, color: 'var(--ink-3)', cursor: 'pointer' }}
                    onClick={() => updateTemporality('freeCoverImage', '')}
                  >
                    Quitar
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
