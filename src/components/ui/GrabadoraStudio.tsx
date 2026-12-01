import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import './recorder-studio.css';
import {
  AudioLines, Mic, Square, Play, Pause, Trash2, Download, RefreshCw,
  Check, FileCheck, AlertCircle, FileText, Sliders, X,
  Bookmark, AlignLeft, ListOrdered, Search, NotebookPen, Subtitles,
  Pencil, RotateCcw, RotateCw, Layers,
} from 'lucide-react';
import {
  deleteVoiceClip, loadVoiceClipAudio, loadVoiceClips, saveVoiceClip, updateVoiceClips, type VoiceClipMeta,
} from '../../lib/voiceClipStore';
import { fmtClock, useApp } from '../../store/AppContext';
import { usePluginsStore } from '../../lib/pluginsStore';
import VoiceActionAgentModal from './VoiceActionAgentModal';
import WestSelect from './WestSelect';
import {
  alignAllSegments,
  analyzeDecodedBuffer,
  createStudioCaptureChain,
  encodeWav16kMono,
  exportTranscriptSrt,
  findActiveWordAtTime,
  type AudioBookmark,
  type SpeechRegion,
  type StudioCaptureChain,
  type TranscriptSegment,
} from '../../lib/audioRecorderEngine';
import toast from 'react-hot-toast';

type TranscriptViewMode = 'timestamps' | 'flow';

const VOICE_VIEW_MODE_KEY = 'west_recorder_view_mode_v1';
const VOICE_WHISPER_MODEL_KEY = 'west_grabadora_whisper_model_v1';

interface WhisperModelInfo {
  id: string;
  label: string;
  description: string;
  approxMb: number;
  recommended: boolean;
  installed: boolean;
}

interface WhisperAsrStatus {
  binaryReady: boolean;
  installedModels: string[];
  activeModel: string | null;
  models: WhisperModelInfo[];
}

interface WhisperPrepareProgress {
  stage: string;
  modelId: string;
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
  message: string;
}

const DEFAULT_WHISPER_MODELS: WhisperModelInfo[] = [
  { id: 'tiny', label: 'Ultra ligero (Recomendado)', description: 'Descarga mínima (~31 MB) y transcripción local instantánea sin conexión.', approxMb: 31, recommended: true, installed: false },
  { id: 'base', label: 'Ligero', description: 'Buen equilibrio con peso muy reducido (~60 MB) para notas y clases.', approxMb: 60, recommended: false, installed: false },
  { id: 'small', label: 'Estándar', description: 'Alta precisión en español con velocidad local equilibrada.', approxMb: 190, recommended: false, installed: false },
  { id: 'large-v3-turbo', label: 'Alta precisión', description: 'Máxima fidelidad en clases largas, acentos y términos técnicos.', approxMb: 574, recommended: false, installed: false },
];

function formatEngineBadge(engine?: string, language?: string): string | null {
  const parts: string[] = [];
  if (language && language !== 'auto') parts.push(language.toUpperCase());
  if (engine === 'live-instant') parts.push('Detección directa');
  else if (engine === 'whisper-large-v3-turbo') parts.push('Motor local · Alta precisión');
  else if (engine === 'whisper-small') parts.push('Motor local · Estándar');
  else if (engine === 'whisper-base') parts.push('Motor local · Ligero');
  else if (engine === 'whisper-tiny') parts.push('Motor local · Ultra ligero');
  else parts.push('Local sin conexión');
  return parts.join(' · ');
}

function drawRoundedBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  if (typeof ctx.roundRect === 'function') {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.fill();
  } else {
    ctx.fillRect(x, y, w, h);
  }
}

function buildSyntheticPeaks(seedStr: string, count = 112): number[] {
  let hash = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    hash ^= seedStr.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    hash ^= hash << 13;
    hash ^= hash >>> 17;
    hash ^= hash << 5;
    const n = ((hash >>> 0) % 1000) / 1000;
    const wave = 0.24 + 0.54 * Math.abs(Math.sin(i * 0.21 + n * 1.9)) * (0.55 + n * 0.45);
    out.push(Number(Math.min(0.96, Math.max(0.1, wave)).toFixed(3)));
  }
  return out;
}

function groupTranscriptIntoParagraphs(rawSegments: TranscriptSegment[], verbatim = false): TranscriptSegment[] {
  const cleaned = rawSegments
    .map(s => ({
      startSec: Math.max(0, Number(s.startSec) || 0),
      endSec: Math.max(Number(s.startSec) || 0, Number(s.endSec) || 0),
      text: String(s.text || '').replace(/\s+/g, ' ').trim(),
      words: Array.isArray(s.words) ? s.words : undefined,
    }))
    .filter(s => s.text.length > 0);

  if (cleaned.length === 0) return [];
  const paragraphs: TranscriptSegment[] = [];
  let current: TranscriptSegment = { ...cleaned[0] };

  for (let i = 1; i < cleaned.length; i++) {
    const seg = cleaned[i];
    const gap = seg.startSec - current.endSec;
    const span = seg.endSec - current.startSec;
    const combinedLen = current.text.length + 1 + seg.text.length;
    const endsCleanly = /[.!?…]$/.test(current.text);
    const shouldBreak = verbatim
      ? gap > 1.6 || (endsCleanly && (combinedLen > 260 || span > 24)) || combinedLen > 420
      : gap > 1.8 || combinedLen > 280 || span > 26;

    if (shouldBreak) {
      paragraphs.push(current);
      current = { ...seg };
    } else {
      current = {
        startSec: current.startSec,
        endSec: Math.max(current.endSec, seg.endSec),
        text: `${current.text} ${seg.text}`,
        words: current.words && seg.words ? [...current.words, ...seg.words] : undefined,
      };
    }
  }
  paragraphs.push(current);

  if (verbatim) return paragraphs;
  return paragraphs.map(p => {
    const formatted = p.text.charAt(0).toUpperCase() + p.text.slice(1);
    return {
      ...p,
      text: /[.!?…]$/.test(formatted) ? formatted : `${formatted}.`,
    };
  });
}

function buildFallbackSegments(text: string, durationSec: number): TranscriptSegment[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const sentences = clean.match(/[^.!?]+[.!?]*/g)?.map(s => s.trim()).filter(Boolean) || [clean];
  const groups: string[] = [];
  let acc = '';
  for (const s of sentences) {
    if (acc && acc.length + s.length > 260) {
      groups.push(acc);
      acc = s;
    } else {
      acc = acc ? `${acc} ${s}` : s;
    }
  }
  if (acc) groups.push(acc);
  const totalLen = Math.max(1, groups.reduce((n, g) => n + g.length, 0));
  const dur = Math.max(1, durationSec || 1);
  let cursor = 0;
  return groups.map(g => {
    const startSec = cursor;
    const slice = (g.length / totalLen) * dur;
    cursor = Math.min(dur, cursor + slice);
    return {
      startSec: Number(startSec.toFixed(2)),
      endSec: Number(Math.max(startSec + 0.5, cursor).toFixed(2)),
      text: g,
    };
  });
}

