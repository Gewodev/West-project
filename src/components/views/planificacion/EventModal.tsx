import {SessionTimeStepper} from '../../ui/StudySessionControls';
import {useTaskPresentationSlice} from "../../../store/AppContext";
import PlanSelectDropdown from '../../ui/PlanSelectDropdown';
import WestDatePicker from '../../ui/WestDatePicker';
import WestColorPicker from '../../ui/WestColorPicker';
import { taskLinkUnavailable, eventLinkUnavailable } from '../../../lib/linkEligibility';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { X, Calendar, CalendarClock, Clock, Plus, Trash2, Repeat, Check, Music, Image, File, Globe, Upload, Link2, ChevronUp, ChevronDown, Minus } from 'lucide-react';
import { format } from 'date-fns';

import { GoogleClassroomIcon, GoogleDriveIcon, GoogleDocsIcon, GoogleSheetsIcon, GoogleSlidesIcon, GoogleFormsIcon, WordIcon, ExcelIcon, PowerPointIcon } from '../../ui/GoogleIcons';
import { useApp } from '../../../store/AppContext';
import { openFileSmart, pickAndPersistFile } from '../../../lib/openFileSmart';
import { useMaterialMenu } from '../../ui/MaterialContextMenu';
import { isTauri } from '@tauri-apps/api/core';

const s = (d: string, c: string) => <svg viewBox="0 0 24 24" width={17} height={17} fill={c} style={{ flexShrink: 0, display: 'block' }}><path d={d} /></svg>;

// ─── Iconos de materiales IDÉNTICOS a Cursos/Tareas (misma cadena de detección por URL/extensión) ───
function getMatBadge(url: string, name: string) {
  const isLink = url.startsWith('http');
  const ext = (name || '').split('.').pop()?.toLowerCase() || '';
  const isImg = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'bmp'].includes(ext) || url.startsWith('data:image');
  const isPdf = ext === 'pdf';
  const isDoc = ['doc', 'docx'].includes(ext);
  const isXls = ['xls', 'xlsx', 'csv'].includes(ext);
  const isPpt = ['ppt', 'pptx'].includes(ext);
  const isAudio = ['mp3', 'wav', 'ogg', 'flac', 'aac', 'm4a'].includes(ext) || url.startsWith('data:audio');
  const isVideo = ['mp4', 'webm', 'avi', 'mov', 'mkv'].includes(ext) || url.startsWith('data:video');
  const isYouTube = isLink && (url.includes('youtube.com') || url.includes('youtu.be'));
  const isClassroom = isLink && url.includes('classroom.google.com');
  const isDrive = isLink && url.includes('drive.google.com');
  const isGoogleDocs = isLink && url.includes('docs.google.com');
  const isGoogleSheets = isLink && url.includes('sheets.google.com');
  const isGoogleSlides = isLink && url.includes('slides.google.com');
  const isGoogleForms = isLink && url.includes('forms.google.com');
  const isWeb = isLink && !isYouTube && !isDrive && !isClassroom && !isGoogleDocs && !isGoogleSheets && !isGoogleSlides && !isGoogleForms;

  let iconEl: React.ReactNode;
  let badgeColor = '#888';
  let subtitle = 'Archivo';
  if (isDoc) { badgeColor = '#2563EB'; iconEl = <WordIcon />; subtitle = 'Word'; }
  else if (isGoogleDocs) { badgeColor = '#2563EB'; iconEl = <GoogleDocsIcon />; subtitle = 'Google Docs'; }
  else if (isXls) { badgeColor = '#10B981'; iconEl = <ExcelIcon />; subtitle = 'Excel'; }
  else if (isGoogleSheets) { badgeColor = '#10B981'; iconEl = <GoogleSheetsIcon />; subtitle = 'Google Sheets'; }
  else if (isPpt) { badgeColor = '#F97316'; iconEl = <PowerPointIcon />; subtitle = 'PowerPoint'; }
  else if (isGoogleSlides) { badgeColor = '#F97316'; iconEl = <GoogleSlidesIcon />; subtitle = 'Google Slides'; }
  else if (isPdf) { badgeColor = '#EF4444'; iconEl = s('M23.63 15.3c-.71-.745-2.166-1.17-4.224-1.17-1.1 0-2.377.106-3.761.354a19.443 19.443 0 0 1-2.307-2.661c-.532-.71-.994-1.49-1.42-2.236.817-2.484 1.207-4.507 1.207-5.962 0-1.632-.603-3.336-2.342-3.336-.532 0-1.065.32-1.349.781-.78 1.384-.425 4.4.923 7.381a60.277 60.277 0 0 1-1.703 4.507c-.568 1.349-1.207 2.733-1.917 4.01C2.834 18.53.314 20.34.03 21.758c-.106.533.071 1.03.462 1.42.142.107.639.533 1.49.533 2.59 0 5.323-4.188 6.707-6.707 1.065-.355 2.13-.71 3.194-.994a34.963 34.963 0 0 1 3.407-.745c2.732 2.448 5.145 2.839 6.352 2.839 1.49 0 2.023-.604 2.2-1.1.32-.64.106-1.349-.213-1.704z', '#EF4444'); subtitle = 'PDF'; }
  else if (isYouTube) { badgeColor = '#EF4444'; iconEl = s('M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z', '#EF4444'); subtitle = 'YouTube'; }
  else if (isClassroom) { badgeColor = '#0F9D58'; iconEl = <GoogleClassroomIcon />; subtitle = 'Classroom'; }
  else if (isDrive) { badgeColor = '#4285F4'; iconEl = <GoogleDriveIcon />; subtitle = 'Google Drive'; }
  else if (isGoogleForms) { badgeColor = '#7C3AED'; iconEl = <GoogleFormsIcon />; subtitle = 'Google Forms'; }
  else if (isAudio) { badgeColor = '#8B5CF6'; iconEl = <Music size={17} />; subtitle = 'Audio'; }
  else if (isImg) { badgeColor = '#F59E0B'; iconEl = <Image size={17} />; subtitle = 'Imagen'; }
  else if (isVideo) { badgeColor = '#EC4899'; iconEl = <File size={17} />; subtitle = 'Video'; }
  else if (isWeb) {
    badgeColor = '#10B981';
    let domain = '';
    try { domain = new URL(url).hostname; } catch {}
    subtitle = domain;
    iconEl = (
      <span style={{ position: 'relative', width: 17, height: 17, display: 'inline-flex', flexShrink: 0 }}>
        <img src={`https://www.google.com/s2/favicons?domain=${domain}&sz=32`} alt="" style={{ width: 17, height: 17, borderRadius: 3, position: 'absolute', inset: 0 }}
          onError={e => { e.currentTarget.style.display = 'none'; const fb = e.currentTarget.parentElement?.querySelector('.link-fb') as HTMLElement; if (fb) fb.style.display = 'flex'; }} />
        <span className="link-fb" style={{ display: 'none', position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center', color: '#10B981' }}><Link2 size={12} /></span>
      </span>
    );
  }
  else iconEl = <File size={17} />;
  return { iconEl, badgeColor, subtitle };
}

async function fetchEventPageTitle(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    const html = await res.text();
    const match = html.match(/<title[^>]*>([^<]+)<\/title>/i);
    return match ? match[1].trim() : null;
  } catch { return null; }
}

