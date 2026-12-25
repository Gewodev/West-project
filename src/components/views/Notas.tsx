import {applyEditorHighlight} from '../../lib/editorHighlight';
import NoteEditorToolbar from '../ui/NoteEditorToolbar';
import 'katex/dist/katex.min.css';
import NoteDetailsPanel from '../ui/NoteDetailsPanel';
import {useAppSlice} from "../../store/AppContext";
import WorkspaceHeader from '../ui/WorkspaceHeader';
import {usePanelWidth,PanelResizeHandle} from '../../hooks/usePanelWidth';
import {beginBrainDrag,finishBrainDrag,cancelBrainDrag} from '../../lib/brainDrop';
import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import { latexTextToHtml, upgradeLatexInText } from '../../lib/latexRender';
import { renderMathAtCaret, editMathSource, prepareMathClipboard } from '../../lib/latex';
import { createPortal } from 'react-dom';
import {
  Search, Plus, Folder as FolderIcon, Pin, Trash2, FileText, Download, X, Copy, Move,
  AlertTriangle, Check, Bold, Italic, Underline, List, Code, Link, Paperclip, StickyNote,
  Image as ImageIcon, Type,   BookOpen, Library, Star,
  Info, Clock, AlignJustify,
  ChevronDown, ChevronLeft, ChevronRight, MoreHorizontal,
  ListOrdered, Quote, Upload, Lock,
  History, Table, File,
  Layers, Edit3, FileOutput,
  Filter, SortAsc, Tag, Hash, Maximize2, Minimize2, CheckSquare, Palette, ArrowLeft, Unlink, Minus,
  Briefcase, GraduationCap, Compass, Target, Brain, Award, Coffee, Activity, Shield,
  Heart, Lightbulb, Zap, Globe, Feather, Sun, Moon, CloudRain, Mountain, Music,
  Camera, Eye, Flag, Gift, Anchor, Key, Rocket, Scissors, Watch, Wifi, ExternalLink,
  Strikethrough, AlignLeft, AlignCenter, AlignRight, Heading1, Heading2, Heading3,
  Eraser, Sigma,
  Album, Archive, Atom, Backpack, Banknote, Palmtree, Bell, Bike, Bone, Bot, Box, Brush, Bug, Building,
  Cake, Calculator, Calendar, Car, Castle, Cat, Clipboard, Cloud, Crown, Blocks,
  Database, Diamond, Disc,
  Egg, Film, Flower,
  Gamepad, Ghost, Gem, Guitar,
  Hammer, Headphones, Hexagon, Home,
  IceCreamBowl,
  Joystick,
  Keyboard,
  Lamp, Landmark, Laptop, Leaf, Loader,
  Magnet, Mail, Medal, Mic, Monitor,
  Navigation,
  Package, Paintbrush, PawPrint, Pen, Pencil, Phone, Pizza, Plane, Plug, Power, Printer, Puzzle,
  QrCode,
  Radar, Radio, Ribbon, Ruler,
  Salad, Satellite, Save, School, Server, Settings, Share, Shirt, ShoppingBag, Smartphone, Snowflake, Sofa, Sparkles, Sword,
  Tablet, Tags, Tent, Terminal, TestTube, Thermometer, ThumbsUp, Ticket, Timer, Trophy, Truck, Turtle, Tv,
  Umbrella, Undo, User, Users, Utensils,
  Verified, Video, Volume,
  Wallet, Wand, Waves, Webcam, Weight, Wine,
  ZoomIn, ZoomOut, Link2, FolderInput, PictureInPicture2, PanelLeft } from 'lucide-react';
import { useApp, Note, NoteFolder, NoteAttachment, fmtClock } from "../../store/AppContext";
import { openFileSmart, pickAndPersistFile } from '../../lib/openFileSmart';
import { createEditorHistory } from '../../lib/editorHistory';
import { fuzzyMatch } from '../../lib/fuzzy';
import { useMaterialMenu } from '../ui/MaterialContextMenu';
import { GoogleClassroomIcon, GoogleDriveIcon, GoogleDocsIcon, GoogleSheetsIcon, GoogleSlidesIcon, GoogleFormsIcon, WordIcon, ExcelIcon, PowerPointIcon } from '../ui/GoogleIcons';
import { isTauri, convertFileSrc } from '@tauri-apps/api/core';
import { createDownloadTask, updateDownloadTask, completeDownloadTask } from '../ui/DownloadManager';
import {
  DndContext, closestCenter, pointerWithin, DragOverlay,
  PointerSensor, KeyboardSensor, useSensor, useSensors,
} from '@dnd-kit/core';
import {
  SortableContext, useSortable, arrayMove,
  rectSortingStrategy, verticalListSortingStrategy, sortableKeyboardCoordinates
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { restrictToParentElement, snapCenterToCursor } from '@dnd-kit/modifiers';
import { format } from "date-fns";
import { es } from "date-fns/locale";
import toast from "react-hot-toast";
import { normalizeEditorHtml, sanitizePastedHtml, safeStoredHtml, plainTextToHtml } from "../../lib/editorHtml";
import NotificationBell from '../ui/NotificationBell';

type ViewMode = "estante" | "lista";
type SortMode = "updated" | "created" | "title" | "course" | "visits" | "priority" | "manual";

const EASE = "cubic-bezier(0.16, 1, 0.3, 1)";
const SPINE_COLORS = [
  "#E11D48", "#3B82F6", "#10B981", "#F59E0B", "#8B5CF6",
  "#EC4899", "#06B6D4", "#84CC16", "#F97316", "#6366F1",
  "#14B8A6", "#D946EF", "#0EA5E9", "#22C55E", "#EAB308",
];

const svgCover = (svg: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(svg)}") center / cover no-repeat`;

const NOTION_COVER_PRESETS: { id: string; label: string; bg: string }[] = [
  { id: "botanical", label: "Botánica", bg: svgCover(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 220"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#e8efe7"/><stop offset="100%" stop-color="#c9dcc7"/></linearGradient></defs><rect width="800" height="220" fill="url(#g)"/><g fill="none" stroke="#2d5a42" stroke-width="2" opacity=".55"><path d="M90 220 C120 140 160 95 215 45"/><path d="M135 155 C95 145 78 122 88 102 C110 105 130 126 135 155Z" fill="#3a6e52" fill-opacity=".2"/><path d="M168 112 C210 106 232 84 228 62 C202 66 178 86 168 112Z" fill="#3a6e52" fill-opacity=".22"/><path d="M620 220 C595 135 640 70 715 24"/><path d="M615 145 C655 142 680 120 676 96 C648 98 626 118 615 145Z" fill="#2d5a42" fill-opacity=".18"/><circle cx="420" cy="110" r="76" stroke="#2d5a42" stroke-dasharray="4 6" opacity=".3"/></g></svg>`) },
  { id: "celestial", label: "Nocturno", bg: svgCover(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 220"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#14182b"/><stop offset="60%" stop-color="#222a4d"/><stop offset="100%" stop-color="#3c3770"/></linearGradient></defs><rect width="800" height="220" fill="url(#g)"/><circle cx="620" cy="86" r="36" fill="#f5e6c8" opacity=".88"/><circle cx="636" cy="78" r="32" fill="#252c50"/><g fill="#fff" opacity=".65"><circle cx="130" cy="64" r="1.8"/><circle cx="210" cy="142" r="1.4"/><circle cx="315" cy="48" r="2.2"/><circle cx="445" cy="158" r="1.6"/><circle cx="515" cy="44" r="1.5"/><circle cx="710" cy="152" r="2"/></g><path d="M0 185 Q220 140 420 176 T800 164 L800 220 L0 220 Z" fill="#0d1020" opacity=".5"/></svg>`) },
  { id: "terracotta", label: "Acuarela", bg: svgCover(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 220"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#f7efe5"/><stop offset="100%" stop-color="#ebd5be"/></linearGradient></defs><rect width="800" height="220" fill="url(#g)"/><path d="M-20 180 C140 90 290 190 460 110 C610 40 710 140 830 85 L830 220 L-20 220 Z" fill="#d97b59" opacity=".32"/><path d="M-20 205 C170 120 340 210 520 140 C660 90 740 165 830 130 L830 220 L-20 220 Z" fill="#b4533c" opacity=".28"/><circle cx="195" cy="74" r="34" fill="#e59a6e" opacity=".45"/></svg>`) },
  { id: "architect", label: "Trazos", bg: svgCover(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 220"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#f1f5f9"/><stop offset="100%" stop-color="#dbe4ee"/></linearGradient></defs><rect width="800" height="220" fill="url(#g)"/><g stroke="#475569" stroke-width="1.4" fill="none" opacity=".26"><path d="M0 55 H800 M0 110 H800 M0 165 H800 M160 0 V220 M320 0 V220 M480 0 V220 M640 0 V220"/><circle cx="480" cy="110" r="68"/><rect x="190" y="42" width="100" height="136" rx="50"/><path d="M480 42 L548 178 H412 Z"/></g></svg>`) },
  { id: "aurora", label: "Aurora", bg: "linear-gradient(125deg, #4f46e5 0%, #0ea5e9 52%, #10b981 100%)" },
  { id: "indigo", label: "Índigo", bg: "linear-gradient(125deg, #312e81 0%, #6366f1 55%, #a5b4fc 100%)" },
  { id: "sunset", label: "Atardecer", bg: "linear-gradient(125deg, #be123c 0%, #f97316 55%, #fbbf24 100%)" },
  { id: "emerald", label: "Bosque", bg: "linear-gradient(125deg, #064e3b 0%, #059669 55%, #34d399 100%)" },
  { id: "ocean", label: "Océano", bg: "linear-gradient(125deg, #0f172a 0%, #0284c7 58%, #38bdf8 100%)" },
  { id: "rose", label: "Coral", bg: "linear-gradient(125deg, #831843 0%, #ec4899 55%, #f472b6 100%)" },
  { id: "slate", label: "Grafito", bg: "linear-gradient(125deg, #18181b 0%, #3f3f46 55%, #71717a 100%)" },
  { id: "sand", label: "Arena", bg: "linear-gradient(125deg, #78350f 0%, #d97706 55%, #fde68a 100%)" },
];

function getNotionCoverStyle(coverBanner?: string, fallbackColor?: string): string {
  const preset = NOTION_COVER_PRESETS.find(p => p.id === coverBanner);
  if (preset) return preset.bg;
  if (coverBanner) {
    if (coverBanner.startsWith("linear-gradient") || coverBanner.startsWith("#") || coverBanner.startsWith("url(")) return coverBanner;
    if (coverBanner.startsWith("data:image/") || coverBanner.startsWith("http://") || coverBanner.startsWith("https://") || coverBanner.startsWith("asset:")) {
      return `url("${coverBanner}") center / cover no-repeat`;
    }
    if (/^[a-zA-Z]:[\\/]/.test(coverBanner)) {
      const resolved = isTauri() ? convertFileSrc(coverBanner) : coverBanner;
      return `url("${resolved}") center / cover no-repeat`;
    }
  }
  const c = fallbackColor || "#6366f1";
  return `linear-gradient(125deg, color-mix(in srgb, ${c} 28%, var(--canvas)) 0%, color-mix(in srgb, ${c} 10%, var(--surface-1)) 100%)`;
}

const VERSION_MAX = 10;

type NoteVersion = { timestamp: string; preview: string; wordCount: number; content?: string };

/**
 * Guarda una versión de una nota en localStorage SIN reventar la cuota.
 * El bug original: `localStorage.setItem("owa_note_versions_" + id, …)` lanzaba
 * QuotaExceededError y rompía el guardado de la nota entera. Ahora, si la cuota
 * se excede, se poda progresivamente (se elimina el HTML de las versiones
 * antiguas y se reduce el número de versiones) hasta que quepa; si ni así, se
 * descarta el historial de esa nota (la nota en sí nunca se pierde).
 */

function saveNoteVersion(noteId: string, content: string): void {
  try {
    const plain = content.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\u00A0/g, " ").trim();
    if (!plain) return;
    const preview = plain.slice(0, 80);

    let versions: NoteVersion[] = [];
    try {
      const parsed = JSON.parse(localStorage.getItem("owa_note_versions_" + noteId) || "[]");
      if (Array.isArray(parsed)) versions = parsed;
    } catch {}

    if (versions.length && versions[0]?.content === content) return;

    versions.unshift({
      timestamp: new Date().toISOString(),
      preview,
      wordCount: plain.split(/\s+/).filter(Boolean).length,
      content,
    });
    if (versions.length > VERSION_MAX) versions.length = VERSION_MAX;

    const trySet = (arr: NoteVersion[]): boolean => {
      try {
        localStorage.setItem("owa_note_versions_" + noteId, JSON.stringify(arr));
        return true;
      } catch {
        return false;
      }
    };

    if (trySet(versions)) return;

    // 1) Quitar el HTML de las versiones antiguas (solo se conserva el texto).
    const slim = versions.map((v, i) => (i === 0 ? v : { timestamp: v.timestamp, preview: v.preview, wordCount: v.wordCount }));
    if (trySet(slim)) return;

    // 2) Reducir a las 3 más recientes.
    if (trySet(slim.slice(0, 3))) return;

    // 3) Barrido global: podar el historial de TODAS las notas.
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith("owa_note_versions_")) {
          try {
            const arr = JSON.parse(localStorage.getItem(key) || "[]");
            if (Array.isArray(arr)) {
              const pruned = arr.slice(0, 3).map((v: NoteVersion, idx: number) =>
                idx === 0 ? v : { timestamp: v.timestamp, preview: v.preview, wordCount: v.wordCount }
              );
              try { localStorage.setItem(key, JSON.stringify(pruned)); } catch { /* cuota */ }
            }
          } catch {}
        }
      }
    } catch {}
    trySet(versions);
  } catch {
    // Nunca romper el guardado de la nota por culpa del historial.
  }
}

// ¿Es un href que apunta a un adjunto local (ruta de Windows, data:, blob:, asset protocol)?
function isLocalAttHref(href: string): boolean {
  return href.startsWith("data:") || href.startsWith("blob:") || href.includes("asset.localhost") || /^[a-zA-Z]:[\\/]/.test(href);
}

const sBadge = (d: string, c: string) => <svg viewBox="0 0 24 24" width={16} height={16} fill={c} style={{ flexShrink: 0, display: 'block' }}><path d={d} /></svg>;
// Iconos de adjuntos con la MISMA lógica de materiales de Cursos/Tareas/Eventos (detección por URL/extensión)
function getNoteMatBadge(url: string, name: string) {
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
  else if (isPdf) { badgeColor = '#EF4444'; iconEl = sBadge('M23.63 15.3c-.71-.745-2.166-1.17-4.224-1.17-1.1 0-2.377.106-3.761.354a19.443 19.443 0 0 1-2.307-2.661c-.532-.71-.994-1.49-1.42-2.236.817-2.484 1.207-4.507 1.207-5.962 0-1.632-.603-3.336-2.342-3.336-.532 0-1.065.32-1.349.781-.78 1.384-.425 4.4.923 7.381a60.277 60.277 0 0 1-1.703 4.507c-.568 1.349-1.207 2.733-1.917 4.01C2.834 18.53.314 20.34.03 21.758c-.106.533.071 1.03.462 1.42.142.107.639.533 1.49.533 2.59 0 5.323-4.188 6.707-6.707 1.065-.355 2.13-.71 3.194-.994a34.963 34.963 0 0 1 3.407-.745c2.732 2.448 5.145 2.839 6.352 2.839 1.49 0 2.023-.604 2.2-1.1.32-.64.106-1.349-.213-1.704z', '#EF4444'); subtitle = 'PDF'; }
  else if (isYouTube) { badgeColor = '#EF4444'; iconEl = sBadge('M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z', '#EF4444'); subtitle = 'YouTube'; }
  else if (isClassroom) { badgeColor = '#0F9D58'; iconEl = <GoogleClassroomIcon />; subtitle = 'Classroom'; }
  else if (isDrive) { badgeColor = '#4285F4'; iconEl = <GoogleDriveIcon />; subtitle = 'Google Drive'; }
  else if (isGoogleForms) { badgeColor = '#7C3AED'; iconEl = <GoogleFormsIcon />; subtitle = 'Google Forms'; }
  else if (isAudio) { badgeColor = '#8B5CF6'; iconEl = <Music size={16} />; subtitle = 'Audio'; }
  else if (isImg) { badgeColor = '#F59E0B'; iconEl = <ImageIcon size={16} />; subtitle = 'Imagen'; }
  else if (isVideo) { badgeColor = '#EC4899'; iconEl = <File size={16} />; subtitle = 'Video'; }
  else if (isWeb) {
    badgeColor = '#10B981';
    let domain = '';
    try { domain = new URL(url).hostname; } catch {}
    subtitle = domain;
    iconEl = (
      <span style={{ position: 'relative', width: 16, height: 16, display: 'inline-flex', flexShrink: 0 }}>
        <img src={`https://www.google.com/s2/favicons?domain=${domain}&sz=32`} alt="" style={{ width: 16, height: 16, borderRadius: 3, position: 'absolute', inset: 0 }}
          onError={e => { e.currentTarget.style.display = 'none'; const fb = e.currentTarget.parentElement?.querySelector('.notes-link-fb') as HTMLElement; if (fb) fb.style.display = 'flex'; }} />
        <span className="notes-link-fb" style={{ display: 'none', position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center', color: '#10B981' }}><Link2 size={12} /></span>
      </span>
    );
  }
  else iconEl = <File size={16} />;
  return { iconEl, badgeColor, subtitle };
}


const AVAILABLE_ICONS: { name: string; icon: React.ComponentType<{ size?: number; color?: string; style?: React.CSSProperties }>; label: string }[] = [
  { name: "FileText", icon: FileText, label: "Documento" },
  { name: "BookOpen", icon: BookOpen, label: "Libro" },
  { name: "Code", icon: Code, label: "Código" },
  { name: "Star", icon: Star, label: "Estrella" },
  { name: "Heart", icon: Heart, label: "Corazón" },
  { name: "Target", icon: Target, label: "Objetivo" },
  { name: "Brain", icon: Brain, label: "Cerebro" },
  { name: "Lightbulb", icon: Lightbulb, label: "Idea" },
  { name: "Zap", icon: Zap, label: "Rayo" },
  { name: "Globe", icon: Globe, label: "Mundo" },
  { name: "Feather", icon: Feather, label: "Pluma" },
  { name: "Sun", icon: Sun, label: "Sol" },
  { name: "Moon", icon: Moon, label: "Luna" },
  { name: "Music", icon: Music, label: "Música" },
  { name: "Camera", icon: Camera, label: "Cámara" },
  { name: "Eye", icon: Eye, label: "Ojo" },
  { name: "Flag", icon: Flag, label: "Bandera" },
  { name: "Gift", icon: Gift, label: "Regalo" },
  { name: "Anchor", icon: Anchor, label: "Ancla" },
  { name: "Key", icon: Key, label: "Llave" },
  { name: "Rocket", icon: Rocket, label: "Cohete" },
  { name: "Scissors", icon: Scissors, label: "Tijeras" },
  { name: "Watch", icon: Watch, label: "Reloj" },
  { name: "Search", icon: Search, label: "Buscar" },
  { name: "Plus", icon: Plus, label: "Añadir" },
  { name: "Trash2", icon: Trash2, label: "Papelera" },
  { name: "Download", icon: Download, label: "Descargar" },
  { name: "Copy", icon: Copy, label: "Copiar" },
  { name: "Move", icon: Move, label: "Mover" },
  { name: "Check", icon: Check, label: "Verificar" },
  { name: "Link", icon: Link, label: "Enlace" },
  { name: "Paperclip", icon: Paperclip, label: "Clip" },
  { name: "Image", icon: ImageIcon, label: "Imagen" },
  { name: "Type", icon: Type, label: "Texto" },
  { name: "Library", icon: Library, label: "Librería" },
  { name: "Info", icon: Info, label: "Info" },
  { name: "Clock", icon: Clock, label: "Reloj" },
  { name: "Tag", icon: Tag, label: "Etiqueta" },
  { name: "Hash", icon: Hash, label: "Hashtag" },
  { name: "Lock", icon: Lock, label: "Candado" },
  { name: "History", icon: History, label: "Historial" },
  { name: "Table", icon: Table, label: "Tabla" },
  { name: "File", icon: File, label: "Archivo" },
  { name: "Layers", icon: Layers, label: "Capas" },
  { name: "Edit3", icon: Edit3, label: "Editar" },
  { name: "Filter", icon: Filter, label: "Filtro" },
  { name: "Palette", icon: Palette, label: "Paleta" },
  { name: "ArrowLeft", icon: ArrowLeft, label: "Flecha" },
  { name: "Minus", icon: Minus, label: "Menos" },
  { name: "Briefcase", icon: Briefcase, label: "Maletín" },
  { name: "GraduationCap", icon: GraduationCap, label: "Graduación" },
  { name: "Compass", icon: Compass, label: "Brújula" },
  { name: "Award", icon: Award, label: "Premio" },
  { name: "Coffee", icon: Coffee, label: "Café" },
  { name: "Activity", icon: Activity, label: "Actividad" },
  { name: "Shield", icon: Shield, label: "Escudo" },
  { name: "Mountain", icon: Mountain, label: "Montaña" },
  { name: "CloudRain", icon: CloudRain, label: "Lluvia" },
  { name: "ExternalLink", icon: ExternalLink, label: "Enlace" },
  { name: "Album", icon: Album, label: "Álbum" },
  { name: "Archive", icon: Archive, label: "Archivar" },
  { name: "Atom", icon: Atom, label: "Átomo" },
  { name: "Backpack", icon: Backpack, label: "Mochila" },
  { name: "Banknote", icon: Banknote, label: "Dinero" },
  { name: "Palmtree", icon: Palmtree, label: "Playa" },
  { name: "Bell", icon: Bell, label: "Campana" },
  { name: "Bike", icon: Bike, label: "Bici" },
  { name: "Bone", icon: Bone, label: "Hueso" },
  { name: "Bot", icon: Bot, label: "Bot" },
  { name: "Box", icon: Box, label: "Caja" },
  { name: "Brush", icon: Brush, label: "Pincel" },
  { name: "Bug", icon: Bug, label: "Bug" },
  { name: "Building", icon: Building, label: "Edificio" },
  { name: "Cake", icon: Cake, label: "Pastel" },
  { name: "Calculator", icon: Calculator, label: "Calculadora" },
  { name: "Calendar", icon: Calendar, label: "Calendario" },
  { name: "Car", icon: Car, label: "Carro" },
  { name: "Castle", icon: Castle, label: "Castillo" },
  { name: "Cat", icon: Cat, label: "Gato" },
  { name: "Clipboard", icon: Clipboard, label: "Portapapeles" },
  { name: "Cloud", icon: Cloud, label: "Nube" },
  { name: "Crown", icon: Crown, label: "Corona" },
  { name: "Blocks", icon: Blocks, label: "Cubo" },
  { name: "Database", icon: Database, label: "Base datos" },
  { name: "Diamond", icon: Diamond, label: "Diamante" },
  { name: "Disc", icon: Disc, label: "Disco" },
  { name: "Egg", icon: Egg, label: "Huevo" },
  { name: "Film", icon: Film, label: "Película" },
  { name: "Flower", icon: Flower, label: "Flor" },
  { name: "Gamepad", icon: Gamepad, label: "Gamepad" },
  { name: "Ghost", icon: Ghost, label: "Fantasma" },
  { name: "Gem", icon: Gem, label: "Gema" },
  { name: "Guitar", icon: Guitar, label: "Guitarra" },
  { name: "Hammer", icon: Hammer, label: "Martillo" },
  { name: "Headphones", icon: Headphones, label: "Audífonos" },
  { name: "Hexagon", icon: Hexagon, label: "Hexágono" },
  { name: "Home", icon: Home, label: "Inicio" },
  { name: "IceCreamBowl", icon: IceCreamBowl, label: "Helado" },
  { name: "Joystick", icon: Joystick, label: "Joystick" },
  { name: "Keyboard", icon: Keyboard, label: "Teclado" },
  { name: "Lamp", icon: Lamp, label: "Lámpara" },
  { name: "Landmark", icon: Landmark, label: "Monumento" },
  { name: "Laptop", icon: Laptop, label: "Portátil" },
  { name: "Leaf", icon: Leaf, label: "Hoja" },
  { name: "Loader", icon: Loader, label: "Cargando" },
  { name: "Magnet", icon: Magnet, label: "Imán" },
  { name: "Mail", icon: Mail, label: "Correo" },
  { name: "Medal", icon: Medal, label: "Medalla" },
  { name: "Mic", icon: Mic, label: "Micrófono" },
  { name: "Monitor", icon: Monitor, label: "Monitor" },
  { name: "Navigation", icon: Navigation, label: "Navegación" },
  { name: "Package", icon: Package, label: "Paquete" },
  { name: "Paintbrush", icon: Paintbrush, label: "Brocha" },
  { name: "PawPrint", icon: PawPrint, label: "Huella" },
  { name: "Pen", icon: Pen, label: "Pluma" },
  { name: "Pencil", icon: Pencil, label: "Lápiz" },
  { name: "Phone", icon: Phone, label: "Teléfono" },
  { name: "Pizza", icon: Pizza, label: "Pizza" },
  { name: "Plane", icon: Plane, label: "Avión" },
  { name: "Plug", icon: Plug, label: "Enchufe" },
  { name: "Power", icon: Power, label: "Encender" },
  { name: "Printer", icon: Printer, label: "Impresora" },
  { name: "Puzzle", icon: Puzzle, label: "Rompecabezas" },
  { name: "QrCode", icon: QrCode, label: "QR" },
  { name: "Radar", icon: Radar, label: "Radar" },
  { name: "Radio", icon: Radio, label: "Radio" },
  { name: "Ribbon", icon: Ribbon, label: "Cinta" },
  { name: "Ruler", icon: Ruler, label: "Regla" },
  { name: "Salad", icon: Salad, label: "Ensalada" },
  { name: "Satellite", icon: Satellite, label: "Satélite" },
  { name: "Save", icon: Save, label: "Guardar" },
  { name: "School", icon: School, label: "Escuela" },
  { name: "Server", icon: Server, label: "Servidor" },
  { name: "Settings", icon: Settings, label: "Ajustes" },
  { name: "Share", icon: Share, label: "Compartir" },
  { name: "Shirt", icon: Shirt, label: "Camiseta" },
  { name: "ShoppingBag", icon: ShoppingBag, label: "Bolsa" },
  { name: "Smartphone", icon: Smartphone, label: "Móvil" },
  { name: "Snowflake", icon: Snowflake, label: "Copo" },
  { name: "Sofa", icon: Sofa, label: "Sofá" },
  { name: "Sparkles", icon: Sparkles, label: "Brillo" },
  { name: "Sword", icon: Sword, label: "Espada" },
  { name: "Tablet", icon: Tablet, label: "Tableta" },
  { name: "Tags", icon: Tags, label: "Etiquetas" },
  { name: "Tent", icon: Tent, label: "Carpa" },
  { name: "Terminal", icon: Terminal, label: "Terminal" },
  { name: "TestTube", icon: TestTube, label: "Tubo" },
  { name: "Thermometer", icon: Thermometer, label: "Termómetro" },
  { name: "ThumbsUp", icon: ThumbsUp, label: "Me gusta" },
  { name: "Ticket", icon: Ticket, label: "Boleto" },
  { name: "Timer", icon: Timer, label: "Temporizador" },
  { name: "Trophy", icon: Trophy, label: "Trofeo" },
  { name: "Truck", icon: Truck, label: "Camión" },
  { name: "Turtle", icon: Turtle, label: "Tortuga" },
  { name: "Tv", icon: Tv, label: "TV" },
  { name: "Umbrella", icon: Umbrella, label: "Paraguas" },
  { name: "Undo", icon: Undo, label: "Deshacer" },
  { name: "User", icon: User, label: "Usuario" },
  { name: "Users", icon: Users, label: "Usuarios" },
  { name: "Utensils", icon: Utensils, label: "Cubiertos" },
  { name: "Verified", icon: Verified, label: "Verificado" },
  { name: "Video", icon: Video, label: "Video" },
  { name: "Volume", icon: Volume, label: "Volumen" },
  { name: "Wallet", icon: Wallet, label: "Cartera" },
  { name: "Wand", icon: Wand, label: "Varita" },
  { name: "Waves", icon: Waves, label: "Olas" },
  { name: "Webcam", icon: Webcam, label: "Webcam" },
  { name: "Weight", icon: Weight, label: "Peso" },
  { name: "Wine", icon: Wine, label: "Vino" },
  { name: "ZoomIn", icon: ZoomIn, label: "Acercar" },
  { name: "ZoomOut", icon: ZoomOut, label: "Alejar" },
];

const DEFAULT_TAG_COLORS: Record<string, string> = {
  Importante: "#E11D48", Examen: "#F59E0B", Resumen: "#10B981",
  Investigación: "#8B5CF6", Tareas: "#3B82F6", Proyecto: "#EC4899",
  Personal: "#06B6D4"
};

function getSpineColor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = ((hash << 5) - hash) + id.charCodeAt(i);
  return SPINE_COLORS[Math.abs(hash) % SPINE_COLORS.length];
}

function safeFormat(date: string | undefined | null, fmt: string): string {
  if (!date) return '—';
  try { return format(new Date(date), fmt, { locale: es }); } catch { return '—'; }
}

function formatTimeAgo(date: string): string {
  const diff = Date.now() - new Date(date).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "Ahora";
  if (mins < 60) return "Hace " + mins + " min";
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return "Hace " + hrs + " h";
  const days = Math.floor(hrs / 24);
  if (days < 7) return days === 1 ? "Ayer" : "Hace " + days + " días";
  return safeFormat(date, "d MMM");
}

function formatDeletionTime(date: string): string {
  const deletedAt = new Date(date).getTime();
  const diff = deletedAt + 7 * 24 * 60 * 60 * 1000 - Date.now();
  if (diff <= 0) return "Se eliminará hoy";
  const days = Math.ceil(diff / (24 * 60 * 60 * 1000));
  if (days === 1) return "Se eliminará mañana";
  if (days < 7) return "Se eliminará en " + days + " días";
  return "Se eliminará en 1 semana";
}

function getWordCount(html: string): number {
  const text = html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\u00A0/g, ' ')
    .trim();
  if (!text) return 0;
  return text.split(/[\s\n\r]+/).filter(w => w.length > 0).length;
}

function getCharCount(html: string): number {
  return html.replace(/<\/(?:p|div|h[1-6]|li|tr)>/gi, " ").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, ' ').length;
}

function getPageCount(html: string): number {
  const wc = getWordCount(html);
  return Math.max(1, Math.ceil(wc / 250));
}

// Comprime imágenes pegadas antes de guardarlas: evita que un dataURL gigante
// infle localStorage/IDB (era la causa de notas que "no se guardaban bien").
function compressImageForNote(dataUrl: string, maxSize = 1400): Promise<string> {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      try {
        const needsWork = img.width > maxSize || dataUrl.length > 350_000;
        if (!needsWork) { resolve(dataUrl); return; }
        const scale = Math.min(1, maxSize / img.width);
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * scale));
        c.height = Math.max(1, Math.round(img.height * scale));
        const ctx = c.getContext('2d');
        if (!ctx) { resolve(dataUrl); return; }
        // PNG conserva transparencia (antes se exportaba JPEG y el fondo quedaba negro)
        const isPng = dataUrl.startsWith('data:image/png');
        if (isPng) ctx.drawImage(img, 0, 0, c.width, c.height);
        else { ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height); }
        resolve(isPng ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.82));
      } catch { resolve(dataUrl); }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

/* Helper to render custom note icons dynamically */
function NoteIconRenderer({ iconName, color, size = 16 }: { iconName?: string; color: string; size?: number }) {
  const IconComponent = useMemo(() => {
    const item = AVAILABLE_ICONS.find(i => i.name === iconName);
    return item ? item.icon : FileText;
  }, [iconName]);

  return <IconComponent size={size} style={{ color }} />;
}

/* ====== NOTION DATABASE ROW (lista view) ====== */
interface NoteCardProps {
  folderLabel?: string;
  note: Note;
  isSelected: boolean;
  onSelect: () => void;
  onOpen: () => void;
  onContextMenu: (e: React.MouseEvent, btnRect?: DOMRect) => void;
  tagColors: Record<string, string>;
}

