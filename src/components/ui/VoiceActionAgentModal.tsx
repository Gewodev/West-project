import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AudioLines,
  BookOpen,
  Calendar,
  CalendarClock,
  Check,
  CheckSquare,
  FolderPlus,
  Flame,
  Layers,
  Loader2,
  Mic,
  NotebookPen,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Timer,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { fmtClock, useApp } from '../../store/AppContext';
import { recorderBlobToDataUrl, requestRecorderMicrophone } from '../../lib/audioRecorderEngine';
import { getLightestInstalledVoiceModel, transcribeLocally } from '../../lib/localVoiceTranscription';
import { DAY_LABELS_FULL } from '../../lib/scheduleProfiles';
import { DECK_META } from '../views/cursos/ToolDecks';
import {
  executeVoiceActions,
  planVoiceActionsWithAi,
  type VoiceActionPlan,
  type VoiceAppAction,
} from '../../lib/westAi';

export interface VoiceActionAgentModalProps {
  mode: 'audio_analysis' | 'quick_order';
  initialTranscript?: string;
  initialAudioDataUrl?: string;
  sourceTitle?: string;
  onClose: () => void;
}

const ACTION_META: Record<
  VoiceAppAction['type'],
  { label: string; area: string; color: string; Icon: React.ComponentType<{ size?: number }> }
> = {
  create_task: { label: 'Nueva tarea', area: 'Tareas', color: '#10b981', Icon: CheckSquare },
  update_task: { label: 'Actualizar tarea', area: 'Tareas', color: '#3b82f6', Icon: RefreshCw },
  create_note: { label: 'Nueva nota', area: 'Notas', color: '#d4822a', Icon: NotebookPen },
  create_course_note: { label: 'Apunte de curso', area: 'Cursos', color: '#8b5cf6', Icon: Layers },
  create_event: { label: 'Evento', area: 'Planificador', color: '#ec4899', Icon: Calendar },
  create_folder: { label: 'Nueva carpeta', area: 'Notas', color: '#0ea5e9', Icon: FolderPlus },
  add_schedule_block: { label: 'Bloque de horario', area: 'Horario', color: '#06b6d4', Icon: CalendarClock },
  start_study_session: { label: 'Sesión de estudio', area: 'Estudio', color: '#f97316', Icon: Timer },
  create_course: { label: 'Nuevo curso', area: 'Cursos', color: '#6366f1', Icon: BookOpen },
  create_study_tool: { label: 'Herramienta de estudio', area: 'Herramientas', color: '#a855f7', Icon: Sparkles },
  log_habit: { label: 'Hábito del día', area: 'Hábitos', color: '#22c55e', Icon: Flame },
};

const QUICK_EXAMPLES = [
  'Crea una tarea de Cálculo para mañana y un bloque el lunes de 8 a 10',
  'Crea 5 flashcards de fotosíntesis en Biología',
  'Inicia un pomodoro de 40 minutos y registra 500 ml de agua',
];

type CaptureAction = 'none' | 'transcribe' | 'analyze';

type CaptureSession = {
  stream?: MediaStream;
  recorder?: MediaRecorder;
  timer?: number;
  watchdog?: number;
  action: CaptureAction;
};

const MAX_QUICK_RECORD_SECONDS = 180;
function getActionPrimaryTitle(action: VoiceAppAction): string {
  switch (action.type) {
    case 'create_folder':
    case 'create_course':
      return action.name;
    case 'log_habit':
      return action.habitName;
    case 'update_task':
      return action.title || `Tarea #${action.taskId.slice(-6)}`;
    default:
      return action.title;
  }
}

