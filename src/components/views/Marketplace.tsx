import React, { useState, useMemo, lazy, Suspense, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Blocks, Search, Check, Plus, RotateCcw,
  Home, Clock, ListTodo, NotebookPen, Layers, Calendar, CalendarClock, Music, Bot,
  GitFork, PenTool, Presentation, Calculator, Sigma, ArrowLeftRight, Quote, Zap,
  FileEdit, Headphones, GraduationCap, ExternalLink, Copy, Play, Pause,
  Plug, Activity, BarChart3, Trash2, SlidersHorizontal, X, ShieldCheck,
  AudioLines, Mic, CircleDot, Captions, Globe, BookOpen, AlertTriangle, Undo2
} from 'lucide-react';
import {
  usePluginsStore,
  pluginsStore,
  PERMISSION_LABELS,
  type WorkspacePluginDef,
} from '../../lib/pluginsStore';
import { useAppSlice } from '../../store/AppContext';
import { useWestOwnerAccess } from '../../lib/westAccount';
import type { WorkspaceView } from '../../lib/desktopWorkspace';
import ErrorBoundary from '../ErrorBoundary';
import WestSelect from '../ui/WestSelect';
import toast from 'react-hot-toast';

const WestOwnerPlugin = lazy(() => import('../ui/WestOwnerPanel'));

const FrameSmartSchedulePlugin = lazy(() =>
  import('../ui/FrameEcosystemPlugins').then(m => ({ default: m.FrameSmartSchedulePlugin }))
);
const FrameWireConnectionsPlugin = lazy(() =>
  import('../ui/FrameEcosystemPlugins').then(m => ({ default: m.FrameWireConnectionsPlugin }))
);
const FrameMetricsAndReportsPlugin = lazy(() =>
  import('../ui/FrameEcosystemPlugins').then(m => ({ default: m.FrameMetricsAndReportsPlugin }))
);
const FrameHabitRingsPlugin = lazy(() =>
  import('../ui/FrameEcosystemPlugins').then(m => ({ default: m.FrameHabitRingsPlugin }))
);
const FrameVoiceRecorderPlugin = lazy(() =>
  import('../ui/FrameEcosystemPlugins').then(m => ({ default: m.FrameVoiceRecorderPlugin }))
);
const FrameLyricsSyncPlugin = lazy(() =>
  import('../ui/FrameEcosystemPlugins').then(m => ({ default: m.FrameLyricsSyncPlugin }))
);
const FrameDigitalEcosystemPlugin = lazy(() =>
  import('../ui/FrameEcosystemPlugins').then(m => ({ default: m.FrameDigitalEcosystemPlugin }))
);
const FrameLibraryResourcesPlugin = lazy(() =>
  import('../ui/FrameEcosystemPlugins').then(m => ({ default: m.FrameLibraryResourcesPlugin }))
);

const ICON_MAP: Record<WorkspacePluginDef['iconName'], React.ComponentType<any>> = {
  Home,
  Clock,
  ListTodo,
  NotebookPen,
  Layers,
  Calendar,
  CalendarClock,
  Music,
  Bot,
  GitFork,
  PenTool,
  Presentation,
  Calculator,
  Sigma,
  ArrowLeftRight,
  Quote,
  Zap,
  FileEdit,
  Headphones,
  GraduationCap,
  Plug,
  Activity,
  AudioLines,
  Mic,
  CircleDot,
  Captions,
  Globe,
  BookOpen,
  BarChart3,
};

function formatRemainingGrace(expiresAt: number, now: number): string {
  const diffMs = Math.max(0, expiresAt - now);
  const totalHours = Math.ceil(diffMs / (60 * 60 * 1000));
  if (totalHours >= 24) {
    const days = Math.floor(totalHours / 24);
    const hours = totalHours % 24;
    return hours > 0 ? `${days} d ${hours} h` : `${days} días`;
  }
  return `${Math.max(1, totalHours)} h`;
}

interface MarketplaceProps {
  onNavigateView?: (view: WorkspaceView) => void;
}