function NoteCard({ note, folderLabel, isSelected, onSelect: _onSelect, onOpen, onContextMenu, tagColors }: NoteCardProps) {
  const spineColor = note.coverColor || note.courseColor || getSpineColor(note.id);
  const folderName = folderLabel || note.course;
  const { attributes, listeners, setNodeRef, transform, transition, isDragging, isOver } = useSortable({ id: note.id });
  const words = useMemo(() => getWordCount(note.content), [note.content]);
  const snippet = useMemo(() => {
    const raw = (note.content || "")
      .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
    return raw.length > 96 ? raw.slice(0, 96) + "…" : raw;
  }, [note.content]);
  const [hov, setHov] = useState(false);

  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      onClick={() => { if (!isDragging) onOpen(); }}
      onKeyDown={e => { if (e.key === "Enter" && !isDragging) { e.preventDefault(); onOpen(); } else listeners?.onKeyDown?.(e); }}
      aria-label={note.title || "Sin título"}
      onContextMenu={onContextMenu}
      onMouseEnter={() => setHov(true)}
      onMouseLeave={() => setHov(false)}
      className="notes-notion-row"
      data-selected={isSelected}
      style={{
        display: "grid",
        gridTemplateColumns: "minmax(220px, 1.8fr) minmax(110px, 0.9fr) minmax(130px, 1.1fr) 76px 96px 34px",
        alignItems: "center",
        gap: 12,
        padding: "10px 14px",
        cursor: isDragging ? "grabbing" : "pointer",
        userSelect: "none",
        WebkitUserSelect: "none",
        background: isSelected ? "color-mix(in srgb, var(--accent) 8%, var(--canvas))" : hov ? "var(--surface-1)" : "transparent",
        borderBottom: "1px solid var(--line-soft)",
        outline: isDragging ? `1px dashed ${spineColor}` : isOver ? "1px dashed var(--accent)" : "none",
        transition: isDragging ? "none" : transition || "background-color 140ms ease",
        transform: transform ? CSS.Transform.toString(transform) : "none",
        opacity: isDragging ? 0.78 : 1,
        zIndex: isDragging ? 20 : isOver ? 15 : "auto",
      }}
    >
      {/* Page Icon + Title + Excerpt + Pin */}
      <div style={{ display: "flex", alignItems: "center", gap: 11, minWidth: 0 }}>
        <div
          style={{
            width: 30,
            height: 30,
            borderRadius: 8,
            flexShrink: 0,
            background: `color-mix(in srgb, ${spineColor} 14%, var(--surface-1))`,
            border: `1px solid color-mix(in srgb, ${spineColor} 24%, var(--line-soft))`,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <NoteIconRenderer iconName={note.coverImage} color={spineColor} size={14} />
        </div>
        <div style={{ minWidth: 0, flex: 1, display: "flex", flexDirection: "column", gap: 2 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
            <span
              style={{
                fontSize: 13.5,
                fontWeight: 570,
                color: "var(--ink)",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                letterSpacing: "-0.01em",
              }}
            >
              {note.title || "Sin título"}
            </span>
            {note.isPinned && <Star size={11} fill="#F59E0B" style={{ color: "#F59E0B", flexShrink: 0 }} />}
          </div>
          {snippet && (
            <span
              style={{
                fontSize: 11.5,
                color: "var(--ink-3)",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                lineHeight: 1.3,
              }}
            >
              {snippet}
            </span>
          )}
        </div>
      </div>

      {/* Folder */}
      <div style={{ minWidth: 0 }}>
        {folderName ? (
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              padding: "3px 8px",
              borderRadius: 6,
              fontSize: 11.5,
              fontWeight: 520,
              color: "var(--ink-2)",
              background: "var(--surface-1)",
              border: "1px solid var(--line-soft)",
              maxWidth: "100%",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            <span style={{ width: 6, height: 6, borderRadius: "50%", background: spineColor, flexShrink: 0 }} />
            <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{folderName}</span>
          </span>
        ) : (
          <span style={{ fontSize: 11.5, color: "var(--ink-3)", opacity: 0.75 }}>Sin carpeta</span>
        )}
      </div>

      {/* Tags */}
      <div style={{ display: "flex", alignItems: "center", gap: 4, overflow: "hidden", minWidth: 0 }}>
        {(note.tags || []).slice(0, 2).map(t => {
          const tc = tagColors[t] || DEFAULT_TAG_COLORS[t] || note.courseColor || getSpineColor(note.id);
          return (
            <span
              key={t}
              style={{
                fontSize: 10.5,
                fontWeight: 600,
                color: tc,
                background: `${tc}16`,
                border: `1px solid ${tc}24`,
                padding: "1px 6px",
                borderRadius: 5,
                whiteSpace: "nowrap",
              }}
            >
              {t}
            </span>
          );
        })}
        {(note.tags?.length || 0) > 2 && (
          <span style={{ fontSize: 10.5, color: "var(--ink-3)" }}>+{note.tags!.length - 2}</span>
        )}
      </div>

      {/* Word count */}
      <div style={{ fontSize: 11.5, color: "var(--ink-3)", fontFamily: "var(--font-primary)", textAlign: "right" }}>
        {words} {words === 1 ? "palabra" : "palabras"}
      </div>

      {/* Updated */}
      <div style={{ fontSize: 11.5, color: "var(--ink-3)", textAlign: "right", whiteSpace: "nowrap" }}>
        {formatTimeAgo(note.updatedAt)}
      </div>

      {/* Menu */}
      <button
        data-ui-control=""
        type="button"
        onPointerDown={e => e.stopPropagation()}
        onMouseDown={e => e.stopPropagation()}
        onClick={e => {
          e.stopPropagation();
          const br = e.currentTarget.getBoundingClientRect();
          onContextMenu(e, br);
        }}
        style={{
          width: 28,
          height: 28,
          background: hov ? "var(--bg-hover)" : "transparent",
          border: "none",
          cursor: "pointer",
          color: hov ? "var(--ink)" : "var(--ink-3)",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: 7,
          opacity: hov ? 1 : 0.65,
          transition: "all 130ms ease",
        }}
        title="Más opciones"
      >
        <MoreHorizontal size={14} />
      </button>
    </div>
  );
}

/* ====== NOTE DRAG GHOST (DragOverlay) ====== */
function NoteDragGhost({ note }: { note: Note }) {
  const spineColor = note.coverColor || note.courseColor || getSpineColor(note.id);
  const text = (note.content || "")
    .replace(/<\/(?:p|div|h[1-6]|li|tr)>/gi, " ").replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
    .trim();
  return (
    <div style={{
      width: 250, display: "flex", flexDirection: "column", gap: 10,
      padding: "16px 16px 12px", borderRadius: "var(--radius-xl)",
      background: "var(--bg-elevated)", border: "1px dashed " + spineColor + "88",
      boxShadow: "0 18px 40px rgba(0,0,0,0.35)",
      userSelect: "none", pointerEvents: "none",
    }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", minWidth: 0 }}>
        <div style={{
          width: 34, height: 34, borderRadius: 10, flexShrink: 0,
          background: spineColor + "14", display: "flex", alignItems: "center", justifyContent: "center",
          border: "1px solid " + spineColor + "24", fontSize: 16,
        }}>
          <NoteIconRenderer iconName={note.coverImage} color={spineColor} size={15} />
        </div>
        <span style={{ fontSize: 13.5, fontWeight: 600, color: "var(--text-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>
          {note.title || "Sin título"}
        </span>
      </div>
      <div style={{
        fontSize: 11.5, color: "var(--text-secondary)", lineHeight: 1.5, opacity: 0.6,
        display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical", overflow: "hidden",
      }}>
        {text || "Sin contenido adicional en este cuaderno."}
      </div>
    </div>
  );
}

/* ====== GALLERY CARD DRAG GHOST ====== */
function BookDragGhost({ note }: { note: Note }) {
  return <NoteDragGhost note={note} />;
}

/* ====== NOTION GALLERY CARD (estante view) ====== */
interface BookshelfBookProps {
  note: Note;
  isSelected: boolean;
  folders: NoteFolder[];
  onSelect: () => void;
  onDoubleClick: () => void;
  onContextMenu: (e: React.MouseEvent, btnRect?: DOMRect) => void;
}

function BookshelfBook({ note, isSelected, folders, onSelect: _onSelect, onDoubleClick, onContextMenu }: BookshelfBookProps) {
  const folderData = useMemo(() => folders.find(f => f.id === note.folderId), [folders, note.folderId]);
  const spineColor = note.coverColor || folderData?.color || note.courseColor || getSpineColor(note.id);
  const [hov, setHov] = useState(false);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging, isOver } = useSortable({ id: note.id });

  const hasCustomCover = Boolean(note.coverBanner && note.coverBanner.trim());
  const coverBg = hasCustomCover ? getNotionCoverStyle(note.coverBanner, spineColor) : undefined;

  const previewText = useMemo(() => {
    const text = (note.content || "")
      .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, " ")
      .replace(/<\/(?:p|div|h[1-6]|li|tr|blockquote)>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/\s+/g, " ")
      .trim();
    const limit = hasCustomCover ? 110 : 210;
    return text.length > limit ? text.slice(0, limit).trimEnd() + "…" : text;
  }, [note.content, hasCustomCover]);

  const wordCount = useMemo(() => {
    const plain = (note.content || "").replace(/<[^>]+>/g, " ").trim();
    return plain ? plain.split(/\s+/).filter(Boolean).length : 0;
  }, [note.content]);

  const visibleTags = useMemo(() => (Array.isArray(note.tags) ? note.tags.filter(Boolean).slice(0, 2) : []), [note.tags]);

  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      data-note-card=""
      data-has-cover={hasCustomCover ? "1" : "0"}
      onClick={() => { if (!isDragging) onDoubleClick(); }}
      onKeyDown={e => { if (e.key === "Enter" && !isDragging) { e.preventDefault(); onDoubleClick(); } else listeners?.onKeyDown?.(e); }}
      onContextMenu={onContextMenu}
      onMouseEnter={() => setHov(true)}
      onMouseLeave={() => setHov(false)}
      style={{
        display: "flex",
        flexDirection: "column",
        borderRadius: 12,
        background: "var(--canvas)",
        border: isDragging
          ? `1px dashed ${spineColor}`
          : isOver
            ? "1px dashed var(--accent)"
            : isSelected
              ? `1.5px solid ${spineColor}`
              : hov
                ? "1px solid var(--line-strong)"
                : "1px solid var(--line)",
        overflow: "hidden",
        cursor: isDragging ? "grabbing" : "pointer",
        userSelect: "none",
        WebkitUserSelect: "none",
        transform: transform ? CSS.Transform.toString(transform) : hov ? "translateY(-2px)" : "none",
        opacity: isDragging ? 0.78 : 1,
        transition: isDragging ? "none" : transition || "border-color 150ms ease, transform 150ms ease, box-shadow 150ms ease",
        boxShadow: hov ? "0 10px 26px rgba(0,0,0,0.14)" : "none",
        position: "relative",
        minHeight: hasCustomCover ? 196 : 162,
      }}
    >
      {hasCustomCover ? (
        <>
          {/* Custom Cover Banner */}
          <div
            style={{
              height: 68,
              background: coverBg,
              backgroundSize: "cover",
              backgroundPosition: "center",
              position: "relative",
              borderBottom: "1px solid var(--line-soft)",
              flexShrink: 0,
            }}
          >
            <div style={{ position: "absolute", top: 8, right: 8, display: "flex", alignItems: "center", gap: 4 }}>
              {note.isPinned && (
                <span
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: 6,
                    background: "rgba(15, 17, 23, 0.55)",
                    backdropFilter: "blur(6px)",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Star size={11} fill="#F59E0B" style={{ color: "#F59E0B" }} />
                </span>
              )}
              <button
                data-ui-control=""
                onClick={e => {
                  e.stopPropagation();
                  const br = e.currentTarget.getBoundingClientRect();
                  onContextMenu(e, br);
                }}
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: 6,
                  border: "none",
                  background: "rgba(15, 17, 23, 0.55)",
                  backdropFilter: "blur(6px)",
                  color: "#fff",
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: hov ? 1 : 0.7,
                  transition: "opacity 140ms ease",
                }}
                title="Más opciones"
              >
                <MoreHorizontal size={13} />
              </button>
            </div>
          </div>

          {/* Floating Page Icon */}
          <div style={{ padding: "0 14px", marginTop: -17, position: "relative", zIndex: 2 }}>
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 8,
                background: "var(--canvas)",
                border: "1px solid var(--line)",
                boxShadow: "0 2px 8px rgba(0,0,0,0.12)",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 18,
              }}
            >
              <NoteIconRenderer iconName={note.coverImage} color={spineColor} size={16} />
            </div>
          </div>
        </>
      ) : (
        /* Content-first Coverless Header: clean flat top margin + inline icon/title row */
        <>
          <div style={{
            padding: "13px 14px 2px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
          }}>
            <div style={{ display: "flex", alignItems: "center", gap: 9, minWidth: 0, flex: 1 }}>
              <div
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: 7,
                  background: `color-mix(in srgb, ${spineColor} 12%, var(--surface-1))`,
                  border: `1px solid color-mix(in srgb, ${spineColor} 22%, var(--line))`,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                <NoteIconRenderer iconName={note.coverImage} color={spineColor} size={13} />
              </div>
              <div
                style={{
                  fontSize: 14,
                  fontWeight: 620,
                  color: "var(--ink)",
                  lineHeight: 1.3,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  letterSpacing: "-0.015em",
                }}
              >
                {note.title || "Sin título"}
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 4, flexShrink: 0 }}>
              {note.isPinned && (
                <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 22, height: 22, borderRadius: 6, background: "rgba(245,158,11,0.12)" }}>
                  <Star size={11} fill="#F59E0B" style={{ color: "#F59E0B" }} />
                </span>
              )}
              <button
                data-ui-control=""
                onClick={e => {
                  e.stopPropagation();
                  const br = e.currentTarget.getBoundingClientRect();
                  onContextMenu(e, br);
                }}
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: 6,
                  border: "none",
                  background: hov ? "var(--surface-2)" : "transparent",
                  color: "var(--ink-3)",
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: hov ? 1 : 0.55,
                  transition: "opacity 140ms ease, background 140ms ease",
                }}
                title="Más opciones"
              >
                <MoreHorizontal size={14} />
              </button>
            </div>
          </div>
        </>
      )}

      {/* Card Body */}
      <div style={{ padding: hasCustomCover ? "8px 14px 12px" : "6px 14px 12px", display: "flex", flexDirection: "column", flex: 1, gap: 6 }}>
        {hasCustomCover && (
          <div
            style={{
              fontSize: 14,
              fontWeight: 620,
              color: "var(--ink)",
              lineHeight: 1.35,
              display: "-webkit-box",
              WebkitLineClamp: 2,
              WebkitBoxOrient: "vertical",
              overflow: "hidden",
              letterSpacing: "-0.015em",
            }}
          >
            {note.title || "Sin título"}
          </div>
        )}

        <div
          style={{
            fontSize: 12,
            color: previewText ? "var(--ink-2)" : "var(--ink-3)",
            fontStyle: previewText ? "normal" : "italic",
            opacity: previewText ? 0.88 : 0.65,
            lineHeight: 1.54,
            display: "-webkit-box",
            WebkitLineClamp: hasCustomCover ? 2 : 4,
            WebkitBoxOrient: "vertical",
            overflow: "hidden",
          }}
        >
          {previewText || "Nota vacía"}
        </div>

        {visibleTags.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 1 }}>
            {visibleTags.map(tag => (
              <span
                key={tag}
                style={{
                  fontSize: 10,
                  fontFamily: "var(--font-mono)",
                  padding: "1px 6px",
                  borderRadius: 5,
                  background: "var(--surface-1)",
                  border: "1px solid var(--line-soft)",
                  color: "var(--ink-3)",
                  maxWidth: 110,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                #{tag}
              </span>
            ))}
          </div>
        )}

        <div style={{ marginTop: "auto", paddingTop: 8, borderTop: "1px solid var(--line-soft)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              fontSize: 11,
              fontWeight: 540,
              color: folderData?.color || spineColor,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            <span style={{ width: 6, height: 6, borderRadius: "50%", background: folderData?.color || spineColor, flexShrink: 0 }} />
            {folderData?.name || "Sin carpeta"}
          </span>
          <span style={{ fontSize: 10.5, color: "var(--ink-3)", whiteSpace: "nowrap", fontFamily: "var(--font-mono)" }}>
            {wordCount > 0 ? `${wordCount}p · ` : ""}{formatTimeAgo(note.updatedAt)}
          </span>
        </div>
      </div>
    </div>
  );
}

/* ====== FLOATING ICON & COLOR SELECTOR PICKER ====== */
interface IconPickerProps {
  currentIcon?: string;
  currentColor?: string;
  noteTitle?: string;
  onSelect: (iconName: string, color: string) => void;
  onClose: () => void;
}

function IconPicker({ currentIcon, currentColor, noteTitle, onSelect, onClose }: IconPickerProps) {
  const [selectedIcon, setSelectedIcon] = useState(currentIcon || "FileText");
  const [selectedColor, setSelectedColor] = useState(currentColor || SPINE_COLORS[0]);

  const IconForName = useCallback((name: string) => {
    const found = AVAILABLE_ICONS.find(i => i.name === name);
    return found ? found.icon : FileText;
  }, []);

  const SelIcon = IconForName(selectedIcon);

  return (
    <div className="bento-card" style={{
      width: 480,
      background: "var(--bg-elevated)", border: "1px solid var(--border-default)",
      borderRadius: 16, padding: 0,
      boxShadow: `0 20px 60px rgba(0,0,0,0.5)`,
      display: "flex", flexDirection: "column",
      animation: "fadeInDown 200ms ease-out",
      overflow: "hidden",
    }} onClick={e => e.stopPropagation()}>

      {/* Top: note preview card */}
      <div style={{
        padding: "14px 20px 12px",
        borderBottom: "1px solid var(--border-soft)",
        background: `linear-gradient(180deg, ${selectedColor}06 0%, transparent 100%)`,
      }}>
        <div style={{
          display: "flex", alignItems: "center", gap: 10,
          padding: "8px 12px",
          borderRadius: 10,
          background: "var(--bg-surface)",
          border: "1px solid var(--border-subtle)",
          transition: "all 200ms ease",
        }}>
          <div style={{
            width: 34, height: 34, borderRadius: 9,
            display: "flex", alignItems: "center", justifyContent: "center",
            background: `${selectedColor}15`,
            transition: "all 200ms ease",
          }}>
            <SelIcon size={17} style={{ color: selectedColor, transition: "all 200ms ease" }} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{
              fontSize: 12, fontWeight: 600, color: "var(--text-primary)",
              letterSpacing: "-0.01em", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
            }}>
              {noteTitle || "Sin título"}
            </div>
            <div style={{ fontSize: 11, fontWeight: 500, color: "var(--text-tertiary)", marginTop: 1 }}>
              {AVAILABLE_ICONS.find(i => i.name === selectedIcon)?.label || selectedIcon}
            </div>
          </div>
        </div>
      </div>

      {/* Body: icons grid + color variants column on right */}
      <div style={{ display: "flex", height: 244 }}>
        {/* Icons grid — neutral / monochrome */}
        <div style={{
          flex: 1, overflowY: "auto",
          display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 4,
          padding: "8px 12px",
        }}>
          {AVAILABLE_ICONS.map(i => {
            const Icon = i.icon;
            const isActive = i.name === selectedIcon;
            return (
              <button data-ui-control="" key={i.name}
                onClick={() => setSelectedIcon(i.name)}
                title={i.label}
                style={{
                  height: 34, borderRadius: 7,
                  border: isActive ? `1px solid ${selectedColor}50` : "1px solid transparent",
                  background: isActive ? `${selectedColor}12` : "transparent",
                  color: isActive ? selectedColor : "var(--text-tertiary)",
                  cursor: "pointer",
                  display: "flex", alignItems: "center", justifyContent: "center",
                  transition: "all 100ms",
                }}
                onMouseEnter={e => { if (!isActive) { e.currentTarget.style.background = "var(--bg-hover)"; e.currentTarget.style.color = "var(--text-secondary)"; }}}
                onMouseLeave={e => { if (!isActive) { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = "var(--text-tertiary)"; }}}>
                <Icon size={14} />
              </button>
            );
          })}
        </div>

        {/* Color variants column — single vertical column on the right, shown when an icon is selected */}
        {selectedIcon && (
          <div style={{
            width: 50,
            borderLeft: "1px solid var(--border-soft)",
            overflowY: "auto", overflowX: "hidden",
            padding: "8px 4px",
            display: "flex", flexDirection: "column", alignItems: "center", gap: 5,
          }}>
            {SPINE_COLORS.map(c => {
              const Icon = IconForName(selectedIcon);
              const isActive = selectedColor === c;
              return (
                <button data-ui-control="" key={c}
                  onClick={() => setSelectedColor(c)}
                  title={c}
                  style={{
                    width: 30, height: 30, borderRadius: 8,
                    border: isActive ? `2px solid ${c}` : "1px solid transparent",
                    background: isActive ? `${c}18` : "transparent",
                    color: c,
                    cursor: "pointer",
                    display: "flex", alignItems: "center", justifyContent: "center",
                    outline: "none",
                    flexShrink: 0,
                    transition: "all 120ms ease",
                    transform: isActive ? "scale(1.1)" : "scale(1)",
                  }}
                  onMouseEnter={e => { if (!isActive) { e.currentTarget.style.background = `${c}10`; e.currentTarget.style.transform = "scale(1.08)"; }}}
                  onMouseLeave={e => { if (!isActive) { e.currentTarget.style.background = "transparent"; e.currentTarget.style.transform = "scale(1)"; }}}>
                  <Icon size={15} />
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Footer */}
      <div style={{ padding: "8px 12px", borderTop: "1px solid var(--border-soft)", display: "flex", justifyContent: "flex-end", gap: 6 }}>
        <button data-app-action="secondary" data-ui-control="" onClick={onClose} style={{
          padding: "6px 14px", borderRadius: 8, border: "1px solid var(--border-default)",
          background: "transparent", color: "var(--text-secondary)", fontSize: 12, fontWeight: 500,
          cursor: "pointer", transition: "all 150ms",
        }}
          onMouseEnter={e => { e.currentTarget.style.background = "var(--bg-hover)"; }}
          onMouseLeave={e => { e.currentTarget.style.background = "transparent"; }}
        >Cancelar</button>
        <button data-ui-control="" onClick={() => { onSelect(selectedIcon, selectedColor); onClose(); }} style={{
          padding: "6px 18px", borderRadius: 8, border: "none",
          background: `linear-gradient(135deg, ${selectedColor}, ${selectedColor}cc)`,
          color: "#fff", fontSize: 12, fontWeight: 600,
          cursor: "pointer", boxShadow: `0 2px 8px ${selectedColor}30`,
          transition: "all 150ms",
        }}
          onMouseEnter={e => { e.currentTarget.style.filter = "brightness(1.1)"; e.currentTarget.style.transform = "translateY(-1px)"; }}
          onMouseLeave={e => { e.currentTarget.style.filter = "none"; e.currentTarget.style.transform = "none"; }}
        >Seleccionar</button>
      </div>
    </div>
  );
}

/* ====== NEW FOLDER CREATION MODAL ====== */
interface NewFolderModalProps {
  onClose: () => void;
  onCreate: (name: string, color: string) => void;
}

function NewFolderModal({ onClose, onCreate }: NewFolderModalProps) {
  const [name, setName] = useState("");
  const [color, setColor] = useState(SPINE_COLORS[0]);

  return (
    <div style={{
      position: "fixed", inset: 0, zIndex: 10001,
      background: "rgba(0,0,0,0.6)", backdropFilter: "blur(4px)",
      display: "flex", alignItems: "center", justifyContent: "center",
    }}>
      <div style={{
        background: "linear-gradient(135deg, var(--bg-surface) 0%, var(--bg-base) 100%)",
        border: "1px solid var(--border-default)",
        borderRadius: "var(--radius-lg)", padding: 24, minWidth: 320, maxWidth: 400,
        boxShadow: "var(--shadow-elevated)", display: "flex", flexDirection: "column", gap: 14,
      }}>
        <h3 style={{ fontSize: 15, fontWeight: 600, color: "var(--text-primary)", margin: 0, fontFamily: "var(--font-heading)" }}>
          Nueva carpeta
        </h3>
        
        <input type="text" placeholder="Nombre de la carpeta"
          value={name} onChange={(e) => setName(e.target.value)}
          autoFocus
          className="input-base"
          style={{ width: "100%", borderRadius: 6, padding: "8px 12px", boxSizing: "border-box" }} />
        
        <div>
          <span style={{ fontSize: 11, fontWeight: 700, color: "var(--text-secondary)", textTransform: "uppercase" }}>Color de Carpeta</span>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gap: 6, marginTop: 8 }}>
            {SPINE_COLORS.map(c => (
              <button data-ui-control="" key={c} onClick={() => setColor(c)}
                style={{
                  width: 22, height: 22, borderRadius: "50%", background: c, border: color === c ? "2px solid #fff" : "none",
                  cursor: "pointer", transform: color === c ? "scale(1.1)" : "none",
                }} />
            ))}
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
          <button data-app-action="secondary" data-ui-control="" onClick={onClose}
            className="btn-secondary"
            style={{
              background: "none", border: "1px solid var(--border-default)", borderRadius: 6,
              padding: "6px 14px", color: "var(--text-secondary)", fontSize: 12, cursor: "pointer",
            }}>Cancelar</button>
          <button data-ui-control="" onClick={() => { if (name.trim()) onCreate(name.trim(), color); }}
            className="btn-primary"
            style={{
              background: color, color: "#fff", border: "none", borderRadius: 6,
              padding: "6px 14px", fontSize: 12, fontWeight: 600, cursor: "pointer",
              boxShadow: "0 2px 6px " + color + "33",
            }}>Crear</button>
        </div>
      </div>
    </div>
  );
}

/* ====== NEW TAG CREATION MODAL ====== */
interface NewTagModalProps {
  onClose: () => void;
  onCreate: (name: string, color: string) => void;
}

function NewTagModal({ onClose, onCreate }: NewTagModalProps) {
  const [name, setName] = useState("");
  const [color, setColor] = useState(SPINE_COLORS[0]);

  return (
    <div style={{
      position: "fixed", inset: 0, zIndex: 10001,
      background: "rgba(0,0,0,0.6)", backdropFilter: "blur(4px)",
      display: "flex", alignItems: "center", justifyContent: "center",
    }}>
      <div style={{
        background: "linear-gradient(135deg, var(--bg-surface) 0%, var(--bg-base) 100%)",
        border: "1px solid var(--border-default)",
        borderRadius: "var(--radius-lg)", padding: 24, minWidth: 320, maxWidth: 400,
        boxShadow: "var(--shadow-elevated)", display: "flex", flexDirection: "column", gap: 14,
      }}>
        <h3 style={{ fontSize: 15, fontWeight: 600, color: "var(--text-primary)", margin: 0, fontFamily: "var(--font-heading)" }}>
          Nueva etiqueta (Hashtag)
        </h3>
        
        <input type="text" placeholder="Nombre de la etiqueta"
          value={name} onChange={(e) => setName(e.target.value)}
          autoFocus
          className="input-base"
          style={{ width: "100%", borderRadius: 6, padding: "8px 12px", boxSizing: "border-box" }} />
        
        <div>
          <span style={{ fontSize: 11, fontWeight: 700, color: "var(--text-secondary)", textTransform: "uppercase" }}>Color del hashtag</span>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gap: 6, marginTop: 8 }}>
            {SPINE_COLORS.map(c => (
              <button data-ui-control="" key={c} onClick={() => setColor(c)}
                style={{
                  width: 22, height: 22, borderRadius: "50%", background: c, border: color === c ? "2px solid #fff" : "none",
                  cursor: "pointer", transform: color === c ? "scale(1.1)" : "none",
                }} />
            ))}
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
          <button data-app-action="secondary" data-ui-control="" onClick={onClose}
            className="btn-secondary"
            style={{
              background: "none", border: "1px solid var(--border-default)", borderRadius: 6,
              padding: "6px 14px", color: "var(--text-secondary)", fontSize: 12, cursor: "pointer",
            }}>Cancelar</button>
          <button data-ui-control="" onClick={() => { if (name.trim()) onCreate(name.trim(), color); }}
            className="btn-primary"
            style={{
              background: color, color: "#fff", border: "none", borderRadius: 6,
              padding: "6px 14px", fontSize: 12, fontWeight: 600, cursor: "pointer",
              boxShadow: "0 2px 6px " + color + "33",
            }}>Crear</button>
        </div>
      </div>
    </div>
  );
}



