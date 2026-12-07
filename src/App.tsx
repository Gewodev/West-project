import './workspace-6266.css';
import './workspace-6267.css';
import './workspace-6270.css';
import HabitReminderHost from './components/ui/HabitReminderHost';
import NotificationNavigation from './components/NotificationNavigation';
import {useCharvisEnabled, setCharvisEnabled} from './lib/charvisAvailability';
import {ViewActivity} from './lib/viewActivity';
import {nextMusicSelection} from './lib/musicRadio';
import {useYouTubeRecovery} from './hooks/useYouTubeRecovery';
import {musicConnection} from './lib/musicNetwork';
import {primeStudyAlarm} from './lib/studyAlarm';
import MediaDownloadBridge from './components/music/MediaDownloadBridge';
import WestUsageBridge from './components/ui/WestUsageBridge';
import ClassroomCoursePicker from './components/ui/ClassroomCoursePicker';
import CatalogDownloadBridge from './components/music/CatalogDownloadBridge';
import {useWallpaperPalette} from './hooks/useWallpaperPalette';
import {useAppSlice,useAppSnapshot,globalAudio} from './store/AppContext';
import {useWorkspaceNavigation} from './hooks/useWorkspaceNavigation';
import {useAutoDock} from './hooks/useAutoDock';
import WorkspaceLauncher from './components/ui/WorkspaceLauncher';
import AnimatedWallpaper from './components/AnimatedWallpaper';
import EditorBlockMenu from './components/ui/EditorBlockMenu';
import ReleaseNotice from './components/ui/ReleaseNotice';
import UpdateNotice from './components/ui/UpdateNotice';
import RecorderFloatingDock from './components/ui/RecorderFloatingDock';
import UpdateDialog from './components/ui/UpdateDialog';
import UpdateNotificationInjector from './components/ui/UpdateNotificationInjector';
import McpBridge from './components/McpBridge';
import { useFullscreenLifecycle } from './hooks/useWindowFullscreen';
import WestWordmark from './components/ui/WestWordmark';
import { pluginsStore, usePluginsStore } from './lib/pluginsStore';
import { checkWestOwnerAccess } from './lib/westAccount';
import WindowTitleBar from './components/ui/WindowTitleBar';
import NativeAppMenu from './components/ui/NativeAppMenu';
import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo, lazy, Suspense } from 'react';
import { createPortal } from 'react-dom';
import {
  Home, NotebookPen, Clock, ListTodo, Settings,
  Music, Bot,
  Calendar, CalendarClock, Layers, Plus, GraduationCap, X, Image as ImageIcon,
  Loader2, Search, Puzzle, Blocks, GitFork, PenTool, Presentation, Calculator, Sigma,
  ArrowLeftRight, BookMarked, Zap, FileText, Award, Menu,
  PanelLeft, ChevronRight, Plug, Activity,
  BookOpen, Code2, Atom, FlaskConical, Compass, Cpu, Globe, BarChart3,
  Maximize2, AudioLines, Mic, CircleDot, Captions,
} from 'lucide-react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { AppProvider, useApp } from './store/AppContext';
import toast, { Toaster, ToastBar, useToasterStore } from 'react-hot-toast';
import ErrorBoundary from './components/ErrorBoundary';
import { ensureYouTubeApi, extractYouTubeId, extractPlaylistId, generalYtControl } from './lib/ytEngine';
import InicioComponent from './components/views/Inicio';

const Inicio = React.memo(InicioComponent);
const Estudio = React.memo(lazy(() => import('./components/views/Estudio')));
const Tareas = React.memo(lazy(() => import('./components/views/Tareas')));
const Notas = React.memo(lazy(() => import('./components/views/Notas')));
const Musica = React.memo(lazy(() => import('./components/views/Musica')));
const Planificacion = React.memo(lazy(() => import('./components/views/Planificacion')));
const Ajustes = React.memo(lazy(() => import('./components/views/Ajustes')));
const Cursos = React.memo(lazy(() => import('./components/views/Cursos')));
const CursosHub = React.memo(lazy(() => import('./components/views/CursosHub')));
const CharvisSidebar = React.memo(lazy(() => import('./components/ui/CharvisSidebar')));
const IA = React.memo(lazy(() => import('./components/views/IA')));
const Lienzo = React.memo(lazy(() => import('./components/views/Lienzo')));
const Marketplace = React.memo(lazy(() => import('./components/views/Marketplace')));
import OAuthCallback from './components/OAuthCallback';
import GlobalPlayer from './components/GlobalPlayer';
import SchedulePeek from './components/ui/SchedulePeek';
import { openScheduleEditor } from './lib/scheduleShortcut';
import { isShortcutCapturingOrCommitted } from './lib/commandShortcuts';
import AppCommandsPanel, { APP_COMMAND_EVENT } from './components/ui/AppCommandsPanel';
import DownloadManager from './components/ui/DownloadManager';
import TrackArtworkDialog from './components/music/TrackArtworkDialog';
import QuickReportModal from './components/ui/QuickReportModal';
import { openQuickReport } from './lib/quickReport';
import ImageContextMenu from './components/ui/ImageContextMenu';

const RECENT_ERROR_TOASTS = new Map<string, number>();
function ErrorToastMirror({ addNotification }: { addNotification: (msg: string, type?: 'success' | 'error' | 'info') => void }) {
  const { toasts } = useToasterStore();
  useEffect(() => {
    const now = Date.now();
    for (const t of toasts) {
      if (t.type !== 'error' || !t.visible) continue;
      const msg = typeof t.message === 'string' ? t.message.trim() : '';
      if (msg.length < 8) continue;
      const last = RECENT_ERROR_TOASTS.get(msg) || 0;
      if (now - last < 15_000) continue;
      RECENT_ERROR_TOASTS.set(msg, now);
      if (RECENT_ERROR_TOASTS.size > 40) {
        const oldest = RECENT_ERROR_TOASTS.keys().next().value;
        if (oldest) RECENT_ERROR_TOASTS.delete(oldest);
      }
      addNotification(msg, 'error');
    }
  }, [toasts, addNotification]);
  return null;
}

const VIEW_TITLES: Record<string, string> = {
  inicio: 'Inicio',
  estudio: 'Estudio',
  tareas: 'Tareas',
  notas: 'Notas',
  musica: 'Música',
  planificacion: 'Planificador',
  cursos: 'Cursos',
  curso_detalle: 'Curso',
  ia: 'Asistente IA',
  ajustes: 'Ajustes',
  plugins: 'Plugins',
  marketplace: 'Plugins',
  pizarra: 'Pizarra',
  excalidraw: 'Pizarra',
  mapas: 'Pizarra',
};

const COURSE_BADGE_ICONS: { id: string; label: string; Icon: React.ComponentType<any> }[] = [
  { id: 'book', label: 'Libro', Icon: BookOpen },
  { id: 'calc', label: 'Cálculo', Icon: Calculator },
  { id: 'code', label: 'Código', Icon: Code2 },
  { id: 'atom', label: 'Ciencia', Icon: Atom },
  { id: 'flask', label: 'Química', Icon: FlaskConical },
  { id: 'compass', label: 'Diseño', Icon: Compass },
  { id: 'cpu', label: 'Sistemas', Icon: Cpu },
  { id: 'globe', label: 'Idiomas', Icon: Globe },
  { id: 'pen', label: 'Arte', Icon: PenTool },
  { id: 'chart', label: 'Datos', Icon: BarChart3 },
  { id: 'grad', label: 'Grado', Icon: GraduationCap },
  { id: 'music', label: 'Música', Icon: Music },
];

type ViewId = 'inicio' | 'estudio' | 'tareas' | 'notas' | 'musica' | 'planificacion' | 'cursos' | 'ia' | 'ajustes' | 'curso_detalle' | 'mapas' | 'excalidraw' | 'pizarra' | 'plugins' | 'marketplace';

interface AppContentProps {
  setGlobalView: (view: ViewId) => void;
}