function getActionChips(action: VoiceAppAction, timeFormat: '12h' | '24h'): string[] {
  const chips: string[] = [];
  switch (action.type) {
    case 'create_task':
      if (action.courseName) chips.push(action.courseName);
      if (action.dueDate) chips.push(`Entrega ${action.dueDate}`);
      if (action.priority) chips.push(`Prioridad ${action.priority === 'high' ? 'alta' : action.priority === 'low' ? 'baja' : 'media'}`);
      break;
    case 'update_task':
      if (typeof action.completed === 'boolean') chips.push(action.completed ? 'Completar' : 'Reabrir');
      if (action.dueDate) chips.push(`Fecha ${action.dueDate}`);
      if (action.priority) chips.push(`Prioridad ${action.priority}`);
      break;
    case 'create_note':
      if (action.folderName) chips.push(`Carpeta ${action.folderName}`);
      if (action.courseName) chips.push(action.courseName);
      break;
    case 'create_course_note':
      chips.push(`Curso ${action.courseName}`);
      break;
    case 'create_event':
      chips.push(action.date);
      chips.push(
        action.startTime
          ? action.endTime
            ? `${fmtClock(action.startTime, timeFormat)} – ${fmtClock(action.endTime, timeFormat)}`
            : fmtClock(action.startTime, timeFormat)
          : 'Todo el día'
      );
      if (action.courseName) chips.push(action.courseName);
      break;
    case 'create_folder':
      chips.push('Carpeta de Notas');
      break;
    case 'add_schedule_block':
      chips.push(DAY_LABELS_FULL[action.day] || 'Lunes');
      chips.push(`${fmtClock(action.startTime, timeFormat)} – ${fmtClock(action.endTime, timeFormat)}`);
      if (action.room) chips.push(action.room);
      if (action.courseName) chips.push(action.courseName);
      break;
    case 'start_study_session':
      chips.push(action.mode === 'chrono' ? 'Cronómetro' : `Pomodoro · ${action.durationMinutes} min`);
      if (action.courseName) chips.push(action.courseName);
      chips.push(action.autoStart !== false ? 'Inicia al confirmar' : 'Preparar en Estudio');
      break;
    case 'create_course':
      chips.push('Espacio académico nuevo');
      break;
    case 'create_study_tool': {
      const deckLabel = DECK_META[action.toolMode]?.label || 'Mazo';
      chips.push(deckLabel);
      chips.push(`${action.items.length} elemento${action.items.length === 1 ? '' : 's'}`);
      chips.push(`${action.courseName} · ${action.topicTitle}`);
      break;
    }
    case 'log_habit':
      if (action.amount) {
        chips.push(action.metricKind === 'water' ? `+${action.amount} ml` : `+${action.amount} min`);
      } else {
        chips.push('Marcar hoy');
      }
      break;
  }
  return chips;
}

function getActionPreviewText(action: VoiceAppAction): string | null {
  if (action.type === 'create_note' || action.type === 'create_course_note') {
    return action.content ? action.content.slice(0, 140) : null;
  }
  if (action.type === 'create_task' || action.type === 'update_task' || action.type === 'create_event') {
    return action.description ? action.description.slice(0, 120) : null;
  }
  if (action.type === 'create_study_tool' && action.items.length > 0) {
    const first = action.items[0];
    const sample =
      String(first.q || first.a || first.text || first.concept || first.item || first.name || (Array.isArray(first.steps) ? first.steps.join(' → ') : '') || '').trim();
    return sample ? `Ej: «${sample.slice(0, 100)}»${action.items.length > 1 ? ` y ${action.items.length - 1} más` : ''}` : null;
  }
  return null;
}