export default function Notas() {
  const { notes, noteFolders: folders, addNote, updateNote, updateNoteVisual, deleteNote, restoreNote, permanentlyDeleteNote, addNoteFolder, duplicateNote, reorderNotes, settings, addNotification, flushNoteContent } = useAppSlice(["notes","noteFolders","addNote","updateNote","updateNoteVisual","deleteNote","restoreNote","permanentlyDeleteNote","addNoteFolder","duplicateNote","reorderNotes","settings","addNotification","flushNoteContent"]);

  const matMenu = useMaterialMenu((m) => addNotification(m, 'error'));

  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(() => {
    try { const s = localStorage.getItem("owa_notes_folder_id"); return s || null; } catch { return null; }
  });
  const [selectedTag, setSelectedTag] = useState<string | null>(() => {
    try { const s = localStorage.getItem("owa_notes_tag"); return s || null; } catch { return null; }
  });
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    try { const s = localStorage.getItem("owa_notes_view_mode"); return (s === "lista" || s === "estante") ? s : "lista"; } catch { return "lista"; }
  });
  const [sortMode, setSortMode] = useState<SortMode>(() => {
    try {
      const s = localStorage.getItem("owa_notes_sortmode_v1");
      if (s === "updated" || s === "created" || s === "title" || s === "course" || s === "visits" || s === "priority" || s === "manual") return s;
    } catch { /* noop */ }
    return "updated";
  });
  const [searchQuery, setSearchQuery] = useState("");
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; noteId: string; arrowLeft: boolean; arrowY: number; arrowTop?: boolean; arrowBottom?: boolean } | null>(null);
  
  const [showNewFolderModal, setShowNewFolderModal] = useState(false);
  const [showNewTagModal, setShowNewTagModal] = useState(false);
  const [deleteConfirmNoteId, setDeleteConfirmNoteId] = useState<string | null>(null);
  const [showMoveModal, setShowMoveModal] = useState(false);
  const [trashSelectedIds, setTrashSelectedIds] = useState<Set<string>>(new Set());
  const [switchTargetId, setSwitchTargetId] = useState<string | null>(null);
  const [linkPreviewUrl, setLinkPreviewUrl] = useState<string | null>(null);
  const [linkPreviewError, setLinkPreviewError] = useState(false);
  const [previewFile, setPreviewFile] = useState<{ url: string; name: string; type: string } | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ src: string; el: HTMLElement } | null>(null);
  const [pendingLink, setPendingLink] = useState<string | null>(null);

  // Formulario "Añadir enlace" de la sección Materiales (lateral derecha en edición)
  const [showMatLinkForm, setShowMatLinkForm] = useState(false);
  const [matLinkName, setMatLinkName] = useState("");
  const [matLinkUrl, setMatLinkUrl] = useState("");

  // EDIT STATE
  const [isEditing, setIsEditing] = useState(false);
  const [showDetailsPanel, setShowDetailsPanel] = useState(false);
  const [saveStatus, setSaveStatus] = useState<"saved" | "saving" | "pending">("saved");

  // Consume focused note from Inicio (click "Ver" on a note card) — opens directly in unified Notion editor
  useEffect(() => {
    const focused = localStorage.getItem('owa_focused_note_id');
    if (focused) {
      setSelectedNoteId(focused);
      setIsEditing(true);
      localStorage.removeItem('owa_focused_note_id');
    }
  }, []);
  // Persist sortMode (incl. "manual") so the arranged order survives reloads
  useEffect(() => {
    try { localStorage.setItem("owa_notes_sortmode_v1", sortMode); } catch { /* noop */ }
  }, [sortMode]);

  const [slashMenuPos, setSlashMenuPos] = useState<{ x: number; y: number } | null>(null);
  const [slashFilter, setSlashFilter] = useState("");
  const [slashActiveIdx, setSlashActiveIdx] = useState(0);
  const [contextMoveOpen, setContextMoveOpen] = useState(false);
  const contextMenuRef = useRef<HTMLDivElement>(null);
  const slashMenuRef = useRef<HTMLDivElement>(null);
  const slashRangeRef = useRef<Range | null>(null);
  const slashFilterInputRef = useRef<HTMLInputElement>(null);
  type SlashOpt = { label: string; hint: string; icon: React.ComponentType<{ size?: number; style?: React.CSSProperties }>; cmd: string; value?: string };
  const buildSlashItems = useCallback((): { cat: string; opts: SlashOpt[] }[] => [
    { cat: "Básicos", opts: [
      { label: "Texto", hint: "Párrafo simple", icon: Type, cmd: "formatBlock", value: "<p>" },
      { label: "Encabezado 1", hint: "Título de sección grande", icon: Heading1, cmd: "formatBlock", value: "<h1>" },
      { label: "Encabezado 2", hint: "Subtítulo mediano", icon: Heading2, cmd: "formatBlock", value: "<h2>" },
      { label: "Encabezado 3", hint: "Subtítulo pequeño", icon: Heading3, cmd: "formatBlock", value: "<h3>" },
    ]},
    { cat: "Listas", opts: [
      { label: "Lista con viñetas", hint: "Viñetas simples", icon: List, cmd: "insertUnorderedList" },
      { label: "Lista numerada", hint: "Pasos ordenados", icon: ListOrdered, cmd: "insertOrderedList" },
      { label: "Lista de tareas", hint: "Casillas marcables", icon: CheckSquare, cmd: "insertCheckbox" },
    ]},
    { cat: "Bloques", opts: [
      { label: "Desplegable", hint: "Oculta y muestra contenido", icon: ChevronRight, cmd: "toggleBlock" },
      { label: "Destacado", hint: "Caja de nota importante", icon: Lightbulb, cmd: "calloutBlock" },
      { label: "Cita", hint: "Bloque de cita textual", icon: Quote, cmd: "styledQuote" },
      { label: "Código", hint: "Fragmento monoespaciado", icon: Code, cmd: "codeBlock" },
      { label: "Ecuación en bloque", hint: "Fórmula matemática LaTeX", icon: Sigma, cmd: "mathBlock" },
      { label: "Ecuación en línea", hint: "Fórmula dentro del texto", icon: Sigma, cmd: "mathInline" },
      { label: "Separador", hint: "Línea divisoria sutil", icon: Minus, cmd: "insertHR" },
      { label: "Tabla", hint: "Cuadrícula editable", icon: Table, cmd: "insertTable" },
    ]},
  ], []);

  const cleanUpSlashText = useCallback(() => {
    const stored = slashRangeRef.current;
    if (!stored) return;
    try {
      const node = stored.startContainer;
      if (node.nodeType === Node.TEXT_NODE && node.textContent) {
        const start = stored.startOffset - 1;
        // Solo borra el filtro si REALMENTE está contiguo al "/" en este nodo;
        // antes se extendía a ciegas y podía comerse texto del usuario.
        const actual = node.textContent.substring(stored.startOffset, stored.startOffset + slashFilter.length);
        const end = actual === slashFilter ? stored.startOffset + slashFilter.length : stored.startOffset;
        if (start >= 0 && end <= node.textContent.length) {
          node.textContent = node.textContent.substring(0, start) + node.textContent.substring(end);
          const range = document.createRange();
          range.setStart(node, Math.min(start, node.textContent.length));
          range.collapse(true);
          const sel = window.getSelection();
          if (sel) { sel.removeAllRanges(); sel.addRange(range); }
        }
      }
      slashRangeRef.current = null;
    } catch {}
  }, [slashFilter]);

  useEffect(() => {
    const mql = window.matchMedia('(max-width: 800px)');
    const handler = (e: MediaQueryListEvent | MediaQueryList) => {
      if (e.matches) setShowDetailsPanel(false);
    };
    mql.addEventListener('change', handler);
    handler(mql);
    return () => mql.removeEventListener('change', handler);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setLightboxImage(null);
        setLinkPreviewUrl(null);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const [showIconPicker, setShowIconPicker] = useState(false);
  const [iconPickerTarget, setIconPickerTarget] = useState<string | null>(null);

  // ── Lector flotante de nota (anclado a la derecha; solo lectura) ──
  useEffect(()=>{localStorage.removeItem('owa_float_note');localStorage.removeItem('owa_float_wide');},[]);

  // Library views navigation
  const [activeSidebarTab, setActiveSidebarTab] = useState("all");

  const [showCoverPicker, setShowCoverPicker] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const emojiPickerRef = useRef<HTMLDivElement>(null);
  const [iconSearch, setIconSearch] = useState("");
  const [pageHeaderHover, setPageHeaderHover] = useState(false);

  useEffect(() => {
    if (!showEmojiPicker) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (emojiPickerRef.current?.contains(target)) return;
      if (target?.closest('[data-icon-picker-trigger="true"]')) return;
      setShowEmojiPicker(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowEmojiPicker(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [showEmojiPicker]);
  const [editFolderId, setEditFolderId] = useState<string | null>(null);
  const [editFolderName, setEditFolderName] = useState("");
  const [editFolderColor, setEditFolderColor] = useState("");
  const [tagColorEdit, setTagColorEdit] = useState<string | null>(null);
  const [editTagName, setEditTagName] = useState("");
  const [deleteFolderId, setDeleteFolderId] = useState<string | null>(null);
  const [deleteFolderName, setDeleteFolderName] = useState("");
  const [deletedFolderIds, setDeletedFolderIds] = useState<Set<string>>(() => {
    try { const s = localStorage.getItem("owa_deleted_folder_ids"); return s ? new Set(JSON.parse(s)) : new Set(); } catch { return new Set(); }
  });

  // Custom Tag colors map (persisted)
  const [customTagColors, setCustomTagColors] = useState<Record<string, string>>(() => {
    try {
      const saved = localStorage.getItem("owa_custom_tag_colors");
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  const mergedTagColors = useMemo(() => {
    return { ...DEFAULT_TAG_COLORS, ...customTagColors };
  }, [customTagColors]);

  useEffect(() => {
    try { localStorage.setItem("owa_deleted_folder_ids", JSON.stringify([...deletedFolderIds])); } catch { /* cuota */ }
  }, [deletedFolderIds]);

  try { useEffect(() => { localStorage.setItem("owa_notes_folder_id", selectedFolderId || ""); }, [selectedFolderId]); } catch { /* cuota */ }
  useEffect(() => { localStorage.setItem("owa_notes_tag", selectedTag || ""); }, [selectedTag]);
  useEffect(() => { localStorage.setItem("owa_notes_view_mode", viewMode); }, [viewMode]);


  const editorRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const histRef = useRef(createEditorHistory(() => editorRef.current));
  const fileInputRef = useRef<HTMLInputElement>(null);
  const coverFileInputRef = useRef<HTMLInputElement>(null);


  const selectedNote = useMemo(
    () => notes.find((n) => n.id === selectedNoteId) || null,
    [notes, selectedNoteId],
  );

  // Adjuntos en VIVO del HTML de la nota (sin esperar el autoguardado)
const noteLiveAtts = useMemo(
    () => (selectedNote ? selectedNote.attachments || [] : []),
    [selectedNote]
  );

  const currentFolder = useMemo(
    () => folders.find((f) => f.id === selectedFolderId),
    [folders, selectedFolderId],
  );

  // Filter notes by query, folder, tags, views
  const [noteKindFilter,setNoteKindFilter]=useState<'all'|'note'|'idea'|'reference'|'journal'>('all');
  const folderFilteredNotes = useMemo(() => {
    // Sidebar view filters
    const isCourseApunte = (n: typeof notes[number]) =>
      Boolean(n.isCoursePrivate) || (!n.title?.trim() && Boolean(n.course?.trim()) && !n.folderId);
    let result: typeof notes;
    if (activeSidebarTab === "trash") {
      // Never mix course-private Apuntes into Notas (even in Trash)
      result = notes.filter(n => n.deletedAt && !isCourseApunte(n));
    } else {
      // Strictly separate Notas from course-private Apuntes
      result = notes.filter(n => !isCourseApunte(n) && !n.deletedAt);
    }

    if (activeSidebarTab === "favs") {
      result = result.filter(n => n.isPinned);
    } else if (activeSidebarTab === "recents") {
      const cutoff = Date.now() - 3 * 24 * 60 * 60 * 1000;
      result = result.filter(n => new Date(n.updatedAt).getTime() > cutoff);
    }

    if (selectedFolderId) {
      result = result.filter((n) => n.folderId === selectedFolderId);
    }
    if (selectedTag) {
      result = result.filter((n) => n.tags?.includes(selectedTag));
    }

    if (searchQuery.trim()) {
      result = result.filter((n) =>
        fuzzyMatch(n.title, searchQuery) ||
        (n.subtitle && fuzzyMatch(n.subtitle, searchQuery)) ||
        (n.content && fuzzyMatch(n.content, searchQuery)) ||
        (n.tags && n.tags.some((t) => fuzzyMatch(t, searchQuery))),
      );
    }

    result.sort((a, b) => {
      if (activeSidebarTab === 'favs' && a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      if (sortMode === "manual") {
        const sa = a.sortOrder ?? Number.MAX_SAFE_INTEGER;
        const sb = b.sortOrder ?? Number.MAX_SAFE_INTEGER;
        return sa - sb;
      }
      if (sortMode === "priority") {
        const order = { high: 0, medium: 1, low: 2, none: 3 };
        return ((order[a.priority || "none"] ?? 3) - (order[b.priority || "none"] ?? 3));
      }
      if (sortMode === "course") {
        if (a.course !== b.course) return a.course.localeCompare(b.course);
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      }
      if (sortMode === "visits") {
        return (b.sortOrder || 0) - (a.sortOrder || 0);
      }
      switch (sortMode) {
        case "updated": return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
        case "created": return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        case "title": return a.title.localeCompare(b.title);
        default: return 0;
      }
    });
    return result;
  }, [notes, selectedFolderId, selectedTag, searchQuery, sortMode, activeSidebarTab]);
  const filteredNotes=useMemo(()=>noteKindFilter==='all'||activeSidebarTab==='trash'?folderFilteredNotes:folderFilteredNotes.filter(n=>(n.noteType||'note')===noteKindFilter),[folderFilteredNotes,noteKindFilter,activeSidebarTab]);


  const editorOwnerRef = useRef<string | null>(null);
  const activeNoteIdRef = useRef<string | null>(selectedNoteId);
  const draftNotesRef = useRef(new Map<string, { title: string; content: string }>());
  const lastContentRef = useRef("");
  const lastSavedSigRef = useRef("");
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const captureEditorDraft = useCallback(() => {
    const id = editorOwnerRef.current;
    if (!id || !editorRef.current || editorRef.current.dataset.noteId !== id) return;
    const titleVal = titleRef.current?.dataset.noteId === id ? titleRef.current.value : (draftNotesRef.current.get(id)?.title ?? '');
    draftNotesRef.current.set(id, { title: titleVal, content: editorRef.current.innerHTML });
  }, []);

  // ÚNICO punto de guardado de la nota abierta: autosave (20s), debounce de
  // escritura, blur, botón, acciones de formato y flush de salida pasan TODOS
  // por aquí. Normaliza, evita notas fantasma, firma y versiona.
  const handleSaveNote = useCallback((rawHtml?: string, explicitNoteId?: string) => {
    const targetId = explicitNoteId || activeNoteIdRef.current || selectedNoteId;
    if (!targetId) return;
    const targetNote = notes.find(n => n.id === targetId);
    if (!targetNote) return;
    try { if (sessionStorage.getItem('owa_restore_pending')) return; } catch {}
    const draft = draftNotesRef.current.get(targetId);
    let content = typeof rawHtml === 'string' ? rawHtml : draft?.content ?? targetNote.content;
    let title = draft?.title ?? targetNote.title;
    if (editorOwnerRef.current === targetId) {
      if (editorRef.current?.dataset.noteId === targetId) {
        content = typeof rawHtml === 'string' ? rawHtml : editorRef.current.innerHTML;
      }
      if (titleRef.current?.dataset.noteId === targetId) {
        title = titleRef.current.value;
      }
    }
    content = normalizeEditorHtml(content);
    // Robustez de escritura: título en blanco → "Sin título"; y un contenido que
    // solo tiene espacios o markup vacío (<p><br></p>, &nbsp;) se guarda REALMENTE
    // vacío, para que nunca existan notas fantasma que "se ven vacías pero pesan".
    title = (title || '').trim() || 'Sin título';
    const plainProbe = content.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/\u00A0/g, ' ').trim();
    if (!plainProbe && !/<(?:img|video|audio|iframe|table|hr|svg|canvas|input)\b/i.test(content)) content = '';

    draftNotesRef.current.set(targetId, { title, content });
    const sig = `${targetId}|${title}|${content}`;
    if (sig === lastSavedSigRef.current) { setSaveStatus("saved"); return; }
    lastSavedSigRef.current = sig;

    const plain = content.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\u00A0/g, " ").trim();
    if (plain !== lastContentRef.current && plain) {
      lastContentRef.current = plain;
      saveNoteVersion(targetId, content);
    }

    updateNote(targetId, { content, title, subtitle: plain.slice(0, 150) });
    setSaveStatus("saved");
  }, [notes, selectedNoteId, updateNote]);

  const flushActiveEditor = useCallback((explicitId?: string | null) => {
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }
    const ownerId = explicitId || editorOwnerRef.current || activeNoteIdRef.current;
    if (!ownerId) return;
    if (editorRef.current?.dataset.noteId === ownerId) {
      captureEditorDraft();
    }
    handleSaveNote(undefined, ownerId);
  }, [captureEditorDraft, handleSaveNote]);

  const handleCreateNote = useCallback(() => {
    if (isEditing) flushActiveEditor();
    const id = addNote({
      title: "", content: "", subtitle: "", noteType: noteKindFilter === 'all' ? 'note' : noteKindFilter,
      folderId: selectedFolderId || undefined,
      courseColor: currentFolder?.color || "#8B5CF6",
      isPinned: false, course: currentFolder?.name || "Sin curso", tags: [],
    });
    activeNoteIdRef.current = id;
    draftNotesRef.current.set(id, { title: "", content: "" });
    lastSavedSigRef.current = `${id}|Sin título|`;
    setSelectedNoteId(id);
    setOpenNoteTabIds(prev => (prev.includes(id) ? prev : [...prev.slice(-9), id]));
    setIsEditing(true);
    setSaveStatus("saved");
    setTimeout(() => {
      if (titleRef.current?.dataset.noteId === id) {
        titleRef.current.focus({ preventScroll: true });
      }
    }, 80);
  }, [isEditing, flushActiveEditor, addNote, selectedFolderId, currentFolder, noteKindFilter]);

  // Synchronously bind DOM refs, draft, and signature BEFORE browser paint when switching notes
  useLayoutEffect(() => {
    setShowCoverPicker(false);
    setShowEmojiPicker(false);
    setIconSearch("");
    activeNoteIdRef.current = selectedNoteId;
    if (isEditing && selectedNote && editorRef.current) {
      editorOwnerRef.current = selectedNote.id;
      const normContent = normalizeEditorHtml(selectedNote.content || "");
      const normTitle = (selectedNote.title || "").trim() || "Sin título";
      draftNotesRef.current.set(selectedNote.id, { title: selectedNote.title || "", content: selectedNote.content || "" });
      lastSavedSigRef.current = `${selectedNote.id}|${normTitle}|${normContent}`;
      if (titleRef.current && titleRef.current.dataset.noteId === selectedNote.id) {
        titleRef.current.value = selectedNote.title || "";
      }
      try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch { /* noop */ }
      const stored = safeStoredHtml(selectedNote.content);
      if (editorRef.current.innerHTML !== stored) {
        editorRef.current.innerHTML = stored;
        editorRef.current.querySelectorAll('a').forEach(a => {
          const href = a.getAttribute('href');
          if (href && href !== a.getAttribute('title')) {
            a.setAttribute('title', href);
          }
        });
      }
      histRef.current.reset();
      setSaveStatus("saved");
    } else if (!isEditing) {
      editorOwnerRef.current = null;
    }
  }, [selectedNoteId, isEditing]);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (slashMenuRef.current && !slashMenuRef.current.contains(event.target as Node)) {
        setSlashMenuPos(null);
        setSlashFilter("");
        cleanUpSlashText();
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [cleanUpSlashText]);

  useEffect(()=>{
    const sync=(event:Event)=>{
      const detail=(event as CustomEvent).detail;
      if(detail?.args?.entity!=='notes'||detail.args.id!==selectedNoteId)return;
      if(!selectedNote || selectedNote.deletedAt){setSelectedNoteId(null);setIsEditing(false);return;}
      if(saveTimeoutRef.current){clearTimeout(saveTimeoutRef.current);saveTimeoutRef.current=null;}
      draftNotesRef.current.set(selectedNote.id,{title:selectedNote.title,content:selectedNote.content});
      if(editorRef.current?.dataset.noteId===selectedNote.id)editorRef.current.innerHTML=safeStoredHtml(selectedNote.content);
      if(titleRef.current?.dataset.noteId===selectedNote.id)titleRef.current.value=selectedNote.title;
      lastSavedSigRef.current=`${selectedNote.id}|${selectedNote.title}|${selectedNote.content}`;
      histRef.current.reset();setSaveStatus('saved');
    };
    window.addEventListener('apheka:mcp-committed',sync);
    return()=>window.removeEventListener('apheka:mcp-committed',sync);
  },[selectedNote,selectedNoteId]);

  // Adjunta un archivo/enlace como MATERIAL: se guarda SOLO en note.attachments (estado),
  // NUNCA se inserta en el contenido del editor. Así los archivos viven únicamente en la
  // sección Materiales (lateral y preview), con el mismo nombre aunque se suba dos veces.
  const addNoteAttachment = useCallback((url: string, name: string, sizeBytes?: number) => {
    if (!selectedNote) return;
    const lower = name.toLowerCase();
    const type: NoteAttachment['type'] =
      lower.match(/\.(png|jpe?g|gif|webp|svg|bmp)$/i) || url.startsWith('data:image') ? "image" :
      lower.match(/\.pdf$/i) ? "pdf" :
      lower.match(/\.(mp3|wav|ogg|flac|m4a|aac)$/i) || url.startsWith('data:audio') ? "audio" :
      lower.match(/\.(mp4|webm|mov|avi|mkv)$/i) || url.startsWith('data:video') ? "video" : "file";
    updateNote(selectedNote.id, {
      attachments: [...(selectedNote.attachments || []), { id: Math.random().toString(36).slice(2, 10), name: name || 'adjunto', type, dataUrl: url, size: sizeBytes || 0 }],
    });
    setSaveStatus("pending");
  }, [selectedNote, updateNote]);

  // Añade un ENLACE web desde la lateral (Materiales)
  const handleAddNoteLink = useCallback((name: string, url: string) => {
    const clean = (url || "").trim();
    if (!/^https?:\/\//i.test(clean)) {
      addNotification('El enlace debe empezar con http:// o https://', 'error');
      return;
    }
    addNoteAttachment(clean, name.trim() || clean, 0);
    addNotification('Enlace añadido a la nota', 'success');
  }, [addNoteAttachment, addNotification]);

  // Ventana de confirmación al quitar un material de la nota
  const [deleteAttConfirm, setDeleteAttConfirm] = useState<{ id: string; name: string } | null>(null);

  // Quita un material del estado (y su copia heredada dentro del contenido si existía)
  const removeNoteAttachment = useCallback((attId: string) => {
    if (!selectedNote) return;
    const att = (selectedNote.attachments || []).find(a => a.id === attId);
    let content = selectedNote.content || '';
    const ed = editorRef.current;
    if (att && ed) {
      let removed = false;
      ed.querySelectorAll('img[src], audio[src], video[src], a[href]').forEach((el) => {
        const s = el.getAttribute('src') || el.getAttribute('href') || '';
        if (s === att.dataUrl) {
          const w = el.closest('.notes-attachment');
          if (w && w !== el) w.remove(); else el.remove();
          removed = true;
        }
      });
      if (removed) { content = ed.innerHTML; ed.focus(); }
    }
    updateNote(selectedNote.id, {
      content,
      attachments: (selectedNote.attachments || []).filter(a => a.id !== attId),
    });
    setSaveStatus("pending");
  }, [selectedNote, updateNote]);

  // onMoved de openFileSmart: el archivo fue hallado en OTRA carpeta → actualiza su ruta en la nota
  const handleNoteAttMoved = useCallback((oldUrl: string, newPath: string) => {
    if (!selectedNote) return;
    const atts = (selectedNote.attachments || []).map(a => a.dataUrl === oldUrl ? { ...a, dataUrl: newPath } : a);
    const content = oldUrl ? (selectedNote.content || '').split(oldUrl).join(newPath) : (selectedNote.content || '');
    updateNote(selectedNote.id, { content, attachments: atts });
    addNotification('Adjunto actualizado a su nueva ubicación', 'success');
  }, [selectedNote, updateNote, addNotification]);

  // ANGU Logical Notes Workspace: Multi-note Tabs + Collapsible Tree Rail while editing
  const [openNoteTabIds, setOpenNoteTabIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('angu_open_note_tabs_v1');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [noteTabStrip, setNoteTabStrip] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!noteTabStrip) return;
    const scrollTabs = (event: WheelEvent) => {
      if (event.ctrlKey || event.shiftKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
      if (noteTabStrip.scrollWidth <= noteTabStrip.clientWidth) return;
      const start = noteTabStrip.scrollLeft;
      const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? noteTabStrip.clientWidth : 1;
      noteTabStrip.scrollLeft += event.deltaY * scale;
      if (noteTabStrip.scrollLeft !== start) event.preventDefault();
    };
    noteTabStrip.addEventListener('wheel', scrollTabs, { passive: false });
    return () => noteTabStrip.removeEventListener('wheel', scrollTabs);
  }, [noteTabStrip]);

  useLayoutEffect(() => {
    const active = noteTabStrip?.querySelector('[aria-current="page"]');
    if (!noteTabStrip || !active) return;
    const frame = noteTabStrip.getBoundingClientRect();
    const tab = active.getBoundingClientRect();
    if (tab.left < frame.left) noteTabStrip.scrollLeft += tab.left - frame.left;
    else if (tab.right > frame.right) noteTabStrip.scrollLeft += tab.right - frame.right;
  }, [noteTabStrip, selectedNoteId, openNoteTabIds.length]);
  const [showLibraryDrawer, setShowLibraryDrawer] = useState(false);
  const [showEditorTreeRail, setShowEditorTreeRail] = useState<boolean>(() => {
    try {
      return localStorage.getItem('angu_editor_tree_rail_v1') === '1';
    } catch {
      return false;
    }
  });
  const [editorRailQuery, setEditorRailQuery] = useState('');

  useEffect(() => {
    try { localStorage.setItem('angu_open_note_tabs_v1', JSON.stringify(openNoteTabIds)); } catch {}
  }, [openNoteTabIds]);

  useEffect(() => {
    try { localStorage.setItem('angu_editor_tree_rail_v1', showEditorTreeRail ? '1' : '0'); } catch {}
  }, [showEditorTreeRail]);

  useEffect(() => {
    if (selectedNoteId && notes.some(n => n.id === selectedNoteId && !n.deletedAt)) {
      setOpenNoteTabIds(prev => (prev.includes(selectedNoteId) ? prev : [...prev.slice(-9), selectedNoteId]));
    }
  }, [selectedNoteId, notes]);

  const handleCloseNoteTab = useCallback((tabId: string, e?: React.MouseEvent) => {
    if (e) { e.stopPropagation(); e.preventDefault(); }
    if (selectedNoteId === tabId && isEditing) {
      flushActiveEditor(tabId);
    }
    setOpenNoteTabIds(prev => {
      const next = prev.filter(id => id !== tabId);
      if (selectedNoteId === tabId) {
        const fallback = next[next.length - 1] || null;
        activeNoteIdRef.current = fallback;
        setSelectedNoteId(fallback);
        if (!fallback) setIsEditing(false);
      }
      return next;
    });
  }, [selectedNoteId, isEditing, flushActiveEditor]);

  const handleSelectNote = useCallback((noteId: string) => {
    if (isEditing && selectedNoteId && selectedNoteId !== noteId) {
      flushActiveEditor(selectedNoteId);
    }
    activeNoteIdRef.current = noteId;
    setSelectedNoteId(noteId);
  }, [isEditing, selectedNoteId, flushActiveEditor]);

  const handleOpenNote = useCallback((id?: string) => {
    const target = id || selectedNote?.id;
    if (!target || !notes.some(note => note.id === target && !note.deletedAt)) return;
    try { window.getSelection()?.removeAllRanges(); } catch {}
    if (target !== selectedNoteId) handleSelectNote(target);
    setOpenNoteTabIds(prev => (prev.includes(target) ? prev : [...prev.slice(-9), target]));
    setIsEditing(true);
    requestAnimationFrame(() => { try { window.getSelection()?.removeAllRanges(); } catch {} });
  }, [selectedNote, selectedNoteId, notes, handleSelectNote]);

  useEffect(()=>{const open=()=>{const id=sessionStorage.getItem('apheka_open_note');if(!id||!notes.some(n=>n.id===id&&!n.deletedAt))return;sessionStorage.removeItem('apheka_open_note');handleOpenNote(id);};open();window.addEventListener('apheka:open-note',open);return()=>window.removeEventListener('apheka:open-note',open);},[notes,handleOpenNote]);
  useEffect(()=>{window.dispatchEvent(new CustomEvent('apheka:note-focus',{detail:{id:isEditing?selectedNoteId:null}}));},[isEditing,selectedNoteId]);

  const handleDeleteNote = useCallback(() => {
    const id = deleteConfirmNoteId;
    if (!id) return;
    deleteNote(id);
    if (selectedNoteId === id) {
      setSelectedNoteId(null);
      setIsEditing(false);
    }
    setContextMenu(null);
    setDeleteConfirmNoteId(null);
    toast.success("Movido a la papelera");
  }, [deleteConfirmNoteId, selectedNoteId, deleteNote]);

  const handleRestoreNote = useCallback((id: string) => {
    restoreNote(id);
    setContextMenu(null);
    toast.success("Nota restaurada");
  }, [restoreNote]);

  const handlePermanentDelete = useCallback((id: string) => {
    permanentlyDeleteNote(id);
    if (selectedNoteId === id) {
      setSelectedNoteId(null);
      setIsEditing(false);
    }
    setContextMenu(null);
    toast.success("Eliminada permanentemente");
  }, [permanentlyDeleteNote, selectedNoteId]);

  const toggleTrashSelect = useCallback((id: string) => {
    setTrashSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);

  const handleBatchRestore = useCallback(() => {
    if (trashSelectedIds.size === 0) return;
    trashSelectedIds.forEach(id => restoreNote(id));
    const count = trashSelectedIds.size;
    setTrashSelectedIds(new Set());
    toast.success(`${count} nota${count !== 1 ? "s" : ""} restaurada${count !== 1 ? "s" : ""}`);
  }, [trashSelectedIds, restoreNote]);

  const handleBatchDelete = useCallback(() => {
    if (trashSelectedIds.size === 0) return;
    trashSelectedIds.forEach(id => {
      permanentlyDeleteNote(id);
      if (selectedNoteId === id) {
        setSelectedNoteId(null);
        setIsEditing(false);
      }
    });
    const count = trashSelectedIds.size;
    setTrashSelectedIds(new Set());
    toast.success(`${count} nota${count !== 1 ? "s" : ""} eliminada${count !== 1 ? "s" : ""} permanentemente`);
  }, [trashSelectedIds, permanentlyDeleteNote, selectedNoteId]);

  const handleSelectAllTrash = useCallback((allIds: string[]) => {
    setTrashSelectedIds(prev => {
      if (prev.size === allIds.length) return new Set();
      return new Set(allIds);
    });
  }, []);

  const handleContextMenu = useCallback((e: React.MouseEvent, noteId: string, btnRect?: DOMRect) => {
    e.preventDefault(); e.stopPropagation();
    setContextMoveOpen(false);
    const menuW = 216, menuH = 296;
    if (btnRect) {
      let x = btnRect.right - menuW;
      if (x < 10) x = btnRect.left;
      x = Math.max(10, Math.min(window.innerWidth - menuW - 10, x));
      let y = btnRect.bottom + 6;
      let arrowBottom = false;
      if (y + menuH > window.innerHeight - 10) {
        y = btnRect.top - menuH - 6;
        arrowBottom = true;
        if (y < 10) {
          y = Math.max(10, window.innerHeight - menuH - 10);
        }
      }
      const arrowY = Math.max(14, Math.min(menuW - 18, btnRect.left + btnRect.width / 2 - x - 4));
      setContextMenu({ x, y, noteId, arrowLeft: false, arrowY, arrowTop: !arrowBottom, arrowBottom });
    } else {
      const cx = e.clientX, cy = e.clientY;
      let x: number, arrowLeft: boolean;
      if (cx + menuW <= window.innerWidth - 10) {
        x = cx; arrowLeft = false;
      } else {
        x = Math.max(10, cx - menuW); arrowLeft = true;
      }
      const y = Math.max(10, Math.min(cy - 18, window.innerHeight - menuH - 10));
      const arrowY = Math.max(14, Math.min(menuH - 18, cy - y));
      setContextMenu({ x, y, noteId, arrowLeft, arrowY });
    }
  }, []);

  useEffect(() => {
    const flushNow = () => {
      const ownerId = editorOwnerRef.current || selectedNote?.id;
      if (!ownerId || !editorRef.current || editorRef.current.dataset.noteId !== ownerId) return;
      flushNoteContent(ownerId, editorRef.current.innerHTML, (titleRef.current?.dataset.noteId === ownerId ? titleRef.current.value : '').trim() || 'Sin título');
      flushActiveEditor(ownerId);
    };
    const onVis = () => { if (document.visibilityState === 'hidden') flushNow(); };
    window.addEventListener('apheka:flush-editors', flushNow);
    window.addEventListener('beforeunload', flushNow);
    window.addEventListener('pagehide', flushNow);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('apheka:flush-editors', flushNow);
      window.removeEventListener('beforeunload', flushNow);
      window.removeEventListener('pagehide', flushNow);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [selectedNote?.id, flushActiveEditor, flushNoteContent]);

  // Comportamiento nativo: si el editor completo queda vacío o un encabezado/cita
  // queda vacío (incluso si tenía <b>/<span> dentro), se normaliza a <p><br></p>
  // para evitar estilos fantasma al volver a escribir.
  const fixEmptyHeadingAtCaret = useCallback(() => {
    const ed = editorRef.current;
    const sel = window.getSelection();
    if (!ed || !sel || sel.rangeCount === 0) return;

    const cleanWhole = (ed.textContent || '').replace(/[\u00A0\u200B]/g, '').trim();
    if (!cleanWhole && !ed.querySelector('img, video, audio, iframe, table, hr, input')) {
      if (ed.innerHTML !== '<p><br></p>') {
        ed.innerHTML = '<p><br></p>';
        const p = ed.firstElementChild;
        if (p) {
          const r = document.createRange();
          r.setStart(p, 0);
          r.collapse(true);
          sel.removeAllRanges();
          sel.addRange(r);
        }
      }
      return;
    }

    let node: Node | null = sel.getRangeAt(0).startContainer;
    let block: HTMLElement | null = null;
    while (node && node !== ed) {
      if (node.nodeType === 1 && /^(H[1-4]|BLOCKQUOTE|PRE|P|DIV|LI)$/.test((node as HTMLElement).tagName)) {
        block = node as HTMLElement;
        break;
      }
      node = node.parentNode;
    }
    if (!block || !ed.contains(block)) return;
    if (!/^(H[1-4]|BLOCKQUOTE|PRE)$/.test(block.tagName)) return;
    if ((block.textContent || '').replace(/[\u00A0\u200B]/g, '').trim()) return;
    if (block.querySelector('img, video, audio, iframe')) return;
    const p = document.createElement('p');
    p.innerHTML = '<br>';
    block.replaceWith(p);
    const r = document.createRange();
    r.setStart(p, 0);
    r.collapse(true);
    sel.removeAllRanges();
    sel.addRange(r);
  }, []);

  const handleEditorInput = useCallback((e?: React.FormEvent<HTMLDivElement>) => {
    setSaveStatus("pending");
    if ((e?.nativeEvent as InputEvent | undefined)?.isComposing) { captureEditorDraft(); return; }
    histRef.current.capture(true);
    if (editorRef.current) renderMathAtCaret(editorRef.current);
    if ((e?.nativeEvent as InputEvent | undefined)?.inputType?.startsWith("delete")) fixEmptyHeadingAtCaret();
    captureEditorDraft();
    const ownerId = editorRef.current?.dataset.noteId || editorOwnerRef.current || selectedNote?.id;
    if (editorRef.current && ownerId) {
      // Reuse the copy the draft just made instead of serialising the note twice per key.
      const draft = editorOwnerRef.current === ownerId && editorRef.current.dataset.noteId === ownerId ? draftNotesRef.current.get(ownerId) : undefined;
      const html = draft ? draft.content : editorRef.current.innerHTML;
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = setTimeout(() => { handleSaveNote(html, ownerId); }, 600);
    }
  }, [selectedNote?.id, fixEmptyHeadingAtCaret, handleSaveNote, captureEditorDraft]);

  const handleFormat = useCallback((cmd: string, value?: string) => {
    histRef.current.capture(true);
    if (cmd === "codeBlock") {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount) { editorRef.current?.focus(); return; }
      const range = sel.getRangeAt(0);
      let el: HTMLElement | null = range.startContainer.parentElement;
      let inCodeBlock = false;
      while (el && el !== editorRef.current) {
        if (el.classList.contains("notes-code-block")) { inCodeBlock = true; break; }
        el = el.parentElement;
      }
      if (inCodeBlock) {
        const text = el!.querySelector("code")?.textContent || "";
        const p = document.createElement("p");
        p.textContent = text;
        el!.parentNode?.replaceChild(p, el!);
        const newRange = document.createRange();
        newRange.selectNodeContents(p);
        newRange.collapse(false);
        sel.removeAllRanges();
        sel.addRange(newRange);
      } else {
        const text = sel.toString();
        const safeCode=document.createElement('code');safeCode.textContent=text||'Código';
        const html = `<pre class="notes-code-block">${safeCode.outerHTML}<button data-ui-control="" class="copy-code-btn" data-code="${encodeURIComponent(text || "")}">Copiar</button></pre>`;
        document.execCommand("insertHTML", false, html);
      }
    } else if (cmd === "insertTable") {
      const dims = value ? value.split("x").map(Number) : [3, 3];
      const cols = dims[0] || 3;
      const rows = dims[1] || 3;
      let thead = "<thead><tr>";
      for (let c = 1; c <= cols; c++) thead += `<th style="border:1px solid var(--border-default);padding:8px;background:var(--bg-hover);font-weight:600;">Columna ${c}</th>`;
      thead += "</tr></thead>";
      let tbody = "<tbody>";
      for (let r = 1; r <= rows; r++) {
        tbody += "<tr>";
        for (let c = 1; c <= cols; c++) tbody += `<td style="border:1px solid var(--border-default);padding:8px;">Dato ${r}-${c}</td>`;
        tbody += "</tr>";
      }
      tbody += "</tbody>";
      const html = `<table class="notes-table" style="width:100%;border-collapse:collapse;margin:8px 0;">${thead}${tbody}</table><br>`;
      document.execCommand("insertHTML", false, html);
    } else if (cmd === "styledQuote") {
      const sel = window.getSelection();
      const text = sel ? sel.toString() : "";
      if (text) {
        document.execCommand("insertHTML", false, `<blockquote class="notes-styled-quote" style="border-left:3px solid var(--accent);margin:12px 0;padding:12px 16px;background:var(--bg-hover);border-radius:0 8px 8px 0;font-style:italic;color:var(--text-secondary);">${text}</blockquote>`);
      } else {
        document.execCommand("insertHTML", false, `<blockquote class="notes-styled-quote" style="border-left:3px solid var(--accent);margin:12px 0;padding:12px 16px;background:var(--bg-hover);border-radius:0 8px 8px 0;font-style:italic;color:var(--text-secondary);"><br></blockquote>`);
      }
    } else if (cmd === "removeLink") {
      document.execCommand("unlink", false);
    } else if (cmd === "mathInline") {
      const formula = prompt("Ingresa la fórmula matemática inline (LaTeX):", "E=mc^2");
      if (formula) {
        document.execCommand("insertHTML", false, `$${formula}$`);
      }
    } else if (cmd === "mathBlock") {
      const formula = prompt("Ingresa la fórmula en bloque (LaTeX):", "\\int_{a}^{b} f(x)\\,dx = F(b) - F(a)");
      if (formula) {
        document.execCommand("insertHTML", false, `$$${formula}$$`);
      }
    } else if (cmd === "calloutBlock") {
      const sel = window.getSelection();
      const picked = sel ? sel.toString().replace(/</g, "&lt;") : "";
      const bulbSvg = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:block;color:var(--accent)"><path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/></svg>`;
      const html = `<div class="notes-callout"><span class="notes-callout-icon" contenteditable="false">${bulbSvg}</span><div class="notes-callout-body">${picked || "Escribe una idea destacada…"}</div></div><p><br></p>`;
      document.execCommand("insertHTML", false, html);
    } else if (cmd === "toggleBlock") {
      const html = `<details open class="notes-toggle"><summary>Desplegable</summary><div class="notes-toggle-body"><p>Contenido oculto…</p></div></details><p><br></p>`;
      document.execCommand("insertHTML", false, html);
    } else if (cmd === "insertCheckbox") {
      const html = `<div class="notes-checkbox" style="display:flex;align-items:center;gap:8px;margin:4px 0;"><input type="checkbox" style="width:16px;height:16px;cursor:pointer;accent-color:var(--accent);" /> <span>Tarea pendiente</span></div><p><br></p>`;
      document.execCommand("insertHTML", false, html);
    } else if (cmd === "insertHR") {
      document.execCommand("insertHTML", false, "<hr style='border:none;border-top:1px solid var(--border-default);margin:16px 0;' />");
    } else if (cmd === "formatBlock") {
      const ed = editorRef.current;
      const targetTag = (value || "p").replace(/[<>]/g, "").toLowerCase();
      if (ed) {
        ed.focus({ preventScroll: true });
        const sel = window.getSelection();
        if (!sel || !sel.rangeCount || !ed.contains(sel.anchorNode)) {
          if (!ed.firstElementChild) {
            ed.innerHTML = "<p><br></p>";
          }
          const r = document.createRange();
          r.selectNodeContents(ed.lastElementChild || ed);
          r.collapse(false);
          sel?.removeAllRanges();
          sel?.addRange(r);
        }
        const curSel = window.getSelection();
        if (curSel && curSel.rangeCount) {
          let node: Node | null = curSel.getRangeAt(0).startContainer;
          let el: HTMLElement | null = node.nodeType === 1 ? (node as HTMLElement) : node.parentElement;
          while (el && el !== ed && !/^(P|H[1-6]|BLOCKQUOTE|PRE|LI|DIV)$/.test(el.tagName)) {
            el = el.parentElement;
          }
          const nextTag = el && el !== ed && el.tagName.toLowerCase() === targetTag ? "p" : targetTag;
          document.execCommand("formatBlock", false, `<${nextTag}>`);
          if (nextTag === "p") {
            const afterSel = window.getSelection();
            const afterEl = afterSel?.rangeCount ? afterSel.getRangeAt(0).startContainer.parentElement?.closest("p") : null;
            if (afterEl && ed.contains(afterEl)) {
              afterEl.querySelectorAll<HTMLElement>("[style*='font-size']").forEach(s => {
                s.style.fontSize = "";
              });
            }
          }
        } else {
          document.execCommand("formatBlock", false, `<${targetTag}>`);
        }
      }
    } else if (cmd === "createLink" && value) {
      document.execCommand("createLink", false, value);
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0) {
        const a = sel.getRangeAt(0).startContainer.parentElement?.closest('a');
        if (a) a.setAttribute('title', value);
      }
    } else if (cmd === "hiliteColor") {
      if(editorRef.current)applyEditorHighlight(editorRef.current,value);
    } else if (cmd === "foreColor") {
      const resolved = value && value.startsWith('var(')
        ? (getComputedStyle(document.documentElement).getPropertyValue(value.slice(4, -1)).trim() || '#EAEAEA')
        : (value || '#EAEAEA');
      document.execCommand("styleWithCSS", false, "true");
      document.execCommand("foreColor", false, resolved);
      document.execCommand("styleWithCSS", false, "false");
    } else if (cmd === "createLinkPrompt") {
      const url = prompt("URL del enlace:", "https://");
      if (url && url !== "https://") {
        const sel2 = window.getSelection();
        if (sel2 && sel2.rangeCount > 0 && !sel2.isCollapsed) {
          document.execCommand("createLink", false, url);
          const a = sel2.getRangeAt(0).startContainer.parentElement?.closest('a');
          if (a) a.setAttribute('title', url);
        } else if (sel2 && sel2.rangeCount > 0) {
          // Sin selección: inserta la URL como texto clicable en el cursor
          document.execCommand("insertHTML", false, `<a href="${url}" title="${url}" target="_blank" rel="noopener">${url}</a>&nbsp;`);
        }
      }
    } else if (cmd === "insertImage" && value) {
      document.execCommand("insertHTML", false, `<img src="${value}" alt="" style="max-width:100%;border-radius:10px;margin:6px 0;" /><br>`);
    } else if (cmd === "removeFormat") {
      document.execCommand("removeFormat", false);
      document.execCommand("formatBlock", false, "<p>");
    } else {
      try { document.execCommand("styleWithCSS", false, "false"); } catch {}
      document.execCommand(cmd, false, value);
    }
    editorRef.current?.focus({ preventScroll: true });
    setSaveStatus("pending");
    captureEditorDraft();
    histRef.current.capture(false);
    const ownerId = editorRef.current?.dataset.noteId || editorOwnerRef.current || selectedNote?.id;
    if (editorRef.current && ownerId) {
      handleSaveNote(editorRef.current.innerHTML, ownerId);
    }
  }, [selectedNote?.id, handleSaveNote, captureEditorDraft]);

  const handleEditorKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    if(e.nativeEvent.isComposing || e.key==='Process') return;
    histRef.current.capture(true);
    // 0. Undo/Redo propio (el nativo se rompe con las manipulaciones directas del DOM)
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      const uk = e.key.toLowerCase();
      if (uk === "z" && !e.shiftKey) {
        e.preventDefault();
        if (histRef.current.undo()) setSaveStatus("pending");
        return;
      }
      if (uk === "y" || (uk === "z" && e.shiftKey)) {
        e.preventDefault();
        if (histRef.current.redo()) setSaveStatus("pending");
        return;
      }
    }

    // 0.4 Backspace al inicio de un encabezado/cita lo convierte suavemente a párrafo
    if (e.key === "Backspace" && editorRef.current) {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0 && sel.isCollapsed) {
        const range = sel.getRangeAt(0);
        let node: Node | null = range.startContainer;
        let block: HTMLElement | null = null;
        while (node && node !== editorRef.current) {
          if (node.nodeType === 1 && /^(H[1-4]|BLOCKQUOTE|P|DIV|LI)$/.test((node as HTMLElement).tagName)) {
            block = node as HTMLElement;
            break;
          }
          node = node.parentNode;
        }
        if (block && /^(H[1-4]|BLOCKQUOTE)$/.test(block.tagName) && editorRef.current.contains(block)) {
          const pre = document.createRange();
          pre.selectNodeContents(block);
          pre.setEnd(range.startContainer, range.startOffset);
          if (pre.toString().length === 0) {
            e.preventDefault();
            const p = document.createElement("p");
            p.innerHTML = block.innerHTML || "<br>";
            block.replaceWith(p);
            const r = document.createRange();
            r.setStart(p, 0);
            r.collapse(true);
            sel.removeAllRanges();
            sel.addRange(r);
            setSaveStatus("pending");
            histRef.current.capture(true);
            return;
          }
        }
      }
    }

    // 0.5 Comportamiento nativo: Enter al FINAL de un encabezado/cita crea un
    // PÁRRAFO nuevo (no repite el estilo). Enter en medio mantiene el estilo.
    if (e.key === "Enter" && !e.shiftKey && editorRef.current) {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0) {
        const range = sel.getRangeAt(0);
        let node: Node | null = range.startContainer;
        let block: HTMLElement | null = null;
        while (node && node !== editorRef.current) {
          if (node.nodeType === 1 && /^(H[1-4]|BLOCKQUOTE|P|DIV|LI)$/.test((node as HTMLElement).tagName)) {
            block = node as HTMLElement;
            break;
          }
          node = node.parentNode;
        }
        if (block && /^(H[1-4]|BLOCKQUOTE)$/.test(block.tagName) && editorRef.current.contains(block)) {
          // posición del cursor dentro del bloque: longitud de texto antes del cursor
          const pre = document.createRange();
          pre.selectNodeContents(block);
          pre.setEnd(range.endContainer, range.endOffset);
          const beforeLen = pre.toString().length;
          const totalLen = (block.textContent || "").length;
          const atEnd = range.collapsed && beforeLen >= totalLen;
          const atStart = range.collapsed && beforeLen === 0;
          // solo al final del bloque (y que no esté vacío: vacío lo maneja fixEmptyHeadingAtCaret)
          if (atEnd && !atStart && (block.textContent || "").trim()) {
            e.preventDefault();
            const p = document.createElement("p");
            p.innerHTML = "<br>";
            block!.insertAdjacentElement("afterend", p);
            const r = document.createRange();
            r.setStart(p, 0);
            r.collapse(true);
            sel.removeAllRanges();
            sel.addRange(r);
            setSaveStatus("pending");
            histRef.current.capture(true);
            return;
          }
        }
      }
    }

    // 1. Tab indentation / outdentation
    if (e.key === "Tab") {
      e.preventDefault();
      let insideList = false;
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0) {
        let parent = sel.getRangeAt(0).startContainer.parentElement;
        while (parent && parent !== editorRef.current) {
          if (parent.tagName === "LI" || parent.tagName === "UL" || parent.tagName === "OL") {
            insideList = true;
            break;
          }
          parent = parent.parentElement;
        }
      }
      
      if (insideList) {
        if (e.shiftKey) {
          document.execCommand("outdent", false);
        } else {
          document.execCommand("indent", false);
        }
      } else {
        document.execCommand("insertHTML", false, "&nbsp;&nbsp;&nbsp;&nbsp;");
      }
      setSaveStatus("pending");
      return;
    }

    // 1a. Format keys (Ctrl + B, Ctrl + I, Ctrl + U, Ctrl + K, Ctrl + E, Ctrl + D)
    if (e.ctrlKey || e.metaKey) {
      const key = e.key.toLowerCase();
      if (key === 'b') {
        e.preventDefault();
        handleFormat("bold");
        return;
      }
      if (key === 'i') {
        e.preventDefault();
        handleFormat("italic");
        return;
      }
      if (key === 'u') {
        e.preventDefault();
        handleFormat("underline");
        return;
      }
      if (key === 'k') {
        e.preventDefault();
        const sel = window.getSelection();
        if (sel && sel.toString()) {
          const url = prompt("Ingresa la URL del enlace:", "https://");
          if (url) {
            document.execCommand("createLink", false, url);
            const s = window.getSelection();
            if (s && s.rangeCount > 0) {
              const a = s.getRangeAt(0).startContainer.parentElement?.closest('a');
              if (a) a.setAttribute('title', url);
            }
            setSaveStatus("pending");
            if (editorRef.current && selectedNote) {
              handleSaveNote(editorRef.current?.innerHTML);
            }
          }
        }
        return;
      }
      if (key === 'e') {
        e.preventDefault();
        const sel = window.getSelection();
        if (sel && sel.toString()) {
          document.execCommand("insertHTML", false, `<code style="background:var(--bg-elevated);padding:2px 6px;border-radius:4px;font-family:var(--font-mono);font-size:0.9em;color:var(--accent);">${sel.toString()}</code>`);
          setSaveStatus("pending");
          histRef.current.capture(false);
          if (editorRef.current && selectedNote) {
            handleSaveNote(editorRef.current?.innerHTML);
          }
        } else {
          handleFormat("codeBlock");
        }
        return;
      }
      if (key === 'd' || (e.shiftKey && key === 'x')) {
        e.preventDefault();
        handleFormat("strikeThrough");
        return;
      }
    }

    // 1b. / Slash command trigger — insert "/" and show menu
    if (e.key === "/" && !e.ctrlKey && !e.metaKey && !slashMenuPos) {
      e.preventDefault();
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0) {
        document.execCommand("insertHTML", false, "/");
        const newRange = sel.getRangeAt(0);
        slashRangeRef.current = newRange.cloneRange();
        const rect = newRange.getBoundingClientRect();
        setSlashFilter("");
        setSlashMenuPos({
          x: Math.max(0, Math.min(rect.left, window.innerWidth - 280)),
          y: rect.bottom + 4,
        });
        // Auto-focus search input after next render
        requestAnimationFrame(() => slashFilterInputRef.current?.focus());
      }
      return;
    }

    // 1b2. Filter tracking while slash menu is open
    if (slashMenuPos && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (e.key === "Enter") {
        e.preventDefault();
        const allItems = buildSlashItems();
        let first: { cmd: string; value?: string } | null = null;
        for (const s of allItems) {
          for (const o of s.opts) {
            if (fuzzyMatch(o.label, slashFilter)) { first = o; break; }
          }
          if (first) break;
        }
        if (first) handleSlashSelect(first.cmd, first.value);
        return;
      }
      if (e.key === "Backspace") {
        e.preventDefault();
        document.execCommand("delete", false);
        setSlashFilter(prev => prev.slice(0, -1));
        return;
      }
      if (e.key.length === 1) {
        e.preventDefault();
        document.execCommand("insertHTML", false, e.key);
        setSlashFilter(prev => prev + e.key);
        return;
      }
    }

    // 1c. Escape closes slash menu → remove "/" + filter text
    if (e.key === "Escape" && slashMenuPos) {
      e.preventDefault();
      setSlashMenuPos(null);
      setSlashFilter("");
      cleanUpSlashText();
      slashRangeRef.current = null;
      return;
    }

    // 2. Intercept selection and get node
    let sel: Selection | null;
    let range: Range;
    let node: Node;
    try {
      sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return;
      range = sel.getRangeAt(0);
      node = range.startContainer;
    } catch { return; }

    // Find parent components
    let parent = node.parentElement;
    let isCheckbox = false;
    let checkboxParent: HTMLElement | null = null;
    let isCallout = false;
    let calloutParent: HTMLElement | null = null;

    while (parent && parent !== editorRef.current) {
      if (parent.classList.contains("notes-checkbox")) {
        isCheckbox = true;
        checkboxParent = parent;
      }
      if (parent.classList.contains("notes-callout")) {
        isCallout = true;
        calloutParent = parent;
      }
      parent = parent.parentElement;
    }

    // 3. Checklist Enter & Backspace Handlers
    if (isCheckbox && checkboxParent) {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        const textContent = checkboxParent.textContent?.replace(/\u200B/g, "").trim() || "";
        if (textContent === "") {
          checkboxParent.remove();
          document.execCommand("insertHTML", false, "<p><br></p>");
        } else {
          const html = `<div class="notes-checkbox" style="display:flex;align-items:center;gap:8px;margin:4px 0;"><input type="checkbox" style="width:16px;height:16px;cursor:pointer;accent-color:var(--accent);" /> <span>&nbsp;</span></div>`;
          document.execCommand("insertHTML", false, html);
        }
        setSaveStatus("pending");
        return;
      }

      if (e.key === "Backspace") {
        const offset = range.startOffset;
        const isAtBeginning = offset === 0 || (node.nodeType === Node.ELEMENT_NODE && range.startOffset === 0);
        if (isAtBeginning) {
          e.preventDefault();
          const contentSpan = checkboxParent.querySelector("span");
          const textContent = contentSpan ? contentSpan.innerHTML : "";
          const p = document.createElement("p");
          p.innerHTML = textContent || "<br>";
          checkboxParent.replaceWith(p);

          const newRange = document.createRange();
          newRange.selectNodeContents(p);
          newRange.collapse(true);
          sel.removeAllRanges();
          sel.addRange(newRange);

          handleEditorInput();
          return;
        }
      }
    }

    // 4. Callout Enter Handler
    if (isCallout && calloutParent) {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        const p = document.createElement("p");
        p.innerHTML = "<br>";
        calloutParent.after(p);

        const newRange = document.createRange();
        newRange.selectNodeContents(p);
        newRange.collapse(true);
        sel.removeAllRanges();
        sel.addRange(newRange);

        handleEditorInput();
        return;
      }
    }

    // 4b. Enter on empty list item: exit list
    if (e.key === "Enter" && !e.shiftKey) {
      try {
        let listItem: HTMLElement | null = null;
        let lp = node.parentElement;
        while (lp && lp !== editorRef.current) {
          if (lp.tagName === "LI") {
            listItem = lp;
            break;
          }
          lp = lp.parentElement;
        }
        if (listItem) {
          const text = listItem.textContent?.trim() || "";
          if (text === "") {
            e.preventDefault();
            const list = listItem.closest("ul, ol");
            const p = document.createElement("p");
            p.innerHTML = "<br>";
            const parent = listItem.parentElement;
            listItem.remove();
            if (list && !list.querySelector("li")) {
              list.after(p);
              list.remove();
            } else if (parent) {
              parent.after(p);
            }
            const newRange = document.createRange();
            newRange.selectNodeContents(p);
            newRange.collapse(true);
            sel.removeAllRanges();
            sel.addRange(newRange);
            setSaveStatus("pending");
            return;
          }
        }
      } catch {}
    }

    // 4c. Backspace at start of block: merge with previous
    if (e.key === "Backspace") {
      try {
        const isAtStart = range.collapsed && range.startOffset === 0;
        if (isAtStart && node.nodeType === Node.TEXT_NODE) {
          let currentBlock = node.parentElement;
          while (currentBlock && currentBlock !== editorRef.current &&
                 !["P", "H1", "H2", "H3", "LI", "BLOCKQUOTE"].includes(currentBlock.tagName)) {
            currentBlock = currentBlock.parentElement;
          }
          if (currentBlock && currentBlock !== editorRef.current && currentBlock.previousElementSibling) {
            const prev = currentBlock.previousElementSibling as HTMLElement;
            if (!prev.classList.contains("notes-checkbox") &&
                !prev.classList.contains("notes-callout") &&
                !prev.classList.contains("notes-code-block") &&
                !prev.classList.contains("notes-attachment") &&
                prev.tagName !== "TABLE") {
              e.preventDefault();
              const html = currentBlock.innerHTML;
              const newRange = document.createRange();
              newRange.selectNodeContents(prev);
              newRange.collapse(false);
              currentBlock.remove();
              prev.insertAdjacentHTML("beforeend", html);
              sel.removeAllRanges();
              sel.addRange(newRange);
              histRef.current.capture(false);
              setSaveStatus("pending");
              return;
            }
          }
        }
      } catch {}
    }

    // 5. Markdown Triggers on Space
    if (e.key === " ") {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.textContent || "";
        const offset = range.startOffset;
        const textBeforeCursor = text.substring(0, offset);

        let cmd = "";
        let htmlToInsert = "";

        if (textBeforeCursor === "#") {
          cmd = "h1";
        } else if (textBeforeCursor === "##") {
          cmd = "h2";
        } else if (textBeforeCursor === "###") {
          cmd = "h3";
        } else if (textBeforeCursor === "[]" || textBeforeCursor === "[ ]" || textBeforeCursor === "- []" || textBeforeCursor === "- [ ]") {
          cmd = "checklist";
          htmlToInsert = `<div class="notes-checkbox" style="display:flex;align-items:center;gap:8px;margin:4px 0;"><input type="checkbox" style="width:16px;height:16px;cursor:pointer;accent-color:var(--accent);" /> <span>&nbsp;</span></div>`;
        } else if (textBeforeCursor === "-" || textBeforeCursor === "*") {
          cmd = "ul";
        } else if (textBeforeCursor === "1.") {
          cmd = "ol";
        } else if (textBeforeCursor === ">") {
          cmd = "quote";
        } else if (textBeforeCursor === "```") {
          cmd = "codeBlock";
        } else if (textBeforeCursor === "---") {
          cmd = "insertHR";
        } else if (textBeforeCursor === "$$") {
          cmd = "mathBlock";
        }

        if (cmd) {
          e.preventDefault();
          const textNode = node as Text;
          textNode.deleteData(0, offset);

          if (cmd === "h1") {
            document.execCommand("formatBlock", false, "<h1>");
          } else if (cmd === "h2") {
            document.execCommand("formatBlock", false, "<h2>");
          } else if (cmd === "h3") {
            document.execCommand("formatBlock", false, "<h3>");
          } else if (cmd === "quote") {
            document.execCommand("formatBlock", false, "<blockquote>");
          } else if (cmd === "ul") {
            document.execCommand("insertUnorderedList", false);
          } else if (cmd === "ol") {
            document.execCommand("insertOrderedList", false);
          } else if (cmd === "checklist") {
            document.execCommand("insertHTML", false, htmlToInsert);
          } else if (cmd === "codeBlock") {
            handleFormat("codeBlock");
          } else if (cmd === "insertHR") {
            handleFormat("insertHR");
          } else if (cmd === "mathBlock") {
            handleFormat("mathBlock");
          }
          histRef.current.capture(false);
          setSaveStatus("pending");
        }
      }
    }
  }, [handleEditorInput, slashMenuPos, selectedNote, updateNote, handleFormat]);

  const handleEditorPaste = useCallback((e: React.ClipboardEvent) => {
    const sel = window.getSelection();
    const range = sel && sel.rangeCount > 0 ? sel.getRangeAt(0) : null;
    let inCodeBlock = false;
    let codeBlockEl: HTMLElement | null = null;
    if (range) {
      let el = range.startContainer.parentElement;
      while (el && el !== editorRef.current) {
        if (el.classList.contains("notes-code-block")) {
          inCodeBlock = true;
          codeBlockEl = el;
          break;
        }
        el = el.parentElement;
      }
    }
    if (inCodeBlock && codeBlockEl) {
      e.preventDefault();
      const text = e.clipboardData.getData("text/plain");
      const wrapper = document.createElement("div");
      wrapper.innerHTML = text
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
        .replace(/\n{2,}/g, "</p><p>").replace(/\n/g, "<br>");
      const html = wrapper.innerHTML ? `<p>${wrapper.innerHTML}</p>` : "<p><br></p>";
      codeBlockEl.insertAdjacentHTML("afterend", html);
      const newRange = document.createRange();
      const newP = codeBlockEl.nextElementSibling;
      if (newP) {
        newRange.selectNodeContents(newP);
        newRange.collapse(true);
        sel?.removeAllRanges();
        sel?.addRange(newRange);
      }
      setSaveStatus("pending");
      return;
    }
    const items = e.clipboardData.items;
    for (let i = 0; i < items.length; i++) {
      const file = items[i].getAsFile();
      if (file) {
        const isImg = file.type.startsWith("image/");
        const isAudio = file.type.startsWith("audio/");
        const isVideo = file.type.startsWith("video/");
        if (isImg || isAudio || isVideo) {
          e.preventDefault();
          const insertMediaHtml = (mediaSrc: string) => {
            if (!editorRef.current || !selectedNote) return;
            let html = "";
            if (isImg) {
              html = `<img src="${mediaSrc}" alt="${file.name}" style="max-width:100%;border-radius:8px;margin:8px 0;" class="editable-image" />`;
            } else if (isAudio) {
              html = `<div class="notes-attachment" style="display:flex;align-items:center;gap:10px;padding:10px 14px;border:1px solid var(--border-default);border-radius:10px;margin:8px 0;background:var(--bg-hover);"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg><div style="flex:1;min-width:0"><div style="font-size:12px;font-weight:600;color:var(--text-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${file.name}</div><audio controls src="${mediaSrc}" style="width:100%;height:36px;margin-top:4px;">${file.name}</audio></div><span style="font-size:10px;color:var(--text-tertiary);flex-shrink:0;">${(file.size / 1024).toFixed(0)} KB</span></div>`;
            } else if (isVideo) {
              html = `<div class="notes-attachment" style="display:flex;flex-direction:column;gap:6px;padding:10px 14px;border:1px solid var(--border-default);border-radius:10px;margin:8px 0;background:var(--bg-hover);"><div style="display:flex;align-items:center;gap:8px;"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5"/><rect x="2" y="6" width="14" height="12" rx="2"/></svg><span style="font-size:12px;font-weight:600;color:var(--text-primary);flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${file.name}</span><span style="font-size:10px;color:var(--text-tertiary);flex-shrink:0;">${(file.size / 1024).toFixed(0)} KB</span></div><video controls src="${mediaSrc}" style="width:100%;max-height:400px;border-radius:6px;">${file.name}</video></div>`;
            }
            document.execCommand("insertHTML", false, html);
            setSaveStatus("pending");
            histRef.current.capture(false);
            handleSaveNote(editorRef.current?.innerHTML);
          };

          // En Tauri, guardar audio/video pegado en AppData/archivos y enlazar por ruta (sin inflar owa_studio_data.json)
          if ((isAudio || isVideo) && isTauri()) {
            void (async () => {
              try {
                const { appDataDir, join } = await import('@tauri-apps/api/path');
                const { writeFile, exists, mkdir } = await import('@tauri-apps/plugin-fs');
                const dir = await join(await appDataDir(), 'archivos');
                if (!(await exists(dir))) await mkdir(dir, { recursive: true });
                const safe = (file.name || (isVideo ? 'video.mp4' : 'audio.mp3')).replace(/[^a-zA-Z0-9._-]/g, '_');
                const dest = await join(dir, `note_${Date.now()}_${safe}`);
                const buf = new Uint8Array(await file.arrayBuffer());
                await writeFile(dest, buf);
                insertMediaHtml(convertFileSrc(dest));
              } catch {
                addNotification('No se pudo guardar el archivo multimedia en disco', 'error');
              }
            })();
            return;
          }

          if ((isAudio || isVideo) && file.size > 5 * 1024 * 1024) {
            addNotification('El archivo multimedia supera 5 MB; vincúlalo como adjunto para mantener la app rápida.', 'error');
            return;
          }

          const reader = new FileReader();
          reader.onload = (ev) => {
            const raw = ev.target?.result as string;
            if (!raw || !editorRef.current) return;
            // Imágenes: comprimir antes de insertar (guardado ligero y fiable)
            const ready: Promise<string> = isImg ? compressImageForNote(raw) : Promise.resolve(raw);
            ready.then(insertMediaHtml);
          };
          reader.readAsDataURL(file);
          return;
        }
      }
    }
    // Rich text paste: sanitizado estricto (estructura sí, estilos/scripts no)
    const htmlData = e.clipboardData.getData("text/html");
    if (htmlData) {
      e.preventDefault();
      const cleaned = sanitizePastedHtml(prepareMathClipboard(htmlData));
      document.execCommand("insertHTML", false, upgradeLatexInText(cleaned));
      histRef.current.capture(false);
      setSaveStatus("pending");
    } else {
      // Plain text paste: detect URLs
      const text = e.clipboardData.getData("text/plain");
      if (text && (text.startsWith("http://") || text.startsWith("https://"))) {
        e.preventDefault();
        setPendingLink(text);
      } else if (text && /[\\$]/.test(text)) {
        // Matemática LaTeX pegada de una IA o web → se renderiza como matemática real
        e.preventDefault();
        document.execCommand("insertHTML", false, latexTextToHtml(text));
        histRef.current.capture(false);
        setSaveStatus("pending");
      }
    }
  }, [selectedNote, updateNote]);

  const handleSlashSelect = useCallback((cmd: string, value?: string) => {
    setSlashMenuPos(null);
    setSlashFilter("");
    cleanUpSlashText();
    handleFormat(cmd, value);
  }, [handleFormat]);

  const handleDuplicate = useCallback(() => {
    const targetId = contextMenu ? contextMenu.noteId : selectedNoteId;
    if (!targetId) return;
    const original = notes.find(n => n.id === targetId);
    const newId = duplicateNote(targetId);
    if (newId) {
      setSelectedNoteId(newId);
      toast.success(original ? `Copia de "${original.title}" creada` : "Nota duplicada");
    }
  }, [selectedNoteId, contextMenu, duplicateNote, notes]);

  const handleMoveToFolder = useCallback((folderId: string | undefined) => {
    const targetId = contextMenu ? contextMenu.noteId : selectedNoteId;
    if (!targetId) return;
    const dest = folders.find(f => f.id === folderId);
    updateNote(targetId, {
      folderId,
      course: dest ? dest.name : "",
      courseColor: dest ? dest.color : "#8B5CF6"
    });
    setShowMoveModal(false);
    toast.success("Nota movida");
  }, [selectedNoteId, contextMenu, folders, updateNote]);

  const handleExportPDF = useCallback((noteId?: string) => {
    const target = notes.find(n => n.id === (noteId || (contextMenu ? contextMenu.noteId : selectedNoteId)));
    if (!target) return;
    const taskId = createDownloadTask((target.title || "nota") + ".pdf", 'pdf');
    updateDownloadTask(taskId, { status: 'downloading', progress: 30 });
    const content = `<!DOCTYPE html>
<html><head><meta charset="utf-8">
<style>
  @page { margin: 24mm 20mm; size: A4; }
  * { box-sizing: border-box; }
  body { font-family: 'Geist', 'Segoe UI', system-ui, sans-serif; max-width: 700px; margin: 0 auto; padding: 0; color: #1a1a2e; line-height: 1.6; }
  h1 { font-size: 26px; font-weight: 700; margin: 0 0 6px; letter-spacing: -0.02em; color: #111; }
  .meta { color: #666; font-size: 11px; margin-bottom: 28px; padding-bottom: 16px; border-bottom: 1px solid #e2e8f0; display: flex; gap: 16px; }
  .content { font-size: 13.5px; line-height: 1.75; color: #1a1a2e; }
  .content img { max-width: 100%; border-radius: 6px; margin: 12px 0; }
  .content a { color: #2563eb; text-decoration: underline; }
  .content .notes-attachment { display: flex; align-items: center; gap: 10px; padding: 10px 14px; border: 1px solid #e2e8f0; border-radius: 8px; margin: 8px 0; background: #f8fafc; }
  .content .notes-attachment a { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #2563eb; font-weight: 600; font-size: 12px; text-decoration: none; }
  .content .notes-attachment .att-meta { font-size: 10px; color: #94a3b8; flex-shrink: 0; }
  .content blockquote { margin: 12px 0; padding-left: 16px; border-left: 3px solid #2563eb; color: #475569; }
  .content pre { background: #f1f5f9; padding: 12px 16px; border-radius: 8px; overflow-x: auto; font-size: 12px; }
  .content table { width: 100%; border-collapse: collapse; margin: 12px 0; }
  .content th, .content td { padding: 8px; border: 1px solid #e2e8f0; font-size: 12px; }
  .content th { background: #f8fafc; font-weight: 600; }
  @media print {
    body { margin: 0; padding: 0; }
    .content a { color: #2563eb !important; }
  }
</style></head><body>
  <h1>${target.title}</h1>
  <div class="meta">
    <span>${safeFormat(target.createdAt, "d MMM yyyy")}</span>
    <span>${getWordCount(target.content)} palabras</span>
  </div>
  <div class="content">${target.content}</div>
</body></html>`;
    updateDownloadTask(taskId, { progress: 60 });
    const blob = new Blob([content], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const w = window.open(url, '_blank');
    if (w) {
      updateDownloadTask(taskId, { progress: 80 });
      w.document.title = target.title || "nota";
      setTimeout(() => {
        w.focus();
        w.print();
        completeDownloadTask(taskId);
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      }, 600);
      toast.success("Exportando PDF — usa Guardar como PDF");
    } else {
      URL.revokeObjectURL(url);
      void (async () => {
        const { saveTextWithDialog } = await import('../../lib/fileExport');
        const ok = await saveTextWithDialog(content, {
          defaultName: (target.title || 'nota') + '.html',
          filters: [{ name: 'HTML', extensions: ['html'] }],
          title: 'Guardar nota como HTML',
        });
        completeDownloadTask(taskId);
        if (ok) toast.success('Nota exportada como HTML');
      })();
    }
    setContextMenu(null);
  }, [notes, contextMenu, selectedNoteId]);

  // DRAG AND DROP HANDLERS FOR REORDERING (Libros / Bloques) — @dnd-kit
  const noteSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { delay: 300, tolerance: 8 } }),
    useSensor(KeyboardSensor,{coordinateGetter:sortableKeyboardCoordinates})
  );
  const [activeNoteDragId, setActiveNoteDragId] = useState<string | null>(null);

  const handleDragEndNotes = useCallback((event: any, targetIds?: string[]) => {
    if(finishBrainDrag()){setActiveNoteDragId(null);return;}
    const { active, over } = event;
    const ids = (targetIds && targetIds.length ? targetIds : filteredNotes.map(n => n.id));
    const oldIndex = ids.indexOf(active.id);
    if (oldIndex >= 0) {
      let newIndex = over ? ids.indexOf(over.id) : -1;
      if (newIndex >= 0 && oldIndex !== newIndex && active.id !== over?.id) {
        const newIds = arrayMove([...ids], oldIndex, newIndex);
        reorderNotes(newIds);
        setSortMode("manual");
        toast.success("Orden actualizado");
      }
    }
    setActiveNoteDragId(null);
  }, [filteredNotes, reorderNotes]);

  // Creator advanced actions
  const handleCreateFolder = useCallback((name: string, color: string) => {
    addNoteFolder({ name, color, isManual: true });
    setShowNewFolderModal(false);
    toast.success("Carpeta creada");
  }, [addNoteFolder]);

  const handleCreateTag = useCallback((name: string, color: string) => {
    const updatedColors = { ...customTagColors, [name]: color };
    setCustomTagColors(updatedColors);
    try { localStorage.setItem("owa_custom_tag_colors", JSON.stringify(updatedColors)); } catch { /* cuota */ }
    const existing = JSON.parse(localStorage.getItem("owa_created_tags") || "[]");
    if (!existing.includes(name)) {
      existing.push(name);
      try { localStorage.setItem("owa_created_tags", JSON.stringify(existing)); } catch { /* cuota */ }
    }
    setShowNewTagModal(false);
    toast.success("Etiqueta creada");
  }, [customTagColors]);

  // Click outside / Escape / external scroll to close context menu
  useEffect(() => {
    if (!contextMenu) return;
    const onPointerDown = (ev: MouseEvent) => {
      if (contextMenuRef.current && contextMenuRef.current.contains(ev.target as Node)) return;
      setContextMenu(null);
      setContextMoveOpen(false);
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        setContextMenu(null);
        setContextMoveOpen(false);
      }
    };
    const onWheel = (ev: WheelEvent) => {
      if (contextMenuRef.current && contextMenuRef.current.contains(ev.target as Node)) return;
      setContextMenu(null);
      setContextMoveOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("wheel", onWheel, { passive: true });
    return () => {
      window.removeEventListener("mousedown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("wheel", onWheel);
    };
  }, [contextMenu]);

  // Auto-save logic
  useEffect(() => {
    if (!selectedNoteId || !isEditing) return;
    const targetId = selectedNoteId;
    const id = setInterval(() => { handleSaveNote(undefined, targetId); }, 20000);
    return () => {
      clearInterval(id);
      if (saveTimeoutRef.current) { clearTimeout(saveTimeoutRef.current); saveTimeoutRef.current = null; }
      flushActiveEditor(targetId);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedNoteId, isEditing]);

  // Save a history entry when opening the editor
  useEffect(() => {
    if (!isEditing || !selectedNote) return;
    if (selectedNote.content) saveNoteVersion(selectedNote.id, selectedNote.content);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEditing, selectedNote?.id]);

  useEffect(() => {
    if (selectedNote) {
      lastContentRef.current = selectedNote.content.replace(/<\/(?:p|div|h[1-6]|li|tr)>/gi, " ").replace(/<[^>]+>/g, "").trim();
    }
  }, [selectedNote]);

  const sortLabels: Record<SortMode, string> = {
    updated: "Recientes", created: "Creados", title: "Título",
    course: "Curso", visits: "Visitas", priority: "Prioridad",
    manual: "Manual",
  };

  const relatedNotes = useMemo(() => {
    if (!selectedNote) return [];
    return notes.filter(n => n.id !== selectedNote.id && (n.folderId === selectedNote.folderId || n.course === selectedNote.course || (n.tags && selectedNote.tags && n.tags.some(t => selectedNote.tags!.includes(t))))).slice(0, 4);
  }, [notes, selectedNote]);

  return (
    <div className="page-container" style={{
      display: "flex", flexDirection: "column", height: "100%",
      overflow: "hidden", gap: 0, padding: "16px 22px 14px",
      position: "relative",
    }}>
      <style>{`
        .notes-editor-area ul { padding-left: 24px; margin: 8px 0; list-style: disc; }
        .notes-editor-area ol { padding-left: 24px; margin: 8px 0; list-style: decimal; }
        .notes-editor-area li { margin: 2px 0; line-height: 1.7; }
        .notes-editor-area ul ul { list-style: circle; }
        .notes-editor-area ul ul ul { list-style: square; }
        .notes-table { width: 100%; border-collapse: collapse; margin: 12px 0; }
        .notes-table th { padding: 8px; background: var(--bg-hover); font-weight: 600; border: 1px solid var(--border-default); font-size: 13px; }
        .notes-table td { padding: 8px; border: 1px solid var(--border-default); font-size: 12.5px; }
        .notes-editor-area h1 { margin: 28px 0 12px; font-size: 26px; font-weight: 700; line-height: 1.3; }
        .notes-editor-area h2 { margin: 24px 0 10px; font-size: 22px; font-weight: 650; line-height: 1.35; }
        .notes-editor-area h3 { margin: 20px 0 8px; font-size: 18px; font-weight: 600; line-height: 1.4; }
        .notes-editor-area p { margin: 6px 0; }
        .notes-editor-area blockquote { margin: 12px 0; line-height: 1.7; }
        .notes-preview-area ul { padding-left: 20px; margin: 6px 0; list-style: disc; }
        .notes-preview-area ol { padding-left: 20px; margin: 6px 0; list-style: decimal; }
        .notes-preview-area li { margin: 2px 0; line-height: 1.6; }
        .notes-preview-area table { width: 100%; border-collapse: collapse; margin: 12px 0; }
        .notes-preview-area th { padding: 8px; background: var(--bg-hover); font-weight: 600; border: 1px solid var(--border-default); font-size: 12.5px; }
        .notes-preview-area td { padding: 8px; border: 1px solid var(--border-default); font-size: 12px; }
        .notes-preview-area pre { background: var(--bg-deep); border: 1px solid var(--border-default); border-radius: 10px; padding: 14px 16px; overflow-x: auto; margin: 12px 0; line-height: 1.55; }
        .notes-preview-area code { font-family: var(--font-mono); font-size: 12px; }
        .notes-preview-area p { margin: 6px 0; }
        .notes-preview-area h1, .notes-preview-area h2, .notes-preview-area h3 { margin: 20px 0 10px; line-height: 1.3; }
        .notes-preview-area blockquote { margin: 12px 0; padding: 10px 16px; border-left: 3px solid var(--accent); background: var(--bg-hover); border-radius: 8px; }
        .notes-editor-area .notes-attachment,
        .notes-preview-area .notes-attachment {
          display: flex; align-items: center; gap: 10px;
          padding: 10px 14px;
          border: 1px solid var(--border-default);
          border-radius: 10px; margin: 8px 0;
          background: var(--bg-hover);
          transition: border-color 150ms;
        }
        .notes-editor-area .notes-attachment:hover,
        .notes-preview-area .notes-attachment:hover {
          border-color: var(--accent);
        }
        .notes-editor-area .notes-attachment a,
        .notes-preview-area .notes-attachment a {
          color: var(--accent) !important;
          font-weight: 600; font-size: 12px;
          text-decoration: none;
          flex: 1; overflow: hidden;
          text-overflow: ellipsis; white-space: nowrap;
        }
        .notes-editor-area .notes-attachment a:hover,
        .notes-preview-area .notes-attachment a:hover {
          text-decoration: underline;
        }
        .notes-editor-area .notes-attachment .att-meta,
        .notes-preview-area .notes-attachment .att-meta {
          font-size: 10px; color: var(--text-tertiary); flex-shrink: 0;
        }
        .notes-preview-area a:not(.notes-attachment a) {
          color: var(--accent); text-decoration: underline;
          font-weight: 500;
        }
        .notes-preview-area a:not(.notes-attachment a):hover {
          opacity: 0.8;
        }
      `}</style>
      {/* ===== HEADER: Estudio-style as card ===== */}
      <WorkspaceHeader title="Notas" />

      {/* ===== MAIN GRID LAYOUT (toolbar + content inside one bento card) ===== */}
      {isEditing ? (
            /* ==================== ANGU LOGICAL EDITOR WORKSPACE (Tree Rail + Multi-Tab Bar + Canvas) ==================== */
            <div data-details={showDetailsPanel} className="bento-card note-writing-workspace notes-shell-frame" style={{
              display: "flex", flex: 1, minHeight: 0, padding: 0, background: "var(--canvas)",
              border: "1px solid var(--line)", borderRadius: 12,
              overflow: "hidden",
            }}>
              {/* Smooth Collapsible Left Tree Rail */}
              <aside
                aria-hidden={!showEditorTreeRail}
                style={{
                  width: showEditorTreeRail ? 232 : 0,
                  flexShrink: 0,
                  borderRight: showEditorTreeRail ? "1px solid var(--border-default)" : "none",
                  background: "var(--bg-base)",
                  display: "flex",
                  flexDirection: "column",
                  minHeight: 0,
                  overflow: "hidden",
                  opacity: showEditorTreeRail ? 1 : 0,
                  pointerEvents: showEditorTreeRail ? "auto" : "none",
                  transition: "width 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease",
                }}
              >
                <div style={{ width: 232, minWidth: 232, height: "100%", display: "flex", flexDirection: "column", minHeight: 0 }}>
                  <div style={{ padding: "10px 10px 8px", borderBottom: "1px solid var(--border-subtle)", display: "flex", flexDirection: "column", gap: 6 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                      <button
                        type="button"
                        onClick={() => { flushActiveEditor(); setIsEditing(false); setSelectedNoteId(null); }}
                        title="Volver a la biblioteca"
                        style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "5px 10px", borderRadius: 6, border: "1px solid var(--border-subtle)", background: "var(--bg-surface)", color: "var(--text-secondary)", fontSize: 11, fontWeight: 600, cursor: "pointer", width: "100%", justifyContent: "center" }}
                      >
                        <ArrowLeft size={12} /> Biblioteca
                      </button>
                    </div>
                    <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
                      <Search size={12} style={{ position: "absolute", left: 8, color: "var(--text-tertiary)", pointerEvents: "none" }} />
                      <input
                        type="text"
                        value={editorRailQuery}
                        onChange={e => setEditorRailQuery(e.target.value)}
                        placeholder="Filtrar notas..."
                        style={{ width: "100%", height: 28, padding: "0 8px 0 26px", borderRadius: 6, border: "1px solid var(--border-subtle)", background: "var(--bg-surface)", color: "var(--text-primary)", fontSize: 11.5, outline: "none", boxSizing: "border-box" }}
                      />
                    </div>
                  </div>

                  {/* Quick Notes List */}
                  <div style={{ flex: 1, overflowY: "auto", padding: 6, display: "flex", flexDirection: "column", gap: 2 }}>
                    {filteredNotes
                      .filter(n => {
                        if (!editorRailQuery.trim()) return true;
                        const plainContent = (n.content || "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/gi, " ");
                        return fuzzyMatch(n.title || "Sin título", editorRailQuery) || fuzzyMatch(plainContent, editorRailQuery);
                      })
                      .map(n => {
                        const isCurrent = n.id === selectedNoteId;
                        const folderObj = folders.find(f => f.id === n.folderId);
                        const titleText = (n.title || "").trim() || "Sin título";
                        const rawSub = (n.subtitle || "").trim();
                        const showSub = !!rawSub && rawSub !== titleText && rawSub !== "Sin título";
                        return (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => handleOpenNote(n.id)}
                            onContextMenu={e => handleContextMenu(e, n.id)}
                            style={{
                              display: "flex",
                              flexDirection: "column",
                              gap: 2,
                              padding: "7px 9px",
                              borderRadius: 7,
                              border: isCurrent ? "1px solid color-mix(in srgb, var(--accent) 32%, var(--border-default))" : "1px solid transparent",
                              background: isCurrent ? "var(--accent-soft)" : "transparent",
                              color: isCurrent ? "var(--text-primary)" : "var(--text-secondary)",
                              cursor: "pointer",
                              textAlign: "left",
                              transition: "background 120ms ease",
                            }}
                          >
                            <div style={{ display: "flex", alignItems: "center", gap: 6, width: "100%" }}>
                              <span style={{ width: 6, height: 6, borderRadius: "50%", background: folderObj?.color || n.courseColor || "var(--accent)", flexShrink: 0 }} />
                              <span style={{ fontSize: 12, fontWeight: isCurrent ? 650 : 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>
                                {titleText}
                              </span>
                              {n.isPinned && <Star size={10} fill="var(--accent)" style={{ color: "var(--accent)", flexShrink: 0 }} />}
                            </div>
                            {showSub && (
                              <span style={{ fontSize: 10.5, color: "var(--text-tertiary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", paddingLeft: 12 }}>
                                {rawSub}
                              </span>
                            )}
                          </button>
                        );
                      })}
                  </div>
                </div>
              </aside>

              {/* Editor content */}
              <div className="note-writing-column" style={{
                flex: 1, display: "flex", flexDirection: "column", overflow: "hidden",
                borderRight: showDetailsPanel ? "1px solid var(--border-default)" : "none",
              }}>
                {/* ANGU Multi-Note Tab Bar */}
                <div style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 4,
                  padding: "6px 10px 0",
                  background: "var(--canvas)",
                  borderBottom: "1px solid var(--line-soft)",
                  minWidth: 0,
                  flexShrink: 0,
                }}>
                  <button
                    type="button"
                    onClick={() => setShowEditorTreeRail(prev => !prev)}
                    title={showEditorTreeRail ? "Ocultar árbol lateral de notas" : "Mostrar árbol lateral de notas"}
                    style={{
                      height: 26,
                      padding: "0 8px",
                      marginBottom: 5,
                      borderRadius: 6,
                      border: "1px solid var(--border-subtle)",
                      background: showEditorTreeRail ? "var(--accent-soft)" : "var(--bg-surface)",
                      color: showEditorTreeRail ? "var(--accent)" : "var(--text-secondary)",
                      fontSize: 11,
                      fontWeight: 600,
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      flexShrink: 0,
                    }}
                  >
                    <FolderIcon size={12} />
                    <span>Explorador</span>
                  </button>

                  <div ref={setNoteTabStrip} className="west-note-tab-strip" role="group" aria-label="Pestañas de notas"
                    style={{ display: 'flex', alignItems: 'center', flex: '1 1 auto', gap: 4, minWidth: 0, overflowX: 'auto', overflowY: 'hidden' }}>
                  {openNoteTabIds
                    .map(id => notes.find(n => n.id === id && !n.deletedAt))
                    .filter((n): n is NonNullable<typeof n> => !!n)
                    .map(tabNote => {
                      const active = tabNote.id === selectedNoteId;
                      return (
                        <div
                          key={tabNote.id}
                          aria-current={active ? 'page' : undefined}
                          onClick={() => handleOpenNote(tabNote.id)}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 6,
                            height: 29,
                            padding: "0 10px",
                            borderRadius: "7px 7px 0 0",
                            border: "1px solid " + (active ? "var(--line)" : "transparent"),
                            borderBottom: active ? "2px solid var(--accent)" : "1px solid transparent",
                            background: active ? "var(--surface-1)" : "transparent",
                            color: active ? "var(--text-primary)" : "var(--text-tertiary)",
                            fontSize: 11.5,
                            fontWeight: active ? 600 : 500,
                            cursor: "pointer",
                            maxWidth: 180,
                            flexShrink: 0,
                          }}
                        >
                          <FileText size={11} style={{ color: active ? "var(--accent)" : "var(--text-tertiary)", flexShrink: 0 }} />
                          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {tabNote.title || "Sin título"}
                          </span>
                          <button
                            type="button"
                            onClick={e => handleCloseNoteTab(tabNote.id, e)}
                            title="Cerrar pestaña"
                            style={{ border: "none", background: "transparent", color: "var(--text-tertiary)", cursor: "pointer", padding: 2, display: "flex", borderRadius: 4 }}
                          >
                            <X size={11} />
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={handleCreateNote}
                    title="Abrir nueva nota en pestaña"
                    aria-label="Abrir nueva nota en pestaña"
                    style={{ width: 24, height: 24, marginBottom: 4, borderRadius: 6, border: "none", background: "transparent", color: "var(--text-tertiary)", cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}
                  >
                    <Plus size={13} />
                  </button>
                </div>

                <div style={{
                  display: "flex", alignItems: "center", justifyContent: "space-between",
                  padding: "8px 16px", borderBottom: "1px solid var(--line-soft)",
                  background: "var(--canvas)",
                }}>
                  <button data-app-action="secondary" data-ui-control="" onClick={() => { flushActiveEditor(); setIsEditing(false); setSelectedNoteId(null); }}
                    style={{
                      background: "none", border: "1px solid var(--border-default)", color: "var(--text-primary)",
                      padding: "6px 12px", borderRadius: 8, display: "flex", alignItems: "center", gap: 6,
                      fontSize: 12, fontWeight: 600, cursor: "pointer",
                    }}
                    className="hover:bg-[var(--bg-hover)]">
                    <ArrowLeft size={14} /> Volver
                  </button>

                {/* Rich formatting Toolbar */}
                <div className="note-toolbar-strip" style={{ padding: 0, flex: 1, minWidth: 0 }}>
                  <NoteEditorToolbar key={`note-toolbar-${selectedNote?.id || 'empty'}`} processImage={compressImageForNote} onFormat={handleFormat}
                    onUndo={() => { const id = editorOwnerRef.current; if (histRef.current.undo()){if(saveTimeoutRef.current)clearTimeout(saveTimeoutRef.current);captureEditorDraft();handleSaveNote(editorRef.current?.innerHTML, id || undefined);} }}
                    onRedo={() => { const id = editorOwnerRef.current; if (histRef.current.redo()){if(saveTimeoutRef.current)clearTimeout(saveTimeoutRef.current);captureEditorDraft();handleSaveNote(editorRef.current?.innerHTML, id || undefined);} }} />
                </div>

                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <span style={{
                      display: "flex", alignItems: "center", gap: 4, fontSize: 11,
                      color: saveStatus === "saved" ? "var(--success)" : "var(--warning)",
                    }}>
                      <Check size={12} />
                      {saveStatus === "saved" ? "Guardado" : "Guardando"}
                    </span>
                    <span style={{ fontSize: 11, color: "var(--text-tertiary)", fontFamily: "var(--font-mono)", fontVariantNumeric: 'tabular-nums' }}>
                      {selectedNote ? getWordCount(selectedNote.content).toLocaleString('es') : 0} palabras
                    </span>
                    
                    <button data-ui-control="" aria-label="Información de la nota" aria-pressed={showDetailsPanel} onClick={() => setShowDetailsPanel(!showDetailsPanel)}
                      style={{
                        background: showDetailsPanel ? "var(--accent-dim)" : "none",
                        border: "1px solid " + (showDetailsPanel ? "var(--accent)" : "var(--border-default)"),
                        color: showDetailsPanel ? "var(--accent)" : "var(--text-secondary)",
                        padding: 6, borderRadius: 8, display: "flex", cursor: "pointer",
                      }}>
                      <Info size={15} />
                    </button>
                  </div>
                </div>

                {/* Hidden file input for attachments (solo web; en Tauri el diálogo nativo sale directo desde la lateral Materiales) */}
                <input ref={fileInputRef} type="file" style={{ display: "none" }} onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    const url = await new Promise<string>((resolve, reject) => {
                      const r = new FileReader();
                      r.onload = () => resolve(r.result as string);
                      r.onerror = () => reject(new Error('read failed'));
                      r.readAsDataURL(file);
                    });
                    addNoteAttachment(url, file.name, file.size);
                  }
                  e.target.value = "";
                }} />

                {/* Hidden file input for custom cover banner from device */}
                <input ref={coverFileInputRef} type="file" accept="image/*" style={{ display: "none" }} onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file || !selectedNote) return;
                  try {
                    const rawUrl = await new Promise<string>((resolve, reject) => {
                      const r = new FileReader();
                      r.onload = () => resolve(r.result as string);
                      r.onerror = () => reject(new Error('read failed'));
                      r.readAsDataURL(file);
                    });
                    const compressed = await compressImageForNote(rawUrl, 1600);
                    updateNote(selectedNote.id, { coverBanner: compressed });
                    setShowCoverPicker(false);
                  } catch {
                    toast.error("No se pudo cargar la portada");
                  }
                }} />

                {/* Write panel — Notion-style centered canvas */}
                <div className="note-writing-sheet" style={{
                  flex: 1, display: "flex", flexDirection: "column", overflow: "auto",
                  padding: "0 0 72px",
                  width: "100%", boxSizing: "border-box",
                }}>
                  {/* Notion Cover Banner (edge-to-edge above page body) */}
                  {selectedNote && selectedNote.coverBanner && (
                    <div
                      className="notes-notion-cover"
                      style={{
                        background: getNotionCoverStyle(selectedNote.coverBanner, selectedNote.coverColor || selectedNote.courseColor),
                        backgroundSize: "cover",
                        backgroundPosition: "center",
                      }}
                    >
                      <div className="notes-notion-cover-actions">
                        <button
                          type="button"
                          onClick={() => { setShowEmojiPicker(false); coverFileInputRef.current?.click(); }}
                          className="notes-notion-cover-btn"
                        >
                          Cambiar portada
                        </button>
                        <button
                          type="button"
                          onClick={() => { updateNote(selectedNote.id, { coverBanner: "" }); }}
                          className="notes-notion-cover-btn"
                        >
                          Quitar
                        </button>
                      </div>
                    </div>
                  )}

                  <div
                    style={{
                      width: "100%", maxWidth: 800, margin: "0 auto", flex: 1, display: "flex", flexDirection: "column",
                      padding: showDetailsPanel ? "24px 32px 0" : "28px 44px 0",
                      boxSizing: "border-box",
                      position: "relative",
                    }}
                    onMouseEnter={() => setPageHeaderHover(true)}
                    onMouseLeave={() => setPageHeaderHover(false)}
                  >
                  {selectedNote && (() => {
                    const noteFolder = folders.find(f => f.id === selectedNote.folderId);
                    const folderColor = selectedNote.coverColor || noteFolder?.color || selectedNote.courseColor || 'var(--accent)';
                    const hasCover = !!selectedNote.coverBanner;
                    return (
                      <div style={{ marginBottom: 14, position: "relative" }}>
                        {/* Overlapping SVG Icon over cover or above title */}
                        {(selectedNote.coverImage || hasCover) && (
                          <div style={{
                            marginTop: hasCover ? -54 : 0,
                            marginBottom: 10,
                            display: "inline-flex",
                            alignItems: "center",
                            position: "relative",
                            zIndex: 4,
                          }}>
                            <button
                              type="button"
                              data-icon-picker-trigger="true"
                              onClick={() => { setShowCoverPicker(false); setShowEmojiPicker(v => !v); }}
                              title="Cambiar icono de página"
                              style={{
                                width: 64, height: 64, borderRadius: 14,
                                border: hasCover ? "3px solid var(--canvas)" : "1px solid var(--line-soft)",
                                background: hasCover ? "var(--surface-1)" : "color-mix(in srgb, var(--surface-1) 75%, transparent)",
                                display: "flex", alignItems: "center", justifyContent: "center",
                                cursor: "pointer",
                                boxShadow: hasCover ? "0 6px 18px rgba(0,0,0,0.22)" : "none",
                                transition: "transform 140ms ease, background 140ms ease",
                              }}
                            >
                              <NoteIconRenderer iconName={selectedNote.coverImage} color={folderColor} size={30} />
                            </button>
                          </div>
                        )}

                        {/* Notion Breadcrumb + Properties */}
                        <div style={{
                          display: "flex", alignItems: "center", justifyContent: "space-between",
                          gap: 8, marginBottom: 10, flexWrap: "wrap",
                        }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--ink-3)", minWidth: 0 }}>
                            <span style={{ fontWeight: 500 }}>Notas</span>
                            <span>/</span>
                            <button
                              type="button"
                              onClick={() => setShowDetailsPanel(true)}
                              title="Cambiar carpeta en propiedades"
                              style={{
                                display: "inline-flex", alignItems: "center", gap: 5,
                                border: "none", background: "transparent", padding: "2px 6px",
                                borderRadius: 5, color: "var(--ink-2)", fontSize: 12, fontWeight: 520,
                                cursor: "pointer",
                              }}
                              className="hover:bg-[var(--bg-hover)]"
                            >
                              <span style={{ width: 7, height: 7, borderRadius: "50%", background: folderColor, flexShrink: 0 }} />
                              <span>{noteFolder?.name || selectedNote.course || "General"}</span>
                            </button>
                            <span>/</span>
                            <span style={{ color: "var(--ink)", fontWeight: 540, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 240 }}>
                              {selectedNote.title || "Sin título"}
                            </span>
                          </div>

                          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                            {(selectedNote.tags || []).slice(0, 3).map(tag => {
                              const tc = mergedTagColors[tag] || DEFAULT_TAG_COLORS[tag] || 'var(--accent)';
                              return (
                                <span key={tag} className="notes-inline-prop-chip" style={{ color: tc, borderColor: `${tc}30`, background: `${tc}10`, height: 22, fontSize: 11 }}>
                                  <Hash size={10} />
                                  {tag}
                                </span>
                              );
                            })}
                            <button
                              type="button"
                              onClick={() => setShowDetailsPanel(v => !v)}
                              style={{
                                display: "inline-flex", alignItems: "center", gap: 5,
                                height: 24, padding: "0 8px", borderRadius: 6,
                                border: "1px solid var(--line-soft)",
                                background: showDetailsPanel ? "var(--accent-dim)" : "transparent",
                                color: showDetailsPanel ? "var(--accent)" : "var(--ink-3)",
                                fontSize: 11.5, fontWeight: 500, cursor: "pointer",
                              }}
                            >
                              <Info size={11.5} />
                              <span>{showDetailsPanel ? "Ocultar panel" : "Propiedades"}</span>
                            </button>
                          </div>
                        </div>

                        {/* Notion Hover Action Strip (Añadir icono / Añadir portada / Destacar) */}
                        <div style={{
                          display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap",
                          minHeight: 24,
                          opacity: pageHeaderHover || showEmojiPicker || selectedNote.isPinned ? 1 : 0.65,
                          transition: "opacity 150ms ease",
                        }}>
                          <button
                            type="button"
                            data-icon-picker-trigger="true"
                            onClick={() => { setShowCoverPicker(false); setShowEmojiPicker(v => !v); }}
                            style={{
                              display: "inline-flex", alignItems: "center", gap: 5,
                              height: 24, padding: "0 8px", borderRadius: 6,
                              border: "none", background: showEmojiPicker ? "var(--surface-2)" : "transparent",
                              color: "var(--ink-3)", fontSize: 11.5, fontWeight: 500, cursor: "pointer",
                            }}
                            className="hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]"
                          >
                            <Sparkles size={12} />
                            <span>{selectedNote.coverImage ? "Cambiar icono" : "Añadir icono"}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setShowEmojiPicker(false);
                              coverFileInputRef.current?.click();
                            }}
                            style={{
                              display: "inline-flex", alignItems: "center", gap: 5,
                              height: 24, padding: "0 8px", borderRadius: 6,
                              border: "none", background: "transparent",
                              color: "var(--ink-3)", fontSize: 11.5, fontWeight: 500, cursor: "pointer",
                            }}
                            className="hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]"
                          >
                            <ImageIcon size={12} />
                            <span>{selectedNote.coverBanner ? "Cambiar portada" : "Añadir portada"}</span>
                          </button>

                          {selectedNote.coverBanner && (
                            <button
                              type="button"
                              onClick={() => updateNote(selectedNote.id, { coverBanner: "" })}
                              style={{
                                display: "inline-flex", alignItems: "center", gap: 4,
                                height: 24, padding: "0 7px", borderRadius: 6,
                                border: "none", background: "transparent",
                                color: "var(--ink-3)", fontSize: 11, fontWeight: 500, cursor: "pointer",
                              }}
                              className="hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]"
                            >
                              <X size={11} />
                              <span>Quitar portada</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => updateNote(selectedNote.id, { isPinned: !selectedNote.isPinned })}
                            aria-pressed={!!selectedNote.isPinned}
                            style={{
                              display: "inline-flex", alignItems: "center", gap: 5,
                              height: 24, padding: "0 8px", borderRadius: 6,
                              border: "none", background: "transparent",
                              color: selectedNote.isPinned ? "#F59E0B" : "var(--ink-3)",
                              fontSize: 11.5, fontWeight: 500, cursor: "pointer",
                            }}
                            className="hover:bg-[var(--bg-hover)]"
                          >
                            <Star size={12} fill={selectedNote.isPinned ? "#F59E0B" : "none"} />
                            <span>{selectedNote.isPinned ? "Destacada" : "Destacar"}</span>
                          </button>
                        </div>

                        {/* Floating Notion SVG Icon & Color Picker Popover (stays open until color picked / outside click) */}
                        {showEmojiPicker && (
                          <div
                            ref={emojiPickerRef}
                            data-icon-picker-popover="true"
                            onClick={e => e.stopPropagation()}
                            style={{
                              position: "absolute", top: hasCover ? 34 : 58, left: 0, zIndex: 40,
                              width: 316, padding: 12, borderRadius: 12,
                              background: "var(--bg-elevated)", border: "1px solid var(--border-default)",
                              boxShadow: "0 16px 40px rgba(0,0,0,0.32)",
                              display: "flex", flexDirection: "column", gap: 10,
                            }}
                          >
                            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                              <span style={{ fontSize: 11.5, fontWeight: 600, color: "var(--ink-2)" }}>Icono y color</span>
                              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                {selectedNote.coverImage && (
                                  <button
                                    type="button"
                                    onClick={() => { updateNote(selectedNote.id, { coverImage: "", pageEmoji: "" }); }}
                                    style={{ border: "none", background: "transparent", color: "var(--ink-3)", fontSize: 11, cursor: "pointer" }}
                                  >
                                    Quitar
                                  </button>
                                )}
                                <button
                                  type="button"
                                  aria-label="Cerrar selector de icono"
                                  onClick={() => setShowEmojiPicker(false)}
                                  style={{ border: "none", background: "transparent", color: "var(--ink-3)", cursor: "pointer", padding: 2, display: "flex", borderRadius: 4 }}
                                >
                                  <X size={13} />
                                </button>
                              </div>
                            </div>
                            <input
                              type="text"
                              value={iconSearch}
                              onChange={e => setIconSearch(e.target.value)}
                              placeholder="Buscar icono..."
                              style={{
                                width: "100%", height: 28, padding: "0 9px", borderRadius: 7,
                                border: "1px solid var(--border-subtle)", background: "var(--bg-surface)",
                                color: "var(--ink)", fontSize: 11.5, outline: "none", boxSizing: "border-box",
                              }}
                            />
                            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                              {SPINE_COLORS.slice(0, 10).map(col => (
                                <button
                                  key={col}
                                  type="button"
                                  aria-label={`Color ${col}`}
                                  onClick={() => updateNote(selectedNote.id, { coverColor: col })}
                                  style={{
                                    width: 19, height: 19, borderRadius: "50%", background: col,
                                    border: folderColor === col ? "2px solid var(--ink)" : "1px solid rgba(255,255,255,0.22)",
                                    cursor: "pointer", padding: 0,
                                    transform: folderColor === col ? "scale(1.12)" : "none",
                                    transition: "transform 120ms ease",
                                  }}
                                />
                              ))}
                            </div>
                            <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 4, maxHeight: 172, overflowY: "auto" }}>
                              {AVAILABLE_ICONS
                                .filter(ic => !iconSearch.trim() || fuzzyMatch(ic.label, iconSearch) || fuzzyMatch(ic.name, iconSearch))
                                .map(ic => {
                                  const Ic = ic.icon;
                                  const isSel = selectedNote.coverImage === ic.name;
                                  return (
                                    <button
                                      key={ic.name}
                                      type="button"
                                      title={ic.label}
                                      onClick={() => { updateNote(selectedNote.id, { coverImage: ic.name, pageEmoji: "" }); }}
                                      style={{
                                        height: 32, borderRadius: 7,
                                        border: isSel ? `1px solid ${folderColor}` : "1px solid transparent",
                                        background: isSel ? "var(--accent-dim)" : "transparent",
                                        cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center",
                                      }}
                                      className="hover:bg-[var(--bg-hover)]"
                                    >
                                      <Ic size={15} color={isSel ? folderColor : undefined} />
                                    </button>
                                  );
                                })}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                  {/* Clean Notion H1 Document Title */}
                  <input
                    ref={titleRef} key={`note-title-${selectedNote?.id || 'empty'}`} data-note-id={selectedNote?.id}
                    type="text" onChange={()=>{captureEditorDraft();setSaveStatus("pending");}}
                    defaultValue={selectedNote?.title || ""}
                    aria-label="Título de la nota" placeholder="Página sin título"
                    style={{
                      fontSize: 36, fontWeight: 700, color: "var(--text-primary)",
                      fontFamily: 'var(--font-heading)',
                      background: "transparent", border: "none", outline: "none",
                      width: "100%", padding: "4px 0 12px",
                      caretColor: "var(--accent)", boxSizing: "border-box",
                      letterSpacing: "-0.03em",
                      margin: "0 0 14px",
                    }}
                    onKeyDown={e => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        editorRef.current?.focus();
                      }
                    }}
                    onBlur={() => handleSaveNote()}
                  />

                  {/* Content editor — centered Notion page experience */}
                  <div
                    ref={editorRef} key={`note-editor-${selectedNote?.id || 'empty'}`} data-note-id={selectedNote?.id}
                    contentEditable onBeforeInput={event=>{if(!(event.nativeEvent as InputEvent).isComposing)histRef.current.capture(true);}} onCompositionStart={()=>histRef.current.capture(true)} role="textbox" aria-label="Contenido de la nota" aria-multiline="true" onInput={handleEditorInput} onCompositionEnd={()=>handleEditorInput()}
                    suppressContentEditableWarning
                    className="notes-editor-area"
                    style={{
                      flex: 1, outline: "none", minHeight: "100%",
                      fontSize: 15, lineHeight: 1.8,
                      color: "var(--text-primary)",
                      fontFamily: 'var(--font-primary)',
                      caretColor: "var(--accent)",
                      width: "100%", boxSizing: "border-box",
                      margin: "0",
                    }}
                    onDoubleClick={(e) => {
                      if(editorRef.current){histRef.current.capture(true);if(editMathSource(e.target,editorRef.current)){e.preventDefault();handleEditorInput();histRef.current.capture(false);return;}}
                      const target = e.target as HTMLElement;
                      // Double-click on IMG: show options (border, size, delete)
                      if (target.tagName === "IMG") {
                        e.preventDefault();
                        setLightboxImage({ src: (target as HTMLImageElement).src, el: target });
                        return;
                      }
                      // Double-click on code block: exit cursor below it
                      const codeBlock = target.closest(".notes-code-block");
                      if (codeBlock && codeBlock.parentElement) {
                        const p = document.createElement("p");
                        p.innerHTML = "<br>";
                        codeBlock.parentElement.insertBefore(p, codeBlock.nextSibling);
                        const range = document.createRange();
                        range.selectNodeContents(p);
                        range.collapse(true);
                        const sel = window.getSelection();
                        if (sel) { sel.removeAllRanges(); sel.addRange(range); }
                        editorRef.current?.focus();
                        setSaveStatus("pending");
                      }
                    }}
                    onClick={(e) => {
                      const target = e.target as HTMLElement;
                      if (target.classList.contains("copy-code-btn")) {
                        const code = decodeURIComponent(target.getAttribute("data-code") || "");
                        if (code) {
                          navigator.clipboard.writeText(code).catch(() => {
                            const ta = document.createElement("textarea");
                            ta.value = code; ta.style.position = "fixed"; ta.style.opacity = "0";
                            document.body.appendChild(ta); ta.select();
                            document.execCommand("copy"); ta.remove();
                          });
                          target.textContent = "¡Copiado!";
                          setTimeout(() => { target.textContent = "Copiar"; }, 2000);
                        }
                        return;
                      }
                      if (target.tagName === "A") {
                        const href = (target as HTMLAnchorElement).getAttribute("href");
                        if (href && (href.startsWith("http://") || href.startsWith("https://"))) {
                          e.preventDefault();
                          setLinkPreviewUrl(href);
                          setLinkPreviewError(false);
                          return;
                        }
                        if (href && isLocalAttHref(href)) {
                          e.preventDefault();
                          openFileSmart(href, (target.textContent || 'adjunto').trim(), {
                            onError: (m) => addNotification(m, 'error'),
                            onMoved: (np) => handleNoteAttMoved(href, np),
                          }).catch(() => addNotification('No se pudo abrir el adjunto', 'error'));
                          return;
                        }
                      }
                      if (target.tagName === "INPUT" && (target as HTMLInputElement).type === "checkbox") {
                        const cb = target as HTMLInputElement;
                        if (cb.checked) {
                          cb.setAttribute("checked", "true");
                        } else {
                          cb.removeAttribute("checked");
                        }
                        handleEditorInput();
                      }
                    }}
                    onKeyDown={handleEditorKeyDown}
                    onPaste={handleEditorPaste}
                    onBlur={() => handleSaveNote()}
                  />
                  </div>
                </div>
              </div>

              {slashMenuPos && (() => {
                const allItems = buildSlashItems();
                const filtered = allItems
                  .map(s => ({
                    ...s,
                    opts: s.opts.filter(o =>
                      fuzzyMatch(o.label, slashFilter) ||
                      fuzzyMatch((o as any).hint || "", slashFilter)
                    ),
                  }))
                  .filter(s => s.opts.length > 0);
                const flatOpts = filtered.flatMap(s => s.opts);
                const activeIdx = flatOpts.length > 0 ? Math.min(slashActiveIdx, flatOpts.length - 1) : 0;
                const menuW = 312;
                const menuMaxH = 380;
                const left = Math.max(12, Math.min(window.innerWidth - menuW - 12, slashMenuPos.x));
                const preferBelow = slashMenuPos.y + menuMaxH <= window.innerHeight - 16;
                const top = preferBelow
                  ? Math.max(12, slashMenuPos.y)
                  : Math.max(12, slashMenuPos.y - Math.min(menuMaxH, 320) - 24);
                let runningIndex = -1;
                return createPortal(
                  <div
                    ref={slashMenuRef}
                    onMouseDown={e => e.stopPropagation()}
                    style={{
                      position: "fixed",
                      left,
                      top,
                      zIndex: 100060,
                      width: menuW,
                      maxHeight: menuMaxH,
                      display: "flex",
                      flexDirection: "column",
                      background: "color-mix(in srgb, var(--bg-elevated) 97%, var(--bg-surface))",
                      backdropFilter: "blur(18px)",
                      border: "1px solid var(--border-strong)",
                      borderRadius: 13,
                      boxShadow: "0 18px 46px rgba(0,0,0,0.34), 0 0 0 1px rgba(255,255,255,0.03)",
                      overflow: "hidden",
                      fontFamily: "var(--font-primary)",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        padding: "8px 10px",
                        borderBottom: "1px solid var(--border-subtle)",
                        background: "color-mix(in srgb, var(--bg-surface) 75%, transparent)",
                      }}
                    >
                      <span
                        style={{
                          width: 20,
                          height: 20,
                          borderRadius: 6,
                          background: "color-mix(in srgb, var(--accent) 14%, transparent)",
                          color: "var(--accent)",
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontSize: 11,
                          fontWeight: 700,
                          fontFamily: "var(--font-mono)",
                          flexShrink: 0,
                        }}
                      >
                        /
                      </span>
                      <input
                        ref={slashFilterInputRef}
                        type="text"
                        placeholder="Filtrar bloques..."
                        value={slashFilter}
                        onChange={e => {
                          setSlashFilter(e.target.value);
                          setSlashActiveIdx(0);
                        }}
                        onKeyDown={e => {
                          if (e.key === "ArrowDown") {
                            e.preventDefault();
                            if (flatOpts.length > 0) setSlashActiveIdx(prev => (prev + 1) % flatOpts.length);
                            e.stopPropagation();
                            return;
                          }
                          if (e.key === "ArrowUp") {
                            e.preventDefault();
                            if (flatOpts.length > 0) setSlashActiveIdx(prev => (prev - 1 + flatOpts.length) % flatOpts.length);
                            e.stopPropagation();
                            return;
                          }
                          if (e.key === "Enter" && flatOpts.length > 0) {
                            e.preventDefault();
                            const picked = flatOpts[activeIdx] || flatOpts[0];
                            handleSlashSelect(picked.cmd, picked.value);
                            setSlashActiveIdx(0);
                            e.stopPropagation();
                            return;
                          }
                          if (e.key === "Escape") {
                            e.preventDefault();
                            setSlashMenuPos(null);
                            setSlashFilter("");
                            setSlashActiveIdx(0);
                            cleanUpSlashText();
                            e.stopPropagation();
                            return;
                          }
                          e.stopPropagation();
                        }}
                        style={{
                          flex: 1,
                          border: "none",
                          background: "transparent",
                          color: "var(--text-primary)",
                          fontSize: 12.5,
                          outline: "none",
                          padding: "2px 0",
                        }}
                      />
                      <button
                        data-ui-control=""
                        type="button"
                        onClick={() => {
                          setSlashMenuPos(null);
                          setSlashFilter("");
                          setSlashActiveIdx(0);
                          cleanUpSlashText();
                        }}
                        title="Cerrar"
                        style={{
                          width: 22,
                          height: 22,
                          borderRadius: 6,
                          border: "none",
                          background: "transparent",
                          color: "var(--text-tertiary)",
                          cursor: "pointer",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                        className="hover:bg-[var(--bg-hover)] hover:text-[var(--text-secondary)]"
                      >
                        <X size={13} />
                      </button>
                    </div>

                    <div style={{ flex: 1, overflowY: "auto", padding: "6px" }}>
                      {filtered.length === 0 ? (
                        <div style={{ padding: "20px 10px", textAlign: "center", color: "var(--text-tertiary)", fontSize: 12 }}>
                          Sin bloques para &ldquo;<span style={{ color: "var(--text-secondary)" }}>{slashFilter}</span>&rdquo;
                        </div>
                      ) : filtered.map(section => (
                        <div key={section.cat} style={{ marginBottom: 6 }}>
                          <div
                            style={{
                              fontSize: 10,
                              fontWeight: 650,
                              color: "var(--text-tertiary)",
                              textTransform: "uppercase",
                              letterSpacing: "0.06em",
                              padding: "5px 8px 4px",
                            }}
                          >
                            {section.cat}
                          </div>
                          {section.opts.map(opt => {
                            runningIndex += 1;
                            const idx = runningIndex;
                            const isActive = idx === activeIdx;
                            return (
                              <button
                                data-ui-control=""
                                type="button"
                                key={opt.label}
                                onMouseEnter={() => setSlashActiveIdx(idx)}
                                onClick={() => {
                                  handleSlashSelect(opt.cmd, opt.value);
                                  setSlashActiveIdx(0);
                                }}
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: 10,
                                  padding: "6px 8px",
                                  width: "100%",
                                  textAlign: "left",
                                  border: "none",
                                  background: isActive ? "var(--bg-hover)" : "transparent",
                                  color: "var(--text-primary)",
                                  cursor: "pointer",
                                  borderRadius: 8,
                                  transition: "background 90ms ease",
                                }}
                              >
                                <span
                                  style={{
                                    width: 30,
                                    height: 30,
                                    borderRadius: 7,
                                    flexShrink: 0,
                                    display: "inline-flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    background: isActive
                                      ? "color-mix(in srgb, var(--accent) 16%, var(--bg-surface))"
                                      : "var(--bg-surface)",
                                    border: `1px solid ${isActive ? "color-mix(in srgb, var(--accent) 36%, var(--border-subtle))" : "var(--border-subtle)"}`,
                                    color: isActive ? "var(--accent)" : "var(--text-secondary)",
                                  }}
                                >
                                  <opt.icon size={14} />
                                </span>
                                <span style={{ minWidth: 0, flex: 1, display: "flex", flexDirection: "column", gap: 1 }}>
                                  <span style={{ fontSize: 12.5, fontWeight: 560, color: "var(--text-primary)", lineHeight: 1.25 }}>
                                    {opt.label}
                                  </span>
                                  {(opt as any).hint && (
                                    <span style={{ fontSize: 11, color: "var(--text-tertiary)", lineHeight: 1.25, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                      {(opt as any).hint}
                                    </span>
                                  )}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      ))}
                    </div>

                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        padding: "5px 10px",
                        borderTop: "1px solid var(--border-subtle)",
                        fontSize: 10.5,
                        color: "var(--text-tertiary)",
                        background: "color-mix(in srgb, var(--bg-surface) 60%, transparent)",
                      }}
                    >
                      <span>↑↓ navegar · Enter insertar</span>
                      <span>Esc cerrar</span>
                    </div>
                  </div>,
                  document.body
                );
              })()}

              {showDetailsPanel&&selectedNote&&<NoteDetailsPanel key={`note-details-${selectedNote.id}`} noteId={selectedNote.id} files={noteLiveAtts}
                onAttach={()=>{if(isTauri())pickAndPersistFile().then(r=>{if(r)addNoteAttachment(r.path,r.name,0);}).catch(()=>addNotification('No se pudo abrir el selector de archivos','error'));else fileInputRef.current?.click();}}
                onOpen={att=>{void openFileSmart(att.dataUrl||'',att.name,{onError:m=>addNotification(m,'error'),onMoved:np=>handleNoteAttMoved(att.dataUrl||'',np)}).catch(()=>addNotification('No se pudo abrir el adjunto','error'));}}
                onRemove={att=>setDeleteAttConfirm({id:att.id,name:att.name})} onLink={handleAddNoteLink}/>}
            </div>
          ) : (
            /* ==================== MAIN CONTENT CARD ==================== */
            <div className="bento-card notes-shell-frame" style={{
              position: "relative",
              display: "flex", flex: 1, minHeight: 0, overflow: "hidden", padding: 0,
              background: "var(--canvas)",
              border: "1px solid var(--line)",
              borderRadius: 12,
              boxShadow: "none",
            }}>
              {/* DOCKED COLLAPSIBLE SIDEBAR (Folders & Tags — no dark overlay) */}
              <div
                className="notes-docked-sidebar"
                data-open={showLibraryDrawer}
                inert={!showLibraryDrawer}
                aria-hidden={!showLibraryDrawer}
              >
                <LibrarySidebar
                  folders={folders}
                  notes={notes}
                  selectedFolderId={selectedFolderId}
                  selectedTag={selectedTag}
                  onSelectFolder={(id) => { setSelectedFolderId(id); }}
                  onSelectTag={(t) => { setSelectedTag(t); }}
                  onNewFolder={() => setShowNewFolderModal(true)}
                  onNewTag={() => setShowNewTagModal(true)}
                  activeSidebarTab={activeSidebarTab}
                  setActiveSidebarTab={setActiveSidebarTab}
                  editFolderId={editFolderId}
                  setEditFolderId={setEditFolderId}
                  editFolderName={editFolderName}
                  setEditFolderName={setEditFolderName}
                  editFolderColor={editFolderColor}
                  setEditFolderColor={setEditFolderColor}
                  tagColorEdit={tagColorEdit}
                  setTagColorEdit={setTagColorEdit}
                  editTagName={editTagName}
                  setEditTagName={setEditTagName}
                  deleteFolderId={deleteFolderId}
                  setDeleteFolderId={setDeleteFolderId}
                  deleteFolderName={deleteFolderName}
                  setDeleteFolderName={setDeleteFolderName}
                  deletedFolderIds={deletedFolderIds}
                  setDeletedFolderIds={setDeletedFolderIds}
                  mergedTagColors={mergedTagColors}
                  onTagColorsChange={(colors) => {
                    setCustomTagColors(colors);
                    try { localStorage.setItem("owa_custom_tag_colors", JSON.stringify(colors)); } catch { /* cuota */ }
                  }}
                  onTagReorder={(tags) => {
                    try { localStorage.setItem("owa_tag_order", JSON.stringify(tags)); } catch { /* cuota */ }
                  }}
                />
              </div>

              {/* CENTER CONTAINER */}
              <div style={{
                flex: 1, minWidth: 0, display: "flex", flexDirection: "column",
                overflow: "hidden", position: "relative",
              }}>
                {/* Top bar: Notion drawer toggle + active collection label (left), search + fav + Nueva nota + icon-only view toggle (right) */}
                <div style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10,
                  flexShrink: 0, padding: "10px 18px",
                  borderBottom: "1px solid var(--line-soft)",
                  background: "var(--canvas)",
                  flexWrap: "wrap",
                }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0, flexWrap: "wrap" }}>
                    <button
                      data-ui-control=""
                      type="button"
                      onClick={() => setShowLibraryDrawer(v => !v)}
                      aria-expanded={showLibraryDrawer}
                      title="Abrir carpetas y etiquetas"
                      style={{
                        height: 30,
                        padding: "0 11px",
                        borderRadius: 7,
                        border: "1px solid " + (showLibraryDrawer ? "var(--line-strong)" : "var(--line)"),
                        background: showLibraryDrawer ? "var(--surface-1)" : "transparent",
                        color: showLibraryDrawer ? "var(--ink)" : "var(--ink-2)",
                        cursor: "pointer",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        fontSize: 12,
                        fontWeight: 540,
                        flexShrink: 0,
                      }}
                    >
                      <PanelLeft size={13.5} />
                      <span>Colección</span>
                    </button>

                    {(activeSidebarTab === 'trash' || selectedFolderId || selectedTag) && (
                      <div style={{
                        display: "inline-flex", alignItems: "center", gap: 7, minWidth: 0,
                        padding: "0 6px 0 4px", height: 30,
                      }}>
                        <span style={{ color: "var(--ink-4)", fontSize: 12 }}>/</span>
                        {activeSidebarTab === 'trash' ? (
                          <span style={{
                            fontSize: 12.5, fontWeight: 600, color: "var(--ink-2)",
                            letterSpacing: "0.06em", whiteSpace: "nowrap",
                          }}>
                            Papelera
                          </span>
                        ) : selectedFolderId && currentFolder ? (
                          <>
                            <span style={{ width: 7, height: 7, borderRadius: "50%", background: currentFolder.color, flexShrink: 0 }} />
                            <span style={{
                              fontSize: 12.5, fontWeight: 600, color: currentFolder.color,
                              letterSpacing: "0.07em", fontFamily: "var(--font-heading)",
                              overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 260,
                            }}>
                              {currentFolder.name}
                            </span>
                            <button
                              data-ui-control=""
                              type="button"
                              onClick={() => { setEditFolderId(currentFolder.id); setEditFolderName(currentFolder.name); setEditFolderColor(currentFolder.color); }}
                              title="Editar carpeta"
                              style={{
                                width: 22, height: 22, borderRadius: 5, border: "none",
                                background: "transparent", color: currentFolder.color,
                                display: "inline-flex", alignItems: "center", justifyContent: "center",
                                cursor: "pointer", opacity: 0.78, padding: 0,
                              }}
                              className="hover:opacity-100"
                            >
                              <Edit3 size={12} />
                            </button>
                            <button
                              type="button"
                              onClick={() => { setSelectedFolderId(null); setActiveSidebarTab('all'); }}
                              title="Ver todas las notas"
                              style={{
                                width: 20, height: 20, borderRadius: 5, border: "none",
                                background: "transparent", color: "var(--ink-3)",
                                display: "inline-flex", alignItems: "center", justifyContent: "center",
                                cursor: "pointer", padding: 0,
                              }}
                            >
                              <X size={12} />
                            </button>
                          </>
                        ) : selectedTag ? (() => {
                          const dotColor = mergedTagColors[selectedTag] || "var(--accent)";
                          return (
                            <>
                              <Hash size={12} style={{ color: dotColor, flexShrink: 0 }} />
                              <span style={{
                                fontSize: 12.5, fontWeight: 600, color: dotColor,
                                letterSpacing: "0.07em", fontFamily: "var(--font-heading)",
                                overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 220,
                              }}>
                                {selectedTag}
                              </span>
                              <button
                                data-ui-control=""
                                type="button"
                                onClick={() => { setTagColorEdit(selectedTag); setEditTagName(selectedTag); }}
                                title="Editar etiqueta"
                                style={{
                                  width: 22, height: 22, borderRadius: 5, border: "none",
                                  background: "transparent", color: dotColor,
                                  display: "inline-flex", alignItems: "center", justifyContent: "center",
                                  cursor: "pointer", opacity: 0.78, padding: 0,
                                }}
                                className="hover:opacity-100"
                              >
                                <Edit3 size={12} />
                              </button>
                              <button
                                type="button"
                                onClick={() => { setSelectedTag(null); setActiveSidebarTab('all'); }}
                                title="Quitar filtro"
                                style={{
                                  width: 20, height: 20, borderRadius: 5, border: "none",
                                  background: "transparent", color: "var(--ink-3)",
                                  display: "inline-flex", alignItems: "center", justifyContent: "center",
                                  cursor: "pointer", padding: 0,
                                }}
                              >
                                <X size={12} />
                              </button>
                            </>
                          );
                        })() : null}
                      </div>
                    )}
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginLeft: "auto" }}>
                    <div style={{ position: "relative", width: 210 }}>
                      <Search size={13} style={{
                        position: "absolute", left: 10, top: "50%",
                        transform: "translateY(-50%)", color: "var(--ink-3)",
                        pointerEvents: "none", zIndex: 1,
                      }} />
                      <input type="text" placeholder="Buscar cuaderno..."
                        value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}
                        className="input-base"
                        style={{
                          width: "100%", height: 30, borderRadius: 7, padding: "0 10px 0 30px", fontSize: 12,
                          background: "var(--surface-1)", border: "1px solid var(--line)",
                        }} />
                    </div>
                    <button data-ui-control="" onClick={() => setActiveSidebarTab(activeSidebarTab === 'favs' ? 'all' : 'favs')}
                      style={{
                        width: 30, height: 30, display: "flex", alignItems: "center", justifyContent: "center",
                        background: activeSidebarTab === 'favs' ? 'rgba(245, 158, 11, 0.12)' : "transparent",
                        border: "1px solid " + (activeSidebarTab === 'favs' ? '#F59E0B' : 'var(--line)'),
                        borderRadius: 7, cursor: "pointer",
                        color: activeSidebarTab === 'favs' ? '#F59E0B' : "var(--ink-2)",
                        transition: "all 140ms " + EASE,
                      }}
                      title={activeSidebarTab === 'favs' ? "Ver todas" : "Ver destacados"}>
                      <Star size={13} fill={activeSidebarTab === 'favs' ? '#F59E0B' : 'none'} />
                    </button>
                    <button data-app-action="primary" data-ui-control="" onClick={handleCreateNote}
                      className="btn-primary"
                      style={{
                        display: "inline-flex", alignItems: "center", gap: 5, height: 30, minHeight: 30, padding: "0 12px",
                        borderRadius: 7, fontSize: 12, fontWeight: 560, cursor: "pointer", whiteSpace: "nowrap",
                      }}>
                      <Plus size={13} /> Nueva nota
                    </button>
                    <div className="note-view-switcher" style={{
                      display: "flex", alignItems: "center",
                      background: "var(--surface-1)",
                      border: "1px solid var(--line)",
                      borderRadius: 7, padding: 2, height: 30,
                      boxSizing: "border-box", gap: 2,
                    }}>
                      <button data-ui-control="" aria-pressed={viewMode==="estante"} onClick={() => setViewMode("estante")}
                        title="Vista de galería"
                        aria-label="Vista de galería"
                        style={{
                          width: 26, height: 24, borderRadius: 5,
                          border: viewMode === "estante" ? "1px solid var(--line-strong)" : "1px solid transparent",
                          background: viewMode === "estante" ? "var(--canvas)" : "transparent",
                          color: viewMode === "estante" ? "var(--ink)" : "var(--ink-3)",
                          cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center",
                          padding: 0, transition: "all 140ms ease",
                        }}>
                        <Library size={13.5} />
                      </button>
                      <button data-ui-control="" aria-pressed={viewMode==="lista"} onClick={() => setViewMode("lista")}
                        title="Vista de tabla"
                        aria-label="Vista de tabla"
                        style={{
                          width: 26, height: 24, borderRadius: 5,
                          border: viewMode === "lista" ? "1px solid var(--line-strong)" : "1px solid transparent",
                          background: viewMode === "lista" ? "var(--canvas)" : "transparent",
                          color: viewMode === "lista" ? "var(--ink)" : "var(--ink-3)",
                          cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center",
                          padding: 0, transition: "all 140ms ease",
                        }}>
                        <AlignJustify size={13.5} />
                      </button>
                    </div>
                  </div>
                </div>

                <div style={{
                  flex: 1, display: "flex", flexDirection: "column", overflow: "hidden",
                  position: "relative",
                }}>
              {/* Trash view */}
              
              {activeSidebarTab === "trash" ? (
                <div style={{ flex: 1, overflow: "auto", padding: "12px 16px", display: "flex", flexDirection: "column", gap: 8 }}>
                  {filteredNotes.length === 0 ? (
                    <div style={{
                      display: "flex", flexDirection: "column", alignItems: "center",
                      justifyContent: "center", flex: 1, gap: 8, color: "var(--text-tertiary)",
                    }}>
                      <Trash2 size={24} style={{ opacity: 0.4 }} />
                      <span style={{ fontSize: 13, fontWeight: 600 }}>Papelera vacía</span>
                      <span style={{ fontSize: 11, opacity: 0.6 }}>Las notas eliminadas aparecerán aquí</span>
                    </div>
                  ) : (
                    <>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 14px", background: "var(--bg-surface)", borderRadius: "var(--radius-md)", border: "1px solid var(--border-default)" }}>
                        <button data-ui-control="" onClick={() => handleSelectAllTrash(filteredNotes.map(n => n.id))}
                          style={{ background: "none", border: "none", cursor: "pointer", padding: 0, display: "flex", color: "var(--text-tertiary)" }}
                          title="Seleccionar todo">
                          <CheckSquare size={14} style={{ opacity: trashSelectedIds.size === filteredNotes.length ? 1 : 0.4 }} />
                        </button>
                        <span style={{ fontSize: 11, color: "var(--text-tertiary)", fontWeight: 500 }}>
                          {trashSelectedIds.size > 0
                            ? `${trashSelectedIds.size} seleccionada${trashSelectedIds.size !== 1 ? "s" : ""}`
                            : `${filteredNotes.length} nota${filteredNotes.length !== 1 ? "s" : ""}`}
                        </span>
                        {trashSelectedIds.size > 0 && (
                          <div style={{ display: "flex", gap: 4, marginLeft: "auto" }}>
                            <button data-app-action="secondary" data-ui-control="" onClick={handleBatchRestore}
                              style={{ background: "none", border: "1px solid var(--border-default)", borderRadius: 6, padding: "3px 8px", cursor: "pointer", color: "var(--success)", fontSize: 11, fontWeight: 600 }}
                              className="hover:bg-[var(--bg-hover)]">
                              Restaurar {trashSelectedIds.size > 1 ? `(${trashSelectedIds.size})` : ""}
                            </button>
                            <button data-app-action="danger" data-ui-control="" onClick={handleBatchDelete}
                              style={{ background: "none", border: "1px solid var(--error)30", borderRadius: 6, padding: "3px 8px", cursor: "pointer", color: "var(--error)", fontSize: 11, fontWeight: 600 }}
                              className="hover:bg-[var(--bg-hover)]">
                              Eliminar {trashSelectedIds.size > 1 ? `(${trashSelectedIds.size})` : ""}
                            </button>
                          </div>
                        )}
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                        {filteredNotes.map(note => {
                          const delTime = note.deletedAt ? formatDeletionTime(note.deletedAt) : "";
                          const isSelected = trashSelectedIds.has(note.id);
                          return (
                            <div key={note.id} style={{
                              display: "flex", alignItems: "center", gap: 8, padding: "8px 12px",
                              background: isSelected ? "var(--accent)08" : "var(--bg-surface)",
                              borderRadius: "var(--radius-md)",
                              border: isSelected ? "1px solid var(--accent)30" : "1px solid var(--border-default)",
                              transition: "all 120ms",
                            }}>
                              <button data-ui-control="" onClick={() => toggleTrashSelect(note.id)}
                                style={{ background: "none", border: "none", cursor: "pointer", padding: 0, display: "flex", flexShrink: 0, color: isSelected ? "var(--accent)" : "var(--text-tertiary)" }}>
                                <CheckSquare size={13} />
                              </button>
                              <div style={{
                                width: 28, height: 28, borderRadius: 6, flexShrink: 0,
                                background: note.courseColor
                                  ? `linear-gradient(135deg, ${note.courseColor}18, transparent)`
                                  : "linear-gradient(135deg, var(--accent)10, transparent)",
                                display: "flex", alignItems: "center", justifyContent: "center",
                                border: `1px solid ${note.courseColor ? note.courseColor + '22' : 'var(--border-soft)'}`,
                              }}>
                                <FileText size={12} style={{ color: note.courseColor || "var(--text-secondary)" }} />
                              </div>
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ fontSize: 12, fontWeight: 600, color: "var(--text-primary)", marginBottom: 1 }}>
                                  {note.course ? `${format(new Date(note.createdAt), 'dd/MM/yy')} — ${note.course}` : (note.title || "Sin título")}
                                </div>
                                <div style={{ fontSize: 11, color: "var(--text-tertiary)" }}>
                                  {delTime}{note.tags?.length ? ` · ${note.tags.slice(0, 2).join(", ")}` : ""}
                                </div>
                              </div>
                              <div style={{ display: "flex", gap: 3, flexShrink: 0 }}>
                                <button data-app-action="secondary" data-ui-control="" onClick={() => handleRestoreNote(note.id)}
                                  style={{
                                    background: "none", border: "1px solid var(--border-default)",
                                    borderRadius: 5, padding: "4px 7px", cursor: "pointer",
                                    color: "var(--success)", fontSize: 11, fontWeight: 600,
                                  }}
                                  className="hover:bg-[var(--bg-hover)]"
                                  title="Restaurar">
                                  Restaurar
                                </button>
                                <button data-ui-control="" onClick={() => handlePermanentDelete(note.id)}
                                  style={{
                                    background: "none", border: "1px solid var(--error)30",
                                    borderRadius: 5, padding: "4px 7px", cursor: "pointer",
                                    color: "var(--error)", fontSize: 11, fontWeight: 600,
                                  }}
                                  className="hover:bg-[var(--bg-hover)]"
                                  title="Eliminar permanentemente">
                                  <Trash2 size={10} />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>
              ) : filteredNotes.length === 0 ? (
                  <div style={{
                    display: "flex", flexDirection: "column", alignItems: "center",
                    justifyContent: "center", flex: 1, gap: 10, padding: "48px 20px",
                    color: "var(--ink-3)", userSelect: "none", textAlign: "center",
                  }}>
                    <div style={{
                      width: 38, height: 38, borderRadius: 10,
                      border: "1px solid var(--line)", background: "var(--surface-1)",
                      display: "flex", alignItems: "center", justifyContent: "center",
                      color: "var(--ink-3)",
                    }}>
                      <FileText size={16} strokeWidth={1.6} />
                    </div>
                    <span style={{ fontSize: 13, fontWeight: 560, color: "var(--ink-2)" }}>Colección vacía</span>
                    <span style={{ fontSize: 12, color: "var(--ink-3)", maxWidth: 260, lineHeight: 1.45 }}>
                      Crea una nota o selecciona otra carpeta para comenzar.
                    </span>
                    <button
                      type="button"
                      data-ui-control=""
                      className="btn-primary"
                      onClick={handleCreateNote}
                      style={{ marginTop: 4, display: "inline-flex", alignItems: "center", gap: 6, height: 30, minHeight: 30, padding: "0 12px", borderRadius: 7, fontSize: 12 }}
                    >
                      <Plus size={13} /> Crear primera nota
                    </button>
                  </div>
                ) : viewMode === "lista" ? (
                  /* Notion Database Table View */
                  <DndContext sensors={noteSensors} collisionDetection={args=>args.pointerCoordinates ? pointerWithin(args) : closestCenter(args)}
                    onDragStart={(e) => {setActiveNoteDragId(e.active.id as string);beginBrainDrag('notes',String(e.active.id));}} onDragCancel={() => {cancelBrainDrag();setActiveNoteDragId(null);}} onDragEnd={handleDragEndNotes}>
                    <SortableContext items={filteredNotes.map(n => n.id)} strategy={verticalListSortingStrategy}>
                    <div className="notes-notion-table-wrap" data-dragging={!!activeNoteDragId} style={{
                      flex: 1, overflow: "auto", padding: "14px 16px 24px",
                    }}>
                      <div className="notes-notion-table" style={{
                        border: "1px solid var(--line)",
                        borderRadius: 12,
                        background: "var(--canvas)",
                        overflow: "hidden",
                      }}>
                        <div className="notes-notion-table-head" style={{
                          display: "grid",
                          gridTemplateColumns: "minmax(220px, 1.8fr) minmax(110px, 0.9fr) minmax(130px, 1.1fr) 76px 96px 32px",
                          alignItems: "center",
                          gap: 12,
                          padding: "9px 14px",
                          background: "var(--surface-1)",
                          borderBottom: "1px solid var(--line)",
                          fontSize: 11,
                          fontWeight: 600,
                          color: "var(--ink-3)",
                          letterSpacing: "0.02em",
                          textTransform: "uppercase",
                        }}>
                          <span>Página</span>
                          <span>Carpeta</span>
                          <span className="notes-notion-col-tags">Etiquetas</span>
                          <span className="notes-notion-col-words" style={{ textAlign: "right" }}>Palabras</span>
                          <span className="notes-notion-col-updated" style={{ textAlign: "right" }}>Editado</span>
                          <span />
                        </div>
                        {filteredNotes.map((note) => (
                          <NoteCard key={note.id} note={note} folderLabel={folders.find(folder=>folder.id===note.folderId)?.name}
                            isSelected={selectedNoteId === note.id}
                            onSelect={() => handleSelectNote(note.id)}
                            onOpen={() => handleOpenNote(note.id)}
                            onContextMenu={(e, br) => handleContextMenu(e, note.id, br)}
                            tagColors={mergedTagColors} />
                        ))}
                      </div>
                    </div>
                    </SortableContext>
                    <DragOverlay dropAnimation={null} modifiers={[snapCenterToCursor]}>
                      {(() => { const n = filteredNotes.find(x => x.id === activeNoteDragId); return n ? <NoteDragGhost note={n} /> : null; })()}
                    </DragOverlay>
                  </DndContext>
                ) : (
                  /* Notion Gallery Grid View */
                  <DndContext sensors={noteSensors} collisionDetection={args=>args.pointerCoordinates ? pointerWithin(args) : closestCenter(args)}
                    onDragStart={(e) => {setActiveNoteDragId(e.active.id as string);beginBrainDrag('notes',String(e.active.id));}} onDragCancel={() => {cancelBrainDrag();setActiveNoteDragId(null);}} onDragEnd={(e) => handleDragEndNotes(e, filteredNotes.map(n => n.id))}>
                    <SortableContext items={filteredNotes.map(n => n.id)} strategy={rectSortingStrategy}>
                      <div className="notes-notion-gallery" data-dragging={!!activeNoteDragId} style={{
                        flex: 1, overflow: "auto", padding: "16px 16px 28px",
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fill, minmax(min(240px, 100%), 1fr))",
                        gridAutoRows: "max-content",
                        gap: 14,
                      }}>
                        {filteredNotes.map((note) => (
                          <BookshelfBook key={note.id} note={note}
                            isSelected={selectedNoteId === note.id}
                            folders={folders}
                            onSelect={() => handleSelectNote(note.id)}
                            onDoubleClick={() => handleOpenNote(note.id)}
                            onContextMenu={(e, br) => handleContextMenu(e, note.id, br)} />
                        ))}
                      </div>
                    </SortableContext>
                    <DragOverlay dropAnimation={null} modifiers={[snapCenterToCursor]}>
                      {(() => { const n = filteredNotes.find(x => x.id === activeNoteDragId); return n ? <BookDragGhost note={n} /> : null; })()}
                    </DragOverlay>
                  </DndContext>
                )}
                </div>
              </div>
            </div>
          )}

      {/* ===== ICON PICKER OVERLAY (from context menu) ===== */}
      {showIconPicker && iconPickerTarget && (
        <div style={{
          position: "fixed", inset: 0, zIndex: 10001,
          display: "flex", alignItems: "center", justifyContent: "center",
          background: "rgba(0,0,0,0.5)",
        }} onClick={() => { setShowIconPicker(false); setIconPickerTarget(null); }}>
          <div onClick={e => e.stopPropagation()}>
            <IconPicker
              currentIcon={notes.find(n => n.id === iconPickerTarget)?.coverImage}
              currentColor={notes.find(n => n.id === iconPickerTarget)?.coverColor}
              noteTitle={notes.find(n => n.id === iconPickerTarget)?.title}
               onSelect={(ico, col) => {
                 if (iconPickerTarget) updateNoteVisual(iconPickerTarget, { coverImage: ico, coverColor: col, pageEmoji: "" });
               }}
              onClose={() => { setShowIconPicker(false); setIconPickerTarget(null); }}
            />
          </div>
        </div>
      )}

      {/* ===== CONTEXT MENU (PORTAL) ===== */}
      {contextMenu && (() => {
        const targetNote = notes.find(n => n.id === contextMenu.noteId);
        if (!targetNote) return null;
        const closeMenu = () => {
          setContextMenu(null);
          setContextMoveOpen(false);
        };
        const menuW = 218;
        const estimatedH = contextMoveOpen ? 390 : 284;
        const clampedX = Math.max(10, Math.min(window.innerWidth - menuW - 10, contextMenu.x));
        const clampedY = Math.max(10, Math.min(window.innerHeight - estimatedH - 10, contextMenu.y));
        const rowStyle: React.CSSProperties = {
          display: "flex",
          alignItems: "center",
          gap: 9,
          width: "100%",
          padding: "7px 10px",
          background: "transparent",
          border: "none",
          borderRadius: 7,
          color: "var(--text-primary)",
          cursor: "pointer",
          fontSize: 12.5,
          fontWeight: 500,
          textAlign: "left",
          transition: "background 120ms ease, color 120ms ease",
        };
        return createPortal(
          <div
            ref={contextMenuRef}
            role="menu"
            onMouseDown={e => e.stopPropagation()}
            onPointerDown={e => e.stopPropagation()}
            onClick={e => e.stopPropagation()}
            style={{
              position: "fixed",
              top: clampedY,
              left: clampedX,
              zIndex: 100070,
              width: menuW,
              background: "color-mix(in srgb, var(--bg-elevated) 98%, var(--bg-surface))",
              backdropFilter: "blur(18px)",
              border: "1px solid var(--border-strong)",
              borderRadius: 11,
              padding: 5,
              boxShadow: "0 16px 40px rgba(0,0,0,0.38), 0 0 0 1px rgba(255,255,255,0.03)",
              fontFamily: "var(--font-primary)",
            }}
          >
            <button
              data-ui-control=""
              type="button"
              role="menuitem"
              style={rowStyle}
              className="hover:bg-[var(--bg-hover)]"
              onClick={() => {
                handleOpenNote(targetNote.id);
                closeMenu();
              }}
            >
              <Edit3 size={13.5} style={{ color: "var(--text-secondary)", flexShrink: 0 }} />
              <span>Editar</span>
            </button>

            <button
              data-ui-control=""
              type="button"
              role="menuitem"
              style={rowStyle}
              className="hover:bg-[var(--bg-hover)]"
              onClick={() => {
                updateNote(targetNote.id, { isPinned: !targetNote.isPinned });
                toast.success(targetNote.isPinned ? "Nota desfijada" : "Nota fijada");
                closeMenu();
              }}
            >
              <Pin size={13.5} style={{ color: targetNote.isPinned ? "#F59E0B" : "var(--text-secondary)", flexShrink: 0 }} />
              <span>{targetNote.isPinned ? "Desfijar" : "Fijar arriba"}</span>
            </button>

            <div style={{ height: 1, background: "var(--border-subtle)", margin: "4px 6px" }} />

            <button
              data-ui-control=""
              type="button"
              role="menuitem"
              style={rowStyle}
              className="hover:bg-[var(--bg-hover)]"
              onClick={() => {
                setIconPickerTarget(targetNote.id);
                setShowIconPicker(true);
                closeMenu();
              }}
            >
              <ImageIcon size={13.5} style={{ color: "var(--text-secondary)", flexShrink: 0 }} />
              <span>Editar icono</span>
            </button>

            <button
              data-ui-control=""
              type="button"
              role="menuitem"
              style={rowStyle}
              className="hover:bg-[var(--bg-hover)]"
              onClick={() => {
                const newId = duplicateNote(targetNote.id);
                if (newId) {
                  setSelectedNoteId(newId);
                  toast.success(targetNote.title ? `Copia de "${targetNote.title}" creada` : "Nota duplicada");
                }
                closeMenu();
              }}
            >
              <Copy size={13.5} style={{ color: "var(--text-secondary)", flexShrink: 0 }} />
              <span>Duplicar</span>
            </button>

            <div style={{ position: "relative" }}>
              <button
                data-ui-control=""
                type="button"
                role="menuitem"
                aria-expanded={contextMoveOpen}
                style={{
                  ...rowStyle,
                  justifyContent: "space-between",
                  background: contextMoveOpen ? "var(--bg-hover)" : "transparent",
                }}
                className="hover:bg-[var(--bg-hover)]"
                onClick={e => {
                  e.stopPropagation();
                  setContextMoveOpen(prev => !prev);
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>
                  <FolderInput size={13.5} style={{ color: "var(--text-secondary)", flexShrink: 0 }} />
                  <span>Mover a…</span>
                </span>
                <ChevronRight
                  size={13}
                  style={{
                    color: "var(--text-tertiary)",
                    transform: contextMoveOpen ? "rotate(90deg)" : "none",
                    transition: "transform 140ms ease",
                  }}
                />
              </button>

              {contextMoveOpen && (
                <div
                  onMouseDown={e => e.stopPropagation()}
                  onClick={e => e.stopPropagation()}
                  style={{
                    maxHeight: 168,
                    overflowY: "auto",
                    margin: "4px 2px 2px",
                    padding: 4,
                    borderRadius: 8,
                    background: "var(--bg-deep)",
                    border: "1px solid var(--border-subtle)",
                    display: "flex",
                    flexDirection: "column",
                    gap: 2,
                  }}
                >
                  <button
                    data-ui-control=""
                    type="button"
                    onClick={() => {
                      updateNote(targetNote.id, { folderId: undefined, course: "" });
                      toast.success("Nota movida fuera de carpetas");
                      closeMenu();
                    }}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      width: "100%",
                      padding: "6px 8px",
                      background: !targetNote.folderId ? "var(--bg-hover)" : "transparent",
                      border: "none",
                      borderRadius: 6,
                      color: !targetNote.folderId ? "var(--text-primary)" : "var(--text-secondary)",
                      fontSize: 12,
                      textAlign: "left",
                      cursor: "pointer",
                    }}
                    className="hover:bg-[var(--bg-hover)]"
                  >
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 7, minWidth: 0 }}>
                      <span style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--text-tertiary)", flexShrink: 0 }} />
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>Sin carpeta</span>
                    </span>
                    {!targetNote.folderId && <Check size={12} style={{ color: "var(--accent)", flexShrink: 0 }} />}
                  </button>
                  {folders.map(f => {
                    const isCurrent = targetNote.folderId === f.id;
                    return (
                      <button
                        data-ui-control=""
                        type="button"
                        key={f.id}
                        onClick={() => {
                          updateNote(targetNote.id, { folderId: f.id, course: f.name, courseColor: f.color });
                          toast.success(`Nota movida a "${f.name}"`);
                          closeMenu();
                        }}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 8,
                          width: "100%",
                          padding: "6px 8px",
                          background: isCurrent ? "var(--bg-hover)" : "transparent",
                          border: "none",
                          borderRadius: 6,
                          color: isCurrent ? "var(--text-primary)" : "var(--text-secondary)",
                          fontSize: 12,
                          textAlign: "left",
                          cursor: "pointer",
                        }}
                        className="hover:bg-[var(--bg-hover)]"
                      >
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 7, minWidth: 0 }}>
                          <span style={{ width: 7, height: 7, borderRadius: "50%", background: f.color || "var(--accent)", flexShrink: 0 }} />
                          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.name}</span>
                        </span>
                        {isCurrent && <Check size={12} style={{ color: "var(--accent)", flexShrink: 0 }} />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div style={{ height: 1, background: "var(--border-subtle)", margin: "4px 6px" }} />

            <button
              data-ui-control=""
              type="button"
              role="menuitem"
              style={rowStyle}
              className="hover:bg-[var(--bg-hover)]"
              onClick={() => {
                handleExportPDF(targetNote.id);
                closeMenu();
              }}
            >
              <Download size={13.5} style={{ color: "var(--text-secondary)", flexShrink: 0 }} />
              <span>Exportar PDF</span>
            </button>

            <div style={{ height: 1, background: "var(--border-subtle)", margin: "4px 6px" }} />

            <button
              data-ui-control=""
              type="button"
              role="menuitem"
              style={{ ...rowStyle, color: "var(--error)" }}
              className="hover:bg-[var(--bg-hover)]"
              onClick={() => {
                setDeleteConfirmNoteId(targetNote.id);
                closeMenu();
              }}
            >
              <Trash2 size={13.5} style={{ flexShrink: 0 }} />
              <span>Eliminar</span>
            </button>
          </div>,
          document.body
        );
      })()}

      {/* ===== ADVANCED CREATOR MODALS ===== */}
      {showNewFolderModal && (
        <NewFolderModal
          onClose={() => setShowNewFolderModal(false)}
          onCreate={handleCreateFolder}
        />
      )}

      {showNewTagModal && (
        <NewTagModal
          onClose={() => setShowNewTagModal(false)}
          onCreate={handleCreateTag}
        />
      )}

      {/* ===== SWITCH NOTE CONFIRMATION ===== */}
      {switchTargetId && (
        <div style={{
          position: "fixed", inset: 0, zIndex: 10001,
          background: "rgba(0,0,0,0.6)", backdropFilter: "blur(4px)",
          display: "flex", alignItems: "center", justifyContent: "center",
        }}>
          <div style={{
            background: "linear-gradient(135deg, var(--bg-surface) 0%, var(--bg-base) 100%)",
            border: "1px solid var(--border-default)",
            borderRadius: "var(--radius-lg)", padding: 24, minWidth: 320, maxWidth: 400,
            boxShadow: "var(--shadow-elevated)",
          }}>
            <h3 style={{ fontSize: 15, fontWeight: 600, color: "var(--text-primary)", margin: "0 0 8px", fontFamily: "var(--font-heading)" }}>
              ¿Cambiar de cuaderno?
            </h3>
            <p style={{ fontSize: 12.5, color: "var(--text-secondary)", margin: 0, lineHeight: 1.5 }}>
              ¿Quieres moverte a editar este cuaderno? Se guardarán los cambios actuales.
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
              <button data-app-action="secondary" data-ui-control="" onClick={() => setSwitchTargetId(null)}
                className="btn-secondary"
                style={{
                  background: "none", border: "1px solid var(--border-default)", borderRadius: 6,
                  padding: "6px 14px", color: "var(--text-secondary)", fontSize: 12, cursor: "pointer",
                }}>Cancelar</button>
              <button data-app-action="primary" data-ui-control="" onClick={() => { handleSaveNote(); handleSelectNote(switchTargetId); setSwitchTargetId(null); }}
                style={{
                  background: "var(--accent)", color: "#fff", border: "none", borderRadius: 6,
                  padding: "6px 14px", fontSize: 12, fontWeight: 600, cursor: "pointer",
                }}>Sí, cambiar</button>
            </div>
          </div>
        </div>
      )}

      {/* ===== DELETE CONFIRM MODAL ===== */}
      {deleteConfirmNoteId && (
        <div style={{
          position: "fixed", inset: 0, zIndex: 10001,
          background: "rgba(0,0,0,0.55)", backdropFilter: "blur(6px)",
          display: "flex", alignItems: "center", justifyContent: "center",
        }} onClick={() => setDeleteConfirmNoteId(null)}>
          <div style={{
            background: "linear-gradient(135deg, var(--bg-surface) 0%, var(--bg-base) 100%)",
            border: "1px solid var(--border-default)",
            borderRadius: 14, padding: 24, minWidth: 300, maxWidth: 380,
            boxShadow: "0 20px 60px rgba(0,0,0,0.3)",
          }} onClick={e => e.stopPropagation()}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
              <AlertTriangle size={18} style={{ color: "#EF4444", flexShrink: 0 }} />
              <h3 style={{ fontSize: 14, fontWeight: 600, color: "var(--text-primary)", margin: 0, fontFamily: 'var(--font-heading)' }}>
                Eliminar nota
              </h3>
            </div>
            <p style={{ fontSize: 12, color: "var(--text-secondary)", margin: 0, lineHeight: 1.5 }}>
              ¿Estás seguro de eliminar esta nota? Se moverá a la papelera.
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
              <button data-app-action="secondary" data-ui-control="" onClick={() => setDeleteConfirmNoteId(null)}
                style={{
                  background: "none", border: "1px solid var(--border-default)", borderRadius: 8,
                  padding: "7px 16px", color: "var(--text-secondary)", fontSize: 11, cursor: "pointer",
                  fontFamily: 'var(--font-primary)', fontWeight: 500,
                }}>Cancelar</button>
              <button data-ui-control="" onClick={handleDeleteNote}
                style={{
                  background: "#EF4444", color: "#fff", border: "none", borderRadius: 8,
                  padding: "7px 16px", fontSize: 11, fontWeight: 600, cursor: "pointer",
                  fontFamily: 'var(--font-primary)',
                }}>Eliminar</button>
            </div>
          </div>
        </div>
      )}

      {/* ===== CONFIRM QUITAR MATERIAL (ventana portaleada encima de todo) ===== */}
      {deleteAttConfirm && createPortal(
        <div style={{
          position: "fixed", inset: 0, zIndex: 99996,
          background: "rgba(0,0,0,0.55)", backdropFilter: "blur(6px)",
          display: "flex", alignItems: "center", justifyContent: "center",
        }} onClick={() => setDeleteAttConfirm(null)}>
          <div style={{
            background: "var(--bg-surface)",
            border: "1px solid var(--border-default)",
            borderRadius: 16, padding: 22, width: 340, maxWidth: "90vw",
            boxShadow: "0 20px 60px rgba(0,0,0,0.35)",
          }} onClick={e => e.stopPropagation()}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
              <div style={{
                width: 38, height: 38, borderRadius: 11, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center",
                background: "rgba(239,68,68,0.14)", border: "1px solid rgba(239,68,68,0.35)",
              }}>
                <Trash2 size={16} style={{ color: "#EF4444" }} />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--text-primary)", margin: 0, fontFamily: 'var(--font-heading)' }}>
                  Quitar material
                </h3>
                <p style={{ fontSize: 11, color: "var(--text-tertiary)", margin: "2px 0 0", fontFamily: "var(--font-mono)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {deleteAttConfirm.name}
                </p>
              </div>
            </div>
            <p style={{ fontSize: 12, color: "var(--text-secondary)", margin: 0, lineHeight: 1.5 }}>
              ¿Eliminar este material de la nota? Se quitará de Materiales. Esta acción no se puede deshacer.
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 18 }}>
              <button data-app-action="secondary" data-ui-control="" onClick={() => setDeleteAttConfirm(null)}
                style={{
                  background: "none", border: "1px solid var(--border-default)", borderRadius: 9,
                  padding: "8px 16px", color: "var(--text-secondary)", fontSize: 11.5, cursor: "pointer",
                  fontFamily: 'var(--font-primary)', fontWeight: 500,
                }}>Cancelar</button>
              <button data-ui-control="" onClick={() => { removeNoteAttachment(deleteAttConfirm.id); setDeleteAttConfirm(null); }}
                style={{
                  background: "#EF4444", color: "#fff", border: "none", borderRadius: 9,
                  padding: "8px 16px", fontSize: 11.5, fontWeight: 600, cursor: "pointer",
                  fontFamily: 'var(--font-primary)', boxShadow: "0 4px 14px rgba(239,68,68,0.35)",
                }}>Sí, eliminar</button>
            </div>
          </div>
        </div>,
        document.body
      )}
      {/* ===== MOVE FOLDER MODAL ===== */}
      {showMoveModal && (
        <div style={{
          position: "fixed", inset: 0, zIndex: 10001,
          background: "rgba(0,0,0,0.55)", backdropFilter: "blur(6px)",
          display: "flex", alignItems: "center", justifyContent: "center",
        }} onClick={() => setShowMoveModal(false)}>
          <div onClick={e => e.stopPropagation()} style={{
            background: "var(--bg-surface)",
            border: "1px solid var(--border-default)",
            borderRadius: 16, padding: "20px 0 0", minWidth: 320, maxWidth: 380,
            boxShadow: "0 20px 60px rgba(0,0,0,0.3)",
            overflow: "hidden",
          }}>
            <div style={{ padding: "0 20px 16px" }}>
              <h3 style={{ fontSize: 15, fontWeight: 600, color: "var(--text-primary)", margin: 0, fontFamily: "var(--font-heading)", letterSpacing: "-0.01em" }}>
                Mover a carpeta
              </h3>
              <p style={{ fontSize: 12, color: "var(--text-tertiary)", margin: "4px 0 0" }}>
                Selecciona el destino para este cuaderno
              </p>
            </div>
            <div style={{ maxHeight: 260, overflow: "auto", padding: "0 8px" }}>
              <button data-ui-control="" onClick={() => { handleMoveToFolder(undefined); setShowMoveModal(false); }}
                style={{
                  display: "flex", alignItems: "center", gap: 10, width: "100%", padding: "9px 12px",
                  background: "transparent", border: "none", borderRadius: 8,
                  color: "var(--text-secondary)", cursor: "pointer", fontSize: 12.5, fontWeight: 500, textAlign: "left",
                  transition: "all 150ms",
                }}
                className="hover:bg-[var(--bg-hover)]">
                <div style={{
                  width: 20, height: 20, borderRadius: 6, display: "flex", alignItems: "center", justifyContent: "center",
                  background: "var(--bg-deep)", border: "1px solid var(--border-subtle)",
                }}>
                  <Layers size={12} style={{ color: "var(--text-tertiary)" }} />
                </div>
                <span>Sin carpeta</span>
              </button>
              <div style={{ height: 1, background: "var(--border-subtle)", margin: "4px 0" }} />
              {folders.map((f) => (
                <button data-ui-control="" key={f.id} onClick={() => { handleMoveToFolder(f.id); setShowMoveModal(false); }}
                  style={{
                    display: "flex", alignItems: "center", gap: 10, width: "100%", padding: "9px 12px",
                    background: "transparent", border: "none", borderRadius: 8,
                    color: "var(--text-secondary)", cursor: "pointer", fontSize: 12.5, fontWeight: 500, textAlign: "left",
                    transition: "all 150ms",
                  }}
                  className="hover:bg-[var(--bg-hover)]">
                  <div style={{
                    width: 20, height: 20, borderRadius: 6, flexShrink: 0,
                    background: f.color + "18", display: "flex", alignItems: "center", justifyContent: "center",
                    border: "1px solid " + f.color + "25",
                  }}>
                    <FolderIcon size={11} style={{ color: f.color }} />
                  </div>
                  <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.name}</span>
                  <span style={{
                    fontSize: 11, color: "var(--text-tertiary)", background: "var(--bg-hover)",
                    padding: "1px 6px", borderRadius: 4, fontWeight: 650,
                  }}>{notes.filter(n => n.folderId === f.id && !n.deletedAt).length}</span>
                </button>
              ))}
            </div>
            <div style={{ padding: "12px 20px", borderTop: "1px solid var(--border-subtle)", display: "flex", justifyContent: "flex-end" }}>
              <button data-app-action="secondary" data-ui-control="" onClick={() => setShowMoveModal(false)}
                style={{
                  background: "var(--accent)", color: "#fff", border: "none", borderRadius: 8,
                  padding: "8px 20px", fontSize: 12.5, fontWeight: 600, cursor: "pointer",
                  transition: "all 150ms",
                }}
                className="hover:opacity-90">Cancelar</button>
            </div>
          </div>
        </div>
      )}

      {/* ===== LINK PASTE CONFIRMATION ===== */}
      {pendingLink && (
        <div style={{
          position: "fixed", inset: 0, zIndex: 10002,
          background: "rgba(0,0,0,0.5)", backdropFilter: "blur(6px)",
          display: "flex", alignItems: "center", justifyContent: "center",
          padding: 24,
        }} onClick={() => setPendingLink(null)}>
          <div onClick={e => e.stopPropagation()} style={{
            background: "var(--bg-surface)",
            border: "1px solid var(--border-default)",
            borderRadius: 14, padding: "20px 24px",
            maxWidth: 440, width: "100%",
            boxShadow: "0 16px 64px rgba(0,0,0,0.3)",
            display: "flex", flexDirection: "column", gap: 12,
          }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Link size={16} style={{ color: "var(--accent)" }} />
              <span style={{ fontSize: 13, fontWeight: 600, color: "var(--text-primary)" }}>Enlace detectado</span>
            </div>
            <div style={{
              padding: "8px 12px", background: "var(--bg-elevated)",
              borderRadius: 8, fontSize: 11.5, color: "var(--accent)",
              wordBreak: "break-all", border: "1px solid var(--border-subtle)",
            }}>{pendingLink}</div>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 4 }}>
              <button data-app-action="danger" data-ui-control="" onClick={() => setPendingLink(null)}
                style={{
                  padding: "6px 14px", borderRadius: 8, border: "1px solid var(--border-default)",
                  background: "transparent", color: "var(--text-secondary)", fontSize: 11.5,
                  cursor: "pointer", fontWeight: 500,
                }}
                className="hover:bg-[var(--bg-hover)]">
                Descartar
              </button>
              <button data-app-action="primary" data-ui-control="" onClick={() => {
                if (editorRef.current) {
                  document.execCommand("insertHTML", false,
                    `<div class="notes-attachment"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg><a href="${pendingLink}" target="_blank">${pendingLink}</a><span class="att-meta">Enlace</span></div>`);
                  setSaveStatus("pending");
                  if (selectedNote) handleSaveNote(editorRef.current?.innerHTML);
                }
                setPendingLink(null);
              }}
                style={{
                  padding: "6px 14px", borderRadius: 8, border: "none",
                  background: "var(--accent)", color: "var(--text-on-accent, #fff)", fontSize: 11.5,
                  cursor: "pointer", fontWeight: 600,
                }}>
                Agregar enlace
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===== LINK WEB PREVIEW ===== */}
      {linkPreviewUrl && (
        <div style={{
          position: "fixed", inset: 0, zIndex: 10002,
          background: "rgba(0,0,0,0.65)", backdropFilter: "blur(8px)",
          display: "flex", alignItems: "center", justifyContent: "center",
          padding: 24,
        }} onClick={() => setLinkPreviewUrl(null)}>
          <div onClick={e => e.stopPropagation()} style={{
            background: "var(--bg-surface)",
            border: "1px solid var(--border-default)",
            borderRadius: 16, width: "90%", maxWidth: 900, height: "85%",
            display: "flex", flexDirection: "column", overflow: "hidden",
            boxShadow: "0 24px 80px rgba(0,0,0,0.4)",
          }}>
            <div style={{
              display: "flex", alignItems: "center", gap: 8,
              padding: "10px 14px", borderBottom: "1px solid var(--border-soft)",
              background: "var(--bg-elevated)", flexShrink: 0,
            }}>
              <Globe size={14} style={{ color: "var(--text-tertiary)", flexShrink: 0 }} />
              <div style={{
                flex: 1, fontSize: 12, color: "var(--text-secondary)",
                overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
              }}>{linkPreviewUrl}</div>
              <a href={linkPreviewUrl} target="_blank" rel="noopener noreferrer"
                style={{
                  fontSize: 11, fontWeight: 600, padding: "4px 10px",
                  border: "1px solid var(--border-default)", borderRadius: 6,
                  color: "var(--accent)", textDecoration: "none", flexShrink: 0,
                }}
                className="hover:bg-[var(--bg-hover)]">
                Abrir
              </a>
              <button data-ui-control="" onClick={() => setLinkPreviewUrl(null)}
                style={{
                  width: 26, height: 26, flexShrink: 0,
                  display: "flex", alignItems: "center", justifyContent: "center",
                  border: "none", background: "transparent",
                  color: "var(--text-tertiary)", cursor: "pointer", borderRadius: 6,
                }}
                className="hover:bg-[var(--bg-hover)]">
                <X size={14} />
              </button>
            </div>
            <div style={{ flex: 1, position: "relative", background: "#fff" }}>
              {linkPreviewError ? (
                <div style={{
                  display: "flex", flexDirection: "column", alignItems: "center",
                  justifyContent: "center", height: "100%", gap: 8,
                  color: "var(--text-tertiary)", padding: 24,
                }}>
                  <Globe size={32} style={{ opacity: 0.3 }} />
                  <span style={{ fontSize: 13, fontWeight: 600 }}>No se puede previsualizar</span>
                  <span style={{ fontSize: 11, textAlign: "center", maxWidth: 400 }}>
                    Este sitio no permite ser incrustado.
                    <br />
                    <a href={linkPreviewUrl} target="_blank" rel="noopener noreferrer"
                      style={{ color: "var(--accent)", fontWeight: 600 }}>Abrir en nueva pestaña</a>
                  </span>
                </div>
              ) : (
                <iframe
                  src={linkPreviewUrl}
                  style={{ width: "100%", height: "100%", border: "none" }}
                  title="Vista previa de enlace"
                  sandbox="allow-scripts allow-same-origin allow-forms"
                  onError={() => setLinkPreviewError(true)}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* ===== IMAGE LIGHTBOX ===== */}
      {lightboxImage && (
        <div style={{
          position: "fixed", inset: 0, zIndex: 10003,
          background: "rgba(0,0,0,0.85)", backdropFilter: "blur(12px)",
          display: "flex", alignItems: "center", justifyContent: "center",
          padding: 24,
        }} onClick={() => setLightboxImage(null)}>
          <div onClick={e => e.stopPropagation()} style={{
            position: "relative", display: "flex", alignItems: "center", justifyContent: "center",
            maxWidth: "90vw", maxHeight: "90vh",
          }}>
            <img src={lightboxImage.src} alt=""
              style={{
                maxWidth: "100%", maxHeight: "85vh", borderRadius: 8,
                boxShadow: "0 8px 40px rgba(0,0,0,0.5)",
                objectFit: "contain",
              }}
            />
            <button data-ui-control="" onClick={() => setLightboxImage(null)}
              style={{
                position: "absolute", top: -12, right: -12, width: 32, height: 32,
                borderRadius: "50%", border: "none", background: "var(--bg-elevated)",
                color: "var(--text-secondary)", cursor: "pointer",
                display: "flex", alignItems: "center", justifyContent: "center",
                boxShadow: "0 2px 12px rgba(0,0,0,0.3)",
              }}>
              <X size={16} />
            </button>
          </div>
        </div>
      )}

      {/* ===== FILE PREVIEW (PDF / Image) ===== */}
      {previewFile && (
        <div style={{
          position: "fixed", inset: 0, zIndex: 10003,
          background: "rgba(0,0,0,0.8)", backdropFilter: "blur(10px)",
          display: "flex", alignItems: "center", justifyContent: "center",
          padding: 24,
        }} onClick={() => setPreviewFile(null)}>
          <div onClick={e => e.stopPropagation()} style={{
            background: "var(--bg-surface)",
            border: "1px solid var(--border-default)",
            borderRadius: 14, width: "90%", maxWidth: 800, height: "85%",
            display: "flex", flexDirection: "column", overflow: "hidden",
            boxShadow: "0 24px 80px rgba(0,0,0,0.4)",
          }}>
            <div style={{
              display: "flex", alignItems: "center", gap: 8,
              padding: "10px 14px", borderBottom: "1px solid var(--border-soft)",
              background: "var(--bg-elevated)", flexShrink: 0,
            }}>
              {previewFile.type === 'pdf' ? (
                <FileText size={14} style={{ color: "#EF4444", flexShrink: 0 }} />
              ) : (
                <Eye size={14} style={{ color: "var(--accent)", flexShrink: 0 }} />
              )}
              <span style={{ flex: 1, fontSize: 12, color: "var(--text-primary)", fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {previewFile.name}
              </span>
              <button data-app-action="secondary" data-ui-control="" onClick={() => {
                void import('../../lib/fileExport').then(({ saveDataUrlWithDialog }) =>
                  saveDataUrlWithDialog(previewFile.url, {
                    defaultName: previewFile.name || 'archivo',
                    title: 'Guardar archivo',
                  })
                );
              }} style={{
                fontSize: 11, fontWeight: 600, padding: "4px 10px",
                border: "1px solid var(--border-default)", borderRadius: 6,
                color: "var(--text-primary)", background: "transparent", cursor: "pointer",
              }} className="hover:bg-[var(--bg-hover)]">
                <Download size={12} /> Descargar
              </button>
              <button data-ui-control="" onClick={() => setPreviewFile(null)}
                style={{
                  width: 26, height: 26, flexShrink: 0,
                  display: "flex", alignItems: "center", justifyContent: "center",
                  border: "none", background: "transparent",
                  color: "var(--text-tertiary)", cursor: "pointer", borderRadius: 6,
                }}
                className="hover:bg-[var(--bg-hover)]">
                <X size={14} />
              </button>
            </div>
            <div style={{ flex: 1, position: "relative", background: "var(--bg-canvas)" }}>
              {previewFile.type === 'pdf' ? (
                <object data={previewFile.url} type="application/pdf" style={{ width: "100%", height: "100%", border: "none" }} aria-label={previewFile.name}>
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: "100%", gap: 12, color: "var(--text-tertiary)" }}>
                    <FileText size={40} style={{ opacity: 0.3 }} />
                    <span>No se puede previsualizar este PDF</span>
                    <a href={previewFile.url} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent)", fontWeight: 600, fontSize: 12 }}>Abrir PDF</a>
                  </div>
                </object>
              ) : (
                <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100%", padding: 16 }}>
                  <img src={previewFile.url} alt={previewFile.name} style={{ maxWidth: "100%", maxHeight: "100%", borderRadius: 6, objectFit: "contain" }} />
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ====== SIDEBAR SUB-COMPONENT ====== */
function SortableFolderRow({ f, children }: { f: NoteFolder; children: (props: { attributes: any; listeners: any; setNodeRef: any; style: any; isDragging: boolean }) => React.ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: f.id });
  const style = { transform: CSS.Translate.toString(transform), transition, zIndex: isDragging ? 10 : 'auto', opacity: isDragging ? 0.4 : 1 };
  return <div ref={setNodeRef} style={style}>{children({ attributes, listeners, setNodeRef: () => {}, style: {}, isDragging })}</div>;
}

function SortableTagRow({ tag, children }: { tag: string; children: (props: { attributes: any; listeners: any; setNodeRef: any; style: any; isDragging: boolean }) => React.ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: tag });
  const style = { transform: CSS.Translate.toString(transform), transition, zIndex: isDragging ? 10 : 'auto', opacity: isDragging ? 0.4 : 1 };
  return <div ref={setNodeRef} style={style}>{children({ attributes, listeners, setNodeRef: () => {}, style: {}, isDragging })}</div>;
}

interface LibrarySidebarProps {
  folders: NoteFolder[];
  notes: Note[];
  selectedFolderId: string | null;
  selectedTag: string | null;
  onSelectFolder: (id: string | null) => void;
  onSelectTag: (tag: string | null) => void;
  onNewFolder: () => void;
  onNewTag: () => void;
  activeSidebarTab: string;
  setActiveSidebarTab: (tab: string) => void;
  editFolderId: string | null;
  setEditFolderId: (id: string | null) => void;
  editFolderName: string;
  setEditFolderName: (name: string) => void;
  editFolderColor: string;
  setEditFolderColor: (color: string) => void;
  tagColorEdit: string | null;
  setTagColorEdit: (tag: string | null) => void;
  editTagName: string;
  setEditTagName: (name: string) => void;
  deleteFolderId: string | null;
  setDeleteFolderId: (id: string | null) => void;
  deleteFolderName: string;
  setDeleteFolderName: (name: string) => void;
  deletedFolderIds: Set<string>;
  setDeletedFolderIds: (set: Set<string> | ((prev: Set<string>) => Set<string>)) => void;
  mergedTagColors: Record<string, string>;
  onTagColorsChange: (colors: Record<string, string>) => void;
  onTagReorder: (tags: string[]) => void;
}

function LibrarySidebar({
  folders, notes, selectedFolderId, selectedTag,
  onSelectFolder, onSelectTag, onNewFolder, onNewTag,
  activeSidebarTab, setActiveSidebarTab,
  editFolderId, setEditFolderId, editFolderName, setEditFolderName, editFolderColor, setEditFolderColor,
  tagColorEdit, setTagColorEdit, editTagName, setEditTagName,
  deleteFolderId, setDeleteFolderId, deleteFolderName, setDeleteFolderName,
  deletedFolderIds, setDeletedFolderIds,
  mergedTagColors,
  onTagColorsChange,
  onTagReorder,
}: LibrarySidebarProps) {
  const panel=usePanelWidth('note-folders',228,176,340);
  const { reorderFolders, deleteNoteFolder, updateNoteFolder, updateNote, addNotification, courses } = useAppSlice(["reorderFolders","deleteNoteFolder","updateNoteFolder","updateNote","addNotification","courses"]);
  const [showTagSection, setShowTagSection] = useState(true);
  const [activeFolderDragId, setActiveFolderDragId] = useState<string | null>(null);
  const [activeTagDragId, setActiveTagDragId] = useState<string | null>(null);
  const [showTagDeleteConfirm, setShowTagDeleteConfirm] = useState(false);
  const [localTagOrder, setLocalTagOrder] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem("owa_tag_order") || "[]"); } catch { return []; }
  });
  const folderSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { delay: 300, tolerance: 8 } }),
    useSensor(KeyboardSensor,{coordinateGetter:sortableKeyboardCoordinates})
  );
  const tagSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { delay: 300, tolerance: 8 } }),
    useSensor(KeyboardSensor,{coordinateGetter:sortableKeyboardCoordinates})
  );
  const handleFolderDragEnd = useCallback((event: any) => {
    const { active, over } = event;
    const ids = folders.map(f => f.id);
    const oldIndex = ids.indexOf(active.id);
    if (oldIndex !== -1) {
      if (over && active.id !== over.id) {
        const newIndex = ids.indexOf(over.id);
        if (newIndex !== -1) reorderFolders(arrayMove([...ids], oldIndex, newIndex));
      }
    }
    setActiveFolderDragId(null);
  }, [folders, reorderFolders]);

  const handleTagDragEnd = useCallback((event: any) => {
    const { active, over } = event;
    const oldIndex = localTagOrder.indexOf(active.id);
    if (oldIndex !== -1) {
      let newOrder: string[];
      if (over && active.id !== over.id) {
        const newIndex = localTagOrder.indexOf(over.id);
        if (newIndex === -1) { setActiveTagDragId(null); return; }
        newOrder = arrayMove([...localTagOrder], oldIndex, newIndex);
      } else {
        setActiveTagDragId(null); return;
      }
      setLocalTagOrder(newOrder);
      try { localStorage.setItem("owa_tag_order", JSON.stringify(newOrder)); } catch { /* cuota */ }
      onTagReorder(newOrder);
    }
    setActiveTagDragId(null);
  }, [localTagOrder, onTagReorder]);

  // Retrieve custom tag colors from LocalStorage (persisted via modal close)
  const tagColors = useMemo(() => {
    try {
      const saved = localStorage.getItem("owa_custom_tag_colors");
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  }, [tagColorEdit, mergedTagColors]);

  const allTags = useMemo(() => {
    const tagSet = new Set<string>();
    notes.forEach((n) => n.tags?.forEach((t) => tagSet.add(t)));
    try {
      const orphan = JSON.parse(localStorage.getItem("owa_created_tags") || "[]");
      orphan.forEach((t: string) => tagSet.add(t));
    } catch {}
    const tags = Array.from(tagSet);
    if (localTagOrder.length > 0) {
      const orderMap = new Map(localTagOrder.map((t, i) => [t, i]));
      tags.sort((a, b) => {
        const ai = orderMap.get(a);
        const bi = orderMap.get(b);
        if (ai !== undefined && bi !== undefined) return ai - bi;
        if (ai !== undefined) return -1;
        if (bi !== undefined) return 1;
        return a.localeCompare(b);
      });
    }
    return tags;
  }, [notes, localTagOrder]);

const trashCount = notes.filter(n => n.deletedAt).length;

  return (
    <div ref={panel.ref} style={{
      width: 228, minWidth: 228, display: "flex", flexDirection: "column",
      padding: "18px 12px 14px 14px", overflow: "hidden",
      borderRight: "1px solid var(--border-subtle)",
      background: "var(--bg-surface)",
      flex: 1, minHeight: 0,
    }} className="owa-nsidebar note-folder-navigation">
      <PanelResizeHandle control={panel} label="Ancho de carpetas de notas"/>
      <style dangerouslySetInnerHTML={{__html: `
        .sidebar-scroll-notas::-webkit-scrollbar { display: none; }
        .sidebar-scroll-notas { scrollbar-width: none; -ms-overflow-style: none; }
        .owa-nsidebar button { transition: background 140ms, color 140ms, border-color 140ms; }
        .owa-nsidebar input[type="text"] { transition: border-color 150ms, box-shadow 150ms; }
      `}} />
      <div className="sidebar-scroll-notas" style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: 12 }}>

        {/* CARPETAS */}
        <div>
          <div style={{
            display: "flex", alignItems: "center", justifyContent: "space-between",
            marginBottom: 8, paddingLeft: 4,
          }}>
            <span style={{
              fontSize: 11, fontWeight: 700, color: "var(--text-tertiary)",
              letterSpacing: "0.1em", textTransform: "uppercase",
            }}>Carpetas</span>
            <button data-ui-control="" onClick={onNewFolder} title="Nueva carpeta"
              style={{
                width: 26, height: 26,
                display: "flex", alignItems: "center", justifyContent: "center",
                background: "transparent", border: "1px solid var(--border-subtle)",
                borderRadius: 6, color: "var(--text-secondary)", cursor: "pointer", padding: 0,
                transition: "all 150ms",
              }}
              className="hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]">
              <Plus size={14} />
            </button>
          </div>

          <DndContext sensors={folderSensors} collisionDetection={args=>args.pointerCoordinates ? pointerWithin(args) : closestCenter(args)} onDragStart={e => setActiveFolderDragId(e.active.id as string)} onDragCancel={()=>setActiveFolderDragId(null)} onDragEnd={handleFolderDragEnd} modifiers={[restrictToParentElement]}>
            <SortableContext items={folders.map(f => f.id)} strategy={verticalListSortingStrategy}>
              <div style={{ display: "flex", flexDirection: "column", gap: 1 }}>
                {folders.filter(f => !deletedFolderIds.has(f.id)).map((f) => {
                  const count = notes.filter((n) => n.folderId === f.id && !n.deletedAt).length;
                  const isSel = selectedFolderId === f.id;
                  return (
                    <SortableFolderRow key={f.id} f={f}>
                      {({ attributes, listeners }) => (
                        <div className="folder-sidebar-item hover:bg-[var(--bg-hover)]" data-selected={isSel} style={{ display: "flex", alignItems: "center", gap: 10, width: "100%",
                          padding: "10px 14px 10px 6px",
                          background: isSel ? "var(--bg-hover)" : "transparent",
                          border: isSel ? "1px solid var(--border-soft)" : "1px solid transparent",
                          borderLeft: isSel ? "2px solid " + f.color : "2px solid transparent",
                          borderRadius: "var(--radius-md)",
                          cursor: "pointer", fontSize: 13.5, fontWeight: 500,
                          textAlign: "left", transition: "all 200ms " + EASE,
                          color: isSel ? f.color : "var(--text-secondary)",
                        }}
                          {...attributes} {...listeners}
                          onClick={() => { setActiveSidebarTab("folder_" + f.id); onSelectFolder(selectedFolderId === f.id ? null : f.id); onSelectTag(null); }}>
                          <div style={{
                            width: 24, height: 24, borderRadius: 6, flexShrink: 0,
                            display: "flex", alignItems: "center", justifyContent: "center",
                            background: isSel
                              ? f.color + "20"
                              : f.color + "0d",
                            border: "1px solid " + f.color + (isSel ? "35" : "15"),
                            boxShadow: isSel ? "0 0 0 1px " + f.color + "30" : "none",
                            transition: "all 200ms " + EASE,
                          }}>
                            <FolderIcon size={12} style={{ color: isSel ? f.color : f.color + "cc" }} />
                          </div>
                          <span style={{
                            flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                            fontWeight: 500, fontSize: 13.5,
                          }}>{f.name}</span>
                          <span style={{
                            flexShrink: 0, fontSize: 11, fontWeight: 480, lineHeight: 1.3,
                            color: "var(--text-tertiary)",
                            background: "var(--bg-hover)",
                            padding: "0px 7px", borderRadius: 5, minWidth: 18, textAlign: "center",
                          }}>{count}</span>
                        </div>
                      )}
                    </SortableFolderRow>
                  );
                })}
              </div>
            </SortableContext>
          </DndContext>
        </div>

        {/* subtle section divider */}
        <div style={{ height: 1, background: "var(--border-subtle)", margin: "0 4px" }} />

        {/* ETIQUETAS */}
        <div>
          <div style={{
            display: "flex", alignItems: "center", justifyContent: "space-between",
            marginBottom: 8, paddingLeft: 4,
          }}>
            <span style={{
              fontSize: 11, fontWeight: 700, color: "var(--text-tertiary)",
              letterSpacing: "0.1em", textTransform: "uppercase",
            }}>Etiquetas</span>
            <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <button data-ui-control="" onClick={() => setShowTagSection(!showTagSection)}
                style={{
                  width: 26, height: 26,
                  display: "flex", alignItems: "center", justifyContent: "center",
                  background: "transparent", border: "1px solid transparent",
                  color: "var(--text-muted)", cursor: "pointer", padding: 0,
                  borderRadius: 6, transition: "all 150ms",
                }}
                className="hover:bg-[var(--bg-hover)] hover:text-[var(--text-secondary)]"
                title={showTagSection ? "Ocultar etiquetas" : "Mostrar etiquetas"}>
                <ChevronDown size={14} style={{
                  transform: showTagSection ? "rotate(0deg)" : "rotate(-90deg)",
                  transition: "transform 250ms " + EASE,
                }} />
              </button>
              <button data-ui-control="" onClick={onNewTag}
                title="Nueva etiqueta"
                style={{
                  width: 26, height: 26,
                  display: "flex", alignItems: "center", justifyContent: "center",
                  background: "transparent", border: "1px solid var(--border-subtle)",
                  borderRadius: 6, color: "var(--text-secondary)", cursor: "pointer", padding: 0,
                  transition: "all 150ms",
                }}
                className="hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]">
                <Plus size={14} />
              </button>
            </div>
          </div>
          <div style={{
            overflow: "hidden", maxHeight: showTagSection ? 10000 : 0,
            transition: "max-height 300ms " + EASE,
          }}>
            {allTags.length > 0 ? (
              <DndContext sensors={tagSensors} collisionDetection={args=>args.pointerCoordinates ? pointerWithin(args) : closestCenter(args)} onDragStart={e => setActiveTagDragId(e.active.id as string)} onDragCancel={()=>setActiveTagDragId(null)} onDragEnd={handleTagDragEnd} modifiers={[restrictToParentElement]}>
                <SortableContext items={allTags} strategy={verticalListSortingStrategy}>
                  <div style={{ display: "flex", flexDirection: "column", gap: 1, marginTop: 2 }}>
                    {allTags.map((tag) => {
                      const count = notes.filter((n) => n.tags?.includes(tag)).length;
                      const dotColor = mergedTagColors[tag] || "var(--accent)";
                      const isSel = selectedTag === tag;
                      return (
                        <SortableTagRow key={tag} tag={tag}>
                          {({ attributes, listeners }) => (
                            <div
                              style={{
                                display: "flex", alignItems: "center", gap: 8, width: "100%",
                                padding: "9px 14px 9px 4px",
                                background: isSel ? "var(--bg-hover)" : "transparent",
                                border: isSel ? "1px solid var(--border-soft)" : "1px solid transparent",
                                borderLeft: isSel ? "2px solid " + dotColor : "2px solid transparent",
                                borderRadius: "var(--radius-md)",
                                cursor: "pointer", fontSize: 13.5, fontWeight: 500,
                                textAlign: "left", transition: "all 200ms " + EASE,
                                color: isSel ? dotColor : "var(--text-secondary)",
                              }}
                              {...attributes} {...listeners}
                              className="hover:bg-[var(--bg-hover)]"
                              onClick={() => { setActiveSidebarTab("tag_" + tag); onSelectTag(selectedTag === tag ? null : tag); onSelectFolder(null); }}>
                              <Hash size={14} style={{ color: dotColor, opacity: isSel ? 1 : 0.6, flexShrink: 0 }} />
                              <span style={{
                                flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                                fontWeight: 500, fontSize: 13.5,
                              }}>
                                {tag}
                              </span>
                              <span style={{
                                flexShrink: 0, fontSize: 11, fontWeight: 480, lineHeight: 1.3,
                                color: "var(--text-tertiary)",
                                background: "var(--bg-hover)",
                                padding: "0px 7px", borderRadius: 5, minWidth: 18, textAlign: "center",
                              }}>{count}</span>
                            </div>
                          )}
                        </SortableTagRow>
                      );
                    })}
                  </div>
                </SortableContext>
              </DndContext>
            ) : null}
          </div>
        </div>
      </div>

      {/* Tag edit modal (rename + color + delete) */}
      {tagColorEdit && (
        <div style={{
          position: "fixed", inset: 0, zIndex: 10002,
          background: "rgba(0,0,0,0.5)", backdropFilter: "blur(4px)",
          display: "flex", alignItems: "center", justifyContent: "center",
        }} onClick={() => setTagColorEdit(null)}>
          <div style={{
            background: "var(--bg-surface)", border: "1px solid var(--border-default)",
            borderRadius: "var(--radius-lg)", padding: 24, minWidth: 320, maxWidth: 380,
            boxShadow: "var(--shadow-elevated)",
          }} onClick={e => e.stopPropagation()}>
            <h3 style={{ fontSize: 14, fontWeight: 600, color: "var(--text-primary)", margin: "0 0 12px", display: "flex", alignItems: "center", gap: 6 }}>
              <Hash size={14} style={{ color: tagColors[tagColorEdit] || DEFAULT_TAG_COLORS[tagColorEdit] || "var(--accent)" }} />
              Editar etiqueta
            </h3>
            {/* Rename */}
            <div style={{ marginBottom: 12 }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: "var(--text-secondary)", textTransform: "uppercase", display: "block", marginBottom: 4 }}>Nombre</span>
              <input type="text" placeholder="Nombre de la etiqueta"
                value={editTagName} onChange={(e) => setEditTagName(e.target.value)}
                autoFocus
                className="input-base"
                style={{ width: "100%", borderRadius: 6, padding: "8px 12px", boxSizing: "border-box" }} />
            </div>
            {/* Color */}
            <div style={{ marginBottom: 12 }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: "var(--text-secondary)", textTransform: "uppercase", display: "block", marginBottom: 6 }}>Color</span>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gap: 6 }}>
                {SPINE_COLORS.map(c => (
                  <button data-ui-control="" key={c} onClick={() => {
                    const colors = { ...tagColors, [tagColorEdit]: c };
                    try { localStorage.setItem("owa_custom_tag_colors", JSON.stringify(colors)); } catch { /* cuota */ }
                    onTagColorsChange(colors);
                  }}
                    style={{
                      width: 28, height: 28, borderRadius: "50%", background: c,
                      border: (tagColors[tagColorEdit] || DEFAULT_TAG_COLORS[tagColorEdit]) === c ? "2px solid #fff" : "none",
                      cursor: "pointer",
                    }} />
                ))}
              </div>
            </div>
            {/* Delete tag option */}
            <button data-ui-control="" onClick={() => setShowTagDeleteConfirm(true)}
              style={{
                display: "flex", alignItems: "center", gap: 8, width: "100%",
                padding: "8px 12px", background: "none", border: "1px solid var(--border-soft)",
                borderRadius: 8, color: "var(--error)", cursor: "pointer",
                fontSize: 12, transition: "all 150ms",
              }}
              className="hover:bg-[var(--error-dim)]">
              <Trash2 size={13} /> Eliminar etiqueta
            </button>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 12 }}>
              <button data-app-action="secondary" data-ui-control="" onClick={() => setTagColorEdit(null)}
                style={{ background: "none", border: "1px solid var(--border-default)", borderRadius: 6, padding: "6px 14px", color: "var(--text-secondary)", fontSize: 12, cursor: "pointer" }}>Cancelar</button>
              <button data-app-action="primary" data-ui-control="" onClick={() => {
                const newName = editTagName.trim();
                const oldName = tagColorEdit;
                if (!newName) return;
                if (newName !== oldName) {
                  // Update all notes that have the old tag
                  notes.filter(n => n.tags?.includes(oldName)).forEach(n => {
                    const newTags = (n.tags || []).map(t => t === oldName ? newName : t);
                    updateNote(n.id, { tags: newTags });
                  });
                  // Migrate color to new name
                  const colors = { ...tagColors };
                  if (colors[oldName]) {
                    colors[newName] = colors[oldName];
                    delete colors[oldName];
                  }
                  try { localStorage.setItem("owa_custom_tag_colors", JSON.stringify(colors)); } catch { /* cuota */ }
                  onTagColorsChange(colors);
                  // Migrate created tags list
                  try {
                    const created = JSON.parse(localStorage.getItem("owa_created_tags") || "[]");
                    const newCreated = created.map((t: string) => t === oldName ? newName : t);
                    try { localStorage.setItem("owa_created_tags", JSON.stringify(newCreated)); } catch { /* cuota */ }
                  } catch {}
                  // Migrate tag order
                  try {
                    const order = JSON.parse(localStorage.getItem("owa_tag_order") || "[]");
                    const newOrder = order.map((t: string) => t === oldName ? newName : t);
                    try { localStorage.setItem("owa_tag_order", JSON.stringify(newOrder)); } catch { /* cuota */ }
                  } catch {}
                  // If the renamed tag was selected, update selection
                  if (selectedTag === oldName) {
                    onSelectTag(newName);
                  }
                  addNotification(`Etiqueta renombrada a "${newName}"`, 'success');
                } else {
                  addNotification("Color actualizado", 'success');
                }
                setTagColorEdit(null);
              }}
                style={{
                  background: "var(--accent)", color: "#fff", border: "none", borderRadius: 6,
                  padding: "6px 14px", fontSize: 12, fontWeight: 600, cursor: "pointer",
                }}>Guardar</button>
            </div>
          </div>
        </div>
      )}

      {/* Tag delete confirmation */}
      {showTagDeleteConfirm && tagColorEdit && (
        <div style={{
          position: "fixed", inset: 0, zIndex: 10003,
          background: "rgba(0,0,0,0.6)", backdropFilter: "blur(4px)",
          display: "flex", alignItems: "center", justifyContent: "center",
        }} onClick={() => setShowTagDeleteConfirm(false)}>
          <div style={{
            background: "var(--bg-surface)", border: "1px solid var(--border-default)",
            borderRadius: "var(--radius-lg)", padding: 24, minWidth: 320, maxWidth: 380,
            boxShadow: "var(--shadow-elevated)",
          }} onClick={e => e.stopPropagation()}>
            <h3 style={{ fontSize: 14, fontWeight: 600, color: "var(--error)", margin: "0 0 8px" }}>
              Eliminar etiqueta
            </h3>
            <p style={{ fontSize: 12.5, color: "var(--text-secondary)", margin: 0, lineHeight: 1.5 }}>
              ¿Eliminar la etiqueta <strong>{tagColorEdit}</strong> de todas las notas?
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
              <button data-app-action="secondary" data-ui-control="" onClick={() => setShowTagDeleteConfirm(false)}
                style={{ background: "none", border: "1px solid var(--border-default)", borderRadius: 6, padding: "6px 14px", color: "var(--text-secondary)", fontSize: 12, cursor: "pointer" }}>Cancelar</button>
              <button data-ui-control="" onClick={() => {
                notes.filter(n => n.tags?.includes(tagColorEdit)).forEach(n => {
                  updateNote(n.id, { tags: (n.tags || []).filter(t => t !== tagColorEdit) });
                });
                const created = JSON.parse(localStorage.getItem("owa_created_tags") || "[]");
                try { localStorage.setItem("owa_created_tags", JSON.stringify(created.filter((t: string) => t !== tagColorEdit))); } catch { /* cuota */ }
                const order = JSON.parse(localStorage.getItem("owa_tag_order") || "[]");
                localStorage.setItem("owa_tag_order", JSON.stringify(order.filter((t: string) => t !== tagColorEdit)));
                const colors = JSON.parse(localStorage.getItem("owa_custom_tag_colors") || "{}");
                delete colors[tagColorEdit];
                try { localStorage.setItem("owa_custom_tag_colors", JSON.stringify(colors)); } catch { /* cuota */ }
                onTagColorsChange(colors);
                if (selectedTag === tagColorEdit) onSelectTag(null);
                setShowTagDeleteConfirm(false);
                setTagColorEdit(null);
                addNotification(`Etiqueta "${tagColorEdit}" eliminada`, 'info');
              }}
                style={{ background: "var(--error)", color: "#fff", border: "none", borderRadius: 6, padding: "6px 14px", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>Eliminar</button>
            </div>
          </div>
        </div>
      )}

      {/* Folder edit modal */}
      {editFolderId && (() => {
        const f = folders.find(x => x.id === editFolderId);
        if (!f) return null;
        const isFromCourse = courses.some(c => c.id === f.courseId);
        return (
          <div style={{
            position: "fixed", inset: 0, zIndex: 10002,
            background: "rgba(0,0,0,0.6)", backdropFilter: "blur(4px)",
            display: "flex", alignItems: "center", justifyContent: "center",
          }}>
            <div style={{
              background: "linear-gradient(135deg, var(--bg-surface) 0%, var(--bg-base) 100%)",
              border: "1px solid var(--border-default)",
              borderRadius: "var(--radius-lg)", padding: 24, minWidth: 320, maxWidth: 400,
              boxShadow: "var(--shadow-elevated)", display: "flex", flexDirection: "column", gap: 14,
            }}>
              <h3 style={{ fontSize: 15, fontWeight: 600, color: "var(--text-primary)", margin: 0, fontFamily: "var(--font-heading)" }}>
                Editar carpeta
              </h3>
              <input type="text" placeholder="Nombre de la carpeta"
                value={editFolderName} onChange={(e) => setEditFolderName(e.target.value)}
                autoFocus
                className="input-base"
                style={{ width: "100%", borderRadius: 6, padding: "8px 12px", boxSizing: "border-box" }} />
              <div>
                <span style={{ fontSize: 11, fontWeight: 700, color: "var(--text-secondary)", textTransform: "uppercase" }}>Color</span>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gap: 6, marginTop: 8 }}>
                  {SPINE_COLORS.map(c => (
                    <button data-ui-control="" key={c} onClick={() => setEditFolderColor(c)}
                      style={{
                        width: 22, height: 22, borderRadius: "50%", background: c,
                        border: editFolderColor === c ? "2px solid #fff" : "none",
                        cursor: "pointer", transform: editFolderColor === c ? "scale(1.1)" : "none",
                      }} />
                  ))}
                </div>
              </div>
              {/* Delete button inside edit modal */}
              {f.id !== "default" && (
                <button data-ui-control="" onClick={() => { setEditFolderId(null); setDeleteFolderId(f.id); setDeleteFolderName(f.name); }}
                  style={{
                    display: "flex", alignItems: "center", gap: 8, width: "100%",
                    padding: "8px 12px", background: "none", border: "1px solid var(--border-soft)",
                    borderRadius: 8, color: "var(--error)", cursor: "pointer",
                    fontSize: 12, fontWeight: 500, textAlign: "left", transition: "all 150ms",
                    marginTop: 4,
                  }}
                  className="hover:bg-[var(--error-dim)]">
                  <Trash2 size={13} /> Eliminar carpeta
                </button>
              )}
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
                <button data-app-action="secondary" data-ui-control="" onClick={() => setEditFolderId(null)}
                  style={{ background: "none", border: "1px solid var(--border-default)", borderRadius: 6, padding: "6px 14px", color: "var(--text-secondary)", fontSize: 12, cursor: "pointer" }}>Cancelar</button>
                <button data-ui-control="" onClick={() => {
                  if (editFolderName.trim()) {
                    updateNoteFolder(editFolderId, { name: editFolderName.trim(), color: editFolderColor });
                    setEditFolderId(null);
                    addNotification("Carpeta actualizada", 'success');
                  }
                }}
                  style={{ background: editFolderColor, color: "#fff", border: "none", borderRadius: 6, padding: "6px 14px", fontSize: 12, fontWeight: 600, cursor: "pointer", boxShadow: "0 2px 6px " + editFolderColor + "33" }}>Guardar</button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Folder delete confirmation */}
      {deleteFolderId && (() => {
        const f = folders.find(x => x.id === deleteFolderId);
        if (!f) return null;
        const isFromCourse = courses.some(c => c.id === f.courseId);
        const noteCount = notes.filter(n => n.folderId === f.id).length;
        return (
          <div style={{
            position: "fixed", inset: 0, zIndex: 10002,
            background: "rgba(0,0,0,0.6)", backdropFilter: "blur(4px)",
            display: "flex", alignItems: "center", justifyContent: "center",
          }} onClick={() => setDeleteFolderId(null)}>
            <div style={{
              background: "linear-gradient(135deg, var(--bg-surface) 0%, var(--bg-base) 100%)",
              border: "1px solid var(--border-default)",
              borderRadius: "var(--radius-lg)", padding: 24, minWidth: 340, maxWidth: 420,
              boxShadow: "var(--shadow-elevated)",
            }} onClick={e => e.stopPropagation()}>
              <h3 style={{ fontSize: 15, fontWeight: 600, color: "var(--error)", margin: "0 0 8px", fontFamily: "var(--font-heading)" }}>
                Eliminar carpeta
              </h3>
              {isFromCourse && (
                <p style={{ fontSize: 12, color: "var(--warning)", margin: "0 0 8px", lineHeight: 1.5, background: "var(--warning-dim)", padding: "8px 10px", borderRadius: 6 }}>
                  Esta carpeta pertenece al curso <strong>{f.name}</strong>. La carpeta se ocultará y podrás restaurarla desde la papelera.
                </p>
              )}
              <p style={{ fontSize: 12.5, color: "var(--text-secondary)", margin: 0, lineHeight: 1.5 }}>
                {isFromCourse
                  ? <>Se moverán las notas a la papelera y la carpeta quedará oculta. Podrás restaurarla después.</>
                  : <>¿Eliminar la carpeta <strong>{f.name}</strong>? Las notas se moverán a la papelera.</>
                }
              </p>
              {noteCount > 0 && (
                <p style={{ fontSize: 12, color: "var(--text-muted)", margin: "8px 0", lineHeight: 1.5 }}>
                  {noteCount} nota{noteCount !== 1 ? 's' : ''} será{noteCount === 1 ? '' : 'n'} movida{noteCount === 1 ? '' : 's'} a la papelera.
                </p>
              )}
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
                <button data-app-action="secondary" data-ui-control="" onClick={() => setDeleteFolderId(null)}
                  style={{ background: "none", border: "1px solid var(--border-default)", borderRadius: 6, padding: "6px 14px", color: "var(--text-secondary)", fontSize: 12, cursor: "pointer" }}>Cancelar</button>
                <button data-ui-control="" onClick={() => {
                  notes.filter(n => n.folderId === deleteFolderId).forEach(n => {
                    updateNote(n.id, { folderId: undefined, deletedAt: new Date().toISOString() });
                  });
                  if (isFromCourse) {
                    setDeletedFolderIds(prev => new Set([...prev, deleteFolderId!]));
                    addNotification(`Carpeta "${deleteFolderName}" ocultada. Puedes restaurarla desde la papelera.`, 'info');
                  } else {
                    deleteNoteFolder(deleteFolderId!);
                    addNotification(`Carpeta "${deleteFolderName}" eliminada.`, 'info');
                  }
                  setDeleteFolderId(null);
                }}
                  style={{
                    background: "var(--error)", color: "#fff", border: "none", borderRadius: 6,
                    padding: "6px 14px", fontSize: 12, fontWeight: 600, cursor: "pointer",
                  }}>Eliminar</button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Papelera — pinned at bottom */}
      <div style={{ flexShrink: 0 }}>
        <div style={{ height: 1, background: "var(--border-subtle)", marginBottom: 6, marginLeft: 4, marginRight: 4 }} />
        {(() => {
          const isSel = activeSidebarTab === "trash";
          return (
            <button data-ui-control="" onClick={() => {
              if (isSel) { setActiveSidebarTab("all"); } else { setActiveSidebarTab("trash"); }
              onSelectFolder(null); onSelectTag(null);
            }}
              style={{
                display: "flex", alignItems: "center", gap: 10, width: "100%",
                padding: "7px 10px",
                background: isSel ? "var(--accent-dim)" : "transparent",
                border: "1px solid " + (isSel ? "var(--accent-soft)" : "transparent"),
                borderRadius: "var(--radius-md)",
                color: isSel ? "var(--accent)" : "var(--text-secondary)",
                cursor: "pointer", fontSize: 12, fontWeight: 500,
                textAlign: "left", transition: "all 180ms " + EASE,
              }}
              className="hover:bg-[var(--bg-hover)]">
              <Trash2 size={13} style={{ color: isSel ? "var(--accent)" : "var(--text-tertiary)" }} />
              <span>Papelera</span>
              <span style={{
                marginLeft: "auto", fontSize: 11,
                color: isSel ? "#fff" : "var(--text-tertiary)",
                background: isSel ? "var(--accent)" : "var(--bg-hover)",
                padding: "1px 6px", borderRadius: 4, fontWeight: 650,
              }}>{trashCount}</span>
            </button>
          );
        })()}
        {/* Restore hidden course folders */}
        {deletedFolderIds.size > 0 && (
          <div style={{ marginTop: 6, padding: "4px 4px", background: "var(--warning-dim)", borderRadius: 6, border: "1px solid var(--border-soft)" }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: "var(--warning)", textTransform: "uppercase", display: "block", marginBottom: 4, paddingLeft: 4 }}>
              Carpetas ocultas
            </span>
            {Array.from(deletedFolderIds).map(id => {
              const df = folders.find(x => x.id === id);
              if (!df) return null;
              return (
                <div key={id} style={{ display: "flex", alignItems: "center", gap: 6, padding: "4px 4px", borderRadius: 4 }}>
                  <FolderIcon size={10} style={{ color: df.color, flexShrink: 0 }} />
                  <span style={{ flex: 1, fontSize: 11, color: "var(--text-secondary)", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{df.name}</span>
                  <button data-app-action="primary" data-ui-control="" onClick={() => {
                    setDeletedFolderIds(prev => { const next = new Set(prev); next.delete(id); return next; });
                    addNotification(`Carpeta "${df.name}" restaurada.`, 'success');
                  }}
                    style={{
                      background: "var(--accent)", color: "#fff", border: "none", borderRadius: 4,
                      padding: "2px 8px", fontSize: 11, fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap",
                    }}>Restaurar</button>
                </div>
              );
            })}
          </div>
        )}
      </div>

    </div>
  );
}
