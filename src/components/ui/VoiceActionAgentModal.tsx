import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AudioLines,
  Calendar,
  Check,
  CheckSquare,
  FolderPlus,
  Layers,
  Loader2,
  Mic,
  NotebookPen,
  RefreshCw,
  ShieldCheck,
  Square,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useApp } from '../../store/AppContext';
import {
  executeVoiceActions,
  planVoiceActionsWithAi,
  planVoiceAudioWithAi,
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
  { label: string; color: string; Icon: React.ComponentType<{ size?: number }> }
> = {
  create_task: { label: 'Nueva tarea', color: '#10b981', Icon: CheckSquare },
  update_task: { label: 'Actualizar tarea', color: '#3b82f6', Icon: RefreshCw },
  create_note: { label: 'Nueva nota', color: '#d4822a', Icon: NotebookPen },
  create_course_note: { label: 'Apunte de curso', color: '#8b5cf6', Icon: Layers },
  create_event: { label: 'Evento', color: '#ec4899', Icon: Calendar },
  create_folder: { label: 'Nueva carpeta', color: '#0ea5e9', Icon: FolderPlus },
};

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer el audio grabado.'));
    reader.onload = () => resolve(String(reader.result || ''));
    reader.readAsDataURL(blob);
  });
}

function getActionPrimaryTitle(action: VoiceAppAction): string {
  switch (action.type) {
    case 'create_folder':
      return action.name;
    case 'update_task':
      return action.title || `Tarea #${action.taskId.slice(-6)}`;
    default:
      return action.title;
  }
}

function getActionSubtitle(action: VoiceAppAction): string {
  switch (action.type) {
    case 'create_task':
      return [
        action.courseName ? `Curso: ${action.courseName}` : 'General',
        action.dueDate ? `Entrega: ${action.dueDate}` : null,
        action.priority ? `Prioridad ${action.priority === 'high' ? 'alta' : action.priority === 'low' ? 'baja' : 'media'}` : null,
      ]
        .filter(Boolean)
        .join(' · ');
    case 'update_task':
      return [
        typeof action.completed === 'boolean'
          ? action.completed
            ? 'Marcar completada'
            : 'Reabrir tarea'
          : null,
        action.dueDate ? `Nueva fecha: ${action.dueDate}` : null,
        action.priority ? `Prioridad: ${action.priority}` : null,
        action.description ? action.description.slice(0, 72) : null,
      ]
        .filter(Boolean)
        .join(' · ');
    case 'create_note':
      return [
        action.folderName ? `Carpeta: ${action.folderName}` : null,
        action.courseName ? `Curso: ${action.courseName}` : null,
        action.content ? action.content.slice(0, 96) : null,
      ]
        .filter(Boolean)
        .join(' · ');
    case 'create_course_note':
      return [`Curso: ${action.courseName}`, action.content ? action.content.slice(0, 96) : null]
        .filter(Boolean)
        .join(' · ');
    case 'create_event':
      return [
        action.date,
        action.startTime ? (action.endTime ? `${action.startTime}–${action.endTime}` : action.startTime) : 'Todo el día',
        action.courseName ? `Curso: ${action.courseName}` : null,
      ]
        .filter(Boolean)
        .join(' · ');
    case 'create_folder':
      return 'Se creará en tus carpetas de Notas';
  }
}