function formatClock(sec: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function GrabadoraStudio({ onOpenSettings }: { onOpenSettings?: () => void }) {
  const { addNote, settings } = useApp();
  const { getPluginConfig } = usePluginsStore();
  const cfg = getPluginConfig('plugin_grabadora');
  const maxMinutes = Math.max(1, Math.min(120, Number(cfg.maxMinutes) || 30));
  const enableShortcut = cfg.enableShortcut !== false;

  const [clips, setClips] = useState<VoiceClipMeta[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loadedAudio, setLoadedAudio] = useState<{ id: string; dataUrl: string } | null>(null);

  // Capture state
  const [recording, setRecording] = useState(false);
  const [recordingPaused, setRecordingPaused] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [liveDb, setLiveDb] = useState<number | null>(null);
  const [liveSpeaking, setLiveSpeaking] = useState(false);
  const [liveBookmarks, setLiveBookmarks] = useState<AudioBookmark[]>([]);
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('default');

  // Playback state
  const [playerOpen, setPlayerOpen] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<1 | 1.25 | 1.5 | 2>(1);
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [hoverX, setHoverX] = useState<number | null>(null);
  const [playbackPeaks, setPlaybackPeaks] = useState<number[]>([]);
  const [playbackMaxPeaks, setPlaybackMaxPeaks] = useState<number[]>([]);
  const [speechRegions, setSpeechRegions] = useState<SpeechRegion[]>([]);

  // Transcript view mode ('timestamps' = Por tiempos | 'flow' = Corrido karaoke)
  const [viewMode, setViewMode] = useState<TranscriptViewMode>(() => {
    try {
      const saved = localStorage.getItem(VOICE_VIEW_MODE_KEY);
      return saved === 'flow' || saved === 'timestamps' ? saved : 'flow';
    } catch {
      return 'flow';
    }
  });
  const [autoScroll, setAutoScroll] = useState(true);
  const [transcriptQuery, setTranscriptQuery] = useState('');
  const [exportingWav, setExportingWav] = useState(false);

  const [showEnginePanel, setShowEnginePanel] = useState(false);

  const [whisperStatus, setWhisperStatus] = useState<WhisperAsrStatus>({
    binaryReady: false,
    installedModels: [],
    activeModel: null,
    models: DEFAULT_WHISPER_MODELS,
  });
  const [selectedWhisperModel, setSelectedWhisperModel] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(VOICE_WHISPER_MODEL_KEY);
      return saved === 'tiny' || saved === 'small' || saved === 'large-v3-turbo' || saved === 'base' ? saved : 'tiny';
    } catch {
      return 'tiny';
    }
  });
  const speechRecRef = useRef<any>(null);
  const liveTranscriptSegsRef = useRef<TranscriptSegment[]>([]);
  const liveTranscriptInterimRef = useRef<string>('');
  const liveSegStartRef = useRef<number>(0);
  const [preparingModel, setPreparingModel] = useState<string | null>(null);
  const [prepareProgress, setPrepareProgress] = useState<WhisperPrepareProgress | null>(null);
  const [confirmDeleteClipId, setConfirmDeleteClipId] = useState<string | null>(null);
  const [deletingClip, setDeletingClip] = useState(false);

  const refreshWhisperStatus = useCallback(async () => {
    if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) return;
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const st = await invoke<WhisperAsrStatus>('whisper_asr_status');
      if (st && Array.isArray(st.models)) {
        setWhisperStatus(st);
        setSelectedWhisperModel(prev => {
          if (st.installedModels.includes(prev)) return prev;
          if (st.activeModel && st.installedModels.includes(st.activeModel)) {
            try { localStorage.setItem(VOICE_WHISPER_MODEL_KEY, st.activeModel); } catch {}
            return st.activeModel;
          }
          return prev;
        });
      }
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    void refreshWhisperStatus();
    if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) return;
    let unlisten: (() => void) | null = null;
    void import('@tauri-apps/api/event')
      .then(({ listen }) =>
        listen<WhisperPrepareProgress>('whisper-prepare-progress', ev => {
          if (ev.payload) setPrepareProgress(ev.payload);
        })
      )
      .then(fn => { unlisten = fn; })
      .catch(() => {});
    return () => {
      try { unlisten?.(); } catch {}
    };
  }, [refreshWhisperStatus]);

  const handleSelectWhisperModel = (modelId: string) => {
    setSelectedWhisperModel(modelId);
    try { localStorage.setItem(VOICE_WHISPER_MODEL_KEY, modelId); } catch {}
  };

  const handlePrepareWhisper = async (modelId: string) => {
    if (preparingModel) return;
    if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) {
      toast.error('La instalación del motor local solo está disponible en la aplicación de escritorio.');
      return;
    }
    setPreparingModel(modelId);
    setTranscribeError(null);
    setPrepareProgress({
      stage: 'binary',
      modelId,
      downloadedBytes: 0,
      totalBytes: 0,
      percent: 0,
      message: 'Iniciando descarga del motor local…',
    });
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const updated = await invoke<WhisperAsrStatus>('whisper_asr_prepare', { modelId });
      if (updated && Array.isArray(updated.models)) {
        setWhisperStatus(updated);
      } else {
        await refreshWhisperStatus();
      }
      handleSelectWhisperModel(modelId);
      setTranscribeError(null);
      toast.success('Motor local de transcripción en español listo e integrado');
    } catch (err) {
      const msg = typeof err === 'string' ? err : err instanceof Error ? err.message : 'No se pudo instalar el motor local.';
      toast.error(msg);
      setTranscribeError(msg);
    } finally {
      setPreparingModel(null);
      setPrepareProgress(null);
    }
  };

  const [transcribingId, setTranscribingId] = useState<string | null>(null);
  const [transcribeError, setTranscribeError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [savedFeedbackId, setSavedFeedbackId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState('');
  const [editingSegIdx, setEditingSegIdx] = useState<number | null>(null);
  const [editingSegText, setEditingSegText] = useState('');
  const [editingBookmarkId, setEditingBookmarkId] = useState<string | null>(null);
  const [editingBookmarkLabel, setEditingBookmarkLabel] = useState('');
  const [voiceAgentMode, setVoiceAgentMode] = useState<'audio_analysis' | 'quick_order' | null>(null);

  // Refs
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const rawStreamRef = useRef<MediaStream | null>(null);
  const captureChainRef = useRef<StudioCaptureChain | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioObjectUrlRef = useRef<string | null>(null);
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const playbackCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const captureRafRef = useRef<number | null>(null);
  const playbackRafRef = useRef<number | null>(null);
  const peakHistoryRef = useRef<{ amp: number; speaking: boolean }[]>(
    Array.from({ length: 112 }, () => ({ amp: 0.03, speaking: false }))
  );
  const peakHoldRef = useRef<number[]>(Array.from({ length: 64 }, () => 0));
  const analysisCacheRef = useRef<
    Map<string, { rmsPeaks: number[]; maxPeaks: number[]; speechRegions: SpeechRegion[] }>
  >(new Map());
  const activeSegmentRef = useRef<HTMLDivElement | null>(null);
  const activeWordRef = useRef<HTMLButtonElement | null>(null);
  const scrubbingRef = useRef(false);
  const recordingPausedRef = useRef(false);
  const liveBookmarksRef = useRef<AudioBookmark[]>([]);
  const elapsedSecRef = useRef(0);

  const selectedClip = useMemo(
    () => clips.find(c => c.id === selectedId) || clips[0] || null,
    [clips, selectedId]
  );

  const selectedAudio = loadedAudio && loadedAudio.id === selectedClip?.id ? loadedAudio.dataUrl : undefined;

  const revokeAudioObjectUrl = useCallback(() => {
    if (audioObjectUrlRef.current) {
      try { URL.revokeObjectURL(audioObjectUrlRef.current); } catch {}
      audioObjectUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      revokeAudioObjectUrl();
    };
  }, [revokeAudioObjectUrl]);

  const refreshAudioDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      setAudioDevices(all.filter(d => d.kind === 'audioinput'));
    } catch {}
  }, []);

  useEffect(() => {
    void refreshAudioDevices();
    let active = true;
    void loadVoiceClips().then(saved => {
      if (!active) return;
      setClips(saved);
    }).catch(() => {
      if (active) toast.error('No se pudo abrir el historial de Grabadora. Tus audios guardados se conservan.');
    });
    return () => { active = false; };
  }, [refreshAudioDevices]);

  useEffect(() => {
    try { localStorage.setItem(VOICE_VIEW_MODE_KEY, viewMode); } catch {}
  }, [viewMode]);

  useEffect(() => {
    recordingPausedRef.current = recordingPaused;
  }, [recordingPaused]);

  useEffect(() => {
    elapsedSecRef.current = elapsedSec;
  }, [elapsedSec]);

  useEffect(() => {
    setLoadedAudio(null);
    setTitleDraft(selectedClip?.title || '');
    setAudioDuration(selectedClip?.durationSec || 0);
    setCurrentTime(0);
    setIsPlaying(false);
    setTranscribeError(null);
    setTranscriptQuery('');
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    revokeAudioObjectUrl();
    if (!selectedClip) {
      setPlayerOpen(false);
      return;
    }
    const { id } = selectedClip;
    let active = true;
    void loadVoiceClipAudio(id).then(dataUrl => {
      if (!active) return;
      if (!dataUrl) throw new Error('Audio ausente');
      setLoadedAudio({ id, dataUrl });
    }).catch(() => {
      if (active) toast.error('No se pudo leer el audio de esta grabación.');
    });
    return () => { active = false; };
  }, [selectedClip?.id, revokeAudioObjectUrl]);

  useEffect(() => {
    if (!selectedClip) {
      setPlaybackPeaks([]);
      setPlaybackMaxPeaks([]);
      setSpeechRegions([]);
      return;
    }
    const cached = analysisCacheRef.current.get(selectedClip.id);
    if (cached) {
      setPlaybackPeaks(cached.rmsPeaks);
      setPlaybackMaxPeaks(cached.maxPeaks);
      setSpeechRegions(cached.speechRegions);
      return;
    }

    if (selectedClip.waveformPeaks && selectedClip.waveformPeaks.length > 0) {
      setPlaybackPeaks(selectedClip.waveformPeaks);
      setPlaybackMaxPeaks(selectedClip.waveformMaxPeaks || selectedClip.waveformPeaks);
      setSpeechRegions(selectedClip.speechRegions || []);
      if (selectedClip.waveformMaxPeaks && selectedClip.speechRegions) {
        return;
      }
    } else {
      const fallback = buildSyntheticPeaks(selectedClip.id, 112);
      setPlaybackPeaks(fallback);
      setPlaybackMaxPeaks(fallback.map(v => Math.min(1, v * 1.15)));
      setSpeechRegions([]);
    }

    if (!selectedAudio) return;
    let cancelled = false;
    (async () => {
      let ctx: AudioContext | null = null;
      try {
        const commaIdx = selectedAudio.indexOf(',');
        const b64 = commaIdx >= 0 ? selectedAudio.slice(commaIdx + 1) : '';
        if (!b64 || b64.length < 32) return;
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        ctx = new AudioCtx();
        const decoded = await ctx.decodeAudioData(bytes.buffer.slice(0));
        if (cancelled) return;
        const analysis = analyzeDecodedBuffer(decoded, 112);
        analysisCacheRef.current.set(selectedClip.id, {
          rmsPeaks: analysis.rmsPeaks,
          maxPeaks: analysis.maxPeaks,
          speechRegions: analysis.speechRegions,
        });
        setPlaybackPeaks(analysis.rmsPeaks);
        setPlaybackMaxPeaks(analysis.maxPeaks);
        setSpeechRegions(analysis.speechRegions);
        if (Number.isFinite(analysis.durationSec) && analysis.durationSec > 0.2) {
          setAudioDuration(analysis.durationSec);
        }
      } catch {
        // Keep synthetic/stored fallback peaks
      } finally {
        if (ctx) {
          void ctx.close().catch(() => {});
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [selectedClip?.id, selectedAudio]);

  // Keep audio timing precise without repainting the recorder at monitor refresh rate.
  useEffect(() => {
    if (!isPlaying) {
      if (playbackRafRef.current != null) {
        cancelAnimationFrame(playbackRafRef.current);
        playbackRafRef.current = null;
      }
      return;
    }
    let lastPaint = -Infinity;
    const tick = (now: number) => {
      const audio = audioRef.current;
      if (audio && !audio.paused) {
        if (now - lastPaint >= 80) {
          lastPaint = now;
          setCurrentTime(audio.currentTime || 0);
        }
        playbackRafRef.current = requestAnimationFrame(tick);
      } else {
        playbackRafRef.current = null;
      }
    };
    playbackRafRef.current = requestAnimationFrame(tick);
    return () => {
      if (playbackRafRef.current != null) {
        cancelAnimationFrame(playbackRafRef.current);
        playbackRafRef.current = null;
      }
    };
  }, [isPlaying]);

  // Draw crisp studio waveform on left canvas when idle
  const drawIdleWave = useCallback(() => {
    const canvas = waveCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);

    const midY = rect.height / 2;
    const lineCol = getComputedStyle(document.documentElement).getPropertyValue('--line-strong').trim() || '#666';
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#e11d48';
    const ink3 = getComputedStyle(document.documentElement).getPropertyValue('--ink-3').trim() || '#888';

    // Subtle studio grid hairlines (0 dB center + ±6 dB reference rails)
    ctx.strokeStyle = lineCol;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.22;
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(rect.width, midY);
    ctx.stroke();

    ctx.setLineDash([2, 4]);
    ctx.globalAlpha = 0.11;
    ctx.beginPath();
    ctx.moveTo(0, midY - rect.height * 0.28);
    ctx.lineTo(rect.width, midY - rect.height * 0.28);
    ctx.moveTo(0, midY + rect.height * 0.28);
    ctx.lineTo(rect.width, midY + rect.height * 0.28);
    ctx.stroke();
    ctx.setLineDash([]);

    const preview = playbackPeaks.length > 0 ? playbackPeaks : null;
    const bars = 96;
    const step = rect.width / bars;
    const barW = Math.max(1.25, Math.min(2, step * 0.44));
    const maxHalf = (rect.height - 14) / 2;

    for (let i = 0; i < bars; i++) {
      const sample = preview
        ? preview[Math.min(preview.length - 1, Math.floor((i / bars) * preview.length))]
        : 0.04 + 0.035 * Math.abs(Math.sin(i * 0.24)) * Math.sin((i / bars) * Math.PI);
      const halfH = Math.max(1.5, sample * maxHalf * (preview ? 0.92 : 0.6));
      const x = i * step + (step - barW) / 2;
      ctx.fillStyle = preview ? accent : ink3;
      ctx.globalAlpha = preview ? 0.34 + sample * 0.45 : 0.22;
      // Mirrored upper & lower studio precision needles with 1px gap across center axis
      ctx.fillRect(x, midY - halfH - 0.5, barW, halfH);
      ctx.globalAlpha = preview ? 0.18 + sample * 0.26 : 0.12;
      ctx.fillRect(x, midY + 0.5, barW, halfH);
    }
    ctx.globalAlpha = 1;
  }, [playbackPeaks]);

  useEffect(() => {
    if (!recording) drawIdleWave();
    const canvas = waveCanvasRef.current;
    let ro: ResizeObserver | null = null;
    if (canvas && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        if (!recording) drawIdleWave();
      });
      ro.observe(canvas);
    }
    return () => { ro?.disconnect(); };
  }, [recording, drawIdleWave]);

  // Draw studio-grade mirrored dual-envelope interactive playback waveform + speech regions + bookmarks
  useEffect(() => {
    const canvas = playbackCanvasRef.current;
    if (!canvas || !selectedClip) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const targetW = Math.round(rect.width * dpr);
    const targetH = Math.round(rect.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);

    const rms = playbackPeaks.length > 0 ? playbackPeaks : buildSyntheticPeaks(selectedClip.id, 128);
    const maxEnv = playbackMaxPeaks.length === rms.length ? playbackMaxPeaks : rms;
    const dur = Math.max(0.1, audioDuration || selectedClip.durationSec || 1);
    const progress = Math.max(0, Math.min(1, currentTime / dur));
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#e11d48';
    const muted = getComputedStyle(document.documentElement).getPropertyValue('--ink-3').trim() || '#888';
    const lineCol = getComputedStyle(document.documentElement).getPropertyValue('--line-strong').trim() || '#666';

    const midY = rect.height / 2;
    const maxHalf = (rect.height - 10) / 2;

    // 1. Speech-region translucent background bands (VAD segmentation)
    if (speechRegions.length > 0) {
      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.065;
      for (const r of speechRegions) {
        const rx = Math.max(0, (r.startSec / dur) * rect.width);
        const rw = Math.max(2, ((r.endSec - r.startSec) / dur) * rect.width);
        drawRoundedBar(ctx, rx, 2, rw, rect.height - 4, 4);
      }
    }

    // Center hairline axis
    ctx.strokeStyle = lineCol;
    ctx.globalAlpha = 0.18;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(rect.width, midY);
    ctx.stroke();

    // 2. Studio mirrored dual-envelope precision needles (crisp peak halo + RMS core, reflected symmetrically)
    const bars = rms.length;
    const step = rect.width / bars;
    const barW = Math.max(1.25, Math.min(2.1, step * 0.48));

    for (let i = 0; i < bars; i++) {
      const barFrac = (i + 0.5) / bars;
      const played = barFrac <= progress;
      const x = i * step + (step - barW) / 2;

      const outerHalf = Math.max(1.5, maxEnv[i] * maxHalf);
      const coreHalf = Math.max(1.2, rms[i] * maxHalf * 0.8);

      // Upper needle (peak halo + bright RMS core)
      ctx.fillStyle = played ? accent : muted;
      ctx.globalAlpha = played ? 0.30 : 0.14;
      ctx.fillRect(x, midY - outerHalf - 0.5, barW, outerHalf);

      ctx.globalAlpha = played ? 0.96 : 0.40;
      ctx.fillRect(x, midY - coreHalf - 0.5, barW, coreHalf);

      // Lower mirrored reflection (slightly softer for studio console depth)
      ctx.globalAlpha = played ? 0.20 : 0.10;
      ctx.fillRect(x, midY + 0.5, barW, outerHalf * 0.88);

      ctx.globalAlpha = played ? 0.62 : 0.25;
      ctx.fillRect(x, midY + 0.5, barW, coreHalf * 0.88);
    }

    // 3. Bookmark pins along top edge
    const bms = selectedClip.bookmarks || [];
    if (bms.length > 0) {
      for (const bm of bms) {
        const bx = Math.max(3, Math.min(rect.width - 3, (bm.sec / dur) * rect.width));
        ctx.globalAlpha = 0.9;
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(bx, 2);
        ctx.lineTo(bx, rect.height - 2);
        ctx.stroke();
        ctx.fillStyle = '#f59e0b';
        ctx.beginPath();
        ctx.arc(bx, 4, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 4. Playhead needle
    if (currentTime > 0 || isPlaying) {
      const px = Math.max(1, Math.min(rect.width - 1, progress * rect.width));
      ctx.globalAlpha = 1;
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.85;
      ctx.beginPath();
      ctx.moveTo(px, 1);
      ctx.lineTo(px, rect.height - 1);
      ctx.stroke();
    }

    // 5. Hover preview needle
    if (hoverX !== null && hoverX >= 0 && hoverX <= rect.width) {
      ctx.globalAlpha = 0.55;
      ctx.strokeStyle = muted;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hoverX, 2);
      ctx.lineTo(hoverX, rect.height - 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }, [selectedClip?.id, selectedClip?.bookmarks, playbackPeaks, playbackMaxPeaks, speechRegions, currentTime, audioDuration, isPlaying, hoverX]);

  const stopCaptureLoop = () => {
    if (captureRafRef.current != null) {
      cancelAnimationFrame(captureRafRef.current);
      captureRafRef.current = null;
    }
    if (captureChainRef.current) {
      captureChainRef.current.dispose();
      captureChainRef.current = null;
    }
    if (rawStreamRef.current) {
      rawStreamRef.current.getTracks().forEach(t => t.stop());
      rawStreamRef.current = null;
    }
    setLiveDb(null);
    setLiveSpeaking(false);
  };

  useEffect(() => {
    return () => {
      stopCaptureLoop();
      if (playbackRafRef.current != null) cancelAnimationFrame(playbackRafRef.current);
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!recording || recordingPaused) return;
    const t = window.setInterval(() => {
      setElapsedSec(s => {
        if (s + 1 >= maxMinutes * 60) {
          mediaRecRef.current?.stop();
          return s + 1;
        }
        return s + 1;
      });
    }, 1000);
    return () => window.clearInterval(t);
  }, [recording, recordingPaused, maxMinutes]);

  const persistClips = useCallback((updater: (prev: VoiceClipMeta[]) => VoiceClipMeta[]) => {
    void updateVoiceClips(updater).then(setClips).catch(() => {
      toast.error('No se pudo guardar el cambio de la grabación.');
    });
  }, []);

  const startCaptureLoop = (chain: StudioCaptureChain, resume = false) => {
    if (!resume) {
      peakHistoryRef.current = Array.from({ length: 112 }, () => ({ amp: 0.03, speaking: false }));
      peakHoldRef.current = Array.from({ length: 64 }, () => 0);
    }
    if (captureRafRef.current != null) cancelAnimationFrame(captureRafRef.current);
    const canvas = waveCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) {
      captureRafRef.current = null;
      return;
    }
    let frameTick = 0;
    const frameInterval = 1000 / 24;
    let nextPaint = 0;

    const render = (now: number) => {
      captureRafRef.current = null;
      if (recordingPausedRef.current || captureChainRef.current !== chain) return;
      captureRafRef.current = requestAnimationFrame(render);
      if (now < nextPaint) return;
      nextPaint = Math.max(nextPaint + frameInterval, now + frameInterval * 0.9);

      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const targetW = Math.round(rect.width * dpr);
        const targetH = Math.round(rect.height * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, rect.width, rect.height);

        const frame = chain.sampleFrame();
        frameTick++;

        if (!recordingPausedRef.current) {
          if (frameTick % 2 === 0) {
            peakHistoryRef.current.shift();
            peakHistoryRef.current.push({ amp: Math.max(0.03, frame.voiceEnergy), speaking: frame.isSpeaking });
          } else {
            const last = peakHistoryRef.current[peakHistoryRef.current.length - 1];
            last.amp = Math.max(last.amp, Math.max(0.03, frame.voiceEnergy));
            last.speaking = last.speaking || frame.isSpeaking;
          }
        }

        if (frameTick % 3 === 0) {
          setLiveDb(recordingPausedRef.current ? -60 : frame.db);
          setLiveSpeaking(!recordingPausedRef.current && frame.isSpeaking);
        }

        const midY = rect.height / 2;
        const maxHalf = (rect.height - 12) / 2;
        const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#e11d48';
        const lineCol = getComputedStyle(document.documentElement).getPropertyValue('--line-strong').trim() || '#666';

        // Studio reference grid (0 dB centerline + ±6 dB dashed rails)
        ctx.strokeStyle = lineCol;
        ctx.lineWidth = 1;
        ctx.globalAlpha = 0.24;
        ctx.beginPath();
        ctx.moveTo(0, midY);
        ctx.lineTo(rect.width, midY);
        ctx.stroke();

        ctx.setLineDash([2, 4]);
        ctx.globalAlpha = 0.11;
        ctx.beginPath();
        ctx.moveTo(0, midY - maxHalf * 0.58);
        ctx.lineTo(rect.width, midY - maxHalf * 0.58);
        ctx.moveTo(0, midY + maxHalf * 0.58);
        ctx.lineTo(rect.width, midY + maxHalf * 0.58);
        ctx.stroke();
        ctx.setLineDash([]);

        // Subtle mirrored logarithmic frequency backdrop with smooth peak-hold decay
        const specLen = frame.spectrum.length;
        const specStep = rect.width / Math.max(1, specLen);
        const specW = Math.max(1, specStep * 0.48);
        if (peakHoldRef.current.length !== specLen) {
          peakHoldRef.current = new Array(specLen).fill(0);
        }
        for (let i = 0; i < specLen; i++) {
          const val = recordingPausedRef.current ? 0.02 : frame.spectrum[i];
          const prevHold = peakHoldRef.current[i] || 0;
          const hold = val >= prevHold ? val : Math.max(val, prevHold - 0.014);
          peakHoldRef.current[i] = hold;

          const sh = Math.max(1, val * maxHalf * 0.72);
          const x = i * specStep + (specStep - specW) / 2;
          ctx.fillStyle = frame.isSpeaking ? '#10b981' : accent;
          ctx.globalAlpha = 0.14;
          ctx.fillRect(x, midY - sh - 0.5, specW, sh);
          ctx.globalAlpha = 0.08;
          ctx.fillRect(x, midY + 0.5, specW, sh);

          // Tiny precision peak-hold cap
          if (hold > 0.08 && !recordingPausedRef.current) {
            const capY = midY - hold * maxHalf * 0.72 - 2;
            ctx.globalAlpha = 0.34;
            ctx.fillRect(x, capY, specW, 1.2);
          }
        }

        // Foreground mirrored high-resolution scrolling RMS needles (studio console style)
        const hist = peakHistoryRef.current;
        const step = rect.width / hist.length;
        const barW = Math.max(1.2, Math.min(2, step * 0.52));
        for (let i = 0; i < hist.length; i++) {
          const item = hist[i];
          const ageFade = 0.28 + (i / hist.length) * 0.72;
          const halfH = Math.max(1.5, item.amp * maxHalf * 0.96);
          const x = i * step + (step - barW) / 2;
          const col = recordingPausedRef.current
            ? '#f59e0b'
            : item.speaking
              ? '#ef4444'
              : accent;
          ctx.fillStyle = col;
          // Crisp upper needle
          ctx.globalAlpha = Math.min(1, ageFade * (item.speaking ? 0.96 : 0.45 + item.amp * 0.45));
          ctx.fillRect(x, midY - halfH - 0.5, barW, halfH);
          // Mirrored lower reflection
          ctx.globalAlpha = Math.min(0.75, ageFade * (item.speaking ? 0.62 : 0.26 + item.amp * 0.28));
          ctx.fillRect(x, midY + 0.5, barW, halfH * 0.88);
        }

        // Precision live vertical capture needle at right edge
        const headX = rect.width - 2.5;
        ctx.globalAlpha = recordingPausedRef.current ? 0.55 : 0.92;
        ctx.strokeStyle = recordingPausedRef.current ? '#f59e0b' : frame.isSpeaking ? '#10b981' : '#ef4444';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(headX, 3);
        ctx.lineTo(headX, rect.height - 3);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

    };

    captureRafRef.current = requestAnimationFrame(render);
  };

  const addLiveBookmark = useCallback(() => {
    if (!recording) return;
    const sec = Math.max(0, elapsedSecRef.current);
    const nextIdx = liveBookmarksRef.current.length + 1;
    const bm: AudioBookmark = {
      id: `bm-${Date.now()}-${nextIdx}`,
      sec,
      label: `Marca ${nextIdx}`,
    };
    liveBookmarksRef.current = [...liveBookmarksRef.current, bm];
    setLiveBookmarks(liveBookmarksRef.current);
    toast.success(`Marca añadida en ${formatClock(sec)}`);
  }, [recording]);

  const startRecording = async () => {
    if (recording) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      toast.error('Tu dispositivo no expone micrófono o grabadora de audio');
      return;
    }
    try {
      const audioConstraints: MediaTrackConstraints = {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        ...(selectedDeviceId && selectedDeviceId !== 'default' ? { deviceId: { ideal: selectedDeviceId } } : {}),
      };
      const rawStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
      rawStreamRef.current = rawStream;
      void refreshAudioDevices();

      const chain = createStudioCaptureChain(rawStream, 64);
      captureChainRef.current = chain;
      if (chain && chain.audioCtx.state === 'suspended') {
        await chain.audioCtx.resume().catch(() => {});
      }
      // Record directly from rawStream so WebView2 MediaRecorder never captures a silent AudioContext destination;
      // the DSP chain runs in parallel for the live waveform, dB meter, and speech-band VAD.
      const streamToRecord = rawStream;

      const mimeCandidates = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
        'audio/mp4',
      ];
      const preferredMime = mimeCandidates.find(m => {
        try { return MediaRecorder.isTypeSupported(m); } catch { return false; }
      }) || '';
      const mr = preferredMime
        ? new MediaRecorder(streamToRecord, { mimeType: preferredMime, audioBitsPerSecond: 128000 })
        : new MediaRecorder(streamToRecord);

      chunksRef.current = [];
      liveBookmarksRef.current = [];
      setLiveBookmarks([]);
      liveTranscriptSegsRef.current = [];
      liveTranscriptInterimRef.current = '';
      liveSegStartRef.current = 0;

      // Zero-install live Spanish speech detection via Web Speech API (if supported by WebView2/Chromium)
      const stopLiveSpeech = () => {
        try {
          if (speechRecRef.current) {
            speechRecRef.current.onend = null;
            speechRecRef.current.onresult = null;
            speechRecRef.current.stop();
          }
        } catch { /* ignore */ }
        speechRecRef.current = null;
      };

      try {
        const SpeechRecCtor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
        if (typeof SpeechRecCtor === 'function') {
          const rec = new SpeechRecCtor();
          rec.lang = navigator.language && /^es\b/i.test(navigator.language) ? navigator.language : 'es-ES';
          rec.continuous = true;
          rec.interimResults = true;
          rec.maxAlternatives = 1;
          rec.onresult = (event: any) => {
            try {
              if (recordingPausedRef.current) return;
              let interim = '';
              for (let i = event.resultIndex; i < event.results.length; i++) {
                const r = event.results[i];
                const txt = String(r?.[0]?.transcript || '').trim();
                if (!txt) continue;
                if (r.isFinal) {
                  const endSec = Math.max(0.2, elapsedSecRef.current || 0);
                  const startSec = Math.min(liveSegStartRef.current, Math.max(0, endSec - 0.4));
                  const prevSeg = liveTranscriptSegsRef.current[liveTranscriptSegsRef.current.length - 1];
                  // Deduplicate repeated finals produced by Chromium/WebView2 auto-restart
                  if (!prevSeg || prevSeg.text.toLowerCase() !== txt.toLowerCase() || endSec - prevSeg.endSec > 1.2) {
                    liveTranscriptSegsRef.current.push({
                      startSec: Number(startSec.toFixed(2)),
                      endSec: Number(Math.max(startSec + 0.3, endSec).toFixed(2)),
                      text: txt,
                    });
                  }
                  liveSegStartRef.current = endSec;
                } else {
                  if (!liveTranscriptInterimRef.current) {
                    liveSegStartRef.current = Math.max(0, elapsedSecRef.current || 0);
                  }
                  interim += (interim ? ' ' : '') + txt;
                }
              }
              liveTranscriptInterimRef.current = interim;
            } catch { /* ignore */ }
          };
          rec.onerror = (ev: any) => {
            const code = String(ev?.error || '');
            if (code === 'not-allowed' || code === 'service-not-allowed') {
              speechRecRef.current = null;
            }
          };
          rec.onend = () => {
            if (mediaRecRef.current && (mediaRecRef.current.state === 'recording' || mediaRecRef.current.state === 'paused') && speechRecRef.current === rec) {
              window.setTimeout(() => {
                if (mediaRecRef.current && (mediaRecRef.current.state === 'recording' || mediaRecRef.current.state === 'paused') && speechRecRef.current === rec) {
                  try { rec.start(); } catch { /* ignore */ }
                }
              }, 160);
            }
          };
          speechRecRef.current = rec;
          rec.start();
        }
      } catch { /* Web Speech not available */ }

      mr.ondataavailable = ev => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      mr.onstop = () => {
        stopLiveSpeech();
        const finalDuration = Math.max(1, elapsedSecRef.current || 1);
        const capturedWave = peakHistoryRef.current.map(p => Number(p.amp.toFixed(3)));
        const capturedBookmarks = [...liveBookmarksRef.current];
        const rawLiveSegs = [...liveTranscriptSegsRef.current];
        if (liveTranscriptInterimRef.current.trim()) {
          const s = Math.min(liveSegStartRef.current, Math.max(0, finalDuration - 0.3));
          rawLiveSegs.push({
            startSec: Number(s.toFixed(2)),
            endSec: Number(finalDuration.toFixed(2)),
            text: liveTranscriptInterimRef.current.trim(),
          });
        }
        const liveParagraphs = rawLiveSegs.length > 0 ? groupTranscriptIntoParagraphs(rawLiveSegs, false) : [];
        const liveFullText = liveParagraphs.length > 0
          ? liveParagraphs.map(p => `[${formatClock(p.startSec)}] ${p.text}`).join('\n\n')
          : undefined;
        stopCaptureLoop();

        const blob = new Blob(chunksRef.current, { type: mr.mimeType || preferredMime || 'audio/webm' });
        setRecording(false);
        setRecordingPaused(false);
        setElapsedSec(0);
        if (blob.size === 0) {
          toast.error('No se capturó audio del micrófono. Revisa el dispositivo seleccionado.');
          return;
        }
        const reader = new FileReader();
        reader.onerror = () => {
          toast.error('No se pudo guardar el audio grabado. Intenta nuevamente.');
        };
        reader.onload = () => {
          const dataUrl = String(reader.result || '');
          if (!dataUrl) {
            toast.error('El audio grabado quedó vacío.');
            return;
          }
          const clip: VoiceClipMeta = {
            id: 'voice-' + crypto.randomUUID(),
            title: `Grabación ${fmtClock(`${String(new Date().getHours()).padStart(2, '0')}:${String(new Date().getMinutes()).padStart(2, '0')}`, settings?.timeFormat)}`,
            createdAt: new Date().toISOString(),
            durationSec: finalDuration,
            waveformPeaks: capturedWave,
            bookmarks: capturedBookmarks,
            ...(liveParagraphs.length > 0
              ? {
                  transcriptSegments: liveParagraphs,
                  transcriptText: liveFullText,
                  transcriptUpdatedAt: new Date().toISOString(),
                  transcriptLanguage: 'es',
                  transcriptEngine: 'live-instant',
                }
              : {}),
          };
          void saveVoiceClip(clip, dataUrl).then(saved => {
            setClips(saved);
            setSelectedId(clip.id);
            toast.success(liveParagraphs.length > 0 ? 'Grabación y transcripción directa guardadas' : 'Grabación guardada en Grabadora');
          }).catch(() => toast.error('No se pudo guardar la grabación. Comprueba el espacio disponible.'));
        };
        reader.readAsDataURL(blob);
      };

      mediaRecRef.current = mr;
      mr.start(250);
      setRecording(true);
      setRecordingPaused(false);
      setElapsedSec(0);
      if (chain) startCaptureLoop(chain);
    } catch {
      stopCaptureLoop();
      toast.error('Permiso de micrófono denegado o no disponible');
    }
  };

  const togglePauseRecording = () => {
    const mr = mediaRecRef.current;
    if (!mr || !recording) return;
    try {
      if (mr.state === 'recording') {
        mr.pause();
        recordingPausedRef.current = true;
        if (captureRafRef.current != null) {
          cancelAnimationFrame(captureRafRef.current);
          captureRafRef.current = null;
        }
        void captureChainRef.current?.audioCtx.suspend().catch(() => {});
        setLiveDb(-60);
        setLiveSpeaking(false);
        setRecordingPaused(true);
      } else if (mr.state === 'paused') {
        mr.resume();
        recordingPausedRef.current = false;
        setRecordingPaused(false);
        const chain = captureChainRef.current;
        if (chain) {
          void chain.audioCtx.resume().catch(() => {});
          startCaptureLoop(chain, true);
        }
      }
    } catch {}
  };

  const stopRecording = () => {
    try {
      if (speechRecRef.current) {
        speechRecRef.current.onend = null;
        try { speechRecRef.current.stop(); } catch {}
      }
      const mr = mediaRecRef.current;
      if (mr && mr.state !== 'inactive') {
        try { if (mr.state === 'recording') mr.requestData(); } catch {}
        mr.stop();
      }
    } catch {}
  };

  const dataUrlToBlobUrl = (dataUrl: string): string | null => {
    try {
      if (!dataUrl.startsWith('data:')) return null;
      const commaIdx = dataUrl.indexOf(',');
      if (commaIdx < 0) return null;
      const header = dataUrl.slice(5, commaIdx);
      const mime = header.split(';')[0] || 'audio/webm';
      const b64 = dataUrl.slice(commaIdx + 1);
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: mime });
      return URL.createObjectURL(blob);
    } catch {
      return null;
    }
  };

  const ensureAudioElement = (clip: VoiceClipMeta, dataUrl: string): HTMLAudioElement => {
    if (audioRef.current && audioRef.current.dataset.clipId === clip.id) {
      return audioRef.current;
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    revokeAudioObjectUrl();
    const blobUrl = dataUrlToBlobUrl(dataUrl);
    if (blobUrl) {
      audioObjectUrlRef.current = blobUrl;
    }
    const audio = new Audio(blobUrl || dataUrl);
    audio.dataset.clipId = clip.id;
    audio.playbackRate = playbackRate;
    audio.onloadedmetadata = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setAudioDuration(audio.duration);
      } else if (Number.isFinite(clip.durationSec) && clip.durationSec > 0) {
        setAudioDuration(clip.durationSec);
      }
    };
    audio.ontimeupdate = () => {
      if (audio.paused && Number.isFinite(audio.currentTime)) {
        setCurrentTime(audio.currentTime);
      }
    };
    audio.onended = () => {
      setIsPlaying(false);
      const safeEnd =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? audio.duration
          : Number.isFinite(audioDuration) && audioDuration > 0
            ? audioDuration
            : clip.durationSec || 0;
      setCurrentTime(safeEnd);
    };
    audio.onpause = () => {
      setCurrentTime(audio.currentTime || 0);
      setIsPlaying(false);
    };
    audio.onplay = () => setIsPlaying(true);
    audioRef.current = audio;
    return audio;
  };

  const handleTogglePlay = () => {
    if (!selectedClip || !selectedAudio) return;
    setPlayerOpen(true);
    const audio = ensureAudioElement(selectedClip, selectedAudio);
    if (isPlaying) {
      audio.pause();
    } else {
      if (audio.ended || (audioDuration > 0 && audio.currentTime >= audioDuration - 0.15)) {
        audio.currentTime = 0;
        setCurrentTime(0);
      }
      void audio.play().catch(() => {
        setIsPlaying(false);
        toast.error('No se pudo reproducir el audio');
      });
    }
  };

  const handleSeekTo = (sec: number, autoPlay = false) => {
    if (!selectedClip || !selectedAudio) return;
    setPlayerOpen(true);
    const audio = ensureAudioElement(selectedClip, selectedAudio);
    const maxDur = audioDuration || selectedClip.durationSec || sec;
    const clamped = Math.max(0, Math.min(sec, maxDur));
    try {
      audio.currentTime = clamped;
    } catch {}
    setCurrentTime(clamped);
    if (autoPlay) {
      void audio.play().catch(() => {});
    }
  };

  const scrubWaveformAtClientX = (clientX: number, autoPlay = false) => {
    const canvas = playbackCanvasRef.current;
    if (!canvas || !selectedClip) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0) return;
    const frac = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const dur = Math.max(0.1, audioDuration || selectedClip.durationSec || 1);
    handleSeekTo(frac * dur, autoPlay);
  };

  const handleAddPlaybackBookmark = () => {
    if (!selectedClip) return;
    const sec = Number(currentTime.toFixed(1));
    const existing = selectedClip.bookmarks || [];
    const bm: AudioBookmark = {
      id: `bm-${Date.now()}`,
      sec,
      label: `Marca ${existing.length + 1}`,
    };
    persistClips(prev =>
      prev.map(c =>
        c.id === selectedClip.id
          ? { ...c, bookmarks: [...(c.bookmarks || []), bm].sort((a, b) => a.sec - b.sec) }
          : c
      )
    );
    toast.success(`Marca guardada en ${formatClock(sec)}`);
  };

  const removeBookmark = (bmId: string) => {
    if (!selectedClip) return;
    persistClips(prev =>
      prev.map(c =>
        c.id === selectedClip.id
          ? { ...c, bookmarks: (c.bookmarks || []).filter(b => b.id !== bmId) }
          : c
      )
    );
  };

  const renameBookmark = (bmId: string, nextLabel: string) => {
    if (!selectedClip) return;
    const trimmed = nextLabel.trim();
    setEditingBookmarkId(null);
    if (!trimmed) return;
    persistClips(prev =>
      prev.map(c =>
        c.id === selectedClip.id
          ? { ...c, bookmarks: (c.bookmarks || []).map(b => (b.id === bmId ? { ...b, label: trimmed } : b)) }
          : c
      )
    );
  };

  const saveEditedSegment = (segIdx: number, nextText: string) => {
    if (!selectedClip) return;
    const trimmed = nextText.replace(/\s+/g, ' ').trim();
    setEditingSegIdx(null);
    if (!trimmed) return;
    const baseSegments: TranscriptSegment[] =
      selectedClip.transcriptSegments && selectedClip.transcriptSegments.length > 0
        ? selectedClip.transcriptSegments
        : buildFallbackSegments(selectedClip.transcriptText || '', selectedClip.durationSec);
    if (!baseSegments[segIdx]) return;
    const updatedSegments = baseSegments.map((s, i) =>
      i === segIdx ? { ...s, text: trimmed, words: undefined } : s
    );
    const fullText = updatedSegments.map(p => `[${formatClock(p.startSec)}] ${p.text}`).join('\n\n');
    persistClips(prev =>
      prev.map(c =>
        c.id === selectedClip.id
          ? {
              ...c,
              transcriptSegments: updatedSegments,
              transcriptText: fullText,
              transcriptUpdatedAt: new Date().toISOString(),
            }
          : c
      )
    );
    toast.success('Fragmento actualizado');
  };

  // Shortcuts: Ctrl+Shift+F (start/stop), M (bookmark while recording), Space/Arrows/B (playback controls)
  const playbackHotkeysRef = useRef({
    togglePlay: handleTogglePlay,
    seekBy: (delta: number) => handleSeekTo(currentTime + delta, isPlaying),
    addBookmark: handleAddPlaybackBookmark,
  });
  playbackHotkeysRef.current = {
    togglePlay: handleTogglePlay,
    seekBy: (delta: number) => handleSeekTo(currentTime + delta, isPlaying),
    addBookmark: handleAddPlaybackBookmark,
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (enableShortcut && e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        if (recording) stopRecording();
        else void startRecording();
        return;
      }
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (recording && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        addLiveBookmark();
        return;
      }
      if (!recording && selectedClip) {
        if (e.key === ' ') {
          e.preventDefault();
          playbackHotkeysRef.current.togglePlay();
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          playbackHotkeysRef.current.seekBy(-5);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          playbackHotkeysRef.current.seekBy(5);
        } else if (e.key.toLowerCase() === 'b') {
          e.preventDefault();
          playbackHotkeysRef.current.addBookmark();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enableShortcut, recording, selectedClip?.id, addLiveBookmark]);

  const cycleSpeed = () => {
    const order: (1 | 1.25 | 1.5 | 2)[] = [1, 1.25, 1.5, 2];
    const next = order[(order.indexOf(playbackRate) + 1) % order.length];
    setPlaybackRate(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
  };

  const commitTitle = () => {
    if (!selectedClip) return;
    const trimmed = titleDraft.trim();
    if (!trimmed || trimmed === selectedClip.title) {
      setTitleDraft(selectedClip.title);
      return;
    }
    persistClips(prev => prev.map(c => (c.id === selectedClip.id ? { ...c, title: trimmed } : c)));
  };

  useEffect(() => {
    if (!confirmDeleteClipId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !deletingClip) {
        e.stopPropagation();
        setConfirmDeleteClipId(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [confirmDeleteClipId, deletingClip]);

  const deleteClip = async (id: string) => {
    setDeletingClip(true);
    try {
      const next = await deleteVoiceClip(id);
      if (selectedId === id || selectedClip?.id === id) {
        if (audioRef.current) {
          audioRef.current.pause();
          audioRef.current.src = '';
          audioRef.current = null;
        }
        if (audioObjectUrlRef.current) {
          try { URL.revokeObjectURL(audioObjectUrlRef.current); } catch {}
          audioObjectUrlRef.current = null;
        }
        setIsPlaying(false);
        setPlayerOpen(false);
        setCurrentTime(0);
      }
      analysisCacheRef.current.delete(id);
      setClips(next);
      if (selectedId === id) setSelectedId(next[0]?.id || null);
      toast.success('Grabación eliminada');
    } catch {
      toast.error('No se pudo eliminar la grabación');
    } finally {
      setDeletingClip(false);
      setConfirmDeleteClipId(null);
    }
  };

  const handleTranscribeDetailed = async (clip: VoiceClipMeta) => {
    if (transcribingId || !selectedAudio) return;
    setTranscribingId(clip.id);
    setTranscribeError(null);
    try {
      const hasTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
      if (!hasTauri) {
        throw new Error('La transcripción local requiere la aplicación de escritorio West.');
      }
      const commaIdx = selectedAudio.indexOf(',');
      const audioBase64 = commaIdx >= 0 ? selectedAudio.slice(commaIdx + 1) : selectedAudio;
      if (!audioBase64) throw new Error('Audio vacío o corrupto.');

      const makeReqId = () =>
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : '00000000-0000-4000-8000-' + String(Date.now()).padStart(12, '0').slice(-12);

      const { invoke } = await import('@tauri-apps/api/core');

      // Refresh live status of the local Whisper engine before running
      let liveStatus = whisperStatus;
      try {
        const fresh = await invoke<WhisperAsrStatus>('whisper_asr_status');
        if (fresh && Array.isArray(fresh.models)) {
          liveStatus = fresh;
          setWhisperStatus(fresh);
        }
      } catch { /* ignore */ }

      const preferredModel = liveStatus.installedModels.includes(selectedWhisperModel)
        ? selectedWhisperModel
        : liveStatus.activeModel;

      let res: { text?: string; segments?: TranscriptSegment[]; language?: string; engine?: string };

      if (liveStatus.binaryReady && preferredModel) {
        res = await invoke<{ text?: string; segments?: TranscriptSegment[]; language?: string; engine?: string }>(
          'whisper_local_transcribe',
          { requestId: makeReqId(), audioBase64, modelId: preferredModel }
        );
      } else {
        // Fallback to local Moonshine ES if already installed; otherwise auto-prepare ultra-light Whisper Tiny (~31 MB) inline
        try {
          res = await invoke<{ text?: string; segments?: TranscriptSegment[]; language?: string; engine?: string }>(
            'charvis_local_transcribe',
            { requestId: makeReqId(), audioBase64 }
          );
        } catch {
          const autoModel = 'tiny';
          setPreparingModel(autoModel);
          setPrepareProgress({
            stage: 'binary',
            modelId: autoModel,
            percent: 4,
            downloadedBytes: 0,
            totalBytes: 0,
            message: 'Preparando motor ligero de voz (~31 MB)…',
          });
          toast('Preparando motor ligero (~31 MB) para transcribir…', { duration: 3500 });
          try {
            const prepared = await invoke<WhisperAsrStatus>('whisper_asr_prepare', { modelId: autoModel });
            if (prepared && Array.isArray(prepared.models)) {
              setWhisperStatus(prepared);
              setSelectedWhisperModel(autoModel);
            }
          } catch (prepErr) {
            setShowEnginePanel(true);
            throw prepErr instanceof Error
              ? prepErr
              : new Error(typeof prepErr === 'string' ? prepErr : 'No se pudo preparar el motor ligero de transcripción.');
          } finally {
            setPreparingModel(null);
            setPrepareProgress(null);
          }
          res = await invoke<{ text?: string; segments?: TranscriptSegment[]; language?: string; engine?: string }>(
            'whisper_local_transcribe',
            { requestId: makeReqId(), audioBase64, modelId: autoModel }
          );
        }
      }

      const rawText = String(res?.text || '').trim();
      const rawSegs = Array.isArray(res?.segments) ? res.segments : [];
      const paragraphs =
        rawSegs.length > 0
          ? groupTranscriptIntoParagraphs(rawSegs, false)
          : buildFallbackSegments(rawText, clip.durationSec);

      if (paragraphs.length === 0 && !rawText) {
        throw new Error('No se detectó voz reconocible en esta grabación.');
      }

      const fullText = paragraphs.map(p => `[${formatClock(p.startSec)}] ${p.text}`).join('\n\n') || rawText;
      const updatedAt = new Date().toISOString();
      const detectedLang = res?.language || 'es';
      const usedEngine = res?.engine || 'local-offline';

      persistClips(prev =>
        prev.map(c =>
          c.id === clip.id
            ? {
                ...c,
                transcriptSegments: paragraphs,
                transcriptText: fullText,
                transcriptUpdatedAt: updatedAt,
                transcriptLanguage: detectedLang,
                transcriptEngine: usedEngine,
              }
            : c
        )
      );
      toast.success('Transcripción local guardada');
    } catch (err) {
      const msg = typeof err === 'string' ? err : err instanceof Error ? err.message : 'No se pudo transcribir la grabación.';
      setTranscribeError(msg);
    } finally {
      setTranscribingId(null);
    }
  };

  // Word-level forced-aligned segments (drives BOTH Por tiempos and Corrido karaoke modes)
  const activeSegments = useMemo(() => {
    if (!selectedClip) return [];
    if (selectedClip.transcriptSegments && selectedClip.transcriptSegments.length > 0) {
      return selectedClip.transcriptSegments;
    }
    if (selectedClip.transcriptText) {
      return buildFallbackSegments(selectedClip.transcriptText, selectedClip.durationSec);
    }
    return [];
  }, [selectedClip]);

  const alignedSegments = useMemo(() => alignAllSegments(activeSegments), [activeSegments]);

  const activeCursor = useMemo(
    () => findActiveWordAtTime(alignedSegments, currentTime, playerOpen || isPlaying),
    [alignedSegments, currentTime, playerOpen, isPlaying]
  );

  // Smooth auto-scroll synced to active word (flow mode) or active block (timestamps mode)
  useEffect(() => {
    if (!autoScroll || !isPlaying) return;
    if (viewMode === 'flow' && activeWordRef.current) {
      activeWordRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } else if (viewMode === 'timestamps' && activeSegmentRef.current) {
      activeSegmentRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [autoScroll, isPlaying, viewMode, activeCursor.segIdx, viewMode === 'flow' ? activeCursor.wordIdx : 0]);

  const normalizedQuery = transcriptQuery.trim().toLowerCase();
  const matchCount = useMemo(() => {
    if (!normalizedQuery) return 0;
    let count = 0;
    for (const seg of alignedSegments) {
      for (const w of seg.words) {
        if (w.text.toLowerCase().includes(normalizedQuery)) count++;
      }
    }
    return count;
  }, [alignedSegments, normalizedQuery]);

  const handleCopyTranscript = () => {
    if (!selectedClip || activeSegments.length === 0) return;
    const text =
      viewMode === 'flow'
        ? activeSegments.map(s => s.text).join('\n\n')
        : activeSegments.map(s => `[${formatClock(s.startSec)}] ${s.text}`).join('\n\n');
    void navigator.clipboard?.writeText(text);
    setCopiedId(selectedClip.id);
    toast.success(viewMode === 'flow' ? 'Texto corrido copiado' : 'Transcripción con tiempos copiada');
    window.setTimeout(() => setCopiedId(prev => (prev === selectedClip.id ? null : prev)), 1800);
  };

  const handleExplicitSaveTranscript = () => {
    if (!selectedClip || activeSegments.length === 0) return;
    const fullText = activeSegments.map(s => `[${formatClock(s.startSec)}] ${s.text}`).join('\n\n');
    persistClips(prev =>
      prev.map(c =>
        c.id === selectedClip.id
          ? {
              ...c,
              transcriptSegments: activeSegments,
              transcriptText: fullText,
              transcriptUpdatedAt: new Date().toISOString(),
            }
          : c
      )
    );
    setSavedFeedbackId(selectedClip.id);
    toast.success('Transcripción guardada en esta grabación');
    window.setTimeout(() => setSavedFeedbackId(prev => (prev === selectedClip.id ? null : prev)), 1800);
  };

  const handleSendToNotes = () => {
    if (!selectedClip || activeSegments.length === 0) return;
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const paras = activeSegments
      .map(s => `<p><strong>[${formatClock(s.startSec)}]</strong> ${esc(s.text)}</p>`)
      .join('');
    const bmHtml =
      selectedClip.bookmarks && selectedClip.bookmarks.length > 0
        ? `<h3>Marcadores</h3><ul>${selectedClip.bookmarks.map(b => `<li><strong>${formatClock(b.sec)}</strong> — ${esc(b.label)}</li>`).join('')}</ul>`
        : '';
    addNote({
      title: `Grabadora: ${selectedClip.title}`,
      subtitle: `${formatClock(audioDuration || selectedClip.durationSec)} · ${activeSegments.length} bloques`,
      content: `<h2>${esc(selectedClip.title)}</h2>${bmHtml}${paras}`,
      course: 'General',
      courseColor: '#ec4899',
      isPinned: false,
      tags: ['grabadora', 'transcripcion'],
    });
    toast.success('Transcripción enviada a Notas');
  };

  const handleExportSrt = () => {
    if (!selectedClip || activeSegments.length === 0) return;
    const srt = exportTranscriptSrt(activeSegments);
    const safeName = selectedClip.title.replace(/[^\w\-]+/g, '_');
    triggerBlobDownload(new Blob([srt], { type: 'text/plain;charset=utf-8' }), `${safeName}.srt`);
    toast.success('Subtítulos .SRT descargados');
  };

  const handleExportWav = async () => {
    if (!selectedClip || !selectedAudio || exportingWav) return;
    setExportingWav(true);
    try {
      const commaIdx = selectedAudio.indexOf(',');
      const b64 = commaIdx >= 0 ? selectedAudio.slice(commaIdx + 1) : '';
      if (!b64) throw new Error('Audio vacío');
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) throw new Error('AudioContext no disponible');
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const ctx = new AudioCtx();
      const decoded = await ctx.decodeAudioData(bytes.buffer.slice(0));
      void ctx.close().catch(() => {});
      const wavBlob = encodeWav16kMono(decoded);
      const safeName = selectedClip.title.replace(/[^\w\-]+/g, '_');
      triggerBlobDownload(wavBlob, `${safeName}_16k.wav`);
      toast.success('Audio WAV 16 kHz descargado');
    } catch {
      toast.error('No se pudo convertir este clip a WAV');
    } finally {
      setExportingWav(false);
    }
  };

  return (
    <div
      data-grabadora-studio=""
      style={{
        height: '100%',
        display: 'grid',
        background: 'var(--canvas)',
        color: 'var(--ink)',
        overflow: 'hidden',
      }}
    >
      {/* ─── Left Column: Studio DSP Capture + Saved Recordings ─── */}
      <aside
        className="west-recorder-sidebar"
        style={{
          borderRight: '1px solid var(--line)',
          background: 'var(--surface-1)',
          display: 'flex',
          flexDirection: 'column',
          minHeight: 0,
          overflow: 'hidden',
        }}
      >
        <div className="west-recorder-capture">
          <div className="west-recorder-caption">
            <div className="west-recorder-status">
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 99,
                  background: recording ? (recordingPaused ? '#f59e0b' : '#ef4444') : 'var(--ink-3)',
                  boxShadow: recording && !recordingPaused ? '0 0 8px rgba(239,68,68,0.75)' : 'none',
                  opacity: recording ? 1 : 0.45,
                }}
              />
              <span style={{ fontSize: 12, fontWeight: 650, color: recording ? (recordingPaused ? '#d97706' : '#ef4444') : 'var(--ink-2)', fontFamily: 'var(--font-mono)' }}>
                {recording ? formatClock(elapsedSec) : 'Grabadora'}
              </span>
              {recording && (
                <span
                  style={{
                    fontSize: 10,
                    fontWeight: 600,
                    fontFamily: 'var(--font-mono)',
                    padding: '1px 6px',
                    borderRadius: 99,
                    background: recordingPaused
                      ? 'rgba(245,158,11,0.14)'
                      : liveSpeaking
                        ? 'rgba(16,185,129,0.14)'
                        : 'var(--canvas)',
                    color: recordingPaused ? '#d97706' : liveSpeaking ? '#10b981' : 'var(--ink-3)',
                    border: '1px solid var(--line)',
                  }}
                >
                  {recordingPaused ? 'Pausa' : liveSpeaking ? 'Voz' : 'Silencio'}
                </span>
              )}
              {recording && liveDb !== null && !recordingPaused && (
                <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--ink-3)' }}>
                  {liveDb} dB
                </span>
              )}
            </div>
            <div className="west-recorder-tools">
              <button
                type="button"
                className="btn-secondary"
                data-grabadora-engine-btn=""
                onClick={() => setShowEnginePanel(v => !v)}
                aria-expanded={showEnginePanel}
                aria-label="Motor local"
                title="Micrófono y motor de transcripción local en español"
                style={{
                  height: 28,
                  minHeight: 28,
                  padding: '0 9px',
                  fontSize: 11,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  borderColor: showEnginePanel ? 'var(--accent)' : undefined,
                  color: 'var(--ink-2)',
                }}
              >
                <Mic size={12} />
                <span>Motor local</span>
                {whisperStatus.binaryReady && whisperStatus.installedModels.length > 0 && (
                  <span style={{ width: 6, height: 6, borderRadius: 99, background: '#10b981' }} />
                )}
              </button>
              {onOpenSettings && (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={onOpenSettings}
                  aria-label="Preferencias de Grabadora"
                  title="Preferencias de Grabadora"
                  style={{ width: 28, height: 28, minHeight: 28, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                >
                  <Sliders size={13} />
                </button>
              )}
            </div>
          </div>

          {/* Studio Live Waveform Canvas */}
          <div
            style={{
              height: 86,
              borderRadius: 11,
              border: recording
                ? recordingPaused
                  ? '1px solid rgba(245,158,11,0.5)'
                  : '1px solid color-mix(in srgb, #ef4444 45%, var(--line))'
                : '1px solid var(--line)',
              background: 'var(--canvas)',
              padding: '8px 10px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
              position: 'relative',
            }}
          >
            <canvas
              ref={waveCanvasRef}
              aria-label="Visualizador gráfico de ondas de audio"
              style={{ width: '100%', height: '100%', display: 'block' }}
            />
            {recording && liveBookmarks.length > 0 && (
              <span
                style={{
                  position: 'absolute',
                  top: 6,
                  right: 8,
                  fontSize: 10,
                  fontFamily: 'var(--font-mono)',
                  padding: '1px 6px',
                  borderRadius: 99,
                  background: 'rgba(245,158,11,0.16)',
                  color: '#d97706',
                  fontWeight: 600,
                }}
              >
                {liveBookmarks.length} {liveBookmarks.length === 1 ? 'marca' : 'marcas'}
              </span>
            )}
          </div>

          {/* Primary Capture Controls */}
          {recording ? (
            <div className="west-recorder-capture-actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={togglePauseRecording}
                title={recordingPaused ? 'Reanudar grabación' : 'Pausar grabación'}
                style={{
                  height: 38,
                  padding: '0 12px',
                  borderRadius: 10,
                  fontSize: 12,
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                {recordingPaused ? <Play size={13} /> : <Pause size={13} />}
                {recordingPaused ? 'Seguir' : 'Pausa'}
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={addLiveBookmark}
                title="Añadir marcador en este segundo (tecla M)"
                style={{
                  height: 38,
                  padding: '0 11px',
                  borderRadius: 10,
                  fontSize: 12,
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                }}
              >
                <Bookmark size={12.5} />
                Marca
              </button>
              <button
                type="button"
                onClick={stopRecording}
                style={{
                  flex: 1,
                  height: 38,
                  borderRadius: 10,
                  border: '1px solid color-mix(in srgb, #ef4444 48%, var(--line))',
                  background: '#ef4444',
                  color: '#ffffff',
                  fontSize: 12.5,
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 7,
                }}
              >
                <Square size={12} fill="currentColor" /> Detener
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="btn-primary"
              onClick={() => void startRecording()}
              style={{
                height: 38,
                borderRadius: 10,
                fontSize: 13,
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
              }}
            >
              <Mic size={14.5} /> Empezar a grabar
            </button>
          )}
        </div>

        {/* Local Studio Microphone & Offline Spanish Transcription Engine Drawer */}
        {showEnginePanel && (
          <div
            data-grabadora-engine-drawer=""
            style={{
              padding: '12px 16px',
              borderBottom: '1px solid var(--line)',
              background: 'var(--canvas)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              maxHeight: 330,
              overflowY: 'auto',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 11.5, fontWeight: 650, color: 'var(--ink)' }}>
                Micrófono y motor de transcripción local
              </span>
              <button
                type="button"
                onClick={() => setShowEnginePanel(false)}
                aria-label="Cerrar panel de motor local"
                style={{ border: 'none', background: 'transparent', color: 'var(--ink-3)', cursor: 'pointer', padding: 2, display: 'inline-flex' }}
              >
                <X size={13} />
              </button>
            </div>

            {audioDevices.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <label style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--ink-3)' }}>Micrófono</label>
                <WestSelect
                  ariaLabel="Seleccionar micrófono"
                  compact
                  value={selectedDeviceId}
                  onChange={setSelectedDeviceId}
                  options={[
                    { value: 'default', label: 'Predeterminado del sistema' },
                    ...audioDevices.map((d, i) => ({
                      value: d.deviceId,
                      label: d.label || `Micrófono ${i + 1}`,
                    })),
                  ]}
                  style={{ width: '100%' }}
                />
              </div>
            )}

            {/* Local Spanish transcription packages (100% offline, zero external services) */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: 10.5, fontWeight: 650, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '0.05em', fontFamily: 'var(--font-mono)' }}>
                  Motor de voz en español (100% local)
                </span>
              </div>

              {whisperStatus.models.map(m => {
                const isInstalled = whisperStatus.binaryReady && m.installed;
                const isSelected = selectedWhisperModel === m.id;
                const isPreparing = preparingModel === m.id;
                return (
                  <div
                    key={m.id}
                    style={{
                      padding: '8px 10px',
                      borderRadius: 9,
                      border: isSelected && isInstalled ? '1px solid var(--accent)' : '1px solid var(--line)',
                      background: 'var(--surface-1)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 5,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: 11.5, fontWeight: 620, color: 'var(--ink)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span>{m.label}</span>
                          <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--ink-3)', fontWeight: 500 }}>
                            ~{m.approxMb} MB
                          </span>
                        </div>
                        <div style={{ fontSize: 10.5, color: 'var(--ink-3)', lineHeight: 1.35, marginTop: 2 }}>
                          {m.description}
                        </div>
                      </div>
                      {isInstalled ? (
                        <button
                          type="button"
                          className={isSelected ? 'btn-primary' : 'btn-secondary'}
                          onClick={() => handleSelectWhisperModel(m.id)}
                          style={{ height: 24, minHeight: 24, padding: '0 8px', fontSize: 10.5, flexShrink: 0 }}
                        >
                          {isSelected ? 'Activo' : 'Usar'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn-secondary"
                          disabled={Boolean(preparingModel)}
                          onClick={() => void handlePrepareWhisper(m.id)}
                          style={{ height: 24, minHeight: 24, padding: '0 9px', fontSize: 10.5, flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                        >
                          <Download size={11} />
                          {isPreparing ? `${prepareProgress?.percent ?? 0}%` : 'Descargar'}
                        </button>
                      )}
                    </div>

                    {isPreparing && prepareProgress && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <div style={{ width: '100%', height: 4, borderRadius: 99, background: 'var(--line)', overflow: 'hidden' }}>
                          <div
                            style={{
                              width: `${Math.max(4, prepareProgress.percent)}%`,
                              height: '100%',
                              background: 'var(--accent)',
                              transition: 'width 160ms ease',
                            }}
                          />
                        </div>
                        <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--ink-3)' }}>
                          {prepareProgress.message} ({prepareProgress.percent}%)
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 3, padding: '7px 9px', borderRadius: 8, background: 'var(--surface-1)', border: '1px solid var(--line-soft)', fontSize: 10.5, color: 'var(--ink-3)', lineHeight: 1.45 }}>
              <span>Captura directa sin pérdidas · Analizador vocal 300–3400 Hz · Transcripción 100% en tu equipo sin conexión</span>
            </div>
          </div>
        )}

        {/* Saved Recordings List */}
        <div style={{ padding: '12px 16px 8px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
            Grabaciones ({clips.length})
          </span>
          {enableShortcut && (
            <span style={{ fontSize: 10.5, fontFamily: 'var(--font-mono)', color: 'var(--ink-3)' }}>
              Ctrl+Shift+F
            </span>
          )}
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: '0 12px 16px', display: 'flex', flexDirection: 'column', gap: 6 }}>
          {clips.length === 0 ? (
            <div style={{ padding: '26px 14px', textAlign: 'center', fontSize: 12, color: 'var(--ink-3)', lineHeight: 1.5 }}>
              Aún no tienes grabaciones guardadas. Pulsa «Empezar a grabar» para capturar tu primera nota de voz.
            </div>
          ) : (
            clips.map(clip => {
              const isSelected = selectedClip?.id === clip.id;
              const hasTranscript = Boolean((clip.transcriptSegments && clip.transcriptSegments.length > 0) || clip.transcriptText);
              return (
                <div
                  key={clip.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedId(clip.id)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedId(clip.id);
                    }
                  }}
                  style={{
                    padding: '11px 12px',
                    borderRadius: 10,
                    border: isSelected ? '1px solid var(--line-strong)' : '1px solid var(--line)',
                    background: isSelected ? 'var(--canvas)' : 'transparent',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    transition: 'background 0.14s ease, border-color 0.14s ease',
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 13, fontWeight: isSelected ? 610 : 540, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {clip.title}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 3, fontSize: 11, color: 'var(--ink-3)', flexWrap: 'wrap' }}>
                      <span style={{ fontFamily: 'var(--font-mono)' }}>{formatClock(clip.durationSec)}</span>
                      <span>·</span>
                      <span>{new Date(clip.createdAt).toLocaleDateString('es-ES', { day: '2-digit', month: 'short' })}</span>
                      {hasTranscript && (
                        <span
                          style={{
                            fontSize: 10,
                            fontWeight: 600,
                            padding: '1px 6px',
                            borderRadius: 99,
                            background: 'var(--surface-1)',
                            border: '1px solid var(--line)',
                            color: 'var(--ink-2)',
                          }}
                        >
                          {clip.transcriptLanguage && clip.transcriptLanguage !== 'auto'
                            ? clip.transcriptLanguage.toUpperCase()
                            : 'Transcrito'}
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn-secondary"
                    aria-label={`Eliminar ${clip.title}`}
                    title="Eliminar grabación"
                    onClick={e => {
                      e.stopPropagation();
                      setConfirmDeleteClipId(clip.id);
                    }}
                    style={{ width: 26, height: 26, minHeight: 26, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* ─── Right Column: Dual-Envelope Scrubber & Dual-Mode Synced Transcript ─── */}
      <section style={{ position: 'relative', display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0, overflow: 'hidden', background: 'var(--canvas)' }}>
        {!selectedClip ? (
          <div style={{ position: 'relative', flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 36, textAlign: 'center', gap: 16 }}>
            <div style={{ position: 'absolute', top: 18, right: 22, display: 'flex', alignItems: 'center', gap: 8 }}>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setVoiceAgentMode('quick_order')}
                title="Dictar una orden rápida para crear tareas, notas, apuntes o eventos"
                style={{
                  height: 34,
                  minHeight: 34,
                  padding: '0 13px',
                  borderRadius: 10,
                  fontSize: 12.5,
                  fontWeight: 580,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 7,
                  borderColor: 'color-mix(in srgb, var(--accent) 34%, var(--line))',
                  background: 'color-mix(in srgb, var(--accent) 8%, var(--surface-1))',
                  color: 'var(--ink)',
                }}
              >
                <AudioLines size={14} style={{ color: 'var(--accent)' }} />
                <span>Orden rápida</span>
              </button>
            </div>
            <div style={{
              width: 64, height: 64, borderRadius: 18,
              border: '1px solid var(--line)',
              background: 'linear-gradient(180deg, var(--surface-1) 0%, var(--surface-2) 100%)',
              boxShadow: '0 10px 30px rgba(0,0,0,0.08)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              color: 'var(--accent)', position: 'relative',
            }}>
              <AudioLines size={26} strokeWidth={1.75} />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxWidth: 420 }}>
              <div style={{ fontSize: 18, fontWeight: 650, letterSpacing: '-0.02em', color: 'var(--ink)' }}>
                Estudio de grabación
              </div>
              <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ink-3)', lineHeight: 1.6 }}>
                Graba clases, ideas o notas de voz con audio limpio en tu equipo, añade marcas en vivo y transcribe cuando lo necesites.
              </p>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 6, maxWidth: 420 }}>
              {['Audio limpio', 'Marcadores en vivo (M)', 'Transcripción local', 'Exportar WAV / WebM'].map(tag => (
                <span key={tag} style={{
                  fontSize: 11, fontWeight: 520,
                  padding: '4px 10px', borderRadius: 999,
                  background: 'var(--surface-1)', border: '1px solid var(--line-soft)',
                  color: 'var(--ink-2)',
                }}>
                  {tag}
                </span>
              ))}
            </div>
            {!recording && (
              <button
                type="button"
                className="btn-primary"
                onClick={() => void startRecording()}
                style={{
                  marginTop: 4, height: 38, padding: '0 20px', borderRadius: 10,
                  fontSize: 13, fontWeight: 600,
                  display: 'inline-flex', alignItems: 'center', gap: 8,
                }}
              >
                <Mic size={14.5} /> Empezar a grabar
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Top Bar + Studio Dual-Envelope Interactive Scrubber */}
            <header
              style={{
                padding: '16px 24px 14px',
                borderBottom: '1px solid var(--line)',
                display: 'flex',
                flexDirection: 'column',
                gap: 11,
                flexShrink: 0,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14, flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: 180 }}>
                  <input
                    type="text"
                    value={titleDraft}
                    onChange={e => setTitleDraft(e.target.value)}
                    onBlur={commitTitle}
                    onKeyDown={e => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                    }}
                    aria-label="Título de la grabación"
                    style={{
                      width: '100%',
                      fontSize: 17,
                      fontWeight: 620,
                      letterSpacing: '-0.02em',
                      color: 'var(--ink)',
                      background: 'transparent',
                      border: 'none',
                      padding: 0,
                      outline: 'none',
                    }}
                  />
                  <div style={{ fontSize: 11.5, color: 'var(--ink-3)', marginTop: 3, fontFamily: 'var(--font-mono)', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span>
                      {formatClock(audioDuration || selectedClip.durationSec)} ·{' '}
                      {new Date(selectedClip.createdAt).toLocaleString('es-ES', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    {speechRegions.length > 0 && (
                      <span style={{ padding: '1px 7px', borderRadius: 99, border: '1px solid var(--line)', background: 'var(--surface-1)', color: 'var(--ink-3)', fontSize: 10 }}>
                        {speechRegions.length} {speechRegions.length === 1 ? 'tramo vocal' : 'tramos vocales'}
                      </span>
                    )}
                    {formatEngineBadge(selectedClip.transcriptEngine, selectedClip.transcriptLanguage) && (
                      <span style={{ padding: '1px 7px', borderRadius: 99, border: '1px solid var(--line)', background: 'var(--surface-1)', color: 'var(--ink-2)', fontSize: 10 }}>
                        {formatEngineBadge(selectedClip.transcriptEngine, selectedClip.transcriptLanguage)}
                      </span>
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={!selectedAudio || transcribingId === selectedClip.id}
                    onClick={() => void handleTranscribeDetailed(selectedClip)}
                    style={{ height: 32, minHeight: 32, padding: '0 13px', fontSize: 12, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6 }}
                  >
                    {transcribingId === selectedClip.id ? (
                      <>
                        <RefreshCw size={13} style={{ animation: 'spin 1s linear infinite' }} /> Transcribiendo…
                      </>
                    ) : (
                      <>
                        <FileText size={13} /> Transcribir audio
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={handleAddPlaybackBookmark}
                    title="Marcar el instante actual"
                    style={{ height: 32, minHeight: 32, padding: '0 10px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 }}
                  >
                    <Bookmark size={12.5} /> Marca
                  </button>

                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => setVoiceAgentMode('quick_order')}
                    title="Dictar una orden rápida para crear tareas, notas, apuntes o eventos"
                    style={{
                      height: 32,
                      minHeight: 32,
                      padding: '0 11px',
                      fontSize: 12,
                      fontWeight: 560,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      borderColor: 'color-mix(in srgb, var(--accent) 34%, var(--line))',
                      background: 'color-mix(in srgb, var(--accent) 8%, var(--surface-1))',
                      color: 'var(--ink)',
                    }}
                  >
                    <AudioLines size={13} style={{ color: 'var(--accent)' }} />
                    <span>Orden rápida</span>
                  </button>

                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      border: '1px solid var(--line)',
                      borderRadius: 8,
                      overflow: 'hidden',
                      background: 'var(--surface-1)',
                    }}
                  >
                    <button
                      type="button"
                      disabled={!selectedAudio || exportingWav}
                      onClick={() => void handleExportWav()}
                      title="Exportar audio WAV 16 kHz mono"
                      style={{
                        height: 30,
                        padding: '0 9px',
                        fontSize: 11,
                        fontFamily: 'var(--font-mono)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        background: 'transparent',
                        border: 'none',
                        borderRight: '1px solid var(--line)',
                        color: 'var(--ink-2)',
                        cursor: exportingWav ? 'wait' : 'pointer',
                      }}
                    >
                      <Download size={11.5} /> {exportingWav ? '…' : 'WAV'}
                    </button>

                    <a
                      href={selectedAudio}
                      aria-disabled={!selectedAudio}
                      download={`${selectedClip.title.replace(/[^\w\-]+/g, '_')}.webm`}
                      title="Descargar audio WebM original"
                      aria-label="Descargar audio WebM"
                      style={{
                        height: 30,
                        padding: '0 9px',
                        fontSize: 11,
                        fontFamily: 'var(--font-mono)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        color: 'var(--ink-2)',
                        textDecoration: 'none',
                      }}
                    >
                      <Download size={11.5} /> WebM
                    </a>
                  </div>
                </div>
              </div>

              {/* Dual-Envelope Interactive Waveform Scrubber Deck */}
              <div
                style={{
                  padding: '10px 14px',
                  borderRadius: 11,
                  border: '1px solid var(--line)',
                  background: 'var(--surface-1)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                }}
              >
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => handleSeekTo(currentTime - 5, isPlaying)}
                    title="Retroceder 5 s (←)"
                    aria-label="Retroceder 5 segundos"
                    style={{ width: 28, height: 28, minHeight: 28, borderRadius: 99, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                  >
                    <RotateCcw size={12} />
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={!selectedAudio}
                    onClick={handleTogglePlay}
                    title={isPlaying ? 'Pausar (Espacio)' : 'Reproducir (Espacio)'}
                    aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
                    style={{ width: 34, height: 34, minHeight: 34, borderRadius: 99, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                  >
                    {isPlaying ? <Pause size={13.5} /> : <Play size={13.5} />}
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => handleSeekTo(currentTime + 5, isPlaying)}
                    title="Avanzar 5 s (→)"
                    aria-label="Avanzar 5 segundos"
                    style={{ width: 28, height: 28, minHeight: 28, borderRadius: 99, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                  >
                    <RotateCw size={12} />
                  </button>
                </div>
                <span style={{ fontSize: 11.5, fontFamily: 'var(--font-mono)', color: 'var(--ink-2)', minWidth: 40 }}>
                  {formatClock(hoverTime !== null ? hoverTime : currentTime)}
                </span>
                <div
                  style={{ flex: 1, height: 46, position: 'relative', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
                  onMouseDown={e => {
                    scrubbingRef.current = true;
                    scrubWaveformAtClientX(e.clientX, false);
                  }}
                  onMouseMove={e => {
                    const canvas = playbackCanvasRef.current;
                    if (!canvas) return;
                    const rect = canvas.getBoundingClientRect();
                    const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
                    const dur = Math.max(0.1, audioDuration || selectedClip.durationSec || 1);
                    setHoverX(x);
                    setHoverTime((x / Math.max(1, rect.width)) * dur);
                    if (scrubbingRef.current) scrubWaveformAtClientX(e.clientX, false);
                  }}
                  onMouseUp={() => { scrubbingRef.current = false; }}
                  onMouseLeave={() => {
                    scrubbingRef.current = false;
                    setHoverX(null);
                    setHoverTime(null);
                  }}
                  title="Haz clic o arrastra sobre la onda para saltar a cualquier momento (Espacio: reproducir · ←/→: ±5s · B: marca)"
                >
                  <canvas
                    ref={playbackCanvasRef}
                    aria-label="Onda de reproducción interactiva"
                    style={{ width: '100%', height: '100%', display: 'block' }}
                  />
                </div>
                <span style={{ fontSize: 11.5, fontFamily: 'var(--font-mono)', color: 'var(--ink-3)', minWidth: 40, textAlign: 'right' }}>
                  {formatClock(audioDuration || selectedClip.durationSec)}
                </span>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={cycleSpeed}
                  title="Cambiar velocidad de reproducción"
                  style={{ height: 26, minHeight: 26, padding: '0 8px', fontSize: 11, fontFamily: 'var(--font-mono)', flexShrink: 0 }}
                >
                  {playbackRate}x
                </button>
              </div>

              {/* Bookmarks Bar */}
              {selectedClip.bookmarks && selectedClip.bookmarks.length > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '0.05em', fontFamily: 'var(--font-mono)' }}>
                    Marcas:
                  </span>
                  {selectedClip.bookmarks.map(bm => (
                    <span
                      key={bm.id}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        height: 24,
                        padding: '0 8px',
                        borderRadius: 99,
                        border: '1px solid rgba(245,158,11,0.38)',
                        background: 'rgba(245,158,11,0.1)',
                        color: 'var(--ink)',
                        fontSize: 11,
                      }}
                    >
                      {editingBookmarkId === bm.id ? (
                        <input
                          type="text"
                          autoFocus
                          value={editingBookmarkLabel}
                          onChange={e => setEditingBookmarkLabel(e.target.value)}
                          onBlur={() => renameBookmark(bm.id, editingBookmarkLabel)}
                          onKeyDown={e => {
                            if (e.key === 'Enter') renameBookmark(bm.id, editingBookmarkLabel);
                            if (e.key === 'Escape') setEditingBookmarkId(null);
                          }}
                          style={{
                            width: 92,
                            height: 18,
                            padding: '0 4px',
                            fontSize: 11,
                            border: '1px solid var(--accent)',
                            borderRadius: 4,
                            background: 'var(--canvas)',
                            color: 'var(--ink)',
                            outline: 'none',
                          }}
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleSeekTo(bm.sec, true)}
                          onDoubleClick={() => {
                            setEditingBookmarkId(bm.id);
                            setEditingBookmarkLabel(bm.label);
                          }}
                          title="Clic para saltar · Doble clic para renombrar"
                          style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', color: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11 }}
                        >
                          <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 650, color: '#d97706' }}>{formatClock(bm.sec)}</span>
                          <span>{bm.label}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => removeBookmark(bm.id)}
                        aria-label={`Quitar ${bm.label}`}
                        style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', color: 'var(--ink-3)', display: 'inline-flex' }}
                      >
                        <X size={10.5} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </header>

            {/* Transcript Body */}
            <div style={{ flex: 1, overflowY: 'auto', padding: '18px 26px 32px', display: 'flex', flexDirection: 'column', gap: 14 }}>
              {transcribeError && (
                <div
                  style={{
                    padding: '12px 14px',
                    borderRadius: 10,
                    border: '1px solid color-mix(in srgb, #e5484d 35%, var(--line))',
                    background: 'color-mix(in srgb, #e5484d 7%, var(--surface-1))',
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 10,
                    fontSize: 12.5,
                    color: 'var(--ink)',
                    lineHeight: 1.5,
                  }}
                >
                  <AlertCircle size={15} style={{ color: '#e5484d', flexShrink: 0, marginTop: 2 }} />
                  <div>
                    <div style={{ fontWeight: 600 }}>No se pudo completar la transcripción</div>
                    <div style={{ color: 'var(--ink-2)', marginTop: 2 }}>{transcribeError}</div>
                  </div>
                </div>
              )}

              {alignedSegments.length === 0 ? (
                <div
                  style={{
                    flex: 1,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    textAlign: 'center',
                    padding: '36px 20px',
                    borderRadius: 12,
                    border: '1px dashed var(--line)',
                    background: 'var(--surface-1)',
                    gap: 10,
                  }}
                >
                  <FileText size={22} style={{ color: 'var(--ink-3)' }} />
                  <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--ink)' }}>
                    Sin transcripción generada
                  </div>
                  <p style={{ margin: 0, maxWidth: 440, fontSize: 12.5, color: 'var(--ink-3)', lineHeight: 1.55 }}>
                    Pulsa «Transcribir audio» para obtener el texto sincronizado en dos modos: <strong>Por tiempos</strong> y <strong>Corrido</strong> con iluminación palabra por palabra.
                  </p>
                </div>
              ) : (
                <>
                  {/* Dual-Mode Toggle + Search + Actions Strip */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                    {/* Segmented Mode Switcher: Por tiempos | Corrido */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <div
                        role="tablist"
                        aria-label="Modo de visualización de transcripción"
                        style={{
                          display: 'inline-flex',
                          padding: 3,
                          borderRadius: 9,
                          border: '1px solid var(--line)',
                          background: 'var(--surface-1)',
                          gap: 2,
                        }}
                      >
                        <button
                          type="button"
                          role="tab"
                          aria-selected={viewMode === 'timestamps'}
                          data-transcript-mode="timestamps"
                          onClick={() => setViewMode('timestamps')}
                          style={{
                            height: 26,
                            padding: '0 10px',
                            borderRadius: 7,
                            border: 'none',
                            background: viewMode === 'timestamps' ? 'var(--canvas)' : 'transparent',
                            boxShadow: viewMode === 'timestamps' ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                            color: viewMode === 'timestamps' ? 'var(--ink)' : 'var(--ink-3)',
                            fontSize: 11.5,
                            fontWeight: viewMode === 'timestamps' ? 620 : 520,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            transition: 'all 140ms ease',
                          }}
                        >
                          <ListOrdered size={12.5} />
                          Por tiempos
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={viewMode === 'flow'}
                          data-transcript-mode="flow"
                          onClick={() => setViewMode('flow')}
                          style={{
                            height: 26,
                            padding: '0 10px',
                            borderRadius: 7,
                            border: 'none',
                            background: viewMode === 'flow' ? 'var(--canvas)' : 'transparent',
                            boxShadow: viewMode === 'flow' ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                            color: viewMode === 'flow' ? 'var(--ink)' : 'var(--ink-3)',
                            fontSize: 11.5,
                            fontWeight: viewMode === 'flow' ? 620 : 520,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            transition: 'all 140ms ease',
                          }}
                        >
                          <AlignLeft size={12.5} />
                          Corrido
                        </button>
                      </div>

                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => setAutoScroll(v => !v)}
                        title="Desplazar automáticamente al texto que suena"
                        style={{
                          height: 30,
                          minHeight: 30,
                          padding: '0 9px',
                          fontSize: 11,
                          borderColor: autoScroll ? 'color-mix(in srgb, var(--accent) 45%, var(--line))' : undefined,
                          color: autoScroll ? 'var(--accent)' : 'var(--ink-3)',
                        }}
                      >
                        {autoScroll ? 'Seguir audio: Sí' : 'Seguir audio: No'}
                      </button>

                      {/* Search inside transcript */}
                      <div style={{ position: 'relative', width: 175 }}>
                        <Search size={12} style={{ position: 'absolute', left: 9, top: '50%', transform: 'translateY(-50%)', color: 'var(--ink-3)', pointerEvents: 'none' }} />
                        <input
                          type="text"
                          value={transcriptQuery}
                          onChange={e => setTranscriptQuery(e.target.value)}
                          placeholder="Buscar palabra…"
                          aria-label="Buscar en transcripción"
                          style={{
                            width: '100%',
                            height: 30,
                            padding: normalizedQuery ? '0 46px 0 28px' : '0 10px 0 28px',
                            borderRadius: 8,
                            border: '1px solid var(--line)',
                            background: 'var(--surface-1)',
                            color: 'var(--ink)',
                            fontSize: 11.5,
                            outline: 'none',
                            boxSizing: 'border-box',
                          }}
                        />
                        {normalizedQuery && (
                          <span style={{ position: 'absolute', right: 7, top: '50%', transform: 'translateY(-50%)', fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--ink-3)' }}>
                            {matchCount}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Utility Actions */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => setVoiceAgentMode('audio_analysis')}
                        title="Convertir esta transcripción en tareas, notas, apuntes, eventos o carpetas (con confirmación)"
                        style={{
                          height: 28,
                          minHeight: 28,
                          padding: '0 10px',
                          fontSize: 11.5,
                          fontWeight: 600,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          borderColor: 'color-mix(in srgb, var(--accent) 42%, var(--line))',
                          background: 'color-mix(in srgb, var(--accent) 12%, var(--surface-2))',
                          color: 'var(--accent)',
                        }}
                      >
                        <Layers size={12.5} /> Usar audio en app
                      </button>
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={handleSendToNotes}
                        title="Crear una nota con esta transcripción"
                        style={{ height: 28, minHeight: 28, padding: '0 10px', fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 5 }}
                      >
                        <NotebookPen size={12} /> A Notas
                      </button>
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={handleExportSrt}
                        title="Descargar subtítulos .SRT"
                        style={{ height: 28, minHeight: 28, padding: '0 9px', fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 5 }}
                      >
                        <Subtitles size={12} /> SRT
                      </button>
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={handleCopyTranscript}
                        style={{ height: 28, minHeight: 28, padding: '0 10px', fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 5 }}
                      >
                        <Check size={12} style={{ opacity: copiedId === selectedClip.id ? 1 : 0.45 }} />
                        {copiedId === selectedClip.id ? 'Copiado' : 'Copiar'}
                      </button>
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={handleExplicitSaveTranscript}
                        style={{ height: 28, minHeight: 28, padding: '0 10px', fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 5 }}
                      >
                        <FileCheck size={12} />
                        {savedFeedbackId === selectedClip.id ? 'Guardado' : 'Guardar'}
                      </button>
                    </div>
                  </div>

                  {/* ─── MODE 1: CORRIDO (Continuous Reading with Real-Time Word Karaoke Illumination) ─── */}
                  {viewMode === 'flow' ? (
                    <div
                      data-transcript-view="flow"
                      style={{
                        padding: '24px 28px 32px',
                        borderRadius: 14,
                        border: '1px solid var(--line)',
                        background: 'var(--surface-1)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 18,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11, color: 'var(--ink-3)', paddingBottom: 10, borderBottom: '1px solid var(--line-soft)' }}>
                        <span>Lectura continua sincronizada · Haz clic en cualquier palabra para reproducir desde ese punto</span>
                        <span style={{ fontFamily: 'var(--font-mono)' }}>{alignedSegments.reduce((n, s) => n + s.words.length, 0)} palabras</span>
                      </div>
                      <div style={{ maxWidth: 780, display: 'flex', flexDirection: 'column', gap: 16 }}>
                        {alignedSegments.map((seg, sIdx) => (
                          <p
                            key={`${seg.startSec}-${sIdx}`}
                            style={{
                              margin: 0,
                              fontSize: 16.5,
                              lineHeight: 1.95,
                              letterSpacing: '-0.005em',
                              color: 'var(--ink)',
                              wordBreak: 'break-word',
                            }}
                          >
                            {seg.words.map((w, wIdx) => {
                              const hasCursor = activeCursor.segIdx >= 0;
                              const isCurrent = activeCursor.segIdx === sIdx && activeCursor.wordIdx === wIdx;
                              const isPast =
                                hasCursor &&
                                (sIdx < activeCursor.segIdx ||
                                  (sIdx === activeCursor.segIdx && wIdx < activeCursor.wordIdx));
                              const isMatch = Boolean(normalizedQuery && w.text.toLowerCase().includes(normalizedQuery));

                              return (
                                <React.Fragment key={`${sIdx}-${wIdx}`}>
                                  <button
                                    ref={isCurrent ? activeWordRef : undefined}
                                    type="button"
                                    data-seg-idx={sIdx}
                                    data-word-idx={wIdx}
                                    data-word-state={isCurrent ? 'active' : isPast ? 'past' : 'upcoming'}
                                    onClick={() => handleSeekTo(w.startSec, true)}
                                    title={`${formatClock(w.startSec)}`}
                                    style={{
                                      display: 'inline',
                                      border: 'none',
                                      padding: isCurrent ? '2px 5px' : isMatch ? '1px 4px' : '1px 1.5px',
                                      margin: isCurrent ? '0 1px' : 0,
                                      borderRadius: 6,
                                      font: 'inherit',
                                      lineHeight: 'inherit',
                                      cursor: 'pointer',
                                      background: isCurrent
                                        ? 'color-mix(in srgb, var(--accent) 20%, transparent)'
                                        : isMatch
                                          ? 'rgba(245, 158, 11, 0.24)'
                                          : 'transparent',
                                      color: isCurrent
                                        ? 'var(--ink)'
                                        : isPast || !hasCursor
                                          ? 'var(--ink)'
                                          : 'var(--ink-3)',
                                      fontWeight: isCurrent ? 650 : 420,
                                      boxShadow: isCurrent ? 'inset 0 -2px 0 var(--accent)' : 'none',
                                      transition: 'background 110ms ease, color 140ms ease, box-shadow 110ms ease',
                                    }}
                                  >
                                    {w.text}
                                  </button>{' '}
                                </React.Fragment>
                              );
                            })}
                          </p>
                        ))}
                      </div>
                    </div>
                  ) : (
                    /* ─── MODE 2: POR TIEMPOS (Timestamped Blocks with Word-Level Precision Seek, Glow & Inline Edit) ─── */
                    <div data-transcript-view="timestamps" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      {alignedSegments.map((seg, sIdx) => {
                        const isActiveSeg = sIdx === activeCursor.segIdx;
                        const isEditingThis = editingSegIdx === sIdx;
                        return (
                          <div
                            key={`${seg.startSec}-${sIdx}`}
                            ref={isActiveSeg ? activeSegmentRef : undefined}
                            data-seg-block={sIdx}
                            data-seg-active={isActiveSeg ? 'true' : 'false'}
                            onClick={() => { if (!isEditingThis) handleSeekTo(seg.startSec, true); }}
                            style={{
                              textAlign: 'left',
                              padding: '13px 16px',
                              borderRadius: 12,
                              border: isEditingThis || isActiveSeg ? '1px solid var(--accent)' : '1px solid var(--line)',
                              background: isActiveSeg
                                ? 'color-mix(in srgb, var(--accent) 8%, var(--surface-1))'
                                : 'var(--surface-1)',
                              cursor: isEditingThis ? 'default' : 'pointer',
                              display: 'grid',
                              gridTemplateColumns: '68px minmax(0, 1fr) auto',
                              gap: 12,
                              alignItems: 'start',
                              transition: 'border-color 0.16s ease, background 0.16s ease',
                            }}
                          >
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                handleSeekTo(seg.startSec, true);
                              }}
                              style={{
                                fontSize: 11,
                                fontFamily: 'var(--font-mono)',
                                fontWeight: 620,
                                padding: '3px 7px',
                                borderRadius: 6,
                                background: isActiveSeg ? 'var(--accent)' : 'var(--canvas)',
                                color: isActiveSeg ? '#ffffff' : 'var(--ink-2)',
                                border: isActiveSeg ? '1px solid transparent' : '1px solid var(--line)',
                                textAlign: 'center',
                                marginTop: 2,
                                cursor: 'pointer',
                              }}
                            >
                              {formatClock(seg.startSec)}
                            </button>

                            {isEditingThis ? (
                              <div
                                onClick={e => e.stopPropagation()}
                                style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}
                              >
                                <textarea
                                  autoFocus
                                  rows={Math.max(2, Math.min(6, Math.ceil(editingSegText.length / 75)))}
                                  value={editingSegText}
                                  onChange={e => setEditingSegText(e.target.value)}
                                  onKeyDown={e => {
                                    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                                      e.preventDefault();
                                      saveEditedSegment(sIdx, editingSegText);
                                    } else if (e.key === 'Escape') {
                                      setEditingSegIdx(null);
                                    }
                                  }}
                                  style={{
                                    width: '100%',
                                    padding: '8px 10px',
                                    borderRadius: 8,
                                    border: '1px solid var(--line-strong)',
                                    background: 'var(--canvas)',
                                    color: 'var(--ink)',
                                    fontSize: 13.5,
                                    lineHeight: 1.6,
                                    resize: 'vertical',
                                    outline: 'none',
                                    boxSizing: 'border-box',
                                  }}
                                />
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                  <button
                                    type="button"
                                    className="btn-primary"
                                    onClick={() => saveEditedSegment(sIdx, editingSegText)}
                                    style={{ height: 26, minHeight: 26, padding: '0 10px', fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                                  >
                                    <Check size={12} /> Guardar
                                  </button>
                                  <button
                                    type="button"
                                    className="btn-secondary"
                                    onClick={() => setEditingSegIdx(null)}
                                    style={{ height: 26, minHeight: 26, padding: '0 9px', fontSize: 11.5 }}
                                  >
                                    Cancelar
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <p
                                style={{
                                  margin: 0,
                                  fontSize: 14,
                                  lineHeight: 1.72,
                                  color: 'var(--ink)',
                                  whiteSpace: 'pre-wrap',
                                  wordBreak: 'break-word',
                                }}
                              >
                                {seg.words.map((w, wIdx) => {
                                  const isCurrent = isActiveSeg && activeCursor.wordIdx === wIdx;
                                  const isMatch = Boolean(normalizedQuery && w.text.toLowerCase().includes(normalizedQuery));
                                  return (
                                    <React.Fragment key={`${sIdx}-${wIdx}`}>
                                      <button
                                        type="button"
                                        data-seg-idx={sIdx}
                                        data-word-idx={wIdx}
                                        data-word-state={isCurrent ? 'active' : 'idle'}
                                        onClick={e => {
                                          e.stopPropagation();
                                          handleSeekTo(w.startSec, true);
                                        }}
                                        style={{
                                          display: 'inline',
                                          border: 'none',
                                          padding: isCurrent ? '1px 4px' : isMatch ? '1px 3px' : 0,
                                          borderRadius: 5,
                                          font: 'inherit',
                                          lineHeight: 'inherit',
                                          cursor: 'pointer',
                                          background: isCurrent
                                            ? 'color-mix(in srgb, var(--accent) 22%, transparent)'
                                            : isMatch
                                              ? 'rgba(245, 158, 11, 0.25)'
                                              : 'transparent',
                                          color: 'var(--ink)',
                                          fontWeight: isCurrent ? 640 : isActiveSeg ? 500 : 400,
                                          transition: 'background 100ms ease',
                                        }}
                                      >
                                        {w.text}
                                      </button>{' '}
                                    </React.Fragment>
                                  );
                                })}
                              </p>
                            )}

                            {!isEditingThis && (
                              <button
                                type="button"
                                className="btn-secondary"
                                title="Corregir texto de este fragmento"
                                aria-label="Editar fragmento"
                                onClick={e => {
                                  e.stopPropagation();
                                  setEditingSegIdx(sIdx);
                                  setEditingSegText(seg.text);
                                }}
                                style={{
                                  width: 26,
                                  height: 26,
                                  minHeight: 26,
                                  padding: 0,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  opacity: 0.72,
                                }}
                              >
                                <Pencil size={11.5} />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          </>
        )}
      </section>
      {confirmDeleteClipId && (() => {
        const targetClip = clips.find(c => c.id === confirmDeleteClipId);
        return createPortal(
          <div
            role="presentation"
            onClick={() => { if (!deletingClip) setConfirmDeleteClipId(null); }}
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 10050,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 16,
              background: 'rgba(0, 0, 0, 0.52)',
              backdropFilter: 'blur(5px)',
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Confirmar eliminación de grabación"
              onClick={e => e.stopPropagation()}
              style={{
                width: 390,
                maxWidth: 'calc(100vw - 28px)',
                borderRadius: 14,
                background: 'var(--canvas)',
                border: '1px solid var(--line)',
                boxShadow: '0 24px 60px rgba(0, 0, 0, 0.5)',
                padding: '20px 22px',
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 9,
                    background: 'rgba(239, 68, 68, 0.12)',
                    border: '1px solid rgba(239, 68, 68, 0.28)',
                    color: '#EF4444',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <Trash2 size={15} />
                </span>
                <div style={{ minWidth: 0 }}>
                  <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: 'var(--ink-1)', letterSpacing: '-0.015em' }}>
                    ¿Eliminar grabación?
                  </h3>
                  {targetClip && (
                    <div style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {targetClip.title}
                    </div>
                  )}
                </div>
              </div>
              <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5, color: 'var(--ink-2)' }}>
                ¿Estás seguro? Esta acción eliminará el audio y su transcripción de forma permanente.
              </p>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
                <button
                  type="button"
                  disabled={deletingClip}
                  onClick={() => setConfirmDeleteClipId(null)}
                  style={{
                    height: 36,
                    padding: '0 14px',
                    borderRadius: 9,
                    border: '1px solid var(--line)',
                    background: 'var(--surface-1)',
                    color: 'var(--ink-2)',
                    fontSize: 12.5,
                    fontWeight: 600,
                    cursor: deletingClip ? 'not-allowed' : 'pointer',
                  }}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={deletingClip}
                  onClick={() => { void deleteClip(confirmDeleteClipId); }}
                  style={{
                    height: 36,
                    padding: '0 16px',
                    borderRadius: 9,
                    border: 'none',
                    background: '#DC2626',
                    color: '#FFFFFF',
                    fontSize: 12.5,
                    fontWeight: 700,
                    cursor: deletingClip ? 'wait' : 'pointer',
                    opacity: deletingClip ? 0.72 : 1,
                  }}
                >
                  {deletingClip ? 'Eliminando...' : 'Sí, eliminar'}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        );
      })()}
      {voiceAgentMode && (
        <VoiceActionAgentModal
          mode={voiceAgentMode}
          initialTranscript={
            voiceAgentMode === 'audio_analysis'
              ? (alignedSegments.map(s => s.text).join('\n').trim() || selectedClip?.transcriptText || '')
              : ''
          }
          initialAudioDataUrl={
            voiceAgentMode === 'audio_analysis' ? selectedAudio : undefined
          }
          sourceTitle={selectedClip?.title}
          onClose={() => setVoiceAgentMode(null)}
        />
      )}
    </div>
  );
}
