import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Clock, Camera, Calendar, Globe, Plus, Trash2, Upload,
  ChevronRight, ChevronLeft, Layers, Sparkles, Check, X,
  Smartphone, Laptop, Tablet, Cloud, ShieldCheck, RefreshCw,
  FileCheck, Activity, ExternalLink, Download, QrCode,
  FileBarChart2, Flame, Target, Award, CheckCircle2,
  AlertCircle, Lock, Key, HardDrive, Wifi, ArrowUpRight,
  Sliders, Eye, EyeOff, GripVertical, Maximize2, Minimize2,
  Mic, CircleDot, Captions, BookOpen, Square, Play, Pause,
  Printer, FileText, Network, Music, Languages,
} from 'lucide-react';
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { fmtClock, useAppSelector, useAppSlice } from '../../store/AppContext';
import { homeSnapshot, sameHomeSnapshot } from '../../lib/viewSnapshots';
import { calculateStreak } from '../../lib/studyStreak';
import { usePluginsStore } from '../../lib/pluginsStore';
import WestSelect from './WestSelect';
import WestTimePicker from './WestTimePicker';
import toast from 'react-hot-toast';

export {
  DAY_LABELS_FULL,
  loadScheduleStore,
  saveScheduleStore,
  type ScheduleBlock,
  type ScheduleProfile,
  type ScheduleStoreState,
} from '../../lib/scheduleProfiles';
import {
  DAY_LABELS_FULL,
  SCHEDULE_STORE_EVENT,
  hydrateScheduleStoreFromBackup,
  loadScheduleStore,
  saveScheduleStore,
  type ScheduleBlock,
  type ScheduleProfile,
  type ScheduleStoreState,
} from '../../lib/scheduleProfiles';

// ─── 1. HORARIO INTELIGENTE & TEMPORALIDADES + ZONA HORARIA + LECTOR DE FOTO ───
interface WorldTimezone {
  id: string;
  city: string;
  tz: string;
  label: string;
}

const DEFAULT_TIMEZONES: WorldTimezone[] = [
  { id: 'tz-lim', city: 'Lima / Huancayo', tz: 'America/Lima', label: 'UTC-5 · Perú' },
  { id: 'tz-mex', city: 'Ciudad de México', tz: 'America/Mexico_City', label: 'UTC-6 · México' },
  { id: 'tz-mad', city: 'Madrid', tz: 'Europe/Madrid', label: 'UTC+1 · España' },
  { id: 'tz-nyc', city: 'Nueva York', tz: 'America/New_York', label: 'UTC-5 · EST' },
  { id: 'tz-tok', city: 'Tokio', tz: 'Asia/Tokyo', label: 'UTC+9 · JST' },
];

const AVAILABLE_TIMEZONES: WorldTimezone[] = [
  ...DEFAULT_TIMEZONES,
  { id: 'tz-bog', city: 'Bogotá', tz: 'America/Bogota', label: 'UTC-5 · Colombia' },
  { id: 'tz-bue', city: 'Buenos Aires', tz: 'America/Argentina/Buenos_Aires', label: 'UTC-3 · Argentina' },
  { id: 'tz-scl', city: 'Santiago', tz: 'America/Santiago', label: 'UTC-4 · Chile' },
  { id: 'tz-lon', city: 'Londres', tz: 'Europe/London', label: 'UTC+0 · GMT' },
  { id: 'tz-sfo', city: 'San Francisco', tz: 'America/Los_Angeles', label: 'UTC-8 · PST' },
];