export default function VoiceActionAgentModal({
  mode,
  initialTranscript = '',
  initialAudioDataUrl,
  sourceTitle,
  onClose,
}: VoiceActionAgentModalProps) {
  const app = useApp();
  const [inputText, setInputText] = useState(initialTranscript);
  const [listening, setListening] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [micSupported, setMicSupported] = useState(
    () => typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia) && typeof MediaRecorder !== 'undefined',
  );
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [plan, setPlan] = useState<VoiceActionPlan | null>(null);
  const [selectedIdx, setSelectedIdx] = useState<Set<number>>(new Set());
  const [applying, setApplying] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const analyzeOnStopRef = useRef(false);
  const mountedRef = useRef(true);

  const cleanupMedia = useCallback(() => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    try {
      mediaStreamRef.current?.getTracks().forEach(t => t.stop());
    } catch {
      /* ignore */
    }
    mediaStreamRef.current = null;
    mediaRecorderRef.current = null;
  }, []);

  const runAnalysis = useCallback(
    async (textOverride?: string) => {
      const text = (textOverride ?? inputText).trim();
      if (text.length < 3) {
        setError('Di o escribe una orden o asegúrate de tener una transcripción para analizar.');
        return;
      }
      setAnalyzing(true);
      setError(null);
      try {
        const result = await planVoiceActionsWithAi(
          text,
          {
            courses: app.courses,
            noteFolders: app.noteFolders,
            tasks: app.tasks,
            events: app.events,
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
    [app.courses, app.events, app.noteFolders, app.tasks, inputText, mode],
  );

  const runAudioAnalysis = useCallback(
    async (audioDataUrl: string) => {
      if (!audioDataUrl) {
        setError('No se capturó audio suficiente. Intenta hablar un poco más o escribe tu orden.');
        return;
      }
      setAnalyzing(true);
      setError(null);
      try {
        const result = await planVoiceAudioWithAi(
          audioDataUrl,
          {
            courses: app.courses,
            noteFolders: app.noteFolders,
            tasks: app.tasks,
            events: app.events,
          },
          mode,
        );
        if (!mountedRef.current) return;
        if (result.transcript) {
          setInputText(result.transcript);
        }
        setPlan(result);
        setSelectedIdx(new Set(result.actions.map((_, idx) => idx)));
      } catch (err) {
        if (!mountedRef.current) return;
        const msg = err instanceof Error ? err.message : String(err);
        setError(msg || 'No se pudo analizar el audio en este momento.');
      } finally {
        if (mountedRef.current) setAnalyzing(false);
      }
    },
    [app.courses, app.events, app.noteFolders, app.tasks, mode],
  );

  const stopListening = useCallback(
    (triggerAnalyze = false) => {
      analyzeOnStopRef.current = triggerAnalyze;
      const rec = mediaRecorderRef.current;
      if (rec && rec.state !== 'inactive') {
        try {
          rec.stop();
        } catch {
          cleanupMedia();
        }
      } else {
        cleanupMedia();
      }
      setListening(false);
    },
    [cleanupMedia],
  );

  const startListening = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setMicSupported(false);
      return;
    }
    stopListening(false);
    setError(null);
    setPlan(null);
    setRecordSeconds(0);
    audioChunksRef.current = [];
    analyzeOnStopRef.current = false;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (!mountedRef.current) {
        stream.getTracks().forEach(t => t.stop());
        return;
      }
      mediaStreamRef.current = stream;
      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      const recorder = preferredMime ? new MediaRecorder(stream, { mimeType: preferredMime }) : new MediaRecorder(stream);
      recorder.ondataavailable = ev => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };
      recorder.onstop = async () => {
        const shouldAnalyze = analyzeOnStopRef.current;
        const chunks = audioChunksRef.current.slice();
        audioChunksRef.current = [];
        cleanupMedia();
        if (!mountedRef.current || !shouldAnalyze) return;
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 400) {
          setError('La grabación fue demasiado breve. Habla un poco más o escribe tu orden abajo.');
          return;
        }
        try {
          const dataUrl = await blobToDataUrl(blob);
          await runAudioAnalysis(dataUrl);
        } catch (err) {
          if (mountedRef.current) {
            setError(err instanceof Error ? err.message : 'No se pudo procesar el audio grabado.');
          }
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start(200);
      setListening(true);
      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds(s => s + 1);
      }, 1000);
    } catch {
      cleanupMedia();
      setListening(false);
      setError('No se pudo activar el micrófono. Verifica el permiso o escribe tu orden abajo.');
    }
  }, [cleanupMedia, runAudioAnalysis, stopListening]);

  // Initial behavior based on mode
  useEffect(() => {
    mountedRef.current = true;
    if (mode === 'audio_analysis') {
      if (initialTranscript.trim().length >= 3) {
        void runAnalysis(initialTranscript);
      } else if (initialAudioDataUrl) {
        void runAudioAnalysis(initialAudioDataUrl);
      }
    } else if (mode === 'quick_order') {
      void startListening();
    }
    return () => {
      mountedRef.current = false;
      stopListening(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keyboard Escape close
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        stopListening(false);
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose, stopListening]);

  const handleStopAndAnalyze = () => {
    stopListening(true);
  };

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
        if (act.type === 'create_folder') return { ...act, name: nextVal };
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
        addTask: app.addTask,
        updateTask: app.updateTask,
        addNote: app.addNote,
        addNoteFolder: app.addNoteFolder,
        addEvent: app.addEvent,
      });
      if (res.applied > 0) {
        toast.success(
          res.applied === 1
            ? `Aplicado: ${res.details[0]}`
            : `${res.applied} acciones aplicadas en West`,
        );
        onClose();
      } else {
        toast('No hubo cambios nuevos por aplicar.');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudieron aplicar las acciones.');
    } finally {
      setApplying(false);
    }
  };

  const selectedCount = plan ? plan.actions.filter((_, i) => selectedIdx.has(i)).length : 0;

  return createPortal(
    <div
      role="presentation"
      onClick={() => {
        stopListening(false);
        onClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10060,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 18,
        background: 'rgba(0, 0, 0, 0.56)',
        backdropFilter: 'blur(6px)',
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={mode === 'quick_order' ? 'Orden rápida por voz' : 'Usar audio en la aplicación'}
        onClick={e => e.stopPropagation()}
        style={{
          width: mode === 'quick_order' ? 500 : 580,
          maxWidth: 'calc(100vw - 28px)',
          maxHeight: 'min(84vh, 690px)',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: 16,
          background: 'var(--canvas)',
          border: '1px solid var(--line)',
          boxShadow: '0 26px 70px rgba(0, 0, 0, 0.55)',
          overflow: 'hidden',
          color: 'var(--ink)',
        }}
      >
        {/* Header */}
        <header
          style={{
            padding: '16px 20px 14px',
            borderBottom: '1px solid var(--line)',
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
              <h3
                style={{
                  margin: 0,
                  fontSize: 15,
                  fontWeight: 650,
                  letterSpacing: '-0.015em',
                  color: 'var(--ink)',
                  lineHeight: 1.3,
                }}
              >
                {mode === 'quick_order' ? 'Orden rápida' : 'Usar audio en la aplicación'}
              </h3>
              <p
                style={{
                  margin: '2px 0 0',
                  fontSize: 11.5,
                  color: 'var(--ink-3)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {mode === 'quick_order'
                  ? 'Habla o escribe para crear tareas, notas, apuntes o eventos al instante'
                  : sourceTitle
                    ? `Analizando «${sourceTitle}»`
                    : 'Convierte tu grabación en tareas, apuntes o eventos confirmados'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              stopListening(false);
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
            padding: '16px 20px 18px',
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
          }}
        >
          {/* Non-destructive guarantee pill */}
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 7,
              alignSelf: 'flex-start',
              padding: '4px 10px',
              borderRadius: 999,
              border: '1px solid color-mix(in srgb, #10b981 28%, var(--line))',
              background: 'color-mix(in srgb, #10b981 9%, var(--surface-1))',
              color: '#10b981',
              fontSize: 11,
              fontWeight: 560,
            }}
          >
            <ShieldCheck size={13} />
            <span>Solo crea y actualiza con tu confirmación · nunca elimina datos</span>
          </div>

          {/* Voice / Text Capture Panel (Quick Order mode) */}
          {mode === 'quick_order' && (
            <div
              style={{
                padding: 14,
                borderRadius: 12,
                border: listening
                  ? '1px solid color-mix(in srgb, var(--accent) 55%, var(--line))'
                  : '1px solid var(--line)',
                background: 'var(--surface-1)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: '50%',
                      background: listening ? '#ef4444' : 'var(--ink-3)',
                      boxShadow: listening ? '0 0 0 4px rgba(239,68,68,0.18)' : 'none',
                    }}
                  />
                  <span style={{ fontSize: 12, fontWeight: 600, color: listening ? 'var(--ink)' : 'var(--ink-2)' }}>
                    {listening
                      ? `Grabando tu orden… ${String(Math.floor(recordSeconds / 60)).padStart(2, '0')}:${String(recordSeconds % 60).padStart(2, '0')}`
                      : micSupported
                        ? 'Micrófono en pausa'
                        : 'Micrófono no disponible · escribe tu orden'}
                  </span>
                </div>

                {micSupported && (
                  <button
                    type="button"
                    className={listening ? 'btn-primary' : 'btn-secondary'}
                    onClick={listening ? handleStopAndAnalyze : () => void startListening()}
                    style={{
                      height: 30,
                      minHeight: 30,
                      padding: '0 11px',
                      fontSize: 11.5,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                    }}
                  >
                    {listening ? (
                      <>
                        <Square size={11} /> Detener y procesar
                      </>
                    ) : (
                      <>
                        <Mic size={12.5} /> Grabar orden
                      </>
                    )}
                  </button>
                )}
              </div>

              <textarea
                value={inputText}
                onChange={e => {
                  if (listening) stopListening(false);
                  setInputText(e.target.value);
                }}
                rows={3}
                placeholder="Ej: «Crea una tarea de Cálculo para el viernes: entregar guía 4, y añade un evento de examen el lunes a las 10:00»"
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  padding: '10px 12px',
                  borderRadius: 9,
                  border: '1px solid var(--line)',
                  background: 'var(--canvas)',
                  color: 'var(--ink)',
                  fontSize: 12.5,
                  lineHeight: 1.5,
                  resize: 'vertical',
                  outline: 'none',
                }}
              />

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                {!listening && (
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={analyzing || inputText.trim().length < 3}
                    onClick={() => void runAnalysis()}
                    style={{
                      height: 32,
                      minHeight: 32,
                      padding: '0 14px',
                      fontSize: 12,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                    }}
                  >
                    {analyzing ? (
                      <>
                        <Loader2 size={13} className="animate-spin" /> Analizando…
                      </>
                    ) : (
                      <>
                        <Layers size={13} /> Preparar acciones
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Error banner */}
          {error && (
            <div
              role="alert"
              style={{
                padding: '11px 13px',
                borderRadius: 10,
                border: '1px solid color-mix(in srgb, #ef4444 36%, var(--line))',
                background: 'color-mix(in srgb, #ef4444 8%, var(--surface-1))',
                fontSize: 12,
                color: 'var(--ink)',
                lineHeight: 1.5,
              }}
            >
              {error}
            </div>
          )}

          {/* Analyzing state */}
          {analyzing && (
            <div
              style={{
                padding: '28px 18px',
                borderRadius: 12,
                border: '1px solid var(--line)',
                background: 'var(--surface-1)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 10,
                textAlign: 'center',
              }}
            >
              <Loader2 size={20} className="animate-spin" style={{ color: 'var(--accent)' }} />
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink)' }}>
                Interpretando con tus cursos, carpetas y tareas…
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--ink-3)' }}>
                Preparando propuestas listas para revisar antes de guardar.
              </div>
            </div>
          )}

          {/* Proposed Actions List */}
          {!analyzing && plan && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div
                style={{
                  padding: '10px 13px',
                  borderRadius: 10,
                  border: '1px solid var(--line)',
                  background: 'var(--surface-1)',
                  fontSize: 12.5,
                  color: 'var(--ink-2)',
                  lineHeight: 1.5,
                }}
              >
                {plan.summary}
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
                  No se detectaron acciones concretas (tareas, notas, apuntes o eventos) en este texto.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {plan.actions.map((action, idx) => {
                    const meta = ACTION_META[action.type];
                    const Icon = meta.Icon;
                    const checked = selectedIdx.has(idx);
                    const subtitle = getActionSubtitle(action);
                    return (
                      <div
                        key={idx}
                        style={{
                          padding: '11px 13px',
                          borderRadius: 11,
                          border: checked
                            ? '1px solid color-mix(in srgb, var(--accent) 44%, var(--line))'
                            : '1px solid var(--line)',
                          background: checked
                            ? 'color-mix(in srgb, var(--accent) 5%, var(--surface-1))'
                            : 'var(--surface-1)',
                          display: 'flex',
                          alignItems: 'flex-start',
                          gap: 11,
                          transition: 'border-color 140ms ease, background-color 140ms ease',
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
                            accentColor: 'var(--accent)',
                            cursor: 'pointer',
                            flexShrink: 0,
                          }}
                        />
                        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 5 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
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

                          {subtitle && (
                            <div style={{ fontSize: 11.5, color: 'var(--ink-3)', lineHeight: 1.45, paddingLeft: 8 }}>
                              {subtitle}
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
              ? `${selectedCount} de ${plan.actions.length} seleccionadas`
              : mode === 'quick_order' && listening
                ? 'Pulsa «Detener y procesar» al terminar'
                : 'Revisa antes de aplicar'}
          </span>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                stopListening(false);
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
                  {applying
                    ? 'Aplicando…'
                    : `Aplicar seleccionadas (${selectedCount})`}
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