export function AppContent() {
  useWallpaperPalette();
  const reportFullscreenError = useCallback((message: string) => { toast.error(message); }, []);
  useFullscreenLifecycle(reportFullscreenError);
  // Rendimiento: la raiz NO se suscribe a `tracks`, `musicQueue`, `queueSource`,
  // `trackHistory` ni `playCounts`. Con miles de canciones cada favorito o cada
  // import re-creaba el array y repintaba la app entera. El motor musical lee
  // el estado vivo con `useAppSnapshot()` cuando realmente lo necesita.
  const { hydrated, settings, courses, addCourse, navigateTo, setNavigateTo, importState, updateSettings, toastMessage, deleteOldCompletedTasks, youtubeVideoUrl, setYoutubeVideoUrl, isPlayingMusic, musicVolume, setMusicDuration, setMusicProgressRaw, setIsPlayingMusic, playTrack, setMusicQueue, repeatMode, currentTrackId, setRepeatMode, coverModalTrackId, showRestPrompt, handlePomodoroBannerClick, courseDeepLink, setCourseDeepLink, addNotification } = useAppSlice(["hydrated","settings","courses","addCourse","navigateTo","setNavigateTo","importState","updateSettings","toastMessage","deleteOldCompletedTasks","youtubeVideoUrl","setYoutubeVideoUrl","isPlayingMusic","musicVolume","setMusicDuration","setMusicProgressRaw","setIsPlayingMusic","playTrack","setMusicQueue","repeatMode","currentTrackId","setRepeatMode","coverModalTrackId","showRestPrompt","handlePomodoroBannerClick","courseDeepLink","setCourseDeepLink","addNotification"]);
  const readState = useAppSnapshot();
  useEffect(()=>{if(!toastMessage)return;const options={id:"apheka-system-notice"};if(toastMessage.type==='success')toast.success(toastMessage.message,options);else if(toastMessage.type==='error')toast.error(toastMessage.message,options);else toast(toastMessage.message,{...options,className:"apheka-toast-info"});},[toastMessage]);
  // Suspender Música: oculta el apartado sin borrar nada; el click derecho en la barra la devuelve
  const aiSuspended = !useCharvisEnabled();
  const [musicSuspended, setMusicSuspended] = useState<boolean>(() => { try { return localStorage.getItem('owa_music_suspended') === '1'; } catch { return false; } });
  useEffect(() => { try { localStorage.setItem('owa_music_suspended', musicSuspended ? '1' : '0'); } catch { } }, [musicSuspended]);
  // Ventanas: la gestión vive íntegramente en la extensión v2.0 (independiente
  // de la app). El servidor local y la barra lateral de la app se retiraron.
  const workspace = useWorkspaceNavigation();
  const activeView = workspace.view;
  const setActiveView = useCallback((nextView: ViewId | string) => {
    let normalized = (nextView === 'marketplace' ? 'plugins' : nextView) as ViewId;
    if (aiSuspended && normalized === 'ia') normalized = 'inicio';
    workspace.setView(normalized as any);
  }, [workspace.setView, aiSuspended]);
  useEffect(() => { if (aiSuspended && activeView === 'ia') setActiveView('inicio'); }, [aiSuspended, activeView, setActiveView]);
  const timerState=useAppSlice(['isTimerActive']);
  const [studyMounted,setStudyMounted]=useState(activeView==='estudio');
  useEffect(()=>{if(activeView==='estudio'||timerState.isTimerActive)setStudyMounted(true);},[activeView,timerState.isTimerActive]);
  useEffect(()=>{window.addEventListener('pointerdown',primeStudyAlarm,{once:true});return()=>window.removeEventListener('pointerdown',primeStudyAlarm);},[]);
  const dock=useAutoDock(),[launcherOpen,setLauncherOpen]=useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  useEffect(() => {
    const onAppCommand = (ev: Event) => {
      const cmdId = (ev as CustomEvent<string>).detail;
      if (cmdId === 'settings') {
        setSettingsModalOpen(true);
        return;
      }
      if (cmdId && cmdId !== 'schedule') {
        setSettingsModalOpen(false);
      }
    };
    window.addEventListener(APP_COMMAND_EVENT, onAppCommand);
    return () => window.removeEventListener(APP_COMMAND_EVENT, onAppCommand);
  }, []);

  useEffect(() => {
    const openMusicSettings = () => {
      try { localStorage.setItem('owa_settings_category_v1', 'musica'); } catch { /* optional preference */ }
      setSettingsModalOpen(true);
      window.dispatchEvent(new Event('apheka:open-music-network-settings'));
    };
    window.addEventListener('apheka:music-connection', openMusicSettings);
    return () => window.removeEventListener('apheka:music-connection', openMusicSettings);
  }, []);
  useEffect(() => {
    const openOwnerPlugin = () => {
      void checkWestOwnerAccess().then(allowed => {
        if (!allowed) return;
        setSettingsModalOpen(false);
        pluginsStore.installPlugin('plugin_west_owner');
        sessionStorage.setItem('west_active_tool_plugin', 'plugin_west_owner');
        pluginsStore.setActiveSubTool('plugin_west_owner');
        setActiveView('plugins');
        window.dispatchEvent(new CustomEvent('west:open-plugin-tool', { detail: { id: 'plugin_west_owner' } }));
      });
    };
    window.addEventListener('west:open-owner-plugin', openOwnerPlugin);
    return () => window.removeEventListener('west:open-owner-plugin', openOwnerPlugin);
  }, [setActiveView]);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const pluginsState = usePluginsStore();
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    try {
      const raw = Number(localStorage.getItem('west_sidebar_width_v1'));
      return Number.isFinite(raw) && raw >= 190 ? Math.min(340, raw) : 228;
    } catch { return 228; }
  });
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const startSidebarResize = useCallback((e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startW = sidebarWidth;
    const shell = e.currentTarget.closest<HTMLElement>('.app-layout');
    let nextWidth = startW;
    let pendingFrame = 0;
    setIsResizingSidebar(true);
    const onMove = (ev: PointerEvent) => {
      nextWidth = Math.min(340, Math.max(190, Math.round(startW + ev.clientX - startX)));
      if (pendingFrame) return;
      pendingFrame = requestAnimationFrame(() => {
        pendingFrame = 0;
        shell?.style.setProperty('--navigation-width', `${nextWidth}px`);
      });
    };
    const finish = () => {
      if (pendingFrame) cancelAnimationFrame(pendingFrame);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      window.removeEventListener('blur', finish);
      shell?.style.setProperty('--navigation-width', `${nextWidth}px`);
      setSidebarWidth(nextWidth);
      setIsResizingSidebar(false);
      try { localStorage.setItem('west_sidebar_width_v1', String(nextWidth)); } catch {}
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    window.addEventListener('blur', finish);
  }, [sidebarWidth]);

  const [courseBadges, setCourseBadges] = useState<Record<string, string>>(() => {
    try {
      const raw = localStorage.getItem('west_course_badges_v1');
      return raw ? JSON.parse(raw) : {};
    } catch { return {}; }
  });
  const [badgePicker, setBadgePicker] = useState<{ courseId: string; x: number; y: number } | null>(null);
  const badgePickerRef = useRef<HTMLDivElement>(null);
  const setCourseBadge = useCallback((courseId: string, badgeId: string) => {
    setCourseBadges(prev => {
      const next = { ...prev, [courseId]: badgeId };
      try { localStorage.setItem('west_course_badges_v1', JSON.stringify(next)); } catch {}
      return next;
    });
    setBadgePicker(null);
  }, []);
  useEffect(() => {
    if (!badgePicker) return;
    const onDown = (e: MouseEvent) => {
      if (badgePickerRef.current?.contains(e.target as Node)) return;
      setBadgePicker(null);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [badgePicker]);

  useEffect(() => {
    try { localStorage.setItem('owa_active_view_v1', activeView); } catch {}
  }, [activeView]);

  // Auto-clean completed tasks older than 2 months on startup
  useEffect(() => { deleteOldCompletedTasks(); }, []);

  // One persistent YouTube engine serves the integrated music player.
  const ytHolderRef = useRef<HTMLDivElement>(null);
  const ytPlayerRef = useRef<any>(null);
  const pendingLoadRef = useRef<string | null>(null);
  const ytReadyRef=useRef(false);
  const youtubeSourceRef=useRef(youtubeVideoUrl);youtubeSourceRef.current=youtubeVideoUrl;
  const [ytMode, setYtMode] = useState<'api' | 'fallback'>('api');
  const ytRecovery=useYouTubeRecovery({
    track:readState().tracks.find(track=>track.id===currentTrackId),
    getTrack:()=>readState().tracks.find(track=>track.id===readState().currentTrackId),
    url:youtubeVideoUrl,
    onUrl:setYoutubeVideoUrl,
    onDirectStream:async (streamUrl, track)=>{
      const seconds = generalYtControl.getTime?.();
      const pendingSeek = generalYtControl.pendingSeek;
      const matchingSeek = pendingSeek && (pendingSeek.url === track.url || pendingSeek.url === youtubeSourceRef.current)
        ? pendingSeek
        : undefined;
      try { ytPlayerRef.current?.pauseVideo?.(); } catch { /* noop */ }
      try { globalAudio.removeAttribute('crossorigin'); } catch { /* noop */ }
      globalAudio.crossOrigin = null;
      globalAudio.preload = 'auto';
      generalYtControl.directAudioTrackId = track.id;
      generalYtControl.directAudioPending = streamUrl;
      globalAudio.src = streamUrl;
      globalAudio.volume = Math.max(0, Math.min(1, musicVolumeRef.current));
      const needsSeek = Boolean((Number.isFinite(seconds) && seconds! > 0) || matchingSeek);
      const onDurationMeta = () => {
        if (readState().currentTrackId === track.id && Number.isFinite(globalAudio.duration) && globalAudio.duration > 0) {
          setMusicDuration(globalAudio.duration);
        }
      };
      globalAudio.addEventListener('loadedmetadata', onDurationMeta, { once: true });
      try {
        if (!needsSeek && isPlayingMusicRef.current) {
          // Start playback immediately on the first decoded audio frame instead of waiting for full canplay buffering.
          await new Promise<void>((resolve, reject) => {
            let settled = false;
            const cleanup = () => {
              window.clearTimeout(timer);
              globalAudio.removeEventListener('error', onErr);
            };
            const finish = (err?: unknown) => {
              if (settled) return;
              settled = true;
              cleanup();
              if (err) reject(err); else resolve();
            };
            const onErr = () => finish(new Error('Direct stream error'));
            const timer = window.setTimeout(() => finish(new Error('Direct stream timeout')), 5000);
            globalAudio.addEventListener('error', onErr, { once: true });
            globalAudio.play().then(() => finish(), err => finish(err));
          });
        } else {
          await new Promise<void>((resolve, reject) => {
            let settled = false;
            const finish = (err?: unknown) => {
              if (settled) return;
              settled = true;
              window.clearTimeout(timer);
              globalAudio.removeEventListener('loadedmetadata', onReady);
              globalAudio.removeEventListener('loadeddata', onReady);
              globalAudio.removeEventListener('canplay', onReady);
              globalAudio.removeEventListener('error', onErr);
              if (err) reject(err); else resolve();
            };
            const onReady = () => {
              onDurationMeta();
              finish();
            };
            const onErr = () => finish(new Error('Direct stream error'));
            const timer = window.setTimeout(() => finish(new Error('Direct stream timeout')), 5000);
            globalAudio.addEventListener('loadedmetadata', onReady, { once: true });
            globalAudio.addEventListener('loadeddata', onReady, { once: true });
            globalAudio.addEventListener('canplay', onReady, { once: true });
            globalAudio.addEventListener('error', onErr, { once: true });
            if (globalAudio.readyState >= 1) onReady();
          });
          if (readState().currentTrackId !== track.id || globalAudio.getAttribute('src') !== streamUrl) return false;
          if (Number.isFinite(seconds) && seconds! > 0 && Number.isFinite(globalAudio.duration) && seconds! < globalAudio.duration - 1) {
            globalAudio.currentTime = seconds!;
          } else if (matchingSeek && Number.isFinite(globalAudio.duration) && globalAudio.duration > 0) {
            globalAudio.currentTime = Math.max(0, Math.min(globalAudio.duration - 0.5, matchingSeek.ratio * globalAudio.duration));
            if (generalYtControl.pendingSeek === matchingSeek) generalYtControl.pendingSeek = undefined;
          }
          if (isPlayingMusicRef.current) await globalAudio.play();
        }
        if (readState().currentTrackId !== track.id || globalAudio.getAttribute('src') !== streamUrl) return false;
        if (Number.isFinite(globalAudio.duration) && globalAudio.duration > 0) setMusicDuration(globalAudio.duration);
        setYoutubeVideoUrl(null);
        return true;
      } catch {
        if (globalAudio.getAttribute('src') === streamUrl) {
          generalYtControl.directAudioTrackId = undefined;
          globalAudio.pause();
          globalAudio.removeAttribute('src');
          globalAudio.load();
        }
        return false;
      } finally {
        globalAudio.removeEventListener('loadedmetadata', onDurationMeta);
        if (generalYtControl.directAudioPending === streamUrl) generalYtControl.directAudioPending = undefined;
      }
    },
    onStop:()=>setIsPlayingMusic(false),
    onNotice:text=>addNotification(text,'error'),
    // Cuando una grabacion no se puede reproducir, se busca otra copia y, si
    // tampoco la hay, se continua con la siguiente cancion sin molestar.
    onFallback:()=>{
      const s=readState();
      if (s.currentTrackId !== generalYtControl.automaticTrackId) return false;
      const result=nextMusicSelection({tracks:s.tracks,currentId:s.currentTrackId,queue:s.musicQueue,sourcePool:s.queueSource?.pool,shuffle:s.shuffleMode,repeat:s.repeatMode,history:s.trackHistory,counts:s.playCounts,offline:s.settings.musicOffline,cyclePlayed:s.musicCyclePlayed});
      if(!result.id||result.id===s.currentTrackId)return false;
      if(result.cycleReset)s.resetMusicCycle([result.id]);
      setMusicQueue(result.queue);
      playTrack(result.id,true,undefined,true);
      return true;
    },
  });
  const musicVolumeRef=useRef(musicVolume);musicVolumeRef.current=musicVolume;
  const isPlayingMusicRef = useRef(isPlayingMusic);
  isPlayingMusicRef.current = isPlayingMusic;

  // Pre-warm pooled YouTube InnerTube session early so the first song plays without cold-start delay.
  const warmedYtStreamRef = useRef(false);
  useEffect(() => {
    if (!isTauri() || settings.musicOffline || warmedYtStreamRef.current) return;
    const warm = () => {
      if (warmedYtStreamRef.current) return;
      warmedYtStreamRef.current = true;
      const net = musicConnection.getTransportOptions();
      void invoke('warm_youtube_stream', {
        proxyMode: net.mode,
        proxyUrl: net.mode === 'custom' && net.proxyUrl ? net.proxyUrl : null,
      }).catch(() => {});
    };
    if (activeView === 'musica' || youtubeVideoUrl) {
      warm();
      return;
    }
    const timer = window.setTimeout(warm, 1200);
    return () => window.clearTimeout(timer);
  }, [activeView, youtubeVideoUrl, settings.musicOffline]);

  // Silently pre-warm the next 2 queued YouTube tracks so Next/auto-advance plays immediately.
  useEffect(() => {
    if (!isTauri() || !isPlayingMusic || !currentTrackId || settings.musicOffline) return;
    const timer = window.setTimeout(() => {
      const s = readState();
      if (s.currentTrackId !== currentTrackId || s.settings.musicOffline) return;
      const upcomingIds = s.musicQueue.filter(tid => tid !== currentTrackId);
      const seen = new Set<string>();
      const net = musicConnection.getTransportOptions();
      let warmed = 0;
      for (const candidateId of upcomingIds) {
        if (warmed >= 2) break;
        const nextTrack = s.tracks.find(t => t.id === candidateId);
        if (!nextTrack || nextTrack.localAudioPath || nextTrack.filePath || nextTrack.source === 'local') continue;
        const nextUrl =
          nextTrack.url ||
          (nextTrack.catalogId?.startsWith('ytm:') ? `https://www.youtube.com/watch?v=${nextTrack.catalogId.slice(4)}` : '');
        const nextYtId = extractYouTubeId(nextUrl);
        if (!nextYtId || extractPlaylistId(nextUrl) || seen.has(nextYtId)) continue;
        seen.add(nextYtId);
        warmed += 1;
        void invoke('stream_youtube_audio', {
          url: `https://www.youtube.com/watch?v=${nextYtId}`,
          proxyMode: net.mode,
          proxyUrl: net.mode === 'custom' && net.proxyUrl ? net.proxyUrl : null,
          forceRefresh: false,
          quality: s.settings.streamAudioQuality || 'max',
        }).catch(() => {});
      }
    }, 500);
    return () => window.clearTimeout(timer);
  }, [isPlayingMusic, currentTrackId, settings.musicOffline, readState]);

  // The provider loads only when used, never while opening unrelated study views.
  const ytFallbackSrc = useMemo(() => {
    if (!youtubeVideoUrl || ytMode !== 'fallback') return null;
    const ytId = extractYouTubeId(youtubeVideoUrl);
    const ytList = extractPlaylistId(youtubeVideoUrl);
    if (ytList) return `https://www.youtube.com/embed/videoseries?list=${ytList}&autoplay=1&loop=0&rel=0&modestbranding=1&controls=1`;
    // Sin la API de YouTube no hay eventos de fin: el bucle 1 se resuelve de
    // forma nativa con loop + playlist del mismo vídeo.
    if (ytId) {
      const loop = repeatMode === 'one' ? 'loop=1&playlist=' + ytId + '&' : 'loop=0&';
      return `https://www.youtube.com/embed/${ytId}?autoplay=1&${loop}rel=0&modestbranding=1&controls=1`;
    }
    return null;
  }, [youtubeVideoUrl, ytMode, repeatMode]);

  const handleYtEnded = useCallback(() => {
    const s=readState();
    // Repetir 1: la misma canción vuelve a empezar, sin avanzar en la cola.
    if ((s.repeatMode === 'one' || s.repeatMode === 'once') && s.currentTrackId) {
      if (s.repeatMode === 'once') s.setRepeatMode('none');
      if (youtubeVideoUrl && generalYtControl.seekTo && generalYtControl.playVideo) {
        generalYtControl.seekTo(0);
        generalYtControl.playVideo();
        setIsPlayingMusic(true);
        return;
      }
      const again = nextMusicSelection({tracks:s.tracks,currentId:s.currentTrackId,queue:s.musicQueue,sourcePool:s.queueSource?.pool,shuffle:s.shuffleMode,repeat:s.repeatMode,history:s.trackHistory,counts:s.playCounts,offline:s.settings.musicOffline,cyclePlayed:s.musicCyclePlayed});
      if (again.id) { setMusicQueue(again.queue); playTrack(again.id,true,undefined,true); setIsPlayingMusic(true); return; }
    }
    const selected=nextMusicSelection({tracks:s.tracks,currentId:s.currentTrackId,queue:s.musicQueue,sourcePool:s.queueSource?.pool,shuffle:s.shuffleMode,repeat:s.repeatMode,history:s.trackHistory,counts:s.playCounts,offline:s.settings.musicOffline,cyclePlayed:s.musicCyclePlayed});
    if(selected.cycleReset)s.resetMusicCycle(selected.id?[selected.id]:[]);
    setMusicQueue(selected.queue);
    if(selected.id===s.currentTrackId&&selected.id&&youtubeVideoUrl){generalYtControl.seekTo?.(0);generalYtControl.playVideo?.();setIsPlayingMusic(true);return;}
    if(selected.id)playTrack(selected.id,true,undefined,true);else setIsPlayingMusic(false);
  },[readState,youtubeVideoUrl,setMusicQueue,playTrack,setIsPlayingMusic]);
  const handleYtEndedRef = useRef(handleYtEnded);
  handleYtEndedRef.current = handleYtEnded;

  useEffect(() => {
    const url = youtubeVideoUrl;
    const wrap = ytHolderRef.current;
    if (!url || !wrap) {
      pendingLoadRef.current = null;
      try { ytPlayerRef.current?.destroy?.(); } catch { /* noop */ }
      ytPlayerRef.current = null;ytReadyRef.current=false;
      generalYtControl.seekTo = undefined;generalYtControl.getTime=undefined;generalYtControl.getDuration=undefined;generalYtControl.playVideo=undefined;generalYtControl.pauseVideo=undefined;
      return;
    }
    // Sin player todavía → crearlo (la creación pendiente guarda el URL por si cambia antes del ready)
    pendingLoadRef.current = url;
    setYtMode('api');
    setMusicProgressRaw(generalYtControl.pendingSeek?.url===url?generalYtControl.pendingSeek.ratio:0);
    setMusicDuration(0);
    const initialYtId = extractYouTubeId(url);
    const initialYtList = extractPlaylistId(url);
    if (isTauri() && initialYtId && !initialYtList) {
      if (isPlayingMusicRef.current) ytRecovery.startDirect(url);
      return;
    }
    let cancelled = false;
    ensureYouTubeApi().then((ok) => {
      if (cancelled) return;
      if (!ok || !wrap) {
        if (isTauri() && extractYouTubeId(youtubeSourceRef.current || '')) ytRecovery.onError({ data: 5 });
        else setYtMode('fallback');
        return;
      }
      if (cancelled) return;
      try {
        const w = window as any;
        wrap.innerHTML = '';
        const holder = document.createElement('div');
        holder.style.width = '200px';
        holder.style.height = '200px';
        wrap.appendChild(holder);
        const ytId = extractYouTubeId(url);
        const ytList = extractPlaylistId(url);
        const cfg: any = {
          width: '200px', height: '200px',
          playerVars: { origin:window.location.origin,widget_referrer:'https://com.west.studio/', autoplay: isPlayingMusicRef.current ? 1 : 0, loop: 0, rel: 0, modestbranding: 1, controls: 0, playsinline: 1, disablekb: 1, fs: 0 },
          events: {
            onReady: (e: any) => {
              if (cancelled) return;
              ytPlayerRef.current = e.target;ytReadyRef.current=true;e.target.setVolume?.(Math.round(musicVolumeRef.current*100));
              try { e.target.setPlaybackQuality?.('small'); } catch { /* noop */ }
              e.target.getIframe?.()?.setAttribute('tabindex', '-1');e.target.getIframe?.()?.setAttribute('referrerpolicy','strict-origin-when-cross-origin');e.target.getIframe?.()?.setAttribute('allow','autoplay; encrypted-media');
              const d = e.target.getDuration?.() || 0;
              if (d) setMusicDuration(d);
              // La barra de progreso del reproductor general busca DENTRO del iframe
              generalYtControl.getTime=()=>{const p=ytPlayerRef.current,actual=p?.getVideoData?.()?.video_id,expected=extractYouTubeId(youtubeSourceRef.current||'');return actual&&expected&&actual!==expected?Number.NaN:(p?.getCurrentTime?.()||0);};
              generalYtControl.getDuration=()=>ytPlayerRef.current?.getDuration?.()||0;
              generalYtControl.restorePosition=()=>{
                const pending=generalYtControl.pendingSeek,p=ytPlayerRef.current,duration=p?.getDuration?.()||0;
                if(!pending||pending.url!==youtubeSourceRef.current||extractYouTubeId(pending.url)!==p?.getVideoData?.()?.video_id||duration<=0)return;
                try{p.seekTo(pending.ratio*duration,true);setMusicProgressRaw(pending.ratio);setMusicDuration(duration);generalYtControl.pendingSeek=undefined;}catch{/* Retry on the next player state once the recording is ready. */}
              };
              generalYtControl.seekTo = (ratio: number) => {
                const p = ytPlayerRef.current;
                const dur = p?.getDuration?.() || 0;
                if (p && dur > 0) {
                  try { p.seekTo(ratio * dur, true); } catch { /* noop */ }
                }
                setMusicProgressRaw(ratio);
              };
              // Play/Pausa INSTANTÁNEOS: el botón del general los llama de forma
              // síncrona (AppContext) sin esperar el ciclo de render de React
              generalYtControl.playVideo = () => {
                const p = ytPlayerRef.current;
                if (!p) return;
                try { if (p.getPlayerState?.() !== 1) p.playVideo(); } catch { /* noop */ }
              };
              generalYtControl.pauseVideo = () => {
                const p = ytPlayerRef.current;
                if (!p) return;
                try { p.pauseVideo(); } catch { /* noop */ }
              };
              // Si el usuario cambió de canción mientras se cargaba el player, cargar la última
              const pending = pendingLoadRef.current;
              if (pending && pending !== url) {
                pendingLoadRef.current = null;
                const pid = extractYouTubeId(pending);
                const plist = extractPlaylistId(pending);
                try {
                  if (plist && typeof e.target.loadPlaylist === 'function') e.target.loadPlaylist({ list: plist, listType: 'playlist' });
                  else if (pid) e.target.loadVideoById(pid);
                } catch { /* noop */ }
              } else {
                pendingLoadRef.current = null;
              }
              generalYtControl.restorePosition?.();
              if (isPlayingMusicRef.current) {
                try { e.target.playVideo?.(); } catch { /* noop */ }
              }
            },
            onError:(e:any)=>{if(!cancelled)ytRecovery.onError(e);},
            onStateChange: (e: any) => {
              if (cancelled) return;
              const actual = e.target.getVideoData?.()?.video_id;
              const expected = extractYouTubeId(youtubeSourceRef.current || '');
              if (expected && actual !== expected) return;
              generalYtControl.restorePosition?.();
              if (e.data === 1) {
                const d = ytPlayerRef.current?.getDuration?.() || 0;
                if (d) setMusicDuration(d);
              }
              // GUARDIA ANTI-DESYNC: si el usuario quería PAUSADO (pausó durante
              // buffering/carga, cuando pauseVideo aún se traga el comando) y el
              // video igualmente arranca (o empieza a buffering), cortar al INSTANTE.
              if ((e.data === 1 || e.data === 3) && !isPlayingMusicRef.current) {
                try { e.target.pauseVideo?.(); } catch { /* noop */ }
              }
              if (e.data === 0 && isPlayingMusicRef.current) {
                // ENDED → cola / "después de la actual" / loop — misma lógica del general
                handleYtEndedRef.current();
              }
            },
          },
        };
        if (ytId) cfg.videoId = ytId;
        if (ytList) {
          cfg.playerVars.listType = 'playlist';
          cfg.playerVars.list = ytList;
        } else if (ytId) {
          cfg.playerVars.playlist = ytId;
        }
        const player = new w.YT.Player(holder, cfg);
        if (player && player.getIframe) ytPlayerRef.current = player;
      } catch {
        if (!cancelled) {
          if (isTauri() && extractYouTubeId(youtubeSourceRef.current || '')) ytRecovery.onError({ data: 5 });
          else setYtMode('fallback');
        }
      }
    });
    return () => {
      cancelled = true;
      try { ytPlayerRef.current?.destroy?.(); } catch { /* noop */ }
      ytPlayerRef.current = null;ytReadyRef.current=false;generalYtControl.restorePosition=undefined;
      generalYtControl.seekTo = undefined;generalYtControl.getTime=undefined;generalYtControl.getDuration=undefined;generalYtControl.playVideo=undefined;generalYtControl.pauseVideo=undefined;
    };
  }, [!!youtubeVideoUrl, ytRecovery.generation, setMusicDuration, setMusicProgressRaw]);
  useEffect(()=>{if(!youtubeVideoUrl)return;const id=extractYouTubeId(youtubeVideoUrl),list=extractPlaylistId(youtubeVideoUrl);if(isTauri()&&id&&!list){if(isPlayingMusicRef.current)ytRecovery.startDirect(youtubeVideoUrl);try{ytPlayerRef.current?.pauseVideo?.();}catch{}pendingLoadRef.current=null;return;}pendingLoadRef.current=youtubeVideoUrl;setMusicProgressRaw(generalYtControl.pendingSeek?.url===youtubeVideoUrl?generalYtControl.pendingSeek.ratio:0);setMusicDuration(0);const player=ytPlayerRef.current;if(!player||!ytReadyRef.current)return;try{if(list)player.loadPlaylist({list,listType:'playlist'});else if(id)player.loadVideoById(id);pendingLoadRef.current=null;generalYtControl.restorePosition?.();if(!isPlayingMusicRef.current)player.pauseVideo();}catch{if(isTauri()&&id&&!list)ytRecovery.onError({data:5});else{setIsPlayingMusic(false);addNotification('No se pudo cambiar de canción. Vuelve a intentarlo.','error');}}},[youtubeVideoUrl,setMusicDuration,setMusicProgressRaw,ytRecovery.startDirect,ytRecovery.onError]);

  // On desktop, starting playback from a paused YouTube track immediately resolves the native direct audio stream.
  useEffect(() => {
    if (!isTauri() || !youtubeVideoUrl || !isPlayingMusic) return;
    const id = extractYouTubeId(youtubeVideoUrl);
    const list = extractPlaylistId(youtubeVideoUrl);
    if (id && !list) {
      ytRecovery.startDirect(youtubeVideoUrl);
    }
  }, [youtubeVideoUrl, isPlayingMusic, ytRecovery.startDirect]);

  // Stall watchdog: if YouTube iframe never begins playing on desktop within 3.8s, fall back to direct native stream.
  useEffect(() => {
    if (!isTauri() || !youtubeVideoUrl || !isPlayingMusic) return;
    const ytId = extractYouTubeId(youtubeVideoUrl);
    const ytList = extractPlaylistId(youtubeVideoUrl);
    if (!ytId || ytList) return;
    const watchedUrl = youtubeVideoUrl;
    const timer = window.setTimeout(() => {
      if (youtubeSourceRef.current !== watchedUrl || !isPlayingMusicRef.current) return;
      const p = ytPlayerRef.current;
      const state = p?.getPlayerState?.();
      const pos = Number(p?.getCurrentTime?.() || 0);
      if (state !== 1 && pos < 0.5) {
        if (!ytRecovery.startDirect(watchedUrl)) ytRecovery.onError({ data: 5 });
      }
    }, 3800);
    return () => window.clearTimeout(timer);
  }, [youtubeVideoUrl, isPlayingMusic, ytRecovery.onError]);

  // Play/Pausa del botón del reproductor general → playVideo/pauseVideo del iframe
  useEffect(() => {
    const p = ytPlayerRef.current;
    if (!p || !youtubeVideoUrl) return;
    try {
      if (isPlayingMusic) {
        if (typeof p.playVideo === 'function' && p.getPlayerState?.() !== 1) p.playVideo();
      } else if (typeof p.pauseVideo === 'function') {
        p.pauseVideo();
      }
    } catch { /* noop */ }
  }, [isPlayingMusic, youtubeVideoUrl]);

  useEffect(()=>{try{ytPlayerRef.current?.setVolume?.(Math.round(musicVolume*100));}catch{}},[musicVolume,youtubeVideoUrl]);

  // A second-resolution clock avoids redrawing the whole workspace five times a second.
  useEffect(() => {
    if (!youtubeVideoUrl || !isPlayingMusic) return;
    let lastDur = 0;
    const t = window.setInterval(() => {
      if (document.hidden) return;
      const p = ytPlayerRef.current;
      if (!p || typeof p.getCurrentTime !== 'function') return;
      const cur = generalYtControl.getTime?.();
      if (!Number.isFinite(cur)) return;
      const d = p.getDuration?.() || 0;
      if (d > 0) {
        setMusicProgressRaw(Math.min(1, cur! / d));
        if (Math.abs(d - lastDur) > 0.5) {
          lastDur = d;
          setMusicDuration(d);
        }
      }
    }, 1000);
    return () => window.clearInterval(t);
  }, [youtubeVideoUrl, isPlayingMusic, setMusicProgressRaw, setMusicDuration]);

  useEffect(() => {
    if (navigateTo) {
      let mappedView = navigateTo as string;
      if (mappedView === 'apuntes') mappedView = 'notas';
      if (mappedView === 'flujo') mappedView = 'planificacion';
      if (mappedView === 'marketplace') mappedView = 'plugins';
      if (mappedView === 'curso_detalle' && courseDeepLink) {
        setSelectedCourseId(courseDeepLink.courseId);
        setSelectedCourseTab('archivos' as any);
        setActiveView('curso_detalle');
        setNavigateTo(null);
        return;
      }
      setActiveView(mappedView as ViewId);
      setNavigateTo(null);
    }
  }, [navigateTo, setNavigateTo, courseDeepLink, setActiveView]);

  const autoNav=settings.navigationMode==='auto',isCollapsed=!autoNav&&!!settings.navigationCollapsed;
  const [wideViewport, setWideViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 561px)').matches : true
  );
  const [narrowViewport, setNarrowViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 900px)').matches : false
  );
  const [narrowSidebarExpanded, setNarrowSidebarExpanded] = useState(false);
  useEffect(() => {
    const mqWide = window.matchMedia('(min-width: 561px)');
    const mqNarrow = window.matchMedia('(max-width: 900px)');
    const syncWide = () => setWideViewport(mqWide.matches);
    const syncNarrow = () => setNarrowViewport(mqNarrow.matches);
    mqWide.addEventListener('change', syncWide);
    mqNarrow.addEventListener('change', syncNarrow);

    // Lightweight CSS-only resize guard: suspends heavy backdrop-filter blurs during active drag/split without re-rendering React!
    let resizeTimer: number | null = null;
    const onWindowResize = () => {
      const root = document.documentElement;
      if (root.dataset.windowResizing !== 'true') {
        root.dataset.windowResizing = 'true';
      }
      if (resizeTimer) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        delete document.documentElement.dataset.windowResizing;
        resizeTimer = null;
      }, 180);
    };
    window.addEventListener('resize', onWindowResize, { passive: true });
    return () => {
      mqWide.removeEventListener('change', syncWide);
      mqNarrow.removeEventListener('change', syncNarrow);
      window.removeEventListener('resize', onWindowResize);
      if (resizeTimer) window.clearTimeout(resizeTimer);
      delete document.documentElement.dataset.windowResizing;
    };
  }, []);
  const isDesktopShell = isTauri() || wideViewport;
  const isNarrowDesktop = isDesktopShell && narrowViewport;
  useEffect(() => {
    if (!isNarrowDesktop) setNarrowSidebarExpanded(false);
  }, [isNarrowDesktop]);
  useEffect(() => {
    if (isDesktopShell && mobileDrawerOpen) setMobileDrawerOpen(false);
  }, [isDesktopShell, mobileDrawerOpen]);
  const effectiveCollapsed = !autoNav && (isCollapsed || (isNarrowDesktop && !narrowSidebarExpanded));
  const toggleSidebar = () => {
    if (autoNav) {
      dock.hide();
      return;
    }
    if (isNarrowDesktop) {
      if (isCollapsed) {
        updateSettings({ navigationCollapsed: false });
        setNarrowSidebarExpanded(true);
      } else {
        setNarrowSidebarExpanded(prev => !prev);
      }
      return;
    }
    updateSettings({ navigationCollapsed: !isCollapsed });
  };
  useEffect(()=>{const note=(e:Event)=>{if(activeView==='notas')workspace.update({noteId:(e as CustomEvent).detail.id});},task=(e:Event)=>{if(activeView==='tareas')workspace.update({taskId:(e as CustomEvent).detail.id});};window.addEventListener('apheka:note-focus',note);window.addEventListener('apheka:task-focus',task);return()=>{window.removeEventListener('apheka:note-focus',note);window.removeEventListener('apheka:task-focus',task);};},[activeView,workspace.update]);
  const [isOAuthCallback, setIsOAuthCallback] = useState(false);

  useEffect(() => {
    const path = window.location.pathname;
    if (path.startsWith('/oauth/callback')) {
      setIsOAuthCallback(true);
    }
  }, []);

  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(() => {
    try {
      return workspace.current.courseId
        || localStorage.getItem('west_last_course_id')
        || localStorage.getItem('owa_selected_course_id')
        || null;
    } catch {
      return workspace.current.courseId;
    }
  });
  const [selectedCourseTab, setSelectedCourseTab] = useState<string>('overview');
  const coursesHoldTimerRef = useRef<number | null>(null);
  const coursesHoldTriggeredRef = useRef(false);
  useEffect(() => () => {
    if (coursesHoldTimerRef.current !== null) {
      window.clearTimeout(coursesHoldTimerRef.current);
      coursesHoldTimerRef.current = null;
    }
  }, []);
  useEffect(()=>{workspace.update({courseId:selectedCourseId});},[selectedCourseId,workspace.update]);
  const openNote=useCallback((id:string)=>{window.dispatchEvent(new Event('apheka:flush-editors'));sessionStorage.setItem('apheka_open_note',id);workspace.update({noteId:id});setActiveView('notas');window.dispatchEvent(new Event('apheka:open-note'));},[setActiveView]);
  const openTask=useCallback((id:string)=>{sessionStorage.setItem('apheka_open_task',id);workspace.update({taskId:id});setActiveView('tareas');window.dispatchEvent(new Event('apheka:open-task'));},[setActiveView]);
  useLayoutEffect(()=>{const initial=workspace.current;if(initial.view==='notas'&&initial.noteId)sessionStorage.setItem('apheka_open_note',initial.noteId);if(initial.view==='tareas'&&initial.taskId)sessionStorage.setItem('apheka_open_task',initial.taskId);},[]);
  useEffect(()=>{
    const QUICK_VIEWS: Record<string, ViewId> = {
      '1': 'inicio',
      '2': 'notas',
      '3': 'estudio',
      '4': 'tareas',
      '5': 'cursos',
      '6': 'planificacion',
    };
    const key=(e:KeyboardEvent)=>{
      if(e.key==='Escape'){
        if(badgePicker){e.preventDefault();setBadgePicker(null);return;}
        if(launcherOpen){e.preventDefault();setLauncherOpen(false);return;}
        if(settingsModalOpen){
          // Let inner modal/shortcut-capture handle Escape first if it already prevented default.
          if(e.defaultPrevented)return;
          const activeEl=document.activeElement as HTMLElement | null;
          if(activeEl?.closest?.('[data-editing="true"]'))return;
          e.preventDefault();
          setSettingsModalOpen(false);
          return;
        }
        if(mobileDrawerOpen){e.preventDefault();setMobileDrawerOpen(false);return;}
        if(autoNav&&dock.open){dock.hide();return;}
        const activeEl=document.activeElement as HTMLElement | null;
        if(activeEl&&(activeEl.tagName==='INPUT'||activeEl.tagName==='TEXTAREA')&&!activeEl.closest('[role="dialog"][aria-modal="true"]')){
          activeEl.blur();
          return;
        }
        return;
      }
      if(document.querySelector('[role="dialog"][aria-modal="true"]'))return;
      if(isShortcutCapturingOrCommitted(e.code))return;
      const editable=(e.target as Element)?.closest?.('input,textarea,select,[contenteditable="true"]');
      if((e.ctrlKey||e.metaKey)&&!e.altKey&&(e.code==='Space'||(!editable&&!e.shiftKey&&e.key.toLowerCase()==='k'))){e.preventDefault();setLauncherOpen(true);return;}
      if((e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&!editable&&e.key===','){e.preventDefault();setSettingsModalOpen(prev=>!prev);return;}
      if((e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&!editable&&e.key.toLowerCase()==='b'){e.preventDefault();if(autoNav)dock.show();else toggleSidebar();return;}
      if((e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&!editable&&QUICK_VIEWS[e.key]){
        e.preventDefault();
        const targetView=QUICK_VIEWS[e.key];
        sessionStorage.removeItem('west_active_tool_plugin');
        sessionStorage.removeItem('angu_active_tool_plugin');
        pluginsStore.setActiveSubTool(null);
        setShowCoursesPopup(false);
        setActiveView(targetView);
        return;
      }
      if((e.ctrlKey||e.metaKey)&&e.shiftKey&&!e.altKey&&!editable&&e.key.toLowerCase()==='f'){const cfg=pluginsState.getPluginConfig('plugin_grabadora');if(pluginsState.isInstalled('plugin_grabadora')&&cfg.enableShortcut!==false){e.preventDefault();sessionStorage.setItem('west_active_tool_plugin','plugin_grabadora');pluginsStore.setActiveSubTool('plugin_grabadora');setActiveView('plugins');window.dispatchEvent(new CustomEvent('west:open-plugin-tool',{detail:{id:'plugin_grabadora'}}));}}
    };
    const room=(e:Event)=>{sessionStorage.setItem('apheka_music_studio_main',JSON.stringify('escuchando'));setActiveView('musica');window.dispatchEvent(new CustomEvent('apheka:music-room',{detail:(e as CustomEvent).detail}));};
    window.addEventListener('keydown',key);
    window.addEventListener('apheka:open-music-room',room);
    return()=>{window.removeEventListener('keydown',key);window.removeEventListener('apheka:open-music-room',room);};
  },[autoNav,badgePicker,dock,isCollapsed,isNarrowDesktop,launcherOpen,mobileDrawerOpen,narrowSidebarExpanded,setActiveView,settingsModalOpen,pluginsState]);
  useEffect(() => {
    try {
      if (selectedCourseId) {
        localStorage.setItem('owa_selected_course_id', selectedCourseId);
        localStorage.setItem('west_last_course_id', selectedCourseId);
      } else {
        localStorage.removeItem('owa_selected_course_id');
      }
    } catch { /* cuota */ }
  }, [selectedCourseId]);
  useEffect(() => {
    if (courses.length > 0 && activeView === 'curso_detalle' && selectedCourseId && !courses.some(c => c && c.id === selectedCourseId)) {
      setActiveView('cursos');
    }
  }, [activeView, selectedCourseId, courses]);
  const [showCoursesPopup, setShowCoursesPopup] = useState(false);
  const [coursesPopupQuery, setCoursesPopupQuery] = useState('');
  const [showPopupAddModal, setShowPopupAddModal] = useState(false);
  const [popupAddName, setPopupAddName] = useState('');
  const [popupAddColor, setPopupAddColor] = useState('#758bfa');
  const [popupAddCover, setPopupAddCover] = useState<string | undefined>(undefined);
  const [popupClassroom, setPopupClassroom] = useState('');
  const [creatingCourse, setCreatingCourse] = useState(false);
  const createPopupCourse = async () => {
    const name = popupAddName.trim();
    if (!name || creatingCourse) return;
    if (courses.some(course => course.name.toLowerCase() === name.toLowerCase() || popupClassroom && course.googleClassroomId === popupClassroom)) {
      toast.error('La asignatura ya está en West'); return;
    }
    setCreatingCourse(true);
    try {
      const linked = popupClassroom ? await (await import('./lib/google/classroom')).readClassroomMaterial(popupClassroom) : { groups: [], studyTopics: [] };
      const id = addCourse({ name, color: popupAddColor, progress: 0, totalTasks: 0, completedTasks: 0, hoursStudied: 0,
        coverImage: popupAddCover, coverUrl: popupAddCover, ...linked, googleClassroomId: popupClassroom || undefined });
      setPopupAddName(''); setPopupAddColor('#758bfa'); setPopupAddCover(undefined); setPopupClassroom(''); setShowPopupAddModal(false);
      setSelectedCourseId(id); setActiveView('curso_detalle'); setShowCoursesPopup(false);
      toast.success('Asignatura creada');
    } catch (error) { toast.error(String(error instanceof Error ? error.message : error)); }
    finally { setCreatingCourse(false); }
  };
  const fileInputRefPopup = useRef<HTMLInputElement>(null);
  const EASE_POPUP = 'cubic-bezier(0.16, 1, 0.3, 1)';
  const backgroundLoadAttemptedRef = useRef(false);

  // Close top-layer Proyectos / Nueva Asignatura overlays with Escape
  useEffect(() => {
    if (!showCoursesPopup && !showPopupAddModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (showPopupAddModal) {
        e.stopPropagation();
        setShowPopupAddModal(false);
      } else if (showCoursesPopup) {
        e.stopPropagation();
        setShowCoursesPopup(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showCoursesPopup, showPopupAddModal]);

  useEffect(() => {
    const root = document.documentElement;
    const h2r = (hex: string) => {
      const r = parseInt(hex.slice(1, 3), 16);
      const g = parseInt(hex.slice(3, 5), 16);
      const b = parseInt(hex.slice(5, 7), 16);
      return { r, g, b };
    };
    const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));

    if (settings.useThreeColors) {
      root.setAttribute('data-theme',((0.2126*parseInt(settings.surfaceColor?.slice(1,3)||'0a',16)+0.7152*parseInt(settings.surfaceColor?.slice(3,5)||'0a',16)+0.0722*parseInt(settings.surfaceColor?.slice(5,7)||'0c',16))/255)<.5?'oscuro':'claro');
      const c1 = settings.accentColor;
      const c2 = settings.secondaryColor || c1;
      const c3 = settings.surfaceColor || '#0a0a0c';
      const b3 = h2r(c3);
      const lum = (0.2126 * b3.r + 0.7152 * b3.g + 0.0722 * b3.b) / 255;
      const isDark = lum < 0.5;
      const white = isDark ? 255 : 0;
      const dir = isDark ? 1 : -1;

      // Color 1 — accent
      root.style.setProperty('--accent', c1);
      const accentRGB=h2r(c1);root.style.setProperty('--accent-text',(accentRGB.r*.2126+accentRGB.g*.7152+accentRGB.b*.0722)>155?'#102026':'#ffffff');
      root.style.setProperty('--theme-secondary', c2);
      root.style.setProperty('--theme-tertiary', c3);
      const a1 = h2r(c1);
      root.style.setProperty('--accent-soft', `rgba(${a1.r},${a1.g},${a1.b},0.12)`);
      root.style.setProperty('--accent-glow', `rgba(${a1.r},${a1.g},${a1.b},0.30)`);
      root.style.setProperty('--accent-dim', `rgba(${a1.r},${a1.g},${a1.b},0.06)`);
      root.style.setProperty('--led-color', c1);
      root.style.setProperty('--led-glow', `rgba(${a1.r},${a1.g},${a1.b},0.45)`);
      root.style.setProperty('--led-dim', `rgba(${a1.r},${a1.g},${a1.b},0.08)`);
      root.style.setProperty('--led-segment-off', `rgba(${a1.r},${a1.g},${a1.b},0.06)`);

      // Color 3 — background & all surface/border/text variants
      const lift = (amount: number) =>
        `rgb(${clamp(b3.r + dir * amount)},${clamp(b3.g + dir * amount)},${clamp(b3.b + dir * amount)})`;
      root.style.setProperty('--bg-base', c3);
      root.style.setProperty('--bg-primary', c3);
      root.style.setProperty('--bg-secondary', lift(4));
      root.style.setProperty('--bg-surface', lift(8));
      root.style.setProperty('--bg-elevated', lift(14));
      root.style.setProperty('--bg-deep', lift(-6));
      root.style.setProperty('--surface', lift(6));
      root.style.setProperty('--surface-elevated', lift(16));
      root.style.setProperty('--surface-hover', lift(20));
      root.style.setProperty('--frame', c3);
      root.style.setProperty('--canvas', lift(8));
      root.style.setProperty('--surface-1', lift(14));
      root.style.setProperty('--surface-2', lift(20));

      const textBase = isDark ? 255 : 0;
      root.style.setProperty('--text-primary', `rgba(${textBase},${textBase},${textBase},0.92)`);
      root.style.setProperty('--text-secondary', `rgba(${textBase},${textBase},${textBase},0.70)`);
      root.style.setProperty('--text-tertiary', `rgba(${textBase},${textBase},${textBase},0.54)`);
      root.style.setProperty('--text-muted', `rgba(${textBase},${textBase},${textBase},0.42)`);
      root.style.setProperty('--ink', `rgba(${textBase},${textBase},${textBase},0.92)`);
      root.style.setProperty('--ink-2', `rgba(${textBase},${textBase},${textBase},0.68)`);
      root.style.setProperty('--ink-3', `rgba(${textBase},${textBase},${textBase},0.48)`);

      const borderAlpha = isDark ? 0.08 : 0.09;
      root.style.setProperty('--border-default', `rgba(${textBase},${textBase},${textBase},${borderAlpha})`);
      root.style.setProperty('--border-subtle', `rgba(${textBase},${textBase},${textBase},${borderAlpha * 0.6})`);
      root.style.setProperty('--border-strong', `rgba(${textBase},${textBase},${textBase},${borderAlpha * 1.8})`);
      root.style.setProperty('--border-soft', `rgba(${textBase},${textBase},${textBase},${borderAlpha})`);
      root.style.setProperty('--border-hover', `rgba(${textBase},${textBase},${textBase},${borderAlpha * 1.4})`);
      root.style.setProperty('--line', `rgba(${textBase},${textBase},${textBase},${borderAlpha * 1.25})`);
      root.style.setProperty('--line-soft', `rgba(${textBase},${textBase},${textBase},${borderAlpha * 0.7})`);
      root.style.setProperty('--line-strong', `rgba(${textBase},${textBase},${textBase},${borderAlpha * 2.1})`);

      root.style.setProperty('--bg-hover', `rgba(${textBase},${textBase},${textBase},0.03)`);
      root.style.setProperty('--bg-active', `rgba(${textBase},${textBase},${textBase},0.05)`);
    } else {
      if (settings.theme === 'claro') {
        root.setAttribute('data-theme', 'claro');
      } else if (settings.theme === 'oscuro') {
        root.setAttribute('data-theme', 'oscuro');
      } else if (settings.theme === 'vibrante') {
        root.setAttribute('data-theme', 'vibrante');
      } else if (settings.theme === 'pastel') {
        root.setAttribute('data-theme', 'pastel');
      } else if (settings.theme === 'retro') {
        root.setAttribute('data-theme', 'retro');
      } else {
        const isDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        root.setAttribute('data-theme', isDark ? 'oscuro' : 'claro');
      }
      const c = settings.accentColor;
      root.style.setProperty('--accent', c);
      const accentRGB=h2r(c);root.style.setProperty('--accent-text',(accentRGB.r*.2126+accentRGB.g*.7152+accentRGB.b*.0722)>155?'#102026':'#ffffff');
      const { r, g, b } = h2r(c);
      root.style.setProperty('--accent-soft', `rgba(${r},${g},${b},0.12)`);
      root.style.setProperty('--accent-glow', `rgba(${r},${g},${b},0.30)`);
      root.style.setProperty('--accent-dim', `rgba(${r},${g},${b},0.06)`);
      root.style.setProperty('--led-color', c);
      root.style.setProperty('--led-glow', `rgba(${r},${g},${b},0.45)`);
      root.style.setProperty('--led-dim', `rgba(${r},${g},${b},0.08)`);
      root.style.setProperty('--led-segment-off', `rgba(${r},${g},${b},0.06)`);
      
      // Cleanup 3-color mode JS variables so CSS values take effect
      root.style.removeProperty('--bg-base');
      root.style.removeProperty('--bg-primary');
      root.style.removeProperty('--bg-secondary');
      root.style.removeProperty('--bg-surface');
      root.style.removeProperty('--bg-elevated');
      root.style.removeProperty('--bg-deep');
      root.style.removeProperty('--frame');
      root.style.removeProperty('--canvas');
      root.style.removeProperty('--surface-1');
      root.style.removeProperty('--surface-2');
      root.style.removeProperty('--theme-secondary');
      root.style.removeProperty('--theme-tertiary');
      root.style.removeProperty('--surface');
      root.style.removeProperty('--surface-elevated');
      root.style.removeProperty('--surface-hover');
      root.style.removeProperty('--border-soft');
      root.style.removeProperty('--border-hover');
      root.style.removeProperty('--border-default');
      root.style.removeProperty('--border-subtle');
      root.style.removeProperty('--border-strong');
      root.style.removeProperty('--line');
      root.style.removeProperty('--line-soft');
      root.style.removeProperty('--line-strong');
      root.style.removeProperty('--text-primary');
      root.style.removeProperty('--text-secondary');
      root.style.removeProperty('--text-tertiary');
      root.style.removeProperty('--text-muted');
      root.style.removeProperty('--ink');
      root.style.removeProperty('--ink-2');
      root.style.removeProperty('--ink-3');
      root.style.removeProperty('--bg-hover');
      root.style.removeProperty('--bg-active');
    }
    
    if (settings.useThreeColors) {
      const c3 = settings.surfaceColor || '#0a0a0c';
      const b = parseInt(c3.slice(5,7), 16);
      const g = parseInt(c3.slice(3,5), 16);
      const r = parseInt(c3.slice(1,3), 16);
      const selectScheme = (0.2126*r + 0.7152*g + 0.0722*b)/255 < 0.5 ? 'dark' : 'light';
      root.style.colorScheme = selectScheme;
      root.style.setProperty('--select-scheme', selectScheme);
      if (isTauri()) {
        import('@tauri-apps/api/window').then(({ getCurrentWindow }) => getCurrentWindow().setTheme(selectScheme)).catch(() => {});
        import('@tauri-apps/api/core').then(({ invoke }) => invoke('set_window_chrome_theme', { dark: selectScheme === 'dark' })).catch(() => {});
      }
    } else {
      const currentThemeAttr = root.getAttribute('data-theme');
      const schemeIsDark = currentThemeAttr === 'oscuro' || currentThemeAttr === 'vibrante' || currentThemeAttr === 'retro';
      const selectScheme = schemeIsDark ? 'dark' : 'light';
      root.style.colorScheme = selectScheme;
      root.style.setProperty('--select-scheme', selectScheme);
      if (isTauri()) {
        import('@tauri-apps/api/window').then(({ getCurrentWindow }) => getCurrentWindow().setTheme(selectScheme)).catch(() => {});
        import('@tauri-apps/api/core').then(({ invoke }) => invoke('set_window_chrome_theme', { dark: schemeIsDark })).catch(() => {});
      }
    }

    // Read the current theme before freezing opaque surface colors. A previous
    // inline snapshot otherwise overrides the new theme's raw color variables.
    const surfaceNames=['base','surface','elevated','deep'];
    for(const name of surfaceNames)root.style.removeProperty('--bg-'+name+'-raw');
    const resolved=getComputedStyle(root);
    const opaqueSurfaces=surfaceNames.map(name=>[name,resolved.getPropertyValue('--bg-'+name).trim()] as const);
    for(const [name,value] of opaqueSurfaces)root.style.setProperty('--bg-'+name+'-raw',value);
    root.style.backgroundColor=resolved.getPropertyValue('--bg-base').trim();document.body.style.backgroundColor=resolved.getPropertyValue('--bg-base').trim();
    const chosenFont = (settings.fontFamily || 'Geist').replace(/['"]/g, '').split(',')[0].trim() || 'Geist';
    const fontStack = chosenFont === 'Geist Mono' || chosenFont === 'JetBrains Mono' || chosenFont === 'DM Mono'
      ? `'${chosenFont}', 'Geist Mono', ui-monospace, monospace`
      : `'${chosenFont}', 'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`;
    root.style.setProperty('--font-primary', fontStack);
    root.style.setProperty('--font-heading', fontStack);
    
    const applyBg = (url: string) => {
      root.style.setProperty('--app-bg-image', `url("${url}")`);
      root.style.setProperty('--app-bg-blend', 'normal');
    };
    const removeBg = () => {
      root.style.removeProperty('--app-bg-image');
      root.style.removeProperty('--app-bg-blend');
    };

    const hasVideoBg = Boolean(
      settings.appearanceMode !== 'colors' &&
      settings.backgroundMotion === 'smart' &&
      settings.backgroundVideoPath
    );
    const activeBgUrl = settings.appearanceMode !== 'colors' ? (settings.backgroundImage || '') : '';

    if (activeBgUrl) {
      applyBg(activeBgUrl);
      document.documentElement.dataset.hasBg = 'true';
    } else if (hasVideoBg) {
      removeBg();
      document.documentElement.dataset.hasBg = 'true';
    } else {
      removeBg();
      delete document.documentElement.dataset.hasBg;
    }
    
    root.style.setProperty('--ui-opacity', (settings.uiOpacity ?? 0.72).toString());
    root.style.setProperty('--bg-brightness', `${settings.backgroundBrightness ?? 100}%`);
    root.style.setProperty('--bg-blur', `${settings.backgroundBlur ?? 0}px`);
    root.style.setProperty('--bg-overlay', `${(settings.backgroundOverlay ?? 18) / 100}`);
    const mappedBgSize =
      settings.backgroundSize === 'tile'
        ? 'auto'
        : settings.backgroundSize === 'fill'
          ? '100% 100%'
          : (settings.backgroundSize || 'cover');
    root.style.setProperty('--bg-size', mappedBgSize);
    root.style.setProperty('--bg-repeat', settings.backgroundSize === 'tile' ? 'repeat' : 'no-repeat');
  }, [settings.theme, settings.accentColor, settings.fontFamily, settings.backgroundImage, settings.backgroundMotion, settings.backgroundVideoPath, settings.uiOpacity, settings.backgroundBrightness, settings.backgroundBlur, settings.backgroundOverlay, settings.backgroundSize, settings.appearanceMode, settings.useThreeColors, settings.secondaryColor, settings.surfaceColor]);

  const initials = settings.userName.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);

  const BLOCK_ICONS: Record<string, React.ComponentType<any>> = {
    Home,
    NotebookPen,
    GitFork,
    PenTool,
    Presentation,
    Clock,
    ListTodo,
    Layers,
    Calendar,
    CalendarClock,
    Music,
    Bot,
    Calculator,
    Sigma,
    ArrowLeftRight,
    BookMarked,
    Zap,
    FileText,
    Award,
    Puzzle,
    Blocks,
    Plug,
    Activity,
    GraduationCap,
    AudioLines,
    Mic,
    CircleDot,
    Captions,
    Globe,
    BookOpen,
    BarChart3,
  };

  const enabledNavBlocks = useMemo(() => {
    const map = new Map(pluginsState.blocks.map(b => [b.id, b]));
    return pluginsState.sidebarOrder
      .map(id => map.get(id))
      .filter((b): b is NonNullable<typeof b> => !!b && b.enabled)
      .filter(b => !(musicSuspended && b.id === 'musica') && !(aiSuspended && b.id === 'ia'));
  }, [pluginsState, musicSuspended, aiSuspended]);
  const [draggedNavId, setDraggedNavId] = useState<string | null>(null);
  const [dragOverNavId, setDragOverNavId] = useState<string | null>(null);

  const handleCourseClick = (courseId: string) => {
    setSelectedCourseId(courseId);
    setActiveView('curso_detalle');
  };

  const activeCourse = courses.find(c => c && c.id === selectedCourseId) || null;

  return (
    <div className={'app-layout studio-environment single-environment '+(autoNav?'nav-auto':'nav-pinned')+(effectiveCollapsed?' nav-collapsed':'')+(isResizingSidebar?' resizing-nav':'')} data-desktop-shell={isDesktopShell ? 'true' : undefined} data-auto-dock={autoNav} style={{'--navigation-width':(effectiveCollapsed?56:sidebarWidth)+'px'} as React.CSSProperties}>
      <AnimatedWallpaper/>
      <NotificationNavigation/><McpBridge /><CatalogDownloadBridge/><UpdateNotificationInjector/>{!aiSuspended&&<Suspense fallback={null}><CharvisSidebar pageActive={activeView==='ia'} activeView={activeView}/></Suspense>}
      <EditorBlockMenu/>

      {/* Mobile Topbar (Orca Mobile / Responsive Android & iOS — never shown on desktop shell) */}
      {!isDesktopShell && (
        <header className="angu-mobile-topbar">
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(prev => !prev)}
            aria-label="Menú"
            style={{ width: 34, height: 34, borderRadius: 8, border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
          >
            <Menu size={17} />
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <WestWordmark height={22} />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              onClick={() => setLauncherOpen(true)}
              aria-label="Buscar"
              style={{ width: 34, height: 34, borderRadius: 8, border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
            >
              <Search size={16} />
            </button>
            <button
              type="button"
              onClick={() => setSettingsModalOpen(true)}
              aria-label="Ajustes"
              style={{ width: 34, height: 34, borderRadius: 8, border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
            >
              <Settings size={16} />
            </button>
          </div>
        </header>
      )}
      {mobileDrawerOpen && !isDesktopShell && (
        <div
          onClick={() => setMobileDrawerOpen(false)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 1099 }}
        />
      )}

      {/* ─── Persistent Desktop Top Bar (Logo + 3-Dots App Menu + Sidebar Toggle + TitleBar) ─── */}
      <header className="west-desktop-topbar" data-tauri-drag-region={isTauri() ? '' : undefined}>
        <div className="west-topbar-rail-controls">
          <div className="west-brand-mark" data-tauri-drag-region={isTauri() ? '' : undefined} aria-hidden="true">
            <WestWordmark height={21} />
          </div>
          <NativeAppMenu
            actions={{
              onNewNote: () => window.dispatchEvent(new CustomEvent(APP_COMMAND_EVENT, { detail: 'new-note' })),
              onNewTask: () => window.dispatchEvent(new CustomEvent(APP_COMMAND_EVENT, { detail: 'new-task' })),
              onNewCourse: () => {
                setPopupAddName('');
                setPopupAddColor('#758bfa');
                setPopupAddCover(undefined);
                setShowPopupAddModal(true);
              },
              onOpenSettings: () => setSettingsModalOpen(true),
              onOpenLauncher: () => setLauncherOpen(true),
              onToggleSidebar: toggleSidebar,
              onSetTheme: theme => updateSettings({ theme }),
              onOpenPlugins: () => {
                sessionStorage.removeItem('west_active_tool_plugin');
                sessionStorage.removeItem('angu_active_tool_plugin');
                pluginsStore.setActiveSubTool(null);
                setShowCoursesPopup(false);
                setActiveView('plugins');
              },
              onOpenShortcuts: () => window.dispatchEvent(new CustomEvent(APP_COMMAND_EVENT, { detail: 'menu' })),
              onCustomizeHomeGrid: () => {
                setActiveView('inicio');
                window.setTimeout(() => window.dispatchEvent(new CustomEvent('west:toggle-home-grid-edit', { detail: { force: true } })), 40);
              },
              activeTheme: settings.theme,
            }}
          />
          <button
            type="button"
            className={`west-topbar-icon-btn west-topbar-panel-btn ${effectiveCollapsed ? 'is-collapsed' : ''}`}
            onClick={() => (autoNav ? (dock.open ? dock.hide() : dock.show()) : toggleSidebar())}
            title={autoNav ? 'Mostrar u ocultar panel lateral' : effectiveCollapsed ? 'Expandir panel lateral' : 'Contraer panel lateral'}
            aria-label={autoNav ? 'Mostrar u ocultar panel lateral' : effectiveCollapsed ? 'Expandir panel lateral' : 'Contraer panel lateral'}
          >
            <PanelLeft size={16.5} strokeWidth={1.65} />
          </button>
        </div>

        <WindowTitleBar
          title={
            activeView === 'curso_detalle' && activeCourse
              ? activeCourse.name
              : activeView === 'plugins' && pluginsState.activeSubToolId
                ? (pluginsState.catalog.find(p => p.id === pluginsState.activeSubToolId)?.title || 'Plugins')
                : (VIEW_TITLES[activeView] || 'West')
          }
        />
      </header>

      <div className="west-app-shell">
      {autoNav&&<><button ref={dock.trigger} className="app-navigation-handle" aria-label="Abrir navegación" onClick={dock.show}><span aria-hidden="true"/></button><div className="desktop-dock-edge" aria-hidden="true" onPointerEnter={dock.show} onPointerLeave={dock.leave}/></>}
      <aside id="apheka-navigation-dock" ref={dock.root} inert={autoNav&&!dock.open&&!mobileDrawerOpen} aria-hidden={autoNav&&!dock.open&&!mobileDrawerOpen} data-open={!autoNav||dock.open||mobileDrawerOpen} data-mobile-open={!isDesktopShell && mobileDrawerOpen ? 'true' : 'false'} onPointerEnter={dock.cancel} onPointerLeave={dock.leave} onFocusCapture={dock.show} onBlurCapture={e=>{if(!e.currentTarget.contains(e.relatedTarget))dock.leave();}} onClick={e=>{if((e.target as Element).closest('.sidebar-nav-btn')){setMobileDrawerOpen(false);if(autoNav)dock.hide();}}} className={`sidebar ${effectiveCollapsed ? 'collapsed' : ''}${coverModalTrackId ? ' cover-tinted' : ''}`}>

        {/* ─── 1. Minimalist Search Pill (Ctrl+K revealed on hover) + Top Plugins ─── */}
        <div className="angu-sidebar-top-tools">
          <button
            type="button"
            onClick={() => setLauncherOpen(true)}
            className="angu-sidebar-search-btn"
            title="Buscar o ejecutar comando (Ctrl+K)"
            style={{ justifyContent: effectiveCollapsed ? 'center' : 'flex-start', padding: effectiveCollapsed ? '0' : '0 12px' }}
          >
            <Search size={16} strokeWidth={1.7} style={{ flexShrink: 0 }} />
            {!effectiveCollapsed && (
              <>
                <span className="angu-sidebar-search-text">Buscar</span>
                <span className="orca-kbd-group west-search-hover-kbd" aria-hidden="true">
                  <kbd>Ctrl</kbd><span>+</span><kbd>K</kbd>
                </span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              sessionStorage.removeItem('west_active_tool_plugin');
              sessionStorage.removeItem('angu_active_tool_plugin');
              pluginsStore.setActiveSubTool(null);
              setShowCoursesPopup(false);
              setActiveView('plugins');
              window.dispatchEvent(new CustomEvent('west:open-plugin-tool', { detail: { id: null } }));
            }}
            className={`angu-sidebar-plugins-btn ${(activeView === 'plugins' || activeView === 'marketplace') && !pluginsState.activeSubToolId ? 'active' : ''}`}
            title={effectiveCollapsed ? 'Plugins' : 'Gestionar plugins'}
          >
            <Blocks size={16.5} strokeWidth={1.65} style={{ flexShrink: 0 }} />
            {!effectiveCollapsed && (
              <>
                <span className="sidebar-nav-label">Plugins</span>
                {pluginsState.blocks.filter(b => !b.isCore && b.enabled).length > 0 ? (
                  <span className="orca-sidebar-count orca-plugins-pill">
                    {pluginsState.blocks.filter(b => !b.isCore && b.enabled).length}
                  </span>
                ) : (
                  <ChevronRight size={14} strokeWidth={1.65} className="west-plugins-right-icon" />
                )}
              </>
            )}
          </button>
        </div>

        {/* ─── 2. Unified Navigation List ─── */}
        <nav className="sidebar-nav" onContextMenu={e => {
          e.preventDefault();
          if (musicSuspended) { setMusicSuspended(false); return; }
        }}>
          {enabledNavBlocks.map(block => {
            const IconComp = BLOCK_ICONS[block.iconName] || Layers;
            const activeTool = pluginsState.activeSubToolId;
            const isBlockActive = block.id.startsWith('plugin_')
              ? ((activeView === 'plugins' || activeView === 'marketplace') && activeTool === block.id)
              : (activeView === block.id || (block.id === 'cursos' && activeView === 'curso_detalle') || (block.id === 'pizarra' && (activeView === 'pizarra' || activeView === 'excalidraw' || activeView === 'mapas')));

            const cancelCoursesHold = () => {
              if (coursesHoldTimerRef.current !== null) {
                window.clearTimeout(coursesHoldTimerRef.current);
                coursesHoldTimerRef.current = null;
              }
            };

            const isDraggingNav = draggedNavId === block.id;
            const isDragOverNav = dragOverNavId === block.id && draggedNavId !== block.id;

            return (
              <div
                key={block.id}
                draggable
                onDragStart={e => {
                  cancelCoursesHold();
                  setDraggedNavId(block.id);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', block.id);
                }}
                onDragOver={e => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (draggedNavId && draggedNavId !== block.id) setDragOverNavId(block.id);
                }}
                onDragLeave={() => {
                  if (dragOverNavId === block.id) setDragOverNavId(null);
                }}
                onDrop={e => {
                  e.preventDefault();
                  const srcId = draggedNavId || e.dataTransfer.getData('text/plain');
                  setDraggedNavId(null);
                  setDragOverNavId(null);
                  if (!srcId || srcId === block.id) return;
                  const visibleIds = enabledNavBlocks.map(b => b.id);
                  const fromIdx = visibleIds.indexOf(srcId);
                  const toIdx = visibleIds.indexOf(block.id);
                  if (fromIdx === -1 || toIdx === -1) return;
                  const nextVisible = [...visibleIds];
                  const [moved] = nextVisible.splice(fromIdx, 1);
                  nextVisible.splice(toIdx, 0, moved);
                  pluginsStore.reorderSidebarBlocks(nextVisible);
                }}
                onDragEnd={() => {
                  setDraggedNavId(null);
                  setDragOverNavId(null);
                }}
                style={{
                  position: 'relative',
                  opacity: isDraggingNav ? 0.45 : 1,
                  transition: 'opacity 140ms ease',
                  boxShadow: isDragOverNav ? 'inset 0 2px 0 0 var(--accent)' : undefined,
                  borderRadius: 9,
                }}
                onContextMenu={block.id==='ia'?(e=>{e.preventDefault();e.stopPropagation();setCharvisEnabled(false);}):block.id === 'musica' ? (e => { e.preventDefault(); e.stopPropagation(); setMusicSuspended(true); if (activeView === 'musica') setNavigateTo('inicio'); }) : block.id === 'cursos' ? (e => { e.preventDefault(); e.stopPropagation(); setShowCoursesPopup(true); }) : undefined}>
                <button
                    onPointerDown={block.id === 'cursos' ? (e => {
                      if (e.button !== 0) return;
                      coursesHoldTriggeredRef.current = false;
                      cancelCoursesHold();
                      coursesHoldTimerRef.current = window.setTimeout(() => {
                        coursesHoldTimerRef.current = null;
                        coursesHoldTriggeredRef.current = true;
                        sessionStorage.removeItem('west_active_tool_plugin');
                        sessionStorage.removeItem('angu_active_tool_plugin');
                        pluginsStore.setActiveSubTool(null);
                        setShowCoursesPopup(false);
                        setActiveView('cursos');
                      }, 380);
                    }) : undefined}
                    onPointerUp={block.id === 'cursos' ? cancelCoursesHold : undefined}
                    onPointerLeave={block.id === 'cursos' ? cancelCoursesHold : undefined}
                    onPointerCancel={block.id === 'cursos' ? cancelCoursesHold : undefined}
                    onClick={() => {
                      if (block.id === 'cursos' && coursesHoldTriggeredRef.current) {
                        coursesHoldTriggeredRef.current = false;
                        return;
                      }
                      if (block.id.startsWith('plugin_')) {
                        sessionStorage.setItem('west_active_tool_plugin', block.id);
                        sessionStorage.setItem('angu_active_tool_plugin', block.id);
                        pluginsStore.setActiveSubTool(block.id);
                        setShowCoursesPopup(false);
                        setActiveView('plugins');
                        window.dispatchEvent(new CustomEvent('west:open-plugin-tool', { detail: { id: block.id } }));
                      } else if (block.id === 'cursos') {
                        sessionStorage.removeItem('west_active_tool_plugin');
                        sessionStorage.removeItem('angu_active_tool_plugin');
                        pluginsStore.setActiveSubTool(null);
                        setShowCoursesPopup(false);
                        let storedId: string | null = selectedCourseId;
                        if (!storedId) {
                          try {
                            storedId = localStorage.getItem('west_last_course_id') || localStorage.getItem('owa_selected_course_id');
                          } catch { storedId = null; }
                        }
                        const validTarget = (storedId && courses.find(c => c && c.id === storedId)) || courses.find(c => !!c) || null;
                        if (validTarget) {
                          setSelectedCourseId(validTarget.id);
                          setActiveView('curso_detalle');
                        } else {
                          setActiveView('cursos');
                        }
                      } else {
                        sessionStorage.removeItem('west_active_tool_plugin');
                        sessionStorage.removeItem('angu_active_tool_plugin');
                        pluginsStore.setActiveSubTool(null);
                        setActiveView(block.id as ViewId);
                        setShowCoursesPopup(false);
                      }
                    }}
                    className={`sidebar-nav-btn ${isBlockActive ? 'active' : ''}`}
                    aria-label={block.label}
                    title={block.id==='ia'?'IA · clic derecho para desactivar. Se habilita en Sistema.':block.id==='cursos'?'Clic: último curso · Mantener presionado: tablero de cursos · Clic derecho: ventana rápida':effectiveCollapsed?block.label:block.description}
                    style={block.id === 'cursos' && activeView === 'curso_detalle' && activeCourse ? {
                      boxShadow: `inset 0 0 0 1px ${activeCourse.color}`,
                      background: `color-mix(in srgb, ${activeCourse.color} 16%, transparent)`,
                      color: activeCourse.color,
                    } : undefined}
                  >
                    <IconComp size={16.5} strokeWidth={1.6} />
                    {!effectiveCollapsed && <span className="sidebar-nav-label">{block.label}</span>}
                  </button>
              </div>
            );
          })}
        </nav>

        {/* ─── Spacer (separa navegación del pie de ajustes) ─── */}
        <div className="sidebar-spacer" />

        <div className="sidebar-footer" style={{ display: 'flex', alignItems: 'center', flexDirection: effectiveCollapsed ? 'column' : 'row', gap: 6 }}>
          <button
            aria-label="Ajustes"
            title={effectiveCollapsed ? 'Ajustes (Ctrl+,)' : 'Abrir Ajustes (Ctrl+,)'}
            onClick={() => setSettingsModalOpen(true)}
            className={`sidebar-nav-btn ${settingsModalOpen || activeView === 'ajustes' ? 'active' : ''}`}
            style={{ flex: effectiveCollapsed ? 'none' : 1 }}
          >
            <Settings size={16.5} strokeWidth={1.6} />
            {!effectiveCollapsed && <span className="sidebar-nav-label">Ajustes</span>}
          </button>
        </div>

        {!effectiveCollapsed && !autoNav && !isNarrowDesktop && (
          <div
            className="west-sidebar-resizer"
            role="separator"
            aria-orientation="vertical"
            aria-label="Redimensionar panel lateral"
            onPointerDown={startSidebarResize}
          />
        )}
      </aside>

      {badgePicker && (
        <div
          ref={badgePickerRef}
          className="west-badge-picker"
          role="dialog"
          aria-label="Elegir icono de curso"
          style={{
            position: 'fixed',
            top: Math.min(badgePicker.y, window.innerHeight - 170),
            left: Math.min(badgePicker.x, window.innerWidth - 220),
            zIndex: 9960,
          }}
        >
          <div className="west-badge-picker-title">Identificador del curso</div>
          <div className="west-badge-picker-grid">
            <button
              type="button"
              className={`west-badge-opt ${(courseBadges[badgePicker.courseId] || 'dot') === 'dot' ? 'active' : ''}`}
              onClick={() => setCourseBadge(badgePicker.courseId, 'dot')}
              title="Punto de color"
            >
              <span
                style={{
                  width: 9,
                  height: 9,
                  borderRadius: '50%',
                  background: courses.find(c => c.id === badgePicker.courseId)?.color || 'var(--accent)',
                }}
              />
            </button>
            {COURSE_BADGE_ICONS.map(item => (
              <button
                key={item.id}
                type="button"
                className={`west-badge-opt ${courseBadges[badgePicker.courseId] === item.id ? 'active' : ''}`}
                onClick={() => setCourseBadge(badgePicker.courseId, item.id)}
                title={item.label}
              >
                <item.Icon size={13.5} strokeWidth={1.7} />
              </button>
            ))}
          </div>
        </div>
      )}

      <main className="main-area" style={{ position: 'relative' }}>
        {showRestPrompt && activeView !== 'estudio' && (
          <div onClick={() => { handlePomodoroBannerClick(); setActiveView('estudio'); }}
            style={{
              position: 'absolute', top: 14, left: '50%', transform: 'translateX(-50%)', zIndex: 9999,
              padding: '12px 24px', borderRadius: 10, backdropFilter: 'blur(16px)',
              background: 'rgba(245,158,11,0.10)',
              border: '1px solid rgba(245,158,11,0.22)',
              boxShadow: '0 8px 32px rgba(0,0,0,0.25)',
              cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 10,
              animation: 'fadeInDown 300ms ease-out',
            }}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#F59E0B', flexShrink: 0, boxShadow: '0 0 8px rgba(245,158,11,0.4)' }} />
            <span style={{ color: '#fff', fontSize: 12.5, fontWeight: 500, fontFamily: 'var(--font-primary)', letterSpacing: '0.01em', whiteSpace: 'nowrap' }}>Te espera un descanso</span>
          </div>
        )}
        <div className="desktop-stage">
        {!hydrated ? (<div className="desktop-startup" role="status"><Loader2 size={20} className="spin"/><span>Preparando tu espacio…</span></div>) : isOAuthCallback ? (
          <OAuthCallback />
        ) : activeView !== 'estudio' ? (
          <div key={activeView === 'mapas' || activeView === 'excalidraw' || activeView === 'pizarra' ? 'lienzo' : activeView === 'marketplace' ? 'plugins' : activeView} data-apheka-view={activeView} className="fade-in-animation" style={{ flex: 1, minHeight: 0, height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <Suspense fallback={<div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Loader2 className="spin" size={22} style={{ color: 'var(--text-tertiary)' }} /></div>}>
              {activeView === 'inicio' && <ErrorBoundary inline title="Inicio"><Inicio /></ErrorBoundary>}
              {activeView === 'tareas' && <Tareas />}
              {activeView === 'notas' && (
                pluginsState.isInstalled('notas') ? (
                  <Notas />
                ) : (
                  <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
                    <div className="angu-block" style={{ maxWidth: 420, padding: '22px 24px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 620, color: 'var(--text-primary)' }}>
                        Notas no está activado
                      </div>
                      <p style={{ fontSize: 12, color: 'var(--text-tertiary)', margin: 0, lineHeight: 1.5 }}>
                        Activa el plugin Notas para gestionar tus cuadernos, apuntes y portadas en este espacio.
                      </p>
                      <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                        <button
                          type="button"
                          className="btn-primary"
                          style={{ height: 30, padding: '0 12px', fontSize: 12 }}
                          onClick={() => {
                            pluginsState.installPlugin('notas');
                            setActiveView('notas');
                          }}
                        >
                          Activar Notas
                        </button>
                        <button
                          type="button"
                          className="btn-secondary"
                          style={{ height: 30, padding: '0 12px', fontSize: 12 }}
                          onClick={() => { pluginsStore.setActiveSubTool(null); setActiveView('plugins'); }}
                        >
                          Ir a Plugins
                        </button>
                      </div>
                    </div>
                  </div>
                )
              )}
              {(activeView === 'mapas' || activeView === 'excalidraw' || activeView === 'pizarra') && (
                pluginsState.isInstalled('pizarra') ? (
                  <ErrorBoundary inline title="Pizarra"><Lienzo /></ErrorBoundary>
                ) : (
                  <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
                    <div className="angu-block" style={{ maxWidth: 420, padding: '22px 24px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 620, color: 'var(--text-primary)' }}>
                        Pizarra no está agregada
                      </div>
                      <p style={{ fontSize: 12, color: 'var(--text-tertiary)', margin: 0, lineHeight: 1.5 }}>
                        Activa Pizarra para dibujar diagramas, formas, flechas y bocetos vectoriales en un lienzo infinito.
                      </p>
                      <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                        <button
                          type="button"
                          className="btn-primary"
                          style={{ height: 30, padding: '0 12px', fontSize: 12 }}
                          onClick={() => {
                            pluginsState.installPlugin('pizarra');
                            setActiveView('pizarra');
                          }}
                        >
                          Agregar Pizarra
                        </button>
                        <button
                          type="button"
                          className="btn-secondary"
                          style={{ height: 30, padding: '0 12px', fontSize: 12 }}
                          onClick={() => { pluginsStore.setActiveSubTool(null); setActiveView('plugins'); }}
                        >
                          Ir a Plugins
                        </button>
                      </div>
                    </div>
                  </div>
                )
              )}
              {(activeView === 'plugins' || activeView === 'marketplace') && <ErrorBoundary inline title="Plugins"><Marketplace onNavigateView={(v) => setActiveView(v)} /></ErrorBoundary>}
              {activeView === 'musica' && <Musica workspaceId="main"/>}
              {activeView === 'planificacion' && <Planificacion />}
              {activeView === 'cursos' && <CursosHub onSelectCourse={(courseId) => { setSelectedCourseId(courseId); setActiveView('curso_detalle'); }} onTabSelect={(courseId, tab) => { setSelectedCourseId(courseId); setSelectedCourseTab(tab); setActiveView('curso_detalle'); }} />}
              {activeView === 'ajustes' && <Ajustes isModal={false} />}
              {activeView === 'curso_detalle' && <Cursos initialCourseId={selectedCourseId || undefined} initialTab={selectedCourseTab as any} onNavigate={(v) => setActiveView(v as ViewId)} />}
              {activeView === 'ia' && !aiSuspended && <ErrorBoundary inline title="Asistente IA"><IA/></ErrorBoundary>}
            </Suspense>
          </div>
        ) : null}
        
        {hydrated&&studyMounted&&!isOAuthCallback&&<div data-apheka-view="estudio" style={{display:activeView==="estudio"?"flex":"none",flex:1,minHeight:0,overflow:"hidden"}}><Suspense fallback={null}><ViewActivity.Provider value={activeView==='estudio'}><Estudio/></ViewActivity.Provider></Suspense></div>}
        </div>

        {/* Mobile Bottom Navigation Bar */}
        <nav className="angu-mobile-bottombar" aria-label="Navegación móvil">
          <button type="button" onClick={() => setActiveView('inicio')} className={`angu-mobile-tab ${activeView === 'inicio' ? 'active' : ''}`}>
            <Home size={18} />
            <span>Inicio</span>
          </button>
          {pluginsState.isInstalled('notas') && (
            <button type="button" onClick={() => setActiveView('notas')} className={`angu-mobile-tab ${activeView === 'notas' ? 'active' : ''}`}>
              <NotebookPen size={18} />
              <span>Notas</span>
            </button>
          )}
          {pluginsState.isInstalled('pizarra') ? (
            <button type="button" onClick={() => setActiveView('pizarra')} className={`angu-mobile-tab ${activeView === 'pizarra' || activeView === 'mapas' || activeView === 'excalidraw' ? 'active' : ''}`}>
              <Presentation size={18} />
              <span>Pizarra</span>
            </button>
          ) : (
            <button type="button" onClick={() => setActiveView('estudio')} className={`angu-mobile-tab ${activeView === 'estudio' ? 'active' : ''}`}>
              <Clock size={18} />
              <span>Estudio</span>
            </button>
          )}
          <button type="button" onClick={() => setActiveView('tareas')} className={`angu-mobile-tab ${activeView === 'tareas' ? 'active' : ''}`}>
            <ListTodo size={18} />
            <span>Tareas</span>
          </button>
          <button type="button" onClick={() => { pluginsStore.setActiveSubTool(null); setActiveView('plugins'); }} className={`angu-mobile-tab ${(activeView === 'plugins' || activeView === 'marketplace') && !pluginsState.activeSubToolId ? 'active' : ''}`}>
            <Blocks size={18} />
            <span>Plugins</span>
          </button>
        </nav>
        {launcherOpen&&<WorkspaceLauncher onClose={()=>setLauncherOpen(false)} onNavigate={(view,courseId)=>{if(courseId){setSelectedCourseId(courseId);setSelectedCourseTab('overview');}setActiveView(view);}} onOpenNote={openNote} onOpenTask={openTask}/>}
        {youtubeVideoUrl && <div inert aria-hidden="true" ref={ytHolderRef} style={{ position: 'fixed', top: 0, left: -10000, width: 200, height: 200, zIndex: -1, opacity: 0.01, pointerEvents: 'none', contain: 'strict' }} />}
        {ytFallbackSrc && (
          <iframe tabIndex={-1} aria-hidden="true" inert src={ytFallbackSrc} title="YouTube" allow="autoplay; encrypted-media"
            style={{ position: 'fixed', top: 0, left: -10000, width: 200, height: 200, border: 0, zIndex: -1, opacity: 0.01, pointerEvents: 'none', contain: 'strict' }} />
        )}
        <ReleaseNotice/>
        <UpdateNotice/>
        <RecorderFloatingDock onOpenRecorder={() => {
          sessionStorage.setItem('west_active_tool_plugin', 'plugin_grabadora');
          sessionStorage.setItem('angu_active_tool_plugin', 'plugin_grabadora');
          pluginsStore.setActiveSubTool('plugin_grabadora');
          setActiveView('plugins');
          window.dispatchEvent(new CustomEvent('west:open-plugin-tool', { detail: { id: 'plugin_grabadora' } }));
        }} />
        <UpdateDialog/>
        <MediaDownloadBridge/><WestUsageBridge/><GlobalPlayer sidebarCollapsed={isCollapsed} />
        <TrackArtworkDialog/>
        <QuickReportModal/>
        <ErrorToastMirror addNotification={addNotification}/>
        <HabitReminderHost/><SchedulePeek onConfigure={() => { setSettingsModalOpen(false); openScheduleEditor(setActiveView); }}/>
        <AppCommandsPanel
          onNavigate={view => {
            if (view === 'ajustes') {
              setSettingsModalOpen(true);
              return;
            }
            setSettingsModalOpen(false);
            setActiveView(view);
          }}
          onOpenNote={id => {
            setSettingsModalOpen(false);
            openNote(id);
          }}
          onOpenTask={id => {
            setSettingsModalOpen(false);
            openTask(id);
          }}
        />

        {/* Contenedor global de avisos (react-hot-toast) — ubicado abajo a la derecha para no cubrir widgets ni cabeceras */}
        <Toaster
          position="bottom-right"
          gutter={8}
          containerStyle={{ bottom: 56, right: 20, zIndex: 9995 }}
          toastOptions={{
            duration: 2800,
            style: {
              background: 'var(--bg-surface)',
              color: 'var(--ink, var(--text-primary))',
              border: '1px solid var(--border-default)',
              borderRadius: 11,
              fontSize: 12,
              fontWeight: 500,
              fontFamily: 'var(--font-primary)',
              padding: '10px 14px',
              boxShadow: '0 8px 24px rgba(0,0,0,0.16)',
              maxWidth: 420,
            },
            success: { icon: null, style:{background:'color-mix(in srgb, #10b981 14%, var(--bg-surface))',color:'var(--ink, var(--text-primary))',border:'1px solid color-mix(in srgb, #10b981 36%, var(--border-default))'},iconTheme: { primary: '#10B981', secondary: '#ffffff' } },
            error: { style:{background:'color-mix(in srgb, #ef4444 14%, var(--bg-surface))',color:'var(--ink, var(--text-primary))',border:'1px solid color-mix(in srgb, #ef4444 36%, var(--border-default))'},iconTheme: { primary: '#EF4444', secondary: '#ffffff' } },
          }}
        >
          {t => (
            <ToastBar toast={t}>
              {({ icon, message }) => (
                <>
                  {icon}
                  {message}
                  {t.type === 'error' && (
                    <button
                      type="button"
                      className="west-toast-report-btn"
                      onClick={() => {
                        const msgText = typeof t.message === 'string' ? t.message : '';
                        toast.dismiss(t.id);
                        requestAnimationFrame(() => {
                          void openQuickReport({
                            kind: 'problem',
                            errorMessage: msgText || 'Error reportado desde aviso en pantalla',
                          });
                        });
                      }}
                    >
                      Reportar
                    </button>
                  )}
                </>
              )}
            </ToastBar>
          )}
        </Toaster>
      </main>
      </div>

      {/* Floating Full-Screen Settings Modal (ANGU / Orca IDE Style) — portaled to document.body */}
      {settingsModalOpen && typeof document !== 'undefined' && createPortal(
        <div
          className="angu-settings-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Ajustes"
          onClick={() => setSettingsModalOpen(false)}
        >
          <Suspense fallback={<div style={{ color: '#fff' }}>Cargando Ajustes...</div>}>
            <Ajustes isModal={true} onClose={() => setSettingsModalOpen(false)} />
          </Suspense>
        </div>,
        document.body
      )}

      {importState.active && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'color-mix(in srgb, var(--bg-base) 80%, transparent)',
          backdropFilter: 'blur(12px)',
          WebkitBackdropFilter: 'blur(12px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          animation: 'fadeIn 0.3s ease-out',
        }}>
          <div style={{
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-default)',
            borderRadius: 16,
            padding: '32px 40px',
            width: '100%',
            maxWidth: 460,
            boxShadow: '0 20px 60px color-mix(in srgb, var(--accent) 8%, transparent)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textAlign: 'center',
          }}>
            {/* High-tech rotating gradient loader */}
            <div style={{ position: 'relative', width: 80, height: 80, marginBottom: 24 }}>
              <svg width="80" height="80" viewBox="0 0 80 80">
                <circle cx="40" cy="40" r="34" stroke="var(--border-soft)" strokeWidth="4" fill="none" />
                <circle
                  cx="40"
                  cy="40"
                  r="34"
                  stroke="var(--accent)"
                  strokeWidth="4"
                  strokeDasharray="213"
                  strokeDashoffset={213 - (213 * importState.overallProgress) / 100}
                  strokeLinecap="round"
                  fill="none"
                  transform="rotate(-90 40 40)"
                  style={{ transition: 'stroke-dashoffset 0.3s ease' }}
                />
              </svg>
              <div style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 16,
                fontWeight: 700,
                color: 'var(--text-primary)',
                fontFamily: 'var(--font-mono)'
              }}>
                {importState.overallProgress}%
              </div>
            </div>

            <h3 style={{ fontSize: 18, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 8, letterSpacing: '-0.02em' }}>
              Procesando Biblioteca de Música
            </h3>
            
            <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 20 }}>
              Cargando canción <span style={{ color: 'var(--accent)', fontWeight: 600 }}>{importState.current}</span> de <span style={{ fontWeight: 600 }}>{importState.total}</span>
            </p>

            <div style={{
              width: '100%',
              background: 'var(--bg-elevated)',
              borderRadius: 8,
              padding: 12,
              marginBottom: 20,
              border: '1px solid var(--border-subtle)',
              textAlign: 'left'
            }}>
              <div style={{
                fontSize: 11,
                color: 'var(--text-tertiary)',
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
                marginBottom: 4
              }}>
                Archivo actual
              </div>
              <div style={{
                fontSize: 13,
                fontWeight: 600,
                color: 'var(--text-primary)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                marginBottom: 10
              }}>
                {importState.fileName || 'Preparando archivo...'}
              </div>

              {/* Individual phase checklist */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: importState.phase === 'loading_file' ? 'var(--accent)' : 'var(--text-secondary)' }}>
                  <div style={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    background: importState.phase === 'loading_file' ? 'var(--accent)' : (['extracting_metadata', 'validating_audio', 'saving_to_db', 'finished'].includes(importState.phase) ? 'var(--accent)' : 'transparent'),
                    boxShadow: importState.phase === 'loading_file' ? '0 0 8px var(--accent)' : 'none'
                  }} />
                  <span style={{ textDecoration: (['extracting_metadata', 'validating_audio', 'saving_to_db', 'finished'].includes(importState.phase)) ? 'line-through' : 'none', opacity: (['extracting_metadata', 'validating_audio', 'saving_to_db', 'finished'].includes(importState.phase)) ? 0.5 : 1 }}>
                    Lectura e indexación en disco
                  </span>
                </div>
                
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: importState.phase === 'extracting_metadata' ? 'var(--accent)' : 'var(--text-secondary)' }}>
                  <div style={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    background: importState.phase === 'extracting_metadata' ? 'var(--accent)' : (['validating_audio', 'saving_to_db', 'finished'].includes(importState.phase) ? 'var(--accent)' : 'transparent'),
                    boxShadow: importState.phase === 'extracting_metadata' ? '0 0 8px var(--accent)' : 'none'
                  }} />
                  <span style={{ textDecoration: (['validating_audio', 'saving_to_db', 'finished'].includes(importState.phase)) ? 'line-through' : 'none', opacity: (['validating_audio', 'saving_to_db', 'finished'].includes(importState.phase)) ? 0.5 : 1 }}>
                    Extracción de metadatos ID3 (Título, Artista, Portada)
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: importState.phase === 'validating_audio' ? 'var(--accent)' : 'var(--text-secondary)' }}>
                  <div style={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    background: importState.phase === 'validating_audio' ? 'var(--accent)' : (['saving_to_db', 'finished'].includes(importState.phase) ? 'var(--accent)' : 'transparent'),
                    boxShadow: importState.phase === 'validating_audio' ? '0 0 8px var(--accent)' : 'none'
                  }} />
                  <span style={{ textDecoration: (['saving_to_db', 'finished'].includes(importState.phase)) ? 'line-through' : 'none', opacity: (['saving_to_db', 'finished'].includes(importState.phase)) ? 0.5 : 1 }}>
                    Validación de reproducción y duración de audio
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: importState.phase === 'saving_to_db' ? 'var(--accent)' : (importState.phase === 'finished' ? 'var(--accent)' : 'var(--text-secondary)') }}>
                  <div style={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    background: importState.phase === 'saving_to_db' ? 'var(--accent)' : (importState.phase === 'finished' ? 'var(--accent)' : 'transparent'),
                    boxShadow: importState.phase === 'saving_to_db' ? '0 0 8px var(--accent)' : 'none'
                  }} />
                  <span style={{ textDecoration: importState.phase === 'finished' ? 'line-through' : 'none', opacity: importState.phase === 'finished' ? 0.5 : 1 }}>
                    Guardando en base de datos local
                  </span>
                </div>
              </div>
            </div>

            {/* Horizontal Overall Progress Bar */}
            <div style={{ width: '100%', height: 4, background: 'var(--bg-hover)', borderRadius: 2, overflow: 'hidden' }}>
              <div style={{
                width: `${importState.overallProgress}%`,
                height: '100%',
                background: 'linear-gradient(90deg, var(--accent) 0%, var(--accent-glow) 100%)',
                boxShadow: '0 0 8px var(--accent-glow)',
                transition: 'width 0.3s ease-out'
              }} />
            </div>
            
            <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', marginTop: 8, fontSize: 11, color: 'var(--text-tertiary)' }}>
              <span>Procesando...</span>
              <span>Por favor, no cierres la aplicación</span>
            </div>
          </div>
        </div>
      )}

      <DownloadManager />

      {/* Top-Layer Floating Proyectos / Cursos Window */}
      {showCoursesPopup && typeof document !== 'undefined' && createPortal((() => {
        const snapshotTasks = readState().tasks || [];
        const q = coursesPopupQuery.trim().toLowerCase();
        const filteredCourses = q
          ? courses.filter(c => c && c.name.toLowerCase().includes(q))
          : courses;

        return (
          <div
            className="west-projects-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="Proyectos y Cursos"
            onClick={() => setShowCoursesPopup(false)}
          >
            <div className="west-projects-window" onClick={e => e.stopPropagation()}>
              <div className="west-projects-header">
                <div className="west-projects-title-wrap">
                  <div className="west-projects-title-icon">
                    <GraduationCap size={17} strokeWidth={1.75} />
                  </div>
                  <div>
                    <div className="west-projects-title-row">
                      <h2>Proyectos y Cursos</h2>
                      <span className="west-projects-count">{courses.length}</span>
                    </div>
                    <p>Acceso rápido a tus asignaturas y espacios de estudio</p>
                  </div>
                </div>
                <div className="west-projects-header-actions">
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ height: 31, padding: '0 11px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6 }}
                    onClick={() => {
                      setShowCoursesPopup(false);
                      setActiveView('cursos');
                    }}
                  >
                    <Layers size={13.5} /> Ver tablero
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ height: 31, padding: '0 12px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6 }}
                    onClick={() => {
                      setPopupAddName('');
                      setPopupAddColor('#758bfa');
                      setPopupAddCover(undefined);
                      setShowPopupAddModal(true);
                    }}
                  >
                    <Plus size={14} /> Nueva asignatura
                  </button>
                  <button
                    type="button"
                    className="west-modal-close-btn"
                    onClick={() => setShowCoursesPopup(false)}
                    aria-label="Cerrar ventana"
                    title="Cerrar (Esc)"
                  >
                    <X size={15} />
                  </button>
                </div>
              </div>

              <div className="west-projects-searchbar">
                <Search size={14} />
                <input
                  type="text"
                  className="unstyled-input"
                  value={coursesPopupQuery}
                  onChange={e => setCoursesPopupQuery(e.target.value)}
                  placeholder="Filtrar proyectos o asignaturas..."
                  autoFocus
                />
                {coursesPopupQuery && (
                  <button
                    type="button"
                    className="unstyled-btn west-projects-clear-btn"
                    onClick={() => setCoursesPopupQuery('')}
                    aria-label="Limpiar búsqueda"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>

              <div className="west-projects-body">
                {filteredCourses.length === 0 ? (
                  <div className="west-projects-empty">
                    <GraduationCap size={32} strokeWidth={1.4} />
                    <strong>{courses.length === 0 ? 'Aún no tienes cursos' : 'Sin coincidencias'}</strong>
                    <span>
                      {courses.length === 0
                        ? 'Crea tu primera asignatura para organizar tareas, apuntes y sesiones.'
                        : 'Prueba con otro nombre o crea una nueva asignatura.'}
                    </span>
                    <button
                      type="button"
                      className="btn-primary"
                      style={{ marginTop: 4 }}
                      onClick={() => {
                        setPopupAddName(coursesPopupQuery.trim());
                        setPopupAddColor('#758bfa');
                        setPopupAddCover(undefined);
                        setShowPopupAddModal(true);
                      }}
                    >
                      <Plus size={14} /> Añadir asignatura
                    </button>
                  </div>
                ) : (
                  <div className="west-projects-grid">
                    {filteredCourses.map(course => {
                      const isCourseActive = activeView === 'curso_detalle' && selectedCourseId === course.id;
                      const badgeId = courseBadges[course.id] || 'dot';
                      const BadgeEntry = badgeId !== 'dot' ? COURSE_BADGE_ICONS.find(b => b.id === badgeId) : null;
                      const pendingTasks = snapshotTasks.filter(t => t && t.course === course.name && t.status !== 'completado').length;
                      const coverSrc = course.coverImage || course.coverUrl;
                      const accent = course.color || '#758bfa';

                      return (
                        <button
                          key={course.id}
                          type="button"
                          className={`west-projects-card unstyled-btn ${isCourseActive ? 'is-active' : ''}`}
                          style={{ '--course-accent': accent } as React.CSSProperties}
                          onClick={() => {
                            setSelectedCourseId(course.id);
                            setActiveView('curso_detalle');
                            setShowCoursesPopup(false);
                          }}
                        >
                          <div className="west-projects-card-banner" style={{ background: coverSrc ? undefined : `linear-gradient(135deg, color-mix(in srgb, ${accent} 22%, var(--surface-1)) 0%, var(--surface-1) 100%)` }}>
                            {coverSrc && <img src={coverSrc} alt="" />}
                            <span className="west-projects-card-accent-strip" aria-hidden="true" />
                            {isCourseActive && <span className="west-projects-active-pill">Activo</span>}
                          </div>
                          <div className="west-projects-card-content">
                            <div className="west-projects-card-head">
                              <span className="west-projects-card-badge">
                                {BadgeEntry ? (
                                  <BadgeEntry.Icon size={13.5} strokeWidth={1.8} style={{ color: accent }} />
                                ) : (
                                  <span style={{ width: 9, height: 9, borderRadius: '50%', background: accent, display: 'inline-block' }} />
                                )}
                              </span>
                              <span className="west-projects-card-name">{course.name}</span>
                            </div>
                            <div className="west-projects-card-meta">
                              <span>{pendingTasks} {pendingTasks === 1 ? 'pendiente' : 'pendientes'}</span>
                              <span>·</span>
                              <span>{Math.round(course.hoursStudied || 0)}h</span>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })(), document.body)}

      {/* Top-Layer Nueva Asignatura Modal */}
      {showPopupAddModal && typeof document !== 'undefined' && createPortal(
        <div
          className="west-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Nueva Asignatura"
          onClick={() => setShowPopupAddModal(false)}
        >
          <div className="west-modal-dialog" onClick={e => e.stopPropagation()}>
            <div className="west-modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span className="west-modal-icon">
                  <GraduationCap size={17} style={{ color: popupAddColor || 'var(--accent)' }} />
                </span>
                <div>
                  <h3>Nueva Asignatura</h3>
                  <p>Crea un proyecto o curso con su color e imagen</p>
                </div>
              </div>
              <button
                type="button"
                className="west-modal-close-btn"
                onClick={() => setShowPopupAddModal(false)}
                aria-label="Cerrar"
                title="Cerrar (Esc)"
              >
                <X size={15} />
              </button>
            </div>

            <div className="west-modal-body">
              <div>
                <label className="west-field-label">Nombre</label>
                <input
                  value={popupAddName}
                  onChange={e => setPopupAddName(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') { e.preventDefault(); void createPopupCourse(); }
                  }}
                  className="input-base"
                  style={{ width: '100%', height: 42, fontSize: 13.5, padding: '0 13px', boxSizing: 'border-box' }}
                  placeholder="Ej: Cálculo, Arquitectura, Biología..."
                  autoFocus
                />
              </div>

              <ClassroomCoursePicker value={popupClassroom} onChange={(id, name) => {
                setPopupClassroom(id);
                if (name && !popupAddName.trim()) setPopupAddName(name);
              }} />

              <div>
                <label className="west-field-label">Color identificador</label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {['#E11D48','#3B82F6','#10B981','#F59E0B','#8B5CF6','#EC4899',
                    '#06B6D4','#84CC16','#F97316','#6366F1','#14B8A6','#D946EF',
                    '#0EA5E9','#22C55E','#EAB308','#A855F7','#758bfa','#6B7280'
                  ].map(c => {
                    const sel = popupAddColor === c;
                    return (
                      <button
                        key={c}
                        type="button"
                        className="color-swatch-btn"
                        onClick={() => setPopupAddColor(c)}
                        title={c}
                        style={{
                          width: 24, height: 24, borderRadius: '50%',
                          border: `2px solid ${sel ? 'var(--canvas)' : 'transparent'}`,
                          background: c, cursor: 'pointer',
                          outline: sel ? `2px solid ${c}` : 'none',
                          outlineOffset: 1, transition: 'transform 140ms ' + EASE_POPUP,
                          transform: sel ? 'scale(1.1)' : 'scale(1)',
                        }}
                      />
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="west-field-label">Banner (opcional)</label>
                {popupAddCover ? (
                  <div style={{
                    position: 'relative', width: '100%', aspectRatio: '16/6',
                    borderRadius: 10, overflow: 'hidden',
                    border: '1px solid var(--line)'
                  }}>
                    <img src={popupAddCover} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    <button
                      type="button"
                      onClick={() => setPopupAddCover(undefined)}
                      style={{
                        position: 'absolute', top: 8, right: 8,
                        width: 26, height: 26, borderRadius: '50%',
                        background: 'rgba(239,68,68,0.92)', border: 'none',
                        color: '#fff', cursor: 'pointer',
                        display: 'flex', alignItems: 'center', justifyContent: 'center'
                      }}
                    >
                      <X size={13} />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="west-upload-banner-btn"
                    onClick={() => fileInputRefPopup.current?.click()}
                  >
                    <ImageIcon size={18} style={{ color: popupAddColor || 'var(--accent)' }} />
                    <span>Subir imagen de banner</span>
                  </button>
                )}
                <input
                  type="file"
                  ref={fileInputRefPopup}
                  style={{ display: 'none' }}
                  accept="image/*"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = (event) => { setPopupAddCover(event.target?.result as string); toast.success('Imagen cargada'); };
                    reader.readAsDataURL(file);
                  }}
                />
              </div>

              <div className="west-modal-footer">
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ height: 38, padding: '0 16px' }}
                  onClick={() => setShowPopupAddModal(false)}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={!popupAddName.trim() || creatingCourse}
                  style={{ height: 38, padding: '0 18px' }}
                  onClick={() => void createPopupCourse()}
                >
                  {creatingCourse ? 'Creando asignatura…' : 'Crear Asignatura'}
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* PiP Video Player */}

      {/* Menú contextual global de imágenes (copiar/descargar) */}
      <ImageContextMenu />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <AppContent />
      </AppProvider>
    </ErrorBoundary>
  );
}