export interface PlanEvent {
  id: string;
  title: string;
  date: string;
  allDay: boolean;
  startTime: string;
  endTime: string;
  courseId?: string;
  color: string;
  description?: string;
  taskId?: string;
  googleEventId?: string;
  repeat: 'none' | 'daily' | 'weekly' | 'custom_days';
  repeatDays?: number[]; // 0=Mon..6=Sun if custom_days
  repeatUntil?: string; // Limit for repetition
  exceptions?: string[]; // Occurrence dates excluded from a recurring series (YYYY-MM-DD)
  occurrenceOverrides?: Record<string, Partial<PlanEvent>>; // Cambios de UNA ocurrencia por fecha (no se crea otro evento)
  attachments?: { type: 'link' | 'file'; name: string; url: string; size?: string }[];
}

// Keep an editable draft: clamping every keystroke turns a typed 15 into 55.
function EventNumber({value, min, max, label, className, onCommit}: {
  value: number | string; min: number; max: number; label: string;
  className?: string; onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const parsed = draft.trim() ? Number(draft) : Number(value);
    const next = Math.max(min, Math.min(max, Number.isFinite(parsed) ? Math.trunc(parsed) : min));
    setDraft(String(next)); onCommit(next);
  };
  return <input aria-label={label} className={className ? `${className} unstyled-input` : 'unstyled-input'} type="number" min={min} max={max}
    value={draft} onFocus={e => e.currentTarget.select()} onChange={e => setDraft(e.target.value)}
    onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} />;
}