export default function Marketplace({ onNavigateView }: MarketplaceProps) {
  const {
    catalog,
    activeSubToolId,
    configs,
    pendingRemovals,
    isInstalled,
    installPlugin,
    removePlugin,
    cancelPendingRemoval,
    sweepExpiredRemovals,
    setActiveSubTool,
    setPluginConfig,
    resetPluginConfig,
  } = usePluginsStore();
  const isOwner = useWestOwnerAccess();
  const { addNote } = useAppSlice(['addNote']);

  // Zero React #185: use module-level pluginsStore methods so this effect mounts once
  useEffect(() => {
    sweepExpiredRemovals();
    const onSwitch = (ev: Event) => {
      const id = (ev as CustomEvent<{ id: string | null }>).detail?.id ?? null;
      if (!id) {
        pluginsStore.setActiveSubTool(null);
      } else if (pluginsStore.isInstalled(id)) {
        pluginsStore.setActiveSubTool(id);
      }
    };
    window.addEventListener('west:open-plugin-tool', onSwitch);
    return () => window.removeEventListener('west:open-plugin-tool', onSwitch);
  }, [sweepExpiredRemovals]);

  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState<'explorar' | 'agregados'>('explorar');
  const [configPluginId, setConfigPluginId] = useState<string | null>(null);
  const [confirmInstallId, setConfirmInstallId] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());

  useEffect(() => {
    const hasPending = Object.keys(pendingRemovals).length > 0;
    if (!hasPending) return;
    const t = window.setInterval(() => {
      setNowTick(Date.now());
      sweepExpiredRemovals();
    }, 60_000);
    return () => window.clearInterval(t);
  }, [pendingRemovals, sweepExpiredRemovals]);

  const calcCfg = configs.plugin_calculadora || {};
  const convCfg = configs.plugin_conversor || {};
  const citesCfg = configs.plugin_citas || {};
  const rsvpCfg = configs.plugin_rsvp || {};
  const borradorCfg = configs.plugin_borrador || {};
  const promedioCfg = configs.plugin_promedio || {};

  // Interactive Sub-Tool states
  const [calcExpr, setCalcExpr] = useState('');
  const [calcResult, setCalcResult] = useState<string>('0');
  const [scratchText, setScratchText] = useState<string>(() => {
    try { return localStorage.getItem('west_scratchpad_v1') || localStorage.getItem('west_angu_scratchpad') || ''; } catch { return ''; }
  });
  const [citeAuthor, setCiteAuthor] = useState('García, M.');
  const [citeYear, setCiteYear] = useState('2026');
  const [citeTitle, setCiteTitle] = useState('Sistemas Cognitivos y Síntesis Visual');
  const [citeSource, setCiteSource] = useState('Editorial Académica');
  const [citeFormat, setCiteFormat] = useState<'APA' | 'IEEE' | 'MLA'>(() => (citesCfg.defaultFormat as 'APA' | 'IEEE' | 'MLA') || 'APA');

  // Unit converter state
  const [unitKind, setUnitKind] = useState<'length' | 'mass' | 'temp'>(() => (convCfg.defaultKind as 'length' | 'mass' | 'temp') || 'length');
  const [unitVal, setUnitVal] = useState<string>('1');

  // RSVP Speed reader state
  const [rsvpText, setRsvpText] = useState(
    'La lectura rápida mediante presentación visual serial (RSVP) elimina los movimientos sacádicos oculares y permite concentrar la atención en el punto óptimo de reconocimiento de cada palabra.'
  );
  const [rsvpWpm, setRsvpWpm] = useState<number>(() => Number(rsvpCfg.defaultWpm) || 320);
  const [rsvpIndex, setRsvpIndex] = useState(0);
  const [rsvpPlaying, setRsvpPlaying] = useState(false);

  // GPA Simulator state
  const [gpaRows, setGpaRows] = useState([
    { name: 'Parcial 1', weight: 30, grade: 16 },
    { name: 'Laboratorios', weight: 30, grade: 18 },
    { name: 'Examen Final', weight: 40, grade: 15 },
  ]);

  useEffect(() => {
    if (!rsvpPlaying) return;
    const words = rsvpText.trim().split(/\s+/).filter(Boolean);
    if (!words.length) return;
    const interval = Math.max(60, Math.round(60000 / rsvpWpm));
    const timer = window.setInterval(() => {
      setRsvpIndex(i => {
        if (i + 1 >= words.length) {
          setRsvpPlaying(false);
          return 0;
        }
        return i + 1;
      });
    }, interval);
    return () => window.clearInterval(timer);
  }, [rsvpPlaying, rsvpWpm, rsvpText]);

  const optionalCatalog = useMemo(() => catalog.filter(p => !p.isCore), [catalog]);
  const featuredCatalog = useMemo(() => optionalCatalog.filter(p => p.featured), [optionalCatalog]);

  const pendingDeletePlugins = useMemo(
    () =>
      optionalCatalog.filter(p => {
        const rem = pendingRemovals[p.id];
        return rem && rem.mode === 'delete_all' && !isInstalled(p.id);
      }),
    [optionalCatalog, pendingRemovals, isInstalled]
  );

  const filteredCatalog = useMemo(() => {
    const baseList =
      activeTab === 'agregados'
        ? optionalCatalog.filter(item => isInstalled(item.id))
        : featuredCatalog;
    if (!search.trim()) return baseList;
    const q = search.toLowerCase();
    return baseList.filter(
      item =>
        item.title.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.categoryLabel.toLowerCase().includes(q)
    );
  }, [optionalCatalog, featuredCatalog, search, activeTab, isInstalled]);

  const optionalInstalledCount = useMemo(
    () => optionalCatalog.filter(p => isInstalled(p.id)).length,
    [optionalCatalog, isInstalled]
  );

  const handleOpenPlugin = (plugin: WorkspacePluginDef) => {
    if (plugin.comingSoon) return;
    if (!plugin.isCore && !isInstalled(plugin.id)) return;
    if (plugin.viewId.startsWith('plugins:') || plugin.viewId.startsWith('marketplace:')) {
      const subId = plugin.viewId.replace(/^(plugins|marketplace):/, '');
      sessionStorage.setItem('west_active_tool_plugin', subId);
      setActiveSubTool(subId);
      return;
    }
    sessionStorage.removeItem('west_active_tool_plugin');
    sessionStorage.removeItem('angu_active_tool_plugin');
    setActiveSubTool(null);
    onNavigateView?.(plugin.viewId as WorkspaceView);
  };

  const evaluateCalc = (expr: string) => {
    try {
      const isDeg = calcCfg.angleUnit === 'deg';
      const prec = Math.min(14, Math.max(2, Number(calcCfg.precision) || 8));
      const sanitized = expr
        .replace(/π/g, 'Math.PI')
        .replace(/sin\(/g, isDeg ? '((v)=>Math.sin(v*Math.PI/180))(' : 'Math.sin(')
        .replace(/cos\(/g, isDeg ? '((v)=>Math.cos(v*Math.PI/180))(' : 'Math.cos(')
        .replace(/tan\(/g, isDeg ? '((v)=>Math.tan(v*Math.PI/180))(' : 'Math.tan(')
        .replace(/sqrt\(/g, 'Math.sqrt(')
        .replace(/log\(/g, 'Math.log10(')
        .replace(/ln\(/g, 'Math.log(')
        .replace(/\^/g, '**');
      // eslint-disable-next-line no-new-func
      const val = Function(`"use strict"; return (${sanitized || 0})`)();
      setCalcResult(Number.isFinite(val) ? String(Number(val.toFixed(prec))) : 'Error');
    } catch {
      setCalcResult('Expresión incompleta');
    }
  };

  const activeConfigPlugin = configPluginId ? catalog.find(p => p.id === configPluginId) || null : null;
  const confirmInstallPlugin = confirmInstallId ? catalog.find(p => p.id === confirmInstallId) || null : null;
  const confirmRemovePlugin = confirmRemoveId ? catalog.find(p => p.id === confirmRemoveId) || null : null;

  useEffect(() => {
    if (!activeConfigPlugin && !confirmInstallPlugin && !confirmRemovePlugin) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setConfigPluginId(null);
        setConfirmInstallId(null);
        setConfirmRemoveId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeConfigPlugin, confirmInstallPlugin, confirmRemovePlugin]);

  const renderInstallConfirmModal = () => {
    if (!confirmInstallPlugin || typeof document === 'undefined') return null;
    const Icon = ICON_MAP[confirmInstallPlugin.iconName] || Blocks;
    const features = confirmInstallPlugin.features || [confirmInstallPlugin.description];
    const pendingRem = pendingRemovals[confirmInstallPlugin.id];
    return createPortal(
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Agregar ${confirmInstallPlugin.title}`}
        onClick={() => setConfirmInstallId(null)}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 9660,
          background: 'rgba(5, 6, 9, 0.56)',
          backdropFilter: 'blur(6px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 16,
        }}
      >
        <div
          className="angu-block"
          onClick={e => e.stopPropagation()}
          style={{
            width: '100%',
            maxWidth: 460,
            background: 'var(--canvas)',
            border: '1px solid var(--line-strong)',
            borderRadius: 14,
            padding: '22px 24px',
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
            boxShadow: '0 24px 64px rgba(0,0,0,0.42)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 10,
                  background: 'var(--surface-1)',
                  border: '1px solid var(--line-strong)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--ink)',
                  flexShrink: 0,
                }}
              >
                <Icon size={18} strokeWidth={1.7} />
              </div>
              <div>
                <h2 style={{ margin: 0, fontSize: 16, fontWeight: 620, color: 'var(--ink)', letterSpacing: '-0.015em' }}>
                  Agregar {confirmInstallPlugin.title}
                </h2>
                <div style={{ fontSize: 11.5, color: 'var(--ink-3)', marginTop: 2 }}>
                  {confirmInstallPlugin.categoryLabel} · v{confirmInstallPlugin.version}
                </div>
              </div>
            </div>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setConfirmInstallId(null)}
              style={{ width: 28, height: 28, minHeight: 28, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
              aria-label="Cerrar"
            >
              <X size={14} />
            </button>
          </div>

          <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-2)', lineHeight: 1.5 }}>
            {confirmInstallPlugin.description}
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '12px 14px', borderRadius: 10, background: 'var(--surface-1)', border: '1px solid var(--line)' }}>
            <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Incluye en tu espacio
            </div>
            {features.map((feat, idx) => (
              <div key={idx} style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 12.5, color: 'var(--ink)', lineHeight: 1.45 }}>
                <Check size={13.5} style={{ color: 'var(--accent)', flexShrink: 0, marginTop: 2 }} />
                <span>{feat}</span>
              </div>
            ))}
          </div>

          {pendingRem && (
            <div style={{ fontSize: 12, color: 'var(--ink-2)', padding: '8px 11px', borderRadius: 8, background: 'var(--surface-1)', border: '1px solid var(--line)' }}>
              {pendingRem.mode === 'delete_all'
                ? 'Al volver a agregarlo se cancelará la eliminación programada y conservarás todo su contenido.'
                : 'Tus ajustes previos siguen disponibles y se restaurarán automáticamente.'}
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8, paddingTop: 4 }}>
            <button
              type="button"
              className="btn-secondary"
              style={{ height: 32, minHeight: 32, padding: '0 13px', fontSize: 12.5 }}
              onClick={() => setConfirmInstallId(null)}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="btn-primary"
              style={{ height: 32, minHeight: 32, padding: '0 15px', fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 6 }}
              onClick={() => {
                installPlugin(confirmInstallPlugin.id);
                setConfirmInstallId(null);
                toast.success(`${confirmInstallPlugin.title} agregado a tu barra lateral`);
              }}
            >
              <Plus size={13.5} /> Confirmar y agregar
            </button>
          </div>
        </div>
      </div>,
      document.body
    );
  };

  const renderRemoveConfirmModal = () => {
    if (!confirmRemovePlugin || typeof document === 'undefined') return null;
    return createPortal(
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Remover ${confirmRemovePlugin.title}`}
        onClick={() => setConfirmRemoveId(null)}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 9660,
          background: 'rgba(5, 6, 9, 0.56)',
          backdropFilter: 'blur(6px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 16,
        }}
      >
        <div
          className="angu-block"
          onClick={e => e.stopPropagation()}
          style={{
            width: '100%',
            maxWidth: 460,
            background: 'var(--canvas)',
            border: '1px solid var(--line-strong)',
            borderRadius: 14,
            padding: '22px 24px',
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
            boxShadow: '0 24px 64px rgba(0,0,0,0.42)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 15.5, fontWeight: 620, color: 'var(--ink)' }}>
                Remover {confirmRemovePlugin.title}
              </h2>
              <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--ink-3)', lineHeight: 1.45 }}>
                Elige cómo deseas retirar este complemento de tu espacio de trabajo.
              </p>
            </div>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setConfirmRemoveId(null)}
              style={{ width: 28, height: 28, minHeight: 28, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
              aria-label="Cerrar"
            >
              <X size={14} />
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              removePlugin(confirmRemovePlugin.id, 'keep_content');
              setConfirmRemoveId(null);
              toast.success(`${confirmRemovePlugin.title} removido. Tu contenido permanece intacto.`);
            }}
            style={{
              textAlign: 'left',
              padding: '13px 15px',
              borderRadius: 10,
              border: '1px solid var(--line-strong)',
              background: 'var(--surface-1)',
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            }}
          >
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink)' }}>
              Remover manteniendo contenido
            </span>
            <span style={{ fontSize: 12, color: 'var(--ink-3)', lineHeight: 1.45 }}>
              Se oculta inmediatamente de tu espacio. Conserva todos tus archivos y guarda tus ajustes durante 24 horas por si decides volver a agregarlo.
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              removePlugin(confirmRemovePlugin.id, 'delete_all');
              setConfirmRemoveId(null);
              toast.success(`${confirmRemovePlugin.title} removido. Eliminación completa programada en 14 días.`);
            }}
            style={{
              textAlign: 'left',
              padding: '13px 15px',
              borderRadius: 10,
              border: '1px solid color-mix(in srgb, #e5484d 38%, var(--line))',
              background: 'color-mix(in srgb, #e5484d 7%, var(--surface-1))',
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            }}
          >
            <span style={{ fontSize: 13, fontWeight: 600, color: '#e5484d', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <AlertTriangle size={13.5} /> Remover con todo su contenido
            </span>
            <span style={{ fontSize: 12, color: 'var(--ink-2)', lineHeight: 1.45 }}>
              Se remueve de inmediato y programa el borrado definitivo de su contenido en 14 días. Podrás cancelar la eliminación desde Plugins antes de que venza el plazo.
            </span>
          </button>

          <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: 2 }}>
            <button
              type="button"
              className="btn-secondary"
              style={{ height: 30, minHeight: 30, padding: '0 12px', fontSize: 12 }}
              onClick={() => setConfirmRemoveId(null)}
            >
              Cancelar
            </button>
          </div>
        </div>
      </div>,
      document.body
    );
  };

  const renderConfigModal = () => {
    if (!activeConfigPlugin || typeof document === 'undefined') return null;
    const pluginCfg = configs[activeConfigPlugin.id] || {};
    const installed = isInstalled(activeConfigPlugin.id);
    const schema = activeConfigPlugin.settingsSchema || [];
    return createPortal(
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Configurar ${activeConfigPlugin.title}`}
        onClick={() => setConfigPluginId(null)}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 9650,
          background: 'rgba(5, 6, 9, 0.56)',
          backdropFilter: 'blur(6px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 16,
        }}
      >
        <div
          className="angu-block"
          onClick={e => e.stopPropagation()}
          style={{
            width: '100%',
            maxWidth: 520,
            maxHeight: '85vh',
            overflowY: 'auto',
            background: 'var(--canvas)',
            border: '1px solid var(--line-strong)',
            borderRadius: 14,
            padding: '20px 22px',
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
            boxShadow: '0 24px 64px rgba(0,0,0,0.42)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, borderBottom: '1px solid var(--line)', paddingBottom: 12 }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: 15.5, fontWeight: 620, color: 'var(--ink)' }}>
                  {activeConfigPlugin.title}
                </h2>
                <span style={{ fontSize: 11, fontFamily: 'var(--font-mono)', color: 'var(--ink-3)' }}>
                  v{activeConfigPlugin.version}
                </span>
                <span
                  style={{
                    fontSize: 10.5,
                    fontWeight: 600,
                    padding: '1px 7px',
                    borderRadius: 99,
                    border: '1px solid var(--line)',
                    background: installed ? 'var(--surface-1)' : 'transparent',
                    color: installed ? 'var(--ink)' : 'var(--ink-3)',
                  }}
                >
                  {installed ? 'Activo' : 'Inactivo'}
                </span>
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--ink-3)', marginTop: 3 }}>
                {activeConfigPlugin.author} · {activeConfigPlugin.categoryLabel}
              </div>
            </div>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setConfigPluginId(null)}
              style={{ width: 28, height: 28, minHeight: 28, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
              title="Cerrar"
            >
              <X size={14} />
            </button>
          </div>

          <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ink-2)', lineHeight: 1.45 }}>
            {activeConfigPlugin.description}
          </p>

          {schema.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                Preferencias del módulo
              </div>
              {schema.map(field => {
                const currentVal = pluginCfg[field.key] ?? activeConfigPlugin.defaultConfig?.[field.key] ?? '';
                if (field.type === 'boolean') {
                  const checked = Boolean(currentVal);
                  return (
                    <label
                      key={field.key}
                      style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, fontSize: 12.5, color: 'var(--ink)', cursor: 'pointer' }}
                    >
                      <span>{field.label}</span>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={e => setPluginConfig(activeConfigPlugin.id, { [field.key]: e.target.checked })}
                      />
                    </label>
                  );
                }
                if (field.type === 'select') {
                  return (
                    <div key={field.key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                      <label style={{ fontSize: 12.5, color: 'var(--ink)' }}>{field.label}</label>
                      <WestSelect
                        ariaLabel={field.label}
                        compact
                        value={String(currentVal)}
                        onChange={val => setPluginConfig(activeConfigPlugin.id, { [field.key]: val })}
                        options={(field.options || []).map(opt => ({ value: String(opt.value), label: opt.label }))}
                        style={{ height: 30, minHeight: 30, minWidth: 150 }}
                      />
                    </div>
                  );
                }
                if (field.type === 'number') {
                  return (
                    <div key={field.key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                      <label style={{ fontSize: 12.5, color: 'var(--ink)' }}>{field.label}</label>
                      <input
                        type="number"
                        value={Number(currentVal)}
                        min={field.min}
                        max={field.max}
                        step={field.step || 1}
                        onChange={e => setPluginConfig(activeConfigPlugin.id, { [field.key]: Number(e.target.value) })}
                        style={{ height: 30, width: 100, padding: '0 8px', fontSize: 12.5, fontFamily: 'var(--font-mono)' }}
                      />
                    </div>
                  );
                }
                return (
                  <div key={field.key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                    <label style={{ fontSize: 12.5, color: 'var(--ink)' }}>{field.label}</label>
                    <input
                      type="text"
                      value={String(currentVal)}
                      onChange={e => setPluginConfig(activeConfigPlugin.id, { [field.key]: e.target.value })}
                      style={{ height: 30, width: 160, padding: '0 8px', fontSize: 12.5 }}
                    />
                  </div>
                );
              })}
            </div>
          )}

          {activeConfigPlugin.permissions.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 10, borderTop: '1px solid var(--line-soft)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 600, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                <ShieldCheck size={12.5} /> Permisos declarados
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {activeConfigPlugin.permissions.map(perm => (
                  <span
                    key={perm}
                    style={{
                      fontSize: 11,
                      padding: '3px 8px',
                      borderRadius: 6,
                      border: '1px solid var(--line)',
                      background: 'var(--surface-1)',
                      color: 'var(--ink-2)',
                    }}
                  >
                    {PERMISSION_LABELS[perm]}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingTop: 10, borderTop: '1px solid var(--line)' }}>
            <button
              type="button"
              className="btn-secondary"
              style={{ height: 30, minHeight: 30, padding: '0 10px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 }}
              onClick={() => {
                resetPluginConfig(activeConfigPlugin.id);
                toast.success(`Valores de ${activeConfigPlugin.title} restaurados`);
              }}
            >
              <RotateCcw size={12} /> Restaurar valores
            </button>
            <button
              type="button"
              className="btn-primary"
              style={{ height: 30, minHeight: 30, padding: '0 14px', fontSize: 12 }}
              onClick={() => setConfigPluginId(null)}
            >
              Listo
            </button>
          </div>
        </div>
      </div>,
      document.body
    );
  };

  // Render active sub-tool as a clean, first-class workspace view (no "Plugin Activo" / "Volver a Plugins" chrome)
  if (activeSubToolId && isInstalled(activeSubToolId) && (activeSubToolId !== 'plugin_west_owner' || isOwner)) {
    const activeDef = catalog.find(p => p.id === activeSubToolId);
    const hasSettings = Boolean(activeDef?.settingsSchema && activeDef.settingsSchema.length > 0);

    if (activeSubToolId === 'plugin_grabadora') {
      return (
        <div style={{ height: '100%', display: 'flex', flexDirection: 'column', background: 'var(--canvas)', color: 'var(--ink)', position: 'relative', overflow: 'hidden' }}>
          <ErrorBoundary inline resetKey={activeSubToolId} title="Grabadora">
            <Suspense fallback={<div style={{ padding: 28, fontSize: 12.5, color: 'var(--ink-3)' }}>Cargando Grabadora…</div>}>
              <FrameVoiceRecorderPlugin
                onOpenSettings={hasSettings && activeDef ? () => setConfigPluginId(activeDef.id) : undefined}
              />
            </Suspense>
          </ErrorBoundary>
          {renderConfigModal()}
        </div>
      );
    }

    if (activeSubToolId === 'plugin_west_owner') {
      return (
        <div className="west-owner-page-shell" style={{ height: '100%', overflowY: 'auto', background: 'var(--canvas)', color: 'var(--ink)', padding: '28px 32px 56px', boxSizing: 'border-box' }}>
          <div style={{ maxWidth: 1240, width: '100%', margin: '0 auto' }}>
            <ErrorBoundary inline resetKey={activeSubToolId} title="Centro West">
              <Suspense fallback={<div style={{ padding: 28, fontSize: 12.5, color: 'var(--ink-3)' }}>Cargando Centro West…</div>}>
                <WestOwnerPlugin mode="plugin" />
              </Suspense>
            </ErrorBoundary>
          </div>
          {renderConfigModal()}
        </div>
      );
    }

    return (
      <div style={{ height: '100%', overflowY: 'auto', background: 'var(--canvas)', color: 'var(--ink)', padding: '22px 28px' }}>
        <div style={{ maxWidth: 960, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
          {hasSettings && activeDef && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn-secondary"
                aria-label="Preferencias del módulo"
                title="Preferencias del módulo"
                style={{ width: 30, height: 30, minHeight: 30, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                onClick={() => setConfigPluginId(activeDef.id)}
              >
                <SlidersHorizontal size={13.5} />
              </button>
            </div>
          )}

          <ErrorBoundary inline resetKey={activeSubToolId} title={activeDef?.title || 'Herramienta'}>

          {activeSubToolId === 'plugin_calculadora' && (
            <div className="angu-block" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <input
                type="text"
                value={calcExpr}
                onChange={e => {
                  setCalcExpr(e.target.value);
                  evaluateCalc(e.target.value);
                }}
                placeholder="Escribe una expresión: ej. sqrt(144) + sin(0.5) * 10^2"
                style={{ height: 40, padding: '0 14px', fontSize: 15, fontFamily: 'var(--font-mono)' }}
              />
              <div style={{ padding: '12px 16px', background: 'var(--surface-1)', borderRadius: 9, border: '1px solid var(--line)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: 12, color: 'var(--ink-2)' }}>Resultado</span>
                <strong style={{ fontSize: 22, fontFamily: 'var(--font-mono)', color: 'var(--accent)' }}>{calcResult}</strong>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 6 }}>
                {['7', '8', '9', '/', 'sqrt(', 'sin(', '4', '5', '6', '*', '^', 'cos(', '1', '2', '3', '-', '(', 'tan(', '0', '.', 'π', '+', ')', 'log('].map(tok => (
                  <button
                    key={tok}
                    className="btn-secondary"
                    style={{ height: 34, fontSize: 13, fontFamily: 'var(--font-mono)' }}
                    onClick={() => {
                      const next = calcExpr + tok;
                      setCalcExpr(next);
                      evaluateCalc(next);
                    }}
                  >
                    {tok}
                  </button>
                ))}
              </div>
            </div>
          )}

          {activeSubToolId === 'plugin_formulas' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 14 }}>
              {[
                { area: 'Cálculo Diferencial e Integral', items: ['d/dx [xⁿ] = n·xⁿ⁻¹', '∫ u dv = u·v − ∫ v du', 'f(x) ≈ f(a) + f′(a)(x−a) + f″(a)(x−a)²/2!'] },
                { area: 'Física Clásica y Cinemática', items: ['x(t) = x₀ + v₀·t + ½·a·t²', '∑F = m · a', 'E_k = ½·m·v²   |   W = ∫ F · dr'] },
                { area: 'Álgebra Lineal y Estadística', items: ['A·v = λ·v  ⇒  det(A − λI) = 0', 'σ² = ∑(xᵢ − μ)² / N', 'P(A|B) = P(B|A)·P(A) / P(B)'] },
                { area: 'Química y Termodinámica', items: ['P · V = n · R · T', 'ΔG = ΔH − T·ΔS', 'pH = −log₁₀[H₃O⁺]'] },
              ].map(group => (
                <div key={group.area} className="angu-block" style={{ padding: 18 }}>
                  <h3 style={{ fontSize: 13.5, fontWeight: 650, marginBottom: 10, color: 'var(--accent)' }}>{group.area}</h3>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {group.items.map(f => (
                      <div
                        key={f}
                        onClick={() => {
                          navigator.clipboard?.writeText(f);
                          toast.success('Fórmula copiada');
                        }}
                        style={{ padding: '8px 10px', background: 'var(--surface-1)', borderRadius: 7, border: '1px solid var(--line)', fontFamily: 'var(--font-mono)', fontSize: 12.5, cursor: 'pointer' }}
                      >
                        {f}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeSubToolId === 'plugin_conversor' && (
            <div className="angu-block" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {(
                  [
                    { id: 'length', label: 'Longitud (m / km / ft / in)' },
                    { id: 'mass', label: 'Masa (kg / g / lb / oz)' },
                    { id: 'temp', label: 'Temperatura (°C / °F / K)' },
                  ] as const
                ).map(k => (
                  <button
                    key={k.id}
                    className={unitKind === k.id ? 'btn-primary' : 'btn-secondary'}
                    style={{ height: 31, padding: '0 12px', fontSize: 12 }}
                    onClick={() => setUnitKind(k.id)}
                  >
                    {k.label}
                  </button>
                ))}
              </div>
              <input
                type="number"
                value={unitVal}
                onChange={e => setUnitVal(e.target.value)}
                style={{ height: 38, padding: '0 12px', fontSize: 14, width: 220 }}
              />
              {(() => {
                const n = parseFloat(unitVal) || 0;
                const rows =
                  unitKind === 'length'
                    ? [
                        { label: 'Metros (m)', val: n },
                        { label: 'Kilómetros (km)', val: n / 1000 },
                        { label: 'Pies (ft)', val: n * 3.28084 },
                        { label: 'Pulgadas (in)', val: n * 39.3701 },
                      ]
                    : unitKind === 'mass'
                      ? [
                          { label: 'Kilogramos (kg)', val: n },
                          { label: 'Gramos (g)', val: n * 1000 },
                          { label: 'Libras (lb)', val: n * 2.20462 },
                          { label: 'Onzas (oz)', val: n * 35.274 },
                        ]
                      : [
                          { label: 'Celsius (°C)', val: n },
                          { label: 'Fahrenheit (°F)', val: (n * 9) / 5 + 32 },
                          { label: 'Kelvin (K)', val: n + 273.15 },
                        ];
                return (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
                    {rows.map(r => (
                      <div key={r.label} style={{ padding: 12, background: 'var(--surface-1)', borderRadius: 8, border: '1px solid var(--line)' }}>
                        <div style={{ fontSize: 11, color: 'var(--ink-2)' }}>{r.label}</div>
                        <div style={{ fontSize: 16, fontWeight: 650, fontFamily: 'var(--font-mono)', marginTop: 4 }}>
                          {Number(r.val.toFixed(Math.min(10, Math.max(1, Number(convCfg.precision) || 4))))}
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </div>
          )}

          {activeSubToolId === 'plugin_citas' && (
            <div className="angu-block" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label style={{ fontSize: 11.5, color: 'var(--ink-2)' }}>Autor(es)</label>
                  <input type="text" value={citeAuthor} onChange={e => setCiteAuthor(e.target.value)} style={{ width: '100%', height: 34, padding: '0 10px', marginTop: 4 }} />
                </div>
                <div>
                  <label style={{ fontSize: 11.5, color: 'var(--ink-2)' }}>Año</label>
                  <input type="text" value={citeYear} onChange={e => setCiteYear(e.target.value)} style={{ width: '100%', height: 34, padding: '0 10px', marginTop: 4 }} />
                </div>
                <div>
                  <label style={{ fontSize: 11.5, color: 'var(--ink-2)' }}>Título de la obra</label>
                  <input type="text" value={citeTitle} onChange={e => setCiteTitle(e.target.value)} style={{ width: '100%', height: 34, padding: '0 10px', marginTop: 4 }} />
                </div>
                <div>
                  <label style={{ fontSize: 11.5, color: 'var(--ink-2)' }}>Editorial / Revista / Fuente</label>
                  <input type="text" value={citeSource} onChange={e => setCiteSource(e.target.value)} style={{ width: '100%', height: 34, padding: '0 10px', marginTop: 4 }} />
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                {(['APA', 'IEEE', 'MLA'] as const).map(fmt => (
                  <button key={fmt} className={citeFormat === fmt ? 'btn-primary' : 'btn-secondary'} style={{ height: 30, padding: '0 12px', fontSize: 12 }} onClick={() => setCiteFormat(fmt)}>
                    Formato {fmt}
                  </button>
                ))}
              </div>
              {(() => {
                const formatted =
                  citeFormat === 'APA'
                    ? `${citeAuthor} (${citeYear}). ${citeTitle}. ${citeSource}.`
                    : citeFormat === 'IEEE'
                      ? `[1] ${citeAuthor}, "${citeTitle}," ${citeSource}, ${citeYear}.`
                      : `${citeAuthor}. "${citeTitle}." ${citeSource}, ${citeYear}.`;
                return (
                  <div style={{ padding: 14, background: 'var(--surface-1)', borderRadius: 8, border: '1px solid var(--line)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                    <span style={{ fontSize: 13.5, fontFamily: 'var(--font-serif)' }}>{formatted}</span>
                    <button
                      className="btn-secondary"
                      style={{ height: 30, padding: '0 10px', fontSize: 12, flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 5 }}
                      onClick={() => {
                        navigator.clipboard?.writeText(formatted);
                        toast.success('Cita copiada al portapapeles');
                      }}
                    >
                      <Copy size={12.5} /> Copiar
                    </button>
                  </div>
                );
              })()}
            </div>
          )}

          {activeSubToolId === 'plugin_rsvp' && (
            <div className="angu-block" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div style={{ height: 120, background: 'var(--surface-1)', borderRadius: 10, border: '1px solid var(--line)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 30, fontWeight: 700, letterSpacing: '-0.02em' }}>
                {rsvpText.trim().split(/\s+/).filter(Boolean)[rsvpIndex] || 'Listo'}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <button className="btn-primary" style={{ height: 34, padding: '0 14px', fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => setRsvpPlaying(p => !p)}>
                  {rsvpPlaying ? <Pause size={14} /> : <Play size={14} />}
                  {rsvpPlaying ? 'Pausar' : 'Iniciar Lectura'}
                </button>
                <button className="btn-secondary" style={{ height: 34, padding: '0 12px', fontSize: 12 }} onClick={() => { setRsvpPlaying(false); setRsvpIndex(0); }}>
                  Reiniciar
                </button>
                <span style={{ fontSize: 12, color: 'var(--ink-2)', marginLeft: 'auto' }}>Velocidad: <strong>{rsvpWpm} PPM</strong></span>
                <input type="range" min={150} max={850} step={25} value={rsvpWpm} onChange={e => setRsvpWpm(Number(e.target.value))} />
              </div>
              <textarea
                value={rsvpText}
                onChange={e => { setRsvpText(e.target.value); setRsvpIndex(0); }}
                rows={4}
                placeholder="Pega aquí el texto o apunte que deseas leer a alta velocidad..."
                style={{ width: '100%', padding: 12, fontSize: 13 }}
              />
            </div>
          )}

          {activeSubToolId === 'plugin_borrador' && (
            <div className="angu-block" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <textarea
                value={scratchText}
                onChange={e => {
                  setScratchText(e.target.value);
                  try { localStorage.setItem('west_scratchpad_v1', e.target.value); } catch {}
                }}
                rows={10}
                placeholder="Escribe ideas rápidas, fragmentos de código o recordatorios..."
                style={{ width: '100%', padding: 14, fontSize: 13.5, lineHeight: 1.55 }}
              />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 11.5, color: 'var(--ink-3)' }}>
                  {scratchText.trim() ? scratchText.trim().split(/\s+/).length : 0} palabras · Guardado automático local
                </span>
                <button
                  className="btn-primary"
                  style={{ height: 32, padding: '0 12px', fontSize: 12 }}
                  onClick={() => {
                    if (!scratchText.trim()) return;
                    addNote({
                      title: 'Borrador Rápido (' + new Date().toLocaleDateString() + ')',
                      content: `<p>${scratchText.replace(/\n/g, '<br/>')}</p>`,
                      course: String(borradorCfg.defaultCourse || 'General'),
                      courseColor: '#5468d4',
                      isPinned: false,
                    });
                    toast.success('Convertido en apunte dentro de Notas');
                  }}
                >
                  Convertir en Nota Permanente
                </button>
              </div>
            </div>
          )}

          {activeSubToolId === 'plugin_promedio' && (
            <div className="angu-block" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
              {gpaRows.map((row, idx) => (
                <div key={idx} style={{ display: 'grid', gridTemplateColumns: '1fr 120px 120px', gap: 10 }}>
                  <input
                    type="text"
                    value={row.name}
                    onChange={e => setGpaRows(r => r.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item)))}
                    style={{ height: 34, padding: '0 10px', fontSize: 12.5 }}
                  />
                  <input
                    type="number"
                    value={row.weight}
                    onChange={e => setGpaRows(r => r.map((item, i) => (i === idx ? { ...item, weight: Number(e.target.value) } : item)))}
                    placeholder="Peso %"
                    style={{ height: 34, padding: '0 10px', fontSize: 12.5 }}
                  />
                  <input
                    type="number"
                    value={row.grade}
                    onChange={e => setGpaRows(r => r.map((item, i) => (i === idx ? { ...item, grade: Number(e.target.value) } : item)))}
                    placeholder="Nota"
                    style={{ height: 34, padding: '0 10px', fontSize: 12.5 }}
                  />
                </div>
              ))}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 10, borderTop: '1px solid var(--line)', flexWrap: 'wrap', gap: 10 }}>
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ height: 30, padding: '0 10px', fontSize: 12 }}
                  onClick={() => setGpaRows(r => [...r, { name: `Evaluación ${r.length + 1}`, weight: 10, grade: 15 }])}
                >
                  + Añadir Evaluación
                </button>
                {(() => {
                  const totalW = gpaRows.reduce((a, b) => a + (b.weight || 0), 0);
                  const weighted = totalW > 0 ? gpaRows.reduce((a, b) => a + (b.grade || 0) * (b.weight || 0), 0) / totalW : 0;
                  const scaleMax = Number(promedioCfg.scaleMax) || 20;
                  const passing = Number(promedioCfg.passingGrade) || 11;
                  const passes = weighted >= passing;
                  return (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13.5 }}>
                      <span style={{ fontSize: 11.5, color: passes ? 'var(--ink-2)' : '#e5484d' }}>
                        {passes ? 'Aprobado' : 'Bajo mínimo'} ({passing}/{scaleMax})
                      </span>
                      <span>
                        Promedio: <strong style={{ color: 'var(--accent)', fontSize: 18, fontFamily: 'var(--font-mono)' }}>{weighted.toFixed(2)}</strong>
                      </span>
                    </div>
                  );
                })()}
              </div>
            </div>
          )}

          {activeSubToolId === 'plugin_horario_temporal' && (
            <div className="angu-block" style={{ padding: 20 }}>
              <Suspense fallback={<div style={{ fontSize: 12, color: 'var(--ink-3)' }}>Cargando horario…</div>}>
                <FrameSmartSchedulePlugin compact={false} />
              </Suspense>
            </div>
          )}

          {activeSubToolId === 'plugin_wire_conexiones' && (
            <div className="angu-block" style={{ padding: 20 }}>
              <Suspense fallback={<div style={{ fontSize: 12, color: 'var(--ink-3)' }}>Cargando conexiones…</div>}>
                <FrameWireConnectionsPlugin />
              </Suspense>
            </div>
          )}

          {activeSubToolId === 'plugin_metricas_informes' && (
            <div className="angu-block" style={{ padding: 20 }}>
              <Suspense fallback={<div style={{ fontSize: 12, color: 'var(--ink-3)' }}>Cargando métricas…</div>}>
                <FrameMetricsAndReportsPlugin />
              </Suspense>
            </div>
          )}

          {activeSubToolId === 'plugin_habitos_anillos' && (
            <div className="angu-block" style={{ padding: 20 }}>
              <Suspense fallback={<div style={{ fontSize: 12, color: 'var(--ink-3)' }}>Cargando anillos de hábitos…</div>}>
                <FrameHabitRingsPlugin />
              </Suspense>
            </div>
          )}

          {activeSubToolId === 'plugin_letras_sync' && (
            <div className="angu-block" style={{ padding: 20 }}>
              <Suspense fallback={<div style={{ fontSize: 12, color: 'var(--ink-3)' }}>Cargando sincronización de letras…</div>}>
                <FrameLyricsSyncPlugin />
              </Suspense>
            </div>
          )}

          {activeSubToolId === 'plugin_entorno_digital' && (
            <div className="angu-block" style={{ padding: 20 }}>
              <Suspense fallback={<div style={{ fontSize: 12, color: 'var(--ink-3)' }}>Cargando entorno digital…</div>}>
                <FrameDigitalEcosystemPlugin />
              </Suspense>
            </div>
          )}

          {activeSubToolId === 'plugin_biblioteca_recursos' && (
            <div className="angu-block" style={{ padding: 20 }}>
              <Suspense fallback={<div style={{ fontSize: 12, color: 'var(--ink-3)' }}>Cargando biblioteca académica…</div>}>
                <FrameLibraryResourcesPlugin />
              </Suspense>
            </div>
          )}
          </ErrorBoundary>
        </div>
        {renderConfigModal()}
      </div>
    );
  }

  return (
    <div style={{ height: '100%', overflowY: 'auto', background: 'var(--canvas)', color: 'var(--ink)', padding: '24px 34px 72px' }}>
      <div style={{ maxWidth: 1040, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 20 }}>
        {/* ─── Clean Top Bar: Explorar | Agregados + Search ─── */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, borderBottom: '1px solid var(--line-soft)', paddingBottom: 14 }}>
          <div style={{ display: 'inline-flex', gap: 3, padding: 3, borderRadius: 9, background: 'var(--surface-1)', border: '1px solid var(--line)' }}>
            {(
              [
                { id: 'explorar', label: `Explorar (${featuredCatalog.length})` },
                { id: 'agregados', label: `Agregados (${optionalInstalledCount})` },
              ] as const
            ).map(t => {
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  style={{
                    height: 30,
                    padding: '0 13px',
                    fontSize: 12.5,
                    lineHeight: 1.38,
                    fontWeight: active ? 600 : 480,
                    whiteSpace: 'nowrap',
                    display: 'inline-flex',
                    alignItems: 'center',
                    borderRadius: 6,
                    cursor: 'pointer',
                    border: active ? '1px solid var(--line-strong)' : '1px solid transparent',
                    background: active ? 'var(--canvas)' : 'transparent',
                    color: active ? 'var(--ink)' : 'var(--ink-3)',
                  }}
                >
                  {t.label}
                </button>
              );
            })}
          </div>

          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <Search size={13.5} style={{ position: 'absolute', left: 10, color: 'var(--ink-3)' }} />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Buscar plugins"
              style={{ height: 32, width: 230, paddingLeft: 30, paddingRight: 10, fontSize: 12.5 }}
            />
          </div>
        </div>

        {/* ─── Pending 14-day deletion recovery strip (shown in Agregados if any plugin is scheduled for full purge) ─── */}
        {activeTab === 'agregados' && pendingDeletePlugins.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {pendingDeletePlugins.map(plugin => {
              const rem = pendingRemovals[plugin.id];
              return (
                <div
                  key={plugin.id}
                  className="angu-block"
                  style={{
                    padding: '12px 16px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    flexWrap: 'wrap',
                    borderColor: 'color-mix(in srgb, #e5484d 35%, var(--line))',
                    background: 'color-mix(in srgb, #e5484d 5%, var(--surface-1))',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <AlertTriangle size={15} style={{ color: '#e5484d', flexShrink: 0 }} />
                    <div>
                      <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--ink)' }}>
                        {plugin.title} — eliminación completa programada
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--ink-3)' }}>
                        Su contenido se eliminará definitivamente en {rem ? formatRemainingGrace(rem.expiresAt, nowTick) : '14 días'}.
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ height: 29, minHeight: 29, padding: '0 11px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6 }}
                    onClick={() => {
                      cancelPendingRemoval(plugin.id);
                      toast.success(`Eliminación cancelada. ${plugin.title} restaurado.`);
                    }}
                  >
                    <Undo2 size={12.5} /> Cancelar eliminación
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {/* ─── Empty state for Agregados when no optional plugins added ─── */}
        {activeTab === 'agregados' && optionalInstalledCount === 0 && (
          <div className="angu-block" style={{ padding: '22px', background: 'var(--canvas)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div style={{ width: 34, height: 34, borderRadius: 9, border: '1px solid var(--line)', background: 'var(--surface-1)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--ink-3)', flexShrink: 0 }}>
                <Blocks size={15} strokeWidth={1.65} />
              </div>
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 580, color: 'var(--ink)' }}>
                  Sin plugins agregados
                </div>
                <div style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 2 }}>
                  Explora el catálogo para agregar Pizarra, Grabadora o Notas a tu barra lateral.
                </div>
              </div>
            </div>
            <button type="button" className="btn-primary" style={{ height: 31, minHeight: 31, padding: '0 13px', fontSize: 12 }} onClick={() => setActiveTab('explorar')}>
              Explorar
            </button>
          </div>
        )}

        {/* ─── Plugins Grid (Explorar & Agregados) ─── */}
        {!(activeTab === 'agregados' && optionalInstalledCount === 0) && (
          filteredCatalog.length === 0 ? (
            <div className="angu-block" style={{ padding: '22px 20px', fontSize: 12.5, color: 'var(--ink-3)' }}>
              No hay plugins que coincidan con «{search}».
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 14 }}>
              {filteredCatalog.map((plugin) => {
                const Icon = ICON_MAP[plugin.iconName] || Blocks;
                const isComingSoon = Boolean(plugin.comingSoon);
                const installed = !isComingSoon && isInstalled(plugin.id);
                const pendingRem = !installed && !isComingSoon ? pendingRemovals[plugin.id] : undefined;
                const isPendingDelete = pendingRem?.mode === 'delete_all';

                return (
                  <article
                    key={plugin.id}
                    data-plugin-id={plugin.id}
                    data-coming-soon={isComingSoon ? 'true' : undefined}
                    className="angu-block angu-plugin-card"
                    style={{
                      padding: '18px 18px 15px',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: 14,
                      border: installed ? '1px solid var(--line-strong)' : '1px solid var(--line)',
                      opacity: isComingSoon ? 0.78 : 1,
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                        <div
                          style={{
                            width: 38,
                            height: 38,
                            borderRadius: 10,
                            background: 'var(--surface-1)',
                            border: '1px solid var(--line)',
                            color: isComingSoon ? 'var(--ink-3)' : installed ? 'var(--ink)' : 'var(--ink-2)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          <Icon size={17} strokeWidth={1.65} />
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                            <h3 style={{ fontSize: 14.5, lineHeight: 1.38, fontWeight: 610, margin: 0, letterSpacing: '-0.015em', color: 'var(--ink)' }}>
                              {plugin.title}
                            </h3>
                            {isComingSoon ? (
                              <span
                                style={{
                                  fontSize: 10,
                                  fontWeight: 600,
                                  padding: '2px 7px',
                                  borderRadius: 99,
                                  border: '1px solid var(--line-strong)',
                                  background: 'var(--surface-1)',
                                  color: 'var(--ink-2)',
                                  letterSpacing: '0.02em',
                                  flexShrink: 0,
                                }}
                              >
                                {plugin.badge || 'Próximamente'}
                              </span>
                            ) : (
                              <span style={{ fontSize: 10.5, color: 'var(--ink-3)', flexShrink: 0, fontFamily: 'var(--font-mono)' }}>
                                v{plugin.version}
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: 11.5, color: 'var(--ink-3)', marginTop: 2 }}>
                            {plugin.subtitle}
                          </div>
                        </div>
                      </div>

                      <p style={{ fontSize: 12.5, color: 'var(--ink-2)', lineHeight: 1.5, margin: 0 }}>
                        {plugin.description}
                      </p>

                      {isPendingDelete && pendingRem && (
                        <div
                          style={{
                            fontSize: 11.5,
                            color: '#e5484d',
                            padding: '7px 10px',
                            borderRadius: 8,
                            border: '1px solid color-mix(in srgb, #e5484d 32%, var(--line))',
                            background: 'color-mix(in srgb, #e5484d 7%, var(--surface-1))',
                          }}
                        >
                          Eliminación de contenido programada en {formatRemainingGrace(pendingRem.expiresAt, nowTick)}
                        </div>
                      )}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingTop: 12, borderTop: '1px solid var(--line-soft)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        {!isComingSoon && activeTab === 'agregados' && plugin.settingsSchema && plugin.settingsSchema.length > 0 && (
                          <button
                            type="button"
                            className="btn-secondary"
                            style={{ width: 29, height: 29, minHeight: 29, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'var(--ink-2)' }}
                            onClick={() => setConfigPluginId(plugin.id)}
                            title="Preferencias del módulo"
                            aria-label="Preferencias del módulo"
                          >
                            <SlidersHorizontal size={12.5} />
                          </button>
                        )}
                        {installed && (
                          <span style={{ fontSize: 11, fontWeight: 560, color: 'var(--ink-3)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <Check size={12} style={{ color: 'var(--accent)' }} /> En tu espacio
                          </span>
                        )}
                        {isComingSoon && (
                          <span style={{ fontSize: 11, fontWeight: 520, color: 'var(--ink-3)' }}>
                            En desarrollo
                          </span>
                        )}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        {isComingSoon ? (
                          <button
                            type="button"
                            disabled
                            className="btn-secondary"
                            style={{
                              height: 29,
                              minHeight: 29,
                              padding: '0 12px',
                              fontSize: 12,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                              opacity: 0.6,
                              cursor: 'not-allowed',
                            }}
                          >
                            Próximamente
                          </button>
                        ) : installed ? (
                          <>
                            <button
                              type="button"
                              className="btn-primary"
                              style={{ height: 29, minHeight: 29, padding: '0 12px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 }}
                              onClick={() => handleOpenPlugin(plugin)}
                            >
                              <ExternalLink size={12} /> Abrir
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmRemoveId(plugin.id)}
                              className="btn-secondary"
                              style={{
                                height: 29,
                                minHeight: 29,
                                padding: '0 10px',
                                fontSize: 12,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 5,
                                color: 'var(--ink-2)',
                              }}
                              title="Remover plugin"
                            >
                              <Trash2 size={12} /> Remover
                            </button>
                          </>
                        ) : isPendingDelete ? (
                          <button
                            type="button"
                            onClick={() => {
                              cancelPendingRemoval(plugin.id);
                              toast.success(`Eliminación cancelada. ${plugin.title} restaurado.`);
                            }}
                            className="btn-secondary"
                            style={{
                              height: 29,
                              minHeight: 29,
                              padding: '0 12px',
                              fontSize: 12,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                              color: '#e5484d',
                              borderColor: 'color-mix(in srgb, #e5484d 40%, var(--line))',
                            }}
                          >
                            <Undo2 size={12} /> Cancelar eliminación
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmInstallId(plugin.id)}
                            className="btn-primary"
                            style={{
                              height: 29,
                              minHeight: 29,
                              padding: '0 13px',
                              fontSize: 12,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                            }}
                          >
                            <Plus size={12.5} /> Agregar
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )
        )}
      </div>
      {renderInstallConfirmModal()}
      {renderRemoveConfirmModal()}
      {renderConfigModal()}
    </div>
  );
}
