import { isLocalAudioSource, setAudioSoundProfile } from '../lib/audioAnalyser';
import {
  getPerformanceTier,
  setPerformanceMode,
  type PerformanceMode,
} from '../lib/performanceProfile';
import {
  syncAudioPreferencesCache,
  type AudioSoundPreset,
  type CanvasVideoQuality,
  type StreamAudioQuality,
} from '../lib/audioQualityState';
import {visitMusic,type MusicTraversal,type MusicTravel} from '../lib/musicTraversal';
import { cleanMusicDisplayText } from '../lib/textSanitize';
import {lazyJsonSnapshot} from '../lib/lazySnapshot';
import {brunoLibrarySeparation,BRUNO_SEPARATION_KEY} from '../lib/brunoLibrarySeparation';
import {sameTaskPresentation} from '../lib/viewSnapshots';
import { habitMetrics, normalizeWaterHabit, recordMetricAmount, type HabitMetric } from '../lib/habitMetrics';
import {ViewActivity} from '../lib/viewActivity';
import type {SavedMusicArtist} from '../lib/artistIdentity';
import {savedArtistMatches} from '../lib/artistIdentity';
import {readQueueIntent,rememberQueueSource,resumeLibraryQueue} from '../lib/queueResume';
import {prepareTaskSteps,appendTaskStep,taskMinutes} from '../lib/taskStudyPlan';
import {isLibraryTrack,libraryRadioOrder,nextMusicSelection,radioTracks,recordRecentMusicPlay,removeRecentMusicPlays,sequentialContextOrder,sequentialUnseenOrder,MUSIC_REPEAT_MODES,type MusicRepeatMode} from '../lib/musicRadio';
import {useNetworkOnline} from '../lib/networkState';
import {canPlayOffline,canPlayTrack} from '../lib/musicAvailability';
import { findMissingFiles, mergedDuplicate, replaceTrackIds, type DuplicateGroup, type MissingFiles } from '../lib/musicUpkeep';
import { spotifyTrackLink } from '../lib/mediaSource';
import { openUrl } from '@tauri-apps/plugin-opener';
import {seconds as studySeconds} from '../lib/studyAnalytics';
import {reorderNoteSubset} from '../lib/noteOrder';
import { remainingToDeadline } from '../lib/timerSchedule';
import { playStudyAlarm } from '../lib/studyAlarm';
import { taskLinkUnavailable, sessionLinkUnavailable } from '../lib/linkEligibility';
import { snapshotScore, isStateSnapshot } from '../lib/stateSnapshot';
import { normalizeTimerLink, changeTimerLink, linkedStudyTitle } from '../lib/timerLink';
import React, { createContext, useContext, useState, useEffect, useLayoutEffect, useCallback, useRef, useMemo, useSyncExternalStore, ReactNode, Dispatch, SetStateAction } from 'react';
import {createSelectionStore} from '../lib/selectionStore';
import {PlaybackRecovery} from '../lib/playbackRecovery';
import { emit as nativeEmit, listen as nativeListen } from '@tauri-apps/api/event';
import { convertFileSrc, invoke, isTauri } from '@tauri-apps/api/core';
import { musicConnection } from '../lib/musicNetwork';
import { copyFile, mkdir, exists, readFile, writeFile, readDir, BaseDirectory } from '@tauri-apps/plugin-fs';
import { get, set, del } from 'idb-keyval';
import { extractAudioMetadata } from '../lib/audioMetadata';
import { format, parseISO, subDays, addDays } from 'date-fns';
import { appDataDir, appCacheDir, join, extname } from '@tauri-apps/api/path';
import { saveAllTracks, loadAllTracks, copyAudioToStorage, removeAudioFromStorage, clearAllAudioFiles, exportMusicLibrary as exportMusicToDir, importMusicLibrary as importMusicFromDir, saveTrackMetadata, getAllTracksMetadata, deleteTrackMetadata, clearAllTracksMetadata, addTrackFileToDB, getTrackFileFromDB, deleteTrackFileFromDB, clearAllTrackFiles, storeTrackFileInDB, buildAudioFileName, toDisplayName, renameAudioInStorage, getMusicDir, loadDeletedTrackIds, readLocalDeletedTrackIds, recordDeletedTrackIds, unmarkDeletedTrackIds, removeTracksFromLegacyAllTracks } from '../lib/musicDb';
import { musicDownloadPath } from '../lib/musicDownloadPath';
import { extractPlaylistId, extractYouTubeId, generalYtControl } from '../lib/ytEngine';
import { normalizeEditorHtml } from '../lib/editorHtml';
import { readNewestMirroredState, writeMirroredState } from '../lib/persistentMirror';
import { loadSavedArtists, loadSavedArtistsSync, persistSavedArtists } from '../lib/savedArtists';
import { loadPlanner, savePlanner } from '../lib/plannerStore';
import { dedupeAppTasks, dedupePlannerEvents, normalizeSyncText, taskFingerprint } from '../lib/google/syncDedupe';
import {
  audioFileStem,
  cleanArtistName,
  cleanMetadataTitle,
  enrichTrackMetadata,
  isJunkUploaderArtist,
  isOfficialSquareCoverUrl,
  isUnknownArtist,
  resolveOfficialArtwork,
  splitArtistTitle,
  titleFromAudioFilename,
} from '../lib/trackMetadataEnrich';

// Browser preview has no native event bridge. Desktop keeps its real implementation.
const emit: typeof nativeEmit = (event, payload) => isTauri() ? nativeEmit(event, payload) : Promise.resolve();
const listen: typeof nativeListen = (event, handler, options) => isTauri() ? nativeListen(event, handler, options) : Promise.resolve(() => {});

const audioHost=globalThis as typeof globalThis & {__aphekaAudio?:HTMLAudioElement;__westRemoteAudio?:HTMLAudioElement};
if(!audioHost.__aphekaAudio){audioHost.__aphekaAudio=new Audio();audioHost.__aphekaAudio.volume=.7;}
const localMusicAudio=audioHost.__aphekaAudio;
const remoteMusicAudio=audioHost.__westRemoteAudio??=new Audio();
const musicAudioElements=[localMusicAudio,remoteMusicAudio];
export let globalAudio=localMusicAudio;

// A Web Audio source owns its media element permanently and silences cross-origin media without CORS.
export function selectGlobalAudioSource(src:string){
  const next=isLocalAudioSource(src)?localMusicAudio:remoteMusicAudio;
  if(next!==globalAudio){
    const previous=globalAudio;
    globalAudio=next;
    next.volume=previous.volume;
    previous.pause();
    previous.removeAttribute('src');
    previous.load();
  }
  return next;
}

// Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â
//  CORE TYPES
// Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â

export interface ImportState {
  active: boolean;
  current: number;
  total: number;
  fileName: string;
  phase: 'loading_file' | 'extracting_metadata' | 'validating_audio' | 'saving_to_db' | 'finished';
  phaseProgress: number;
  overallProgress: number;
}

export interface SubTask {
  id: string;
  title: string;
  done: boolean;
  estimatedMinutes?: number;
}

export interface TaskFile {
  id: string;
  name: string;
  path: string;
  type: string; // 'pdf' | 'image' | 'doc' | 'other' | 'video' | 'link'
  materialType?: string; // 'resource' | 'formula' | 'concept' | 'key-data' | 'meaning' | 'quiz' | 'procedure'
  size?: number;
  thumbnailUrl?: string;
}

export interface Task {
  id: string;
  sourceNoteId?: string;
  title: string;
  course: string;
  courseColor: string;
  status: 'inicio' | 'progreso' | 'completado';
  priority: 'high' | 'medium' | 'low' | 'none';
  urgent: boolean;
  important: boolean;
  dueDate?: string;
  createdAt: string;
  completedAt?: string;
  estimatedMinutes?: number;
  subtasks: SubTask[];
  files: TaskFile[];
  notes: string;       // rich text / description
  apuntes: string;     // local inline notes (task detail panel)
  studyTime: number;   // seconds studied on this task
  sortOrder?: number;
  googleTaskId?: string; // mapeo a Google Tasks (sync bidireccional)
}

export interface NoteAttachment {
  id: string;
  name: string;
  type: 'image' | 'video' | 'pdf' | 'audio' | 'file';
  dataUrl: string;
  size: number;
}

export interface Note {
  noteType?: 'note' | 'idea' | 'reference' | 'journal';
  journalDate?: string;
  id: string;
  title: string;
  subtitle?: string;
  content: string;     // HTML rich text content
  course: string;
  courseColor: string;
  folderId?: string;
  createdAt: string;
  updatedAt: string;
  isPinned: boolean;
  isCoursePrivate?: boolean; // New field for private course notes
  tags?: string[];
  priority?: 'high' | 'medium' | 'low';
  coverImage?: string;
  coverColor?: string;
  coverBanner?: string;
  pageEmoji?: string;
  sortOrder?: number;
  attachments?: NoteAttachment[];
  deletedAt?: string;
}

export interface NoteFolder {
  id: string;
  name: string;
  color: string;
  courseId?: string;    // auto-created from course
  isManual: boolean;
  description?: string;
  sortOrder?: number;
}

export interface Habit {
  metricKind?: 'water'|'exercise';
  dailyGoal?: number;
  amountOn?: Record<string,number>;
  id: string;
  name: string;
  completedOn: string[]; // Array of 'YYYY-MM-DD' date strings
  isArchived?: boolean;
  order?: number;
}

export interface SubjectGroup {
  id: string;
  name: string;
  image?: string;
  createdAt: number;
}

export interface SubjectMaterial {
  id: string;
  type: 'concept' | 'key-data' | 'formula' | 'meaning' | 'quiz' | 'procedure' | 'resource';
  createdAt: number;
  columnIndex: number;
  name?: string;       // resource/formula name
  title?: string;      // concept/key-data/procedure title
  content?: string;    // concept/key-data/procedure content
  word?: string;       // meaning word
  meaning?: string;    // meaning definition
  question?: string;   // quiz question
  answer?: string;     // quiz answer
  description?: string;// procedure description
  clarification?: string;// formula clarification
  image?: string;      // supportive base64 image (formula, procedure)
  dataUrl?: string;    // resource file data URL (base64)
  fileType?: string;   // resource mime type
  tagIds?: string[];   // topic tag references (topicTagDefs)
  groupName?: string;
  generalOnly?: boolean;
  topicOnly?: boolean;
  color?: string;
  toolMode?: string;   // study tool that created this material (specialized editing)
}

export interface TopicFlashcard {
  groupName?: string;
  id: string;
  question: string;
  answer: string;
  difficulty: 'facil' | 'bueno' | 'dificil';
  lastReviewed: number;
  nextReview: number;
  tagIds?: string[];   // topic tag references (topicTagDefs)
}

export interface TopicRecording {
  id: string;
  name: string;
  dataUrl: string;
  duration: number;
  createdAt: number;
  tagIds?: string[];   // topic tag references (topicTagDefs)
}

export interface SubjectTopic {
  id: string;
  title: string;
  status: 'pending' | 'studying' | 'done';
  createdAt: number;
  reviewLevel: number; // 0 to 10 (speedometer scale, migrated from 0â€“5)
  nextReview: number;  // timestamp
  groupId?: string;    // linked SubjectGroup id
  toolGroups?: string[];
  materials: SubjectMaterial[];
  flashcards?: TopicFlashcard[];
  recordings?: TopicRecording[];
}

export interface Course {
  id: string;
  name: string;
  color: string;
  progress: number;
  totalTasks: number;
  completedTasks: number;
  hoursStudied: number;
  coverImage?: string;  // base64 or blob url
  coverUrl?: string;
  coverOriginal?: string;
  coverCrop?: {zoom:number;x:number;y:number};
  sortOrder: number;
  anchoredImages?: { id: string; name: string; url: string; date: string; tag: string }[];
  resources?: { id: string; title: string; url: string; type: string; date: string }[];
  flashcards?: { id: string; question: string; answer: string; difficulty: 'facil' | 'bueno' | 'dificil'; lastReviewed: string; nextReview: string }[];
  description?: string;
  level?: string;
  credits?: string;
  teacher?: string;
  teacherName?: string;
  room?: string;
  code?: string;
  googleDriveFolderId?: string;
  googleClassroomId?: string;
  topics?: string[];
  groups?: SubjectGroup[];
  studyTopics?: SubjectTopic[];
  topicTagDefs?: { id: string; name: string; color: string }[];
}

export interface ScheduleEvent {
  id: string;
  title: string;
  description: string;
  date: string;        // ISO date
  startTime: string;
  endTime: string;
  allDay: boolean;
  course?: string;
  color: string;
  tags: string[];
  files: TaskFile[];
  recurring?: 'none' | 'daily' | 'weekly' | 'monthly';
  googleEventId?: string; // mapeo a Google Calendar (sync bidireccional)
}

// Puente entre el Planificador (store localStorage propio) y la sincronización
// con Google Calendar. Los eventos del planificador se registran aquí para
// participar en el sync bidireccional sin abandonar su store local.
export interface PlanEventBridge {
  id: string;
  title: string;
  description: string;
  date: string;        // ISO date
  startTime: string;
  endTime: string;
  allDay?: boolean;
  color: string;
  googleEventId?: string;
}

export interface Track {
  coverSource?: 'manual' | 'spotify';
  genre?: string;
  librarySaved?: boolean; // false for previews and artist collections not explicitly saved to the library
  artistCollectionIds?: string[];
  catalogPlayCount?: number;
  localAudioPath?: string;
  catalogId?: string;
  artistCatalogIds?: string[];
  lyricsOffsetSeconds?: number;
  lyricsHidden?: boolean;
  id: string;
  title: string;
  artist: string;
  collaborators?: string[];
  duration: number;   // seconds
  source: 'local' | 'youtube' | 'spotify' | 'audius';
  url?: string;       // file path or youtube url
  coverImage?: string;
  coverUrl?: string;
  isFavorite: boolean;
  listenedTime: number; // seconds
  filePath?: string;  // ruta original de donde se importó (referencia/dedup)
  audioFile?: string; // nombre del archivo dentro de la carpeta de música propia
}