interface EventModalProps {
  event: PlanEvent | null;
  defaults: Partial<PlanEvent>;
  courses: { id: string; name: string; color: string }[];
  tasks: { id: string; title: string; courseColor: string; status: string; dueDate?: string }[];
  occurrenceDate?: string | null; // The specific date of the occurrence being edited
  onClose: () => void;
  onSave: (ev: PlanEvent) => void;
  onSaveOne?: (override: Partial<PlanEvent>, originalId: string, occurrenceDate: string) => void;
  onDelete: (id: string) => void;
  addNotification: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export default function EventModal({
  event,
  defaults,
  courses,
  tasks,
  occurrenceDate,
  onClose,
  onSave,
  onSaveOne,
  onDelete,
  addNotification
}: EventModalProps) {
  const th = document.documentElement.getAttribute('data-theme');
  const isDarkSelect = !th || th === 'oscuro' || th === 'vibrante';
  const selectBorder = isDarkSelect ? '1px solid rgba(255,255,255,0.12)' : '1px solid rgba(0,0,0,0.12)';
  const matMenu = useMaterialMenu((m) => addNotification(m, 'error'));
  const isRecurringEdit = !!(event && event.repeat !== 'none');
  const [showScopePrompt, setShowScopePrompt] = useState(false);
  const [pendingEv, setPendingEv] = useState<PlanEvent | null>(null);
  const [title, setTitle] = useState(event?.title || defaults.title || '');
  const [allDay, setAllDay] = useState(event?.allDay ?? defaults.allDay ?? false);
  const [date, setDate] = useState(occurrenceDate || event?.date || defaults.date || format(new Date(), 'yyyy-MM-dd'));
  const [start, setStart] = useState(event?.startTime || defaults.startTime || '09:00');
  // Duración en minutos (la hora de FIN se CALCULA: inicio + duración)
  const [duration, setDuration] = useState<number>(() => {
    if (event?.startTime && event?.endTime) {
      const [sh, sm] = event.startTime.split(':').map(Number);
      const [eh, em] = event.endTime.split(':').map(Number);
      const d = (eh * 60 + em) - (sh * 60 + sm);
      if (d > 0) return d;
    }
    return 60;
  });
  const computeEnd = (s: string, mins: number): string => {
    const [h, m] = s.split(':').map(Number);
    const t = ((h * 60 + m + mins) % 1440 + 1440) % 1440;
    return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
  };
  const end = computeEnd(start, duration);
  const shiftStart = (unit: 'h' | 'm', dir: number) => {
    const [h,m] = start.split(':').map(Number);
    const total = (h*60 + m + dir*(unit === 'h' ? 60 : 5) + 1440) % 1440;
    setStart(`${String(Math.floor(total/60)).padStart(2,'0')}:${String(total%60).padStart(2,'0')}`);
  };
  const [courseId, setCourseId] = useState(event?.courseId || defaults.courseId || '');
  const [color, setColor] = useState(event?.color || (defaults.courseId ? courses.find(c => c.id === defaults.courseId)?.color || '#E11D48' : '#E11D48'));
  const [desc, setDesc] = useState(event?.description || '');
  const [repeat, setRepeat] = useState<PlanEvent['repeat']>(event?.repeat || 'none');
  const [repeatDays, setRepeatDays] = useState<number[]>(event?.repeatDays || []);
  const [repeatUntil, setRepeatUntil] = useState(event?.repeatUntil || '');
  const [taskId, setTaskId] = useState(event?.taskId || '');
  const linkUnavailable = eventLinkUnavailable({date,allDay,endTime:computeEnd(start,duration)});
  const eligibleTasks = tasks.filter(task => !taskLinkUnavailable(task));
  const unavailableTask = taskId ? taskLinkUnavailable(tasks.find(task => task.id === taskId)) : null;
  const [attachments, setAttachments] = useState<{ type: 'link' | 'file'; name: string; url: string; size?: string }[]>(event?.attachments || []);
  const [showLinkForm, setShowLinkForm] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkName, setLinkName] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (courseId) {
      const c = courses.find(x => x.id === courseId);
      if (c) setColor(c.color);
    }
  }, [courseId, courses]);

  const taskMismatch = useMemo(() => {
    if (!taskId) return null;
    const t = tasks.find(x => x.id === taskId);
    if (!t || !t.dueDate) return null;
    const td = t.dueDate.slice(0, 10);
    const hasTime = t.dueDate.includes('T');
    const tt = hasTime ? t.dueDate.slice(11, 16) : null;
    if (td === date && (!hasTime || allDay || tt === start)) return null;
    return { taskDate: td, taskTime: tt, hasTime };
  }, [taskId, tasks, date, start, allDay]);

  const syncTaskToEvent = () => {
    if (!taskMismatch) return;
    setDate(taskMismatch.taskDate);
    if (taskMismatch.hasTime && taskMismatch.taskTime) {
      if (allDay) setAllDay(false);
      setStart(taskMismatch.taskTime);
    }
  };

  // Generate 15-min intervals
  const timeOptions: string[] = [];
  for (let h = 0; h <= 23; h++) {
    ['00', '15', '30', '45'].forEach(m => timeOptions.push(`${String(h).padStart(2, '0')}:${m}`));
  }

  function handleSave() {
    if (!title.trim()) {
      addNotification('El título es obligatorio', 'error');
      return;
    }
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      addNotification('Elige una fecha válida para el evento', 'error');
      return;
    }
    if (!allDay && start >= end) {
      addNotification('La duración supera este día. Reduce los minutos o crea otro evento para el día siguiente.', 'error');
      return;
    }
    if (repeat === 'custom_days' && repeatDays.length === 0) {
      addNotification('Selecciona al menos un día de repetición', 'error');
      return;
    }
    if (repeat !== 'none' && !repeatUntil) {
      addNotification('Ponle una fecha de fin a la repetición', 'error');
      return;
    }
    if (repeat !== 'none' && repeatUntil && repeatUntil < date) {
      addNotification('La fecha de fin de repetición no puede ser anterior a la fecha del evento', 'error');
      return;
    }

    const ev: PlanEvent = {
      id: event?.id || crypto.randomUUID(),
      title: title.trim(),
      date,
      allDay,
      startTime: allDay ? '00:00' : start,
      endTime: allDay ? '23:59' : computeEnd(start, duration),
      courseId: courseId || undefined,
      color,
      description: desc || undefined,
      repeat,
      repeatDays: repeat === 'custom_days' ? repeatDays : undefined,
      repeatUntil: repeat !== 'none' && repeatUntil ? repeatUntil : undefined,
      taskId: taskId && !unavailableTask && (!linkUnavailable || event?.taskId===taskId) ? taskId : undefined,
      attachments
    };
    if (event && event.repeat !== 'none') {
      // Detectar si se cambiaron la repetición o el curso — esos siempre aplican a toda la serie
      const repeatChanged = repeat !== event.repeat ||
        JSON.stringify(repeatDays || []) !== JSON.stringify(event.repeatDays || []) ||
        (repeatUntil || '') !== (event.repeatUntil || '');
      const courseChanged = (courseId || '') !== (event.courseId || '');
      const hasOtherChanges = event.title !== title.trim() ||
        event.allDay !== allDay ||
        (allDay ? '00:00' : start) !== event.startTime ||
        (allDay ? '23:59' : computeEnd(start, duration)) !== event.endTime ||
        event.color !== color ||
        (event.description || '') !== desc ||
        (event.taskId || '') !== taskId ||
        JSON.stringify(event.attachments || []) !== JSON.stringify(attachments) ||
        date !== (occurrenceDate || event.date);

      //  - Cambios en repetición o curso → siempre a toda la serie (se limpia el override de esta ocurrencia).
      //  - Evento que era recurrente y ahora no → también a toda la serie.
      //  - Otros cambios en un evento recurrente → ventana de confirmación (mismo evento, override por fecha).
      const forceAll = repeatChanged || courseChanged || (repeat as string) === 'none';
      const occDate = occurrenceDate || event.date;
      if (forceAll) {
        const ovs = { ...(event.occurrenceOverrides || {}) };
        delete ovs[occDate];
        onSave({ ...ev, occurrenceOverrides: Object.keys(ovs).length ? ovs : undefined });
        return;
      }
      if (hasOtherChanges && onSaveOne) {
        setPendingEv(ev);
        setShowScopePrompt(true);
        return;
      }
      if (occurrenceDate) {
        // Edición de una ocurrencia sin cambios reales → cerrar sin tocar la serie
        addNotification('No hay cambios que guardar en esta ocurrencia', 'info');
        return;
      }
    }
    onSave(ev);
  }

  function executeScope(s: 'all' | 'one') {
    if (!pendingEv || !event) return;
    setShowScopePrompt(false);
    const occDate = occurrenceDate || pendingEv.date;
    if (s === 'all') {
      // "A todos": guarda los cambios sobre la base SIEMPRE que no sea un cambio de repetición/curso
      // (esos ya se aplican a toda la serie directamente) — se limpia el override de esta ocurrencia.
      const ovs = { ...(event.occurrenceOverrides || {}) };
      delete ovs[occDate];
      const repeatDaysClean = pendingEv.repeat === 'custom_days' ? pendingEv.repeatDays : undefined;
      const repeatUntilClean = pendingEv.repeat !== 'none' && pendingEv.repeatUntil ? pendingEv.repeatUntil : undefined;
      onSave({ ...pendingEv, occurrenceOverrides: Object.keys(ovs).length ? ovs : undefined, repeatDays: repeatDaysClean, repeatUntil: repeatUntilClean });
    } else {
      // "Solo esta": diff contra la ocurrencia actual (que ya incluye overrides anteriores) → override por fecha
      const cur = event;
      const ov: Partial<PlanEvent> = {};
      if (pendingEv.title !== cur.title) ov.title = pendingEv.title;
      if (pendingEv.allDay !== cur.allDay) ov.allDay = pendingEv.allDay;
      if ((pendingEv.allDay ? '00:00' : pendingEv.startTime) !== (cur.allDay ? '00:00' : cur.startTime)) ov.startTime = pendingEv.startTime;
      if ((pendingEv.allDay ? '23:59' : pendingEv.endTime) !== (cur.allDay ? '23:59' : cur.endTime)) ov.endTime = pendingEv.endTime;
      if (pendingEv.color !== cur.color) ov.color = pendingEv.color;
      if ((pendingEv.description || '') !== (cur.description || '')) ov.description = pendingEv.description;
      if ((pendingEv.taskId || '') !== (cur.taskId || '')) ov.taskId = pendingEv.taskId;
      if ((pendingEv.date || '') !== occDate) ov.date = pendingEv.date;
      if (JSON.stringify(pendingEv.attachments || []) !== JSON.stringify(cur.attachments || [])) ov.attachments = pendingEv.attachments;
      if (onSaveOne) onSaveOne(ov, event.id, occDate);
      else onSave(pendingEv);
    }
    setPendingEv(null);
  }

  useEffect(()=>{
    const dismiss=(event:KeyboardEvent)=>{
      if(event.key!=='Escape'||event.defaultPrevented)return;
      if(showScopePrompt){setShowScopePrompt(false);setPendingEv(null);}else onClose();
    };
    document.addEventListener('keydown',dismiss);
    return()=>document.removeEventListener('keydown',dismiss);
  },[onClose,showScopePrompt]);

  const DAY_INITIALS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

  const toggleRepeatDay = (idx: number) => {
    setRepeatDays(prev => prev.includes(idx) ? prev.filter(d => d !== idx) : [...prev, idx]);
  };

  const handleAddLink = async () => {
    if (!linkUrl.trim()) {
      addNotification('Ingresa una URL válida', 'error');
      return;
    }
    let url = linkUrl.trim();
    if (!url.startsWith('http://') && !url.startsWith('https://')) url = 'https://' + url;
    let name = linkName.trim();
    if (!name) {
      try {
        const fetched = await fetchEventPageTitle(url);
        if (fetched) name = fetched;
        else name = url.replace(/^https?:\/\//, '').slice(0, 40);
      } catch { name = url.replace(/^https?:\/\//, '').slice(0, 40); }
    }
    setAttachments([...attachments, { type: 'link', name, url }]);
    setLinkUrl('');
    setLinkName('');
    setShowLinkForm(false);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setAttachments([...attachments, { type: 'file', name: file.name, url: reader.result as string, size: `${(file.size / (1024 * 1024)).toFixed(1)} MB` }]);
    };
    reader.readAsDataURL(file);
    if (e.target) e.target.value = '';
  };

  const handleAddFileBtn = async () => {
    if (isTauri()) {
      let r: { path: string; name: string } | null;
      try { r = await pickAndPersistFile(); }
      catch { addNotification('No se pudo abrir el selector de archivos', 'error'); return; }
      if (!r) return;
      let size: string | undefined;
      try {
        const { stat } = await import('@tauri-apps/plugin-fs');
        const st = await stat(r.path);
        if (st && st.size) size = `${(st.size / (1024 * 1024)).toFixed(1)} MB`;
      } catch {}
      setAttachments([...attachments, { type: 'file', name: r.name, url: r.path, size }]);
      return;
    }
    fileInputRef.current?.click();
  };

  const openAttachment = (item: { type: 'link' | 'file'; name: string; url: string }) => {
    openFileSmart(item.url, item.name, {
      onError: (m) => addNotification(m, 'error'),
      onMoved: (np) => {
        setAttachments(prev => prev.map(a => a.url === item.url ? { ...a, url: np } : a));
        addNotification('Adjunto actualizado a su nueva ubicación', 'success');
      },
    }).catch(() => addNotification('No se pudo abrir el material', 'error'));
  };

  return createPortal(
    <div style={{ position: 'fixed', inset: 0, zIndex: 10000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 14, background: 'rgba(0,0,0,0.48)', backdropFilter: 'blur(5px)' }} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={event ? "Editar evento" : "Nuevo evento"} className="apheka-event-dialog"
        style={{
          ...({'--event-accent':color} as React.CSSProperties),
          width: 580, maxWidth: 'calc(100vw - 28px)',
          maxHeight: '88vh',
          overflow: 'hidden',
          background: 'var(--canvas)',
          border: '1px solid var(--line)',
          borderRadius: 16,
          boxShadow: '0 24px 56px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.04)',
          display: 'flex',
          flexDirection: 'column',
          position: 'relative',
        }}
        onClick={e => e.stopPropagation()}
      >
        <div className="event-accent-bar" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 2.5, background: `linear-gradient(90deg, ${color}, color-mix(in srgb, ${color} 32%, transparent), transparent)`, pointerEvents: 'none', zIndex: 12 }} />
        {/* Header */}
        <div className="event-editor-header" style={{ flexShrink: 0, padding: '16px 22px', borderBottom: '1px solid var(--line)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', position: 'sticky', top: 0, background: 'var(--canvas)', zIndex: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ width: 28, height: 28, borderRadius: 8, background: `color-mix(in srgb, ${color} 12%, transparent)`, border: `1px solid color-mix(in srgb, ${color} 28%, transparent)`, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color }}>
              <CalendarClock size={15} />
            </span>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 600, color: 'var(--ink-1)', fontFamily: 'var(--font-heading)', letterSpacing: '-0.02em' }}>
              {event ? 'Editar evento' : 'Nuevo evento'}
            </h2>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {event && (
              <button onClick={() => onDelete(event.id)} style={{ padding: '6px 11px', borderRadius: 8, border: '1px solid rgba(239,68,68,0.25)', background: 'rgba(239,68,68,0.08)', color: '#EF4444', cursor: 'pointer', fontSize: 12, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 5, transition: 'all 180ms' }}>
                <Trash2 size={13} /> Eliminar
              </button>
            )}
            <button aria-label="Cerrar evento" onClick={onClose} style={{ width: 30, height: 30, borderRadius: 8, background: 'transparent', border: '1px solid transparent', color: 'var(--ink-3)', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', transition: 'all 180ms' }} onMouseEnter={e => { e.currentTarget.style.background = 'var(--surface-1)'; e.currentTarget.style.color = 'var(--ink-1)'; }} onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = 'var(--ink-3)'; }}>
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="event-form-body" style={{ padding: '16px 22px', flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Title */}
          <div>
            <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '0.06em', display: 'block', marginBottom: 6 }}>Título</label>
            <input
              aria-label="Título del evento"
              autoFocus
              type="text"
              value={title}
              onChange={e => setTitle(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleSave()}
              placeholder="Ej: Reunión de proyecto, Examen final..."
              style={{ width: '100%', fontSize: 14, height: 40, background: 'var(--surface-1)', border: '1px solid var(--line)', borderRadius: 10, padding: '0 13px', color: 'var(--ink-1)', outline: 'none', transition: 'border-color 180ms' }}
            />
          </div>

          <section className="apheka-event-schedule" aria-label="Fecha y duración">
            <div className="apheka-event-section-head">
              <span>Cuándo</span>
              <label className="apheka-inline-check"><input type="checkbox" checked={allDay} onChange={e => setAllDay(e.target.checked)} /> Todo el día</label>
            </div>
            <div className="event-date-row">
              <div className="apheka-field">Fecha
                <WestDatePicker
                  ariaLabel="Fecha del evento"
                  value={date}
                  onChange={v => { if (v) setDate(v); }}
                  allowClear={false}
                  style={{ width: '100%' }}
                />
              </div>
              {!allDay && <div className="event-end-time"><span>Finaliza{start >= end ? ' al día siguiente' : ''}</span><output>{end}</output></div>}
            </div>
            <div className={`apheka-schedule-fields${allDay ? ' all-day' : ''}`}>
              {!allDay && <>
                <div className="apheka-field">Hora de inicio
                  <SessionTimeStepper value={start} onChange={setStart} ariaLabel="Hora de inicio del evento"/>
                </div>
                <div className="apheka-field">Duración
                  <div className="apheka-duration-control">
                    <button type="button" aria-label="Reducir duración cinco minutos" disabled={duration <= 5} onClick={() => setDuration(Math.max(5,duration-5))}><Minus size={14} /></button>
                    <EventNumber label="Duración en minutos" min={5} max={720} value={duration} onCommit={setDuration} />
                    <span>min</span>
                    <button type="button" aria-label="Aumentar duración cinco minutos" disabled={duration >= 720} onClick={() => setDuration(Math.min(720,duration+5))}><Plus size={14} /></button>
                  </div>
                  <div className="event-duration-presets" role="group" aria-label="Duraciones habituales">{[15,30,60,90].map(mins => <button type="button" key={mins} aria-pressed={duration===mins} onClick={() => setDuration(mins)}>{mins} min</button>)}</div>
                </div>
              </>}
            </div>
          </section>

          {/* Repeat */}
          <div className="event-recurrence" style={{ padding: '16px', background: 'var(--surface-elevated)', borderRadius: 12, border: '1px solid var(--border-soft)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: repeat === 'custom_days' || repeat !== 'none' ? 16 : 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Repeat size={15} style={{ color: 'var(--text-muted)' }} />
                <span style={{ fontSize: 14, fontWeight: 500, color: 'var(--text-primary)' }}>Repetición</span>
              </div>
              <PlanSelectDropdown label="Repetición del evento" value={repeat==='none'?'':repeat} onChange={value=>setRepeat((value||'none') as any)} options={[{id:'daily',label:'Diariamente'},{id:'weekly',label:'Semanalmente'},{id:'custom_days',label:'Días específicos'}]} noneLabel="Ninguna" color="var(--accent)"/>
            </div>

            {repeat === 'custom_days' && (
              <div style={{ display: 'flex', gap: 6, justifyContent: 'center', marginBottom: 16 }}>
                {DAY_INITIALS.map((d, i) => {
                  const isActive = repeatDays.includes(i);
                  return (
                    <button
                      key={i}
                      onClick={() => toggleRepeatDay(i)}
                      style={{
                        width: 36, height: 36, borderRadius: '50%',
                        background: isActive ? 'var(--accent)' : 'var(--bg-primary)',
                        color: isActive ? '#fff' : 'var(--text-secondary)',
                        border: `1px solid ${isActive ? 'var(--accent)' : 'var(--border-soft)'}`,
                        cursor: 'pointer', fontSize: 13, fontWeight: 600,
                        transition: 'all 200ms',
                        boxShadow: isActive ? '0 0 12px var(--accent-glow)' : 'none'
                      }}
                    >
                      {d}
                    </button>
                  );
                })}
              </div>
            )}

            {repeat !== 'none' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, borderTop: '1px solid var(--border-soft)', paddingTop: 16 }}>
                <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Termina el:</span>
                <WestDatePicker
                  ariaLabel="Fecha de fin de repetición"
                  value={repeatUntil}
                  onChange={setRepeatUntil}
                  placeholder="Elegir fecha límite"
                  style={{ flex: 1, borderColor: !repeatUntil ? '#EF444480' : undefined }}
                />
              </div>
            )}
          </div>

          <div className="apheka-event-grid">
            {/* Linking */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block', marginBottom: 8 }}>Materia</label>
                <PlanSelectDropdown label="Materia del evento" value={courseId} onChange={setCourseId} options={courses.map(course=>({id:course.id,label:course.name,color:course.color}))} noneLabel="Sin materia" color="var(--accent)" />
              </div>
              {(tasks.length > 0 || taskId) && (
                <div>
                  <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block', marginBottom: 8 }}>Tarea vinculada</label>
                  <PlanSelectDropdown label="Tarea vinculada al evento" disabled={!!linkUnavailable} value={unavailableTask ? '' : taskId} onChange={setTaskId} options={eligibleTasks.map(task=>({id:task.id,label:task.title,color:task.courseColor}))} noneLabel="Sin tarea vinculada" color="var(--accent)" />
                  {linkUnavailable && <p className="workspace-field-help">{linkUnavailable}</p>}
                  {unavailableTask && <p className="workspace-field-help">{unavailableTask} Al guardar se quitará este vínculo.</p>}
                  {!eligibleTasks.length && <p className="workspace-field-help">No hay tareas disponibles para vincular.</p>}
                  {taskMismatch && (
                    <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', background: 'linear-gradient(135deg, rgba(245,158,11,0.12), rgba(245,158,11,0.05))', border: '1px solid rgba(245,158,11,0.28)', borderRadius: 10 }}>
                      <div style={{ width: 30, height: 30, borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(245,158,11,0.12)', border: '1px solid rgba(245,158,11,0.3)', color: '#F59E0B', flexShrink: 0, boxShadow: '0 0 10px rgba(245,158,11,0.15)' }}>
                        <CalendarClock size={14} strokeWidth={1.75} />
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 10.5, fontWeight: 700, color: '#F59E0B', letterSpacing: '0.02em' }}>Fecha desincronizada</div>
                        <div style={{ fontSize: 10, color: 'var(--text-secondary)', marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          Tarea: <span style={{ fontFamily: 'var(--font-mono)', color: '#F59E0B' }}>{taskMismatch.taskDate ? `${taskMismatch.taskDate.slice(8, 10)}/${taskMismatch.taskDate.slice(5, 7)}/${taskMismatch.taskDate.slice(0, 4)}${taskMismatch.taskTime ? ` · ${taskMismatch.taskTime}` : ''}` : '—'}</span>
                          {'  ·  '}Evento: <span style={{ fontFamily: 'var(--font-mono)' }}>{date ? `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}${!allDay ? ` · ${start}` : ''}` : '—'}</span>
                        </div>
                      </div>
                      <button onClick={syncTaskToEvent}
                        style={{ flexShrink: 0, padding: '6px 12px', borderRadius: 7, border: '1px solid rgba(245,158,11,0.5)', background: '#F59E0B', color: '#2A1A05', fontSize: 10, fontWeight: 800, cursor: 'pointer', whiteSpace: 'nowrap', transition: 'all 150ms', boxShadow: '0 2px 8px rgba(245,158,11,0.25)' }}
                        onMouseEnter={e => { e.currentTarget.style.background = '#FBBF24'; e.currentTarget.style.boxShadow = '0 3px 12px rgba(245,158,11,0.4)'; }}
                        onMouseLeave={e => { e.currentTarget.style.background = '#F59E0B'; e.currentTarget.style.boxShadow = '0 2px 8px rgba(245,158,11,0.25)'; }}>
                        Sincronizar
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Appearance */}
            <div>
              <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block', marginBottom: 8 }}>Color</label>
              <WestColorPicker
                ariaLabel="Color del evento"
                value={color}
                onChange={setColor}
                style={{ width: '100%', height: 44, background: 'var(--surface-elevated)', border: '1px solid var(--border-soft)', borderRadius: 10, display: 'flex', alignItems: 'center', padding: '0 12px', gap: 12, cursor: 'pointer' }}
              >
                <div style={{ width: 20, height: 20, borderRadius: 6, background: color, boxShadow: `0 0 10px ${color}50`, flexShrink: 0 }} />
                <span style={{ fontSize: 13, color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)' }}>{color.toUpperCase()}</span>
              </WestColorPicker>
            </div>
          </div>

          {/* Description & Attachments */}
          <div>
            <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block', marginBottom: 8 }}>Detalles & Materiales</label>
            <div style={{ background: 'var(--surface-elevated)', border: '1px solid var(--border-soft)', borderRadius: 12, overflow: 'visible' }}>
              <textarea
                value={desc}
                onChange={e => setDesc(e.target.value)}
                placeholder="Agrega notas, enlaces, o detalles importantes..."
                style={{ width: '100%', fontSize: 14, minHeight: 80, background: 'transparent', border: 'none', padding: '16px', color: 'var(--text-primary)', outline: 'none', resize: 'vertical' }}
              />
              <div style={{ padding: '12px 16px', borderTop: '1px solid var(--border-soft)', background: 'var(--bg-primary)', display: 'flex', flexDirection: 'column', gap: 10, borderRadius: '0 0 12px 12px' }}>
                {attachments.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {attachments.map((item, i) => {
                      const badge = getMatBadge(item.url, item.name);
                      const isImage = item.url.startsWith('data:image') || ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'bmp'].includes(item.name.split('.').pop()?.toLowerCase() || '');
                      return (
                      <div key={i} style={{ background: 'var(--surface)', border: '1px solid var(--border-soft)', borderRadius: 8, overflow: 'hidden', transition: 'all 150ms' }}>
                        <div onClick={() => openAttachment(item)} title="Abrir material"
                          onContextMenu={(e) => matMenu.openMenu(e, { url: item.url, name: item.name, color: badge.badgeColor })}
                          style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 10px', cursor: 'pointer' }}
                          onMouseEnter={e => { e.currentTarget.style.background = `${badge.badgeColor}0d`; }}
                          onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}>
                          <div style={{ width: 30, height: 30, borderRadius: 7, background: `${badge.badgeColor}14`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, color: badge.badgeColor }}>
                            {badge.iconEl}
                          </div>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-primary)', display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.name}</span>
                            <span style={{ fontSize: 8.5, color: 'var(--text-muted)', fontWeight: 500, display: 'block', marginTop: 1 }}>{badge.subtitle}</span>
                          </div>
                          {item.size && <span style={{ fontSize: 9, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)', flexShrink: 0 }}>{item.size}</span>}
                          <button onClick={e => { e.stopPropagation(); setAttachments(prev => prev.filter((_, idx) => idx !== i)); }} style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 2, display: 'flex', flexShrink: 0, borderRadius: 5, transition: 'all 150ms' }}
                            onMouseEnter={e => { e.currentTarget.style.color = '#EF4444'; e.currentTarget.style.background = 'rgba(239,68,68,0.1)'; }}
                            onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-muted)'; e.currentTarget.style.background = 'transparent'; }}>
                            <X size={11} />
                          </button>
                        </div>
                        {isImage && (
                          <div style={{ padding: '0 10px 8px' }} onClick={() => openAttachment(item)}>
                            <img src={item.url} alt={item.name} style={{ maxWidth: '100%', maxHeight: 110, borderRadius: 6, objectFit: 'contain', background: 'var(--bg-primary)', cursor: 'pointer' }} />
                          </div>
                        )}
                      </div>
                      );
                    })}
                  </div>
                )}

                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {showLinkForm && (
                    <div style={{ background: 'var(--surface)', border: '1px solid var(--border-soft)', borderRadius: 8, padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Globe size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                        <input
                          autoFocus
                          type="url"
                          value={linkUrl}
                          onChange={e => setLinkUrl(e.target.value)}
                          onKeyDown={e => { if (e.key === 'Enter') handleAddLink(); if (e.key === 'Escape') { e.stopPropagation(); setShowLinkForm(false); setLinkUrl(''); setLinkName(''); } }}
                          placeholder="https://..."
                          style={{ flex: 1, fontSize: 13, height: 32, background: 'var(--surface-elevated)', border: '1px solid var(--border-soft)', borderRadius: 6, padding: '0 10px', color: 'var(--text-primary)', outline: 'none' }}
                        />
                      </div>
                      <input
                        type="text"
                        value={linkName}
                        onChange={e => setLinkName(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter') handleAddLink(); if (e.key === 'Escape') { e.stopPropagation(); setShowLinkForm(false); setLinkUrl(''); setLinkName(''); } }}
                        placeholder="Nombre (opcional)"
                        style={{ fontSize: 12, height: 28, background: 'var(--surface-elevated)', border: '1px solid var(--border-soft)', borderRadius: 6, padding: '0 10px', color: 'var(--text-primary)', outline: 'none' }}
                      />
                      <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                        <button onClick={() => { setShowLinkForm(false); setLinkUrl(''); setLinkName(''); }} style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid var(--border-soft)', background: 'transparent', color: 'var(--text-muted)', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}>Cancelar</button>
                        <button onClick={handleAddLink} style={{ padding: '4px 12px', borderRadius: 6, border: 'none', background: 'var(--accent)', color: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>Agregar</button>
                      </div>
                    </div>
                  )}
                  <div style={{ display: 'flex', gap: 8 }}>
                    {!showLinkForm && (
                      <button onClick={() => setShowLinkForm(true)} style={{ flex: 1, height: 38, borderRadius: 9, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', background: `${color}0d`, padding: 0, border: `1px solid ${color}40`, cursor: 'pointer', transition: 'all 150ms' }}
                        onMouseEnter={e => { e.currentTarget.style.background = `${color}1a`; e.currentTarget.style.borderColor = `${color}60`; }}
                        onMouseLeave={e => { e.currentTarget.style.background = `${color}0d`; e.currentTarget.style.borderColor = `${color}40`; }}>
                        <Link2 size={14} style={{ color }} /> Enlace
                      </button>
                    )}
                    <button onClick={handleAddFileBtn} style={{ flex: 1, height: 38, borderRadius: 9, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', background: `${color}0d`, padding: 0, border: `1px solid ${color}40`, cursor: 'pointer', transition: 'all 150ms' }}
                      onMouseEnter={e => { e.currentTarget.style.background = `${color}1a`; e.currentTarget.style.borderColor = `${color}60`; }}
                      onMouseLeave={e => { e.currentTarget.style.background = `${color}0d`; e.currentTarget.style.borderColor = `${color}40`; }}>
                      <Upload size={14} style={{ color }} /> Archivo
                    </button>
                    <input type="file" ref={fileInputRef} style={{ display: 'none' }} onChange={handleFileChange} />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {isRecurringEdit && (
          <div style={{ padding: '0 32px 24px' }}>
            <div style={{ fontSize: 11, color: 'var(--text-tertiary)', background: 'var(--surface)', border: '1px solid var(--border-soft)', borderRadius: 10, padding: '11px 14px', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Repeat size={13} style={{ color: 'var(--accent)' }} />
              <span style={{ fontFamily: 'var(--font-primary)' }}>
                Cambios en repetición o curso se aplican a toda la serie. Para otros cambios, se te preguntará al guardar.
              </span>
            </div>
          </div>
        )}

        {showScopePrompt && pendingEv && createPortal(
          <div style={{ position: 'fixed', inset: 0, zIndex: 99996, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(4px)' }} onClick={() => { setShowScopePrompt(false); setPendingEv(null); }}>
            <div className="bento-card" onClick={e => e.stopPropagation()} style={{ padding: 26, width: 380, maxWidth: '90vw' }}>
              <h3 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 8, fontFamily: 'var(--font-heading)', display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ width: 26, height: 26, borderRadius: 8, background: 'var(--accent)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Repeat size={13} />
                </span>
                Aplicar cambios
              </h3>
              <p style={{ fontSize: 12.5, color: 'var(--text-tertiary)', marginBottom: 20, lineHeight: 1.5 }}>
                ¿A qué eventos quieres aplicar los cambios?
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <button onClick={() => executeScope('all')} style={{ width: '100%', height: 40, borderRadius: 9, border: '1px solid var(--accent)', background: 'var(--accent)', color: '#fff', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, boxShadow: '0 2px 10px var(--accent-dim)' }}>
                  <Repeat size={14} /> Todos los eventos
                </button>
                <button onClick={() => executeScope('one')} style={{ width: '100%', height: 40, borderRadius: 9, border: '1px solid var(--border-soft)', background: 'transparent', color: 'var(--text-secondary)', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                  <Calendar size={14} /> Solo este evento
                </button>
              </div>
            </div>
          </div>, document.body
        )}

        {/* Footer */}
        <div style={{ flexShrink: 0, padding: '14px 22px', borderTop: '1px solid var(--line)', display: 'flex', gap: 10, justifyContent: 'flex-end', alignItems: 'center', background: 'var(--canvas)', borderRadius: '0 0 16px 16px' }}>
          <button onClick={onClose} style={{ height: 38, padding: '0 18px', borderRadius: 9, border: '1px solid var(--line)', background: 'var(--surface-1)', color: 'var(--ink-2)', fontSize: 13, fontWeight: 600, cursor: 'pointer', transition: 'background 180ms' }} onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-2)'} onMouseLeave={e => e.currentTarget.style.background = 'var(--surface-1)'}>
            Cancelar
          </button>
          <button onClick={handleSave} style={{ height: 38, padding: '0 22px', borderRadius: 9, border: 'none', background: 'var(--accent)', color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7, boxShadow: '0 4px 16px var(--accent-glow)', transition: 'transform 180ms, box-shadow 180ms, opacity 180ms' }} onMouseEnter={e => { e.currentTarget.style.opacity = '0.94'; }} onMouseLeave={e => { e.currentTarget.style.opacity = '1'; }}>
            <Check size={15} />
            {event ? 'Guardar cambios' : 'Crear evento'}
          </button>
        </div>
      </div>
    </div>, document.body
  );
}