function parseMinutes(hhmm: string): number {
  const [h, m] = (hhmm || '00:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function formatRemaining(mins: number): string {
  if (mins <= 0) return '0m';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m} min`;
}

export function FrameSmartSchedulePlugin({ compact = false }: { compact?: boolean }) {
  const { courses, settings } = useAppSlice(['courses', 'settings']);
  const [store, setStore] = useState(() => loadScheduleStore());
  const [now, setNow] = useState(() => new Date());
  const [activeTzIds, setActiveTzIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('west_active_timezones_v1') || localStorage.getItem('frame_active_timezones_v1');
      return raw ? JSON.parse(raw) : ['tz-lim', 'tz-mad', 'tz-nyc'];
    } catch {
      return ['tz-lim', 'tz-mad', 'tz-nyc'];
    }
  });
  const [photoScanOpen, setPhotoScanOpen] = useState(false);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [parsedTextDraft, setParsedTextDraft] = useState(
    'Lunes 08:00-10:00 Cálculo II · Aula 302\nLunes 10:00-12:00 Física I · Lab B\nMartes 09:00-11:00 Algoritmos · Sala 4\nMiércoles 08:00-10:00 Cálculo II · Aula 302\nJueves 14:00-16:00 Estadística · Aula 105\nViernes 10:00-12:00 Proyecto Final · Taller'
  );
  const [newBlockTitle, setNewBlockTitle] = useState('');
  const [newBlockDay, setNewBlockDay] = useState<number>(() => {
    const d = new Date().getDay();
    return d === 0 ? 6 : d - 1;
  });
  const [newBlockStart, setNewBlockStart] = useState('08:00');
  const [newBlockEnd, setNewBlockEnd] = useState('10:00');
  const [newBlockRoom, setNewBlockRoom] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    void hydrateScheduleStoreFromBackup().then(hydrated => {
      if (active && hydrated && Array.isArray(hydrated.profiles)) setStore(hydrated);
    });
    const onSync = (ev: Event) => {
      const detail = (ev as CustomEvent<ScheduleStoreState>).detail;
      if (detail && Array.isArray(detail.profiles)) setStore(detail);
      else setStore(loadScheduleStore());
    };
    window.addEventListener(SCHEDULE_STORE_EVENT, onSync);
    window.addEventListener('storage', onSync);
    return () => {
      active = false;
      window.removeEventListener(SCHEDULE_STORE_EVENT, onSync);
      window.removeEventListener('storage', onSync);
    };
  }, []);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    try { localStorage.setItem('west_active_timezones_v1', JSON.stringify(activeTzIds)); } catch {}
  }, [activeTzIds]);

  const activeProfile: ScheduleProfile = useMemo(() => {
    return store.profiles.find(p => p.id === store.activeProfileId) || store.profiles[0] || {
      id: 'default',
      name: 'Horario Principal',
      startHour: 6,
      endHour: 22,
      blocks: [],
    };
  }, [store]);

  const todayIdx = useMemo(() => {
    const d = now.getDay();
    return d === 0 ? 6 : d - 1; // 0 = Lunes .. 6 = Domingo
  }, [now]);

  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  // Temporalidades: Anterior (Past), En Curso (Now — siempre al centro), Siguiente (Next)
  const temporalState = useMemo(() => {
    const todayBlocks = [...(activeProfile.blocks || [])]
      .filter(b => b.day === todayIdx)
      .sort((a, b) => parseMinutes(a.startTime) - parseMinutes(b.startTime));

    let prevBlock: ScheduleBlock | null = null;
    let currentBlock: ScheduleBlock | null = null;
    let nextBlock: ScheduleBlock | null = null;

    for (const blk of todayBlocks) {
      const s = parseMinutes(blk.startTime);
      const e = parseMinutes(blk.endTime);
      if (nowMinutes >= s && nowMinutes < e) {
        currentBlock = blk;
      } else if (e <= nowMinutes) {
        prevBlock = blk;
      } else if (s > nowMinutes && !nextBlock) {
        nextBlock = blk;
      }
    }

    const progressPct = currentBlock
      ? Math.min(100, Math.max(0, Math.round(((nowMinutes - parseMinutes(currentBlock.startTime)) / Math.max(1, parseMinutes(currentBlock.endTime) - parseMinutes(currentBlock.startTime))) * 100)))
      : 0;

    const remainingMins = currentBlock
      ? Math.max(0, parseMinutes(currentBlock.endTime) - nowMinutes)
      : nextBlock
      ? Math.max(0, parseMinutes(nextBlock.startTime) - nowMinutes)
      : 0;

    return { todayBlocks, prevBlock, currentBlock, nextBlock, progressPct, remainingMins };
  }, [activeProfile.blocks, todayIdx, nowMinutes]);

  const matchCourse = (title: string) => {
    const clean = (title || '').toLowerCase().trim();
    return courses.find(c => c.name.toLowerCase().includes(clean) || clean.includes(c.name.toLowerCase()));
  };

  const handleAddQuickBlock = () => {
    const title = newBlockTitle.trim();
    if (!title) { toast.error('Escribe el nombre de la clase o bloque'); return; }
    const matched = matchCourse(title);
    const blk: ScheduleBlock = {
      id: 'blk-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      title,
      day: newBlockDay,
      startTime: newBlockStart,
      endTime: newBlockEnd,
      color: matched?.color || '#3b82f6',
      room: newBlockRoom.trim() || undefined,
      courseId: matched?.id,
    };
    const nextStore = {
      ...store,
      profiles: store.profiles.map(p => p.id === activeProfile.id ? { ...p, blocks: [...p.blocks, blk] } : p),
    };
    setStore(nextStore);
    saveScheduleStore(nextStore);
    window.dispatchEvent(new Event('apheka:schedule-updated'));
    setNewBlockTitle('');
    setNewBlockRoom('');
    toast.success('Bloque añadido al horario');
  };

  const handleDeleteBlock = (blockId: string) => {
    const nextStore = {
      ...store,
      profiles: store.profiles.map(p =>
        p.id === activeProfile.id ? { ...p, blocks: p.blocks.filter(b => b.id !== blockId) } : p
      ),
    };
    setStore(nextStore);
    saveScheduleStore(nextStore);
    window.dispatchEvent(new Event('apheka:schedule-updated'));
    toast.success('Bloque eliminado del horario');
  };

  const handleImportFromPhotoSchedule = () => {
    const dayMap: Record<string, number> = {
      lunes: 0, martes: 1, miercoles: 2, miércoles: 2, jueves: 3, viernes: 4, sabado: 5, sábado: 5, domingo: 6,
    };
    const lines = parsedTextDraft.split('\n').map(l => l.trim()).filter(Boolean);
    const imported: ScheduleBlock[] = [];
    const palette = ['#3b82f6', '#8b5cf6', '#10b981', '#f59e0b', '#ec4899', '#06b6d4'];

    lines.forEach((line, idx) => {
      const m = line.match(/^(lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)\s+(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})\s+(.+)$/i);
      if (m) {
        const day = dayMap[m[1].toLowerCase()] ?? 0;
        const startTime = m[2].padStart(5, '0');
        const endTime = m[3].padStart(5, '0');
        const parts = m[4].split('·').map(s => s.trim());
        const title = parts[0] || 'Clase';
        const room = parts[1];
        const matched = matchCourse(title);
        imported.push({
          id: 'ocr-' + Date.now() + '-' + idx,
          title,
          day,
          startTime,
          endTime,
          room,
          color: matched?.color || palette[idx % palette.length],
          courseId: matched?.id,
        });
      }
    });

    if (imported.length === 0) {
      toast.error('Usa el formato: Lunes 08:00-10:00 Asignatura · Aula');
      return;
    }

    const nextStore = {
      ...store,
      profiles: store.profiles.map(p => p.id === activeProfile.id ? { ...p, blocks: [...p.blocks, ...imported] } : p),
    };
    setStore(nextStore);
    saveScheduleStore(nextStore);
    window.dispatchEvent(new Event('apheka:schedule-updated'));
    setPhotoScanOpen(false);
    toast.success(`${imported.length} clases vinculadas a tu horario y asignaturas`);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? 12 : 16 }}>
      {/* Tri-Temporal Carousel (Anterior | EN CURSO al centro | Siguiente) */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: compact ? '1fr' : 'repeat(auto-fit, minmax(220px, 1fr))',
        gap: 10,
      }}>
        {/* 1. ANTERIOR */}
        {!compact && (
          <div style={{
            padding: '14px 16px',
            borderRadius: 11,
            border: '1px solid var(--border-subtle)',
            background: 'var(--bg-base)',
            opacity: 0.78,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: 8,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-tertiary)' }}>
                Anterior
              </span>
              <span style={{ fontSize: 10.5, fontFamily: 'var(--font-mono)', color: 'var(--text-tertiary)' }}>
                {temporalState.prevBlock ? `${temporalState.prevBlock.startTime} – ${temporalState.prevBlock.endTime}` : '—'}
              </span>
            </div>
            {temporalState.prevBlock ? (
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: temporalState.prevBlock.color }} />
                  <span style={{ fontSize: 13.5, fontWeight: 650, color: 'var(--text-primary)' }}>{temporalState.prevBlock.title}</span>
                </div>
                {temporalState.prevBlock.room && (
                  <div style={{ fontSize: 11, color: 'var(--text-tertiary)', marginTop: 2, paddingLeft: 15 }}>
                    {temporalState.prevBlock.room}
                  </div>
                )}
              </div>
            ) : (
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Sin bloques previos hoy</div>
            )}
          </div>
        )}

        {/* 2. AHORA / EN CURSO (Siempre al centro, realzado) */}
        <div style={{
          padding: '15px 18px',
          borderRadius: 12,
          border: `1px solid ${temporalState.currentBlock ? `color-mix(in srgb, ${temporalState.currentBlock.color} 45%, var(--border-default))` : 'var(--border-default)'}`,
          background: 'var(--bg-surface)',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          gap: 10,
          position: 'relative',
          overflow: 'hidden',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span style={{
              display: 'inline-flex', alignItems: 'center', gap: 6,
              fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em',
              padding: '2px 8px', borderRadius: 5,
              background: temporalState.currentBlock ? `${temporalState.currentBlock.color}22` : 'var(--accent-soft)',
              color: temporalState.currentBlock ? temporalState.currentBlock.color : 'var(--accent)',
            }}>
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'currentColor' }} />
              {temporalState.currentBlock ? 'En curso ahora' : `${DAY_LABELS_FULL[todayIdx]} · Libre`}
            </span>
            <span style={{ fontSize: 11, fontFamily: 'var(--font-mono)', fontWeight: 600, color: 'var(--text-secondary)' }}>
              {fmtClock(`${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`, settings?.timeFormat)}
            </span>
          </div>

          {temporalState.currentBlock ? (
            <>
              <div>
                <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', letterSpacing: '-0.02em' }}>
                  {temporalState.currentBlock.title}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                  {fmtClock(temporalState.currentBlock.startTime, settings?.timeFormat)} – {fmtClock(temporalState.currentBlock.endTime, settings?.timeFormat)}
                  {temporalState.currentBlock.room ? ` · ${temporalState.currentBlock.room}` : ''}
                  {` · Restan ${formatRemaining(temporalState.remainingMins)}`}
                </div>
              </div>
              <div style={{ width: '100%', height: 4, borderRadius: 99, background: 'var(--bg-deep)', overflow: 'hidden' }}>
                <div style={{ width: `${temporalState.progressPct}%`, height: '100%', background: temporalState.currentBlock.color, transition: 'width 300ms ease' }} />
              </div>
            </>
          ) : (
            <div>
              <div style={{ fontSize: 14, fontWeight: 650, color: 'var(--text-primary)' }}>
                {temporalState.nextBlock
                  ? `Próxima clase en ${formatRemaining(temporalState.remainingMins)}`
                  : 'Sin clases activas en este momento'}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-tertiary)', marginTop: 2 }}>
                {temporalState.todayBlocks.length > 0
                  ? `${temporalState.todayBlocks.length} bloque(s) programados hoy`
                  : 'Añade bloques o lee tu horario desde una imagen'}
              </div>
            </div>
          )}
        </div>

        {/* 3. SIGUIENTE */}
        <div style={{
          padding: '14px 16px',
          borderRadius: 11,
          border: '1px solid var(--border-subtle)',
          background: 'var(--bg-base)',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          gap: 8,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-tertiary)' }}>
              Siguiente
            </span>
            <span style={{ fontSize: 10.5, fontFamily: 'var(--font-mono)', color: 'var(--text-tertiary)' }}>
              {temporalState.nextBlock ? `${fmtClock(temporalState.nextBlock.startTime, settings?.timeFormat)} – ${fmtClock(temporalState.nextBlock.endTime, settings?.timeFormat)}` : '—'}
            </span>
          </div>
          {temporalState.nextBlock ? (
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: temporalState.nextBlock.color }} />
                <span style={{ fontSize: 13.5, fontWeight: 650, color: 'var(--text-primary)' }}>{temporalState.nextBlock.title}</span>
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-tertiary)', marginTop: 2, paddingLeft: 15 }}>
                {temporalState.nextBlock.room ? `${temporalState.nextBlock.room} · ` : ''}
                Empezará en {formatRemaining(Math.max(0, parseMinutes(temporalState.nextBlock.startTime) - nowMinutes))}
              </div>
            </div>
          ) : (
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Jornada libre después</div>
          )}
        </div>
      </div>

      {/* World Timezones Strip (Zonas Horarias en Vivo) */}
      <div style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 8,
        padding: '10px 12px',
        borderRadius: 10,
        border: '1px solid var(--border-subtle)',
        background: 'var(--bg-base)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, paddingRight: 8, borderRight: '1px solid var(--border-subtle)', flexShrink: 0 }}>
          <Globe size={13} style={{ color: 'var(--accent)' }} />
          <span style={{ fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-tertiary)' }}>
            Zonas Horarias
          </span>
        </div>
        {AVAILABLE_TIMEZONES.filter(t => activeTzIds.includes(t.id)).map(tz => {
          let formatted = '--:--';
          try {
            formatted = new Intl.DateTimeFormat('es-PE', {
              timeZone: tz.tz,
              hour: '2-digit',
              minute: '2-digit',
              hour12: settings?.timeFormat === '12h',
            }).format(now);
          } catch {}
          return (
            <div
              key={tz.id}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                padding: '4px 10px',
                borderRadius: 7,
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-subtle)',
                flexShrink: 0,
              }}
            >
              <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>{tz.city}</span>
              <span style={{ fontSize: 12, fontWeight: 700, fontFamily: 'var(--font-mono)', color: 'var(--text-primary)' }}>{formatted}</span>
              <span style={{ fontSize: 9.5, color: 'var(--text-tertiary)' }}>{tz.label.split('·')[0]}</span>
            </div>
          );
        })}

        {!compact && (
          <div style={{ marginLeft: 'auto' }}>
            <WestSelect
              ariaLabel="Añadir zona horaria"
              compact
              value=""
              placeholder="+ Zona horaria"
              onChange={id => {
                if (!id) return;
                setActiveTzIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
              }}
              options={AVAILABLE_TIMEZONES.map(t => ({
                value: t.id,
                label: `${activeTzIds.includes(t.id) ? '✓ ' : '+ '}${t.city} (${t.label})`,
              }))}
              style={{ height: 26, minHeight: 26, minWidth: 132, fontSize: 11 }}
            />
          </div>
        )}
      </div>

      {/* Full Editor & Photo Schedule Importer (when not compact) */}
      {!compact && (
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
          gap: 12,
        }}>
          {/* Add block form */}
          <div style={{
            padding: 14,
            borderRadius: 11,
            border: '1px solid var(--border-subtle)',
            background: 'var(--bg-base)',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', color: 'var(--text-tertiary)' }}>
                Añadir bloque temporal
              </span>
              <button
                type="button"
                onClick={() => setPhotoScanOpen(prev => !prev)}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 5,
                  padding: '4px 10px', borderRadius: 6,
                  border: '1px solid var(--accent)',
                  background: 'var(--accent-soft)', color: 'var(--accent)',
                  fontSize: 11, fontWeight: 600, cursor: 'pointer',
                }}
              >
                <Camera size={12} /> Leer horario de una foto
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 110px', gap: 8 }}>
              <input
                type="text"
                value={newBlockTitle}
                onChange={e => setNewBlockTitle(e.target.value)}
                placeholder="Asignatura o actividad..."
                style={{ height: 32, padding: '0 10px', borderRadius: 7, border: '1px solid var(--border-default)', background: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: 12 }}
              />
              <input
                type="text"
                value={newBlockRoom}
                onChange={e => setNewBlockRoom(e.target.value)}
                placeholder="Aula / Sala"
                style={{ height: 32, padding: '0 10px', borderRadius: 7, border: '1px solid var(--border-default)', background: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: 12 }}
              />
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <WestSelect
                ariaLabel="Día del bloque"
                compact
                value={String(newBlockDay)}
                onChange={val => setNewBlockDay(Number(val))}
                options={DAY_LABELS_FULL.map((lbl, i) => ({ value: String(i), label: lbl }))}
                style={{ height: 32, minHeight: 32, minWidth: 112 }}
              />
              <WestTimePicker
                ariaLabel="Hora de inicio del bloque"
                compact
                value={newBlockStart}
                onChange={setNewBlockStart}
                style={{ height: 32, minHeight: 32 }}
              />
              <span style={{ color: 'var(--text-tertiary)', fontSize: 12 }}>a</span>
              <WestTimePicker
                ariaLabel="Hora de fin del bloque"
                compact
                value={newBlockEnd}
                onChange={setNewBlockEnd}
                style={{ height: 32, minHeight: 32 }}
              />
              <button
                type="button"
                onClick={handleAddQuickBlock}
                style={{
                  marginLeft: 'auto', height: 32, padding: '0 14px',
                  borderRadius: 'var(--action-radius)', border: 'none',
                  background: 'var(--accent)', color: '#fff',
                  fontSize: 12, fontWeight: 600, cursor: 'pointer',
                  display: 'inline-flex', alignItems: 'center', gap: 5,
                }}
              >
                <Plus size={13} /> Guardar
              </button>
            </div>
          </div>

          {/* Lector de horario por imagen */}
          {photoScanOpen && (
            <div style={{
              padding: 14,
              borderRadius: 11,
              border: '1px solid color-mix(in srgb, var(--accent) 40%, var(--border-default))',
              background: 'var(--bg-base)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Sparkles size={13} style={{ color: 'var(--accent)' }} />
                  Horario leído de imagen · Emparejamiento con Cursos
                </span>
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  style={{ padding: '4px 9px', borderRadius: 6, border: '1px solid var(--border-default)', background: 'var(--bg-surface)', color: 'var(--text-secondary)', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}
                >
                  Subir captura
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={e => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const reader = new FileReader();
                    reader.onload = ev => {
                      setPhotoPreview(ev.target?.result as string);
                      toast.success('Imagen de horario cargada · revisa las filas detectadas');
                    };
                    reader.readAsDataURL(f);
                  }}
                />
              </div>
              {photoPreview && (
                <img src={photoPreview} alt="Horario" style={{ maxHeight: 90, objectFit: 'contain', borderRadius: 6, border: '1px solid var(--border-subtle)' }} />
              )}
              <textarea
                rows={4}
                value={parsedTextDraft}
                onChange={e => setParsedTextDraft(e.target.value)}
                style={{
                  width: '100%', padding: 8, borderRadius: 7,
                  border: '1px solid var(--border-default)', background: 'var(--bg-surface)',
                  color: 'var(--text-primary)', fontSize: 11.5, fontFamily: 'var(--font-mono)',
                  resize: 'vertical',
                }}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button
                  type="button"
                  onClick={() => setPhotoScanOpen(false)}
                  style={{ height: 30, padding: '0 10px', borderRadius: 6, border: '1px solid var(--border-subtle)', background: 'transparent', color: 'var(--text-secondary)', fontSize: 11.5, cursor: 'pointer' }}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleImportFromPhotoSchedule}
                  style={{ height: 30, padding: '0 12px', borderRadius: 6, border: 'none', background: 'var(--accent)', color: '#fff', fontSize: 11.5, fontWeight: 600, cursor: 'pointer' }}
                >
                  Vincular clases al horario
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Active Schedule Blocks Management (when not compact) */}
      {!compact && activeProfile.blocks.length > 0 && (
        <div style={{
          padding: 14,
          borderRadius: 11,
          border: '1px solid var(--border-subtle)',
          background: 'var(--bg-base)',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', color: 'var(--text-tertiary)' }}>
              Bloques programados ({activeProfile.blocks.length})
            </span>
            <span style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>
              {activeProfile.name}
            </span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 7 }}>
            {[...activeProfile.blocks]
              .sort((a, b) => (a.day - b.day) || (parseMinutes(a.startTime) - parseMinutes(b.startTime)))
              .map(blk => (
                <div
                  key={blk.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '7px 10px',
                    borderRadius: 8,
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-surface)',
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ width: 7, height: 7, borderRadius: '50%', background: blk.color, flexShrink: 0 }} />
                      <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {blk.title}
                      </span>
                    </div>
                    <div style={{ fontSize: 10.5, fontFamily: 'var(--font-mono)', color: 'var(--text-tertiary)', marginTop: 2, paddingLeft: 13 }}>
                      {DAY_LABELS_FULL[blk.day]?.slice(0, 3)} · {blk.startTime}–{blk.endTime}{blk.room ? ` · ${blk.room}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteBlock(blk.id)}
                    title="Eliminar bloque"
                    aria-label={`Eliminar ${blk.title}`}
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: 6,
                      border: 'none',
                      background: 'transparent',
                      color: 'var(--text-tertiary)',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <Trash2 size={12.5} />
                  </button>
                </div>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── 2. CONEXIONES REALES (Bóveda Local · Google Sync · Puente MCP · Verificador SHA-256) ───
export function FrameWireConnectionsPlugin() {
  const { notes, tasks, courses, tracks, googleConnected, calendarSyncEnabled, lastCalendarSync, persistWorkspace } = useAppSlice(['notes', 'tasks', 'courses', 'tracks', 'googleConnected', 'calendarSyncEnabled', 'lastCalendarSync', 'persistWorkspace']);
  const [mcpBridgeActive, setMcpBridgeActive] = useState<boolean>(() => {
    try { return localStorage.getItem('west_mcp_bridge_enabled') === '1'; } catch { return false; }
  });
  const [persistingNow, setPersistingNow] = useState(false);
  const [shaFileName, setShaFileName] = useState<string>('');
  const [computedSha, setComputedSha] = useState<string>('');
  const [expectedSha, setExpectedSha] = useState<string>('');
  const [hashingFile, setHashingFile] = useState(false);
  const [graphMonochrome, setGraphMonochrome] = useState(false);
  const [selectedGraphNode, setSelectedGraphNode] = useState<string>('vault');
  const shaFileInputRef = useRef<HTMLInputElement>(null);

  const handlePersistVault = async () => {
    setPersistingNow(true);
    try {
      await persistWorkspace();
      toast.success('Bóveda local guardada y verificada en SQLite + IndexedDB');
    } catch {
      toast.error('No se pudo confirmar la escritura en disco');
    } finally {
      setPersistingNow(false);
    }
  };

  const handleHashFile = async (file: File | undefined) => {
    if (!file) return;
    setShaFileName(file.name);
    setHashingFile(true);
    try {
      const buf = await file.arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', buf);
      const hex = Array.from(new Uint8Array(digest))
        .map(b => b.toString(16).padStart(2, '0'))
        .join('');
      setComputedSha(hex);
    } catch {
      setComputedSha('');
      toast.error('No se pudo verificar la integridad del archivo en este navegador');
    } finally {
      setHashingFile(false);
    }
  };

  const shaComparison = useMemo(() => {
    const exp = expectedSha.trim().toLowerCase();
    const got = computedSha.trim().toLowerCase();
    if (!got) return 'idle';
    if (!exp) return 'computed';
    return got === exp ? 'match' : 'mismatch';
  }, [computedSha, expectedSha]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Top Status Grid */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(235px, 1fr))',
        gap: 12,
      }}>
        {/* 01 / Local Vault Card */}
        <div style={{
          padding: 16,
          borderRadius: 10,
          border: '1px solid var(--border-default)',
          background: 'var(--bg-base)',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 10.5, fontWeight: 700, fontFamily: 'var(--font-mono)', color: 'var(--accent)', letterSpacing: '0.08em' }}>
              01 / BÓVEDA LOCAL
            </span>
            <span style={{ fontSize: 10.5, padding: '2px 7px', borderRadius: 4, background: 'rgba(16,185,129,0.12)', color: '#10b981', fontWeight: 600 }}>
              SQLite + IDB Activo
            </span>
          </div>
          <div style={{ fontSize: 14.5, fontWeight: 650, color: 'var(--text-primary)' }}>
            Primero en tu equipo
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            {notes.filter(n => !n.deletedAt).length} notas · {tasks.length} tareas · {courses.length} asignaturas · {tracks.length} pistas locales.
          </div>
          <button
            type="button"
            onClick={() => void handlePersistVault()}
            disabled={persistingNow}
            style={{
              marginTop: 'auto', height: 31, padding: '0 12px',
              borderRadius: 'var(--action-radius)', border: '1px solid var(--border-default)',
              background: 'var(--bg-surface)', color: 'var(--text-primary)',
              fontSize: 11.5, fontWeight: 600, cursor: 'pointer',
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
            }}
          >
            <RefreshCw size={12} className={persistingNow ? 'spin' : ''} />
            {persistingNow ? 'Guardando bóveda...' : 'Guardar bóveda ahora'}
          </button>
        </div>

        {/* 02 / Real Google Sync Card */}
        <div style={{
          padding: 16,
          borderRadius: 10,
          border: '1px solid var(--border-default)',
          background: 'var(--bg-base)',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 10.5, fontWeight: 700, fontFamily: 'var(--font-mono)', color: 'var(--accent)', letterSpacing: '0.08em' }}>
              02 / GOOGLE SYNC
            </span>
            <code style={{ fontSize: 10, padding: '2px 6px', borderRadius: 4, background: 'var(--bg-surface)', color: 'var(--text-secondary)' }}>
              drive.file
            </code>
          </div>
          <div style={{ fontSize: 14.5, fontWeight: 650, color: 'var(--text-primary)' }}>
            {googleConnected ? 'Cuenta Google conectada' : 'Sin cuenta vinculada'}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            {googleConnected
              ? `Sincronización de calendario ${calendarSyncEnabled ? 'activa' : 'en pausa'}${lastCalendarSync ? ` · Última: ${new Date(lastCalendarSync).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}.`
              : 'Conecta tu cuenta de Google en Ajustes → Cuenta para respaldar archivos en drive.file y sincronizar calendario.'}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto', paddingTop: 4 }}>
            <span style={{ fontSize: 11.5, fontWeight: 600, color: googleConnected ? '#10b981' : 'var(--text-tertiary)' }}>
              {googleConnected ? '● Sesión OAuth activa' : '○ Desconectado'}
            </span>
          </div>
        </div>

        {/* 03 / West MCP Bridge */}
        <div style={{
          padding: 16,
          borderRadius: 10,
          border: '1px solid var(--border-default)',
          background: 'var(--bg-base)',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 10.5, fontWeight: 700, fontFamily: 'var(--font-mono)', color: 'var(--accent)', letterSpacing: '0.08em' }}>
              03 / PUENTE MCP
            </span>
            <span style={{ fontSize: 10.5, padding: '2px 7px', borderRadius: 4, background: mcpBridgeActive ? 'var(--accent-soft)' : 'var(--bg-surface)', color: mcpBridgeActive ? 'var(--accent)' : 'var(--text-tertiary)', fontWeight: 600 }}>
              {mcpBridgeActive ? 'Habilitado' : 'En espera'}
            </span>
          </div>
          <div style={{ fontSize: 14.5, fontWeight: 650, color: 'var(--text-primary)' }}>
            Herramientas locales para agentes
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
            Expone acciones seguras de West (`notes`, `tasks`, `courses`, `music`) para Charvis IA y clientes MCP autorizados.
          </div>
          <div style={{ display: 'flex', gap: 6, marginTop: 'auto' }}>
            <button
              type="button"
              onClick={() => {
                const next = !mcpBridgeActive;
                setMcpBridgeActive(next);
                try { localStorage.setItem('west_mcp_bridge_enabled', next ? '1' : '0'); } catch {}
                toast.success(next ? 'Puente MCP local habilitado' : 'Puente MCP local desactivado');
              }}
              style={{
                flex: 1, height: 30, borderRadius: 6, border: '1px solid var(--border-default)',
                background: mcpBridgeActive ? 'var(--bg-surface)' : 'var(--accent)',
                color: mcpBridgeActive ? 'var(--text-primary)' : '#fff',
                fontSize: 11.5, fontWeight: 600, cursor: 'pointer',
              }}
            >
              {mcpBridgeActive ? 'Desactivar puente' : 'Habilitar puente'}
            </button>
          </div>
        </div>
      </div>

      {/* Verificador de integridad local (sin exponer hashes técnicos) */}
      <div style={{
        padding: 14,
        borderRadius: 10,
        border: '1px solid var(--border-subtle)',
        background: 'var(--bg-base)',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <span style={{ fontSize: 12, fontWeight: 650, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 6 }}>
            <ShieldCheck size={14} style={{ color: '#10b981' }} />
            Comprobación local de integridad de respaldo
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <input
              ref={shaFileInputRef}
              type="file"
              style={{ display: 'none' }}
              onChange={e => { void handleHashFile(e.target.files?.[0]); }}
            />
            <button
              type="button"
              onClick={() => shaFileInputRef.current?.click()}
              className="btn-secondary"
              style={{ height: 28, padding: '0 10px', fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 5 }}
            >
              <FileCheck size={12} /> {hashingFile ? 'Verificando...' : shaFileName ? shaFileName : 'Seleccionar respaldo'}
            </button>
          </div>
        </div>

        <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
          Comprueba automáticamente en tu equipo que un archivo de respaldo o paquete local esté completo y sin alteraciones, de forma transparente.
        </div>

        {shaComparison !== 'idle' && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <span style={{
              fontSize: 11.5, fontWeight: 600, padding: '4px 10px', borderRadius: 6,
              background: shaComparison === 'mismatch' ? 'rgba(239,68,68,0.14)' : 'rgba(16,185,129,0.14)',
              color: shaComparison === 'mismatch' ? '#ef4444' : '#10b981',
            }}>
              {shaComparison === 'match'
                ? '✓ Archivo verificado e íntegro'
                : shaComparison === 'mismatch'
                ? '✕ El archivo no coincide con la copia esperada'
                : `✓ Integridad comprobada (${shaFileName || 'archivo listo'})`}
            </span>
          </div>
        )}
      </div>

      {/* Interactive SVG Vault Graph */}
      <div style={{
        padding: 14,
        borderRadius: 10,
        border: '1px solid var(--border-subtle)',
        background: 'var(--bg-base)',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <span style={{ fontSize: 12, fontWeight: 650, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 6 }}>
            <Network size={14} style={{ color: 'var(--accent)' }} />
            Grafo de Bóveda y Red de Cursos
          </span>
          <button
            type="button"
            className="btn-secondary"
            style={{ height: 26, padding: '0 10px', fontSize: 11 }}
            onClick={() => setGraphMonochrome(prev => !prev)}
          >
            Estilo: {graphMonochrome ? 'Monocromo' : 'Color por curso'}
          </button>
        </div>

        {(() => {
          const activeNotes = notes.filter(n => !n.deletedAt);
          const visibleCourses = courses.slice(0, 6);
          const centerX = 240;
          const centerY = 105;
          const radius = 76;
          const nodes = [
            { id: 'vault', label: 'Bóveda West', x: centerX, y: centerY, color: 'var(--accent)', meta: `${activeNotes.length} apuntes · ${tasks.length} tareas · ${courses.length} cursos` },
            { id: 'notes', label: `Notas (${activeNotes.length})`, x: 74, y: 48, color: '#d4822a', meta: `${activeNotes.filter(n => n.isPinned).length} fijadas` },
            { id: 'tasks', label: `Tareas (${tasks.length})`, x: 74, y: 162, color: '#2ea043', meta: `${tasks.filter(t => t.status === 'completado').length} completadas` },
            { id: 'music', label: `Pistas (${tracks.length})`, x: 406, y: 162, color: '#c94a6a', meta: `${tracks.filter(t => t.isFavorite).length} favoritas` },
            ...visibleCourses.map((c, idx) => {
              const angle = (-Math.PI / 2) + (idx / Math.max(1, visibleCourses.length)) * Math.PI;
              const nx = Math.round(centerX + 55 + Math.cos(angle) * radius * 0.92);
              const ny = Math.round(centerY + Math.sin(angle) * radius * 0.85);
              const cNotes = activeNotes.filter(n => n.course === c.name).length;
              const cTasks = tasks.filter(t => t.course === c.name).length;
              return {
                id: `course-${c.id}`,
                label: c.name.slice(0, 14),
                x: nx,
                y: ny,
                color: c.color || '#5468d4',
                meta: `${cNotes} apuntes · ${cTasks} tareas · ${c.progress || 0}% progreso`,
              };
            }),
          ];
          const selected = nodes.find(n => n.id === selectedGraphNode) || nodes[0];
          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ borderRadius: 9, border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)', padding: 6 }}>
                <svg viewBox="0 0 480 210" style={{ width: '100%', maxHeight: 210, display: 'block' }}>
                  {nodes.slice(1).map(n => (
                    <line
                      key={`edge-${n.id}`}
                      x1={centerX}
                      y1={centerY}
                      x2={n.x}
                      y2={n.y}
                      stroke="var(--border-default)"
                      strokeWidth={selectedGraphNode === n.id ? 2 : 1.2}
                      strokeDasharray={n.id.startsWith('course-') ? undefined : '3 3'}
                    />
                  ))}
                  {nodes.map(n => {
                    const isCenter = n.id === 'vault';
                    const isSelected = selectedGraphNode === n.id;
                    const fillColor = graphMonochrome
                      ? (isSelected ? 'var(--text-primary)' : 'var(--text-secondary)')
                      : n.color;
                    return (
                      <g
                        key={n.id}
                        style={{ cursor: 'pointer' }}
                        onClick={() => setSelectedGraphNode(n.id)}
                      >
                        <circle
                          cx={n.x}
                          cy={n.y}
                          r={isCenter ? 15 : 9}
                          fill={fillColor}
                          stroke={isSelected ? 'var(--text-primary)' : 'var(--bg-base)'}
                          strokeWidth={isSelected ? 2.5 : 1.5}
                        />
                        <text
                          x={n.x}
                          y={n.y + (isCenter ? 27 : 20)}
                          textAnchor="middle"
                          fontSize="9.5"
                          fontFamily="var(--font-primary)"
                          fill={isSelected ? 'var(--text-primary)' : 'var(--text-secondary)'}
                          fontWeight={isSelected ? 600 : 480}
                        >
                          {n.label}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, fontSize: 11.5, color: 'var(--text-secondary)' }}>
                <span>
                  <strong style={{ color: 'var(--text-primary)' }}>{selected.label}</strong>: {selected.meta}
                </span>
                <span style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>
                  Haz clic en cualquier nodo para inspeccionar
                </span>
              </div>
            </div>
          );
        })()}
      </div>
    </div>
  );
}

// ─── 3. MÉTRICAS & CALIFICACIÓN 1-20 + INFORMES (HTML / WORD / PDF) ───
export function FrameMetricsAndReportsPlugin() {
  const { tasks, notes, courses, dailyStudyTime, weeklyStudyTime, settings } = useAppSelector(homeSnapshot, sameHomeSnapshot);
  const [focusScore, setFocusScore] = useState<number>(() => {
    try { return Number(localStorage.getItem('west_daily_focus_score_20') || localStorage.getItem('frame_daily_focus_score_20')) || 17; } catch { return 17; }
  });
  const [reportPeriod, setReportPeriod] = useState<'semanal' | 'mensual' | 'anual'>('semanal');
  const [showReportPreview, setShowReportPreview] = useState(false);

  const streak = useMemo(
    () => calculateStreak(weeklyStudyTime, settings?.dailyGoal ?? 240, settings?.dailyGoalHistory, settings?.initialDailyGoal),
    [weeklyStudyTime, settings?.dailyGoal, settings?.dailyGoalHistory, settings?.initialDailyGoal]
  );

  const stats = useMemo(() => {
    const completedTasks = tasks.filter(t => t.status === 'completado').length;
    const pendingTasks = tasks.filter(t => t.status !== 'completado').length;
    const totalWeekSeconds = Object.values(weeklyStudyTime || {}).reduce((acc, v) => acc + (Number(v) || 0), 0);
    const totalWeekHours = (totalWeekSeconds / 3600).toFixed(1);
    const todayMinutes = Math.floor((dailyStudyTime || 0) / 60);
    const goalMinutes = settings?.dailyGoal ?? 240;
    const goalRatio = Math.min(1, todayMinutes / Math.max(1, goalMinutes));
    const computedDayGrade = Math.min(20, Math.max(1, Math.round(focusScore * 0.65 + goalRatio * 20 * 0.35)));
    return { completedTasks, pendingTasks, totalWeekHours, todayMinutes, goalMinutes, computedDayGrade };
  }, [tasks, weeklyStudyTime, dailyStudyTime, settings?.dailyGoal, focusScore]);

  const buildReportHtml = (forWord = false) => `<!doctype html>
<html lang="es"${forWord ? ' xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"' : ''}>
<head><meta charset="utf-8"><title>Informe Académico ${reportPeriod.toUpperCase()} - West</title>
<style>body{font-family:Segoe UI,system-ui,-apple-system,sans-serif;padding:40px;color:#111;max-width:820px;margin:0 auto}h1{font-size:22px;margin-bottom:4px}p{color:#555;font-size:13px}.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:20px 0}.card{border:1px solid #ddd;border-radius:8px;padding:12px}.val{font-size:20px;font-weight:700}table{width:100%;border-collapse:collapse;margin-top:16px}th,td{border-bottom:1px solid #eee;padding:9px;text-align:left;font-size:13px}</style></head>
<body><h1>Informe de Rendimiento Académico (${reportPeriod.toUpperCase()})</h1>
<p>Estudiante: ${settings.userName || 'Estudiante'} · Fecha: ${new Date().toLocaleDateString('es-ES')} · Calificación vigesimal del día: <strong>${stats.computedDayGrade}/20</strong></p>
<div class="grid">
  <div class="card"><div>Enfoque (1-20)</div><div class="val">${focusScore}/20</div></div>
  <div class="card"><div>Hoy estudiado</div><div class="val">${stats.todayMinutes} min</div></div>
  <div class="card"><div>Acumulado</div><div class="val">${stats.totalWeekHours} h</div></div>
  <div class="card"><div>Tareas completadas</div><div class="val">${stats.completedTasks}</div></div>
</div>
<h3>Asignaturas activas (${courses.length})</h3>
<table><thead><tr><th>Asignatura</th><th>Progreso</th><th>Tareas</th></tr></thead><tbody>
${courses.map(c => `<tr><td>${c.name}</td><td>${c.progress || 0}%</td><td>${c.completedTasks || 0}/${c.totalTasks || 0}</td></tr>`).join('')}
</tbody></table></body></html>`;

  const handleExportReport = (formatType: 'html' | 'doc') => {
    const content = buildReportHtml(formatType === 'doc');
    void (async () => {
      const { saveTextWithDialog } = await import('../../lib/fileExport');
      const ok = await saveTextWithDialog(content, {
        defaultName: `Informe_${reportPeriod}_${new Date().toISOString().slice(0, 10)}.${formatType}`,
        filters: formatType === 'doc'
          ? [{ name: 'Documento Word (.doc)', extensions: ['doc'] }]
          : [{ name: 'HTML', extensions: ['html'] }],
        title: formatType === 'doc' ? 'Guardar informe en Word (.doc)' : 'Guardar informe HTML',
      });
      if (ok) toast.success(`Informe ${formatType.toUpperCase()} guardado`);
    })();
  };

  const handlePrintPdf = () => {
    try {
      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = 'none';
      document.body.appendChild(iframe);
      const doc = iframe.contentWindow?.document;
      if (!doc) {
        iframe.remove();
        toast.error('No se pudo preparar la impresión PDF');
        return;
      }
      doc.open();
      doc.write(buildReportHtml(false));
      doc.close();
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      window.setTimeout(() => iframe.remove(), 2500);
    } catch {
      toast.error('No se pudo abrir el diálogo de impresión');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(215px, 1fr))', gap: 10 }}>
        {/* Calificación 1 al 20 */}
        <div style={{ padding: 14, borderRadius: 11, border: '1px solid var(--border-default)', background: 'var(--bg-base)', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
            <span style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-tertiary)' }}>
              Enfoque del día (1–20)
            </span>
            <span style={{ fontSize: 18, fontWeight: 800, color: 'var(--accent)', fontFamily: 'var(--font-mono)' }}>
              {stats.computedDayGrade}/20
            </span>
          </div>
          <input
            type="range"
            min={1}
            max={20}
            value={focusScore}
            onChange={e => {
              const v = Number(e.target.value);
              setFocusScore(v);
              try { localStorage.setItem('west_daily_focus_score_20', String(v)); } catch {}
            }}
            style={{ width: '100%', accentColor: 'var(--accent)' }}
          />
          <div style={{ fontSize: 11, color: 'var(--text-tertiary)', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 4 }}>
            <span>Autoevaluación: {focusScore}/20</span>
            <span>Meta: {stats.todayMinutes}/{stats.goalMinutes}m</span>
          </div>
        </div>

        {/* Semana en datos */}
        <div style={{ padding: 14, borderRadius: 11, border: '1px solid var(--border-default)', background: 'var(--bg-base)', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
          <span style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-tertiary)' }}>
            Semana en datos
          </span>
          <div style={{ fontSize: 22, fontWeight: 750, color: 'var(--text-primary)', fontFamily: 'var(--font-mono)' }}>
            {stats.totalWeekHours} h
          </div>
          <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
            Racha activa: {streak} día(s) · {notes.filter(n => !n.deletedAt).length} apuntes
          </span>
        </div>

        {/* Avance real de entregas */}
        <div style={{ padding: 14, borderRadius: 11, border: '1px solid var(--border-default)', background: 'var(--bg-base)', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
          <span style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-tertiary)' }}>
            Tareas con avance real
          </span>
          <div style={{ fontSize: 22, fontWeight: 750, color: '#10b981', fontFamily: 'var(--font-mono)' }}>
            {stats.completedTasks} / {stats.completedTasks + stats.pendingTasks}
          </div>
          <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
            {stats.pendingTasks} entregas pendientes
          </span>
        </div>

        {/* Informes listos para entregar */}
        <div style={{ padding: 14, borderRadius: 11, border: '1px solid var(--border-default)', background: 'var(--bg-base)', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
            <span style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-tertiary)' }}>
              Informes Académicos
            </span>
            <WestSelect
              ariaLabel="Periodo de informe"
              compact
              value={reportPeriod}
              onChange={val => setReportPeriod(val as any)}
              options={[
                { value: 'semanal', label: 'Semanal' },
                { value: 'mensual', label: 'Mensual' },
                { value: 'anual', label: 'Anual' },
              ]}
              style={{ height: 26, minHeight: 26, minWidth: 96, fontSize: 11 }}
            />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            <button
              type="button"
              onClick={() => setShowReportPreview(prev => !prev)}
              style={{ height: 28, borderRadius: 6, border: '1px solid var(--border-default)', background: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}
            >
              {showReportPreview ? 'Ocultar vista' : 'Vista previa'}
            </button>
            <button
              type="button"
              onClick={handlePrintPdf}
              style={{ height: 28, borderRadius: 6, border: '1px solid var(--border-default)', background: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: 11, fontWeight: 600, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}
            >
              <Printer size={11.5} /> PDF
            </button>
            <button
              type="button"
              onClick={() => handleExportReport('doc')}
              style={{ height: 28, borderRadius: 6, border: '1px solid var(--border-default)', background: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: 11, fontWeight: 600, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}
            >
              <FileText size={11.5} /> Word
            </button>
            <button
              type="button"
              onClick={() => handleExportReport('html')}
              style={{ height: 28, borderRadius: 6, border: 'none', background: 'var(--accent)', color: '#fff', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}
            >
              HTML
            </button>
          </div>
        </div>
      </div>

      {showReportPreview && (
        <div style={{
          padding: 16,
          borderRadius: 11,
          border: '1px solid var(--border-default)',
          background: 'var(--bg-base)',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)' }}>
              Vista previa de Informe ({reportPeriod.toUpperCase()}) — {settings.userName || 'Estudiante'}
            </span>
            <span style={{ fontSize: 11, color: 'var(--text-tertiary)', fontFamily: 'var(--font-mono)' }}>
              Calificación global: {stats.computedDayGrade}/20
            </span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 8 }}>
            {courses.map(c => (
              <div key={c.id} style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.name}</span>
                <span style={{ fontSize: 11, fontFamily: 'var(--font-mono)', color: c.color, fontWeight: 700 }}>{c.progress || 0}%</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── 4. ANILLOS DE HÁBITOS POR MOMENTOS DEL DÍA (MAÑANA / TARDE / NOCHE) ───
type HabitPhase = 'morning' | 'afternoon' | 'evening';
const HABIT_PHASES: { id: HabitPhase; label: string; color: string }[] = [
  { id: 'morning', label: 'Mañana', color: '#f59e0b' },
  { id: 'afternoon', label: 'Tarde', color: '#3b82f6' },
  { id: 'evening', label: 'Noche', color: '#8b5cf6' },
];

export function FrameHabitRingsPlugin() {
  const { habits, addHabit, updateHabit } = useAppSlice(['habits', 'addHabit', 'updateHabit']);
  const { getPluginConfig } = usePluginsStore();
  const cfg = getPluginConfig('plugin_habitos_anillos');
  const showWeeklyStrip = cfg.showWeeklyStrip !== false;

  const [phaseMap, setPhaseMap] = useState<Record<string, HabitPhase>>(() => {
    try {
      const raw = localStorage.getItem('west_habit_phases_v1');
      return raw ? JSON.parse(raw) : {};
    } catch { return {}; }
  });
  const [newHabitName, setNewHabitName] = useState('');
  const [newHabitPhase, setNewHabitPhase] = useState<HabitPhase>('morning');

  const todayIso = new Date().toISOString().slice(0, 10);
  const activeHabits = useMemo(() => habits.filter(h => !h.isArchived), [habits]);

  const setPhaseFor = (habitId: string, phase: HabitPhase) => {
    setPhaseMap(prev => {
      const next = { ...prev, [habitId]: phase };
      try { localStorage.setItem('west_habit_phases_v1', JSON.stringify(next)); } catch {}
      return next;
    });
  };

  const toggleToday = (habitId: string, currentDates: string[]) => {
    const done = currentDates.includes(todayIso);
    const nextDates = done ? currentDates.filter(d => d !== todayIso) : [...currentDates, todayIso];
    updateHabit(habitId, { completedOn: nextDates });
  };

  const handleCreateHabit = (e: React.FormEvent) => {
    e.preventDefault();
    const title = newHabitName.trim();
    if (!title) return;
    addHabit(title);
    setNewHabitName('');
    toast.success(`Hábito «${title}» añadido a ${HABIT_PHASES.find(p => p.id === newHabitPhase)?.label}`);
  };

  const last7Days = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date();
      d.setDate(d.getDate() - (6 - i));
      const iso = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('es-ES', { weekday: 'short' }).slice(0, 2);
      const completed = activeHabits.filter(h => h.completedOn.includes(iso)).length;
      const pct = activeHabits.length > 0 ? Math.round((completed / activeHabits.length) * 100) : 0;
      return { iso, label, pct };
    });
  }, [activeHabits]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Progress Rings Header */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: 10 }}>
        {HABIT_PHASES.map((phase, idx) => {
          const items = activeHabits.filter((h, hi) => (phaseMap[h.id] || HABIT_PHASES[hi % 3].id) === phase.id);
          const done = items.filter(h => h.completedOn.includes(todayIso)).length;
          const pct = items.length > 0 ? Math.round((done / items.length) * 100) : 0;
          const r = 24;
          const circ = 2 * Math.PI * r;
          const offset = circ - (pct / 100) * circ;
          return (
            <div key={phase.id} style={{ padding: 14, borderRadius: 11, border: '1px solid var(--border-default)', background: 'var(--bg-base)', display: 'flex', alignItems: 'center', gap: 12 }}>
              <div style={{ position: 'relative', width: 58, height: 58, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <svg width="58" height="58" viewBox="0 0 58 58">
                  <circle cx="29" cy="29" r={r} fill="none" stroke="var(--border-subtle)" strokeWidth="5" />
                  <circle
                    cx="29"
                    cy="29"
                    r={r}
                    fill="none"
                    stroke={phase.color}
                    strokeWidth="5"
                    strokeLinecap="round"
                    strokeDasharray={circ}
                    strokeDashoffset={offset}
                    transform="rotate(-90 29 29)"
                  />
                </svg>
                <span style={{ position: 'absolute', fontSize: 11, fontWeight: 700, fontFamily: 'var(--font-mono)', color: 'var(--text-primary)' }}>
                  {pct}%
                </span>
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 620, color: 'var(--text-primary)' }}>{phase.label}</div>
                <div style={{ fontSize: 11.5, color: 'var(--text-tertiary)', marginTop: 2 }}>
                  {done} de {items.length} hoy
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Add quick habit */}
      <form onSubmit={handleCreateHabit} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input
          type="text"
          value={newHabitName}
          onChange={e => setNewHabitName(e.target.value)}
          placeholder="Nuevo hábito diario (ej. Leer 20 págs)..."
          style={{ flex: '1 1 220px', height: 34, padding: '0 11px', fontSize: 12.5 }}
        />
        <WestSelect
          ariaLabel="Momento del hábito"
          value={newHabitPhase}
          onChange={val => setNewHabitPhase(val as HabitPhase)}
          options={HABIT_PHASES.map(p => ({ value: p.id, label: p.label, color: p.color }))}
          style={{ height: 34, minWidth: 116 }}
        />
        <button type="submit" className="btn-primary" style={{ height: 34, padding: '0 14px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <Plus size={13} /> Añadir
        </button>
      </form>

      {/* Habits list by phase */}
      {activeHabits.length === 0 ? (
        <div style={{ padding: 18, borderRadius: 10, border: '1px solid var(--border-subtle)', background: 'var(--bg-base)', fontSize: 12.5, color: 'var(--text-tertiary)', textAlign: 'center' }}>
          Aún no tienes hábitos activos. Crea uno arriba para comenzar tus anillos diarios.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
          {activeHabits.map((h, idx) => {
            const done = h.completedOn.includes(todayIso);
            const curPhase = phaseMap[h.id] || HABIT_PHASES[idx % 3].id;
            return (
              <div key={h.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '9px 12px', borderRadius: 9, border: '1px solid var(--border-subtle)', background: 'var(--bg-base)' }}>
                <button
                  type="button"
                  onClick={() => toggleToday(h.id, h.completedOn)}
                  style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0, border: 'none', background: 'transparent', textAlign: 'left', cursor: 'pointer', padding: 0, color: 'var(--text-primary)' }}
                >
                  <span style={{
                    width: 18, height: 18, borderRadius: '50%',
                    border: `1.5px solid ${done ? '#10b981' : 'var(--border-default)'}`,
                    background: done ? '#10b981' : 'transparent',
                    color: '#fff',
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                  }}>
                    {done && <Check size={11} strokeWidth={2.5} />}
                  </span>
                  <span style={{ fontSize: 13, fontWeight: 540, textDecoration: done ? 'line-through' : 'none', opacity: done ? 0.65 : 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {h.name}
                  </span>
                </button>
                <WestSelect
                  ariaLabel="Cambiar momento del hábito"
                  compact
                  value={curPhase}
                  onChange={val => setPhaseFor(h.id, val as HabitPhase)}
                  options={HABIT_PHASES.map(p => ({ value: p.id, label: p.label, color: p.color }))}
                  style={{ height: 26, minHeight: 26, minWidth: 96, fontSize: 11 }}
                />
              </div>
            );
          })}
        </div>
      )}

      {showWeeklyStrip && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 6, paddingTop: 6, borderTop: '1px solid var(--border-subtle)' }}>
          {last7Days.map(d => (
            <div key={d.iso} style={{ padding: '7px 4px', borderRadius: 8, border: '1px solid var(--border-subtle)', background: 'var(--bg-base)', textAlign: 'center' }}>
              <div style={{ fontSize: 10, color: 'var(--text-tertiary)', textTransform: 'uppercase' }}>{d.label}</div>
              <div style={{ fontSize: 12, fontWeight: 650, fontFamily: 'var(--font-mono)', color: d.pct >= 70 ? '#10b981' : 'var(--text-primary)', marginTop: 2 }}>
                {d.pct}%
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── 5. GRABADORA — ESTUDIO DE GRABACIÓN Y TRANSCRIPCIÓN SINCRONIZADA ───
export { GrabadoraStudio as FrameVoiceRecorderPlugin } from '../recorder/GrabadoraStudio';

// ─── 6. LETRAS SYNC (.LRC & AJUSTE DE DESFASE ±0.5S) ───
export function FrameLyricsSyncPlugin() {
  const { tracks, currentTrackId, updateTrack } = useAppSlice(['tracks', 'currentTrackId', 'updateTrack']);
  const { getPluginConfig } = usePluginsStore();
  const step = Math.max(0.1, Number(getPluginConfig('plugin_letras_sync').stepSeconds) || 0.5);

  const [selectedId, setSelectedId] = useState<string>(() => currentTrackId || tracks[0]?.id || '');
  const [lrcPreview, setLrcPreview] = useState<{ time: string; line: string }[]>([]);
  const lrcInputRef = useRef<HTMLInputElement>(null);

  const selectedTrack = tracks.find(t => t.id === selectedId) || tracks.find(t => t.id === currentTrackId) || tracks[0];
  const offset = Number(selectedTrack?.lyricsOffsetSeconds || 0);

  const adjustOffset = async (delta: number) => {
    if (!selectedTrack) return;
    const next = Math.max(-30, Math.min(30, Number((offset + delta).toFixed(2))));
    await updateTrack(selectedTrack.id, { lyricsOffsetSeconds: next }, true);
    toast.success(`Desfase ajustado a ${next > 0 ? `+${next}` : next} s`);
  };

  const resetOffset = async () => {
    if (!selectedTrack) return;
    await updateTrack(selectedTrack.id, { lyricsOffsetSeconds: 0 }, true);
    toast.success('Desfase restablecido a 0 s');
  };

  const handleImportLrc = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    const lines: { time: string; line: string }[] = [];
    for (const raw of text.split(/\r?\n/)) {
      const m = raw.match(/\[(\d{1,2}:\d{2}(?:\.\d{1,3})?)\]\s*(.*)/);
      if (m) {
        lines.push({ time: m[1], line: m[2] || '♪' });
      } else if (raw.trim() && !raw.startsWith('[')) {
        lines.push({ time: '--:--', line: raw.trim() });
      }
    }
    setLrcPreview(lines);
    toast.success(`${lines.length} versos cargados desde ${file.name}`);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ padding: 16, borderRadius: 11, border: '1px solid var(--border-default)', background: 'var(--bg-base)', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Music size={15} style={{ color: 'var(--accent)' }} />
            <span style={{ fontSize: 13.5, fontWeight: 620, color: 'var(--text-primary)' }}>
              Sincronización fina de letras
            </span>
          </div>
          <WestSelect
            ariaLabel="Canción para sincronizar letra"
            compact
            value={selectedTrack?.id || ''}
            onChange={setSelectedId}
            placeholder="Sin pistas en biblioteca"
            options={
              tracks.length === 0
                ? [{ value: '', label: 'Sin pistas en biblioteca', disabled: true }]
                : tracks.map(t => ({ value: t.id, label: `${t.title}${t.artist ? ` — ${t.artist}` : ''}` }))
            }
            style={{ height: 30, minHeight: 30, maxWidth: 280, minWidth: 190 }}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, padding: 12, borderRadius: 9, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
          <div>
            <div style={{ fontSize: 11, color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Desfase actual</div>
            <div style={{ fontSize: 22, fontWeight: 700, fontFamily: 'var(--font-mono)', color: 'var(--text-primary)', marginTop: 2 }}>
              {offset > 0 ? `+${offset.toFixed(1)} s` : `${offset.toFixed(1)} s`}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button type="button" className="btn-secondary" disabled={!selectedTrack} style={{ height: 32, padding: '0 12px', fontSize: 12, fontFamily: 'var(--font-mono)' }} onClick={() => void adjustOffset(-step)}>
              −{step} s
            </button>
            <button type="button" className="btn-secondary" disabled={!selectedTrack} style={{ height: 32, padding: '0 10px', fontSize: 12 }} onClick={() => void resetOffset()}>
              0.0 s
            </button>
            <button type="button" className="btn-primary" disabled={!selectedTrack} style={{ height: 32, padding: '0 12px', fontSize: 12, fontFamily: 'var(--font-mono)' }} onClick={() => void adjustOffset(step)}>
              +{step} s
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <span style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}>
            El desfase se aplica directamente al panel de letras del reproductor en Música.
          </span>
          <input ref={lrcInputRef} type="file" accept=".lrc,.txt" style={{ display: 'none' }} onChange={e => void handleImportLrc(e.target.files?.[0])} />
          <button type="button" className="btn-secondary" style={{ height: 30, padding: '0 11px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 }} onClick={() => lrcInputRef.current?.click()}>
            <Upload size={12.5} /> Importar archivo .lrc
          </button>
        </div>
      </div>

      {lrcPreview.length > 0 && (
        <div style={{ padding: 14, borderRadius: 11, border: '1px solid var(--border-subtle)', background: 'var(--bg-base)', maxHeight: 260, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 5 }}>
          {lrcPreview.map((row, idx) => (
            <div key={idx} style={{ display: 'flex', gap: 10, fontSize: 12.5 }}>
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--accent)', minWidth: 58 }}>[{row.time}]</span>
              <span style={{ color: 'var(--text-primary)' }}>{row.line}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── 7. ENTORNO DIGITAL (YOUTUBE / GMAIL / CLASSROOM / DRIVE / ENLACES) ───
interface CustomStudyLink {
  id: string;
  label: string;
  url: string;
}
const CUSTOM_LINKS_KEY = 'west_digital_ecosystem_links_v1';
const ECOSYSTEM_SHORTCUTS = [
  { id: 'yt', label: 'YouTube', desc: 'Clases grabadas y listas de estudio', url: 'https://www.youtube.com', tag: 'Video' },
  { id: 'gmail', label: 'Gmail', desc: 'Correo académico y avisos', url: 'https://mail.google.com', tag: 'Correo' },
  { id: 'classroom', label: 'Classroom', desc: 'Aulas, entregas y tablón', url: 'https://classroom.google.com', tag: 'Aula' },
  { id: 'drive', label: 'Google Drive', desc: 'Carpetas y archivos compartidos', url: 'https://drive.google.com', tag: 'Nube' },
  { id: 'docs', label: 'Google Docs', desc: 'Documentos colaborativos', url: 'https://docs.google.com', tag: 'Docs' },
  { id: 'calendar', label: 'Google Calendar', desc: 'Horarios y recordatorios', url: 'https://calendar.google.com', tag: 'Agenda' },
];

export function FrameDigitalEcosystemPlugin() {
  const { googleConnected } = useAppSlice(['googleConnected']);
  const [customLinks, setCustomLinks] = useState<CustomStudyLink[]>(() => {
    try {
      const raw = localStorage.getItem(CUSTOM_LINKS_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch { return []; }
  });
  const [label, setLabel] = useState('');
  const [url, setUrl] = useState('');

  const openExternal = async (targetUrl: string) => {
    try {
      const { openUrl } = await import('@tauri-apps/plugin-opener');
      await openUrl(targetUrl);
    } catch {
      window.open(targetUrl, '_blank', 'noopener,noreferrer');
    }
  };

  const addCustomLink = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanLabel = label.trim();
    const cleanUrl = url.trim().startsWith('http') ? url.trim() : url.trim() ? `https://${url.trim()}` : '';
    if (!cleanLabel || !cleanUrl) {
      toast.error('Ingresa un nombre y enlace válido');
      return;
    }
    const next = [...customLinks, { id: 'lnk-' + Date.now(), label: cleanLabel, url: cleanUrl }];
    setCustomLinks(next);
    try { localStorage.setItem(CUSTOM_LINKS_KEY, JSON.stringify(next)); } catch {}
    setLabel('');
    setUrl('');
  };

  const removeCustomLink = (id: string) => {
    const next = customLinks.filter(l => l.id !== id);
    setCustomLinks(next);
    try { localStorage.setItem(CUSTOM_LINKS_KEY, JSON.stringify(next)); } catch {}
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', borderRadius: 10, border: '1px solid var(--border-subtle)', background: 'var(--bg-base)' }}>
        <span style={{ fontSize: 12.5, fontWeight: 560, color: 'var(--text-primary)' }}>Accesos directos del entorno académico</span>
        <span style={{ fontSize: 11.5, fontWeight: 600, color: googleConnected ? '#10b981' : 'var(--text-tertiary)' }}>
          {googleConnected ? '● Cuenta Google vinculada' : '○ Sesión externa del navegador'}
        </span>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 10 }}>
        {ECOSYSTEM_SHORTCUTS.map(item => (
          <button
            key={item.id}
            type="button"
            onClick={() => void openExternal(item.url)}
            style={{
              padding: 14,
              borderRadius: 10,
              border: '1px solid var(--border-default)',
              background: 'var(--bg-base)',
              textAlign: 'left',
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
              <span style={{ fontSize: 13.5, fontWeight: 620, color: 'var(--text-primary)' }}>{item.label}</span>
              <ArrowUpRight size={13.5} style={{ color: 'var(--text-tertiary)' }} />
            </div>
            <span style={{ fontSize: 11.5, color: 'var(--text-tertiary)', lineHeight: 1.4 }}>{item.desc}</span>
          </button>
        ))}
      </div>

      <form onSubmit={addCustomLink} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', padding: 14, borderRadius: 10, border: '1px solid var(--border-subtle)', background: 'var(--bg-base)' }}>
        <input type="text" value={label} onChange={e => setLabel(e.target.value)} placeholder="Campus / Moodle / Portal..." style={{ flex: '1 1 160px', height: 32, padding: '0 10px', fontSize: 12 }} />
        <input type="text" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://..." style={{ flex: '2 1 220px', height: 32, padding: '0 10px', fontSize: 12 }} />
        <button type="submit" className="btn-secondary" style={{ height: 32, padding: '0 12px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <Plus size={12.5} /> Añadir enlace
        </button>
      </form>

      {customLinks.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {customLinks.map(l => (
            <div key={l.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 10px', borderRadius: 8, border: '1px solid var(--border-default)', background: 'var(--bg-base)' }}>
              <button type="button" onClick={() => void openExternal(l.url)} style={{ border: 'none', background: 'transparent', color: 'var(--text-primary)', fontSize: 12, fontWeight: 560, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4, padding: 0 }}>
                {l.label} <ExternalLink size={11} />
              </button>
              <button type="button" onClick={() => removeCustomLink(l.id)} style={{ border: 'none', background: 'transparent', color: 'var(--text-tertiary)', cursor: 'pointer', display: 'inline-flex', padding: 0 }} title="Quitar">
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── 8. BIBLIOTECA ACADÉMICA & CURRÍCULO (IB / CNEB / UNIVERSIDAD) ───
type CurriculumFilter = 'all' | 'IB' | 'CNEB' | 'Universidad';
const CURRICULUM_KEY = 'west_course_curriculum_v1';

export function FrameLibraryResourcesPlugin() {
  const { courses, notes } = useAppSlice(['courses', 'notes']);
  const { getPluginConfig } = usePluginsStore();
  const defaultFilter = (getPluginConfig('plugin_biblioteca_recursos').defaultCurriculum as CurriculumFilter) || 'all';

  const [filter, setFilter] = useState<CurriculumFilter>(defaultFilter);
  const [courseCurriculum, setCourseCurriculum] = useState<Record<string, Exclude<CurriculumFilter, 'all'>>>(() => {
    try {
      const raw = localStorage.getItem(CURRICULUM_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch { return {}; }
  });

  const setCourseTag = (courseId: string, val: Exclude<CurriculumFilter, 'all'>) => {
    setCourseCurriculum(prev => {
      const next = { ...prev, [courseId]: val };
      try { localStorage.setItem(CURRICULUM_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
  };

  const visibleCourses = useMemo(() => {
    return courses.filter(c => {
      if (filter === 'all') return true;
      return (courseCurriculum[c.id] || 'IB') === filter;
    });
  }, [courses, filter, courseCurriculum]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'inline-flex', gap: 4, padding: 3, borderRadius: 8, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
          {(['all', 'IB', 'CNEB', 'Universidad'] as const).map(f => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              style={{
                height: 26,
                padding: '0 10px',
                borderRadius: 6,
                border: filter === f ? '1px solid var(--border-default)' : '1px solid transparent',
                background: filter === f ? 'var(--bg-base)' : 'transparent',
                color: filter === f ? 'var(--text-primary)' : 'var(--text-tertiary)',
                fontSize: 11.5,
                fontWeight: filter === f ? 600 : 450,
                cursor: 'pointer',
              }}
            >
              {f === 'all' ? 'Todos' : f}
            </button>
          ))}
        </div>
        <span style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}>
          {visibleCourses.length} asignatura(s) · Biblioteca local unificada
        </span>
      </div>

      {visibleCourses.length === 0 ? (
        <div style={{ padding: 18, borderRadius: 10, border: '1px solid var(--border-subtle)', background: 'var(--bg-base)', fontSize: 12.5, color: 'var(--text-tertiary)', textAlign: 'center' }}>
          No hay asignaturas en esta categoría curricular.
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(245px, 1fr))', gap: 10 }}>
          {visibleCourses.map(course => {
            const tag = courseCurriculum[course.id] || 'IB';
            const resCount = course.resources?.length || 0;
            const noteCount = notes.filter(n => !n.deletedAt && n.course === course.name).length;
            const topicCount = course.studyTopics?.length || course.topics?.length || 0;
            return (
              <div key={course.id} style={{ padding: 14, borderRadius: 10, border: '1px solid var(--border-default)', background: 'var(--bg-base)', display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    <span style={{ width: 9, height: 9, borderRadius: '50%', background: course.color || '#5468d4', flexShrink: 0 }} />
                    <span style={{ fontSize: 13.5, fontWeight: 620, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {course.name}
                    </span>
                  </div>
                  <WestSelect
                    ariaLabel="Categoría curricular"
                    compact
                    value={tag}
                    onChange={val => setCourseTag(course.id, val as any)}
                    options={[
                      { value: 'IB', label: 'IB' },
                      { value: 'CNEB', label: 'CNEB' },
                      { value: 'Universidad', label: 'Universidad' },
                    ]}
                    style={{ height: 26, minHeight: 26, minWidth: 108, fontSize: 11 }}
                  />
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <span>{resCount} recursos</span>
                  <span>·</span>
                  <span>{noteCount} apuntes</span>
                  <span>·</span>
                  <span>{topicCount} temas</span>
                </div>
                {resCount > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, paddingTop: 6, borderTop: '1px solid var(--border-subtle)' }}>
                    {course.resources!.slice(0, 2).map(r => (
                      <div key={r.id} style={{ fontSize: 11, color: 'var(--text-tertiary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        • {r.title}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