function trackCoverPriority(track: Partial<Track>) {
  if (!track.coverImage && !track.coverUrl) return 0;
  if (track.coverSource === 'manual' || track.coverImage) return 3;
  if (track.coverSource === 'spotify' || /^https:\/\/(?:i\.scdn\.co|[^/]+\.spotifycdn\.com)\//i.test(track.coverUrl || '')) return 2;
  return 1;
}

function mergeTrackPatch(track: Track, patch: Partial<Track>): Track {
  const priority = trackCoverPriority(track);
  const next = { ...track, ...patch };
  if (patch.coverSource !== 'manual' && priority >= 2) {
    next.coverImage = track.coverImage;
    next.coverUrl = track.coverUrl;
    next.coverSource = track.coverSource;
  }
  return next;
}

type MusicNames = Pick<Track, 'title' | 'artist' | 'coverImage' | 'coverUrl' | 'coverSource' | 'artistCatalogIds'>;
/** What Normalizar changed in one song, so it can be shown and taken back. */
export type MusicNameChange = { id: string; before: MusicNames; after: MusicNames };
export type NormalizeMusicOptions = {
  onlyMissing?: boolean;
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
};
const musicNames = ({ title, artist, coverImage, coverUrl, coverSource, artistCatalogIds }: Track): MusicNames =>
  ({ title, artist, coverImage, coverUrl, coverSource, artistCatalogIds });

export interface Playlist {
  id: string;
  name: string;
  coverImage?: string;
  trackIds: string[];
  createdAt: number;
  isPublic?: boolean;
}

export interface DownloadItem {
  format?: 'mp3'|'m4a'|'mp4';
  videoQuality?: '720'|'1080'|'best';
  id: string;
  title: string;
  artist: string;
  url: string;
  type: 'video' | 'playlist' | 'search';
  progress: number;
  status: 'queued' | 'downloading' | 'completed' | 'error' | 'cancelled';
  totalItems: number;
  completedItems: number;
  outputFile?: string;
  thumbnail?: string;
  duration?: number;
  errorMessage?: string;
  outputPath?: string;
  subfolder?: string;
  /** Part of a collection kept without connection: its name is already clean. */
  offline?: boolean;
}

export interface StudySession {
  id: string;
  type: 'pomodoro' | 'chrono' | 'break';
  startedAt: string;
  endedAt?: string;
  duration: number;    // seconds
  title?: string;      // free-study label (lo que estudiaste)
  taskId?: string;
  subtaskId?: string;
  taskTitle?: string;
  plannedSessionId?: string; // linked planned session (Cursos cronograma)
  courseId?: string;
  pauseCount: number;  // for concentration calc
  pauseDuration: number; // seconds
  perception?: number;  // 1-10 self-rating after session
  volmeter?: number;    // 1-20 self-rating
  evaluatedAt?: string; // ISO date when evaluated
  isDistraction?: boolean;
  subjects?: string[];  // course IDs studied during session
  mode?: 'rendimiento' | 'tiempo';
  discomfort?: number;  // 0-10 self-rated distraction
}

export interface DailyPerformance {
  date: string;           // YYYY-MM-DD
  score: number;          // 0-20 composite
  grade: 'C' | 'B' | 'A' | 'AD';
  totalMinutes: number;
  sessionCount: number;
}

export interface PlannedSession {
  taskId?: string;
  id: string;
  courseId: string;
  date: string;           // YYYY-MM-DD
  title: string;
  startTime?: string;     // HH:MM
  groupId?: string;
  topicId?: string;
  durationMinutes: number;
  type: string;   // 'estudio' | 'repaso' | 'ejercicio' | 'lectura' | 'otro' | custom
  completed: boolean;
  intensity?: number;   // expectativa 1-10 de la sesión
  sortOrder?: number;   // orden manual del usuario en el cronograma (persistente)
  repeat?: 'none' | 'daily' | 'weekly' | 'custom_days';
  repeatDays?: number[];  // 0=Mon..6=Sun si custom_days
  repeatUntil?: string;   // límite de repetición (YYYY-MM-DD)
  exceptions?: string[];  // fechas excluidas (editadas como "solo esta sesión")
  createdAt: string;
}

export interface Settings {
  // ...existing fields
  chronoGoal: number; // seconds, default 25 * 60
  theme: 'claro' | 'oscuro' | 'sistema' | 'vibrante' | 'pastel' | 'retro';
  reduceMotion?: 'system' | 'on' | 'off';
  performanceMode?: PerformanceMode;
  updateChannel?: 'stable' | 'beta';
  autoUpdateCheck?: boolean;
  navigationMode?: 'auto' | 'pinned';
  navigationCollapsed?: boolean;
  appearanceMode?: 'colors' | 'image';
  autoWallpaperTheme?: boolean;
  paletteImageKey?: string;
  desktopBarAutoHide?: boolean;
  accentColor: string;
  userName: string;
  backgroundImage?: string;
  backgroundImagePath?: string;
  backgroundVideoPath?: string;
  backgroundMotion?: 'off' | 'smart';
  uiOpacity?: number;
  backgroundBrightness?: number; // 50-200, default 100
  backgroundBlur?: number;       // 0-20, default 0 (backdrop blur on panels)
  backgroundOverlay?: number;    // 0-100, default 0 (dark overlay opacity)
  backgroundSize?: 'cover' | 'contain' | 'fill' | 'tile';
  profilePhoto?: string;  // base64
  notifications: boolean;
  soundEffects: boolean;
  event_pomodoro?: boolean;
  event_break?: boolean;
  event_task?: boolean;
  dailyGoal: number;        // minutes
  pomodoroTime: number;     // seconds
  pomodoroEndAt?: number; // Absolute end time, consumed when a new focus session starts.
  shortBreakTime: number;   // seconds
  longBreakTime: number;    // seconds
  pomodoroGoal: number;     // sessions before long break
  fontFamily: string;
  heatmapStartDate?: string;
  timerFocusColor?: string;
  timerBreakColor?: string;
  timerLongBreakColor?: string;
  timerChronoColor?: string;
  floatingBgColor: string;
  floatingClockType: 'led' | 'digital';
  studyClockStyle?: 'circular' | 'wall' | 'minimal' | 'led';
  floatingClockStyle?: 'circular' | 'wall' | 'minimal' | 'led';
  estudioMiniChart?: 'bars' | 'line' | 'heatmap';
  floatingShowAnimation: boolean;
  floatingBgMode: 'app' | 'custom';
  floatingFont: string;
  floatingHideInFocus: boolean;
  floatingAnimationType: string;
  dailyGoalHistory?: Record<string, number>;
  initialDailyGoal?: number;
  selectedThemePreset?: string | null;
  secondaryColor?: string;
  surfaceColor?: string;
  playerBarEnabled?: boolean;
  playerBarCharacterSource?: 'url' | 'draw';
  playerBarCharacterUrl?: string;
  playerBarCharacterDraw?: string;
  playerBarFrameSpeeds?: string;
  playerBarTrackColor?: string;
  playerBarCharacterSize?: number;
  playerBarBgUrl?: string;
  playerBarTrackImage?: string;
  playerBarTrackSource?: 'url' | 'draw';
  playerBarTrackUrl?: string;
  playerBarTrackDraw?: string;
  playerBarTrackFrameSpeeds?: string;
  // Character styling
  playerBarCharacterBorderColor?: string;
  playerBarCharacterBorderWidth?: number;
  playerBarCharacterShadow?: number;
  playerBarCharacterOffsetY?: number;
  playerBarCharacterBorderRadius?: number;
  // Bar container styling
  playerBarBorderRadius?: number;
  playerBarBorderColor?: string;
  playerBarBorderWidth?: number;
  playerBarHeight?: 'compact' | 'normal' | 'large';
  playerBarBgColor?: string;
  playerBarTrackHeight?: number;
  // 3-color system
  useThreeColors?: boolean;
  coverBgMode?: 'auto' | 'black' | 'gray' | 'theme';
  timeFormat?: '24h' | '12h';
  studyGoals?: Record<string, number>; // day of week -> minutes, e.g. { "monday": 120, "tuesday": 180 }
  // Music settings
  downloadFormat?: 'mp3' | 'm4a' | 'mp4';
  downloadVideoQuality?: '720'|'1080'|'best';
  audioQuality?: string;
  streamAudioQuality?: StreamAudioQuality;
  canvasQuality?: CanvasVideoQuality;
  audioPreset?: AudioSoundPreset;
  audioNormalize?: boolean;
  includeCover?: boolean;
  autoRetryOnError?: boolean;
  musicOffline?: boolean;
  lyricsLookup?: boolean;
  musicDownloadBudgetMB?: number;
  lyricsTextSize?: number;
  lyricsHighlightMode?: 'character' | 'word' | 'phrase';
  // Music Visualizer settings
  musicVisualizer?: {
    enabled: boolean;
    mode: 'orb' | 'waves' | 'particles' | 'radial' | 'bars';
    colorScheme: 'rainbow' | 'fire' | 'ocean' | 'forest' | 'cosmic' | 'monochrome';
    sensitivity: number;
    smoothing: number;
    showBeatPulse: boolean;
    showFrequencyBars: boolean;
    particleCount: number;
    orbComplexity: number;
    showOnCover: boolean;
    showOnLyrics: boolean;
  };
}

export interface AppNotification {
  id: string;
  message: string;
  type: 'success' | 'error' | 'info';
  timestamp: number;
  /** Optional action offered by the notification, such as updating the app. */
  action?: { label: string; kind: 'relaunch' | 'open-url' | 'update'; url?: string; sha256?: string };
}

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
//  APP STATE
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•

interface AppState {
  roundsCompleted: number;
  tasks: Task[];
  habits: Habit[];
  notes: Note[];
  noteFolders: NoteFolder[];
  courses: Course[];
  events: ScheduleEvent[];
  tracks: Track[];
  studySessions: StudySession[];
  settings: Settings;
}

export type ViewId = 'inicio' | 'tareas' | 'apuntes' | 'notas' | 'estudio' | 'cursos' | 'curso_detalle' | 'planificacion' | 'ia' | 'analiticas' | 'chat' | 'ajustes' | 'musica' | 'flujo' | 'canvas' | 'mapas' | 'excalidraw' | 'pizarra' | 'plugins' | 'marketplace';

export interface AppContextType extends AppState {
  persistWorkspace: () => Promise<void>;
  setSessionType: (val: 'pomodoro' | 'chrono') => void;
  addTask: (task: Omit<Task, 'id' | 'createdAt' | 'status' | 'subtasks' | 'files' | 'notes' | 'apuntes' | 'studyTime'> & { notes?: string; apuntes?: string; files?: TaskFile[]; subtasks?: SubTask[] }) => void;
  clearAllTasks: () => void;
  deleteCompletedTasks: () => void;
  deleteOldCompletedTasks: () => void;
  reorderTasks: (taskIds: string[]) => void;
  updateTask: (id: string, updates: Partial<Task>, syncGoogle?: boolean) => void;
  deleteTask: (id: string) => void;
  toggleTaskStatus: (id: string) => void;
  addSubTask: (taskId: string, title: string) => void;
  toggleSubTask: (taskId: string, subId: string) => void;
  deleteSubTask: (taskId: string, subId: string) => void;
  addTaskFile: (taskId: string, file: Omit<TaskFile, 'id'>) => void;
  removeTaskFile: (taskId: string, fileId: string) => void;
  incrementTaskStudyTime: (taskId: string) => void;
  addNote: (note: Omit<Note, 'id' | 'createdAt' | 'updatedAt'>) => string;
  updateNote: (id: string, updates: Partial<Note>) => void;
  updateNoteVisual: (id: string, updates: Partial<Note>) => void;
  deleteNote: (id: string) => void;
  restoreNote: (id: string) => void;
  permanentlyDeleteNote: (id: string) => void;
  addNoteFolder: (folder: Omit<NoteFolder, 'id'>) => void;
  deleteNoteFolder: (id: string) => void;
  reorderFolders: (folderIds: string[]) => void;
  reorderNotes: (noteIds: string[]) => void;
  updateNoteFolder: (id: string, updates: Partial<NoteFolder>) => void;
  duplicateNote: (noteId: string) => string | null;
  flushNoteContent: (noteId: string, content: string, title?: string) => void;
  addCourse: (course: Omit<Course, 'id' | 'sortOrder'>) => string;
  updateCourse: (id: string, updates: Partial<Course>) => void;
  deleteCourse: (id: string) => void;
  reorderCourses: (courseIds: string[]) => void;
  addEvent: (event: Omit<ScheduleEvent, 'id'>) => void;
  updateEvent: (id: string, updates: Partial<ScheduleEvent>) => void;
  deleteEvent: (id: string) => void;
  addHabit: (name: string, options?: Pick<Habit, 'metricKind'|'dailyGoal'>) => void;
  recordHabitMetric: (kind: HabitMetric, date: string, delta: number, habitId?: string, name?: string) => void;
  updateHabit: (id: string, updates: Partial<Habit>) => void;
  deleteHabit: (id: string) => void;
  setHabits: Dispatch<SetStateAction<Habit[]>>;
  addTrack: (track: Omit<Track, 'id'>) => string;
  updateTrack: (id: string, updates: Partial<Track>, skipRename?: boolean) => Promise<void>;
  deleteTrack: (id: string) => Promise<boolean>;
  toggleTrackFavorite: (id: string) => void;
  importLocalTracks: (paths: string[]) => Promise<void>;
  scanFolderForAudio: (folderPath: string) => Promise<Track[]>;
  checkLocalFileExists: (track: Track) => Promise<boolean>;
  findMissingLocalFiles: () => Promise<MissingFiles>;
  removeTracks: (ids: string[]) => Promise<number>;
  importLocalZeroCopy: (paths: string[], isFolder?: boolean) => Promise<number>;
  importFolderAsPlaylist: (folderPath: string) => Promise<{ playlistId: string; name: string; count: number } | null>;
  removeDuplicateTracks: (groups: DuplicateGroup[]) => Promise<number>;
  normalizeMusicFilenames: (options?: NormalizeMusicOptions) => Promise<MusicNameChange[]>;
  restoreMusicNames: (changes: MusicNameChange[]) => Promise<void>;
  setCoverModalTrackId: Dispatch<SetStateAction<string | null>>;
  isAudioLoading: boolean;
  currentTrackId: string | null;
  coverModalTrackId: string | null;
  youtubeVideoUrl: string | null;
  setYoutubeVideoUrl: (url: string | null) => void;
  isPlayingMusic: boolean;
  musicVolume: number;
  musicProgress: number;
  musicDuration: number;
  setMusicDuration: (d: number) => void;
  setMusicProgressRaw: (p: number) => void;
  musicListeningTime: number;
  dailyMusicTime: Record<string, number>;
  weeklyMusicTime: number;
  monthlyMusicTime: number;
  shuffleMode: boolean;
  repeatMode: MusicRepeatMode;
  trackHistory: string[];
  musicTraversal: MusicTraversal;
  playCounts: Record<string, number>;
  musicQueue: string[];
  upNextQueue: string[];
  musicCyclePlayed: string[];
  queueSource: { pool: string[]; name?: string } | null;
  artists: SavedMusicArtist[];
  downloadQueue: DownloadItem[];
  downloadPath: string;
  setDownloadPathCtx: (path: string) => void;
  importState: ImportState;
  playTrack: (id: string, preserveQueue?: boolean, direction?:MusicTravel, automatic?: boolean) => void;
  toggleMusicPlayback: () => void;
  setIsPlayingMusic: (v: boolean | ((prev: boolean) => boolean)) => void;
  setMusicVolume: (volume: number) => void;
  setMusicProgress: (progress: number) => void;
  setShuffleMode: (mode: boolean) => void;
  setRepeatMode: (mode: MusicRepeatMode) => void;
  setMusicQueue: (queue: string[] | ((prev: string[]) => string[])) => void;
  addToUpNext: (id: string) => void;
  removeFromUpNext: (id: string) => void;
  reorderUpNext: (ids: string[]) => void;
  clearUpNext: () => void;
  resetMusicCycle: (initialIds?: string[]) => void;
  setQueueSource: (source: { pool: string[]; name?: string } | null) => void;
  clearCurrentTrack: () => void;
  clearAllMusicData: () => void;
  exportMusicLibrary: (destDir: string) => Promise<number>;
  importMusicLibrary: (srcDir: string) => Promise<number>;
  addArtist: (name: string, profileImage?: string, catalogId?: string, selection?: Pick<SavedMusicArtist, 'catalogSelection' | 'catalogTrackIds' | 'origin'>) => void;
  updateArtist: (id: string, updates: Partial<Pick<SavedMusicArtist,'name'|'profileImage'|'trackIds'|'catalogSelection'|'catalogTrackIds'|'excludedTrackIds'>>) => void;
  deleteArtist: (id: string) => void;
  playlists: Playlist[];
  addPlaylist: (name: string, trackIds: string[], coverImage?: string, isPublic?: boolean) => void;
  updatePlaylist: (id: string, updates: Partial<Playlist> | ((playlist: Playlist) => Partial<Playlist>)) => void;
  deletePlaylist: (id: string) => void;
  sessionTime: number;
  sessionType: 'pomodoro' | 'chrono';
  weeklyStudyTime: Record<string, number>;
  dailyStudyTime: number;
  pomodoroSessions: number;
  activeTaskId: string | null;
  activeSubtaskId: string | null;
  activePlannedSessionId: string | null;
  setActivePlannedSessionId: (id: string | null) => void;
  linkPlannedSessionToTimer: (id: string) => void;
  unlinkPlannedSessionFromTimer: () => void;
  timerLocked: boolean;
  isTimerActive: boolean;
  isRest: boolean;
  showCompletion: boolean;
  showRestPrompt: boolean;
  setShowRestPrompt: Dispatch<SetStateAction<boolean>>;
  handlePomodoroBannerClick: () => void;
  accumulatedPauseTime: number;
  pauseStartTime: number | null;
  distractionCount: number;
  focusPomodoroTime: number;
  focusChronoTime: number;
  breakTime: number;
  dailyBreakTime: Record<string, number>;
  dailyFocusPomodoro: Record<string, number>;
  dailyFocusChrono: Record<string, number>;
  plannedSessions: PlannedSession[];
  addStudySession: (session: Omit<StudySession, 'id'>) => string | null;
  updateStudySession: (id: string, updates: Partial<StudySession>) => void;
  deleteStudySession: (id: string) => void;
  addPlannedSession: (session: Omit<PlannedSession, 'id' | 'createdAt'>) => void;
  updatePlannedSession: (id: string, updates: Partial<PlannedSession>) => void;
  deletePlannedSession: (id: string) => void;
  reorderPlannedSessions: (orderedIds: string[]) => void;
  incrementSessionTime: () => void;
  incrementDailyStudyTime: () => void;
  incrementPomodoroSessions: () => void;
  resetPomodoroSessions: () => void;
  setActiveTaskId: (taskId: string | null) => void;
  linkTaskToTimer: (taskId: string, subtaskId?: string) => void;
  startSubtaskStudy: (taskId: string, subtaskId: string) => boolean;
  unlinkTaskFromTimer: () => void;
  toggleTimer: () => void;
  resetTimer: () => void;
  setIsTimerActive: Dispatch<SetStateAction<boolean>>;
  setSessionTime: Dispatch<SetStateAction<number>>;
  setDailyStudyTime: Dispatch<SetStateAction<number>>;
  setWeeklyStudyTime: Dispatch<SetStateAction<Record<string, number>>>;
  setTasks: Dispatch<SetStateAction<Task[]>>;
  setPomodoroSessions: Dispatch<SetStateAction<number>>;
  setShowCompletion: Dispatch<SetStateAction<boolean>>;
  setRoundsCompleted: Dispatch<SetStateAction<number>>;
  setIsRest: Dispatch<SetStateAction<boolean>>;
  setAccumulatedPauseTime: Dispatch<SetStateAction<number>>;
  setPauseStartTime: Dispatch<SetStateAction<number | null>>;
  setDistractionCount: Dispatch<SetStateAction<number>>;
  setFocusPomodoroTime: Dispatch<SetStateAction<number>>;
  setFocusChronoTime: Dispatch<SetStateAction<number>>;
  setBreakTime: Dispatch<SetStateAction<number>>;
  setDailyFocusPomodoro: Dispatch<SetStateAction<Record<string, number>>>;
  setDailyFocusChrono: Dispatch<SetStateAction<Record<string, number>>>;
  dailyPerformances: DailyPerformance[];
  setDailyPerformances: Dispatch<SetStateAction<DailyPerformance[]>>;
  addToDownloadQueue: (item: Omit<DownloadItem, 'id' | 'progress' | 'status' | 'completedItems'>) => string;
  updateDownloadProgress: (id: string, progress: number) => void;
  recordDownloadFile: (id: string, path: string) => void;
  updateDownloadStatus: (id: string, status: DownloadItem['status'], errorMessage?: string) => void;
  removeFromDownloadQueue: (id: string) => void;
  clearCompletedDownloads: () => void;
  navigateTo: ViewId | null;
  setNavigateTo: (view: ViewId | null) => void;
  courseDeepLink: { courseId: string; groupId?: string; topicId?: string } | null;
  setCourseDeepLink: (link: { courseId: string; groupId?: string; topicId?: string } | null) => void;
  navigateToCourse: (courseId: string, groupId?: string, topicId?: string) => void;
  hydrated: boolean;
  focusedTaskId: string | null;
  setFocusedTaskId: (id: string | null) => void;
  focusedEventId: string | null;
  setFocusedEventId: (id: string | null) => void;
  updateSettings: (updates: Partial<Settings>) => void;
  googleConnected: boolean;
  calendarSyncEnabled: boolean;
  lastCalendarSync: string | null;
  setGoogleConnected: (v: boolean) => void;
  setCalendarSyncEnabled: (v: boolean) => void;
  setLastCalendarSync: (v: string | null) => void;
  triggerCalendarSync: () => Promise<void>;
  syncCalendarTwoWay: () => Promise<{ created: number; updated: number; pushed: number; deleted: number; errors: number }>;
  importGoogleEvents: () => Promise<number>;
  planEvents: PlanEventBridge[];
  setPlanEvents: Dispatch<SetStateAction<PlanEventBridge[]>>;
  planSyncTick: number;
  planSyncImports: PlanEventBridge[];
  syncPlanEventToGoogle: (ev: PlanEventBridge) => Promise<string | null>;
  deletePlanEventFromGoogle: (googleEventId: string) => Promise<void>;
  triggerTasksSync: () => Promise<void>;
  syncTasksTwoWay: () => Promise<{ created: number; updated: number; pushed: number; deleted: number; errors: number }>;
  importGoogleTasks: () => Promise<number>;
  searchYouTubeMusic: (query: string) => Promise<{ videoId: string; title: string; channel: string; thumbnail: string }[]>;
  searchVideos: (query: string) => Promise<{ videoId: string; title: string; channel: string; thumbnail: string }[]>;
  importClassroomCourses: () => Promise<void>;
  importClassroomAssignments: () => Promise<number>;
  exportNotesToGoogleDoc: () => Promise<string | null>;
  exportStatsToGoogleSheets: () => Promise<string | null>;
  loadGoogleProfile: () => Promise<{ displayName: string; givenName: string; photoUrl: string; email: string } | null>;
  triggerDriveBackup: () => Promise<string | null>;
  searchStudyResources: (topic: string) => Promise<{ title: string; url: string; description: string }[]>;
  createStudyQuiz: (courseName: string, topics: string[]) => Promise<string | null>;
  initFirebaseNotifications: () => Promise<string | null>;
  notifications: AppNotification[];
  addNotification: (message: string, type?: 'success' | 'error' | 'info', action?: AppNotification['action']) => void;
  clearNotifications: () => void;
  removeNotification: (id: string) => void;
  toastMessage: { message: string; type: 'success' | 'error' | 'info' } | null;
}

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
//  DEFAULTS
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•

const defaultCourses: Course[] = [];

const defaultSettings: Settings = {
  chronoGoal: 25 * 60,
  theme: 'oscuro',
  performanceMode: 'auto',
  accentColor: '#E11D48',
  userName: 'MaxCB',
  uiOpacity: 0.85,
  notifications: true,
  soundEffects: true,
  event_pomodoro: true,
  event_break: true,
  event_task: true,
  dailyGoal: 240,
  pomodoroTime: 25 * 60,
  shortBreakTime: 5 * 60,
  longBreakTime: 15 * 60,
  pomodoroGoal: 4,
  fontFamily: 'Geist',
  floatingBgColor: '#020203',
  floatingClockType: 'led',
  studyClockStyle: 'circular',
  floatingClockStyle: 'led',
  estudioMiniChart: 'bars',
  floatingShowAnimation: false,
  floatingBgMode: 'app',
  floatingFont: 'led',
  floatingHideInFocus: false,
  floatingAnimationType: 'plant',
  selectedThemePreset: null,
  secondaryColor: '#3B82F6',
  surfaceColor: '#1a1a22',
  playerBarEnabled: false,
  playerBarCharacterSource: 'url',
  playerBarCharacterUrl: '',
  playerBarCharacterDraw: '',
  playerBarFrameSpeeds: '',
  playerBarTrackColor: '#E11D48',
  playerBarCharacterSize: 40,
  playerBarBgUrl: '',
  playerBarTrackImage: '',
  playerBarTrackSource: 'url',
  playerBarTrackUrl: '',
  playerBarTrackDraw: '',
  playerBarTrackFrameSpeeds: '',
  playerBarCharacterBorderColor: '',
  playerBarCharacterBorderWidth: 0,
  playerBarCharacterShadow: 6,
  playerBarCharacterOffsetY: 0,
  playerBarCharacterBorderRadius: 50,
  playerBarBorderRadius: 12,
  playerBarBorderColor: '',
  playerBarBorderWidth: 0,
  playerBarHeight: 'normal',
  coverBgMode: 'auto',
  playerBarBgColor: '',
  playerBarTrackHeight: 3,
  useThreeColors: false,
  timeFormat: '24h',
  downloadFormat: 'mp3',
  audioQuality: '3',
  streamAudioQuality: 'max',
  canvasQuality: 'max',
  audioPreset: 'flat',
  audioNormalize: false,
  includeCover: true,
  autoRetryOnError: true,
  navigationMode: 'pinned',
  navigationCollapsed: false,
};

const defaultFolders: NoteFolder[] = [];


const STORAGE_KEY = 'owa_studio_data';
const MUSIC_STATS_KEY = 'owa_music_stats';
const MUSIC_TRACKS_KEY = 'owa_music_tracks';

const AppContext = createContext<AppContextType | null>(null);
const AppSliceContext=createContext<ReturnType<typeof createSelectionStore<AppContextType>>|null>(null);
export { AppContext };

export function fmtClock(hhmm: string, format?: '24h' | '12h'): string {
  if (format === '24h' || !format) return hhmm;
  const [h, m] = hhmm.split(':').map(Number);
  if (isNaN(h) || isNaN(m)) return hhmm;
  const period = h >= 12 ? 'pm' : 'am';
  const hour12 = h % 12 || 12;
  return `${hour12}:${String(m).padStart(2, '0')}${period}`;
}

export function fmtTimeRange(start: string, end: string, format?: '24h' | '12h'): string {
  return `${fmtClock(start, format)} — ${fmtClock(end, format)}`;
}

// Repairs legacy data that was double-encoded (UTF-8 bytes read as cp1252),
// e.g. "â€“" back to "–". Only touches strings that actually contain mojibake.
export function fixMojibake(raw: string): string {
  if (!raw.includes('Ã') && !raw.includes('â€')) return raw;
  try {
    const bytes = Uint8Array.from(raw, c => c.charCodeAt(0) & 0xff);
    const fixed = new TextDecoder('utf-8').decode(bytes);
    return fixed.includes('\uFFFD') ? raw : fixed;
  } catch {
    return raw;
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const networkOnline=useNetworkOnline();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [noteFolders, setNoteFolders] = useState<NoteFolder[]>(defaultFolders);
  const [courses, setCourses] = useState<Course[]>(defaultCourses);
  const latestCourses = useRef(courses);
  useEffect(() => { latestCourses.current = courses; }, [courses]);
  const coursesLiveRef=useRef(courses);coursesLiveRef.current=courses;
  const [events, setEvents] = useState<ScheduleEvent[]>([]);
  const [planEvents, setPlanEvents] = useState<PlanEventBridge[]>(() => {
    try {
      const d = JSON.parse(localStorage.getItem('owa_planner_v3') || '{}');
      const raw = (d.events || []) as any[];
      return raw.map(p => ({
        id: p.id, title: p.title || '', description: p.description || '',
        date: p.date, startTime: p.startTime || '', endTime: p.endTime || '',
        allDay: !!p.allDay, color: p.color || 'var(--accent)', googleEventId: p.googleEventId,
      }));
    } catch { return []; }
  });
  const [planSyncTick, setPlanSyncTick] = useState(0);
  const [planSyncImports, setPlanSyncImports] = useState<PlanEventBridge[]>([]);
  const [habits, setHabits] = useState<Habit[]>([]);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [studySessions, setStudySessions] = useState<StudySession[]>([]);
  const [plannedSessions, setPlannedSessions] = useState<PlannedSession[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const musicMetadataLoadedRef=useRef(false);
  const tracksMutationCountRef = useRef(0);
  const collectionsMutationCountRef = useRef(0);
  const artistsMutatedRef = useRef(false);
  const compactTracksForMirror = (list: Track[]) =>
    list.map(t => ({
      ...t,
      coverImage: typeof t.coverImage === 'string' && t.coverImage.length <= 160_000 ? t.coverImage : undefined,
    }));
  const flushTracksMirrorNow = (list: Track[]) => {
    writeMirroredState('tracks_metadata', 'west_tracks_metadata_v1', compactTracksForMirror(list));
  };
  const lastBackupTsRef = useRef(0);
  const lastDiskBackupTsRef = useRef(0);
  const diskWritesRef=useRef<Promise<void>>(Promise.resolve());
  const persistWorkspaceDisk=useCallback((json:string)=>{
    const write=diskWritesRef.current.catch(()=>{}).then(async()=>{
      const path=await join(await appDataDir(),'owa_studio_data.json');
      if(sessionStorage.getItem('owa_restore_pending'))return;
      await writeFile(path,new TextEncoder().encode(json));
    });
    diskWritesRef.current=write;return write;
  },[]);
  const mirrorQuotaWarnedRef = useRef(false);
  const [settings, setSettings] = useState<Settings>(defaultSettings);
  const [sessionTime, setSessionTime] = useState(0);
  const [weeklyStudyTime, setWeeklyStudyTime] = useState<Record<string, number>>({});
  const [dailyStudyTime, setDailyStudyTime] = useState(0);
  const [dailyStudyDate, setDailyStudyDate] = useState('');
  const [pomodoroSessions, setPomodoroSessions] = useState(0);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(() => {
    try {
      const raw = localStorage.getItem('owa_timer_link_v1');
      if (!raw) return null;
      const d = JSON.parse(raw);
      return typeof d.activeTaskId === 'string' && d.activeTaskId ? d.activeTaskId : null;
    } catch { return null; }
  });
  const [activeSubtaskId, setActiveSubtaskId] = useState<string | null>(() => {
    try {return normalizeTimerLink(JSON.parse(localStorage.getItem("owa_timer_link_v1") || "null")).activeSubtaskId || null;} catch {return null;}
  });
  const [activePlannedSessionId, setActivePlannedSessionId] = useState<string | null>(() => {
    try {
      const raw = localStorage.getItem('owa_timer_link_v1');
      if (!raw) return null;
      const d = JSON.parse(raw);
      return normalizeTimerLink(d).activePlannedSessionId;
    } catch { return null; }
  });
  const timerLocked = !!(activeTaskId || activePlannedSessionId);
  const [isTimerActive, setIsTimerActive] = useState(false);
  const [isRest, setIsRest] = useState(false);
  const [sessionType, setSessionType] = useState<'pomodoro' | 'chrono'>('pomodoro');
  const [showCompletion, setShowCompletion] = useState(false);
  const [roundsCompleted, setRoundsCompleted] = useState(0);
  const [showRestPrompt, setShowRestPrompt] = useState(false);

  // Pause tracking and time distribution
  const [accumulatedPauseTime, setAccumulatedPauseTime] = useState(0);
  const [pauseStartTime, setPauseStartTime] = useState<number | null>(null);
  const [distractionCount, setDistractionCount] = useState(0);
  const [focusPomodoroTime, setFocusPomodoroTime] = useState(0);
  const [focusChronoTime, setFocusChronoTime] = useState(0);
  const [breakTime, setBreakTime] = useState(0);
  const [dailyBreakTime, setDailyBreakTime] = useState<Record<string, number>>({});
  const [dailyFocusPomodoro, setDailyFocusPomodoro] = useState<Record<string, number>>({});
  const [dailyFocusChrono, setDailyFocusChrono] = useState<Record<string, number>>({});
  const [dailyPerformances, setDailyPerformances] = useState<DailyPerformance[]>([]);

  const [currentTrackId, setCurrentTrackId] = useState<string | null>(null);
  const [coverModalTrackId, setCoverModalTrackId] = useState<string | null>(null);
  const coverModalTrackIdRef = useRef(coverModalTrackId);
  useEffect(() => { coverModalTrackIdRef.current = coverModalTrackId; }, [coverModalTrackId]);
  const [youtubeVideoUrl, setYoutubeVideoUrl] = useState<string | null>(null);
  const [isPlayingMusic, setIsPlayingMusic] = useState(false);
  useEffect(()=>{if(hydrated)setSettings(previous=>previous.musicOffline===!networkOnline?previous:{...previous,musicOffline:!networkOnline});},[networkOnline,hydrated]);
  const [musicVolume, setMusicVolume] = useState(0.7);
  const [musicProgress, setMusicProgress] = useState(0);
  const [musicDuration, setMusicDuration] = useState(0);
  const [shuffleMode, _setShuffleMode] = useState(true);
  const [repeatMode, _setRepeatMode] = useState<MusicRepeatMode>('none');
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [toastMessage, setToastMessage] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const addNotification = useCallback((message: string, type: 'success' | 'error' | 'info' = 'info', action?: AppNotification['action']) => {
    const id = Date.now().toString();
    setNotifications(prev => [...prev.slice(-49), { id, message, type, timestamp: Date.now(), ...(action ? { action } : {}) }]);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToastMessage({ message, type });
    toastTimerRef.current = setTimeout(() => setToastMessage(null), 3000);
  }, []);
  const removeNotification = useCallback((id: string) => {
    setNotifications(prev => prev.filter(n => n.id !== id));
  }, []);
  const clearNotifications = useCallback(() => setNotifications([]), []);

  // Update notices: the app announces a newer build in the notification panel.
  // The check is local, throttled and never blocks the workspace.
  const updateNotifiedRef = useRef('');
  const updateCheckAtRef = useRef(0);
  const [appVersion, setAppVersion] = useState('');
  useEffect(() => {
    if (!hydrated) return;
    let cancelled = false;
    void (async () => {
      try {
        const {getVersion} = await import('@tauri-apps/api/app');
        const value = await getVersion();
        if (!cancelled) setAppVersion(value);
      } catch { /* the version stays unknown and no notice is shown */ }
    })();
    return () => { cancelled = true; };
  }, [hydrated]);
  useEffect(() => {
    if (!hydrated || !appVersion) return;
    let cancelled = false;
    const run = async (force = false) => {
      if (!force && Date.now() - updateCheckAtRef.current < 5 * 60 * 1000) return;
      updateCheckAtRef.current = Date.now();
      const {checkAppUpdate} = await import('../lib/appUpdate');
      const finding = await checkAppUpdate(appVersion);
      if (cancelled || !finding || updateNotifiedRef.current === finding.version) return;
      updateNotifiedRef.current = finding.version;
      addNotification(finding.message, 'info', finding.action);
    };
    void run(true);
    const timer = setInterval(() => { void run(); }, 6 * 60 * 60 * 1000);
    // Coming back to the window is the moment when a new installer may have run.
    const focus = () => { void run(); };
    window.addEventListener('focus', focus);
    return () => { cancelled = true; clearInterval(timer); window.removeEventListener('focus', focus); };
  }, [hydrated, appVersion, addNotification]);  const [playCounts, setPlayCounts] = useState<Record<string, number>>({});
  const [trackHistory, setTrackHistory] = useState<string[]>([]);
  const [musicTraversal,setMusicTraversal]=useState<MusicTraversal>({back:[],forward:[]});
  const musicTraversalRef=useRef(musicTraversal);
  const [musicCyclePlayed, setMusicCyclePlayed] = useState<string[]>([]);
  const cyclePlayedRef = useRef<Set<string>>(new Set());
  const markTrackPlayedInCycle = useCallback((id: string) => {
    if (!id) return;
    recordRecentMusicPlay(id);
    if (!cyclePlayedRef.current.has(id)) {
      cyclePlayedRef.current.add(id);
      setMusicCyclePlayed(Array.from(cyclePlayedRef.current));
    }
  }, []);
  const resetMusicCycle = useCallback((initialIds: string[] = []) => {
    const next = new Set(initialIds.filter(Boolean));
    cyclePlayedRef.current = next;
    setMusicCyclePlayed(Array.from(next));
  }, []);
  const setShuffleMode = useCallback((mode: boolean) => {
    _setShuffleMode(mode);
    shuffleModeRef.current=mode;
    const source=queueSourceRef.current;
    const offline=playbackSettingsRef.current.musicOffline;
    const selected=radioTracks(tracksRef.current,source?.pool);
    const seen=Array.from(cyclePlayedRef.current);
    if (mode) {
      const radio=libraryRadioOrder(selected,currentTrackIdRef.current,trackHistoryRef.current,playCountsRef.current,offline,Math.random,!!source,seen);
      musicQueueRef.current=radio;setMusicQueue(radio);
    }else{
      const eligibleIds=selected.filter(track=>canPlayTrack(track,offline)).map(track=>track.id);
      const ordered = source
        ? sequentialContextOrder(eligibleIds, currentTrackIdRef.current, repeatModeRef.current === 'all')
        : sequentialUnseenOrder(eligibleIds, currentTrackIdRef.current, seen);
      musicQueueRef.current=ordered;setMusicQueue(ordered);
    }
  }, []);
   const setRepeatMode = useCallback((mode: MusicRepeatMode) => {
    _setRepeatMode(mode);repeatModeRef.current=mode;

  }, []);
  // Shuffle utility (Fisher-Yates)
  const shuffleArray = <T,>(arr: T[]): T[] => {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
   const [trackPlayDurations, setTrackPlayDurations] = useState<Record<string, number>>({});
   const [currentTrackStartTime, setCurrentTrackStartTime] = useState<number | null>(null);
   const [artists, setArtists] = useState<SavedMusicArtist[]>([]);
   const [playlists, setPlaylists] = useState<Playlist[]>([]);

  const [musicQueue, setMusicQueue] = useState<string[]>([]);
  const [upNextQueue, setUpNextQueue] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('west_up_next_queue_v1') || '[]');
      return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : [];
    } catch { return []; }
  });
  const [queueSource, setQueueSource] = useState<{ pool: string[]; name?: string } | null>(null);
  const [isAudioLoading, setIsAudioLoading] = useState(false);
  const [downloadQueue, setDownloadQueue] = useState<DownloadItem[]>([]);
  const [downloadPath, setDownloadPathState] = useState(() => localStorage.getItem('owa_download_path') || '');
  const [importState, setImportState] = useState<ImportState>({
    active: false,
    current: 0,
    total: 0,
    fileName: '',
    phase: 'finished',
    phaseProgress: 100,
    overallProgress: 100,
  });
  const [musicListeningTime, setMusicListeningTime] = useState(0);
  const [musicListeningDate, setMusicListeningDate] = useState(() => format(new Date(), 'yyyy-MM-dd'));
  const [dailyMusicTime, setDailyMusicTime] = useState<Record<string, number>>({});

  const weeklyMusicTime = useMemo(() => {
    const today = new Date();
    const dayOfWeek = today.getDay();
    let total = 0;
    for (let i = 0; i <= dayOfWeek; i++) {
      const dateStr = format(addDays(subDays(today, dayOfWeek), i), 'yyyy-MM-dd');
      total += dailyMusicTime[dateStr] || 0;
    }
    return total;
  }, [dailyMusicTime]);

  const monthlyMusicTime = useMemo(() => {
    const monthKey = format(new Date(), 'yyyy-MM');
    let total = 0;
    for (const [dateStr, seconds] of Object.entries(dailyMusicTime)) {
      if (dateStr.startsWith(monthKey)) {
        total += seconds;
      }
    }
    return total;
  }, [dailyMusicTime]);

  // Reset listening time daily
  useEffect(() => {
    const check = setInterval(() => {
      const now = new Date();
      const today = format(now, 'yyyy-MM-dd');
      if (today !== musicListeningDate) {
        setMusicListeningTime(0);
        setMusicListeningDate(today);
      }
    }, 30000);
    return () => clearInterval(check);
  }, [musicListeningDate]);

  // Batch listening time increments every 5s (flushing on pause/hide/stats request) to avoid 1Hz global context rebuilds
  const pendingMusicSecsRef = useRef(0);
  const flushMusicListeningCounters = useCallback(() => {
    const pending = pendingMusicSecsRef.current;
    if (pending <= 0) return;
    pendingMusicSecsRef.current = 0;
    const today = format(new Date(), 'yyyy-MM-dd');
    setMusicListeningTime(prev => prev + pending);
    setDailyMusicTime(prev => ({ ...prev, [today]: (prev[today] || 0) + pending }));
  }, []);

  useEffect(() => {
    const onStatsFlush = () => flushMusicListeningCounters();
    const onHide = () => {
      if (document.hidden) flushMusicListeningCounters();
    };
    window.addEventListener('west:stats-flush-now', onStatsFlush);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('west:stats-flush-now', onStatsFlush);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [flushMusicListeningCounters]);

  useEffect(() => {
    if (!isPlayingMusic) {
      flushMusicListeningCounters();
      return;
    }
    const interval = setInterval(() => {
      pendingMusicSecsRef.current += 1;
      if (pendingMusicSecsRef.current >= 5) {
        flushMusicListeningCounters();
      }
    }, 1000);
    return () => {
      clearInterval(interval);
      flushMusicListeningCounters();
    };
  }, [isPlayingMusic, flushMusicListeningCounters]);

   const currentTrackIdRef = useRef(currentTrackId);
   const tracksRef = useRef(tracks);
   const playlistsRef = useRef(playlists);
   const artistsRef = useRef(artists);
   const commitSavedArtists = useCallback((next: SavedMusicArtist[]) => {
     artistsMutatedRef.current = true;
     collectionsMutationCountRef.current += 1;
     artistsRef.current = next;
     persistSavedArtists(next);
     setArtists(next);
     if (next.length === 0) {
       writeMirroredState('music_collections', 'west_music_collections_v1', {
         playlists: playlistsRef.current,
         artists: [],
       });
     }
   }, []);
   const shuffleModeRef = useRef(shuffleMode);
   const repeatModeRef = useRef(repeatMode);
   const musicQueueRef = useRef(musicQueue);
   const upNextQueueRef = useRef(upNextQueue);
   const queueSourceRef = useRef(queueSource);
   const playTrackRef = useRef<AppContextType['playTrack']>(() => {});
   const trackHistoryRef = useRef(trackHistory);
   const playCountsRef = useRef(playCounts);
  const musicVolumeRef = useRef(musicVolume);
   const autoPlayRef = useRef(false);
   const activePlaySessionIdRef = useRef<string | null>(null);
   const currentBlobUrlRef = useRef<string | null>(null);
   const loadedTrackIdRef = useRef<string | null>(null);
   const loadingTrackIdRef = useRef<string | null>(null);
   const isPlayingMusicRef = useRef(isPlayingMusic);
   const playbackSettingsRef=useRef(settings);
   useLayoutEffect(()=>{playbackSettingsRef.current=settings;},[settings]);
  const currentTrackStartTimeRef = useRef<number | null>(null);
  const intentionalPauseRef = useRef(false);
  const restoreSeekRef = useRef<number | null>(null);
  // La posicion de la musica cambia cada segundo: se guarda aparte para no
  // reescribir el estado completo en cada tic del reloj.
  const musicProgressRef = useRef(musicProgress);
  const musicDurationRef = useRef(musicDuration);
  useLayoutEffect(() => { musicProgressRef.current = musicProgress; musicDurationRef.current = musicDuration; }, [musicProgress, musicDuration]);
  // Duration known from the previous session: it is kept until the real
  // media reports its own, so the timeline and the native flyout stay
  // coherent right after a restart.
  const restoreDurationRef = useRef<number | null>(null);
  // Any real duration (local metadata or the online player) closes the
  // restored one, so a later track never inherits a stale length.
  const setMusicDurationCb = useCallback((value: number) => {
    if (value > 0) restoreDurationRef.current = null;
    setMusicDuration(value);
  }, []);
  
  useLayoutEffect(() => { currentTrackIdRef.current = currentTrackId; }, [currentTrackId]);
  useEffect(() => { trackHistoryRef.current = trackHistory; }, [trackHistory]);
  useEffect(() => { playCountsRef.current = playCounts; }, [playCounts]);
    useEffect(() => { tracksRef.current = tracks; }, [tracks]);
    const libraryMembership=useMemo(()=>tracks.filter(isLibraryTrack).map(t=>t.id).join('|'),[tracks]);
    const previousLibraryMembershipRef=useRef(new Set<string>());
    useEffect(()=>{
      const library=tracksRef.current.filter(isLibraryTrack).map(t=>t.id);
      const added=library.filter(id=>!previousLibraryMembershipRef.current.has(id));previousLibraryMembershipRef.current=new Set(library);
      const previous=queueSourceRef.current;
      if(!previous||!['Mis canciones','Tu biblioteca'].includes(previous.name||''))return;
      const valid=new Set(library),current=currentTrackIdRef.current;
      const pool=[...new Set([...previous.pool.filter(id=>valid.has(id)||id===current),...library])];
      const additions=added.filter(id=>id!==current);
      const queue=[...new Set([...musicQueueRef.current.filter(id=>valid.has(id)&&id!==current),...additions])];
      const source={...previous,pool};queueSourceRef.current=source;setQueueSource(source);musicQueueRef.current=queue;setMusicQueue(queue);
    },[libraryMembership,settings.musicOffline]);
    useEffect(() => { playlistsRef.current = playlists; }, [playlists]);
    useEffect(() => { musicTraversalRef.current = musicTraversal; }, [musicTraversal]);
    useEffect(() => { shuffleModeRef.current = shuffleMode; }, [shuffleMode]);
   useEffect(() => { repeatModeRef.current = repeatMode; }, [repeatMode]);
    useEffect(() => { musicQueueRef.current = musicQueue; }, [musicQueue]);
    useEffect(() => {
      upNextQueueRef.current = upNextQueue;
      try { localStorage.setItem('west_up_next_queue_v1', JSON.stringify(upNextQueue)); } catch {}
    }, [upNextQueue]);
    const addToUpNext = useCallback((id: string) => {
      if (!id || id === currentTrackIdRef.current) return;
      setUpNextQueue(prev => {
        const next = [...prev.filter(tid => tid !== id), id];
        upNextQueueRef.current = next;
        return next;
      });
    }, []);
    const removeFromUpNext = useCallback((id: string) => {
      setUpNextQueue(prev => {
        const next = prev.filter(tid => tid !== id);
        upNextQueueRef.current = next;
        return next;
      });
    }, []);
    const reorderUpNext = useCallback((ids: string[]) => {
      const clean = [...new Set(ids)];
      upNextQueueRef.current = clean;
      setUpNextQueue(clean);
    }, []);
    const clearUpNext = useCallback(() => {
      upNextQueueRef.current = [];
      setUpNextQueue([]);
    }, []);
    useEffect(() => { queueSourceRef.current = queueSource; }, [queueSource]);
    useEffect(() => { musicVolumeRef.current = musicVolume; }, [musicVolume]);
  useLayoutEffect(() => { isPlayingMusicRef.current = isPlayingMusic; }, [isPlayingMusic]);
  useEffect(() => { currentTrackStartTimeRef.current = currentTrackStartTime; }, [currentTrackStartTime]);
  const resumePlaybackRef = useRef<{ trackId: string; progress: number; duration: number; isPlaying: boolean } | null>(null);
  const resumeSeekFlagRef = useRef(false);
  const resumeStayPausedRef = useRef(false);
  const wasPlayingBeforeHiddenRef = useRef(false);

  // Dev-only: suppress benign Tauri IPC errors that appear during hot-reload
  const consoleFilterRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    const origErr = console.error;
    const origWarn = console.warn;
    const origLog = console.log;
    const FILTER_PATTERNS = [
      "[TAURI] Couldn't find callback id",
      "does not conform to the required format",
      "forbidden path",
      "Updating a style property during rerender",
      "Espejo local omitido",
    ];
    const shouldSuppress = (args: any[]) =>
      typeof args[0] === 'string' && FILTER_PATTERNS.some(p => args[0].includes(p));
    console.error = (...args: any[]) => { if (!shouldSuppress(args)) origErr.apply(console, args); };
    console.warn = (...args: any[]) => { if (!shouldSuppress(args)) origWarn.apply(console, args); };
    console.log = (...args: any[]) => { if (!shouldSuppress(args)) origLog.apply(console, args); };
    consoleFilterRef.current = () => {
      console.error = origErr;
      console.warn = origWarn;
      console.log = origLog;
    };
    return () => { consoleFilterRef.current?.(); };
  }, []);

  // Resume playback after tracks are loaded
  useEffect(() => {
    if (resumePlaybackRef.current && tracks.length > 0) {
      const rp = resumePlaybackRef.current;
      resumePlaybackRef.current = null;
      const track = tracks.find(t => t.id === rp.trackId);
      if (track) {
        resumeSeekFlagRef.current = true;
        restoreSeekRef.current = rp.progress;
        restoreDurationRef.current = rp.duration > 0 ? rp.duration : null;
        resumeStayPausedRef.current = !rp.isPlaying;
        playTrackRef.current(rp.trackId);
      }
    }
  }, [tracks]);

   const [navigateTo, setNavigateTo] = useState<ViewId | null>(null);
  const navigateToRef = useRef<ViewId | null>(null);
  useEffect(() => { navigateToRef.current = navigateTo; }, [navigateTo]);
  const [courseDeepLink, setCourseDeepLink] = useState<{ courseId: string; groupId?: string; topicId?: string } | null>(null);
  const [focusedTaskId, setFocusedTaskId] = useState<string | null>(null);
  const [focusedEventId, setFocusedEventId] = useState<string | null>(null);
  const [googleConnected, setGoogleConnected] = useState(false);
  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;
    void import('../lib/google').then(async google => {
      if (!active) return;
      unsubscribe = google.onAuthChange(setGoogleConnected);
      const connected = await google.restoreSession();
      if (active) setGoogleConnected(connected);
    });
    return () => { active = false; unsubscribe?.(); };
  }, []);
  const [calendarSyncEnabled, setCalendarSyncEnabled] = useState(() => localStorage.getItem('owa_calendar_sync_enabled') === '1');
  const [lastCalendarSync, setLastCalendarSyncState] = useState<string | null>(() => {
    try { return localStorage.getItem('west_last_calendar_sync'); } catch { return null; }
  });
  const setLastCalendarSync = useCallback((v: string | null) => {
    setLastCalendarSyncState(v);
    try {
      if (v) localStorage.setItem('west_last_calendar_sync', v);
      else localStorage.removeItem('west_last_calendar_sync');
    } catch {}
  }, []);

  const setCalendarSyncEnabledPersist = useCallback((v: boolean) => {
    setCalendarSyncEnabled(v);
    localStorage.setItem('owa_calendar_sync_enabled', v ? '1' : '0');
  }, []);

  const lastSavedAtRef = useRef(0);
  const nextSavedAt = useCallback(() => {
    const now = Date.now();
    lastSavedAtRef.current = Math.max(now, lastSavedAtRef.current + 1);
    return lastSavedAtRef.current;
  }, []);

  // Load from IndexedDB / localStorage
  useEffect(() => {
    async function loadData() {
      const withTimeout = <T,>(p: Promise<T>, ms: number, fallback: T): Promise<T> =>
        Promise.race([
          p.catch(() => fallback),
          new Promise<T>(resolve => window.setTimeout(() => resolve(fallback), ms)),
        ]);

      const rewriteLegacyPath = (raw: unknown): any => {
        if (typeof raw !== 'string' || !raw) return raw;
        if (!/com\.owa\.studio|(?:OWA|APHEKA|POHU) Music/i.test(raw)) return raw;
        return raw
          .replace(/([\\/])com\.owa\.studio([\\/])/gi, '$1com.west.studio$2')
          .replace(/([\\/])(OWA Music|APHEKA Music|POHU Music)([\\/])/gi, '$1West Music$3');
      };

      let oldTracks: Track[] | undefined;
      let loadedData: any = null;
      const savedArtistLoad = withTimeout(loadSavedArtists(), 1800, null);
      let stored: string | null | undefined = null;
      let source = '';
      let storageReadFailed = false;
      try {
        const hasRealData = (raw: string | null | undefined): raw is string => {
          if (!raw) return false;
          try {
            const d = JSON.parse(fixMojibake(raw));
            if (!d || typeof d !== 'object') return false;
            return isStateSnapshot(d);
          } catch { return false; }
        };
        let sources: { name: string; read: () => Promise<string | null> }[] = [
          {
            name: 'idb',
            read: async () =>
              withTimeout(
                get(STORAGE_KEY).then(data => (data == null ? null : typeof data === 'string' ? data : JSON.stringify(data))).catch(() => {
                  storageReadFailed = true;
                  return null;
                }),
                2800,
                null
              ),
          },
          { name: 'local', read: async () => { try { return localStorage.getItem(STORAGE_KEY); } catch { return null; } } },
          { name: 'backup', read: async () => { try { return localStorage.getItem('owa_studio_data_backup'); } catch { return null; } } },
        ];
        if (isTauri()) {
          sources.push({
            name: 'disk',
            read: async () =>
              withTimeout(
                (async () => {
                  try {
                    const diskPath = await join(await appDataDir(), 'owa_studio_data.json');
                    const bytes = await readFile(diskPath);
                    return new TextDecoder().decode(bytes);
                  } catch {
                    try {
                      const bytes = await readFile('owa_studio_data.json', { baseDir: BaseDirectory.AppData });
                      return new TextDecoder().decode(bytes);
                    } catch {
                      return null;
                    }
                  }
                })(),
                3500,
                null
              ),
          });
        }
        // Puntuación de frescura: la fecha ISO más reciente de cualquier dato del
        // snapshot. La capa MÁS FRESCA gana: si IDB quedó viejo (cuota excedida en
        // un guardado silencioso) o la app se cerró antes del debounce, las sesiones
        // recientes se restauran desde localStorage/backup/disco en vez de perderse.
        const freshScore = (raw: string): number => {
          try { return snapshotScore(JSON.parse(fixMojibake(raw))); } catch { return 0; }
        };
        const candidates: { name: string; raw: string; score: number }[] = [];
        for (const src of sources) {
          const raw = await src.read();
          if (hasRealData(raw)) {
            const r = raw as string;
            candidates.push({ name: src.name, raw: r, score: freshScore(r) });
          }
        }
        candidates.sort((a, b) => (b.score - a.score) || ((a.name === 'local' ? 0 : 1) - (b.name === 'local' ? 0 : 1)));
        const winner = candidates[0];
        if (!winner && storageReadFailed) {
          console.warn('[West] IndexedDB unavailable during startup; continuing with clean hydrated shell.');
        }
        if (winner) {
          stored = winner.raw;
          source = winner.name;
        }
        if (stored && source !== 'idb') { void withTimeout(set(STORAGE_KEY, stored).catch(() => {}), 2000, undefined); }
        if (stored) {
          const data = JSON.parse(fixMojibake(stored));
          if (typeof data?._savedAt === 'number' && Number.isFinite(data._savedAt)) {
            lastSavedAtRef.current = Math.max(lastSavedAtRef.current, data._savedAt);
          }
          // Rewrite migrated com.owa.studio / OWA Music paths in materials, files, and settings
          if (Array.isArray(data.courses)) {
            const fixMat = (m: any) =>
              m && typeof m === 'object'
                ? { ...m, url: rewriteLegacyPath(m.url), path: rewriteLegacyPath(m.path), localPath: rewriteLegacyPath(m.localPath) }
                : m;
            data.courses = data.courses.map((c: any) =>
              c && typeof c === 'object'
                ? {
                    ...c,
                    coverImage: rewriteLegacyPath(c.coverImage),
                    materials: Array.isArray(c.materials) ? c.materials.map(fixMat) : c.materials,
                    studyTopics: Array.isArray(c.studyTopics)
                      ? c.studyTopics.map((t: any) =>
                          t && typeof t === 'object'
                            ? { ...t, materials: Array.isArray(t.materials) ? t.materials.map(fixMat) : t.materials }
                            : t
                        )
                      : c.studyTopics,
                    groups: Array.isArray(c.groups)
                      ? c.groups.map((g: any) =>
                          g && typeof g === 'object'
                            ? { ...g, materials: Array.isArray(g.materials) ? g.materials.map(fixMat) : g.materials }
                            : g
                        )
                      : c.groups,
                  }
                : c
            );
          }
          if (Array.isArray(data.tasks)) {
            data.tasks = data.tasks.map((t: any) =>
              t && typeof t === 'object' && Array.isArray(t.files)
                ? { ...t, files: t.files.map((f: any) => (f && typeof f === 'object' ? { ...f, url: rewriteLegacyPath(f.url), path: rewriteLegacyPath(f.path) } : f)) }
                : t
            );
          }
          if (Array.isArray(data.events)) {
            data.events = data.events.map((ev: any) =>
              ev && typeof ev === 'object' && Array.isArray(ev.materials)
                ? { ...ev, materials: ev.materials.map((m: any) => (m && typeof m === 'object' ? { ...m, url: rewriteLegacyPath(m.url), path: rewriteLegacyPath(m.path) } : m)) }
                : ev
            );
          }
          if (data.settings && typeof data.settings === 'object') {
            if (typeof data.settings.backgroundImage === 'string') data.settings.backgroundImage = rewriteLegacyPath(data.settings.backgroundImage);
            if (typeof data.settings.scheduleImage === 'string') data.settings.scheduleImage = rewriteLegacyPath(data.settings.scheduleImage);
            if (Array.isArray(data.settings.customWallpapers)) {
              data.settings.customWallpapers = data.settings.customWallpapers.map((w: any) =>
                typeof w === 'string' ? rewriteLegacyPath(w) : w && typeof w === 'object' ? { ...w, url: rewriteLegacyPath(w.url), path: rewriteLegacyPath(w.path) } : w
              );
            }
          }
          loadedData = data;
          oldTracks = data.tracks;
          if (Array.isArray(data.trackHistory) && data.trackHistory.length > 0) {
            setTrackHistory(data.trackHistory);
          } else {
            try {
              const lsRecent = JSON.parse(localStorage.getItem('owa_music_recent_ids_v1') || '[]');
              if (Array.isArray(lsRecent) && lsRecent.length > 0) setTrackHistory(lsRecent.filter((id: unknown) => typeof id === 'string'));
            } catch { /* ignore */ }
          }
          if (data.playCounts) setPlayCounts(data.playCounts);
          if (data.musicQueue) setMusicQueue(data.musicQueue);
          if (Array.isArray(data.musicCyclePlayed)) resetMusicCycle(data.musicCyclePlayed.filter((id:unknown)=>typeof id==='string'));
          if (data.playlists) setPlaylists(data.playlists);
          if (data.shuffleMode !== undefined) _setShuffleMode(data.shuffleMode);
          if (MUSIC_REPEAT_MODES.includes(data.repeatMode)) _setRepeatMode(data.repeatMode);
          // Sanitize: drop corrupt entries (undefined items crash renders with "reading 'id'")
          const cleanArr = (arr: any) => (Array.isArray(arr) ? arr : []).filter((x: any) => x && typeof x === 'object');
          ['tasks', 'notes', 'noteFolders', 'events', 'studySessions', 'plannedSessions'].forEach(k => { if (data[k] !== undefined) data[k] = cleanArr(data[k]); });
          // Backfill: tareas legacy sin arreglos rompen el panel (files/subtasks .length/.map)
          if (data.tasks) data.tasks = (data.tasks as any[]).map((t: any) => ({
            ...t,
            status: t.status || 'inicio',
            subtasks: Array.isArray(t.subtasks) ? t.subtasks.filter((s: any) => s && typeof s === 'object') : [],
            files: Array.isArray(t.files) ? t.files.filter((f: any) => f && typeof f === 'object') : [],
          }));
          if (data.tasks) setTasks(data.tasks);
          if (Array.isArray(data.habits)) setHabits(data.habits.map(normalizeWaterHabit));
          if (data.notes) setNotes(data.notes);
          if (data.noteFolders) setNoteFolders(data.noteFolders);
          if (data.courses) {
            // Sanitize: drop corrupt entries FIRST (null/undefined course entries crash every .find/.map)
            const cleanArray = (arr: any) => (Array.isArray(arr) ? arr : []).filter((x: any) => x && typeof x === 'object');
            const cleanMaterials = (mats: any) => (Array.isArray(mats) ? mats : []).filter((m: any) => m && typeof m === 'object');
            data.courses = cleanArray(data.courses);
            // Migration: topic reviewLevel scale was 0-5, now a 0-10 speedometer
            if (!localStorage.getItem('owa_review_scale_10')) {
              data.courses = data.courses.map((c: any) => ({
                ...c,
                studyTopics: cleanArray(c.studyTopics).map((t: any) => ({ ...t, reviewLevel: Math.min(10, (t.reviewLevel || 0) * 2) })),
              }));
              localStorage.setItem('owa_review_scale_10', '1');
            }
            // Sanitize: drop corrupt entries (undefined topics/groups/materials crash renders)
            data.courses = data.courses.map((c: any) => ({
              ...c,
              studyTopics: cleanArray(c.studyTopics).map((t: any) => ({ ...t, materials: cleanMaterials(t.materials) })),
              groups: cleanArray(c.groups).map((g: any) => ({ ...g, materials: cleanMaterials(g.materials) })),
            }));
            setCourses(data.courses);
          }
          if (data.events) setEvents(data.events);
          if (data.studySessions) {
            // Cura duplicados históricos: mismo origen + solapamiento > 1 min = un solo registro
            const arr = [...(data.studySessions as any[])].filter((s: any) => s && typeof s === 'object' && s.startedAt);
            const kept: any[] = [];
            for (const s of arr.sort((a, b) => new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime())) {
              const flag = s.isDistraction ? 'd' : 'r';
              const st = new Date(s.startedAt).getTime();
              const en = st + (s.duration || 0) * 1000;
              const idx = kept.findIndex(k => {
                if ((k.isDistraction ? 'd' : 'r') !== flag) return false;
                if ((k.type === 'break') !== (s.type === 'break')) return false;
                if ((k.taskId ?? '') !== (s.taskId ?? '')) return false;
                if ((k.plannedSessionId ?? '') !== (s.plannedSessionId ?? '')) return false;
                const ks = new Date(k.startedAt).getTime();
                const ke = ks + (k.duration || 0) * 1000;
                return ks < en - 60000 && st < ke - 60000;
              });
              if (idx >= 0) {
                if ((s.duration || 0) > (kept[idx].duration || 0)) kept[idx] = s;
              } else kept.push(s);
            }
            setStudySessions(kept as any);
          }
          if (data.plannedSessions) setPlannedSessions(data.plannedSessions);
          if (data.settings) {
            // Migration: dailyGoalHistory keys might have been stored in UTC (from old code using toISOString)
            if (data.settings.dailyGoalHistory) {
              const rawHistory = data.settings.dailyGoalHistory as Record<string, number>;
              const fixed: Record<string, number> = {};
              for (const key of Object.keys(rawHistory)) {
                if (/^\d{4}-\d{2}-\d{2}$/.test(key)) {
                  fixed[key] = rawHistory[key];
                } else {
                  // Try to fix: it was stored as ISO date string
                  try {
                    const localDate = format(parseISO(key), 'yyyy-MM-dd');
                    fixed[localDate] = rawHistory[key];
                  } catch {
                    fixed[key] = rawHistory[key];
                  }
                }
              }
              data.settings.dailyGoalHistory = fixed;
            }
            const hydratedSettings = { ...defaultSettings, ...data.settings };
            try {
              if (!localStorage.getItem('west_geist_default_v1')) {
                if (!hydratedSettings.fontFamily || hydratedSettings.fontFamily === 'Manrope') {
                  hydratedSettings.fontFamily = 'Geist';
                }
                localStorage.setItem('west_geist_default_v1', '1');
              }
            } catch { /* ignore */ }
            setSettings(hydratedSettings);
          } else {
            try {
              const mirroredSettings = await withTimeout(
                readNewestMirroredState<Partial<Settings>>('app_settings', 'west_app_settings_v1', 0),
                1800,
                null
              );
              if (mirroredSettings?.data && typeof mirroredSettings.data === 'object') {
                setSettings({ ...defaultSettings, ...mirroredSettings.data });
              }
            } catch { /* ignore */ }
          }
          if (data.sessionTime) setSessionTime(data.sessionTime);
          if (data.sessionType) setSessionType(data.sessionType);
          if (data.isRest) {
            setIsRest(true);
            const savedRestStart = localStorage.getItem('owa_rest_start_time');
            if (savedRestStart) restStartTimeRef.current = Number(savedRestStart);
          }
          if (data.weeklyStudyTime) setWeeklyStudyTime(data.weeklyStudyTime);
          const today = format(new Date(), 'yyyy-MM-dd');
          if (data.dailyStudyTime !== undefined && data.dailyStudyDate === today) {
            setDailyStudyTime(data.dailyStudyTime);
          }
          if (data.pomodoroSessions) setPomodoroSessions(data.pomodoroSessions);
          if (data.musicVolume !== undefined) setMusicVolume(data.musicVolume);
          if (data.currentTrackId) setCurrentTrackId(data.currentTrackId);
          if (data.youtubeVideoUrl) {
            if (Number.isFinite(data.musicProgress) && data.musicProgress > 0) generalYtControl.pendingSeek={url:data.youtubeVideoUrl,ratio:Math.min(1,data.musicProgress)};
            setYoutubeVideoUrl(data.youtubeVideoUrl);
          }
          if (data.musicProgress !== undefined) {
            setMusicProgress(data.musicProgress);
            if (data.currentTrackId) restoreSeekRef.current = data.musicProgress;
          }
          if (data.musicDuration !== undefined) {
            setMusicDuration(data.musicDuration);
            if (data.currentTrackId) restoreDurationRef.current = data.musicDuration || null;
          }
          // Fallback: sync localStorage backup (written on every track change and beforeunload)
          try {
            const savedId = localStorage.getItem('owa_current_track_id');
            if (savedId && !data.currentTrackId) {
              setCurrentTrackId(savedId);
            }
            const savedProgress = localStorage.getItem('owa_music_progress');
            if (savedProgress && (data.musicProgress === undefined || (savedId && savedId === data.currentTrackId))) {
              const p = parseFloat(savedProgress);
              setMusicProgress(p);
              if (savedId && savedId !== data.currentTrackId) restoreSeekRef.current = p;
            }
          } catch {}
          if (data.musicListeningTime !== undefined) {
            const today = format(new Date(), 'yyyy-MM-dd');
            if (data.musicListeningDate === today) {
              setMusicListeningTime(data.musicListeningTime);
            }
          }
          if (data.dailyMusicTime) setDailyMusicTime(data.dailyMusicTime);
          if (data.accumulatedPauseTime !== undefined) setAccumulatedPauseTime(data.accumulatedPauseTime);
          setPauseStartTime(null);
          if (data.distractionCount !== undefined) setDistractionCount(data.distractionCount);
          if (data.focusPomodoroTime !== undefined) setFocusPomodoroTime(data.focusPomodoroTime);
          if (data.focusChronoTime !== undefined) setFocusChronoTime(data.focusChronoTime);
          if (data.breakTime !== undefined) setBreakTime(data.breakTime);
          if (data.dailyBreakTime) setDailyBreakTime(data.dailyBreakTime);
          if (data.dailyFocusPomodoro) setDailyFocusPomodoro(data.dailyFocusPomodoro);
          if (data.dailyFocusChrono) setDailyFocusChrono(data.dailyFocusChrono);
          if (data.dailyPerformances) setDailyPerformances(data.dailyPerformances);
          setIsPlayingMusic(data.isPlayingMusic || false);
          if (data.downloadPath) setDownloadPathState(data.downloadPath);
          if (source === 'local' || source === 'backup') {
            addNotification('Se restauraron tus datos desde la copia de seguridad local.', 'info');
          }
        }
      } catch (e) {
        console.error('Error loading data:', e);
      }
      // Load tracks from ALL available stores and merge richly so manual artists,
      // manual covers, favorites, and playlist-referenced IDs are never shadowed by disk_* records.
      try {
        const AUDIO_EXT_RE = /\.(mp3|m4a|wav|ogg|flac|aac|opus|webm|wma|mp4|aiff|ape)$/i;
        const GENERIC_ARTIST_RE = /^(artista\s+desconocido|unknown\s+artist|desconocido|sin\s+artista|local|varios|none)$/i;
        const cleanTrackTitle = (raw?: string) => (raw || '').trim().replace(AUDIO_EXT_RE, '').trim();
        const isGenericArtist = (raw?: string) => {
          const v = (raw || '').trim();
          return !v || GENERIC_ARTIST_RE.test(v);
        };
        const normPath = (raw?: string) => {
          const v = String(raw || '').trim();
          if (!v || /^https?:\/\//i.test(v) || v.startsWith('blob:') || v.startsWith('data:')) return '';
          return v.replace(/\\/g, '/').toLowerCase();
        };
        const baseNameNoExt = (raw?: string) => {
          const p = normPath(raw);
          if (!p) return '';
          const seg = p.split('/').pop() || '';
          return cleanTrackTitle(seg).toLowerCase();
        };
        const trackRichness = (t: Track): number => {
          let score = 0;
          if (!t.id.startsWith('disk_')) score += 100;
          if (t.coverImage) score += 45;
          if (t.coverUrl) score += 12;
          if (!isGenericArtist(t.artist)) score += 35;
          if (t.isFavorite) score += 15;
          if (t.localAudioPath) score += 10;
          if (t.filePath) score += 8;
          if (t.catalogId) score += 6;
          if ((t.listenedTime || 0) > 0) score += 5;
          return score;
        };
        const mergeTwoTracks = (a: Track, b: Track): Track => {
          const primary = trackRichness(b) > trackRichness(a) ? b : a;
          const secondary = primary === a ? b : a;
          const artist = !isGenericArtist(primary.artist)
            ? primary.artist
            : !isGenericArtist(secondary.artist)
              ? secondary.artist
              : primary.artist || secondary.artist || 'Artista desconocido';
          const title = cleanTrackTitle(primary.title) || cleanTrackTitle(secondary.title) || primary.title || secondary.title;
          const cover = trackCoverPriority(b) >= trackCoverPriority(a) ? b : a;
          const localAudioPath = primary.localAudioPath || secondary.localAudioPath;
          const filePath = primary.filePath || secondary.filePath;
          const url = primary.url || secondary.url || localAudioPath || filePath || '';
          return {
            ...secondary,
            ...primary,
            id: !primary.id.startsWith('disk_') ? primary.id : secondary.id,
            title,
            artist,
            coverImage: cover.coverImage,
            coverUrl: cover.coverUrl,
            coverSource: cover.coverSource,
            localAudioPath,
            filePath,
            url,
            duration: primary.duration || secondary.duration || 0,
            isFavorite: Boolean(primary.isFavorite || secondary.isFavorite),
            listenedTime: Math.max(primary.listenedTime || 0, secondary.listenedTime || 0),
            catalogId: primary.catalogId || secondary.catalogId,
            artistCatalogIds: primary.artistCatalogIds?.length ? primary.artistCatalogIds : secondary.artistCatalogIds,
            librarySaved: primary.librarySaved === false && secondary.librarySaved === false
              ? false
              : (primary.librarySaved ?? secondary.librarySaved),
          };
        };

        const deletedTrackIds = await withTimeout(
          loadDeletedTrackIds(),
          1500,
          new Set(readLocalDeletedTrackIds())
        );

        const dbTracks: Track[] = await withTimeout(getAllTracksMetadata(), 2800, []);
        const legacyTracks: Track[] = await withTimeout(loadAllTracks(), 2200, []);
        const mirroredTracksPayload = await withTimeout(
          readNewestMirroredState<Track[]>('tracks_metadata', 'west_tracks_metadata_v1', 0),
          2000,
          null
        );
        const mirroredTracks: Track[] = Array.isArray(mirroredTracksPayload?.data) ? mirroredTracksPayload.data : [];
        const lsBackupTracks: Track[] = (() => {
          const collected: Track[] = [];
          for (const key of ['owa_studio_data', 'owa_studio_data_backup']) {
            try {
              const raw = localStorage.getItem(key);
              if (!raw) continue;
              const parsed = JSON.parse(raw);
              if (Array.isArray(parsed?.tracks)) collected.push(...parsed.tracks);
            } catch { /* ignore */ }
          }
          return collected;
        })();

        const byId = new Map<string, Track>();
        for (const t of [...lsBackupTracks, ...(oldTracks || []), ...legacyTracks, ...mirroredTracks, ...dbTracks]) {
          if (!t || typeof t !== 'object' || !t.id) continue;
          if (deletedTrackIds.has(t.id)) continue;
          const prev = byId.get(t.id);
          byId.set(t.id, prev ? mergeTwoTracks(prev, t) : t);
        }

        const dbIds = new Set(dbTracks.map(t => t.id));
        const dbSnapshotById = new Map(dbTracks.map(t => [t.id, t]));
        const deletedDbIds = dbTracks
          .map(t => t?.id)
          .filter((id): id is string => typeof id === 'string' && deletedTrackIds.has(id));
        const legacyHadDeleted = legacyTracks.some(
          t => t && typeof t === 'object' && typeof t.id === 'string' && deletedTrackIds.has(t.id)
        );
        const mirrorHadDeleted = mirroredTracks.some(
          t => t && typeof t === 'object' && typeof t.id === 'string' && deletedTrackIds.has(t.id)
        );
        const allMerged = Array.from(byId.values());
        const nonDiskTracks = allMerged.filter(t => !t.id.startsWith('disk_'));
        const diskTracks = allMerged.filter(t => t.id.startsWith('disk_'));

        const byPathMap = new Map<string, Track>();
        const byBaseMap = new Map<string, Track>();
        const byTitleMap = new Map<string, Track>();
        const byComboMap = new Map<string, Track>();
        for (const t of nonDiskTracks) {
          for (const p of [t.localAudioPath, t.filePath, t.url]) {
            const np = normPath(p);
            if (np && !byPathMap.has(np)) byPathMap.set(np, t);
            const bn = baseNameNoExt(p);
            if (bn && !byBaseMap.has(bn)) byBaseMap.set(bn, t);
          }
          const nt = cleanTrackTitle(t.title).toLowerCase();
          if (nt && !byTitleMap.has(nt)) byTitleMap.set(nt, t);
          if (nt && !isGenericArtist(t.artist)) {
            const combo = `${t.artist.trim().toLowerCase()} - ${nt}`;
            if (!byComboMap.has(combo)) byComboMap.set(combo, t);
          }
        }

        const toDeleteIds: string[] = [];
        const idRemap = new Map<string, string>();
        const keptDiskTracks: Track[] = [];
        for (const dt of diskTracks) {
          const candidates = [dt.localAudioPath, dt.filePath, dt.url];
          let match: Track | undefined;
          for (const p of candidates) {
            const np = normPath(p);
            if (np && byPathMap.has(np)) { match = byPathMap.get(np); break; }
            const bn = baseNameNoExt(p);
            if (bn && !byBaseMap.has(bn)) continue;
            if (bn && byBaseMap.has(bn)) { match = byBaseMap.get(bn); break; }
          }
          const dTitle = cleanTrackTitle(dt.title).toLowerCase();
          if (!match && dTitle) {
            match = byTitleMap.get(dTitle) || byComboMap.get(dTitle);
            if (!match && dTitle.includes(' - ')) {
              const right = dTitle.split(' - ').slice(1).join(' - ').trim();
              if (right) match = byTitleMap.get(right);
            }
          }
          if (match) {
            // Salvage playable local path from disk_* onto the real track without overwriting artist/cover
            const salvagePath = dt.localAudioPath || dt.filePath || (normPath(dt.url) ? dt.url : '');
            if (salvagePath && !match.localAudioPath && !match.filePath) {
              match.localAudioPath = salvagePath;
              if (!match.url) match.url = salvagePath;
            }
            if (!match.duration && dt.duration) {
              match.duration = dt.duration;
            }
            idRemap.set(dt.id, match.id);
            toDeleteIds.push(dt.id);
          } else {
            keptDiskTracks.push(dt);
          }
        }

        const toResave: Track[] = [];
        const cleanedTracks: Track[] = [];
        const indexedLocalPaths = new Set(allMerged.flatMap(track => [track.url, track.filePath, track.localAudioPath]).map(normPath).filter(Boolean));
        for (const rawTrack of [...nonDiskTracks, ...keptDiskTracks]) {
          let title = cleanTrackTitle(rawTrack.title) || rawTrack.title;
          let artist = AUDIO_EXT_RE.test(rawTrack.artist || '') ? cleanTrackTitle(rawTrack.artist) : rawTrack.artist;
          const file = [rawTrack.filePath, rawTrack.localAudioPath, rawTrack.url].find(path => path && normPath(path));
          if (file) {
            const stem = audioFileStem(file);
            const canonical = titleFromAudioFilename(file);
            const normalized = normPath(file);
            const basenameStart = normalized.lastIndexOf('/') + 1;
            const neighbor = normalized.slice(0, basenameStart) + canonical.toLowerCase() + normalized.slice(basenameStart + stem.length);
            const storedCopy = rawTrack.audioFile && audioFileStem(rawTrack.audioFile) === stem;
            if (canonical && stem !== canonical && (storedCopy || rawTrack.id.startsWith('disk_') || indexedLocalPaths.has(neighbor))) {
              const titleKey = title.toLowerCase();
              if (titleKey === stem.toLowerCase()) title = canonical;
              else if (stem.toLowerCase() === `${artist} - ${title}`.toLowerCase()) {
                title = canonical.slice(`${artist} - `.length);
              }
            }
          }
          if (isGenericArtist(artist) && title.includes(' - ')) {
            const parts = title.split(' - ');
            const left = parts[0]?.trim();
            const right = parts.slice(1).join(' - ').trim();
            if (left && right && left.length <= 80) {
              artist = left;
              title = right;
            }
          }
          const migratedLocalPath = rewriteLegacyPath(rawTrack.localAudioPath) as string | undefined;
          const migratedFilePath = rewriteLegacyPath(rawTrack.filePath) as string | undefined;
          const migratedUrl = rewriteLegacyPath(rawTrack.url) as string | undefined;
          const fallbackUrl =
            migratedUrl ||
            migratedLocalPath ||
            migratedFilePath ||
            (rawTrack.catalogId?.startsWith('ytm:') ? `https://www.youtube.com/watch?v=${rawTrack.catalogId.slice(4)}` : '');

          const dbSnap = dbSnapshotById.get(rawTrack.id);
          const sanitizedTitle = cleanMusicDisplayText(title) || title;
          const sanitizedArtist = cleanMusicDisplayText(artist) || artist || 'Artista desconocido';
          const fixed: Track = {
            ...rawTrack,
            title: sanitizedTitle,
            artist: sanitizedArtist,
            ...(dbSnap ? { isFavorite: dbSnap.isFavorite, librarySaved: dbSnap.librarySaved } : {}),
            localAudioPath: migratedLocalPath,
            filePath: migratedFilePath,
            url: fallbackUrl,
          };
          cleanedTracks.push(fixed);

          const prevDb = dbSnapshotById.get(fixed.id);
          if (
            !dbIds.has(fixed.id) ||
            !prevDb ||
            prevDb.title !== fixed.title ||
            prevDb.artist !== fixed.artist ||
            prevDb.coverImage !== fixed.coverImage ||
            prevDb.coverUrl !== fixed.coverUrl ||
            prevDb.localAudioPath !== fixed.localAudioPath ||
            prevDb.filePath !== fixed.filePath ||
            prevDb.url !== fixed.url
          ) {
            toResave.push(fixed);
          }
        }

        const resolvedTracks = cleanedTracks;
        if (resolvedTracks.length > 0 || toDeleteIds.length > 0 || deletedDbIds.length > 0 || legacyHadDeleted || mirrorHadDeleted) {
          tracksRef.current = resolvedTracks;
          setTracks(resolvedTracks);
          if (mirrorHadDeleted) {
            flushTracksMirrorNow(resolvedTracks);
          }
          // Persist cleaned track metadata in the background so startup is never blocked
          if (toDeleteIds.length > 0 || deletedDbIds.length > 0 || legacyHadDeleted || toResave.length > 0) {
            void (async () => {
              for (const delId of new Set([...toDeleteIds, ...deletedDbIds])) {
                await deleteTrackMetadata(delId).catch(() => {});
                await deleteTrackFileFromDB(delId).catch(() => {});
              }
              if (legacyHadDeleted || toDeleteIds.length > 0) {
                await removeTracksFromLegacyAllTracks(new Set([...toDeleteIds, ...deletedTrackIds])).catch(() => {});
              }
              for (const t of toResave) {
                await saveTrackMetadata(t).catch(() => {});
              }
            })();
          }
        }

        // Recover & relink playlists + saved artists from mirrored/legacy backups so collections never vanish or show 0 tracks
        try {
          const [mirroredCollections, savedArtistSnapshot] = await Promise.all([withTimeout(
            readNewestMirroredState<{ playlists?: Playlist[]; artists?: SavedMusicArtist[] }>(
              'music_collections',
              'west_music_collections_v1',
              0
            ),
            1800,
            null
          ), savedArtistLoad]);
          const legacyBackupCollections: { playlists: Playlist[]; artists: SavedMusicArtist[] } = { playlists: [], artists: [] };
          for (const key of ['owa_studio_data_backup', 'owa_studio_data']) {
            try {
              const raw = localStorage.getItem(key);
              if (!raw) continue;
              const parsed = JSON.parse(raw);
              if (Array.isArray(parsed?.playlists)) legacyBackupCollections.playlists.push(...parsed.playlists);
              if (Array.isArray(parsed?.artists)) legacyBackupCollections.artists.push(...parsed.artists);
            } catch { /* ignore */ }
          }
          const remapTrackId = (tid: string) => idRemap.get(tid) || tid;
          const dedupeIds = (ids: string[]) =>
            Array.from(new Set(ids.filter(Boolean).map(remapTrackId).filter(id => !deletedTrackIds.has(id))));

          const primaryPlaylists: Playlist[] = Array.isArray(loadedData?.playlists) ? loadedData.playlists : [];
          const mirrorPlaylists: Playlist[] = Array.isArray(mirroredCollections?.data?.playlists) ? mirroredCollections.data.playlists : [];
          const mergedPlaylistsMap = new Map<string, Playlist>();
          for (const pl of [...legacyBackupCollections.playlists, ...mirrorPlaylists, ...primaryPlaylists]) {
            if (!pl || typeof pl !== 'object' || !pl.id) continue;
            const prev = mergedPlaylistsMap.get(pl.id);
            const nextIds = dedupeIds(Array.isArray(pl.trackIds) ? pl.trackIds : []);
            const cleanName = cleanMusicDisplayText(pl.name) || pl.name;
            if (!prev) {
              mergedPlaylistsMap.set(pl.id, { ...pl, name: cleanName, trackIds: nextIds });
            } else {
              // Keep the fuller playlist track list and newest cover/name
              const combinedIds = nextIds.length >= (prev.trackIds?.length || 0) ? nextIds : dedupeIds([...prev.trackIds, ...nextIds]);
              mergedPlaylistsMap.set(pl.id, {
                ...prev,
                ...pl,
                name: cleanName || prev.name,
                coverImage: pl.coverImage || prev.coverImage,
                trackIds: combinedIds,
              });
            }
          }
          if (mergedPlaylistsMap.size > 0) {
            setPlaylists(Array.from(mergedPlaylistsMap.values()));
          }

          const primaryArtists: SavedMusicArtist[] = Array.isArray(loadedData?.artists) ? loadedData.artists : [];
          const mirrorArtists: SavedMusicArtist[] = Array.isArray(mirroredCollections?.data?.artists) ? mirroredCollections.data.artists : [];
          // A saved snapshot can be empty after deletion. Older backups are migration sources only.
          const artistRows = savedArtistSnapshot ?? [...legacyBackupCollections.artists, ...mirrorArtists, ...primaryArtists];
          const mergedArtistsMap = new Map<string, SavedMusicArtist>();
          for (const ar of artistRows) {
            if (!ar || typeof ar !== 'object' || !ar.id) continue;
            const prev = mergedArtistsMap.get(ar.id);
            const nextCatalog = Array.isArray(ar.catalogTrackIds) ? dedupeIds(ar.catalogTrackIds) : undefined;
            const nextTrackIds = Array.isArray(ar.trackIds) ? dedupeIds(ar.trackIds) : undefined;
            const nextExcluded = Array.isArray(ar.excludedTrackIds) ? dedupeIds(ar.excludedTrackIds) : undefined;
            const cleanArtistNameVal = cleanMusicDisplayText(ar.name) || ar.name;
            if (!prev) {
              mergedArtistsMap.set(ar.id, {
                ...ar,
                name: cleanArtistNameVal,
                ...(nextCatalog ? { catalogTrackIds: nextCatalog } : {}),
                ...(nextTrackIds ? { trackIds: nextTrackIds } : {}),
                ...(nextExcluded ? { excludedTrackIds: nextExcluded } : {}),
              });
            } else {
              const combinedCatalog = dedupeIds([...(prev.catalogTrackIds || []), ...(nextCatalog || [])]);
              const combinedTrackIds = dedupeIds([...(prev.trackIds || []), ...(nextTrackIds || [])]);
              const combinedExcluded = dedupeIds([...(prev.excludedTrackIds || []), ...(nextExcluded || [])]);
              mergedArtistsMap.set(ar.id, {
                ...prev,
                ...ar,
                name: cleanArtistNameVal || prev.name,
                profileImage: ar.profileImage || prev.profileImage,
                ...(combinedCatalog.length > 0 ? { catalogTrackIds: combinedCatalog } : {}),
                ...(combinedTrackIds.length > 0 ? { trackIds: combinedTrackIds } : {}),
                ...(combinedExcluded.length > 0 ? { excludedTrackIds: combinedExcluded } : {}),
              });
            }
          }
          if (!artistsMutatedRef.current) {
            const restoredArtists = Array.from(mergedArtistsMap.values());
            artistsRef.current = restoredArtists;
            setArtists(restoredArtists);
          }
        } catch { /* non-fatal */ }
        if (deletedTrackIds.size > 0) {
          setMusicQueue(prev => prev.filter(id => !deletedTrackIds.has(id)));
          setUpNextQueue(prev => prev.filter(id => !deletedTrackIds.has(id)));
          setTrackHistory(prev => prev.filter(id => !deletedTrackIds.has(id)));
        }
        const resumeId =
          (loadedData && loadedData.currentTrackId) ||
          (() => { try { return localStorage.getItem('owa_current_track_id') || ''; } catch { return ''; } })();
        if (resolvedTracks.length > 0 && resumeId && !deletedTrackIds.has(resumeId) && resolvedTracks.some(t => t.id === resumeId)) {
          const savedProg = (() => {
            try { return Number(localStorage.getItem('owa_music_progress') || 0); } catch { return 0; }
          })();
          const savedDur = (() => {
            try { return Number(localStorage.getItem('owa_music_duration') || 0); } catch { return 0; }
          })();
          resumePlaybackRef.current = {
            trackId: resumeId,
            progress: loadedData?.musicProgress || savedProg || 0,
            duration: loadedData?.musicDuration || savedDur || 0,
            isPlaying: false,
          };
        } else if (resumeId) {
          currentTrackIdRef.current = null;
          setCurrentTrackId(null);
          setYoutubeVideoUrl(null);
          setMusicProgress(0);
          setMusicDuration(0);
          restoreSeekRef.current = null;
          restoreDurationRef.current = null;
          resumePlaybackRef.current = null;
          try {
            localStorage.removeItem('owa_current_track_id');
            localStorage.removeItem('owa_music_progress');
            localStorage.removeItem('owa_music_duration');
          } catch { /* noop */ }
        }
        musicMetadataLoadedRef.current=true;
      } catch (e) {
        console.error('Error loading music tracks:', e);
        const restoredArtists = (await savedArtistLoad) ?? loadedData?.artists;
        if (!artistsMutatedRef.current && Array.isArray(restoredArtists)) {
          artistsRef.current = restoredArtists.filter(artist => artist?.id && typeof artist.name === 'string');
          setArtists(artistsRef.current);
        }
      }
      // Load music stats from dedicated key (survives track operations)
      try {
        const statsRaw = await withTimeout(get(MUSIC_STATS_KEY), 1800, null);
        if (statsRaw) {
          const statsData = typeof statsRaw === 'string' ? JSON.parse(statsRaw) : statsRaw;
          if (statsData.musicListeningTime !== undefined) {
            const today = format(new Date(), 'yyyy-MM-dd');
            if (statsData.musicListeningDate === today) {
              setMusicListeningTime(statsData.musicListeningTime);
            }
          }
          if (statsData.dailyMusicTime) {
            setDailyMusicTime(prev => {
              if (Object.keys(prev).length > 0) return prev;
              return statsData.dailyMusicTime;
            });
          }

        }
      } catch {}
      // Sync with Rust backend for default path
      try {
        const { getDownloadPath } = await import('../lib/musicApi');
        const rustPath = await withTimeout(getDownloadPath(), 1800, '');
        if (rustPath) {
          setDownloadPathState(prev => musicDownloadPath(prev, rustPath));
          const saved = localStorage.getItem('owa_download_path');
          if (saved) {
            const migrated = musicDownloadPath(saved, rustPath);
            if (migrated !== saved) localStorage.setItem('owa_download_path', migrated);
          }
        }
      } catch { /* not in Tauri */ }
      // Restauración recién aplicada: ya se cargó lo restaurado, se retira el
      // marcador anti-pisado para que el auto-guardado vuelva a funcionar.
      try { sessionStorage.removeItem('owa_restore_pending'); } catch { /* noop */ }
      setHydrated(true);
    }
    const failsafe = window.setTimeout(() => setHydrated(true), 5500);
    loadData().finally(() => {
      window.clearTimeout(failsafe);
      setHydrated(true);
    });
    return () => window.clearTimeout(failsafe);
  }, []);

  // Refs to avoid stale closures in timer interval
  const activeSubtaskIdRef = useRef(activeSubtaskId);
  activeSubtaskIdRef.current = activeSubtaskId;
  const activeTaskIdRef = useRef(activeTaskId);
  activeTaskIdRef.current = activeTaskId;
  const activePlannedSessionIdRef = useRef(activePlannedSessionId);
  activePlannedSessionIdRef.current = activePlannedSessionId;

  const [timerLinkHydrated, setTimerLinkHydrated] = useState(false);
  const timerLinkRevision = useRef(0);
  const timerLinkWrites = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    const version = timerLinkRevision.current;
    void get('owa_timer_link_v1').then(saved => {
      if (timerLinkRevision.current !== version || !saved) return;
      let local: any = null;
      try { local = JSON.parse(localStorage.getItem('owa_timer_link_v1') || 'null'); } catch {}
      if (local && (local.updatedAt || 0) >= (saved.updatedAt || 0)) return;
      const link = normalizeTimerLink(saved);
      activeTaskIdRef.current = link.activeTaskId;
      activePlannedSessionIdRef.current = link.activePlannedSessionId;
      setActiveTaskId(link.activeTaskId);
      activeSubtaskIdRef.current=link.activeSubtaskId || null;
      setActiveSubtaskId(link.activeSubtaskId || null);
      setActivePlannedSessionId(link.activePlannedSessionId);
    }).catch(() => {}).finally(() => setTimerLinkHydrated(true));
  }, []);

  useEffect(() => {
    if (!isTimerActive || isRest || sessionType !== 'pomodoro' || sessionTime !== 0 || !settings.pomodoroEndAt) return;
    const remaining = remainingToDeadline(settings.pomodoroEndAt);
    setSettings(prev => ({ ...prev, pomodoroTime: remaining || 1500, pomodoroEndAt: undefined }));
    if (!remaining) {
      setIsTimerActive(false);
      addNotification('La hora configurada ya pasó. Elige otra hora o una duración.');
    }
  }, [isTimerActive, isRest, sessionType, sessionTime, settings.pomodoroEndAt]);

  // Midnight reset (local time): auto-reset dailyStudyTime when date changes
  useEffect(() => {
    const checkDay = () => {
      const today = format(new Date(), 'yyyy-MM-dd');
      setDailyStudyDate(prev => {
        if (prev !== today) {
          setDailyStudyTime(0);
          return today;
        }
        return prev;
      });
    };
    checkDay();
    const t = setInterval(checkDay, 30000);
    return () => clearInterval(t);
  }, []);
  const sessionTimeRef = useRef(sessionTime);
  sessionTimeRef.current = sessionTime;
  const isTimerActiveRef = useRef(isTimerActive);
  isTimerActiveRef.current = isTimerActive;
  const isRestRef = useRef(isRest);
  const restStartTimeRef = useRef(-1);
  isRestRef.current = isRest;
  const sessionTypeRef = useRef(sessionType);
  sessionTypeRef.current = sessionType;
  const accumulatedPauseTimeRef = useRef(accumulatedPauseTime);
  accumulatedPauseTimeRef.current = accumulatedPauseTime;
  const pauseStartTimeRef = useRef(pauseStartTime);
  pauseStartTimeRef.current = pauseStartTime;
  const distractionCountRef = useRef(distractionCount);
  distractionCountRef.current = distractionCount;
  const pomodoroSessionsRef = useRef(pomodoroSessions);
  pomodoroSessionsRef.current = pomodoroSessions;
  const sessionsCountRef = useRef(studySessions.length);
  sessionsCountRef.current = studySessions.length;
  const addStudySessionRef = useRef<(session: Omit<StudySession, 'id'>) => string | null>(() => null);

  // Timer interval with sync
  useEffect(() => {
    if (isTimerActive) {
      const interval = setInterval(() => {
          setSessionTime(prev => {
            const next = prev + 1;
            sessionTimeRef.current = next;
            const isRestNow = isRestRef.current;
            const typeNow = sessionTypeRef.current;
          return next;
        });

        const rest = isRestRef.current;
        const type = sessionTypeRef.current;

        if (rest) {
          setBreakTime(prev => prev + 1);
          const today = format(new Date(), 'yyyy-MM-dd');
          setDailyBreakTime(prev => ({ ...prev, [today]: (prev[today] || 0) + 1 }));
        } else {
          const today = format(new Date(), 'yyyy-MM-dd');
          setDailyStudyDate(prev => {
            if (prev && prev !== today) {
              setDailyStudyTime(0);
            }
            return today;
          });
          setDailyStudyTime(prev => prev + 1);
          setWeeklyStudyTime(prev => ({ ...prev, [today]: (prev[today] || 0) + 1 }));

          if (type === 'pomodoro') {
            setFocusPomodoroTime(prev => prev + 1);
            setDailyFocusPomodoro(prev => ({ ...prev, [today]: (prev[today] || 0) + 1 }));
          } else {
            setFocusChronoTime(prev => prev + 1);
            setDailyFocusChrono(prev => ({ ...prev, [today]: (prev[today] || 0) + 1 }));
          }

          const currentTaskId = activeTaskIdRef.current;
          if (currentTaskId) {
            setTasks(prev => prev.map(t => t.id === currentTaskId ? { ...t, studyTime: studySeconds(t.studyTime) + 1 } : t));
          }
        }
      }, 1000);
      return () => clearInterval(interval);
    } else {
      emit('timer:sync', JSON.stringify({
        sessionTime: sessionTimeRef.current,
        isTimerActive: false,
        activeTaskId: activeTaskIdRef.current,
              activeTaskTitle: linkedStudyTitle(tasksRef.current.find(t=>t.id===activeTaskIdRef.current),activeSubtaskIdRef.current),
        isRest: isRestRef.current,
        sessionType: sessionTypeRef.current,
        pomodoroTime: settings.pomodoroTime,
        shortBreakTime: settings.shortBreakTime,
        longBreakTime: settings.longBreakTime,
        accumulatedPauseTime: accumulatedPauseTimeRef.current,
        pauseStartTime: pauseStartTimeRef.current,
        distractionCount: distractionCountRef.current,
        pomodoroSessions: pomodoroSessionsRef.current,
        pomodoroGoal: settings.pomodoroGoal,
        sessionsCount: sessionsCountRef.current,
        restStartTime: restStartTimeRef.current,
        pomodoroComplete: false,
      }));
    }
  }, [isTimerActive, settings.pomodoroTime, settings.shortBreakTime]);

  // Catch up timer when page becomes visible after being hidden (laptop sleep, tab switch)
  const hiddenTimerRef = useRef<{ sessionTime: number; timestamp: number } | null>(null);
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden) {
        hiddenTimerRef.current = { sessionTime: sessionTimeRef.current, timestamp: Date.now() };
      } else if (hiddenTimerRef.current && isTimerActiveRef.current) {
        const elapsed = Math.floor((Date.now() - hiddenTimerRef.current.timestamp) / 1000);
        if (elapsed > 1) {
          const expected = hiddenTimerRef.current.sessionTime + elapsed;
          const current = sessionTimeRef.current;
          if (expected > current) {
            sessionTimeRef.current = expected;
            const today = format(new Date(), 'yyyy-MM-dd');
            if (isRestRef.current) {
              setBreakTime(prev => prev + (expected - current));
              setDailyBreakTime(prev => ({ ...prev, [today]: (prev[today] || 0) + (expected - current) }));
            } else {
              setDailyStudyTime(prev => prev + (expected - current));
              setWeeklyStudyTime(prev => ({ ...prev, [today]: (prev[today] || 0) + (expected - current) }));
              if (sessionTypeRef.current === 'pomodoro') {
                setFocusPomodoroTime(prev => prev + (expected - current));
                setDailyFocusPomodoro(prev => ({ ...prev, [today]: (prev[today] || 0) + (expected - current) }));
              } else {
                setFocusChronoTime(prev => prev + (expected - current));
                setDailyFocusChrono(prev => ({ ...prev, [today]: (prev[today] || 0) + (expected - current) }));
              }
              const currentTaskId = activeTaskIdRef.current;
              if (currentTaskId) {
                setTasks(prev => prev.map(t => t.id === currentTaskId ? { ...t, studyTime: studySeconds(t.studyTime) + (expected - current) } : t));
              }
            }
            setSessionTime(expected);
            emit('timer:sync', JSON.stringify({
              sessionTime: expected,
              isTimerActive: isTimerActiveRef.current,
              activeTaskId: activeTaskIdRef.current,
              activeTaskTitle: linkedStudyTitle(tasksRef.current.find(t=>t.id===activeTaskIdRef.current),activeSubtaskIdRef.current),
              isRest: isRestRef.current,
              sessionType: sessionTypeRef.current,
              pomodoroTime: settings.pomodoroTime,
              shortBreakTime: settings.shortBreakTime,
              longBreakTime: settings.longBreakTime,
              accumulatedPauseTime: accumulatedPauseTimeRef.current,
              pauseStartTime: pauseStartTimeRef.current,
              distractionCount: distractionCountRef.current,
              pomodoroSessions: pomodoroSessionsRef.current,
              pomodoroGoal: settings.pomodoroGoal,
              sessionsCount: sessionsCountRef.current,
              restStartTime: restStartTimeRef.current,
              pomodoroComplete: !isRestRef.current && sessionTypeRef.current === 'pomodoro' && expected >= settings.pomodoroTime,
            }));
          }
        }
        hiddenTimerRef.current = null;
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [settings.pomodoroTime, settings.shortBreakTime, settings.longBreakTime, settings.pomodoroGoal]);

  // Sync timer state instantly when isRest, isTimerActive, or sessionType changes
  useEffect(() => {
    emit('timer:sync', JSON.stringify({
      sessionTime: sessionTimeRef.current,
      isTimerActive: isTimerActive,
      activeTaskId: activeTaskIdRef.current,
              activeTaskTitle: linkedStudyTitle(tasksRef.current.find(t=>t.id===activeTaskIdRef.current),activeSubtaskIdRef.current),
      isRest: isRest,
      sessionType: sessionType,
      pomodoroTime: settings.pomodoroTime,
      shortBreakTime: settings.shortBreakTime,
      longBreakTime: settings.longBreakTime,
      accumulatedPauseTime: accumulatedPauseTime,
      pauseStartTime: pauseStartTime,
      distractionCount: distractionCount,
      pomodoroSessions: pomodoroSessions,
      pomodoroGoal: settings.pomodoroGoal,
      sessionsCount: studySessions.length,
      restStartTime: restStartTimeRef.current,
      pomodoroComplete: !isRest && sessionType === 'pomodoro' && sessionTime >= settings.pomodoroTime,
    }));
  }, [isRest, isTimerActive, sessionType, settings.pomodoroTime, settings.shortBreakTime, settings.longBreakTime, accumulatedPauseTime, pauseStartTime, distractionCount, pomodoroSessions, settings.pomodoroGoal, studySessions.length, sessionTime]);

  // Freeze restStartTimeRef when rest starts, reset when rest ends
  useEffect(() => {
    if (isRest) {
      if (restStartTimeRef.current === -1) {
        restStartTimeRef.current = sessionTimeRef.current;
        localStorage.setItem('owa_rest_start_time', String(restStartTimeRef.current));
      }
    } else {
      restStartTimeRef.current = -1;
      localStorage.removeItem('owa_rest_start_time');
    }
  }, [isRest]);

  // Global pomodoro completion detection ” works even when not in Estudio
  const pomodoroCompletedRef = useRef(false);
  const completionSessionTimeRef = useRef(0);
  useEffect(() => {
    if (isTimerActive && !isRest && sessionType === 'pomodoro' && sessionTime >= settings.pomodoroTime && !pomodoroCompletedRef.current) {
      pomodoroCompletedRef.current = true;
      completionSessionTimeRef.current = sessionTimeRef.current;
      setIsTimerActive(false);
      setShowRestPrompt(true);
      if (settings.soundEffects) playStudyAlarm('focus');
      if (settings.notifications !== false && settings.event_pomodoro !== false) {
        void import('../lib/notifications').then(({ notifySessionComplete }) => notifySessionComplete(settings.pomodoroTime / 60));
      }
    }
    if (sessionTime < settings.pomodoroTime) {
      pomodoroCompletedRef.current = false;
      completionSessionTimeRef.current = 0;
    }
  }, [sessionTime, isTimerActive, isRest, sessionType, settings.pomodoroTime, settings.soundEffects, settings.notifications, settings.event_pomodoro]);

  const prevIsTimerActiveRef = useRef(isTimerActive);
  useEffect(() => {
    if (prevIsTimerActiveRef.current !== isTimerActive) {
      if (!isTimerActive) {
        // Active -> Paused
        setPauseStartTime(Date.now());
      } else {
        // Paused -> Active: solo cuenta si se reanuda a MITAD de sesión
        // (sessionTime > 0). Si el temporizador estaba en cero, el "hueco" era
        // simple inactividad entre sesiones, no una pausa: no es distracción.
        if (pauseStartTime) {
          const pauseSecs = Math.floor((Date.now() - pauseStartTime) / 1000);
          if (pauseSecs > 0 && sessionTimeRef.current > 0) {
            setAccumulatedPauseTime(prev => prev + pauseSecs);
            if (pauseSecs > 600) {
              setDistractionCount(prev => prev + 1);
              addNotification('Distracción detectada (pausa mayor a 10 min)', 'info');
              addStudySessionRef.current({
                type: sessionTypeRef.current || 'pomodoro',
                startedAt: new Date(Date.now() - pauseSecs * 1000).toISOString(),
                endedAt: new Date().toISOString(),
                duration: pauseSecs,
                taskId: activeTaskIdRef.current ?? undefined,
                plannedSessionId: activePlannedSessionIdRef.current ?? undefined,
                courseId: undefined,
                pauseCount: 0,
                pauseDuration: 0,
                isDistraction: true,
              });
            }
          }
        }
        setPauseStartTime(null);
      }
      prevIsTimerActiveRef.current = isTimerActive;
    }
  }, [isTimerActive, pauseStartTime, addNotification, isRest]);

  // Distracción SOLO por pausa manual: el detector de ventana oculta/blur se
  // eliminó a pedido (contaba distracción por usar otra ventana sin pausar).
  // Regla vigente: pausa manual + reanudar tras >10 min a mitad de sesión.

  // Large collections are serialized only when they change, not on every timer tick.
  const taskPresentationRef=useRef(tasks);
  if(!sameTaskPresentation(taskPresentationRef.current,tasks))taskPresentationRef.current=tasks;
  const collectionStructure=useMemo(()=>({tasks:taskPresentationRef.current,habits,notes,noteFolders,courses,events,studySessions,plannedSessions,settings,artists,playlists,downloadPath,youtubeVideoUrl}),[taskPresentationRef.current,habits,notes,noteFolders,courses,events,studySessions,plannedSessions,settings,artists,playlists,downloadPath,youtubeVideoUrl]);
  const stableCollectionsJson=useMemo(()=>JSON.stringify({habits,notes,noteFolders,courses,events,studySessions,plannedSessions,settings,artists,playlists,downloadPath,youtubeVideoUrl}),[habits,notes,noteFolders,courses,events,studySessions,plannedSessions,settings,artists,playlists,downloadPath,youtubeVideoUrl]);
  const savedStructureRef=useRef<typeof collectionStructure|null>(null),lastCounterMirrorRef=useRef(0),lastCounterStoreRef=useRef(0);
  // La posicion de la cancion se guarda aparte: es un dato diminuto que cambia
  // cada segundo y no debe forzar la reescritura del estado completo.
  useEffect(() => {
    if (!hydrated) return;
    try {
      if (!currentTrackId) {
        localStorage.removeItem('owa_current_track_id');
        localStorage.removeItem('owa_music_progress');
        localStorage.removeItem('owa_music_duration');
        return;
      }
      localStorage.setItem('owa_current_track_id', currentTrackId);
      localStorage.setItem('owa_music_progress', String(musicProgress));
      localStorage.setItem('owa_music_duration', String(musicDuration));
    } catch { /* noop */ }
  }, [hydrated, currentTrackId, musicProgress, musicDuration]);

  // Debounced save
  useEffect(() => {
    if (!hydrated) return;
    try {
      // Restauración pendiente de recarga: no pisar lo restaurado.
      if (sessionStorage.getItem('owa_restore_pending')) return;
    } catch { /* noop */ }
    latestJsonRef.defer(() => {
      const runtimeJson = JSON.stringify({
        _savedAt: nextSavedAt(),
          sessionTime, sessionType, isRest, isTimerActive, weeklyStudyTime, dailyStudyTime, dailyStudyDate, pomodoroSessions,
          trackHistory, playCounts, musicQueue, musicCyclePlayed, musicVolume, shuffleMode, repeatMode,
          currentTrackId, isPlayingMusic: isPlayingMusic && !globalAudio.paused, musicListeningTime, musicListeningDate, dailyMusicTime,
          musicProgress: musicProgressRef.current, musicDuration: musicDurationRef.current,
          accumulatedPauseTime, pauseStartTime, distractionCount,
          focusPomodoroTime, focusChronoTime, breakTime, dailyBreakTime,
          dailyFocusPomodoro, dailyFocusChrono, dailyPerformances,
      });
      return runtimeJson.slice(0, -1) + ',"tasks":' + JSON.stringify(tasks) + ',' + stableCollectionsJson.slice(1);
    });
    const structureChanged=savedStructureRef.current!==collectionStructure;savedStructureRef.current=collectionStructure;
    // El último estado queda disponible AL INSTANTE para el flush síncrono de cierre
    // (beforeunload/pagehide). Antes se asignaba DENTRO del debounce de 300ms: si la
    // app se cerraba antes, el flush no tenía nada que escribir y la sesión recién
    // creada se perdía al reiniciar.
    // Espejo síncrono en localStorage: el dato sobrevive a un cierre instantáneo
    // (IDB y backup/disco siguen en el debounce, como capas secundarias).
    if(structureChanged||Date.now()-lastCounterMirrorRef.current>=30000){
    lastCounterMirrorRef.current=Date.now();
    const json=latestJsonRef.current!;
    try {
      if (json.length <= 5_000_000) {
        lastCounterMirrorRef.current=Date.now();
        localStorage.setItem(STORAGE_KEY, json);
      } else if (json.length>5_000_000&&!mirrorQuotaWarnedRef.current) {
        console.warn('Espejo local omitido por tamaño (los datos viven en IndexedDB)');
        mirrorQuotaWarnedRef.current = true;
      }
    } catch (e: any) {
      if (!mirrorQuotaWarnedRef.current) {
        console.warn('Espejo local omitido por cuota (los datos viven en IndexedDB)');
        mirrorQuotaWarnedRef.current = true;
      }
    }
    }
    if(!structureChanged&&Date.now()-lastCounterStoreRef.current<5000)return;
    if(debounceTimerRef.current){if(!structureChanged)return;clearTimeout(debounceTimerRef.current);}
    const t = setTimeout(() => {
      debounceTimerRef.current=null;
      lastCounterStoreRef.current=Date.now();
      const json=latestJsonRef.current;if(!json)return;
      try { if (sessionStorage.getItem('owa_restore_pending')) return; } catch {}
      set(STORAGE_KEY, json).catch((e: any) => console.error("Error saving data:", e));
      // Backup throttled en localStorage (copia de seguridad adicional).
      // Tope 1 MB (antes 5 MB): el espejo grande llenaba la cuota y tumbaba
      // vistas con QuotaExceededError. IDB + disco siguen guardando todo.
      try {
        if (json.length <= 1_000_000) {
          const now = Date.now();
          if (now - lastBackupTsRef.current > 60000) {
            localStorage.setItem('owa_studio_data_backup', json);
            lastBackupTsRef.current = now;
          }
        } else if (localStorage.getItem('owa_studio_data_backup') !== null) {
          try { localStorage.removeItem('owa_studio_data_backup'); } catch { /* noop */ }
        }
      } catch { /* noop */ }
      // Espejo en disco ($APPDATA/owa_studio_data.json): puente dev↔release y capa
      // extra de persistencia que sobrevive a limpiezas de IndexedDB/localStorage.
      if (isTauri()) {
        (async () => {
          try {
            const nowDisk = Date.now();
            if (nowDisk - lastDiskBackupTsRef.current > 60000) {
              lastDiskBackupTsRef.current = nowDisk;
              await persistWorkspaceDisk(json);
            }
          } catch { }
        })();
      }
      set(MUSIC_STATS_KEY, JSON.stringify({
        musicListeningTime, musicListeningDate, dailyMusicTime,
      })).catch((e: any) => console.error("Error saving music stats:", e));
    }, 300);
    debounceTimerRef.current = t;
  }, [
    tasks, habits, notes, noteFolders, courses, events, studySessions, plannedSessions, settings,
    sessionTime, musicListeningTime, dailyMusicTime, dailyPerformances,
    weeklyStudyTime, dailyStudyTime, dailyStudyDate, pomodoroSessions, trackHistory, playCounts, musicQueue, musicCyclePlayed,
    musicVolume, artists, playlists, currentTrackId, isPlayingMusic, musicListeningDate,
    downloadPath, youtubeVideoUrl,
    accumulatedPauseTime, pauseStartTime, distractionCount,
    focusPomodoroTime, focusChronoTime, breakTime, dailyBreakTime,
    dailyFocusPomodoro, dailyFocusChrono,
    hydrated,
  ]);

  // Sync settings to floating timer window
  useEffect(() => {
    const appBgColor = settings.useThreeColors && settings.surfaceColor
      ? settings.surfaceColor
      : settings.theme === 'claro' ? '#f8fafc'
      : settings.theme === 'vibrante' ? '#0c0a1a'
      : settings.theme === 'sistema'
        ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? '#0a0a0c' : '#f8fafc')
        : '#0a0a0c';
    const payload = {
      floatingBgMode: settings.floatingBgMode,
      floatingBgColor: settings.floatingBgColor,
      floatingFont: settings.floatingFont,
      floatingClockStyle: settings.floatingClockStyle,
      floatingHideInFocus: settings.floatingHideInFocus,
      floatingAnimationType: settings.floatingAnimationType,
      timerFocusColor: settings.timerFocusColor,
      timerBreakColor: settings.timerBreakColor,
      timerLongBreakColor: settings.timerLongBreakColor,
      timerChronoColor: settings.timerChronoColor,
      appBgColor,
      accentColor: settings.accentColor,
    };
    emit('settings:sync', JSON.stringify(payload));
  }, [settings.floatingBgMode, settings.floatingBgColor, settings.floatingFont, settings.floatingClockStyle, settings.floatingHideInFocus, settings.floatingAnimationType, settings.timerFocusColor, settings.timerBreakColor, settings.timerLongBreakColor, settings.timerChronoColor, settings.backgroundImagePath, settings.backgroundImage, settings.useThreeColors, settings.surfaceColor, settings.theme]);

  // Respond to settings and timer sync requests from floating timer
  useEffect(() => {
    const unlistenSettings = listen('settings:sync:request', () => {
      const appBgColor = settings.useThreeColors && settings.surfaceColor
        ? settings.surfaceColor
        : settings.theme === 'claro' ? '#f8fafc'
        : settings.theme === 'vibrante' ? '#0c0a1a'
        : settings.theme === 'sistema'
          ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? '#0a0a0c' : '#f8fafc')
          : '#0a0a0c';
      const payload = {
        floatingBgMode: settings.floatingBgMode,
        floatingBgColor: settings.floatingBgColor,
        floatingFont: settings.floatingFont,
        floatingClockStyle: settings.floatingClockStyle,
        floatingHideInFocus: settings.floatingHideInFocus,
        floatingAnimationType: settings.floatingAnimationType,
        timerFocusColor: settings.timerFocusColor,
        timerBreakColor: settings.timerBreakColor,
        timerLongBreakColor: settings.timerLongBreakColor,
        timerChronoColor: settings.timerChronoColor,
        appBgColor,
        accentColor: settings.accentColor,
      };
      emit('settings:sync', JSON.stringify(payload));
      emit('timer:sync', JSON.stringify({
        sessionTime: sessionTimeRef.current,
        isTimerActive: isTimerActiveRef.current,
        activeTaskId: activeTaskIdRef.current,
              activeTaskTitle: linkedStudyTitle(tasksRef.current.find(t=>t.id===activeTaskIdRef.current),activeSubtaskIdRef.current),
        isRest: isRestRef.current,
        sessionType: sessionTypeRef.current,
        pomodoroTime: settings.pomodoroTime,
        shortBreakTime: settings.shortBreakTime,
        longBreakTime: settings.longBreakTime,
        restStartTime: restStartTimeRef.current,
        accumulatedPauseTime: accumulatedPauseTimeRef.current,
        pauseStartTime: pauseStartTimeRef.current,
        distractionCount: distractionCountRef.current,
        pomodoroSessions: pomodoroSessionsRef.current,
        pomodoroGoal: settings.pomodoroGoal,
        sessionsCount: studySessions.length,
        pomodoroComplete: !isRestRef.current && sessionTypeRef.current === 'pomodoro' && sessionTimeRef.current >= settings.pomodoroTime,
      }));
    });
    const unlistenTimer = listen('timer:sync:request', () => {
      emit('timer:sync', JSON.stringify({
        sessionTime: sessionTimeRef.current,
        isTimerActive: isTimerActiveRef.current,
        activeTaskId: activeTaskIdRef.current,
              activeTaskTitle: linkedStudyTitle(tasksRef.current.find(t=>t.id===activeTaskIdRef.current),activeSubtaskIdRef.current),
        isRest: isRestRef.current,
        sessionType: sessionTypeRef.current,
        pomodoroTime: settings.pomodoroTime,
        shortBreakTime: settings.shortBreakTime,
        longBreakTime: settings.longBreakTime,
        restStartTime: restStartTimeRef.current,
        accumulatedPauseTime: accumulatedPauseTimeRef.current,
        pauseStartTime: pauseStartTimeRef.current,
        distractionCount: distractionCountRef.current,
        pomodoroSessions: pomodoroSessionsRef.current,
        pomodoroGoal: settings.pomodoroGoal,
        sessionsCount: studySessions.length,
        pomodoroComplete: !isRestRef.current && sessionTypeRef.current === 'pomodoro' && sessionTimeRef.current >= settings.pomodoroTime,
      }));
    });
    const unlistenToggle = listen('timer:toggle', () => {
      const pomodoroDone = !isRestRef.current && sessionTypeRef.current === 'pomodoro' && sessionTimeRef.current >= settings.pomodoroTime;
      if (pomodoroDone) return;
      setIsTimerActive(prev => !prev);
    });
    return () => {
      unlistenSettings.then(fn => fn());
      unlistenTimer.then(fn => fn());
      unlistenToggle.then(fn => fn());
    };
  }, [settings.floatingBgMode, settings.floatingBgColor, settings.floatingFont, settings.floatingClockStyle, settings.floatingHideInFocus, settings.floatingAnimationType, settings.timerFocusColor, settings.timerBreakColor, settings.timerLongBreakColor, settings.timerChronoColor, settings.pomodoroTime, settings.shortBreakTime, settings.longBreakTime, settings.pomodoroGoal, settings.theme, settings.useThreeColors, settings.surfaceColor]);

  // Sync audio quality preferences & local WebAudio DSP profile without interfering with cross-origin streams
  useEffect(() => {
    const streamAudioQuality = settings.streamAudioQuality || 'max';
    const canvasQuality = settings.canvasQuality || 'max';
    const audioPreset = settings.audioPreset || 'flat';
    const audioNormalize = Boolean(settings.audioNormalize);
    setPerformanceMode(settings.performanceMode || 'auto');
    setAudioSoundProfile(audioPreset, audioNormalize);
    syncAudioPreferencesCache({
      streamAudioQuality,
      canvasQuality,
      audioPreset,
      audioNormalize,
    });
  }, [settings.performanceMode, settings.streamAudioQuality, settings.canvasQuality, settings.audioPreset, settings.audioNormalize]);

  // Programador ÚNICO de recordatorios nativos (cada 60 s).
  // El anti-spam vive en lib/notifications (canNotifyItem con clave id+fecha
  // de la ocurrencia): no repite aunque el efecto se re-monte, sin Sets en memoria.
  // Respeta el interruptor maestro (Ajustes → Sonidos y Alertas → Notificaciones)
  // y el toggle de tareas por vencer (event_task).
  useEffect(() => {
    if (!hydrated || settings.notifications === false) return;
    const checkReminders = async () => {
      try {
        const { requestNativePermission, notifyEventReminder1h, notifyUpcomingEvent, notifyStudySessionSoon, notifyTaskDueSoon, notifyTaskOverdue } = await import('../lib/notifications');
        if (!(await requestNativePermission())) return;
        const nowMs = Date.now();
        const H = 3_600_000;
        const DAY = 86_400_000;
        for (const ev of events) {
          if (!ev.startTime || !ev.date) continue;
          const evStart = new Date(`${ev.date}T${ev.startTime}`).getTime();
          if (isNaN(evStart)) continue;
          const diff = evStart - nowMs;
          if (diff > 30 * 60_000 && diff <= H) notifyEventReminder1h(ev.title, evStart, ev.id);
          else if (diff > 0 && diff <= 30 * 60_000) notifyUpcomingEvent(ev.title, evStart, ev.id);
        }
        for (const ps of plannedSessions) {
          if (ps.completed || !ps.startTime || !ps.date) continue;
          const psStart = new Date(`${ps.date}T${ps.startTime}`).getTime();
          if (isNaN(psStart)) continue;
          const diff = psStart - nowMs;
          if (diff > 0 && diff <= 10 * 60_000) notifyStudySessionSoon(ps.title, psStart, ps.id);
        }
        if ((settings as any).event_task !== false) {
          for (const t of tasks) {
            if ((t as any).status === 'completado' || !t.dueDate) continue;
            const due = new Date(/^\d{4}-\d{2}-\d{2}$/.test(t.dueDate)?t.dueDate+'T23:59:00':t.dueDate).getTime();
            if (isNaN(due)) continue;
            const diff = due - nowMs;
            if (diff > 0 && diff <= DAY) notifyTaskDueSoon(t.title, due, t.id);
            else if (diff < 0 && Math.abs(diff) < 7 * DAY) notifyTaskOverdue(t.title, due, t.id);
          }
        }
      } catch { }
    };
    checkReminders();
    const timer = setInterval(checkReminders, 60000);
    return () => clearInterval(timer);
  }, [hydrated, settings.notifications, (settings as any).event_task, events, plannedSessions, taskPresentationRef.current]);

  // Pause audio when closing window
  useEffect(() => {
    const handleBeforeUnload = () => {
      globalAudio.pause();
      if (debounceTimerRef.current) { clearTimeout(debounceTimerRef.current); debounceTimerRef.current = null; }
      const savedIsPlaying = false;
      void saveBeforeUnloadRef.current?.(savedIsPlaying).catch(e=>console.error("No se pudo guardar al cerrar:",e));
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, []);

  const saveBeforeUnloadRef = useRef<((overrideIsPlaying?: boolean, keepTimerActive?: boolean) => Promise<void>) | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [latestJsonRef]=useState(lazyJsonSnapshot);
  useEffect(()=>()=>{if(debounceTimerRef.current)clearTimeout(debounceTimerRef.current);},[]);
  // Flush síncrono al cerrar/ocultar: si la app se cierra antes del debounce de 300ms
  // (o IDB falla por cuota), el localStorage queda con el ÚLTIMO estado y la carga
  // por "frescura" lo restaura — así las sesiones de estudio nunca se pierden.
  useEffect(() => {
    const flush = () => {
      try {
        if (sessionStorage.getItem('owa_restore_pending')) return;
      } catch { /* noop */ }
      if (latestJsonRef.current) {
        try { localStorage.setItem(STORAGE_KEY, latestJsonRef.current); } catch { /* noop */ }
      }
    };
    window.addEventListener('beforeunload', flush);
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('beforeunload', flush);
      window.removeEventListener('pagehide', flush);
    };
  }, []);
  const closePendingRef=useRef(false),closeApprovedRef=useRef(false);
  useEffect(()=>{
    if(!isTauri())return;
    let disposed=false;let unlisten:(()=>void)|undefined;
    void import('@tauri-apps/api/window').then(async({getCurrentWindow})=>{
      const window=getCurrentWindow();
      const stop=await window.onCloseRequested(async event=>{
        if(closeApprovedRef.current)return;
        event.preventDefault();
        if(closePendingRef.current)return;
        closePendingRef.current=true;
        try {
          globalAudio.pause();setIsTimerActive(false);
          if(debounceTimerRef.current){clearTimeout(debounceTimerRef.current);debounceTimerRef.current=null;}
          await saveBeforeUnloadRef.current?.(false);
          closeApprovedRef.current=true;
          await window.close();
        } catch {
          closeApprovedRef.current=false;
          addNotification('No se pudo guardar el último cambio. La ventana permanece abierta para volver a intentarlo.','error');
        } finally {closePendingRef.current=false;}
      });
      if(disposed)stop();else unlisten=stop;
    }).catch(()=>{});
    return()=>{disposed=true;unlisten?.();};
  },[addNotification]);
  saveBeforeUnloadRef.current = async (overrideIsPlaying?: boolean, keepTimerActive = false) => {
    if (!hydrated) return;
    try { if(sessionStorage.getItem('owa_restore_pending'))return; } catch {}
    // Editors patch latestJsonRef synchronously before the last durable write.
    window.dispatchEvent(new Event('apheka:flush-editors'));
    const raw=latestJsonRef.current;
    if(!raw)return;
    const snapshot=JSON.parse(raw);
    const youtubeDuration=youtubeVideoUrl?generalYtControl.getDuration?.():0,youtubeTime=youtubeVideoUrl?generalYtControl.getTime?.():undefined;
    const liveProgress=youtubeDuration&&youtubeDuration>0&&Number.isFinite(youtubeTime)?Math.max(0,Math.min(1,youtubeTime!/youtubeDuration)):globalAudio.duration && Number.isFinite(globalAudio.duration) && globalAudio.duration>0 ? globalAudio.currentTime/globalAudio.duration : musicProgress;
    const json=JSON.stringify({...snapshot,_savedAt:nextSavedAt(),isTimerActive:keepTimerActive ? isTimerActive : false,isPlayingMusic:overrideIsPlaying ?? isPlayingMusic,musicProgress:liveProgress,musicDuration});
    latestJsonRef.current=json;
    let mirrored=false;
    try {localStorage.setItem(STORAGE_KEY,json);mirrored=localStorage.getItem(STORAGE_KEY)===json;} catch {}
    const writes:Promise<unknown>[]=[set(STORAGE_KEY,json)];
    if(isTauri())writes.push(persistWorkspaceDisk(json));
    const result=await Promise.allSettled(writes);
    if(!mirrored && result.every(r=>r.status==='rejected'))throw new Error('No storage accepted the closing snapshot');
    try {
      if (currentTrackIdRef.current) {
        localStorage.setItem('owa_current_track_id', currentTrackIdRef.current);
        localStorage.setItem('owa_music_progress', String(liveProgress));
        localStorage.setItem('owa_music_duration', String(musicDuration));
      } else {
        localStorage.removeItem('owa_current_track_id');
        localStorage.removeItem('owa_music_progress');
        localStorage.removeItem('owa_music_duration');
      }
    } catch {}
  };

  // Ã¢â€â‚¬Ã¢â€â‚¬ TASKS Ã¢â€â‚¬Ã¢â€â‚¬
  const addTask = useCallback((task: Omit<Task, 'id' | 'createdAt' | 'status' | 'subtasks' | 'files' | 'notes' | 'apuntes' | 'studyTime'> & { notes?: string; apuntes?: string; files?: TaskFile[]; subtasks?: SubTask[] }) => {
    const newTask: Task = {
      ...task,
      id: Date.now().toString() + Math.random().toString(36).substr(2, 5),
      createdAt: new Date().toISOString(),
      status: 'inicio',
      subtasks: prepareTaskSteps(taskMinutes(task.estimatedMinutes),task.title,task.subtasks||[]),
      files: task.files || [],
      notes: task.notes || '',
      apuntes: task.apuntes || '',
      studyTime: 0
    };
    setTasks(prev => {
      if (task.googleTaskId && prev.some(existing => existing.googleTaskId === task.googleTaskId)) {
        return prev;
      }
      return [...prev, newTask];
    });
    setCourses(prev => prev.map(c => c.name === task.course ? { ...c, totalTasks: c.totalTasks + 1 } : c));
  }, []);

  const clearAllTasks = useCallback(() => {
    setTasks([]);
    setCourses(prev => prev.map(c => ({ ...c, totalTasks: 0, completedTasks: 0 })));
  }, []);

  const tasksRef = useRef(tasks);
  useEffect(() => { tasksRef.current = tasks; });

  // Refleja en Google Tasks el estado de una tarea vinculada (completar / reactivar)
  async function pushTaskStatusToGoogle(task: Task) {
    if (!googleConnectedRef.current || !task.googleTaskId) return;
    try {
      const { createDefaultList, updateTaskStatus } = await import('../lib/google/tasks');
      const listId = await createDefaultList();
      await updateTaskStatus(listId, task.googleTaskId, task.status === 'completado');
    } catch (e) { console.error('Push task status to Google failed:', e); }
  }

  const deleteCompletedTasks = useCallback(() => {
    setTasks(prev => prev.filter(t => t.status !== 'completado'));
    addNotification('Tareas completadas eliminadas', 'success');
  }, []);

  const deleteOldCompletedTasks = useCallback(() => {
    const twoMonthsAgo = new Date();
    twoMonthsAgo.setMonth(twoMonthsAgo.getMonth() - 2);
    setTasks(prev => {
      const toDelete = prev.filter(t => t.status === 'completado' && t.completedAt && new Date(t.completedAt) < twoMonthsAgo);
      if (toDelete.length > 0) {
        setTimeout(() => addNotification(`${toDelete.length} tareas antiguas eliminadas automáticamente`, 'info'), 100);
      }
      return prev.filter(t => !(t.status === 'completado' && t.completedAt && new Date(t.completedAt) < twoMonthsAgo));
    });
  }, []);

  const reorderTasks = useCallback((taskIds: string[]) => {
    setTasks(prev => {
      const result = taskIds.map((id, i) => {
        const t = prev.find(x => x.id === id);
        return t ? { ...t, sortOrder: i } : null;
      }).filter(Boolean) as Task[];
      const remaining = prev.filter(t => !taskIds.includes(t.id));
      return [...result, ...remaining];
    });
  }, []);

  const updateTask = useCallback((id: string, updates: Partial<Task>, syncGoogle = true) => {
    const old=tasksRef.current.find(t=>t.id===id);
    if(!old)return;
    if(updates.estimatedMinutes!==undefined){const estimatedMinutes=taskMinutes(updates.estimatedMinutes),subtasks=prepareTaskSteps(estimatedMinutes,updates.title||old.title,updates.subtasks||old.subtasks);updates={...updates,estimatedMinutes:subtasks.length?subtasks.reduce((sum,s)=>sum+(s.estimatedMinutes||0),0):estimatedMinutes,subtasks};}
    const next={...old,...updates};
    if(updates.status!==undefined && updates.status!==old.status) next.completedAt=updates.status==='completado'?new Date().toISOString():undefined;
    setTasks(prev => prev.map(t => t.id === id ? { ...t, ...updates, ...(updates.status!==undefined ? {completedAt:next.completedAt} : {}) } : t));
    if(next.course!==old.course || next.status!==old.status) setCourses(prev=>prev.map(c=>{
      const totalDelta=Number(c.name===next.course)-Number(c.name===old.course);
      const doneDelta=Number(c.name===next.course&&next.status==='completado')-Number(c.name===old.course&&old.status==='completado');
      return totalDelta||doneDelta?{...c,totalTasks:Math.max(0,c.totalTasks+totalDelta),completedTasks:Math.max(0,c.completedTasks+doneDelta)}:c;
    }));
    if (syncGoogle && updates.status && updates.status !== old.status) {
      const current = tasksRef.current.find(t => t.id === id);
      if (current) void pushTaskStatusToGoogle({ ...current, ...updates });
    }
  }, []);

  const deleteTask = useCallback((id: string) => {
    const task=tasksRef.current.find(t=>t.id===id);
    if(!task)return;
    setTasks(prev=>prev.filter(t=>t.id!==id));
    setCourses(pc=>pc.map(c=>c.name===task.course?{...c,totalTasks:Math.max(0,c.totalTasks-1),completedTasks:task.status==='completado'?Math.max(0,c.completedTasks-1):c.completedTasks}:c));
  }, []);

  const toggleTaskStatus = useCallback((id: string) => {
    const current = tasksRef.current.find(t => t.id === id);
    if(!current)return;
    updateTask(id,{status:current.status==='inicio'?'progreso':current.status==='progreso'?'completado':'inicio'});
  }, [updateTask]);

  const addSubTask = useCallback((taskId: string, title: string) => {
    const id=crypto.randomUUID();
    setTasks(prev => prev.map(t => t.id === taskId ? { ...t, ...appendTaskStep(t,{id,title,done:false}) } : t));
  }, []);

  const toggleSubTask = useCallback((taskId: string, subId: string) => {
    setTasks(prev => prev.map(t => t.id === taskId ? { ...t, subtasks: t.subtasks.map(s => s.id === subId ? { ...s, done: !s.done } : s) } : t));
  }, []);

  const deleteSubTask = useCallback((taskId: string, subId: string) => {
    setTasks(prev => prev.map(t => {if(t.id!==taskId)return t;const subtasks=t.subtasks.filter(s=>s.id!==subId);return {...t,subtasks,...(subtasks.length&&subtasks.every(s=>s.estimatedMinutes)?{estimatedMinutes:subtasks.reduce((sum,s)=>sum+s.estimatedMinutes!,0)}:{})};}));
  }, []);

  const addTaskFile = useCallback((taskId: string, file: Omit<TaskFile, 'id'>) => {
    setTasks(prev => prev.map(t => t.id === taskId ? { ...t, files: [...t.files, { ...file, id: Date.now().toString() }] } : t));
  }, []);

  const removeTaskFile = useCallback((taskId: string, fileId: string) => {
    setTasks(prev => prev.map(t => t.id === taskId ? { ...t, files: t.files.filter(f => f.id !== fileId) } : t));
  }, []);

  const incrementTaskStudyTime = useCallback((taskId: string) => {
    setTasks(prev => prev.map(t => t.id === taskId ? { ...t, studyTime: studySeconds(t.studyTime) + 1 } : t));
  }, []);

  // Ã¢â€â‚¬Ã¢â€â‚¬ NOTES Ã¢â€â‚¬Ã¢â€â‚¬
  const addNote = useCallback((note: Omit<Note, 'id' | 'createdAt' | 'updatedAt'>) => {
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    // Robustez de escritura: normaliza lo que entra al estado — nunca un título
    // en blanco ni contenido con solo markup/espacios.
    const clean = {
      ...note,
      title: (note.title || '').trim() || 'Sin título',
      content: note.content || '',
      subtitle: (note.subtitle || '').trim(),
    };
    setNotes(prev => [...prev, { ...clean, id, createdAt: now, updatedAt: now }]);
    return id;
  }, []);

  const updateNote = useCallback((id: string, updates: Partial<Note>) => {
    setNotes(prev => {
      const note = prev.find(n => n.id === id);
      if (!note) return prev;
      // No re-escribe si nada cambió de verdad (evita updatedAt saltando sin motivo)
      const touches = Object.keys(updates) as (keyof Note)[];
      const unchanged = touches.every(k => String(note[k] ?? '') === String((updates as any)[k] ?? ''));
      if (unchanged) return prev;
      const clean = { ...updates } as Partial<Note>;
      if (clean.title !== undefined) clean.title = (clean.title || '').trim() || 'Sin título';
      if (clean.subtitle !== undefined) clean.subtitle = (clean.subtitle || '').trim();
      return prev.map(n => n.id === id ? { ...n, ...clean, updatedAt: new Date().toISOString() } : n);
    });
  }, []);

  const updateNoteVisual = useCallback((id: string, updates: Partial<Note>) => {
    setNotes(prev => {
      const note = prev.find(n => n.id === id);
      if (!note) return prev;
      return prev.map(n => n.id === id ? { ...n, ...updates } : n);
    });
  }, []);

  const deleteNote = useCallback((id: string) => {
    setNotes(prev => prev.map(n => n.id === id ? { ...n, deletedAt: new Date().toISOString() } : n));
  }, []);

  const restoreNote = useCallback((id: string) => {
    setNotes(prev => prev.map(n => n.id === id ? { ...n, deletedAt: undefined } : n));
  }, []);

  const permanentlyDeleteNote = useCallback((id: string) => {
    setNotes(prev => prev.filter(n => n.id !== id));
  }, []);

  const flushNoteContent = useCallback((noteId: string, content: string, title?: string) => {
    try { if (sessionStorage.getItem('owa_restore_pending')) return; } catch {}
    const stamp = new Date().toISOString();
    const clean = normalizeEditorHtml(content || '');
    setNotes(prev => prev.some(n => n.id === noteId) ? prev.map(n => n.id === noteId ? { ...n, content: clean, ...(typeof title === 'string' ? { title: (title || '').trim() || 'Sin título' } : {}), updatedAt: stamp } : n) : prev);
    try {
      const raw = latestJsonRef.current;
      if (!raw) return;
      const data = JSON.parse(raw);
      if (!Array.isArray(data.notes)) return;
      const idx = data.notes.findIndex((n: any) => n && n.id === noteId);
      if (idx === -1) return;
      const updated = { ...data.notes[idx], content: clean, updatedAt: stamp };
      if (typeof title === 'string') updated.title = title;
      data.notes[idx] = updated;
      data._savedAt = nextSavedAt();
      const json = JSON.stringify(data);
      latestJsonRef.current = json;
      try { localStorage.setItem(STORAGE_KEY, json); } catch { }
      try { if (json.length <= 1_000_000) localStorage.setItem('owa_studio_data_backup', json); } catch { }
    } catch { }
  }, [nextSavedAt]);

  const addNoteFolder = useCallback((folder: Omit<NoteFolder, 'id'>) => {
    const id=crypto.randomUUID();
    setNoteFolders(prev => [...prev, { ...folder, id, sortOrder: prev.length }]);
  }, []);

  const deleteNoteFolder = useCallback((id: string) => {
    setNoteFolders(prev => prev.filter(f => f.id !== id));
    setNotes(prev => prev.map(n => n.folderId === id ? { ...n, folderId: undefined, course: 'Sin carpeta', courseColor: 'var(--text-muted)' } : n));
  }, []);

  const reorderFolders = useCallback((folderIds: string[]) => {
    setNoteFolders(prev => {
      const result = folderIds.map((id, i) => {
        const f = prev.find(x => x.id === id);
        return f ? { ...f, sortOrder: i } : null;
      }).filter(Boolean) as NoteFolder[];
      const remaining = prev.filter(f => !folderIds.includes(f.id));
      return [...result, ...remaining];
    });
  }, []);

  const reorderNotes = useCallback((noteIds: string[]) => {
    setNotes(prev=>reorderNoteSubset(prev,noteIds));
  },[]);

  const updateNoteFolder = useCallback((id: string, updates: Partial<NoteFolder>) => {
    setNoteFolders(prev => prev.map(f => f.id === id ? { ...f, ...updates } : f));
  }, []);

  const duplicateNote = useCallback((noteId: string): string | null => {
    const original = notes.find(n => n.id === noteId);
    if (!original) return null;
    const now = new Date().toISOString();
    const newId = crypto.randomUUID();
    const { id, createdAt, updatedAt, ...rest } = original;
    const baseTitle = rest.title.replace(/\s*\(Copia(?: \d+)?\)\s*$/i, '').trim();
    const copies = notes.filter(n => n.title.startsWith(baseTitle) && n.title.match(/\(Copia(?: \d+)?\)/i));
    const copyNums = copies.map(n => {
      const m = n.title.match(/\(Copia\s*(\d+)\)/i);
      return m ? parseInt(m[1], 10) : 1;
    }).sort((a, b) => b - a);
    const nextNum = copyNums.length > 0 ? copyNums[0] + 1 : '';
    const newTitle = `${baseTitle} (Copia${nextNum ? ` ${nextNum}` : ''})`;
    setNotes(prev => [...prev, { ...rest, id: newId, title: newTitle, createdAt: now, updatedAt: now }]);
    return newId;
  }, [notes]);

  // â”€â”€ COURSES â”€â”€
  const addCourse = useCallback((course: Omit<Course, 'id' | 'sortOrder'> & { id?: string }) => {
    const newId = course.id || crypto.randomUUID();
    const cleanItems = (arr: any) => (Array.isArray(arr) ? arr : []).filter((x: any) => !!x && typeof x === 'object');
    setCourses(prev => {
      const newCourse: Course = { ...course, id: newId, sortOrder: prev.length, studyTopics: cleanItems(course.studyTopics), groups: cleanItems(course.groups) };
      return [...prev, newCourse];
    });
    // Keep this outside the state updater: React may evaluate it twice.
    setNoteFolders(pf => pf.some(f=>f.courseId===newId) ? pf : [...pf, { id: `f-${newId}`, name: course.name, color: course.color, courseId: newId, isManual: false }]);
    return newId;
  }, []);

  const updateCourse = useCallback((id: string, updates: Partial<Course>) => {
    const cleanItems = (arr: any) => (Array.isArray(arr) ? arr : []).filter((x: any) => !!x && typeof x === 'object');
    const old=coursesLiveRef.current.find(c=>c.id===id);
    if(!old)return;
    const coverReplaced=!Object.prototype.hasOwnProperty.call(updates,'coverOriginal')&&
      ((Object.prototype.hasOwnProperty.call(updates,'coverUrl')&&updates.coverUrl!==old.coverUrl)||(Object.prototype.hasOwnProperty.call(updates,'coverImage')&&updates.coverImage!==old.coverImage));
    if(updates.name!==undefined||updates.color!==undefined) {
      setTasks(pt=>pt.map(t=>t.course===old.name?{...t,course:updates.name??t.course,courseColor:updates.color??t.courseColor}:t));
      setNotes(pn=>pn.map(n=>n.course===old.name?{...n,course:updates.name??n.course,courseColor:updates.color??n.courseColor}:n));
    }
    setCourses(prev => prev.map(c => c.id === id ? {
        ...c,
        ...(coverReplaced?{coverOriginal:undefined,coverCrop:undefined}:{}),
        ...updates,
        ...(updates.studyTopics !== undefined && { studyTopics: cleanItems(updates.studyTopics) }),
        ...(updates.groups !== undefined && { groups: cleanItems(updates.groups) }),
      } : c));
    if (updates.name || updates.color) {
      setNoteFolders(prev => prev.map(f =>
        f.courseId === id ? { ...f, ...(updates.name && { name: updates.name }), ...(updates.color && { color: updates.color }) } : f
      ));
    }
  }, []);

  const deleteCourse = useCallback((id: string) => {
    const course=coursesLiveRef.current.find(c=>c.id===id);
    if(!course)return;
    setTasks(pt=>pt.filter(t=>t.course!==course.name));
    setNotes(pn=>pn.filter(n=>n.course!==course.name));
    setNoteFolders(pf=>pf.filter(f=>f.courseId!==id));
    setPlannedSessions(ps=>ps.filter(s=>s.courseId!==id));
    setCourses(prev=>prev.filter(c=>c.id!==id));
  }, []);

  const reorderCourses = useCallback((courseIds: string[]) => {
    setCourses(prev => {
      const result = courseIds.map((id, i) => {
        const c = prev.find(x => x.id === id);
        return c ? { ...c, sortOrder: i } : null;
      }).filter(Boolean) as Course[];
      return result.length === courseIds.length ? result : prev;
    });
  }, []);

  // Ã¢â€â‚¬Ã¢â€â‚¬ EVENTS Ã¢â€â‚¬Ã¢â€â‚¬
  const addEvent = useCallback((event: Omit<ScheduleEvent, 'id'>) => {
    const id = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : Date.now().toString() + Math.random().toString(36).slice(2, 7);
    setEvents(prev => {
      if (event.googleEventId && prev.some(existing => existing.googleEventId === event.googleEventId)) {
        return prev;
      }
      return [...prev, { ...event, id }];
    });
  }, []);

  const updateEvent = useCallback((id: string, updates: Partial<ScheduleEvent>) => {
    setEvents(prev => prev.map(e => e.id === id ? { ...e, ...updates } : e));
  }, []);

  const deleteEvent = useCallback((id: string) => {
    setEvents(prev => prev.filter(e => e.id !== id));
  }, []);

  // â”€â”€ HABITS â”€â”€
  const addHabit = useCallback((name: string, options?: Pick<Habit, 'metricKind'|'dailyGoal'>) => {
    const newHabit: Habit = {
      id: Date.now().toString() + Math.random().toString(36).substr(2, 5),
      name: name.trim(),
      ...options,
      completedOn: [],
      order: habits.length,
    };
    setHabits(prev => [...prev, newHabit]);
  }, [habits.length]);

  const updateHabit = useCallback((id: string, updates: Partial<Habit>) => {
    setHabits(prev => prev.map(h => h.id === id ? { ...h, ...updates } : h));
  }, []);

  const recordHabitMetric = useCallback((kind: HabitMetric, date: string, delta: number, habitId?: string, name?: string) => {
    if (!Number.isFinite(delta) || delta === 0) return;
    const id = crypto.randomUUID();
    setHabits(previous => {
      const index = previous.findIndex(habit =>
        !habit.isArchived && habit.metricKind === kind && (!habitId || habit.id === habitId)
      );
      if (index >= 0) {
        const next = previous.slice();
        next[index] = recordMetricAmount(next[index], kind, date, delta);
        return next;
      }
      if (habitId || delta < 0) return previous;
      const metric = habitMetrics[kind];
      const habit: Habit = {
        id, name: name?.trim() || metric.name, metricKind: kind, dailyGoal: metric.goal,
        order: previous.length, completedOn: [],
      };
      return [...previous, recordMetricAmount(habit, kind, date, delta)];
    });
  }, []);

  const deleteHabit = useCallback((id: string) => {
    setHabits(prev => prev.filter(h => h.id !== id));
  }, []);

  // Ã¢â€â‚¬Ã¢â€â‚¬ MUSIC Ã¢â€â‚¬Ã¢â€â‚¬
  // Alta unificada: evita duplicados por ruta original (filePath) o URL.
  // Sin efectos secundarios dentro del updater (StrictMode lo ejecuta dos veces).
  const addTrack = useCallback((track: Omit<Track, 'id'>) => {
    const key = track.filePath || track.url || '';
    if (key) {
      const existing = tracksRef.current.find(t => (t.filePath || t.url || '') === key);
      if (existing) {if(existing.librarySaved===false&&track.librarySaved!==false){const promoted={...existing,librarySaved:true};tracksRef.current=tracksRef.current.map(t=>t.id===existing.id?promoted:t);setTracks(prev=>prev.map(t=>t.id===existing.id?{...t,librarySaved:true}:t));void saveTrackMetadata(promoted).catch(()=>{});}return existing.id;}
    }
    const id = crypto.randomUUID();
    const cleanedTitle = cleanMusicDisplayText((track.title || '').trim().replace(/\.(mp3|m4a|wav|ogg|flac|aac|opus|webm|wma|mp4|aiff|ape)$/i, '').trim()) || track.title;
    const cleanedArtist = cleanMusicDisplayText(track.artist) || track.artist;
    const newTrack: Track = { ...track, title: cleanedTitle, artist: cleanedArtist, ...(track.isFavorite?{librarySaved:true}:{}), id };
    tracksMutationCountRef.current += 1;
    tracksRef.current=[...tracksRef.current,newTrack];
    setTracks(prev => [...prev, newTrack]);
    saveTrackMetadata(newTrack).catch((e: any) => console.error('Error saving track:', e));
    // Auto-enrich missing cover or unknown/uploader artist in background (skip bulk non-library catalog inserts so scrolling covers resolve cleanly without network congestion)
    const isCatalogTrackWithArt = newTrack.librarySaved === false && Boolean(newTrack.title && newTrack.artist && newTrack.coverUrl && !isUnknownArtist(newTrack.artist) && !isJunkUploaderArtist(newTrack.artist));
    if (!isCatalogTrackWithArt && ((!newTrack.coverImage && !isOfficialSquareCoverUrl(newTrack.coverUrl)) || isUnknownArtist(newTrack.artist) || isJunkUploaderArtist(newTrack.artist))) {
      void enrichTrackMetadata(newTrack, { allowOnline: !playbackSettingsRef.current.musicOffline })
        .then(({ patch, changed }) => {
          if (!changed) return;
          const live = tracksRef.current.find(t => t.id === id);
          if (!live) return;
          const merged = mergeTrackPatch(live, patch);
          tracksRef.current = tracksRef.current.map(t => t.id === id ? merged : t);
          setTracks(prev => prev.map(t => t.id === id ? merged : t));
          void saveTrackMetadata(merged).catch(() => {});
        })
        .catch(() => {});
    }
    return id;
  }, []);

  // Si cambia el título de una canción local, su archivo en la carpeta propia
  // se renombra igual (solo el título) para que la carpeta siempre refleje
  // los datos. Si el renombrado falla, se conserva la ruta anterior
  // (la canción sigue sonando). `skipRename` es para importaciones masivas:
  // los renombres los hace después "Normalizar nombres" de una vez.
  const updateTrack = useCallback(async (id: string, updates: Partial<Track>, skipRename = false) => {
    const current = tracksRef.current.find(t => t.id === id);
    if (!current) return;
    let updated = mergeTrackPatch(current, { ...updates,
      ...(updates.isFavorite===true?{librarySaved:true}:updates.librarySaved===false?{isFavorite:false}:{}) });
    const nameChanged =
      !skipRename &&
      current.source === 'local' &&
      Boolean(current.audioFile) &&
      (updates.title !== undefined || updates.artist !== undefined) &&
      (updated.title !== current.title || updated.artist !== current.artist);
    if (nameChanged && isTauri()) {
      try {
        const ext = (updated.url || current.url || 'mp3').split('.').pop() || 'mp3';
        const taken = new Set(
          tracksRef.current.filter(t => t.id !== id).map(t => (t.audioFile || '').toLowerCase()).filter(Boolean)
        );
        const fileName = buildAudioFileName(updated.artist, updated.title, ext, taken);
        const oldBase = current.audioFile || '';
        if (fileName && oldBase && fileName !== oldBase) {
          const newFull = await renameAudioInStorage(oldBase, fileName);
          updated = { ...updated, url: newFull, audioFile: fileName };
        }
      } catch { /* se conserva la ruta anterior */ }
    }
    const latest = tracksRef.current.find(t => t.id === id);
    if (!latest) return;
    if (latest !== current) updated = mergeTrackPatch(latest, {
      ...updates,
      ...(updated.audioFile !== current.audioFile ? { audioFile: updated.audioFile, url: updated.url } : {}),
      ...(updates.isFavorite===true?{librarySaved:true}:updates.librarySaved===false?{isFavorite:false}:{})
    });
    tracksMutationCountRef.current += 1;
    tracksRef.current=tracksRef.current.map(t=>t.id===id?updated:t);
    setTracks(prev => prev.map(t => t.id === id ? updated : t));
    saveTrackMetadata(updated).catch((e: any) => console.error('Error saving track metadata:', e));
  }, []);

  const deleteTracksInternal = useCallback(async (rawIds: string[]): Promise<number> => {
    const idSet = new Set(
      rawIds.filter((tid): tid is string => typeof tid === 'string' && tid.trim().length > 0)
    );
    if (idSet.size === 0) return 0;

    const doomedList = tracksRef.current.filter(t => idSet.has(t.id));
    recordDeletedTrackIds(idSet);

    if (currentTrackIdRef.current && idSet.has(currentTrackIdRef.current)) {
      currentTrackIdRef.current = null;
      activePlaySessionIdRef.current = null;
      loadingTrackIdRef.current = null;
      loadedTrackIdRef.current = null;
      autoPlayRef.current = false;
      restoreSeekRef.current = null;
      restoreDurationRef.current = null;
      resumePlaybackRef.current = null;
      generalYtControl.directAudioTrackId = undefined;
      generalYtControl.directAudioPending = undefined;
      generalYtControl.pendingSeek = undefined;
      try { generalYtControl.pauseVideo?.(); } catch { /* noop */ }
      if (currentBlobUrlRef.current) {
        try { URL.revokeObjectURL(currentBlobUrlRef.current); } catch { /* noop */ }
        currentBlobUrlRef.current = null;
      }
      intentionalPauseRef.current = true;
      try {
        globalAudio.pause();
        globalAudio.removeAttribute('src');
        globalAudio.load();
      } catch { /* noop */ }
      intentionalPauseRef.current = false;
      setCurrentTrackId(null);
      setIsPlayingMusic(false);
      setIsAudioLoading(false);
      setMusicProgress(0);
      setMusicDuration(0);
      setYoutubeVideoUrl(null);
      try {
        localStorage.removeItem('owa_current_track_id');
        localStorage.removeItem('owa_music_progress');
        localStorage.removeItem('owa_music_duration');
      } catch { /* noop */ }
    }

    if (coverModalTrackIdRef.current && idSet.has(coverModalTrackIdRef.current)) {
      coverModalTrackIdRef.current = null;
      setCoverModalTrackId(null);
    }

    tracksMutationCountRef.current += 1;
    const nextTracks = tracksRef.current.filter(t => !idSet.has(t.id));
    tracksRef.current = nextTracks;
    setTracks(nextTracks);

    const nextPlaylists = playlistsRef.current.map(list =>
      list.trackIds.some(tid => idSet.has(tid))
        ? { ...list, trackIds: list.trackIds.filter(tid => !idSet.has(tid)) }
        : list
    );
    playlistsRef.current = nextPlaylists;
    setPlaylists(nextPlaylists);

    const nextArtists = artistsRef.current.map(artist => {
      const hasTrack =
        artist.trackIds?.some(tid => idSet.has(tid)) ||
        artist.catalogTrackIds?.some(tid => idSet.has(tid)) ||
        artist.excludedTrackIds?.some(tid => idSet.has(tid));
      if (!hasTrack) return artist;
      return {
        ...artist,
        trackIds: artist.trackIds?.filter(tid => !idSet.has(tid)),
        catalogTrackIds: artist.catalogTrackIds?.filter(tid => !idSet.has(tid)),
        excludedTrackIds: artist.excludedTrackIds?.filter(tid => !idSet.has(tid)),
      };
    });
    if (nextArtists.some((artist, index) => artist !== artistsRef.current[index])) commitSavedArtists(nextArtists);

    const nextQueue = musicQueueRef.current.filter(tid => !idSet.has(tid));
    musicQueueRef.current = nextQueue;
    setMusicQueue(nextQueue);

    const nextUpNext = upNextQueueRef.current.filter(tid => !idSet.has(tid));
    upNextQueueRef.current = nextUpNext;
    setUpNextQueue(nextUpNext);
    try { localStorage.setItem('west_up_next_queue_v1', JSON.stringify(nextUpNext)); } catch { /* noop */ }

    const nextHistory = trackHistoryRef.current.filter(tid => !idSet.has(tid));
    trackHistoryRef.current = nextHistory;
    setTrackHistory(nextHistory);
    try { localStorage.setItem('owa_music_recent_ids_v1', JSON.stringify(nextHistory.slice(0, 50))); } catch { /* noop */ }
    removeRecentMusicPlays(idSet);

    const nextCounts = { ...playCountsRef.current };
    let countsChanged = false;
    for (const delId of idSet) {
      if (delId in nextCounts) {
        delete nextCounts[delId];
        countsChanged = true;
      }
    }
    if (countsChanged) {
      playCountsRef.current = nextCounts;
      setPlayCounts(nextCounts);
    }

    const curTraversal = musicTraversalRef.current;
    if (curTraversal.back.some(tid => idSet.has(tid)) || curTraversal.forward.some(tid => idSet.has(tid))) {
      const nextTraversal: MusicTraversal = {
        back: curTraversal.back.filter(tid => !idSet.has(tid)),
        forward: curTraversal.forward.filter(tid => !idSet.has(tid)),
      };
      musicTraversalRef.current = nextTraversal;
      setMusicTraversal(nextTraversal);
    }

    let cycleChanged = false;
    for (const delId of idSet) {
      if (cyclePlayedRef.current.delete(delId)) cycleChanged = true;
    }
    if (cycleChanged) setMusicCyclePlayed(Array.from(cyclePlayedRef.current));

    const source = queueSourceRef.current;
    if (source?.pool.some(tid => idSet.has(tid))) {
      const nextSource = { ...source, pool: source.pool.filter(tid => !idSet.has(tid)) };
      queueSourceRef.current = nextSource;
      setQueueSource(nextSource);
      rememberQueueSource(nextSource);
    }

    // Flush mirrors & strip legacy localStorage track lists immediately so a fast reload never resurrects deleted tracks.
    flushTracksMirrorNow(nextTracks);
    collectionsMutationCountRef.current += 1;
    writeMirroredState('music_collections', 'west_music_collections_v1', {
      playlists: nextPlaylists,
      artists: nextArtists,
    });
    for (const key of ['owa_studio_data', 'owa_studio_data_backup']) {
      try {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        let dirty = false;
        if (Array.isArray(parsed?.tracks)) {
          delete parsed.tracks;
          dirty = true;
        }
        if (parsed?.currentTrackId && idSet.has(parsed.currentTrackId)) {
          parsed.currentTrackId = null;
          parsed.youtubeVideoUrl = null;
          parsed.musicProgress = 0;
          parsed.musicDuration = 0;
          dirty = true;
        }
        if (dirty) {
          localStorage.setItem(key, JSON.stringify(parsed));
        }
      } catch { /* ignore */ }
    }

    const persistenceOps: Promise<unknown>[] = [
      removeTracksFromLegacyAllTracks(idSet),
    ];
    for (const delId of idSet) {
      persistenceOps.push(deleteTrackMetadata(delId));
      persistenceOps.push(deleteTrackFileFromDB(delId));
    }
    // Two entries may share one file: it stays while any song still plays it.
    const samePath = (path?: string) => normalizeLocalPath(path || '').toLowerCase();
    const inUse = new Set(nextTracks.flatMap(track => [track.url, track.localAudioPath, track.audioFile].filter(Boolean).map(samePath)));
    for (const doomed of doomedList) {
      if ([doomed.url, doomed.localAudioPath, doomed.audioFile].some(path => path && inUse.has(samePath(path)))) continue;
      // Only remove managed audio copies inside AppData/music (never touch external user folders).
      const hasManagedCandidate = Boolean(
        doomed.audioFile ||
        (doomed.localAudioPath && /[/\\]music[/\\]/i.test(doomed.localAudioPath)) ||
        (doomed.url && /[/\\]music[/\\]/i.test(doomed.url))
      );
      if (hasManagedCandidate) {
        persistenceOps.push(removeAudioFromStorage(doomed.id, doomed.audioFile, [doomed.localAudioPath, doomed.url]));
      }
    }
    await Promise.allSettled(persistenceOps);
    return doomedList.length;
  }, [commitSavedArtists]);

  const deleteTrack = useCallback(async (id: string): Promise<boolean> => {
    const removed = await deleteTracksInternal([id]);
    return removed > 0;
  }, [deleteTracksInternal]);

  const toggleTrackFavorite = useCallback((id: string) => {
    const current = tracksRef.current.find(t => t.id === id);
    if (!current) return;
    const updated = { ...current, isFavorite: !current.isFavorite, ...(!current.isFavorite?{librarySaved:true}:{}) };
    tracksRef.current=tracksRef.current.map(track=>track.id===id?updated:track);
    setTracks(prev => prev.map(t => t.id === id ? updated : t));
    saveTrackMetadata(updated).catch((e: any) => console.error('Error saving track metadata:', e));
  }, []);

  // Repair older previews marked as favorites once, without scanning on playback ticks.
  useEffect(()=>{
    if(!hydrated)return;
    const repaired=tracksRef.current.filter(track=>track.isFavorite&&track.librarySaved===false);
    if(!repaired.length)return;
    const ids=new Set(repaired.map(track=>track.id));
    const next=tracksRef.current.map(track=>ids.has(track.id)?{...track,librarySaved:true}:track);
    tracksRef.current=next;setTracks(next);
    for(const track of next)if(ids.has(track.id))void saveTrackMetadata(track).catch(()=>{});
  },[hydrated]);

  const brunoSeparationStartedRef=useRef(false);
  useEffect(()=>{
    if(!hydrated||!musicMetadataLoadedRef.current||brunoSeparationStartedRef.current)return;
    brunoSeparationStartedRef.current=true;let disposed=false;
    void(async()=>{
      if(await get(BRUNO_SEPARATION_KEY)||disposed)return;
      const candidates=brunoLibrarySeparation(tracksRef.current,artists);let removed=0;const removedIds=new Set<string>();
      for(const candidate of candidates){
        if(disposed)return;
        // Recheck current user choices before each write; do not overwrite a new favorite or local file.
        const current=tracksRef.current.find(track=>track.id===candidate.id);
        const updated=current&&brunoLibrarySeparation([current],artists)[0];if(!updated)continue;
        tracksRef.current=tracksRef.current.map(track=>track.id===updated.id?updated:track);
        try{await saveTrackMetadata(updated);}catch(cause){
          tracksRef.current=tracksRef.current.map(track=>track===updated?current!:track);
          setTracks([...tracksRef.current]);throw cause;
        }
        removed++;removedIds.add(updated.id);
        if(removed%20===0){setTracks([...tracksRef.current]);await new Promise<void>(resolve=>setTimeout(resolve,0));}
      }
      if(disposed)return;
      if(removed%20!==0)setTracks([...tracksRef.current]);
      const source=queueSourceRef.current;
      if(source&&['Mis canciones','Tu biblioteca'].includes(source.name||'')){
        const next={...source,pool:source.pool.filter(id=>!removedIds.has(id))};queueSourceRef.current=next;setQueueSource(next);
        const queue=musicQueueRef.current.filter(id=>!removedIds.has(id));musicQueueRef.current=queue;setMusicQueue(queue);
      }
      await set(BRUNO_SEPARATION_KEY,{version:'6.26.2',completedAt:Date.now(),removed,kept:'favorites-and-local'});
      if(removed)addNotification(`Se retiraron ${removed} canciones vinculadas a Bruno Mars de Mis canciones. Tus favoritas y archivos locales se conservaron.`,'success');
    })().catch(()=>{if(!disposed)addNotification('No se completó la separación de Bruno Mars. Se reintentará al volver a abrir la aplicación.','error');});
    return()=>{disposed=true;};
  },[hydrated]);

  const clearAllMusicData = useCallback(() => {
    const doomedIds = tracksRef.current.map(t => t.id).filter(Boolean);
    if (doomedIds.length > 0) recordDeletedTrackIds(doomedIds);
    tracksMutationCountRef.current += 1;
    tracksRef.current = [];
    currentTrackIdRef.current = null;
    activePlaySessionIdRef.current = null;
    loadingTrackIdRef.current = null;
    loadedTrackIdRef.current = null;
    autoPlayRef.current = false;
    generalYtControl.directAudioTrackId = undefined;
    generalYtControl.directAudioPending = undefined;
    generalYtControl.pendingSeek = undefined;
    try { generalYtControl.pauseVideo?.(); } catch { /* noop */ }
    setTracks([]);
    setMusicQueue([]);
    musicQueueRef.current = [];
    setCurrentTrackId(null);
    setYoutubeVideoUrl(null);
    setIsPlayingMusic(false);
    setMusicProgress(0);
    setMusicDuration(0);
    try {
      localStorage.removeItem('owa_current_track_id');
      localStorage.removeItem('owa_music_progress');
      localStorage.removeItem('owa_music_duration');
    } catch { /* noop */ }
    if (globalAudio) {
      intentionalPauseRef.current = true;
      globalAudio.pause();
      globalAudio.removeAttribute('src');
      globalAudio.load();
      intentionalPauseRef.current = false;
    }
    flushTracksMirrorNow([]);
    saveAllTracks([]).catch(() => {});
    clearAllTracksMetadata().catch((e: any) => console.error('Error clearing track metadata:', e));
    clearAllTrackFiles().catch((e: any) => console.error('Error clearing track files:', e));
    clearAllAudioFiles().catch(() => {});
    // Persist stats immediately so they survive a crash/force-close before beforeunload
    set(MUSIC_STATS_KEY, JSON.stringify({
      musicListeningTime, musicListeningDate, dailyMusicTime,
    })).catch((e: any) => console.error('Error saving music stats after clear:', e));
    // Preserve all stats: dailyMusicTime, musicListeningTime, trackHistory, playCounts, artists
  }, [musicListeningTime, musicListeningDate, dailyMusicTime]);

  const exportMusicLibrary = useCallback(async (destDir: string): Promise<number> => {
    return exportMusicToDir(tracksRef.current, destDir);
  }, []);

  const importMusicLibrary = useCallback(async (srcDir: string): Promise<number> => {
    const result = await importMusicFromDir(srcDir);
    unmarkDeletedTrackIds(result.tracks.map(t => t.id));
    tracksMutationCountRef.current += 1;
    tracksRef.current = result.tracks;
    setTracks(result.tracks);
    for (const track of result.tracks) {
      await saveTrackMetadata(track).catch((e: any) => console.error('Error saving imported track:', e));
    }
    return result.imported;
  }, []);

  const playAudioInstance = useCallback((sessionId: string | null) => {
    if (!sessionId || activePlaySessionIdRef.current !== sessionId) return;
    if (!globalAudio.src) { setIsPlayingMusic(false); return; }
    
    if (globalAudio.ended) globalAudio.currentTime = 0;
    if (!globalAudio.paused) return;
    
    // If resuming paused state, don't auto-play
    if (resumeStayPausedRef.current) {
      resumeStayPausedRef.current = false;
      setIsPlayingMusic(false);
      return;
    }
    
    globalAudio.play().then(() => {
      if (activePlaySessionIdRef.current !== sessionId) {
        intentionalPauseRef.current = true;
        globalAudio.pause();
        intentionalPauseRef.current = false;
        return;
      }
      setIsPlayingMusic(true);
    }).catch((err) => {
      console.warn('[Audio] play() failed:', err.name, err.message);
      if (activePlaySessionIdRef.current === sessionId) {
        setIsPlayingMusic(false);
      }
    });
  }, []);

  const playAudioInstanceRef = useRef(playAudioInstance);
  useLayoutEffect(() => {
    playAudioInstanceRef.current = playAudioInstance;
  }, [playAudioInstance]);

  const importLocalTracks = useCallback(async (selectedPaths: string[]) => {
    if (!selectedPaths || selectedPaths.length === 0) return;

    setImportState({
      active: true,
      current: 0,
      total: selectedPaths.length,
      fileName: '',
      phase: 'loading_file',
      phaseProgress: 0,
      overallProgress: 0,
    });

    let imported = 0;
    const pathKey = (path: string) => {
      const normalized = path.replace(/\\/g, '/');
      return /^[a-z]:\/|^\/\//i.test(normalized) ? normalized.toLowerCase() : normalized;
    };
    const knownPaths = new Set(tracksRef.current.filter(track => track.source === 'local').map(track => pathKey(track.filePath || track.url || '')));
    
    for (let i = 0; i < selectedPaths.length; i++) {
      const path = selectedPaths[i];
      const name = path.split(/[/\\]/).pop() || 'Unknown';
      const identity = pathKey(path);
      if (knownPaths.has(identity)) continue;
      
      const updateProgress = (phase: ImportState['phase'], phaseProgress: number) => {
        const itemBudget = 100 / selectedPaths.length;
        const currentItemBase = (i * 100) / selectedPaths.length;
        const overallProgress = Math.round(currentItemBase + (phaseProgress * itemBudget) / 100);
        setImportState(prev => ({
          ...prev,
          current: i + 1,
          fileName: name,
          phase,
          phaseProgress,
          overallProgress,
        }));
      };

      try {
        // Phase 1: Loading/Reading file (ONCE ” avoid Windows Defender collisions)
        updateProgress('loading_file', 10);
        let fileData: Uint8Array | undefined;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const raw = await readFile(path);
            if (raw && (!(raw instanceof Uint8Array) || raw.length > 0)) {
              fileData = raw instanceof Uint8Array ? raw : new Uint8Array(raw as any);
              break;
            }
          } catch {
            if (attempt < 2) await new Promise(r => setTimeout(r, 500 * (attempt + 1)));
          }
        }
        if (!fileData) throw new Error('No se pudo leer el archivo (bloqueado por seguridad)');
        updateProgress('loading_file', 100);

        // Phase 2: Metadata Parsing (pass pre-read buffer)
        updateProgress('extracting_metadata', 10);
        const meta = await extractAudioMetadata(path, fileData);
        updateProgress('extracting_metadata', 100);

        // Phase 3: Duration from metadata (already extracted)
        updateProgress('validating_audio', 10);
        const duration = meta.duration || 0;
        updateProgress('validating_audio', 100);

        const fallbackName = titleFromAudioFilename(name);
        const tagArtist = cleanArtistName(meta.artist);
        const hasRealTagArtist = Boolean(tagArtist && !isJunkUploaderArtist(tagArtist));
        const splitFromFile = hasRealTagArtist ? {} : splitArtistTitle(meta.title || fallbackName);
        const trackTitle = toDisplayName(cleanMetadataTitle(meta.title || '')) || splitFromFile.title || toDisplayName(fallbackName) || fallbackName;
        const trackArtist = hasRealTagArtist ? toDisplayName(tagArtist) : (splitFromFile.artist || '');
        const trackDuration = duration || 0;
        const trackCoverImage = meta.coverUrl || undefined;

        // Generate ID and append to tracks
        const trackId = crypto.randomUUID();
        const normalizedPath = path.replace(/\\/g, '/');
        const newTrack: Track = {
          id: trackId,
          title: trackTitle,
          artist: trackArtist,
          duration: Math.round(trackDuration),
          source: 'local',
          url: normalizedPath,
          filePath: path,
          coverImage: trackCoverImage,
          isFavorite: false,
          listenedTime: 0
        };

        // Phase 4: Referencia directa por ruta en escritorio (0 bytes duplicados en AppData ni IndexedDB).
        updateProgress('saving_to_db', 10);
        if (!isTauri()) {
          await storeTrackFileInDB(trackId, path, fileData).catch(() => {});
        }
        await saveTrackMetadata(newTrack);
        updateProgress('saving_to_db', 100);

        knownPaths.add(identity);
        tracksMutationCountRef.current += 1;
        tracksRef.current = [...tracksRef.current, newTrack];
        setTracks(prev => [...prev, newTrack]);

        imported++;
      } catch (err) {
        console.error("Error importing track:", path, err);
        addNotification(`Error al procesar: ${name}`, 'error');
      }
    }

    setImportState({
      active: false,
      current: 0,
      total: 0,
      fileName: '',
      phase: 'finished',
      phaseProgress: 100,
      overallProgress: 100,
    });
    
    addNotification(`${imported} cancion(es) importada(s) correctamente`, 'success');
  }, []);

  // Normaliza rutas Windows ("C:\x\y.mp3" -> "C:/x/y.mp3"): el asset protocol
  // y el reproductor fallan con backslashes codificados (%5C).
  const normalizeLocalPath = (p: string): string => p.replace(/\\/g, '/');

  // --- Zero-copy: folder scan for audio files ---
  // Devuelve tracks SIN guardar (el llamador persiste una sola vez).
  // Límites anti-cuelgue: profundidad 8, máximo 2000 archivos.
  const scanFolderForAudio = useCallback(async (folderPath: string): Promise<Track[]> => {
    const { readDir } = await import('@tauri-apps/plugin-fs');
    const AUDIO_EXTS = new Set(['mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac', 'wma', 'opus', 'mp4', 'aiff', 'ape']);
    const found: Track[] = [];
    const seenPaths = new Set(tracksRef.current.map(t => normalizeLocalPath(t.filePath || t.url || '')));
    const MAX_FILES = 2000;
    const MAX_DEPTH = 8;

    async function scan(dir: string, depth: number) {
      if (depth > MAX_DEPTH || found.length >= MAX_FILES) return;
      let entries;
      try {
        entries = await readDir(dir);
      } catch { return; /* ignore read errors */ }
      for (const entry of entries) {
        if (found.length >= MAX_FILES) return;
        const fullPath = normalizeLocalPath(`${dir}/${entry.name}`);
        if (entry.isDirectory) {
          await scan(fullPath, depth + 1);
        } else if (entry.isFile) {
          const ext = fullPath.split('.').pop()?.toLowerCase();
          if (ext && AUDIO_EXTS.has(ext) && !seenPaths.has(fullPath)) {
            seenPaths.add(fullPath);
            try {
              const meta = await extractAudioMetadata(fullPath);
              const fallbackName = titleFromAudioFilename(fullPath);
              const tagArtist = cleanArtistName(meta.artist);
              const hasRealTagArtist = Boolean(tagArtist && !isJunkUploaderArtist(tagArtist));
              const splitFromFile = hasRealTagArtist ? {} : splitArtistTitle(meta.title || fallbackName);
              found.push({
                id: crypto.randomUUID(),
                title: toDisplayName(cleanMetadataTitle(meta.title || '')) || splitFromFile.title || toDisplayName(fallbackName) || 'Unknown',
                artist: hasRealTagArtist ? toDisplayName(tagArtist) : (splitFromFile.artist || ''),
                duration: Math.round(meta.duration || 0),
                source: 'local',
                url: fullPath,
                coverImage: meta.coverUrl || undefined,
                isFavorite: false,
                listenedTime: 0,
                filePath: fullPath,
              });
            } catch {
              // Skip files that can't be read
            }
          }
        }
      }
    }

    await scan(normalizeLocalPath(folderPath), 0);
    return found;
  }, []);

  // Recorrido RÁPIDO (sin metadata) para saber el total antes de importar:
  // alimenta la pantalla de carga con el número real de canciones.
  const collectAudioFiles = useCallback(async (folderPath: string): Promise<string[]> => {
    const { readDir } = await import('@tauri-apps/plugin-fs');
    const AUDIO_EXTS = new Set(['mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac', 'wma', 'opus', 'mp4', 'aiff', 'ape']);
    const out: string[] = [];
    const MAX_FILES = 2000;
    const MAX_DEPTH = 8;
    async function walk(dir: string, depth: number) {
      if (depth > MAX_DEPTH || out.length >= MAX_FILES) return;
      let entries;
      try {
        entries = await readDir(dir);
      } catch { return; }
      for (const entry of entries) {
        if (out.length >= MAX_FILES) return;
        const fullPath = normalizeLocalPath(`${dir}/${entry.name}`);
        if (entry.isDirectory) await walk(fullPath, depth + 1);
        else if (entry.isFile && AUDIO_EXTS.has(fullPath.split('.').pop()?.toLowerCase() || '')) out.push(fullPath);
      }
    }
    await walk(normalizeLocalPath(folderPath), 0);
    return out;
  }, []);

  // --- Zero-copy: check if local file still exists ---
  const checkLocalFileExists = useCallback(async (track: Track): Promise<boolean> => {
    const p = track.filePath || track.url;
    if (!p || track.source !== 'local') return track.source !== 'local';
    try {
      const { stat } = await import('@tauri-apps/plugin-fs');
      await stat(normalizeLocalPath(p));
      return true;
    } catch {
      return false;
    }
  }, []);

  // --- Duplicados: se conserva la mejor copia, con favoritos, portada, listas y reproducciones ---
  const removeDuplicateTracks = useCallback(async (groups: DuplicateGroup[]): Promise<number> => {
    const replaced = new Map<string, string>();
    const kept = new Map<string, Track>();
    for (const group of groups) {
      const live = [group.keep, ...group.drop].map(track => tracksRef.current.find(item => item.id === track.id));
      if (live.some(track => !track)) continue;
      const [keep, ...drop] = live as Track[];
      // Removing the copy that is playing would cut the music.
      if (drop.some(track => track.id === currentTrackIdRef.current)) continue;
      kept.set(keep.id, mergedDuplicate({ keep, drop }));
      for (const track of drop) replaced.set(track.id, keep.id);
    }
    if (!replaced.size) return 0;

    tracksRef.current = tracksRef.current.map(track => kept.get(track.id) || track);
    setTracks(tracksRef.current);
    await Promise.all([...kept.values()].map(track => saveTrackMetadata(track).catch(() => {})));
    playlistsRef.current = playlistsRef.current.map(list => {
      const trackIds = replaceTrackIds(list.trackIds, replaced);
      return trackIds === list.trackIds ? list : { ...list, trackIds };
    });
    const nextArtists = artistsRef.current.map(artist => ({
      ...artist,
      ...(artist.trackIds ? { trackIds: replaceTrackIds(artist.trackIds, replaced) } : {}),
    }));
    if (nextArtists.some((artist, index) => artist.trackIds !== artistsRef.current[index].trackIds)) commitSavedArtists(nextArtists);
    const counts = { ...playCountsRef.current };
    for (const [from, to] of replaced) if (counts[from]) counts[to] = (counts[to] || 0) + counts[from];
    playCountsRef.current = counts;
    setPlayCounts(counts);
    return deleteTracksInternal([...replaced.keys()]);
  }, [commitSavedArtists, deleteTracksInternal]);

  // --- Archivos perdidos: solo cuenta el que falta en una carpeta que sí responde ---
  const findMissingLocalFiles = useCallback(async (): Promise<MissingFiles> => {
    if (!isTauri()) return { missing: [], unreachable: [] };
    return findMissingFiles(tracksRef.current, {
      exists: path => exists(normalizeLocalPath(path)),
      musicDir: await getMusicDir().catch(() => ''),
      hasCopy: async id => !!(await getTrackFileFromDB(id)),
    });
  }, []);

  const removeTracks = deleteTracksInternal;

  // --- Alta local con COPIA a la carpeta propia (máxima fiabilidad) ---
  // Cada archivo se lee UNA vez a RAM y con ese mismo buffer se extrae metadata,
  // se copia a la carpeta de música de la app y se guarda el blob en IndexedDB.
  // La reproducción NUNCA depende del asset protocol ni de que el original siga
  // existiendo: `url` apunta siempre a la copia gestionada. `filePath` conserva
  // la ruta original como referencia (dedup + metadatos). Si la copia falla, se
  // conserva la referencia zero-copy como fallback para no perder la canción.
  // Reporta progreso a importState para la pantalla de carga.
  const importLocalZeroCopy = useCallback(async (paths: string[], isFolder = false): Promise<number> => {
    if (!paths || paths.length === 0) return 0;

    const norm = paths.map(p => normalizeLocalPath(p));
    // Lista plana de archivos: en carpetas se recorre primero (rápido, sin metadata)
    // para conocer el total real y mostrar la pantalla de carga.
    let fileList: string[] = [];
    if (isFolder) {
      for (const folder of norm) {
        const found = await collectAudioFiles(folder);
        fileList.push(...found);
      }
    } else {
      fileList = norm;
    }
    if (fileList.length === 0) return 0;

    const known = new Set(tracksRef.current.map(t => normalizeLocalPath(t.filePath || t.url || '')));
    const fresh = fileList.filter(p => {
      if (known.has(p)) return false;
      known.add(p);
      return true;
    });
    const total = fresh.length;

    setImportState({ active: true, current: 0, total, fileName: '', phase: 'loading_file', phaseProgress: 0, overallProgress: 0 });
    const newTracks: Track[] = [];
    try {
      for (let i = 0; i < fresh.length; i++) {
        const path = fresh[i];
        const name = path.split('/').pop() || 'Unknown';
        const pct = Math.round((i / Math.max(1, total)) * 100);
        setImportState(prev => ({ ...prev, current: i + 1, fileName: name, phase: 'extracting_metadata', phaseProgress: pct, overallProgress: pct }));
        try {
          // 1) Leer UNA vez (con reintento: Windows Defender puede bloquear el 1er intento)
          let fileData: Uint8Array | undefined;
          for (let attempt = 0; attempt < 2 && !fileData; attempt++) {
            try {
              const raw = await readFile(path);
              if (raw && raw.length > 0) fileData = raw instanceof Uint8Array ? raw : new Uint8Array(raw as any);
            } catch {
              if (attempt === 0) await new Promise(r => setTimeout(r, 400));
            }
          }
          if (!fileData) throw new Error('No se pudo leer el archivo');
          // 2) Metadata con el buffer ya leído (sin re-leer ni fetch en cascada).
          // Títulos/artistas normalizados: sin espacios dobles, primera letra en mayúscula.
          const meta = await extractAudioMetadata(path, fileData);
          const fallbackName = titleFromAudioFilename(name);
          const tagArtist = cleanArtistName(meta.artist);
          const hasRealTagArtist = Boolean(tagArtist && !isJunkUploaderArtist(tagArtist));
          const splitFromFile = hasRealTagArtist ? {} : splitArtistTitle(meta.title || fallbackName);
          const title = toDisplayName(cleanMetadataTitle(meta.title || '')) || splitFromFile.title || toDisplayName(fallbackName) || 'Sin título';
          const artist = hasRealTagArtist ? toDisplayName(tagArtist) : (splitFromFile.artist || '');
          const id = crypto.randomUUID();
          // 3) Referencia directa sin duplicar archivos en AppData/music (0 B extra en el peso de West).
          const storedPath = normalizeLocalPath(path);
          // 4) Solo en modo navegador se guarda blob en IndexedDB; en escritorio se reproduce directo desde su ruta original.
          if (!isTauri()) {
            try {
              await storeTrackFileInDB(id, path, fileData);
            } catch { /* el blob es optimización, no crítico */ }
          }
          newTracks.push({
            id,
            title,
            artist,
            duration: Math.round(meta.duration || 0),
            source: 'local',
            url: storedPath,
            coverImage: meta.coverUrl || undefined,
            isFavorite: false,
            listenedTime: 0,
            filePath: path,
            audioFile: undefined,
          });
        } catch (err) {
          console.error('Error importing:', path, err);
        }
      }
      if (newTracks.length > 0) {
        setImportState(prev => ({ ...prev, phase: 'saving_to_db', phaseProgress: 50, overallProgress: 95 }));
        tracksMutationCountRef.current += 1;
        tracksRef.current = [...tracksRef.current, ...newTracks];
        setTracks(prev => [...prev, ...newTracks]);
        for (const track of newTracks) {
          await saveTrackMetadata(track).catch(() => {});
        }
      }
      return newTracks.length;
    } finally {
      setImportState({ active: false, current: total, total, fileName: '', phase: 'finished', phaseProgress: 100, overallProgress: 100 });
    }
  }, [collectAudioFiles]);

  const importFolderAsPlaylist = useCallback(async (folderPath: string): Promise<{ playlistId: string; name: string; count: number } | null> => {
    if (!folderPath) return null;
    const normFolder = normalizeLocalPath(folderPath).replace(/\/+$/, '');
    const audioFiles = await collectAudioFiles(normFolder);
    if (audioFiles.length === 0) return null;

    await importLocalZeroCopy(audioFiles, false);

    const fileOrder = new Map(audioFiles.map((p, idx) => [p.toLowerCase(), idx]));
    const matched = tracksRef.current
      .filter(t => {
        const key = normalizeLocalPath(t.filePath || t.url || '').toLowerCase();
        return fileOrder.has(key);
      })
      .sort((a, b) => {
        const ka = normalizeLocalPath(a.filePath || a.url || '').toLowerCase();
        const kb = normalizeLocalPath(b.filePath || b.url || '').toLowerCase();
        return (fileOrder.get(ka) ?? 0) - (fileOrder.get(kb) ?? 0);
      });

    if (matched.length === 0) return null;

    // Nombre inicial basado en la carpeta seleccionada
    const rawFolderName = normFolder.split('/').pop() || 'Carpeta importada';
    const baseName = toDisplayName(rawFolderName) || rawFolderName.trim() || 'Carpeta importada';

    // Portada opcional: busca imagen de portada en la carpeta o toma la de la primera canción
    let coverImage: string | undefined;
    try {
      const { readDir } = await import('@tauri-apps/plugin-fs');
      const entries = await readDir(normFolder);
      const preferred = entries.find(e => e.isFile && /^(cover|folder|album|front|artwork)\.(jpg|jpeg|png|webp)$/i.test(e.name))
        || entries.find(e => e.isFile && /\.(jpg|jpeg|png|webp)$/i.test(e.name));
      if (preferred) {
        const bytes = await readFile(`${normFolder}/${preferred.name}`);
        if (bytes && bytes.length > 0 && bytes.length <= 5 * 1024 * 1024) {
          const ext = (preferred.name.split('.').pop() || 'jpg').toLowerCase();
          const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
          const blob = new Blob([bytes], { type: mime });
          coverImage = await new Promise<string | undefined>(resolve => {
            const reader = new FileReader();
            reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : undefined);
            reader.onerror = () => resolve(undefined);
            reader.readAsDataURL(blob);
          });
        }
      }
    } catch { /* sin portada local */ }
    if (!coverImage) {
      coverImage = matched.find(t => t.coverImage || t.coverUrl)?.coverImage || matched.find(t => t.coverUrl)?.coverUrl;
    }

    const trackIds = [...new Set(matched.map(t => t.id))];
    const playlistId = crypto.randomUUID();
    let finalName = baseName;

    setPlaylists(prev => {
      const existing = new Set(prev.map(p => p.name.toLocaleLowerCase()));
      let candidate = baseName;
      let suffix = 2;
      while (existing.has(candidate.toLocaleLowerCase())) {
        candidate = `${baseName} (${suffix++})`;
      }
      finalName = candidate;
      return [...prev, { id: playlistId, name: candidate, trackIds, coverImage, createdAt: Date.now() }];
    });

    return { playlistId, name: finalName, count: trackIds.length };
  }, [collectAudioFiles, importLocalZeroCopy]);

  // --- Normaliza la biblioteca: título, artista y portada de la grabación publicada; las etiquetas del archivo solo son una pista ---
  const normalizeMusicFilenames = useCallback(async ({ onlyMissing = false, onProgress, signal }: NormalizeMusicOptions = {}): Promise<MusicNameChange[]> => {
    const allowOnline = !playbackSettingsRef.current.musicOffline;
    const snapshot = onlyMissing
      ? tracksRef.current.filter(track =>
          isUnknownArtist(track.artist) ||
          isJunkUploaderArtist(track.artist) ||
          (!track.coverImage && track.coverSource !== 'manual' && !isOfficialSquareCoverUrl(track.coverUrl))
        )
      : [...tracksRef.current];
    if (!snapshot.length) return [];

    let musicDir = '';
    if (!onlyMissing && isTauri()) {
      try { musicDir = normalizeLocalPath(await getMusicDir()); } catch { musicDir = ''; }
    }
    const taken = new Set(
      snapshot.map(t => (t.audioFile || (t.url || '').split('/').pop() || '').toLowerCase()).filter(Boolean)
    );

    const updatedMap = new Map<string, Track>();
    const confirmed = new Set<string>();
    const changes: MusicNameChange[] = [];
    const CONCURRENCY = 5;
    let cursor = 0;
    let doneCount = 0;

    const worker = async () => {
      while (cursor < snapshot.length && !signal?.aborted) {
        const idx = cursor++;
        const t = snapshot[idx];
        if (!t) continue;
        try {
          const { patch, changed, official } = await enrichTrackMetadata(t, {
            allowOnline,
            preferOnlineTitle: !onlyMissing,
            deepNormalize: !onlyMissing,
            signal,
          });
          if (signal?.aborted) return;
          let next: Track = changed ? { ...t, ...patch } : t;
          let trackFixed = changed;

          // Keep managed local filenames cleanly named as "Artista - Título.ext" so artist is never lost
          if (isTauri() && musicDir && next.source === 'local' && next.url) {
            const normUrl = normalizeLocalPath(next.url);
            if (normUrl.toLowerCase().startsWith(musicDir.toLowerCase() + '/')) {
              const currentBase = normUrl.split('/').pop() || '';
              if (currentBase) {
                const ext = (currentBase.split('.').pop() || 'mp3').toLowerCase();
                const takenWithoutSelf = new Set([...taken].filter(x => x !== currentBase.toLowerCase()));
                const wanted = buildAudioFileName(next.artist, next.title, ext, takenWithoutSelf);
                if (wanted.toLowerCase() !== currentBase.toLowerCase()) {
                  try {
                    const newFull = await renameAudioInStorage(currentBase, wanted);
                    taken.delete(currentBase.toLowerCase());
                    taken.add(wanted.toLowerCase());
                    next = { ...next, url: newFull, audioFile: wanted };
                    trackFixed = true;
                  } catch { /* conserva ruta anterior */ }
                } else if (!next.audioFile) {
                  next = { ...next, audioFile: currentBase };
                }
              }
            }
          }

          if (trackFixed) {
            updatedMap.set(next.id, next);
            if (official && !onlyMissing) confirmed.add(next.id);
          }
        } catch { /* non-fatal per track */ }
        doneCount++;
        if (onProgress && (doneCount % 2 === 0 || doneCount === snapshot.length)) {
          onProgress(doneCount, snapshot.length);
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, snapshot.length) }, () => worker()));

    if (updatedMap.size > 0) {
      const updated = new Map<string, Track>();
      for (const live of tracksRef.current) {
        const repair = updatedMap.get(live.id);
        if (!repair) continue;
        const replaceCover = confirmed.has(live.id) && live.coverSource !== 'manual' && !!repair.coverUrl;
        const preferOfficial = replaceCover || Boolean(
          repair.coverUrl &&
          isOfficialSquareCoverUrl(repair.coverUrl) &&
          !live.coverImage &&
          live.coverSource !== 'manual' &&
          !isOfficialSquareCoverUrl(live.coverUrl)
        );
        const next = {
          ...repair,
          coverImage: replaceCover ? repair.coverImage : live.coverImage || repair.coverImage,
          coverUrl: preferOfficial ? repair.coverUrl : (live.coverUrl || repair.coverUrl),
          coverSource: live.coverSource || repair.coverSource,
          lyricsOffsetSeconds: live.lyricsOffsetSeconds ?? repair.lyricsOffsetSeconds,
        };
        updated.set(live.id, next);
        if (next.title !== live.title || next.artist !== live.artist || next.coverUrl !== live.coverUrl || next.coverImage !== live.coverImage) {
          changes.push({ id: live.id, before: musicNames(live), after: musicNames(next) });
        }
        void saveTrackMetadata(next).catch(() => {});
      }
      tracksRef.current = tracksRef.current.map(x => updated.get(x.id) || x);
      setTracks(prev => prev.map(x => updated.get(x.id) || x));
      // Immediately flush disk mirror so corrected artists and persistent covers survive immediate restarts.
      const compact = tracksRef.current.map(t => ({
        ...t,
        coverImage: typeof t.coverImage === 'string' && t.coverImage.length <= 160_000 ? t.coverImage : undefined,
      }));
      writeMirroredState('tracks_metadata', 'west_tracks_metadata_v1', compact);
    }
    return changes;
  }, []);

  const restoreMusicNames = useCallback(async (changes: MusicNameChange[]) => {
    for (const { id, before } of changes) {
      // updateTrack also puts the file name back; it protects covers, so those are restored apart.
      await updateTrack(id, { title: before.title, artist: before.artist });
      const live = tracksRef.current.find(track => track.id === id);
      if (!live) continue;
      const next = { ...live, ...before };
      tracksRef.current = tracksRef.current.map(track => (track.id === id ? next : track));
      setTracks(prev => prev.map(track => (track.id === id ? { ...track, ...before } : track)));
      await saveTrackMetadata(next).catch(() => {});
    }
  }, [updateTrack]);

  // Durable disk mirror of track metadata (west-prefs/tracks_metadata.json) so IDs, artists,
  // covers and playlist links survive WebView2/IndexedDB resets across updates and migrations.
  useEffect(() => {
    if (!hydrated || !musicMetadataLoadedRef.current) return;
    if (tracks.length === 0 && tracksMutationCountRef.current === 0) return;
    const timer = window.setTimeout(() => {
      flushTracksMirrorNow(tracks);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [hydrated, tracks]);

  // Durable disk mirror of playlists & saved artists (west-prefs/music_collections.json)
  useEffect(() => {
    if (!hydrated || !musicMetadataLoadedRef.current) return;
    if (playlists.length === 0 && artists.length === 0 && collectionsMutationCountRef.current === 0) return;
    const timer = window.setTimeout(() => {
      writeMirroredState('music_collections', 'west_music_collections_v1', { playlists, artists });
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [hydrated, playlists, artists]);

  // Automatic one-time background repair if hydrated tracks have missing artists or covers
  useEffect(() => {
    if (!hydrated || !musicMetadataLoadedRef.current || tracks.length === 0) return;
    if (playbackSettingsRef.current.musicOffline) return;
    try {
      if (localStorage.getItem('west_music_meta_repair_v3') === '1') return;
    } catch { return; }
    const needsRepair = tracks.filter(t =>
      isUnknownArtist(t.artist) ||
      isJunkUploaderArtist(t.artist) ||
      (!t.coverImage && t.coverSource !== 'manual' && !isOfficialSquareCoverUrl(t.coverUrl))
    );
    if (needsRepair.length === 0) {
      try { localStorage.setItem('west_music_meta_repair_v3', '1'); } catch { /* noop */ }
      return;
    }
    try { localStorage.setItem('west_music_meta_repair_v3', '1'); } catch { /* noop */ }
    void normalizeMusicFilenames({ onlyMissing: true }).catch(() => {});
  }, [hydrated, tracks.length, normalizeMusicFilenames]);

  // One-time upgrade to replace compilation or YouTube 16:9 covers with official single/studio artwork.
  useEffect(() => {
    if (!hydrated || !musicMetadataLoadedRef.current || tracks.length === 0) return;
    if (playbackSettingsRef.current.musicOffline) return;
    try {
      if (localStorage.getItem('west_music_cover_upgrade_v7') === '1') return;
    } catch { return; }
    const candidates = tracksRef.current.filter(t =>
      !t.coverImage &&
      t.coverSource !== 'manual' &&
      (!isOfficialSquareCoverUrl(t.coverUrl) || (!isUnknownArtist(t.artist) && !isJunkUploaderArtist(t.artist))) &&
      t.title.trim().length >= 2
    );
    try { localStorage.setItem('west_music_cover_upgrade_v7', '1'); } catch { /* noop */ }
    if (!candidates.length) return;
    let cancelled = false;
    void (async () => {
      let idx = 0;
      const concurrency = getPerformanceTier() === 'fluid' ? 2 : 3;
      const worker = async () => {
        while (!cancelled && idx < candidates.length) {
          const item = candidates[idx++];
          if (!item) continue;
          const nextCover = await resolveOfficialArtwork(item.title, item.artist, item.duration, undefined, item.url, {
            coverHint: item.coverUrl,
          }).catch(() => null);
          if (cancelled || !nextCover || nextCover === item.coverUrl) continue;
          const live = tracksRef.current.find(t => t.id === item.id);
          if (!live || live.coverImage || live.coverSource === 'manual' || live.coverUrl === nextCover) continue;
          const next = mergeTrackPatch(live, { coverUrl: nextCover });
          tracksRef.current = tracksRef.current.map(t => t.id === item.id ? next : t);
          setTracks(prev => prev.map(t => t.id === item.id ? next : t));
          void saveTrackMetadata(next).catch(() => {});
        }
      };
      await Promise.all(Array.from({ length: Math.min(concurrency, candidates.length) }, () => worker()));
      if (!cancelled) flushTracksMirrorNow(tracksRef.current);
    })();
    return () => { cancelled = true; };
  }, [hydrated, tracks.length]);

   const playTrack = useCallback((id: string, preserveQueue = false, direction?:MusicTravel, automatic = false) => {
    const requested = tracksRef.current.find(track=>track.id===id);
    if(!requested)return;
    if(settings.musicOffline&&!canPlayOffline(requested)){addNotification('La reproducción online está desactivada. Puedes usar tu biblioteca local.','info');return;}
    if(requested.source==='spotify'&&!canPlayOffline(requested)){
      if(requested.url&&spotifyTrackLink(requested.url))void openUrl(requested.url).catch(()=>addNotification('No se pudo abrir esta canción en Spotify.','info'));
      return;
    }
    generalYtControl.automaticTrackId = automatic ? id : undefined;
    // Same track already loaded ” just resume (no reload)
    if (currentTrackIdRef.current === id && youtubeVideoUrl && generalYtControl.playVideo && generalYtControl.directAudioTrackId !== id) {
      setIsPlayingMusic(true);
      generalYtControl.playVideo();
      return;
    }
    if (loadedTrackIdRef.current === id || (currentTrackIdRef.current === id && generalYtControl.directAudioTrackId === id && globalAudio.getAttribute('src'))) {
      if (!globalAudio.paused) {
        setIsPlayingMusic(true);
        return;
      }
      // Verify audio has a valid, playable source before reusing cached state
      if (globalAudio.src && globalAudio.src !== '' && globalAudio.readyState >= 2) {
        if (globalAudio.ended) globalAudio.currentTime = 0;
        setIsPlayingMusic(true);
        setCurrentTrackStartTime(Date.now() / 1000);
        const playSessionId = crypto.randomUUID();
        activePlaySessionIdRef.current = playSessionId;
        playAudioInstance(playSessionId);
        return;
      }
      // Source invalid or not ready ” force a full reload
      loadedTrackIdRef.current = null;
      loadingTrackIdRef.current = null;
    }

    // Same track currently being loaded async ” just mark to auto-play
    if (loadingTrackIdRef.current === id) {
      autoPlayRef.current = true;
      setIsPlayingMusic(true);
      return;
    }

    const travel=visitMusic(musicTraversalRef.current,currentTrackIdRef.current,id,direction);
    musicTraversalRef.current=travel;setMusicTraversal(travel);
    markTrackPlayedInCycle(id);
    if (upNextQueueRef.current.includes(id)) {
      const filteredUp = upNextQueueRef.current.filter(tid => tid !== id);
      upNextQueueRef.current = filteredUp;
      setUpNextQueue(filteredUp);
    }
    const playSessionId = crypto.randomUUID();
    activePlaySessionIdRef.current = playSessionId;
    loadingTrackIdRef.current = id;

    // Save current track's played duration before switching
    if (currentTrackStartTime !== null && currentTrackId) {
      const endTime = Date.now() / 1000;
      const durationPlayed = endTime - currentTrackStartTime;
      setTrackPlayDurations(prev => {
        const currentDuration = prev[currentTrackId!] || 0;
        return { ...prev, [currentTrackId!]: currentDuration + durationPlayed };
      });
    }

    // Cancel any pending auto-play and clean up previous blob
    autoPlayRef.current = false;
    if (currentBlobUrlRef.current) {
      URL.revokeObjectURL(currentBlobUrlRef.current);
      currentBlobUrlRef.current = null;
    }
    intentionalPauseRef.current = true;
    globalAudio.pause();
    intentionalPauseRef.current = false;

    loadedTrackIdRef.current = null;
    generalYtControl.directAudioTrackId = undefined;
    if (!resumeSeekFlagRef.current) restoreSeekRef.current = null;
    resumeSeekFlagRef.current = false;
    currentTrackIdRef.current=id;setCurrentTrackId(id);
    setCurrentTrackStartTime(Date.now() / 1000);
    setIsPlayingMusic(!resumeStayPausedRef.current);
    setMusicProgress(restoreSeekRef.current ?? 0);
    setMusicDuration(restoreDurationRef.current ?? 0);
    try { localStorage.setItem('owa_current_track_id', id); } catch {}

    const track = tracksRef.current.find(t => t.id === id);
    const effectiveUrl =
      track?.url ||
      (track?.catalogId?.startsWith('ytm:') ? `https://www.youtube.com/watch?v=${track.catalogId.slice(4)}` : '') ||
      track?.localAudioPath ||
      track?.filePath ||
      '';
    const playbackFailed = (message: string) => {
      if (activePlaySessionIdRef.current !== playSessionId) return;
      loadingTrackIdRef.current = null;
      loadedTrackIdRef.current = null;
      resumeStayPausedRef.current = false;
      autoPlayRef.current = false;
      if (globalAudio.getAttribute('src')) {
        globalAudio.removeAttribute('src');
        globalAudio.load();
      }
      setCurrentTrackStartTime(null);
      setIsAudioLoading(false);
      setIsPlayingMusic(false);
      addNotification(message, 'error');
    };
    if (!track || (!effectiveUrl && track.source !== 'local')) {
      setYoutubeVideoUrl(null);
      playbackFailed('Esta canción no tiene un archivo o enlace disponible.');
      return;
    }

    // YouTube → ReactPlayer
    const isYouTubeLink = Boolean(extractYouTubeId(effectiveUrl) || extractPlaylistId(effectiveUrl));
    if (track.source === 'youtube' && !track.localAudioPath && !track.filePath && !isYouTubeLink) {
      setYoutubeVideoUrl(null);
      playbackFailed('El enlace de YouTube no identifica una grabación disponible.');
      return;
    }
    if (!track.localAudioPath && !track.filePath && isYouTubeLink) {
      if (!globalAudio.paused) globalAudio.pause();
      globalAudio.removeAttribute('src');globalAudio.load();
      generalYtControl.pendingSeek=restoreSeekRef.current!==null?{url:effectiveUrl,ratio:restoreSeekRef.current}:undefined;
      restoreSeekRef.current=null;
      setYoutubeVideoUrl(effectiveUrl);
      generalYtControl.restorePosition?.();
      // La canción online también participa de la lógica de cola: si no hay
      // cola se construye una con el contexto actual (barajada si el modo
      // aleatorio está activo) para que las flechas anterior/siguiente y el
      // fin de canción naveguen por el resto de canciones.
      setMusicQueue(prev => {
        const remaining=prev.filter(tid=>tid!==id&&tracksRef.current.some(t=>t.id===tid));
        if(preserveQueue||remaining.length)return remaining;
        const source=queueSourceRef.current;
        const offline=playbackSettingsRef.current.musicOffline;
        const selected=radioTracks(tracksRef.current,source?.pool);
        const pool=selected.filter(t=>canPlayTrack(t,offline)).map(t=>t.id);
        const seen=Array.from(cyclePlayedRef.current);
        if(shuffleModeRef.current)return libraryRadioOrder(selected,id,trackHistoryRef.current,playCountsRef.current,offline,Math.random,!!source,seen);
        return queueSourceRef.current
          ? sequentialContextOrder(pool,id,repeatModeRef.current==='all')
          : sequentialUnseenOrder(pool,id,seen);
      });
      if (resumeStayPausedRef.current) {
        resumeStayPausedRef.current = false;
        setIsPlayingMusic(false);
      } else {
        setIsPlayingMusic(true);
      }
      setTrackHistory(prev => [id, ...prev.filter(tid => tid !== id)].slice(0, 50));
      setPlayCounts(prev => ({ ...prev, [id]: (prev[id] || 0) + 1 }));
      loadedTrackIdRef.current = null;
      loadingTrackIdRef.current = null;
      return;
    }
    setYoutubeVideoUrl(null);

    // Remove only the played track from queue (keep earlier and later tracks)
    setMusicQueue(prev => {
      const idx = prev.indexOf(id);
      if (idx >= 0) return [...prev.slice(0, idx), ...prev.slice(idx + 1)];
      return prev;
    });

    // Audio playback: resolve IDB File, managed local path candidates, convertFileSrc, or remote URL
    const setupAudio = async () => {
      try {
        const isHttpUrl = /^https?:\/\//i.test(effectiveUrl);
        const isLocalTrack =
          track.source === 'local' ||
          Boolean(track.localAudioPath) ||
          Boolean(track.filePath) ||
          (!isHttpUrl && !effectiveUrl.startsWith('blob:') && !effectiveUrl.startsWith('data:'));

        if (isLocalTrack) {
          let srcUrl: string | null = null;

          // Strategy 1 (AETHER pattern): load File from IndexedDB + blob URL
          try {
            const file = await getTrackFileFromDB(id);
            if (activePlaySessionIdRef.current !== playSessionId || loadingTrackIdRef.current !== id) {
              return;
            }
            if (file) {
              srcUrl = URL.createObjectURL(file);
              currentBlobUrlRef.current = srcUrl;
            }
          } catch {
            srcUrl = null;
          }

          // Strategy 2: readFile + Blob URL across all known local path candidates
          const rawCandidates = [
            track.localAudioPath,
            track.filePath,
            !isHttpUrl ? effectiveUrl : '',
          ].filter((p): p is string => Boolean(p && p.trim()));

          const candidatePaths: string[] = [];
          const pushCand = (p: string) => {
            const norm = normalizeLocalPath(p);
            if (!norm) return;
            if (!candidatePaths.includes(norm)) candidatePaths.push(norm);
            // Transparently resolve paths migrated from legacy com.owa.studio / OWA Music / APHEKA Music
            const migratedVariants = [
              norm.replace(/([\\/])com\.owa\.studio([\\/])/gi, '$1com.west.studio$2'),
              norm.replace(/([\\/])(?:OWA|APHEKA|POHU) Music([\\/])/gi, '$1West Music$2'),
              norm.replace(/([\\/])com\.west\.studio([\\/])/gi, '$1com.owa.studio$2'),
              norm.replace(/([\\/])West Music([\\/])/gi, '$1OWA Music$2'),
            ];
            for (const v of migratedVariants) {
              if (v && v !== norm && !candidatePaths.includes(v)) candidatePaths.push(v);
            }
          };
          for (const rc of rawCandidates) pushCand(rc);

          if (!srcUrl && isTauri()) {
            try {
              const musicDir = await getMusicDir();
              if (activePlaySessionIdRef.current !== playSessionId || loadingTrackIdRef.current !== id) {
                return;
              }
              if (musicDir) {
                for (const rc of rawCandidates) {
                  const base = rc.replace(/\\/g, '/').split('/').pop();
                  if (base) pushCand(await join(musicDir, base));
                }
                for (const ext of ['mp3', 'm4a', 'wav', 'ogg', 'flac', 'webm', 'opus']) {
                  pushCand(await join(musicDir, `${id}.${ext}`));
                }
              }
            } catch { /* ignore */ }
          }

          const mimeMap: Record<string, string> = {
            mp3: 'audio/mpeg', wav: 'audio/wav', flac: 'audio/flac',
            ogg: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac',
            wma: 'audio/x-ms-wma', opus: 'audio/opus', webm: 'audio/webm',
          };

          if (!srcUrl) {
            for (const cand of candidatePaths) {
              if (activePlaySessionIdRef.current !== playSessionId || loadingTrackIdRef.current !== id) {
                return;
              }
              try {
                const data = await readFile(cand);
                if (activePlaySessionIdRef.current !== playSessionId || loadingTrackIdRef.current !== id) {
                  return;
                }
                if (data && data.length > 100) {
                  const ext = cand.split('.').pop()?.toLowerCase() || '';
                  const mime = mimeMap[ext] || 'audio/mpeg';
                  const blob = new Blob([data], { type: mime });
                  srcUrl = URL.createObjectURL(blob);
                  currentBlobUrlRef.current = srcUrl;
                  break;
                }
              } catch {
                // Try next candidate
              }
            }
          }

          // Strategy 3 (último recurso local): convertFileSrc (streaming) SOLO si el archivo existe en disco.
          if (!srcUrl && candidatePaths.length > 0) {
            for (const cand of candidatePaths) {
              try {
                const ok = await exists(cand);
                if (!ok) continue;
                const converted = convertFileSrc(cand);
                if (converted) {
                  srcUrl = converted;
                  break;
                }
              } catch {
                // Try next candidate
              }
            }
          }

          // Strategy 4: if managed file was moved/missing, fall back to remote URL when available
          if (!srcUrl && isHttpUrl && (!settings.musicOffline || track.source === 'local')) {
            if (isYouTubeLink) {
              setYoutubeVideoUrl(effectiveUrl);
              loadingTrackIdRef.current = null;
              loadedTrackIdRef.current = null;
              if (!resumeStayPausedRef.current) {
                setIsPlayingMusic(true);
                try { generalYtControl.playVideo?.(); } catch { /* noop */ }
              }
              return;
            }
            srcUrl = effectiveUrl;
          }

          if (!srcUrl) {
            playbackFailed('No se encontró el archivo de audio. Vuelve a importarlo o descargarlo.');
            return;
          }

          if (loadingTrackIdRef.current !== id) {
            if (srcUrl.startsWith('blob:')) URL.revokeObjectURL(srcUrl);
            return;
          }

          loadingTrackIdRef.current = null;
          loadedTrackIdRef.current = id;
          const audio=selectGlobalAudioSource(srcUrl);
          audio.src=srcUrl;
          audio.load();

          // If resuming in paused state, set source but don't auto-play
          if (resumeStayPausedRef.current) {
            resumeStayPausedRef.current = false;
            setIsPlayingMusic(false);
          } else {
            autoPlayRef.current = true;
            const playSessionId = activePlaySessionIdRef.current;
            globalAudio.play().then(() => {
              if (activePlaySessionIdRef.current === playSessionId) {
                setIsPlayingMusic(true);
              }
            }).catch(() => {
              // Not enough data yet — canplay handler will retry
            });
          }
        } else {
          // Remote URL: use directly
          if (loadingTrackIdRef.current !== id) return;
          loadingTrackIdRef.current = null;
          loadedTrackIdRef.current = id;
          const audio=selectGlobalAudioSource(effectiveUrl);
          audio.src=effectiveUrl;
          audio.load();

          if (resumeStayPausedRef.current) {
            resumeStayPausedRef.current = false;
            setIsPlayingMusic(false);
          } else {
            autoPlayRef.current = true;
            const playSessionId = activePlaySessionIdRef.current;
            globalAudio.play().then(() => {
              if (activePlaySessionIdRef.current === playSessionId) {
                setIsPlayingMusic(true);
              }
            }).catch(() => {
              // canplay handler will retry
            });
          }
        }
      } catch (e) {
        console.warn('Playback setup failed:', e);
        playbackFailed('No se pudo abrir esta canción. Comprueba el archivo o el enlace y vuelve a intentarlo.');
      }
    };
    setupAudio();

    // Refill queue strictly from unseen tracks in the active pool so songs never loop before all options play
    setMusicQueue(prev => {
      const after = prev.filter(tid => tid !== id);
      if (preserveQueue || after.length >= 5) return after;
      const source=queueSourceRef.current;
      const offline=playbackSettingsRef.current.musicOffline;
      const selected=radioTracks(tracksRef.current,source?.pool);
      const seen=new Set([...cyclePlayedRef.current,id]);
      const queued=new Set(after);
      if (shuffleModeRef.current) {
        const shuffled=libraryRadioOrder(selected,id,trackHistoryRef.current,playCountsRef.current,offline,Math.random,!!source,[...seen]);
        return [...after,...shuffled.filter(tid=>!seen.has(tid)&&!queued.has(tid))];
      }
      const pool=selected.filter(t=>canPlayTrack(t,offline)).map(t=>t.id);
      const ordered = (queueSourceRef.current
        ? sequentialContextOrder(pool, id, repeatModeRef.current === 'all')
        : sequentialUnseenOrder(pool, id, Array.from(seen))
      ).filter(tid=>!seen.has(tid)&&!queued.has(tid));
      return [...after, ...ordered];
    });

    setTrackHistory(prev => [id, ...prev.filter(tid => tid !== id)].slice(0, 50));
    setPlayCounts(prev => ({ ...prev, [id]: (prev[id] || 0) + 1 }));
  }, [tracks, currentTrackId, currentTrackStartTime, setTrackPlayDurations, setIsPlayingMusic, setTrackHistory, setPlayCounts,settings.musicOffline,addNotification,youtubeVideoUrl]);
  playTrackRef.current = playTrack;

  const toggleMusicPlayback = useCallback(() => {
    const cid = currentTrackIdRef.current;
    const track = cid ? tracksRef.current.find(t => t.id === cid) : null;
    
    if (!track && tracksRef.current.some(isLibraryTrack)) {
      const first=shuffleModeRef.current?libraryRadioOrder(radioTracks(tracksRef.current,queueSourceRef.current?.pool),null,trackHistoryRef.current,playCountsRef.current,playbackSettingsRef.current.musicOffline)[0]:tracksRef.current.find(isLibraryTrack)?.id;
      if(first)playTrackRef.current(first);
      return;
    }
    if (!track) return;
    generalYtControl.automaticTrackId = undefined;

    const videoUrl = track.url || (track.catalogId?.startsWith('ytm:') ? `https://www.youtube.com/watch?v=${track.catalogId.slice(4)}` : '');
    const hasDirectAudio = generalYtControl.directAudioTrackId === cid && !!globalAudio.getAttribute('src');
    const isYT = !hasDirectAudio && (youtubeVideoUrl ||
      (!track.localAudioPath && !track.filePath && (extractYouTubeId(videoUrl) || extractPlaylistId(videoUrl))));
    if (isYT) {
      if (!youtubeVideoUrl) setYoutubeVideoUrl(videoUrl);
      const togglingTo = !isPlayingMusicRef.current;
      isPlayingMusicRef.current = togglingTo;
      setIsPlayingMusic(togglingTo);
      // Play/Pausa SÍNCRONOS sobre el iframe: sin esperar el re-render de React,
      // la pausa/reanudación es instantánea incluso pulsando varias veces seguidas
      try {
        if (togglingTo) generalYtControl.playVideo?.();
        else generalYtControl.pauseVideo?.();
      } catch { /* noop */ }
      return;
    }

    const audio = globalAudio;
    const hasSrc = !!audio.getAttribute('src');

    if (!hasSrc || audio.ended) {
      // Audio has no source or ended ” (re)load and play
      autoPlayRef.current = false;
      if (isPlayingMusicRef.current) {
        activePlaySessionIdRef.current = null;
        isPlayingMusicRef.current = false;
        setIsPlayingMusic(false);
      } else {
        playTrackRef.current(cid!);
      }
      return;
    }

    const playSessionId = crypto.randomUUID();
    activePlaySessionIdRef.current = playSessionId;

    if (!isPlayingMusicRef.current) {
      audio.volume = musicVolumeRef.current;
      isPlayingMusicRef.current = true;
      setIsPlayingMusic(true);
      if (audio.readyState < 2) {
        autoPlayRef.current = true;
        return;
      }
      autoPlayRef.current = false;
      setCurrentTrackStartTime(Date.now() / 1000);
      playAudioInstance(playSessionId);
    } else {
      // Save listening time before pausing
      if (currentTrackStartTimeRef.current !== null && cid) {
        const endTime = Date.now() / 1000;
        const durationPlayed = endTime - currentTrackStartTimeRef.current;
        setTrackPlayDurations(prev => {
          const currentDuration = prev[cid!] || 0;
          return { ...prev, [cid!]: currentDuration + durationPlayed };
        });
      }
      setCurrentTrackStartTime(null);
      autoPlayRef.current = false;
      intentionalPauseRef.current = true;
      isPlayingMusicRef.current = false;
      activePlaySessionIdRef.current = null;
      audio.pause();
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setMusicProgress(audio.currentTime / audio.duration);
      }
      setIsPlayingMusic(false);
      intentionalPauseRef.current = false;

    }
  }, [youtubeVideoUrl, setTrackPlayDurations, setIsPlayingMusic]);

  const setMusicProgressCb = useCallback((progress: number) => {
    setMusicProgress(progress);
    // Si la pista actual es de la NUBE (YouTube), el seek va al iframe del
    // reproductor general (motor YT imperativo), NUNCA al <audio> local.
    if (youtubeVideoUrl) {
      if (generalYtControl.seekTo) generalYtControl.seekTo(progress);
      return;
    }
    if (globalAudio.duration && isFinite(progress)) {
      globalAudio.currentTime = progress * globalAudio.duration;
    }
  }, [youtubeVideoUrl]);

  const clearCurrentTrack = useCallback(() => {
    currentTrackIdRef.current = null;
    generalYtControl.directAudioTrackId = undefined;
    setCurrentTrackId(null);
    setYoutubeVideoUrl(null);
    const liveProgress = globalAudio.duration && isFinite(globalAudio.duration) && globalAudio.duration > 0
      ? globalAudio.currentTime / globalAudio.duration : 0;
    setMusicProgress(liveProgress);
    setIsPlayingMusic(false);
    globalAudio.pause();
    globalAudio.src = '';
  }, []);

  useEffect(()=>{if(settings.musicOffline&&currentTrackId&&!canPlayOffline(tracksRef.current.find(t=>t.id===currentTrackId)))clearCurrentTrack();},[settings.musicOffline,currentTrackId,clearCurrentTrack]);

  const setMusicVolumeCb = useCallback((volume: number) => {
    setMusicVolume(volume);
    globalAudio.volume = volume;
  }, []);

  // Music audio engine: init events
  useEffect(() => {
    globalAudio.volume = musicVolume;

    let publishedSecond = -1;
    const publishProgress = () => {
      const audio=globalAudio;
      if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
      publishedSecond = Math.floor(audio.currentTime);
      setMusicProgress(Math.max(0, Math.min(1, audio.currentTime / audio.duration)));
    };
    const onTimeUpdate = () => {
      // The shared context also renders courses, notes and the music library.
      // Publish the clock once per second; seeks and pauses remain immediate.
      if (Math.floor(globalAudio.currentTime) !== publishedSecond) publishProgress();
    };
    const onDurationChange = () => {
      const dur = globalAudio.duration;
      if (isFinite(dur) && dur > 0) {
        restoreDurationRef.current = null;
        setMusicDuration(dur);
        const cid = currentTrackIdRef.current;
        if (cid) {
          setTracks(prev => prev.map(t => t.id === cid ? { ...t, duration: Math.round(dur) } : t));
        }
      }
    };
    const onEnded = () => {
      // Repetir 1: la misma canción vuelve a empezar y no avanza en la cola.
      if ((repeatModeRef.current === 'one' || repeatModeRef.current === 'once') && currentTrackIdRef.current) {
        if (repeatModeRef.current === 'once') setRepeatMode('none');
        try {
          globalAudio.currentTime = 0;
          void globalAudio.play().catch(() => setIsPlayingMusic(false));
          setIsPlayingMusic(true);
        } catch { setIsPlayingMusic(false); }
        return;
      }
      const result = nextMusicSelection({
        tracks: tracksRef.current,
        currentId: currentTrackIdRef.current,
        queue: musicQueueRef.current,
        upNext: upNextQueueRef.current,
        sourcePool: queueSourceRef.current?.pool,
        shuffle: shuffleModeRef.current,
        repeat: repeatModeRef.current,
        history: trackHistoryRef.current,
        counts: playCountsRef.current,
        offline: playbackSettingsRef.current.musicOffline,
        cyclePlayed: Array.from(cyclePlayedRef.current),
      });
      if (result.cycleReset) {
        resetMusicCycle(result.id ? [result.id] : []);
      }
      if (result.consumedUpNext) {
        const nextUp = result.upNext || [];
        upNextQueueRef.current = nextUp;
        setUpNextQueue(nextUp);
      }
      if (result.id === currentTrackIdRef.current && result.id) {
        globalAudio.currentTime = 0;
        void globalAudio.play().catch(() => setIsPlayingMusic(false));
        return;
      }
      musicQueueRef.current = result.queue;
      setMusicQueue(result.queue);
      if (result.id) {
        playTrackRef.current(result.id, true, undefined, true);
        if (coverModalTrackIdRef.current) setCoverModalTrackId(result.id);
      } else {
        globalAudio.pause();
        setIsPlayingMusic(false);
      }
    };
    const recovery=new PlaybackRecovery();
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let catalogRecovery: AbortController | null = null;
    const advanceAfterError = () => {
      loadedTrackIdRef.current = null;
      loadingTrackIdRef.current = null;
      autoPlayRef.current = false;
      setIsAudioLoading(false);
      setIsPlayingMusic(false);
      const automatic = currentTrackIdRef.current === generalYtControl.automaticTrackId;
      const next = automatic && musicQueueRef.current.find(id => recovery.canAdvance(id) &&
        tracksRef.current.some(track => track.id === id && canPlayTrack(track, playbackSettingsRef.current.musicOffline)));
      if (next) playTrackRef.current(next, true, undefined, true);
      else {
        globalAudio.pause();
        addNotification('No se pudo reproducir esta pista. Revisa la conexión o el archivo y vuelve a intentarlo.', 'error');
      }
    };
    const onError = () => {
      const audio=globalAudio;
      if (generalYtControl.directAudioPending || !audio.getAttribute('src')) return;
      const cid = currentTrackIdRef.current;
      if (!cid) { setIsPlayingMusic(false); return; }
      const decision=recovery.failure(cid,globalAudio.error?.code||0,playbackSettingsRef.current.autoRetryOnError!==false);
      if(decision.action==='ignore')return;
      if(retryTimer){clearTimeout(retryTimer);retryTimer=null;}
      if (decision.action==='retry') {
        const delay=decision.delay!;
        retryTimer = setTimeout(() => {
          if (currentTrackIdRef.current === cid && isPlayingMusicRef.current) {
            globalAudio.load();
            globalAudio.play().catch(() => {});
          }
        }, delay);
      } else {
        const track = tracksRef.current.find(item => item.id === cid);
        const ytUrl = track?.url || (track?.catalogId?.startsWith('ytm:') ? `https://www.youtube.com/watch?v=${track.catalogId.slice(4)}` : '');
        // If a YouTube direct stream URL expired mid-playback on desktop, refresh the stream URL once before failing over.
        if (isTauri() && track?.source === 'youtube' && generalYtControl.directAudioTrackId === cid && ytUrl && !playbackSettingsRef.current.musicOffline) {
          catalogRecovery?.abort();
          const controller = new AbortController();
          catalogRecovery = controller;
          const session = activePlaySessionIdRef.current;
          const savedTime = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
          const net = musicConnection.getTransportOptions();
          void invoke<string>('stream_youtube_audio', {
            url: ytUrl,
            proxyMode: net.mode,
            proxyUrl: net.mode === 'custom' && net.proxyUrl ? net.proxyUrl : null,
            forceRefresh: true,
          })
            .then(async freshUrl => {
              if (controller.signal.aborted || currentTrackIdRef.current !== cid || activePlaySessionIdRef.current !== session) return;
              if (!freshUrl || !/^https?:\/\//i.test(freshUrl)) { advanceAfterError(); return; }
              generalYtControl.directAudioPending = freshUrl;
              try {
                audio.src = freshUrl;
                audio.load();
                if (savedTime > 0) audio.currentTime = savedTime;
                if (isPlayingMusicRef.current) await audio.play();
              } catch {
                advanceAfterError();
              } finally {
                if (generalYtControl.directAudioPending === freshUrl) generalYtControl.directAudioPending = undefined;
              }
            })
            .catch(() => { if (!controller.signal.aborted && currentTrackIdRef.current === cid) advanceAfterError(); });
          return;
        }
        advanceAfterError();
      }
    };
    const onStalled = () => {
      if (isPlayingMusicRef.current && !globalAudio.paused) {
        console.warn('Audio stalled, attempting recovery');
        globalAudio.play().catch(() => {});
      }
    };
    const onCanPlay = () => {
      const seek = restoreSeekRef.current;
      if (seek !== null) {
        restoreSeekRef.current = null;
        globalAudio.currentTime = seek * globalAudio.duration;
      }
      if (autoPlayRef.current) {
        autoPlayRef.current = false;
        playAudioInstanceRef.current(activePlaySessionIdRef.current);
      }
    };
    const onPauseExternal = () => {
      const audio=globalAudio;
      if (!audio.paused || !audio.getAttribute('src') || generalYtControl.directAudioPending) return;
      publishProgress();
      if (intentionalPauseRef.current || !isPlayingMusicRef.current) return;
      // Browser paused audio externally (lid close, sleep, etc.)
      if (currentTrackStartTimeRef.current !== null && currentTrackIdRef.current) {
        const endTime = Date.now() / 1000;
        const durationPlayed = endTime - currentTrackStartTimeRef.current;
        setTrackPlayDurations(prev => {
          const cid = currentTrackIdRef.current;
          if (!cid) return prev;
          const currentDuration = prev[cid] || 0;
          return { ...prev, [cid]: currentDuration + durationPlayed };
        });
      }
      setCurrentTrackStartTime(null);
      isPlayingMusicRef.current = false;
      setIsPlayingMusic(false);
    };
    const onPlayExternal = () => {
      const audio=globalAudio;
      if (audio.paused || !audio.getAttribute('src')) return;
      publishProgress();
      if (!currentTrackStartTimeRef.current) {
        setCurrentTrackStartTime(Date.now() / 1000);
      }
      isPlayingMusicRef.current = true;
      setIsPlayingMusic(true);
    };

    const onPlaying=()=>{recovery.played();if(retryTimer){clearTimeout(retryTimer);retryTimer=null;}};
    const handlers={timeupdate:onTimeUpdate,seeked:publishProgress,durationchange:onDurationChange,ended:onEnded,
      error:onError,stalled:onStalled,canplay:onCanPlay,pause:onPauseExternal,play:onPlayExternal,playing:onPlaying};
    const audioListeners=Object.entries(handlers).map(([event,handler])=>[event,(e:Event)=>{
      if(e.currentTarget===globalAudio)handler();
    }] as const);
    for(const audio of musicAudioElements)for(const [event,handler] of audioListeners)audio.addEventListener(event,handler);

    // sync state when tab becomes visible again (lid open, tab switch)
    const onVisibilityChange = () => {
      if (document.hidden) {
        // Tab hidden -> save listening time, pause audio
        wasPlayingBeforeHiddenRef.current = !globalAudio.paused;
        if (currentTrackStartTimeRef.current !== null && currentTrackIdRef.current) {
          const endTime = Date.now() / 1000;
          const durationPlayed = endTime - currentTrackStartTimeRef.current;
          setTrackPlayDurations(prev => {
            const cid = currentTrackIdRef.current;
            if (!cid) return prev;
            const currentDuration = prev[cid] || 0;
            return { ...prev, [cid]: currentDuration + durationPlayed };
          });
        }
        setCurrentTrackStartTime(null);
        setIsPlayingMusic(false);
        activePlaySessionIdRef.current = null;
        if (!globalAudio.paused) {
          intentionalPauseRef.current = true;
          globalAudio.pause();
          intentionalPauseRef.current = false;
        }
      } else {
        // Tab visible again -> resume local or direct-stream YouTube tracks if playing prior to hide
        const hasPlayableAudio = Boolean(
          loadedTrackIdRef.current ||
          (generalYtControl.directAudioTrackId === currentTrackIdRef.current && globalAudio.getAttribute('src'))
        );
        if (wasPlayingBeforeHiddenRef.current && currentTrackIdRef.current && hasPlayableAudio) {
          const playSessionId = crypto.randomUUID();
          activePlaySessionIdRef.current = playSessionId;
          globalAudio.play().then(() => {
            if (activePlaySessionIdRef.current === playSessionId) {
              setIsPlayingMusic(true);
              setCurrentTrackStartTime(Date.now() / 1000);
            }
          }).catch(() => {
            if (activePlaySessionIdRef.current === playSessionId) {
              setIsPlayingMusic(false);
              setCurrentTrackStartTime(null);
            }
          });
        }
        wasPlayingBeforeHiddenRef.current = false;
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      if (retryTimer) clearTimeout(retryTimer);
      catalogRecovery?.abort();
      for(const audio of musicAudioElements)for(const [event,handler] of audioListeners)audio.removeEventListener(event,handler);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (currentBlobUrlRef.current) {
        URL.revokeObjectURL(currentBlobUrlRef.current);
        currentBlobUrlRef.current = null;
      }
    };
  }, []);

  // Ã¢â€â‚¬Ã¢â€â‚¬ STUDY SESSIONS Ã¢â€â‚¬Ã¢â€â‚¬
  const lastSessionKeyRef = useRef<string>('');

  function getGradeForScore(score: number): 'AD' | 'A' | 'B' | 'C' {
    if (score >= 18) return 'AD';
    if (score >= 14) return 'A';
    if (score >= 11) return 'B';
    return 'C';
  }

  function recalcDailyPerformance(today: string) {
    const daySessions = studySessions.filter(s =>
      s.startedAt.slice(0, 10) === today && s.type !== 'break'
    );
    if (daySessions.length === 0) return;
    const totalMinutes = daySessions.reduce((sum, s) => sum + Math.round(s.duration / 60), 0);
    const avgPerception = daySessions.reduce((sum, s) => sum + (s.perception || 5), 0) / daySessions.length;
    const avgDiscomfort = daySessions.reduce((sum, s) => sum + (s.discomfort || 0), 0) / daySessions.length;
    const goalMin = settings.studyGoals?.[
      ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'][new Date().getDay()]
    ] || settings.dailyGoal || 240;
    const studyTimeScore = Math.min(10, (totalMinutes / Math.max(1, goalMin)) * 10);
    const score = Math.max(0, Math.min(20, Math.round((avgPerception * 1.5) + studyTimeScore - (avgDiscomfort * 0.5))));
    const grade = getGradeForScore(score);
    setDailyPerformances(prev => {
      const idx = prev.findIndex(p => p.date === today);
      const entry: DailyPerformance = { date: today, score, grade, totalMinutes, sessionCount: daySessions.length };
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = entry;
        return copy;
      }
      return [...prev, entry];
    });
  }

  const addStudySession = useCallback((session: Omit<StudySession, 'id'>): string | null => {
    if(session.taskId && session.taskId===activeTaskIdRef.current && !session.taskTitle) {
      session={...session,subtaskId:activeSubtaskIdRef.current || undefined,taskTitle:linkedStudyTitle(tasksRef.current.find(t=>t.id===session.taskId),activeSubtaskIdRef.current)};
    }
    const key = `${session.type}-${session.taskId || session.plannedSessionId || "free"}-${session.subtaskId || ""}-${session.duration}-${Math.floor(Date.now() / 2000)}`;
    if (key === lastSessionKeyRef.current) return null;
    lastSessionKeyRef.current = key;
    // Anti-duplicados real: solo hay UN temporizador activo, así que dos registros
    // del mismo origen (tarea/sesión planificada y mismo tipo normal/distracción)
    // que se SOLAPAN en el tiempo son el mismo estudio registrado dos veces.
    // Las rutas de distracción (pausa>10min por blur Y por reanudación del timer)
    // podían dispararse ambas para una misma ausencia y crear el duplicado.
    const nFlag = session.isDistraction ? 'd' : 'r';
    const nStart = new Date(session.startedAt).getTime();
    const nEnd = nStart + (session.duration || 0) * 1000;
    if (isFinite(nStart)) {
      const dup = (studySessions || []).find(s => {
        if (!s || !s.startedAt) return false;
        if ((s.isDistraction ? 'd' : 'r') !== nFlag) return false;
        if ((s.type === 'break') !== (session.type === 'break')) return false;
        if ((s.taskId ?? '') !== (session.taskId ?? '')) return false;
        if (((s as any).plannedSessionId ?? '') !== ((session as any).plannedSessionId ?? '')) return false;
        const sStart = new Date(s.startedAt).getTime();
        if (!isFinite(sStart)) return false;
        const sEnd = sStart + (s.duration || 0) * 1000;
        return sStart < nEnd - 60000 && nStart < sEnd - 60000;
      });
      if (dup) return dup.id;
    }
    const id = Date.now().toString();
    const newSession = { ...session, id };
    setStudySessions(prev => {
      const updated = [...prev, newSession];
      return updated;
    });
    setTimeout(() => recalcDailyPerformance(new Date().toISOString().slice(0, 10)), 0);
    return id;
  }, [studySessions, settings.dailyGoal, settings.studyGoals]);
  addStudySessionRef.current = addStudySession;

  const updateStudySession = useCallback((id: string, updates: Partial<StudySession>) => {
    setStudySessions(prev => prev.map(s => s.id === id ? { ...s, ...updates } : s));
    setTimeout(() => recalcDailyPerformance(new Date().toISOString().slice(0, 10)), 0);
  }, []);

  const deleteStudySession = useCallback((id: string) => {
    setStudySessions(prev => prev.filter(s => s.id !== id));
    setTimeout(() => recalcDailyPerformance(new Date().toISOString().slice(0, 10)), 0);
  }, []);

  // Auditoría ligera de cambios en sesiones planificadas: permite diagnosticar
  // cualquier borrado/ocultación "misteriosa" (owa_session_audit_v1, máx 100).
  const auditPlannedSession = useCallback((action: string, s: PlannedSession | { id: string; date?: string; courseId?: string; title?: string }) => {
    try {
      const key = 'owa_session_audit_v1';
      const raw = localStorage.getItem(key);
      const arr = raw ? JSON.parse(raw) : [];
      const list = (Array.isArray(arr) ? arr : []).slice(-99);
      list.push({ at: new Date().toISOString(), action, id: s.id, date: s.date, courseId: s.courseId, title: s.title });
      localStorage.setItem(key, JSON.stringify(list));
    } catch { /* noop */ }
  }, []);

  const addPlannedSession = useCallback((session: Omit<PlannedSession, 'id' | 'createdAt'>) => {
    const id = `planned_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const newSession: PlannedSession = { ...session, id, createdAt: new Date().toISOString() };
    setPlannedSessions(prev => [...prev, newSession]);
    // Marca la última sesión creada/editada para que el cronograma de Cursos
    // salte a su día (la sesión recién creada se ve SIEMPRE al instante).
    try { localStorage.setItem('owa_last_planned_session', JSON.stringify({ id, date: newSession.date, courseId: newSession.courseId })); } catch { /* noop */ }
    auditPlannedSession('add', newSession);
  }, [auditPlannedSession]);

  const updatePlannedSession = useCallback((id: string, updates: Partial<PlannedSession>) => {
    setPlannedSessions(prev => {
      const target = prev.find(s => s.id === id);
      if (target) {
        const next = { ...target, ...updates };
        if (updates.date || updates.courseId || updates.title) {
          try { localStorage.setItem('owa_last_planned_session', JSON.stringify({ id, date: next.date, courseId: next.courseId })); } catch { /* noop */ }
        }
        auditPlannedSession('update', next);
        return prev.map(s => s.id === id ? next : s);
      }
      return prev;
    });
  }, [auditPlannedSession]);

  const deletePlannedSession = useCallback((id: string) => {
    setPlannedSessions(prev => {
      const target = prev.find(s => s.id === id);
      if (target) auditPlannedSession('delete', target);
      return prev.filter(s => s.id !== id);
    });
  }, [auditPlannedSession]);

  const reorderPlannedSessions = useCallback((orderedIds: string[]) => {
    setPlannedSessions(prev => {
      const byId = new Map(prev.map(s => [s.id, s]));
      const reordered: PlannedSession[] = [];
      orderedIds.forEach((id, i) => {
        const s = byId.get(id);
        if (s) reordered.push({ ...s, sortOrder: i });
      });
      const rest = prev.filter(s => !orderedIds.includes(s.id));
      return [...reordered, ...rest];
    });
  }, []);

  const incrementSessionTime = useCallback(() => {
    setSessionTime(prev => prev + 1);
  }, []);

  const incrementDailyStudyTime = useCallback(() => {
    const today = format(new Date(), 'yyyy-MM-dd');
    setDailyStudyDate(prev => {
      if (prev && prev !== today) {
        setDailyStudyTime(0);
      }
      return today;
    });
    setDailyStudyTime(prev => prev + 1);
    setWeeklyStudyTime(prev => ({ ...prev, [today]: (prev[today] || 0) + 1 }));
  }, []);

  const incrementPomodoroSessions = useCallback(() => {
    setPomodoroSessions(prev => prev + 1);
  }, []);

  const resetPomodoroSessions = useCallback(() => {
    setPomodoroSessions(0);
  }, []);

  // Update refs and persistence in the same action, before another click/timer tick.
  const commitTimerLink = useCallback((taskId: string | null, sessionId: string | null, subtaskId: string | null = null) => {
    timerLinkRevision.current++;
    const record = { activeTaskId: taskId, activeSubtaskId: taskId ? subtaskId : null, activePlannedSessionId: sessionId, updatedAt: Date.now() };
    activeTaskIdRef.current = taskId;
    activeSubtaskIdRef.current = record.activeSubtaskId;
    setActiveSubtaskId(record.activeSubtaskId);
    activePlannedSessionIdRef.current = sessionId;
    setActiveTaskId(taskId);
    setActivePlannedSessionId(sessionId);
    try {
      localStorage.removeItem('owa_study_task_id');
      localStorage.removeItem('owa_study_task_title');
      localStorage.setItem('owa_timer_link_v1', JSON.stringify(record));
    } catch { /* IndexedDB fallback below. */ }
    timerLinkWrites.current = timerLinkWrites.current.catch(() => {}).then(() => set('owa_timer_link_v1', record)).catch(() => {
      let mirrored = false;
      try { mirrored = localStorage.getItem('owa_timer_link_v1') === JSON.stringify(record); } catch {}
      if (!mirrored) addNotification('No se pudo guardar el vínculo de Estudio.', 'error');
    });
  }, [addNotification]);
  const linkTaskToTimer = useCallback((taskId: string, subtaskId?: string) => {
    const unavailable = taskLinkUnavailable(tasksRef.current.find(t => t.id === taskId));
    if (unavailable) { addNotification(unavailable, 'info'); return; }
    if (subtaskId) {
      const sub=tasksRef.current.find(t=>t.id===taskId)?.subtasks.find(s=>s.id===subtaskId);
      if (!sub || sub.done || !sub.title.trim()) {addNotification("Esta subtarea no está disponible para estudiar.","info");return;}
    }
    const next = changeTimerLink({ activeTaskId: activeTaskIdRef.current,
 activePlannedSessionId: activePlannedSessionIdRef.current }, 'task', taskId);
    commitTimerLink(next.activeTaskId, next.activePlannedSessionId, subtaskId || null);
  }, [commitTimerLink, addNotification]);
  const unlinkTaskFromTimer = useCallback(() => {
    commitTimerLink(null, activePlannedSessionIdRef.current);
  }, [commitTimerLink]);
  const linkPlannedSessionToTimer = useCallback((id: string) => {
    const candidate = plannedSessions.find(s => s.id === id);
    const unavailable = sessionLinkUnavailable(candidate) || (candidate && !courses.some(c => c.id === candidate.courseId) ? 'El curso de esta sesión ya no existe.' : null);
    if (unavailable) { addNotification(unavailable, 'info'); return; }
    const next = changeTimerLink({ activeTaskId: activeTaskIdRef.current,
 activePlannedSessionId: activePlannedSessionIdRef.current }, 'session', id);
    commitTimerLink(next.activeTaskId, next.activePlannedSessionId);
  }, [commitTimerLink, plannedSessions, courses, addNotification]);
  const unlinkPlannedSessionFromTimer = useCallback(() => {
    commitTimerLink(activeTaskIdRef.current, null, activeSubtaskIdRef.current);
  }, [commitTimerLink]);

  // Discard orphaned links only after the real library has finished loading.
  useEffect(() => {
    if (!hydrated || !timerLinkHydrated) return;
    const taskId = activeTaskId && tasks.some(t => t.id === activeTaskId) ? activeTaskId : null;
    const sessionId = activePlannedSessionId && plannedSessions.some(s => s.id === activePlannedSessionId) ? activePlannedSessionId : null;
    const subtaskId = taskId && tasks.find(t=>t.id===taskId)?.subtasks.some(s=>s.id===activeSubtaskId && !s.done) ? activeSubtaskId : null;
    if (taskId !== activeTaskId || sessionId !== activePlannedSessionId || subtaskId !== activeSubtaskId) commitTimerLink(taskId, sessionId, subtaskId);
  }, [hydrated, timerLinkHydrated, tasks, plannedSessions, activeTaskId, activeSubtaskId, activePlannedSessionId, commitTimerLink]);

  const navigateToCourse = useCallback((courseId: string, groupId?: string, topicId?: string) => {
    setCourseDeepLink({ courseId, groupId, topicId });
    setNavigateTo('curso_detalle' as ViewId);
  }, []);

  const toggleTimer = useCallback(() => {
    setIsTimerActive(prev => !prev);
  }, []);

  const resetTimer = useCallback(() => {
    setIsTimerActive(false);
    setSessionTime(0);
    setIsRest(false);
    setAccumulatedPauseTime(0);
    setPauseStartTime(null);
    setDistractionCount(0);
    setShowRestPrompt(false);
  }, []);

  const startSubtaskStudy = useCallback((taskId:string,subtaskId:string):boolean => {
    const task=tasksRef.current.find(t=>t.id===taskId);
    const sub=task?.subtasks.find(s=>s.id===subtaskId);
    const unavailable=taskLinkUnavailable(task);
    if(unavailable || !sub || sub.done || !sub.title.trim()){addNotification(unavailable || 'Esta subtarea no está disponible para estudiar.','info');return false;}
    if(activeTaskIdRef.current===taskId && activeSubtaskIdRef.current===subtaskId && !isRestRef.current){setIsTimerActive(true);return true;}
    const elapsed=sessionTimeRef.current;
    if(elapsed>0 && !isRestRef.current) {
      addStudySession({type:sessionTypeRef.current,startedAt:new Date(Date.now()-elapsed*1000).toISOString(),endedAt:new Date().toISOString(),duration:elapsed,taskId:activeTaskIdRef.current || undefined,subtaskId:activeSubtaskIdRef.current || undefined,taskTitle:linkedStudyTitle(tasksRef.current.find(t=>t.id===activeTaskIdRef.current),activeSubtaskIdRef.current),plannedSessionId:activePlannedSessionIdRef.current || undefined,pauseCount:distractionCountRef.current,pauseDuration:accumulatedPauseTimeRef.current});
    }
    linkTaskToTimer(taskId,subtaskId);
    resetTimer();
    setSessionType('pomodoro');
    const blockMinutes=Math.max(1,Math.min(120,Math.round(sub.estimatedMinutes||((task?.estimatedMinutes||60)/Math.max(1,task?.subtasks.filter(s=>!s.done).length||1)))));
    setSettings(previous=>({...previous,pomodoroTime:blockMinutes*60,pomodoroEndAt:undefined}));
    setIsTimerActive(true);
    return true;
  },[addNotification,addStudySession,linkTaskToTimer,resetTimer]);

  const handlePomodoroBannerClick = useCallback(() => {
    const actualDuration = completionSessionTimeRef.current;
    if (actualDuration < 1) return;
    if (isRestRef.current) { setShowRestPrompt(false); return; }
    completionSessionTimeRef.current = 0;
    addStudySession({
      type: 'pomodoro',
      startedAt: new Date(Date.now() - actualDuration * 1000).toISOString(),
      endedAt: new Date().toISOString(),
      duration: actualDuration,
      taskId: activeTaskIdRef.current || undefined,
      plannedSessionId: activePlannedSessionIdRef.current || undefined,
      courseId: undefined,
      pauseCount: distractionCountRef.current,
      pauseDuration: accumulatedPauseTimeRef.current,
    });
    incrementPomodoroSessions();
    setIsRest(true);
    setSessionTime(0);
    setIsTimerActive(true);
    setShowRestPrompt(false);
  }, [addStudySession, incrementPomodoroSessions, setSessionTime, setIsTimerActive]);

  useEffect(() => {
    if (!isRest) return;
    const long = pomodoroSessions > 0 && pomodoroSessions % (settings.pomodoroGoal || 4) === 0;
    const limit = long ? (settings.longBreakTime || 900) : (settings.shortBreakTime || 300);
    if (sessionTime < limit) return;
    const end = Date.now();
    addStudySession({
      type: 'break', startedAt: new Date(end - limit * 1000).toISOString(),
      endedAt: new Date(end).toISOString(), duration: limit, pauseCount: 0, pauseDuration: 0,
    });
    setIsTimerActive(false);
    setIsRest(false);
    setSessionTime(0);
    if (settings.notifications !== false && settings.event_break !== false) {
      void import('../lib/notifications').then(({ notifyBreakOver }) => notifyBreakOver());
    }
    if (settings.soundEffects) playStudyAlarm('break');
    addNotification(long ? 'Descanso largo completado' : 'Descanso completado', 'success');
  }, [isRest, sessionTime, pomodoroSessions, settings.pomodoroGoal, settings.longBreakTime, settings.shortBreakTime,
    settings.notifications, settings.event_break, settings.soundEffects, addStudySession, addNotification]);

  // Listen for timer:startRest from FloatingTimer window
  useEffect(() => {
    const unlisten = listen('timer:startRest', () => {
      handlePomodoroBannerClick();
      setNavigateTo('estudio');
    });
    return () => { unlisten.then(fn => fn()); };
  }, [handlePomodoroBannerClick, setNavigateTo]);

  // Ã¢â€â‚¬Ã¢â€â‚¬ DOWNLOADS Ã¢â€â‚¬Ã¢â€â‚¬
  const addToDownloadQueue = useCallback((item: Omit<DownloadItem, 'id' | 'progress' | 'status' | 'completedItems'>): string => {
    const id = `dl_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const newItem: DownloadItem = {
      ...item,
      format:item.format||playbackSettingsRef.current.downloadFormat||'mp3',
      videoQuality:item.videoQuality||playbackSettingsRef.current.downloadVideoQuality||'1080',
      id,
      progress: 0,
      status: 'queued',
      completedItems: 0,
    };
    setDownloadQueue(prev => [...prev, newItem]);
    return id;
  }, []);

  const updateDownloadProgress = useCallback((id: string, progress: number) => {
    setDownloadQueue(prev => {
      const current = prev.find(job => job.id === id);
      if (current?.status !== 'downloading' || Math.round(current.progress * 100) === Math.round(progress * 100)) return prev;
      return prev.map(job => job.id === id ? { ...job, progress } : job);
    });
  }, []);

  const recordDownloadFile = useCallback((id: string, path: string) => {
    setDownloadQueue(prev => prev.map(job => job.id === id ? { ...job, outputFile: path } : job));
  }, []);

  const updateDownloadStatus = useCallback((id: string, status: DownloadItem['status'], errorMessage?: string) => {
    setDownloadQueue(prev => prev.map(d => d.id === id ? { ...d, status, progress: status === 'queued' ? 0 : d.progress, errorMessage: status === 'queued' ? undefined : errorMessage || d.errorMessage } : d));
  }, []);

  const removeFromDownloadQueue = useCallback((id: string) => {
    setDownloadQueue(prev => prev.filter(d => d.id !== id));
  }, []);

  const clearCompletedDownloads = useCallback(() => {
    setDownloadQueue(prev => prev.filter(d => d.status === 'downloading' || d.status === 'queued'));
  }, []);

  const setDownloadPathCb = useCallback((path: string) => {
    setDownloadPathState(path);
    localStorage.setItem('owa_download_path', path);
    try {
      import('../lib/musicApi').then(m => m.setDownloadPath(path)).catch(() => {});
    } catch { /* not in Tauri */ }
  }, []);

  // Ã¢â€â‚¬Ã¢â€â‚¬ SETTINGS Ã¢â€â‚¬Ã¢â€â‚¬
  const updateSettingsCb = useCallback((updates: Partial<Settings>) => {
    setSettings(prev => {
      const today = format(new Date(), 'yyyy-MM-dd');
      let extra: Partial<Settings> = {};
      if (updates.dailyGoal !== undefined && updates.dailyGoal !== prev.dailyGoal) {
        extra = {
          dailyGoalHistory: { ...prev.dailyGoalHistory, [today]: updates.dailyGoal },
          initialDailyGoal: prev.initialDailyGoal ?? prev.dailyGoal,
        };
      }
      const next = { ...prev, ...(updates.pomodoroTime !== undefined ? { pomodoroEndAt: undefined } : {}), ...updates, ...extra };
      writeMirroredState('app_settings', 'west_app_settings_v1', next);
      return next;
    });
  }, []);

  // Ã¢â€â‚¬Ã¢â€â‚¬ INTEGRATIONS Ã¢â€â‚¬Ã¢â€â‚¬
  const triggerCalendarSync = useCallback(async () => {
    try {
      const { syncAppEventsToGoogle } = await import('../lib/google/calendar');
      const { synced } = await syncAppEventsToGoogle(
        events.map(e => ({ id: e.id, title: e.title, description: e.description, date: e.date, startTime: e.startTime, endTime: e.endTime, color: e.color }))
      );
      setLastCalendarSync(new Date().toISOString());
    } catch (e) {
      console.error('Calendar sync failed:', e);
    }
  }, [events, setEvents]);

  const triggerDriveBackup = useCallback(async (): Promise<string | null> => {
    try {
      const { backupAppData } = await import('../lib/google/drive');
      const url = await backupAppData({
        tasks, notes, noteFolders, courses, events, studySessions, settings,
      });
      return url;
    } catch (e) {
      console.error('Drive backup failed:', e);
      return null;
    }
  }, [tasks, notes, noteFolders, courses, events, studySessions, settings]);

  const importGoogleEventsCb = useCallback(async (): Promise<number> => {
    try {
      const { importGoogleEvents: importEvents } = await import('../lib/google/calendar');
      const { imported } = await importEvents();
      for (const ev of imported) {
        addEvent({ title: ev.title, date: ev.date, startTime: ev.startTime, endTime: ev.endTime, color: ev.color, description: '', allDay: false, tags: [], files: [], recurring: 'none' });
      }
      return imported.length;
    } catch (e) { console.error('Import events failed:', e); return 0; }
  }, [addEvent]);

  type SyncCounts = { created: number; updated: number; pushed: number; deleted: number; errors: number };
  const runningGoogleSync = useRef<Partial<Record<'calendar' | 'tasks', Promise<SyncCounts>>>>({});
  const runGoogleSync = useCallback((service: 'calendar' | 'tasks', sync: () => Promise<SyncCounts>) => {
    const running = runningGoogleSync.current[service];
    if (running) return running;
    const next = Promise.resolve().then(sync).finally(() => { delete runningGoogleSync.current[service]; });
    runningGoogleSync.current[service] = next;
    return next;
  }, []);

  const syncCalendarTwoWayCb = useCallback(() => runGoogleSync('calendar', async () => {
    try {
      const [{ syncCalendarTwoWay }, planner] = await Promise.all([
        import('../lib/google/calendar'),
        loadPlanner(),
      ]);
      const { events: cleanLocal, removed: initialRemoved } = dedupePlannerEvents(planner.events);
      const bridgeInput = cleanLocal.map(p => ({
        id: 'plan:' + p.id,
        title: p.title,
        description: p.description || '',
        date: p.date,
        startTime: p.startTime || '',
        endTime: p.endTime || '',
        allDay: !!p.allDay,
        color: p.color || 'var(--accent)',
        googleEventId: p.googleEventId,
      }));
      const res = await syncCalendarTwoWay(bridgeInput);

      const mapById = new Map<string, string>();
      for (const m of res.newMappings) {
        const localId = m.appEventId.startsWith('plan:') ? m.appEventId.slice(5) : m.appEventId;
        mapById.set(localId, m.googleEventId);
      }
      const updatesByAppId = new Map<string, (typeof res.updates)[number]>();
      const updatesByGoogleId = new Map<string, (typeof res.updates)[number]>();
      for (const u of res.updates) {
        const localId = u.id.startsWith('plan:') ? u.id.slice(5) : u.id;
        updatesByAppId.set(localId, u);
        if (u.googleEventId) updatesByGoogleId.set(u.googleEventId, u);
      }

      let nextEvents = cleanLocal.map(ev => {
        const mappedGid = mapById.get(ev.id);
        const upd = updatesByAppId.get(ev.id) || (ev.googleEventId ? updatesByGoogleId.get(ev.googleEventId) : undefined);
        if (!mappedGid && !upd) return ev;
        return {
          ...ev,
          ...(upd ? {
            title: upd.changes.title,
            description: upd.changes.description,
            date: upd.changes.date,
            startTime: upd.changes.startTime,
            endTime: upd.changes.endTime,
            allDay: upd.changes.allDay,
          } : {}),
          ...(mappedGid ? { googleEventId: mappedGid } : upd?.googleEventId ? { googleEventId: upd.googleEventId } : {}),
        };
      });

      const knownGoogleIds = new Set(nextEvents.map(e => e.googleEventId).filter(Boolean) as string[]);
      let appended = false;
      for (const ev of res.imported) {
        if (ev.googleEventId && knownGoogleIds.has(ev.googleEventId)) continue;
        if (ev.googleEventId) knownGoogleIds.add(ev.googleEventId);
        nextEvents.push({
          id: ev.googleEventId ? 'gcal_' + ev.googleEventId : (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString()),
          title: ev.title,
          date: ev.date,
          allDay: !!ev.allDay,
          startTime: ev.startTime,
          endTime: ev.endTime,
          color: ev.color,
          description: ev.description,
          googleEventId: ev.googleEventId,
          repeat: 'none',
          attachments: [],
        });
        appended = true;
      }

      const finalPass = dedupePlannerEvents(nextEvents);
      nextEvents = finalPass.events;
      const storeChanged = initialRemoved > 0 || finalPass.removed > 0 || mapById.size > 0 || res.updates.length > 0 || appended;

      if (storeChanged) {
        await savePlanner(nextEvents, planner.classes);
        setPlanEvents(nextEvents.map(e => ({
          id: e.id, title: e.title, description: e.description || '', date: e.date,
          startTime: e.startTime || '', endTime: e.endTime || '', allDay: !!e.allDay,
          color: e.color || 'var(--accent)', googleEventId: e.googleEventId,
        })));
        setPlanSyncImports([]);
        setPlanSyncTick(t => t + 1);
      }

      if (!res.errors) setLastCalendarSync(new Date().toISOString());
      return { created: res.created, updated: res.updated, pushed: res.pushed, deleted: res.deleted, errors: res.errors };
    } catch (e) {
      console.error('Calendar two-way sync failed:', e);
      return { created: 0, updated: 0, pushed: 0, deleted: 0, errors: 1 };
    }
  }), [setLastCalendarSync, setPlanEvents, runGoogleSync]);

  const triggerTasksSync = useCallback(async () => {
    try {
      const { syncAppTasksToGoogle } = await import('../lib/google/tasks');
      const { synced } = await syncAppTasksToGoogle(
        tasks.map(t => ({ id: t.id, title: t.title, description: t.notes || '', status: t.status === 'completado' ? 'completed' as const : t.status === 'progreso' ? 'in_progress' as const : 'pending' as const, dueDate: t.dueDate }))
      );
      if (synced > 0) addNotification(`${synced} tareas sincronizadas con Google Tasks`, 'success');
    } catch (e) { console.error('Tasks sync failed:', e); }
  }, [tasks]);

  // Empuja un evento del Planificador a Google Calendar al crearlo/editarlo
  const syncPlanEventToGoogle = useCallback(async (ev: PlanEventBridge): Promise<string | null> => {
    if (!googleConnected) return ev.googleEventId || null;
    try {
      const { createEvent, updateEvent: gUpdate, toGoogleInput } = await import('../lib/google/calendar');
      const input = { ...toGoogleInput(ev), extendedProperties: { private: { owaId: 'plan:' + ev.id } } };
      if (ev.googleEventId) {
        await gUpdate(ev.googleEventId, input);
        return ev.googleEventId;
      }
      const created = await createEvent(input);
      return created.id;
    } catch (e) {
      console.error('Plan event -> Google failed:', e);
      return ev.googleEventId || null;
    }
  }, [googleConnected]);

  // Elimina un evento del Planificador en Google Calendar
  const deletePlanEventFromGoogle = useCallback(async (googleEventId: string): Promise<void> => {
    if (!googleConnected || !googleEventId) return;
    try {
      const { deleteEvent } = await import('../lib/google/calendar');
      await deleteEvent(googleEventId);
    } catch (e) { console.error('Delete plan event from Google failed:', e); }
  }, [googleConnected]);

  const importGoogleTasksCb = useCallback(async (): Promise<number> => {
    try {
      const { importGoogleTasks: importTasks } = await import('../lib/google/tasks');
      const { imported } = await importTasks();
      for (const t of imported) {
        addTask({
          title: t.title, course: '', courseColor: '', priority: 'medium',
          urgent: false, important: false,
          dueDate: t.dueDate,
        });
      }
      return imported.length;
    } catch (e) { console.error('Import tasks failed:', e); return 0; }
  }, [addTask]);

  const syncTasksTwoWayCb = useCallback(() => runGoogleSync('tasks', async () => {
    try {
      const { syncTasksTwoWay } = await import('../lib/google/tasks');
      const { tasks: cleanSnapshot, removed: initialRemoved } = dedupeAppTasks(tasksRef.current);
      const res = await syncTasksTwoWay(
        cleanSnapshot.map(t => ({
          id: t.id, title: t.title, notes: t.notes || '', dueDate: t.dueDate,
          status: t.status === 'completado' ? 'completed' as const : t.status === 'progreso' ? 'in_progress' as const : 'pending' as const,
          googleTaskId: t.googleTaskId,
        }))
      );
      const mappings = new Map(res.newMappings.map(m => [m.appTaskId, m.googleTaskId]));
      const updatesById = new Map(res.updates.map(u => [u.id, u.changes]));

      if (initialRemoved > 0 || mappings.size > 0 || res.updates.length > 0 || res.imported.length > 0) {
        setTasks(prev => {
          let next = dedupeAppTasks(prev).tasks.map(t => {
            const gid = mappings.get(t.id);
            const ch = updatesById.get(t.id);
            if (!gid && !ch) return t;
            const nextStatus = ch
              ? (ch.status === 'completed' ? 'completado' : ch.status === 'in_progress' ? 'progreso' : 'inicio')
              : t.status;
            return {
              ...t,
              ...(gid ? { googleTaskId: gid } : {}),
              ...(ch ? {
                title: ch.title,
                notes: ch.notes,
                dueDate: ch.dueDate,
                status: nextStatus,
                ...(nextStatus === 'completado' && t.status !== 'completado' ? { completedAt: new Date().toISOString() } : {}),
                ...(nextStatus !== 'completado' && t.status === 'completado' ? { completedAt: undefined } : {}),
              } : {}),
            };
          });
          const knownGoogleIds = new Set(next.map(t => t.googleTaskId).filter(Boolean) as string[]);
          const knownFps = new Set(next.map(t => taskFingerprint(t)));
          for (const t of res.imported) {
            if (t.googleTaskId && knownGoogleIds.has(t.googleTaskId)) continue;
            const fp = taskFingerprint(t);
            if (knownFps.has(fp)) continue;
            if (t.googleTaskId) knownGoogleIds.add(t.googleTaskId);
            knownFps.add(fp);
            const isCompleted = t.status === 'completed';
            next.push({
              id: (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString() + Math.random().toString(36).slice(2, 6)),
              title: t.title,
              course: '',
              courseColor: '',
              priority: 'medium',
              urgent: false,
              important: false,
              dueDate: t.dueDate,
              notes: t.notes || '',
              apuntes: '',
              files: [],
              subtasks: [],
              studyTime: 0,
              createdAt: new Date().toISOString(),
              status: isCompleted ? 'completado' : 'inicio',
              ...(isCompleted ? { completedAt: new Date().toISOString() } : {}),
              googleTaskId: t.googleTaskId,
            });
          }
          return dedupeAppTasks(next).tasks;
        });
      }

      if (!res.errors) {
        try { localStorage.setItem('west_last_tasks_sync', new Date().toISOString()); } catch {}
      }
      return { created: res.created, updated: res.updated, pushed: res.pushed, deleted: res.deleted, errors: res.errors };
    } catch (e) {
      console.error('Tasks two-way sync failed:', e);
      return { created: 0, updated: 0, pushed: 0, deleted: 0, errors: 1 };
    }
  }), [runGoogleSync]);

  // ── Auto-sync de Google (Calendar + Tasks) ────────────────────────────────
  const googleConnectedRef = useRef(googleConnected);
  useEffect(() => { googleConnectedRef.current = googleConnected; }, [googleConnected]);
  const calendarSyncEnabledRef = useRef(calendarSyncEnabled);
  useEffect(() => { calendarSyncEnabledRef.current = calendarSyncEnabled; }, [calendarSyncEnabled]);
  const syncCalendarTwoWayRef = useRef(syncCalendarTwoWayCb);
  useEffect(() => { syncCalendarTwoWayRef.current = syncCalendarTwoWayCb; });
  const syncTasksTwoWayRef = useRef(syncTasksTwoWayCb);
  useEffect(() => { syncTasksTwoWayRef.current = syncTasksTwoWayCb; });
  const lastAutoSyncRef = useRef(0);

  useEffect(() => {
    if (!googleConnected || !calendarSyncEnabled) return;
    let disposed = false;
    const runAutoSync = async () => {
      if (disposed || !googleConnectedRef.current || !calendarSyncEnabledRef.current) return;
      if (document.hidden || !navigator.onLine) return;
      const now = Date.now();
      if (now - lastAutoSyncRef.current < 60_000) return;
      lastAutoSyncRef.current = now;
      try { await syncCalendarTwoWayRef.current(); } catch (e) { console.error('Auto-sync Calendar falló:', e); }
      try { await syncTasksTwoWayRef.current(); } catch (e) { console.error('Auto-sync Tasks falló:', e); }
    };
    const onVisible = () => { void runAutoSync(); };
    const first = setTimeout(() => { runAutoSync(); }, 10_000);
    const iv = setInterval(runAutoSync, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onVisible);
    return () => { disposed = true; clearTimeout(first); clearInterval(iv); document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('online', onVisible); };
  }, [googleConnected, calendarSyncEnabled]);

  useEffect(() => {
    if (!googleConnected) return;
    let disposed = false;
    let active = false;
    const refreshClassroom = async () => {
      const linked = latestCourses.current.filter(course => course.googleClassroomId);
      if (disposed || active || !linked.length || document.hidden || !navigator.onLine) return;
      active = true;
      try {
        const { readClassroomMaterial } = await import('../lib/google/classroom');
        for (const entry of linked) {
          if (disposed) return;
          try {
            const remote = await readClassroomMaterial(entry.googleClassroomId!);
            if (disposed) return;
            setCourses(previous => {
              const course = previous.find(item => item.id === entry.id && item.googleClassroomId === entry.googleClassroomId);
              if (!course) return previous;
              const groups = [...(course.groups || [])];
              const topics = [...(course.studyTopics || [])];
              let changed = false;
              for (const group of remote.groups || []) if (!groups.some(local => local.id === group.id)) { groups.push(group); changed = true; }
              const byId = new Map(topics.map((topic,index) => [topic.id,index]));
              for (const topic of remote.studyTopics || []) {
                const index = byId.get(topic.id);
                if (index === undefined) { topics.push(topic); changed = true; continue; }
                const known = new Set(topics[index].materials.map(material => material.id));
                const added = topic.materials.filter(material => !known.has(material.id));
                if (added.length) { topics[index] = { ...topics[index], materials: [...topics[index].materials, ...added] }; changed = true; }
              }
              return changed ? previous.map(item => item === course ? { ...course, groups, studyTopics: topics } : item) : previous;
            });
          } catch { /* An inaccessible class stays intact. */ }
        }
      } finally { active = false; }
    };
    const first = window.setTimeout(refreshClassroom, 25_000);
    const timer = window.setInterval(refreshClassroom, 15 * 60_000);
    return () => { disposed = true; window.clearTimeout(first); window.clearInterval(timer); };
  }, [googleConnected]);

  const searchYouTubeMusicCb = useCallback(async (query: string) => {
    try {
      const { searchStudyMusic } = await import('../lib/google/youtube');
      return await searchStudyMusic(query);
    } catch (e) { console.error('YouTube search failed:', e); return []; }
  }, []);

  const searchVideosCb = useCallback(async (query: string) => {
    try {
      const { searchVideos } = await import('../lib/google/youtube');
      return await searchVideos(query);
    } catch (e) { console.error('Video search failed:', e); return []; }
  }, []);

  const importClassroomCoursesCb = useCallback(async () => {
    try {
      const { importClassroomCourses } = await import('../lib/google/classroom');
      const { courses: imported } = await importClassroomCourses();
      const snapshot = latestCourses.current;
      for (const c of imported) {
        const norm = normalizeSyncText(c.name);
        const exists = snapshot.find(x =>
          x.id === c.id ||
          x.googleClassroomId === c.id ||
          normalizeSyncText(x.name) === norm,
        );
        if (!exists) addCourse({ id: c.id, googleClassroomId: c.id, name: c.name, color: c.color || '#6366f1', progress: 0, totalTasks: 0, completedTasks: 0, hoursStudied: 0 });
      }
    } catch (e) { console.error('Classroom import failed:', e); }
  }, [addCourse]);

  const importClassroomAssignmentsCb = useCallback(async (): Promise<number> => {
    try {
      const { importClassroomAssignments } = await import('../lib/google/classroom');
      let count = 0;
      const currentCourses = latestCourses.current;
      const currentTasks = tasksRef.current;
      for (const course of currentCourses.filter(course => course.googleClassroomId || /^\d{6,}$/.test(course.id))) {
        try {
          const { assignments } = await importClassroomAssignments(course.googleClassroomId || course.id);
          const courseNorm = normalizeSyncText(course.name);
          for (const a of assignments) {
            const titleNorm = normalizeSyncText(a.title);
            const exists = currentTasks.find(t =>
              (normalizeSyncText(t.title) === titleNorm && normalizeSyncText(t.course) === courseNorm) ||
              (a.url && Array.isArray(t.files) && t.files.some(f => f.path === a.url)),
            );
            if (!exists) {
              // Extract file url if present and build a list item
              const filesList = a.url ? [{ id: Date.now().toString() + Math.random().toString(36).substr(2, 5), name: 'Enlace a Classroom', path: a.url, type: 'link' }] : [];
              addTask({
                title: a.title,
                course: course.name,
                courseColor: course.color,
                priority: 'medium',
                urgent: false,
                important: false,
                dueDate: a.dueDate,
                notes: a.description || '',
                files: filesList
              });
              count++;
            }
          }
        } catch (err) {
          // Skip local-only or failed courses silently
        }
      }
      return count;
    } catch (e) {
      console.error('Classroom assignments import failed:', e);
      return 0;
    }
  }, [addTask]);

  const exportNotesToGoogleDocCb = useCallback(async (): Promise<string | null> => {
    try {
      const { exportNotesToDoc } = await import('../lib/google/docs');
      const url = await exportNotesToDoc(
        notes.map(n => ({ title: n.title, content: n.content, folder: noteFolders.find(f => f.id === n.folderId)?.name }))
      );
      addNotification('Notas exportadas a Google Docs', 'success');
      return url;
    } catch (e) { console.error('Export notes failed:', e); return null; }
  }, [notes, noteFolders]);

  const exportStatsToGoogleSheetsCb = useCallback(async (): Promise<string | null> => {
    try {
      const { exportStatsToSheet } = await import('../lib/google/docs');
      const headers = ['Día', 'Minutos Estudio', 'Tareas Completadas', 'Pomodoros'];
      const today = format(new Date(), 'yyyy-MM-dd');
      const data = [[today, Math.floor(sessionTime / 60), tasks.filter(t => t.status === 'completado').length, pomodoroSessions]];
      const url = await exportStatsToSheet(headers, data);
      addNotification('Estadísticas exportadas a Google Sheets', 'success');
      return url;
    } catch (e) { console.error('Export stats failed:', e); return null; }
  }, [sessionTime, tasks, pomodoroSessions]);

  const loadGoogleProfileCb = useCallback(async () => {
    try {
      const { getProfile } = await import('../lib/google/people');
      return await getProfile();
    } catch (e) { console.error('Load profile failed:', e); return null; }
  }, []);

  const searchStudyResourcesCb = useCallback(async (topic: string) => {
    try {
      const { searchStudyResources } = await import('../lib/google/customsearch');
      return await searchStudyResources(topic);
    } catch (e) { console.error('Search failed:', e); return []; }
  }, []);

  const createStudyQuizCb = useCallback(async (courseName: string, topics: string[]) => {
    try {
      const { createStudyQuiz } = await import('../lib/google/forms');
      return await createStudyQuiz(courseName, topics);
    } catch (e) { console.error('Create quiz failed:', e); return null; }
  }, []);

  const initFirebaseNotificationsCb = useCallback(async (): Promise<string | null> => {
    try {
      const { initFirebase, requestNotificationPermission } = await import('../lib/firebase');
      const ok = initFirebase();
      if (!ok) return null;
      return await requestNotificationPermission();
    } catch (e) { console.error('Firebase init failed:', e); return null; }
  }, []);

  const setQueueSourcePersisted=useCallback((source:{pool:string[];name?:string}|null)=>{
    const prevName=queueSourceRef.current?.name||'';
    const nextName=source?.name||'';
    if(prevName!==nextName){
      const keep=currentTrackIdRef.current&&source?.pool.includes(currentTrackIdRef.current)?[currentTrackIdRef.current]:[];
      resetMusicCycle(keep);
    }
    queueSourceRef.current=source;setQueueSource(source);rememberQueueSource(source);
  },[resetMusicCycle]);
  const queueResumed=useRef(false);
  useEffect(()=>{
    if(!hydrated||!tracks.length||queueResumed.current)return;queueResumed.current=true;
    let session=1;try{session=(Number(localStorage.getItem('apheka_music_boot_v1'))||0)+1;localStorage.setItem('apheka_music_boot_v1',String(session));}catch{}
    const resumed=resumeLibraryQueue(tracks.filter(isLibraryTrack).map(track=>track.id),currentTrackId,musicQueue,readQueueIntent(),'boot:'+session,tracks.map(track=>track.id));
    queueSourceRef.current=resumed.source;musicQueueRef.current=resumed.queue;setQueueSource(resumed.source);setMusicQueue(resumed.queue);
  },[hydrated,tracks,currentTrackId]);

  const value: AppContextType = {
    persistWorkspace: async () => {
      if (!hydrated || sessionStorage.getItem('owa_restore_pending')) throw new Error('Espera a que termine de cargar o restaurar el espacio de trabajo.');
      await saveBeforeUnloadRef.current?.(undefined, true);
    },
    tasks, habits, notes, noteFolders, courses, events, tracks, studySessions, plannedSessions,
    hydrated,
    settings, sessionTime, sessionType, weeklyStudyTime, dailyStudyTime, pomodoroSessions,
    activeTaskId, activeSubtaskId, timerLocked, isTimerActive, roundsCompleted, showCompletion,
    showRestPrompt, setShowRestPrompt, handlePomodoroBannerClick,
    currentTrackId, coverModalTrackId, youtubeVideoUrl, setYoutubeVideoUrl, isPlayingMusic, isAudioLoading, musicVolume, musicProgress, musicDuration, setMusicDuration: setMusicDurationCb, musicListeningTime, dailyMusicTime, weeklyMusicTime, monthlyMusicTime, shuffleMode, repeatMode,
    trackHistory, musicTraversal, playCounts, musicQueue, upNextQueue, musicCyclePlayed, queueSource, downloadQueue, artists,
    googleConnected, calendarSyncEnabled, lastCalendarSync, importState,
    addTask, updateTask, deleteTask, toggleTaskStatus, clearAllTasks, deleteCompletedTasks, deleteOldCompletedTasks, reorderTasks,
    addSubTask, toggleSubTask, deleteSubTask, addTaskFile, removeTaskFile, incrementTaskStudyTime,
    addNote, updateNote, updateNoteVisual, deleteNote, restoreNote, permanentlyDeleteNote, addNoteFolder, deleteNoteFolder, reorderFolders, reorderNotes, updateNoteFolder, duplicateNote, flushNoteContent,
    addCourse, updateCourse, deleteCourse, reorderCourses,
    addEvent, updateEvent, deleteEvent,
    addHabit, recordHabitMetric, updateHabit, deleteHabit, setHabits,
    addTrack, updateTrack, deleteTrack, toggleTrackFavorite, importLocalTracks,
    scanFolderForAudio, checkLocalFileExists, findMissingLocalFiles, removeTracks, importLocalZeroCopy, importFolderAsPlaylist, removeDuplicateTracks, normalizeMusicFilenames, restoreMusicNames,
    playTrack, toggleMusicPlayback, setIsPlayingMusic, clearCurrentTrack, setMusicVolume: setMusicVolumeCb, setMusicProgress: setMusicProgressCb, setMusicProgressRaw: setMusicProgress,
    setShuffleMode, setRepeatMode, setMusicQueue, addToUpNext, removeFromUpNext, reorderUpNext, clearUpNext, resetMusicCycle, setQueueSource:setQueueSourcePersisted, clearAllMusicData,
    exportMusicLibrary, importMusicLibrary,
    setCoverModalTrackId,
    addArtist: useCallback((name: string, profileImage?: string, catalogId?: string, selection?: Pick<SavedMusicArtist, 'catalogSelection' | 'catalogTrackIds' | 'origin'>) => {
      name = cleanMusicDisplayText(name);
      if (!name) return;
      const base = (!musicMetadataLoadedRef.current && artistsRef.current.length === 0 ? loadSavedArtistsSync() : null) ?? artistsRef.current;
      const existing = base.find(artist => savedArtistMatches(artist, name, catalogId));
      const resolvedOrigin = selection?.origin ?? (catalogId ? 'catalog' : existing?.origin ?? 'manual');
      if (existing) {
        const next: SavedMusicArtist = {
          ...existing,
          origin: resolvedOrigin,
          catalogId: catalogId || existing.catalogId,
          profileImage: existing.profileImage || profileImage,
          ...selection,
        };
        commitSavedArtists(base.map(artist => artist.id === existing.id ? next : artist));
      } else {
        commitSavedArtists([
          ...base,
          { id: crypto.randomUUID(), name, origin: resolvedOrigin, catalogId, profileImage, ...selection },
        ]);
      }
    }, [commitSavedArtists]),
    updateArtist: useCallback((id: string, updates: Partial<Pick<SavedMusicArtist,'name'|'profileImage'|'trackIds'|'catalogSelection'|'catalogTrackIds'|'excludedTrackIds'>>) => {
      const current = artistsRef.current;
      const sanitizedUpdates = updates.name !== undefined ? { ...updates, name: cleanMusicDisplayText(updates.name) || updates.name } : updates;
      if (current.some(artist => artist.id === id)) commitSavedArtists(current.map(artist => artist.id === id ? { ...artist, ...sanitizedUpdates } : artist));
    }, [commitSavedArtists]),
    deleteArtist: useCallback((id: string) => {
      const current = artistsRef.current;
      const removed = current.find(artist => artist.id === id);
      const next = current.filter(artist => artist.id !== id);
      if (next.length !== current.length) {
        commitSavedArtists(next);
        const removedCatalogId = removed?.catalogId;
        if (removedCatalogId) {
          let changed = false;
          const cleaned = tracksRef.current.map(track => {
            if (!track.artistCollectionIds?.includes(removedCatalogId)) return track;
            changed = true;
            const nextCollections = track.artistCollectionIds.filter(cid => cid !== removedCatalogId);
            const updatedTrack = { ...track, artistCollectionIds: nextCollections.length ? nextCollections : undefined };
            void saveTrackMetadata(updatedTrack).catch(() => {});
            return updatedTrack;
          });
          if (changed) {
            tracksRef.current = cleaned;
            setTracks(cleaned);
          }
        }
      }
    }, [commitSavedArtists]),
    playlists,
    addPlaylist: useCallback((name: string, trackIds: string[], coverImage?: string, isPublic?: boolean) => {
      const cleanName = cleanMusicDisplayText(name) || name.trim();
      setPlaylists(prev => {
        if (prev.some(p => p.name.toLowerCase() === cleanName.toLowerCase())) return prev;
        return [...prev, { id: crypto.randomUUID(), name: cleanName, trackIds, coverImage, isPublic, createdAt: Date.now() }];
      });
    }, []),
    updatePlaylist: useCallback((id: string, updates: Partial<Playlist> | ((playlist: Playlist) => Partial<Playlist>)) => {
      setPlaylists(prev => prev.map(p => p.id === id ? { ...p, ...(typeof updates === 'function' ? updates(p) : updates) } : p));
    }, []),
    deletePlaylist: useCallback((id: string) => {
      setPlaylists(prev => prev.filter(p => p.id !== id));
    }, []),
    addToDownloadQueue, updateDownloadProgress, recordDownloadFile, updateDownloadStatus,
    removeFromDownloadQueue, clearCompletedDownloads, downloadPath, setDownloadPathCtx: setDownloadPathCb,
    addStudySession, updateStudySession, deleteStudySession, incrementSessionTime, incrementDailyStudyTime,
    addPlannedSession, updatePlannedSession, deletePlannedSession, reorderPlannedSessions,
    incrementPomodoroSessions, resetPomodoroSessions, setActiveTaskId,
    linkTaskToTimer, startSubtaskStudy, unlinkTaskFromTimer, toggleTimer, resetTimer,
    activePlannedSessionId, setActivePlannedSessionId, linkPlannedSessionToTimer, unlinkPlannedSessionFromTimer,
    setIsTimerActive, setSessionTime, setDailyStudyTime, setWeeklyStudyTime,
    setTasks, setPomodoroSessions, setShowCompletion, setRoundsCompleted, isRest, setIsRest,
    setSessionType, accumulatedPauseTime, pauseStartTime, distractionCount, focusPomodoroTime, focusChronoTime, breakTime, dailyBreakTime, dailyFocusPomodoro, dailyFocusChrono,
    setAccumulatedPauseTime, setPauseStartTime, setDistractionCount, setFocusPomodoroTime, setFocusChronoTime, setBreakTime, setDailyFocusPomodoro, setDailyFocusChrono,
    dailyPerformances, setDailyPerformances,
    navigateTo, setNavigateTo,
    courseDeepLink, setCourseDeepLink, navigateToCourse,
    focusedTaskId, setFocusedTaskId,
    focusedEventId, setFocusedEventId,
    updateSettings: updateSettingsCb,
    setGoogleConnected, setCalendarSyncEnabled: setCalendarSyncEnabledPersist, setLastCalendarSync,
    triggerCalendarSync, syncCalendarTwoWay: syncCalendarTwoWayCb, importGoogleEvents: importGoogleEventsCb,
    planEvents, setPlanEvents, planSyncTick, planSyncImports, syncPlanEventToGoogle, deletePlanEventFromGoogle,
    triggerTasksSync, syncTasksTwoWay: syncTasksTwoWayCb, importGoogleTasks: importGoogleTasksCb,
    searchYouTubeMusic: searchYouTubeMusicCb, searchVideos: searchVideosCb, importClassroomCourses: importClassroomCoursesCb,
    importClassroomAssignments: importClassroomAssignmentsCb,
    exportNotesToGoogleDoc: exportNotesToGoogleDocCb, exportStatsToGoogleSheets: exportStatsToGoogleSheetsCb,
    loadGoogleProfile: loadGoogleProfileCb,
    searchStudyResources: searchStudyResourcesCb,
    createStudyQuiz: createStudyQuizCb,
    initFirebaseNotifications: initFirebaseNotificationsCb,
    triggerDriveBackup,
    notifications, addNotification, removeNotification, clearNotifications, toastMessage,
  };

  const sliceStore=useRef<ReturnType<typeof createSelectionStore<AppContextType>>|null>(null);
  if(!sliceStore.current)sliceStore.current=createSelectionStore(value);
  useLayoutEffect(()=>{sliceStore.current!.commit(value);});
  return <AppSliceContext.Provider value={sliceStore.current}><AppContext.Provider value={value}>{children}</AppContext.Provider></AppSliceContext.Provider>;
}

export function useApp() {
  const context = useContext(AppContext);
  if (!context) throw new Error('useApp must be used within AppProvider');
  return context;
}

/** Event bridges read the latest committed state without rendering on timer/audio ticks. */
export function useAppSnapshot(){
  const store=useContext(AppSliceContext);
  if(!store)throw new Error('useAppSnapshot must be used within AppProvider');
  return store.getSnapshot;
}

export function useAppSlice<K extends keyof AppContextType>(keys:readonly K[]):Pick<AppContextType,K>{
  const store=useContext(AppSliceContext);
  if(!store)throw new Error('useAppSlice must be used within AppProvider');
  const active=useContext(ViewActivity),activeRef=useRef(active);activeRef.current=active;
  const signature=keys.join('|');
  const selected=useMemo(()=>{
    let previous:Pick<AppContextType,K>|undefined;
    return()=>{if(!activeRef.current&&previous)return previous;const snapshot=store.getSnapshot();if(previous&&keys.every(key=>Object.is(previous![key],snapshot[key])))return previous;previous=Object.fromEntries(keys.map(key=>[key,snapshot[key]])) as Pick<AppContextType,K>;return previous;};
  },[store,signature]);
  const subscribe=useCallback((listener:()=>void)=>active?store.subscribe(listener):()=>{},[store,active]);
  return useSyncExternalStore(subscribe,selected,selected);
}




/** Derived views can ignore second-level counters while preserving exact timer state. */
export function useAppSelector<T>(select:(state:AppContextType)=>T,equal:(a:T,b:T)=>boolean=Object.is):T{
 const store=useContext(AppSliceContext);if(!store)throw Error('useAppSelector requires AppProvider');
 const selector=useRef(select),comparison=useRef(equal);selector.current=select;comparison.current=equal;
 const snapshot=useMemo(()=>{let previous:T,hasPrevious=false;return()=>{const next=selector.current(store.getSnapshot());if(hasPrevious&&comparison.current(previous,next))return previous;previous=next;hasPrevious=true;return next;};},[store]);
 return useSyncExternalStore(store.subscribe,snapshot,snapshot);
}

/** Calendar/course layouts do not depend on second-by-second task counters. */
export function useTaskPresentationSlice<K extends keyof AppContextType>(keys:readonly K[],includeMinutes=false):Pick<AppContextType,K>{
 return useAppSelector(state=>Object.fromEntries(keys.map(key=>[key,state[key]])) as Pick<AppContextType,K>,(a,b)=>keys.every(key=>key==='tasks'?sameTaskPresentation(a[key] as Task[],b[key] as Task[])&&(!includeMinutes||(a[key] as Task[]).every((task,i)=>Math.round((task.studyTime||0)/60)===Math.round(((b[key] as Task[])[i].studyTime||0)/60))):Object.is(a[key],b[key])));
}