export default function VoiceActionAgentModal({
  mode,
  initialTranscript = '',
  initialAudioDataUrl,
  sourceTitle,
  onClose,
}: VoiceActionAgentModalProps) {
  const app = useApp();
  const timeFormat = app.settings?.timeFormat || '24h';
  const [inputText, setInputText] = useState(initialTranscript);
  const [capturePhase, setCapturePhase] = useState<'idle' | 'opening' | 'recording' | 'stopping'>('idle');
  const listening = capturePhase === 'recording';
  const captureBusy = capturePhase !== 'idle';
  const [transcribing, setTranscribing] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const micSupported = Boolean(navigator.mediaDevices?.getUserMedia) && typeof MediaRecorder !== 'undefined';
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [plan, setPlan] = useState<VoiceActionPlan | null>(null);
  const [selectedIdx, setSelectedIdx] = useState<Set<number>>(new Set());
  const [applying, setApplying] = useState(false);

  const captureRef = useRef<CaptureSession | null>(null);
  const transcriptionRef = useRef<AbortController | null>(null);
  const [retryAudio, setRetryAudio] = useState<{ blob: Blob; action: CaptureAction; model?: string } | null>(null);
  const mountedRef = useRef(true);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const cleanupMedia = useCallback((capture: CaptureSession) => {
    if (captureRef.current !== capture) return;
    captureRef.current = null;
    if (capture.timer !== undefined) window.clearInterval(capture.timer);
    if (capture.watchdog !== undefined) window.clearTimeout(capture.watchdog);
    if (capture.recorder) {
      capture.recorder.ondataavailable = null;
      capture.recorder.onstop = null;
      capture.recorder.onerror = null;
      if (capture.recorder.state !== 'inactive') {
        try { capture.recorder.stop(); } catch { /* tracks are released below */ }
      }
    }
    capture.stream?.getTracks().forEach(track => track.stop());
  }, []);
  const runAnalysis = useCallback(
    async (textOverride?: string) => {
      const text = (textOverride ?? inputText).trim();
      if (text.length < 3) {
        setError('Dicta o escribe una instrucción antes de pulsar «Enviar».');
        return;
      }
      setAnalyzing(true);
      setError(null);
      setPlan(null);
      try {
        const result = await planVoiceActionsWithAi(
          text,
          {
            courses: app.courses,
            noteFolders: app.noteFolders,
            tasks: app.tasks,
            events: app.events,
            habits: app.habits,
          },
          mode,
        );
        if (!mountedRef.current) return;
        setPlan(result);
        setSelectedIdx(new Set(result.actions.map((_, idx) => idx)));
      } catch (err) {
        if (!mountedRef.current) return;
        const msg = err instanceof Error ? err.message : String(err);
        setError(msg || 'No se pudo procesar la orden en este momento.');
      } finally {
        if (mountedRef.current) setAnalyzing(false);
      }
    },
    [app.courses, app.events, app.habits, app.noteFolders, app.tasks, inputText, mode],
  );

  const runLocalAudio = useCallback(async (
    audio: Blob | string,
    action: CaptureAction,
    draft = '',
    retry?: { model?: string },
  ) => {
    if (transcriptionRef.current) return;
    const controller = new AbortController();
    transcriptionRef.current = controller;
    setTranscribing(true);
    setError(null);
    let model = retry?.model;
    try {
      if (!retry) model = await getLightestInstalledVoiceModel();
      controller.signal.throwIfAborted();
      const dataUrl = typeof audio === 'string' ? audio : await recorderBlobToDataUrl(audio);
      const result = await transcribeLocally(dataUrl, model, controller.signal);
      if (!mountedRef.current || controller.signal.aborted) return;
      const transcript = result.text?.trim();
      if (!transcript) throw new Error('No se reconoció voz. Intenta de nuevo o escribe tu orden.');
      const text = [draft.trim(), transcript].filter(Boolean).join(' ');
      setInputText(text);
      setRetryAudio(null);
      if (action === 'analyze') {
        await runAnalysis(text);
      } else {
        requestAnimationFrame(() => textareaRef.current?.focus());
      }
    } catch (err) {
      if (!mountedRef.current || controller.signal.aborted) return;
      const msg = typeof err === 'string' ? err : err instanceof Error ? err.message : '';
      if (audio instanceof Blob) setRetryAudio({ blob: audio, action, model });
      setError(msg || 'No se pudo transcribir el audio localmente.');
    } finally {
      if (transcriptionRef.current === controller) {
        transcriptionRef.current = null;
        if (mountedRef.current) setTranscribing(false);
      }
    }
  }, [runAnalysis]);

  const stopListening = useCallback((action: CaptureAction = 'none') => {
    const capture = captureRef.current;
    if (!capture) return;
    const recorder = capture.recorder;
    if (action === 'none') {
      cleanupMedia(capture);
      if (mountedRef.current) setCapturePhase('idle');
      return;
    }
    if (!recorder || recorder.state === 'inactive' || capture.action !== 'none') return;
    capture.action = action;
    if (capture.timer !== undefined) window.clearInterval(capture.timer);
    setCapturePhase('stopping');
    capture.watchdog = window.setTimeout(() => {
      if (captureRef.current === capture) recorder.onstop?.(new Event('stop'));
    }, 1800);
    try {
      recorder.stop();
    } catch {
      recorder.onstop?.(new Event('stop'));
    }
  }, [cleanupMedia]);

  const startListening = useCallback(async () => {
    if (!micSupported || captureRef.current || transcriptionRef.current || analyzing) return;
    const capture: CaptureSession = { action: 'none' };
    captureRef.current = capture;
    setCapturePhase('opening');
    setError(null);
    setPlan(null);
    setRecordSeconds(0);

    try {
      const stream = await requestRecorderMicrophone();
      if (captureRef.current !== capture || !mountedRef.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      capture.stream = stream;
      const preferredMime = ['audio/webm;codecs=opus', 'audio/webm'].find(mime => MediaRecorder.isTypeSupported(mime));
      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(stream, { mimeType: preferredMime, audioBitsPerSecond: 64000 });
      } catch {
        recorder = new MediaRecorder(stream);
      }
      capture.recorder = recorder;
      const chunks: Blob[] = [];
      recorder.ondataavailable = ev => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = () => {
        if (captureRef.current !== capture) return;
        const blob = new Blob(chunks, { type: recorder.mimeType || chunks[0]?.type || 'audio/webm' });
        cleanupMedia(capture);
        if (!mountedRef.current) return;
        setCapturePhase('idle');
        if (!blob.size) {
          setError('No se capturó audio. Habla un poco más o escribe tu orden.');
          return;
        }
        void runLocalAudio(blob, capture.action === 'analyze' ? 'analyze' : 'transcribe', inputText);
      };
      recorder.onerror = () => {
        if (captureRef.current !== capture || capture.watchdog !== undefined) return;
        capture.watchdog = window.setTimeout(() => recorder.onstop?.(new Event('stop')), 1800);
      };
      recorder.start(1000);
      setRetryAudio(null);
      setCapturePhase('recording');
      const startedAt = performance.now();
      capture.timer = window.setInterval(() => {
        const elapsed = Math.min(MAX_QUICK_RECORD_SECONDS, Math.floor((performance.now() - startedAt) / 1000));
        setRecordSeconds(elapsed);
        if (elapsed >= MAX_QUICK_RECORD_SECONDS) stopListening('transcribe');
      }, 1000);
    } catch {
      if (captureRef.current !== capture) return;
      cleanupMedia(capture);
      setCapturePhase('idle');
      setError('No se pudo activar el micrófono. Verifica el permiso o escribe tu orden.');
    }
  }, [analyzing, cleanupMedia, inputText, micSupported, runLocalAudio, stopListening]);
  // Initial behavior based on mode
  useEffect(() => {
    mountedRef.current = true;
    if (mode === 'audio_analysis') {
      if (initialTranscript.trim().length >= 3) {
        void runAnalysis(initialTranscript);
      } else if (initialAudioDataUrl) {
        void runLocalAudio(initialAudioDataUrl, 'analyze');
      }
    }
    return () => {
      mountedRef.current = false;
      transcriptionRef.current?.abort();
      transcriptionRef.current = null;
      stopListening('none');
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        stopListening('none');
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose, stopListening]);

  const toggleIndex = (idx: number) => {
    setSelectedIdx(prev => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const updateActionTitle = (idx: number, nextVal: string) => {
    setPlan(prev => {
      if (!prev) return prev;
      const actions = prev.actions.map((act, i) => {
        if (i !== idx) return act;
        if (act.type === 'create_folder' || act.type === 'create_course') return { ...act, name: nextVal };
        if (act.type === 'log_habit') return { ...act, habitName: nextVal };
        return { ...act, title: nextVal };
      });
      return { ...prev, actions };
    });
  };

  const handleApply = () => {
    if (!plan || applying) return;
    const chosen = plan.actions.filter((_, idx) => selectedIdx.has(idx));
    if (chosen.length === 0) {
      toast('Selecciona al menos una acción para aplicar.');
      return;
    }
    setApplying(true);
    try {
      const res = executeVoiceActions(chosen, {
        courses: app.courses,
        noteFolders: app.noteFolders,
        tasks: app.tasks,
        habits: app.habits,
        addTask: app.addTask,
        updateTask: app.updateTask,
        addNote: app.addNote,
        addNoteFolder: app.addNoteFolder,
        addEvent: app.addEvent,
        addCourse: app.addCourse,
        updateCourse: app.updateCourse,
        addHabit: app.addHabit,
        recordHabitMetric: app.recordHabitMetric,
        updateHabit: app.updateHabit,
        updateSettings: app.updateSettings,
        setSessionType: app.setSessionType,
        setSessionTime: app.setSessionTime,
        setIsTimerActive: app.setIsTimerActive,
        setNavigateTo: app.setNavigateTo,
      });
      if (res.applied > 0) {
        toast.success(
          res.applied === 1
            ? `Ejecutado: ${res.details[0]}`
            : `${res.applied} acciones ejecutadas en West`,
        );
        onClose();
      } else {
        toast('No hubo cambios nuevos por aplicar.');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudieron ejecutar las acciones.');
    } finally {
      setApplying(false);
    }
  };

  const selectedCount = plan ? plan.actions.filter((_, i) => selectedIdx.has(i)).length : 0;

  const areaCounts = useMemo(() => {
    if (!plan) return [];
    const map = new Map<string, { area: string; count: number; color: string }>();
    plan.actions.forEach((act, idx) => {
      if (!selectedIdx.has(idx)) return;
      const meta = ACTION_META[act.type];
      const existing = map.get(meta.area);
      if (existing) existing.count++;
      else map.set(meta.area, { area: meta.area, count: 1, color: meta.color });
    });
    return Array.from(map.values());
  }, [plan, selectedIdx]);

  return createPortal(
    <div
      role="presentation"
      onClick={() => {
        stopListening('none');
        onClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 100070,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 18,
        background: 'rgba(0, 0, 0, 0.58)',
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={mode === 'quick_order' ? 'Orden rápida' : 'Usar audio en la aplicación'}
        onClick={e => e.stopPropagation()}
        style={{
          width: 636,
          maxWidth: 'calc(100vw - 28px)',
          maxHeight: 'min(86vh, 740px)',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: 18,
          background:
            'radial-gradient(ellipse at top right, color-mix(in srgb, var(--accent) 8%, transparent), transparent 58%), var(--canvas)',
          border: '1px solid color-mix(in srgb, var(--accent) 20%, var(--line-strong, var(--line)))',
          boxShadow: '0 32px 84px rgba(0, 0, 0, 0.62)',
          overflow: 'hidden',
          color: 'var(--ink)',
        }}
      >
        {/* Header */}
        <header
          style={{
            padding: '16px 20px 14px',
            borderBottom: '1px solid var(--line)',
            background: 'color-mix(in srgb, var(--surface-1) 64%, transparent)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 11, minWidth: 0 }}>
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 10,
                background: 'color-mix(in srgb, var(--accent) 13%, var(--surface-1))',
                border: '1px solid color-mix(in srgb, var(--accent) 32%, var(--line))',
                color: 'var(--accent)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              {mode === 'quick_order' ? <AudioLines size={16} /> : <Layers size={16} />}
            </div>
            <div style={{ minWidth: 0 }}>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 650, letterSpacing: '-0.015em', color: 'var(--ink)', lineHeight: 1.3 }}>
                {mode === 'quick_order' ? 'Orden rápida' : 'Usar audio en West'}
              </h3>
              <p style={{ margin: '2px 0 0', fontSize: 11.5, color: 'var(--ink-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {mode === 'quick_order'
                  ? 'Tareas, horario, eventos, notas, cursos, flashcards, Pomodoro y hábitos en una sola orden'
                  : sourceTitle
                    ? `Analizando «${sourceTitle}»`
                    : 'Convierte tu grabación en acciones confirmadas en West'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              stopListening('none');
              onClose();
            }}
            aria-label="Cerrar"
            style={{
              width: 30,
              height: 30,
              borderRadius: 8,
              border: '1px solid transparent',
              background: 'transparent',
              color: 'var(--ink-3)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <X size={16} />
          </button>
        </header>

        {/* Body */}
        <div
          className="custom-scroll"
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            padding: '15px 20px 18px',
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
          }}
        >
          {/* Voice + Editable Text Instruction Panel */}
          {mode === 'quick_order' && (
            <div
              data-quick-order-panel="true"
              style={{
                padding: 15,
                borderRadius: 14,
                border: listening
                  ? '1px solid color-mix(in srgb, #ef4444 48%, var(--line))'
                  : '1px solid color-mix(in srgb, var(--accent) 18%, var(--line))',
                background: listening
                  ? 'linear-gradient(180deg, color-mix(in srgb, #ef4444 7%, var(--surface-1)), var(--surface-1))'
                  : 'linear-gradient(180deg, color-mix(in srgb, var(--accent) 4%, var(--surface-1)), var(--surface-1))',
                display: 'flex',
                flexDirection: 'column',
                gap: 11,
                transition: 'border-color 160ms ease, background 160ms ease',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '4px 10px',
                    borderRadius: 999,
                    background: 'color-mix(in srgb, var(--ink) 4%, var(--canvas))',
                    border: '1px solid var(--line-soft, var(--line))',
                  }}
                >
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: '50%',
                      background: listening ? '#ef4444' : transcribing ? '#f59e0b' : '#10b981',
                      boxShadow: listening
                        ? '0 0 0 4px rgba(239,68,68,0.22)'
                        : transcribing
                          ? '0 0 0 3px rgba(245,158,11,0.18)'
                          : 'none',
                    }}
                  />
                  <span role={listening ? undefined : 'status'} style={{ fontSize: 11.5, fontWeight: 620, color: listening ? 'var(--ink)' : 'var(--ink-2)' }}>
                    {listening
                      ? `Escuchando… ${String(Math.floor(recordSeconds / 60)).padStart(2, '0')}:${String(recordSeconds % 60).padStart(2, '0')}`
                      : capturePhase === 'opening'
                        ? 'Abriendo micrófono…'
                        : capturePhase === 'stopping'
                          ? 'Finalizando…'
                          : transcribing
                            ? 'Transcribiendo en el equipo…'
                            : 'Escribe o dicta una orden'}
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                  {micSupported && (
                    listening ? (
                      <>
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={() => stopListening('transcribe')}
                          style={{ height: 31, minHeight: 31, padding: '0 11px', fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap' }}
                        >
                          <Square size={10.5} /> Transcribir para editar
                        </button>
                        <button
                          type="button"
                          className="btn-primary"
                          onClick={() => stopListening('analyze')}
                          style={{ height: 31, minHeight: 31, padding: '0 12px', fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap' }}
                        >
                          <Send size={11.5} /> Enviar directo
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="btn-secondary"
                        disabled={captureBusy || transcribing || analyzing}
                        onClick={() => void startListening()}
                        style={{ height: 31, minHeight: 31, padding: '0 12px', fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}
                      >
                        <Mic size={12.5} style={{ color: 'var(--accent)' }} /> Dictar por voz
                      </button>
                    )
                  )}
                </div>
              </div>

              <textarea
                ref={textareaRef}
                value={inputText}
                readOnly={captureBusy || transcribing || analyzing}
                aria-label="Instrucción"
                onChange={e => {
                  setInputText(e.target.value);
                  setPlan(null);
                }}
                onKeyDown={e => {
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !captureBusy && !analyzing && !transcribing && inputText.trim().length >= 3) {
                    e.preventDefault();
                    void runAnalysis();
                  }
                }}
                rows={3}
                placeholder="Ej: «Crea una tarea de Física para el viernes, añade 6 flashcards de cinemática en Física y programa un Pomodoro de 35 minutos»"
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  padding: '10px 12px',
                  borderRadius: 9,
                  border: '1px solid var(--line)',
                  background: 'var(--canvas)',
                  color: 'var(--ink)',
                  fontSize: 12.8,
                  lineHeight: 1.5,
                  resize: 'vertical',
                  outline: 'none',
                }}
              />

              {/* Quick suggestion pills when empty */}
              {!inputText.trim() && !captureBusy && !transcribing && !analyzing && !plan && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {QUICK_EXAMPLES.map(ex => (
                    <button
                      key={ex}
                      type="button"
                      className="unstyled-btn"
                      onClick={() => setInputText(ex)}
                      style={{
                        padding: '4px 9px',
                        borderRadius: 999,
                        border: '1px solid var(--line)',
                        background: 'var(--canvas)',
                        color: 'var(--ink-3)',
                        fontSize: 11,
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      {ex}
                    </button>
                  ))}
                </div>
              )}

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, color: '#10b981' }}>
                  <ShieldCheck size={12.5} />
                  Dictado local · Gemini interpreta el texto al enviarlo
                </span>

                {!listening && (
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <kbd
                      style={{
                        padding: '3px 7px',
                        borderRadius: 6,
                        border: '1px solid var(--line)',
                        background: 'var(--canvas)',
                        fontSize: 10.5,
                        fontFamily: 'var(--font-mono)',
                        color: 'var(--ink-3)',
                      }}
                    >
                      Ctrl + Enter
                    </kbd>
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={captureBusy || analyzing || transcribing || inputText.trim().length < 3}
                      onClick={() => void runAnalysis()}
                      style={{
                        height: 32,
                        minHeight: 32,
                        padding: '0 15px',
                        fontSize: 12,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {analyzing ? (
                        <>
                          <Loader2 size={13} className="animate-spin" /> Procesando…
                        </>
                      ) : (
                        <>
                          <Send size={12.5} /> Enviar
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Error banner */}
          {error && (
            <div
              role="alert"
              style={{
                padding: '10px 13px',
                borderRadius: 10,
                border: '1px solid color-mix(in srgb, #ef4444 36%, var(--line))',
                background: 'color-mix(in srgb, #ef4444 8%, var(--surface-1))',
                fontSize: 12,
                color: 'var(--ink)',
                lineHeight: 1.5,
              }}
            >
              <div>{error}</div>
              {retryAudio && !captureBusy && !transcribing && !analyzing && (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => void runLocalAudio(retryAudio.blob, retryAudio.action, inputText, retryAudio)}
                  style={{ marginTop: 8, fontSize: 12 }}
                >
                  Reintentar dictado
                </button>
              )}
            </div>
          )}

          {/* Analyzing / Transcribing state */}
          {(analyzing || transcribing) && (
            <div
              style={{
                padding: '26px 18px',
                borderRadius: 12,
                border: '1px solid var(--line)',
                background: 'var(--surface-1)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 9,
                textAlign: 'center',
              }}
            >
              <Loader2 size={20} className="animate-spin" style={{ color: 'var(--accent)' }} />
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink)' }}>
                {transcribing
                  ? 'Transcribiendo tu grabación…'
                  : 'Preparando panel de acciones para tu espacio West…'}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--ink-3)' }}>
                {transcribing
                  ? 'Procesando el audio en tu equipo.'
                  : 'Analizando cursos, horario, tareas, herramientas y hábitos.'}
              </div>
            </div>
          )}

          {/* Dashboard "Qué hará West" */}
          {!analyzing && !transcribing && plan && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: 12,
                  border: '1px solid color-mix(in srgb, var(--accent) 28%, var(--line))',
                  background: 'color-mix(in srgb, var(--accent) 6%, var(--surface-1))',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', fontFamily: 'var(--font-mono)', color: 'var(--accent)' }}>
                    Qué hará West
                  </span>
                  {areaCounts.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                      {areaCounts.map(a => (
                        <span
                          key={a.area}
                          style={{
                            padding: '2px 8px',
                            borderRadius: 999,
                            fontSize: 10.5,
                            fontWeight: 600,
                            color: a.color,
                            background: `color-mix(in srgb, ${a.color} 12%, var(--canvas))`,
                            border: `1px solid color-mix(in srgb, ${a.color} 28%, transparent)`,
                          }}
                        >
                          {a.count} {a.area}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--ink-2)', lineHeight: 1.5 }}>{plan.summary}</div>
              </div>

              {plan.actions.length === 0 ? (
                <div
                  style={{
                    padding: '20px 14px',
                    borderRadius: 10,
                    border: '1px dashed var(--line)',
                    textAlign: 'center',
                    fontSize: 12.5,
                    color: 'var(--ink-3)',
                  }}
                >
                  No se detectaron acciones concretas en la instrucción. Intenta especificar qué deseas crear o programar.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {plan.actions.map((action, idx) => {
                    const meta = ACTION_META[action.type];
                    const Icon = meta.Icon;
                    const checked = selectedIdx.has(idx);
                    const chips = getActionChips(action, timeFormat);
                    const preview = getActionPreviewText(action);
                    return (
                      <div
                        key={idx}
                        style={{
                          padding: '11px 13px',
                          borderRadius: 11,
                          border: checked
                            ? `1px solid color-mix(in srgb, ${meta.color} 44%, var(--line))`
                            : '1px solid var(--line)',
                          background: checked
                            ? `color-mix(in srgb, ${meta.color} 5%, var(--surface-1))`
                            : 'var(--surface-1)',
                          display: 'flex',
                          alignItems: 'flex-start',
                          gap: 11,
                          opacity: checked ? 1 : 0.62,
                          transition: 'border-color 140ms ease, background-color 140ms ease, opacity 140ms ease',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleIndex(idx)}
                          aria-label={`Seleccionar ${meta.label}`}
                          style={{
                            width: 16,
                            height: 16,
                            marginTop: 3,
                            accentColor: meta.color,
                            cursor: 'pointer',
                            flexShrink: 0,
                          }}
                        />
                        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                                padding: '2px 8px',
                                borderRadius: 999,
                                fontSize: 10.5,
                                fontWeight: 620,
                                color: meta.color,
                                background: `color-mix(in srgb, ${meta.color} 12%, transparent)`,
                                border: `1px solid color-mix(in srgb, ${meta.color} 30%, transparent)`,
                              }}
                            >
                              <Icon size={11} />
                              {meta.label}
                            </span>
                            <span style={{ fontSize: 10.5, color: 'var(--ink-3)', fontFamily: 'var(--font-mono)' }}>
                              → {meta.area}
                            </span>
                          </div>

                          <input
                            type="text"
                            value={getActionPrimaryTitle(action)}
                            onChange={e => updateActionTitle(idx, e.target.value)}
                            aria-label="Título de la acción"
                            style={{
                              width: '100%',
                              boxSizing: 'border-box',
                              padding: '4px 8px',
                              borderRadius: 7,
                              border: '1px solid transparent',
                              background: 'transparent',
                              color: 'var(--ink)',
                              fontSize: 13.5,
                              fontWeight: 600,
                              outline: 'none',
                            }}
                            onFocus={e => {
                              e.currentTarget.style.borderColor = 'var(--line-strong)';
                              e.currentTarget.style.background = 'var(--canvas)';
                            }}
                            onBlur={e => {
                              e.currentTarget.style.borderColor = 'transparent';
                              e.currentTarget.style.background = 'transparent';
                            }}
                          />

                          {chips.length > 0 && (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, paddingLeft: 6 }}>
                              {chips.map((chip, ci) => (
                                <span
                                  key={ci}
                                  style={{
                                    padding: '2px 7px',
                                    borderRadius: 6,
                                    background: 'var(--canvas)',
                                    border: '1px solid var(--line)',
                                    fontSize: 11,
                                    color: 'var(--ink-2)',
                                    fontFamily: 'var(--font-mono)',
                                  }}
                                >
                                  {chip}
                                </span>
                              ))}
                            </div>
                          )}

                          {preview && (
                            <div style={{ fontSize: 11.5, color: 'var(--ink-3)', lineHeight: 1.45, paddingLeft: 8 }}>
                              {preview}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <footer
          style={{
            padding: '12px 20px 14px',
            borderTop: '1px solid var(--line)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            background: 'var(--surface-1)',
          }}
        >
          <span style={{ fontSize: 11.5, color: 'var(--ink-3)' }}>
            {plan && plan.actions.length > 0
              ? `${selectedCount} de ${plan.actions.length} acciones listas`
              : mode === 'quick_order' && listening
                ? 'Detén para editar o pulsa «Enviar directo»'
                : 'Revisa las acciones antes de aplicarlas'}
          </span>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                stopListening('none');
                onClose();
              }}
              style={{ height: 34, minHeight: 34, padding: '0 14px', fontSize: 12.5 }}
            >
              Cancelar
            </button>

            {plan && plan.actions.length > 0 && (
              <button
                type="button"
                className="btn-primary"
                disabled={selectedCount === 0 || applying}
                onClick={handleApply}
                style={{
                  height: 34,
                  minHeight: 34,
                  padding: '0 16px',
                  fontSize: 12.5,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <Check size={14} />
                <span>
                  {applying ? 'Ejecutando…' : `Confirmar y ejecutar (${selectedCount})`}
                </span>
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
