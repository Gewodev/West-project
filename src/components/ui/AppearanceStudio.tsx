import React, { useEffect, useRef, useState } from 'react';
import {
  Palette, Image as ImageIcon, Upload, Check, Monitor,
  PanelLeftOpen, PanelLeftClose, Sparkles
} from 'lucide-react';
import { open } from '@tauri-apps/plugin-dialog';
import { convertFileSrc, isTauri } from '@tauri-apps/api/core';
import toast from 'react-hot-toast';
import { useAppSlice, type Settings } from '../../store/AppContext';
import WorkspaceAppearance from './WorkspaceAppearance';
import BackgroundMotionControls from './BackgroundMotionControls';
import WestColorPicker from './WestColorPicker';
import WestSelect from './WestSelect';
import PerformanceSettings from './PerformanceSettings';

interface ThemeCardSpec {
  id: Settings['theme'];
  name: string;
  subtitle: string;
  frame: string;
  canvas: string;
  ink: string;
  line: string;
  accent: string;
  isSystem?: boolean;
}

const ANGU_THEME_CARDS: ThemeCardSpec[] = [
  {
    id: 'claro',
    name: 'Claro',
    subtitle: 'Papel',
    frame: '#f4f4f1',
    canvas: '#ffffff',
    ink: '#222222',
    line: '#e4e4e0',
    accent: '#2c2c2c',
  },
  {
    id: 'oscuro',
    name: 'Oscuro',
    subtitle: 'Tinta',
    frame: '#141414',
    canvas: '#1c1c1c',
    ink: '#e5e5e2',
    line: '#2c2c2c',
    accent: '#d4d4d0',
  },
  {
    id: 'vibrante',
    name: 'Cyberpunk',
    subtitle: 'Neón',
    frame: '#0b0816',
    canvas: '#120e24',
    ink: '#e8e0ff',
    line: '#2d2352',
    accent: '#7df9ff',
  },
  {
    id: 'pastel',
    name: 'Pastel',
    subtitle: 'Nordic',
    frame: '#ebf1ed',
    canvas: '#f6faf7',
    ink: '#24382d',
    line: '#d5e2d9',
    accent: '#3b5e4c',
  },
  {
    id: 'retro',
    name: 'Retro',
    subtitle: 'Monokai',
    frame: '#1e1d18',
    canvas: '#272822',
    ink: '#f8f8f2',
    line: '#3e3d32',
    accent: '#d8cfa8',
  },
  {
    id: 'sistema',
    name: 'Sistema',
    subtitle: 'Automático con tu SO',
    frame: '#f4f4f1',
    canvas: '#ffffff',
    ink: '#222222',
    line: '#e4e4e0',
    accent: '#3576d0',
    isSystem: true,
  },
];

const ANGU_ACCENTS: { id: string; label: string; color: string }[] = [
  { id: 'terracotta', label: 'Terracota', color: '#d4522a' },
  { id: 'amber', label: 'Ámbar', color: '#c87f28' },
  { id: 'crimson', label: 'Carmesí', color: '#c94a6a' },
  { id: 'plum', label: 'Ciruela', color: '#8e4fa8' },
  { id: 'violet', label: 'Violeta', color: '#7c5cbf' },
  { id: 'indigo', label: 'Índigo', color: '#5468d4' },
  { id: 'blue', label: 'Azul Cobalto', color: '#3576d0' },
  { id: 'teal', label: 'Turquesa', color: '#1f8f82' },
  { id: 'emerald', label: 'Esmeralda', color: '#2b9a66' },
  { id: 'graphite', label: 'Grafito', color: '#3d3d3d' },
];

export default function AppearanceStudio() {
  const { settings, updateSettings } = useAppSlice(['settings', 'updateSettings']);
  const input = useRef<HTMLInputElement>(null);
  const [paletteState, setPaletteState] = useState(
    document.documentElement.dataset.paletteState || 'idle'
  );
  const mode = settings.appearanceMode || (settings.backgroundImage ? 'image' : 'colors');

  useEffect(() => {
    const observer = new MutationObserver(() =>
      setPaletteState(document.documentElement.dataset.paletteState || 'idle')
    );
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-palette-state'],
    });
    return () => observer.disconnect();
  }, []);

  const pickImage = async () => {
    try {
      if (isTauri()) {
        const path = await open({
          multiple: false,
          title: 'Elegir fondo de West',
          filters: [{ name: 'Imágenes', extensions: ['png', 'jpg', 'jpeg', 'webp', 'avif'] }],
        });
        if (typeof path === 'string') {
          const currentOpacity = settings.uiOpacity ?? 0.85;
          updateSettings({
            backgroundImage: convertFileSrc(path),
            backgroundImagePath: path,
            appearanceMode: 'image',
            paletteImageKey: undefined,
            ...(currentOpacity >= 0.85 ? { uiOpacity: 0.68 } : {}),
          });
        }
      } else {
        input.current?.click();
      }
    } catch {
      toast.error('No se pudo abrir el selector de imágenes.');
    }
  };

  const activeAccentObj =
    ANGU_ACCENTS.find(a => a.color.toLowerCase() === (settings.accentColor || '').toLowerCase()) ||
    { label: settings.accentColor || 'Personalizado', color: settings.accentColor };

  const colorFields = [
    ['accentColor', 'Acento'],
    ['surfaceColor', 'Superficie'],
    ['secondaryColor', 'Complemento'],
  ] as const;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
      {/* ─── Section 1: Theme Gallery (ANGU Miniature App Cards) ─── */}
      <section>
        <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 12 }}>
          Tema
        </div>

        <div style={{ marginBottom: 14 }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--ink)' }}>Tema de la aplicación</div>
          <div style={{ fontSize: 12.5, color: 'var(--ink-2)', marginTop: 2 }}>
            Elige una superficie de lectura o sincronízala automáticamente con el sistema operativo.
          </div>
        </div>

        <div
          role="group"
          aria-label="Tema del espacio"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(195px, 1fr))',
            gap: 12,
          }}
        >
          {ANGU_THEME_CARDS.map(card => {
            const isSelected = !settings.useThreeColors && (settings.theme || 'oscuro') === card.id;
            return (
              <button
                key={card.id}
                type="button"
                data-theme-card={card.id}
                aria-pressed={isSelected}
                onClick={() =>
                  updateSettings({
                    theme: card.id,
                    useThreeColors: false,
                    paletteImageKey: undefined,
                  })
                }
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  padding: 10,
                  borderRadius: 12,
                  background: 'var(--canvas)',
                  border: isSelected ? '2px solid var(--ink)' : '1px solid var(--line)',
                  boxShadow: isSelected ? 'var(--sh-md)' : 'none',
                  cursor: 'pointer',
                  textAlign: 'left',
                  transition: 'border-color 140ms ease, transform 120ms ease',
                }}
              >
                {/* Miniature App Window Preview */}
                <div
                  style={{
                    position: 'relative',
                    width: '100%',
                    height: 68,
                    borderRadius: 8,
                    overflow: 'hidden',
                    border: `1px solid ${card.line}`,
                    background: card.canvas,
                    display: 'flex',
                    marginBottom: 10,
                  }}
                >
                  {/* Left mini sidebar */}
                  <div
                    style={{
                      width: '24%',
                      height: '100%',
                      background: card.frame,
                      borderRight: `1px solid ${card.line}`,
                      padding: '8px 6px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 5,
                    }}
                  >
                    <div style={{ width: '55%', height: 4, borderRadius: 2, background: card.ink, opacity: 0.7 }} />
                    <div style={{ width: '75%', height: 3, borderRadius: 2, background: card.ink, opacity: 0.28 }} />
                    <div style={{ width: '65%', height: 3, borderRadius: 2, background: card.ink, opacity: 0.28 }} />
                    <div style={{ width: '70%', height: 3, borderRadius: 2, background: card.ink, opacity: 0.28 }} />
                  </div>
                  {/* Right mini canvas */}
                  <div style={{ flex: 1, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ width: '42%', height: 5, borderRadius: 99, background: card.accent }} />
                    <div style={{ width: '88%', height: 3.5, borderRadius: 99, background: card.ink, opacity: 0.24 }} />
                    <div style={{ width: '70%', height: 3.5, borderRadius: 99, background: card.ink, opacity: 0.24 }} />
                  </div>

                  {/* Diagonal dark overlay for System card */}
                  {card.isSystem && (
                    <div
                      style={{
                        position: 'absolute',
                        inset: 0,
                        background: '#161616',
                        clipPath: 'polygon(100% 0, 100% 100%, 0 100%)',
                        display: 'flex',
                        alignItems: 'flex-end',
                        justifyContent: 'flex-end',
                        padding: 6,
                        color: '#e5e5e2',
                      }}
                    >
                      <Monitor size={12} />
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', padding: '0 2px' }}>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 650, color: 'var(--ink)', lineHeight: 1.25 }}>
                      {card.name}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--ink-3)', marginTop: 1 }}>
                      {card.subtitle}
                    </div>
                  </div>
                  {isSelected && (
                    <span
                      style={{
                        width: 19,
                        height: 19,
                        borderRadius: '50%',
                        background: 'var(--ink)',
                        color: 'var(--canvas)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <Check size={11.5} strokeWidth={2.5} />
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      <div style={{ height: 1, background: 'var(--line-soft)' }} />

      {/* ─── Section 2: Accent Color Swatches (ANGU Circular Swatches) ─── */}
      <section>
        <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--ink)' }}>Color de acento</div>
          <div style={{ fontSize: 12.5, color: 'var(--ink-2)', marginTop: 2 }}>
            Define el color de enfoque para botones, enlaces activos, indicadores y resaltados.
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          {ANGU_ACCENTS.map(swatch => {
            const active = (settings.accentColor || '').toLowerCase() === swatch.color.toLowerCase();
            return (
              <button
                key={swatch.id}
                type="button"
                className="angu-swatch-circle"
                onClick={() => updateSettings({ accentColor: swatch.color })}
                title={swatch.label}
                aria-label={swatch.label}
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: '50%',
                  background: swatch.color,
                  border: active ? '2px solid var(--ink)' : '2px solid transparent',
                  boxShadow: active ? `0 0 0 2px var(--canvas), 0 0 0 4px ${swatch.color}` : 'inset 0 0 0 1px rgba(0,0,0,0.15)',
                  color: '#ffffff',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  padding: 0,
                  transition: 'transform 120ms ease',
                }}
              >
                {active && <Check size={13} strokeWidth={2.5} />}
              </button>
            );
          })}

          {/* Custom hex accent color input */}
          <WestColorPicker
            ariaLabel="Color de acento personalizado"
            title="Elegir color de acento personalizado"
            value={settings.accentColor || '#3576d0'}
            onChange={(hex) => updateSettings({ accentColor: hex })}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 7,
              padding: '4px 11px 4px 8px',
              borderRadius: 999,
              background: 'var(--surface-1)',
              border: '1px solid var(--line)',
              fontSize: 12,
              color: 'var(--ink-2)',
              cursor: 'pointer',
              marginLeft: 4,
            }}
          >
            <span
              style={{
                width: 14,
                height: 14,
                borderRadius: 4,
                background: settings.accentColor || '#3576d0',
                border: '1px solid rgba(255,255,255,0.2)',
                display: 'inline-block',
                flexShrink: 0,
              }}
            />
            <span>{activeAccentObj.label}</span>
          </WestColorPicker>
        </div>

        {/* ─── Custom Surface / Background Color + Live Mini-App Preview ─── */}
        {(() => {
          const surfacePresets = [
            { id: 'obsidian', label: 'Obsidiana', color: '#0b0c10' },
            { id: 'graphite', label: 'Grafito', color: '#14161a' },
            { id: 'midnight', label: 'Medianoche', color: '#0f172a' },
            { id: 'forest', label: 'Bosque', color: '#0f1b16' },
            { id: 'plum', label: 'Ciruela', color: '#1a1222' },
            { id: 'paper', label: 'Papel', color: '#f5f4ef' },
            { id: 'snow', label: 'Nieve', color: '#ffffff' },
          ];
          const previewAccent = settings.accentColor || '#3576d0';
          const effectiveBg = settings.useThreeColors && settings.surfaceColor
            ? settings.surfaceColor
            : settings.theme === 'claro'
              ? '#f4f4f1'
              : settings.theme === 'pastel'
                ? '#f6f2eb'
                : settings.theme === 'retro'
                  ? '#1a1612'
                  : settings.theme === 'vibrante'
                    ? '#121324'
                    : '#0f0f11';
          const hexClean = effectiveBg.replace('#', '');
          const pr = parseInt(hexClean.slice(0, 2) || '0f', 16);
          const pg = parseInt(hexClean.slice(2, 4) || '0f', 16);
          const pb = parseInt(hexClean.slice(4, 6) || '11', 16);
          const isDarkBg = (0.2126 * pr + 0.7152 * pg + 0.0722 * pb) / 255 < 0.5;
          const dir = isDarkBg ? 1 : -1;
          const clampC = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
          const liftBg = (amt: number) =>
            `rgb(${clampC(pr + dir * amt)}, ${clampC(pg + dir * amt)}, ${clampC(pb + dir * amt)})`;
          const previewCard = liftBg(10);
          const previewCardSub = liftBg(18);
          const previewInk = isDarkBg ? 'rgba(255,255,255,0.92)' : 'rgba(15,23,42,0.9)';
          const previewInk2 = isDarkBg ? 'rgba(255,255,255,0.55)' : 'rgba(15,23,42,0.55)';
          const previewLine = isDarkBg ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.1)';

          return (
            <div
              style={{
                marginTop: 18,
                padding: 16,
                borderRadius: 12,
                border: '1px solid var(--line)',
                background: 'var(--surface-1)',
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                gap: 16,
                alignItems: 'center',
              }}
            >
              {/* Left: Controls for Background/Surface + Accent */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <div>
                    <div style={{ fontSize: 13.5, fontWeight: 620, color: 'var(--ink)' }}>
                      Fondo y acento personalizados
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--ink-2)', marginTop: 2 }}>
                      Combina cualquier color de fondo con tu acento y mira el resultado al instante.
                    </div>
                  </div>
                  {settings.useThreeColors && (
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ height: 26, padding: '0 9px', fontSize: 11, flexShrink: 0 }}
                      onClick={() => updateSettings({ useThreeColors: false })}
                    >
                      Usar tema base
                    </button>
                  )}
                </div>

                {/* Quick background presets */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                  {surfacePresets.map(sp => {
                    const active = settings.useThreeColors && (settings.surfaceColor || '').toLowerCase() === sp.color.toLowerCase();
                    return (
                      <button
                        key={sp.id}
                        type="button"
                        className="angu-swatch-circle"
                        title={`Fondo ${sp.label}`}
                        aria-label={`Fondo ${sp.label}`}
                        onClick={() =>
                          updateSettings({
                            surfaceColor: sp.color,
                            useThreeColors: true,
                            appearanceMode: 'colors',
                            paletteImageKey: undefined,
                          })
                        }
                        style={{
                          width: 24,
                          height: 24,
                          borderRadius: 7,
                          background: sp.color,
                          border: active ? '2px solid var(--accent)' : '1px solid var(--line-strong)',
                          boxShadow: active ? '0 0 0 2px var(--canvas)' : 'none',
                          cursor: 'pointer',
                          padding: 0,
                        }}
                      />
                    );
                  })}
                </div>

                {/* Dual custom pickers */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <WestColorPicker
                    ariaLabel="Color de fondo personalizado"
                    value={effectiveBg}
                    onChange={(hex) =>
                      updateSettings({
                        surfaceColor: hex,
                        useThreeColors: true,
                        appearanceMode: 'colors',
                        paletteImageKey: undefined,
                      })
                    }
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '8px 11px',
                      borderRadius: 9,
                      background: 'var(--canvas)',
                      border: '1px solid var(--line)',
                      cursor: 'pointer',
                      width: '100%',
                    }}
                  >
                    <span style={{ fontSize: 12, fontWeight: 550, color: 'var(--ink)' }}>Fondo</span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                      <code style={{ fontSize: 10.5, color: 'var(--ink-3)', fontFamily: 'var(--font-mono)' }}>
                        {effectiveBg.toUpperCase()}
                      </code>
                      <span style={{ width: 18, height: 18, borderRadius: 5, background: effectiveBg, border: '1px solid rgba(255,255,255,0.2)', display: 'inline-block' }} />
                    </span>
                  </WestColorPicker>

                  <WestColorPicker
                    ariaLabel="Color de acento personalizado principal"
                    value={previewAccent}
                    onChange={(hex) => updateSettings({ accentColor: hex })}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '8px 11px',
                      borderRadius: 9,
                      background: 'var(--canvas)',
                      border: '1px solid var(--line)',
                      cursor: 'pointer',
                      width: '100%',
                    }}
                  >
                    <span style={{ fontSize: 12, fontWeight: 550, color: 'var(--ink)' }}>Acento</span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                      <code style={{ fontSize: 10.5, color: 'var(--ink-3)', fontFamily: 'var(--font-mono)' }}>
                        {previewAccent.toUpperCase()}
                      </code>
                      <span style={{ width: 18, height: 18, borderRadius: 5, background: previewAccent, border: '1px solid rgba(255,255,255,0.2)', display: 'inline-block' }} />
                    </span>
                  </WestColorPicker>
                </div>
              </div>

              {/* Right: Live Graphical Mini-App Theme Preview */}
              <div
                aria-label="Vista previa en vivo del tema"
                style={{
                  borderRadius: 10,
                  overflow: 'hidden',
                  border: `1px solid ${previewLine}`,
                  background: effectiveBg,
                  boxShadow: '0 6px 20px rgba(0,0,0,0.16)',
                  display: 'flex',
                  flexDirection: 'column',
                  height: 132,
                  userSelect: 'none',
                }}
              >
                {/* Mini top bar */}
                <div
                  style={{
                    height: 22,
                    padding: '0 10px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    borderBottom: `1px solid ${previewLine}`,
                    background: effectiveBg,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    <span style={{ width: 6, height: 6, borderRadius: '50%', background: previewAccent }} />
                    <span style={{ fontSize: 9.5, fontWeight: 650, color: previewInk, letterSpacing: '0.02em' }}>West</span>
                  </div>
                  <div style={{ width: 52, height: 8, borderRadius: 99, background: previewCardSub }} />
                  <div style={{ display: 'flex', gap: 4 }}>
                    <span style={{ width: 6, height: 6, borderRadius: 2, background: previewLine }} />
                    <span style={{ width: 6, height: 6, borderRadius: 2, background: previewLine }} />
                  </div>
                </div>

                {/* Mini body: sidebar + bento workspace */}
                <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '48px 1fr', minHeight: 0 }}>
                  <div
                    style={{
                      padding: 6,
                      borderRight: `1px solid ${previewLine}`,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    <div style={{ height: 10, borderRadius: 4, background: previewAccent, opacity: 0.9 }} />
                    <div style={{ height: 8, borderRadius: 4, background: previewCardSub, width: '82%' }} />
                    <div style={{ height: 8, borderRadius: 4, background: previewCardSub, width: '70%' }} />
                    <div style={{ height: 8, borderRadius: 4, background: previewCardSub, width: '88%' }} />
                  </div>
                  <div style={{ padding: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div
                      style={{
                        flex: 1,
                        borderRadius: 6,
                        background: previewCard,
                        border: `1px solid ${previewLine}`,
                        padding: '6px 8px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                      }}
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 3, flex: 1 }}>
                        <span style={{ fontSize: 9.5, fontWeight: 650, color: previewInk }}>Enfoque activo</span>
                        <div style={{ height: 4, borderRadius: 99, background: previewLine, overflow: 'hidden' }}>
                          <div style={{ width: '68%', height: '100%', background: previewAccent, borderRadius: 99 }} />
                        </div>
                      </div>
                      <span
                        style={{
                          fontSize: 8.5,
                          fontWeight: 650,
                          padding: '3px 7px',
                          borderRadius: 5,
                          background: previewAccent,
                          color: '#ffffff',
                        }}
                      >
                        Iniciar
                      </span>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, height: 32 }}>
                      <div style={{ borderRadius: 6, background: previewCard, border: `1px solid ${previewLine}`, padding: '4px 6px' }}>
                        <span style={{ fontSize: 8, color: previewInk2 }}>Horario</span>
                      </div>
                      <div style={{ borderRadius: 6, background: previewCard, border: `1px solid ${previewLine}`, padding: '4px 6px' }}>
                        <span style={{ fontSize: 8, color: previewInk2 }}>Mapa</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          );
        })()}
      </section>

      <div style={{ height: 1, background: 'var(--line-soft)' }} />

      {/* ─── Section 3: Interface, Reduce Motion, Sidebar & Typography ─── */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
          Interfaz y Navegación
        </div>

        {/* Reduce Motion Row */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, padding: '10px 0', borderBottom: '1px solid var(--line-soft)' }}>
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 560, color: 'var(--ink)' }}>Reducir movimiento</div>
            <div style={{ fontSize: 12, color: 'var(--ink-2)', marginTop: 2 }}>
              Simplifica las transiciones y animaciones de la interfaz para máxima inmediatez.
            </div>
          </div>
          <WestSelect
            ariaLabel="Reducir movimiento"
            value={settings.reduceMotion || 'system'}
            onChange={v => {
              const val = v as 'system' | 'on' | 'off';
              updateSettings({ reduceMotion: val });
              const shouldReduce =
                val === 'on' ||
                (val === 'system' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
              document.documentElement.setAttribute('data-reduce-motion', shouldReduce ? 'true' : 'false');
            }}
            options={[
              { value: 'system', label: 'Según el sistema' },
              { value: 'off', label: 'Animaciones activas' },
              { value: 'on', label: 'Reducir animaciones' },
            ]}
            style={{ height: 34, minWidth: 165 }}
          />
        </div>

        {/* Sidebar Mode Row */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, padding: '10px 0', borderBottom: '1px solid var(--line-soft)' }}>
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 560, color: 'var(--ink)' }}>Comportamiento de la barra lateral</div>
            <div style={{ fontSize: 12, color: 'var(--ink-2)', marginTop: 2 }}>
              Mantén la barra lateral siempre visible o haz que aparezca al acercar el cursor al borde izquierdo.
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            {(
              [
                ['pinned', 'Fija', PanelLeftOpen],
                ['auto', 'Automática', PanelLeftClose],
              ] as const
            ).map(([val, label, Icon]) => {
              const active = (settings.navigationMode || 'pinned') === val;
              return (
                <button
                  key={val}
                  type="button"
                  onClick={() => updateSettings({ navigationMode: val })}
                  className={active ? 'btn-primary' : 'btn-secondary'}
                  style={{ height: 31, padding: '0 11px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 }}
                >
                  <Icon size={13.5} /> {label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Panel Opacity Row */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, padding: '10px 0', borderBottom: '1px solid var(--line-soft)' }}>
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 560, color: 'var(--ink)' }}>
              Opacidad de paneles ({Math.round((settings.uiOpacity ?? 0.92) * 100)}%)
            </div>
            <div style={{ fontSize: 12, color: 'var(--ink-2)', marginTop: 2 }}>
              Controla la translucidez de las superficies cuando utilizas un fondo de pantalla.
            </div>
          </div>
          <input
            aria-label="Opacidad de los paneles"
            type="range"
            min="25"
            max="100"
            value={Math.round((settings.uiOpacity ?? 0.92) * 100)}
            onChange={e => updateSettings({ uiOpacity: Number(e.target.value) / 100 })}
            style={{ width: 168, accentColor: 'var(--accent)', cursor: 'pointer' }}
          />
        </div>

        {/* Typography & Time Format */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, padding: '10px 0', borderBottom: '1px solid var(--line-soft)' }}>
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 560, color: 'var(--ink)' }}>Tipografía principal</div>
            <div style={{ fontSize: 12, color: 'var(--ink-2)', marginTop: 2 }}>
              Fuente tipográfica empleada en toda la interfaz y en la lectura de apuntes.
            </div>
          </div>
          <WestSelect
            ariaLabel="Tipografía principal"
            value={settings.fontFamily.replace(/['"]/g, '').split(',')[0].trim()}
            onChange={val => updateSettings({ fontFamily: val })}
            options={['Geist', 'Geist Mono', 'Manrope', 'Inter', 'Inter Tight', 'IBM Plex Sans', 'JetBrains Mono', 'Segoe UI', 'Georgia'].map(font => ({
              value: font,
              label: font,
            }))}
            style={{ height: 34, minWidth: 175 }}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, padding: '10px 0' }}>
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 560, color: 'var(--ink)' }}>Formato de reloj</div>
            <div style={{ fontSize: 12, color: 'var(--ink-2)', marginTop: 2 }}>
              Visualización de horas en toda la aplicación: barra superior, Inicio, horario y planificador.
            </div>
          </div>
          <WestSelect
            ariaLabel="Formato de hora del espacio"
            value={settings.timeFormat || '24h'}
            onChange={val => updateSettings({ timeFormat: val as '12h' | '24h' })}
            options={[
              { value: '24h', label: '24 horas (14:30)' },
              { value: '12h', label: '12 horas (2:30 PM)' },
            ]}
            style={{ height: 34, minWidth: 165 }}
          />
        </div>
      </section>

      <div style={{ height: 1, background: 'var(--line-soft)' }} />

      {/* ─── Section 4: Advanced 3-Color Studio & Custom Wallpaper/Video ─── */}
      <section className="angu-block" style={{ padding: 18 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 14, flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 650, color: 'var(--ink)', display: 'flex', alignItems: 'center', gap: 7 }}>
              <Sparkles size={14} style={{ color: 'var(--accent)' }} /> Estudio Avanzado: Paleta de 3 Colores y Fondos
            </div>
            <div style={{ fontSize: 12, color: 'var(--ink-2)', marginTop: 2 }}>
              Personaliza una combinación de tres colores o utiliza una imagen/video de fondo con armonización automática.
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className={mode === 'colors' ? 'btn-primary' : 'btn-secondary'}
              style={{ height: 30, padding: '0 11px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 }}
              onClick={() => updateSettings({ appearanceMode: 'colors' })}
            >
              <Palette size={13.5} /> Paleta 3 Colores
            </button>
            <button
              type="button"
              className={mode === 'image' ? 'btn-primary' : 'btn-secondary'}
              style={{ height: 30, padding: '0 11px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 }}
              onClick={() =>
                updateSettings({
                  appearanceMode: 'image',
                  paletteImageKey: mode === 'image' ? settings.paletteImageKey : undefined,
                })
              }
            >
              <ImageIcon size={13.5} /> Fondo Multimedia
            </button>
          </div>
        </div>

        {mode === 'colors' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <WorkspaceAppearance />
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10 }}>
              {colorFields.map(([field, label]) => (
                <WestColorPicker
                  key={field}
                  ariaLabel={'Color de ' + label.toLocaleLowerCase()}
                  value={settings[field] || '#8098a0'}
                  onChange={(hex) =>
                    updateSettings({
                      [field]: hex,
                      useThreeColors: true,
                      paletteImageKey: undefined,
                    })
                  }
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '8px 12px',
                    borderRadius: 8,
                    background: 'var(--surface-1)',
                    border: '1px solid var(--line)',
                    fontSize: 12.5,
                    cursor: 'pointer',
                    width: '100%',
                    color: 'var(--ink)',
                  }}
                >
                  <span style={{ fontWeight: 540 }}>{label}</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <code style={{ fontSize: 11, color: 'var(--ink-2)', fontFamily: 'var(--font-mono)' }}>
                      {(settings[field] || '#8098a0').toUpperCase()}
                    </code>
                    <span
                      style={{
                        width: 20,
                        height: 20,
                        borderRadius: 6,
                        background: settings[field] || '#8098a0',
                        border: '1px solid rgba(255,255,255,0.2)',
                        display: 'inline-block',
                      }}
                    />
                  </div>
                </WestColorPicker>
              ))}
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <button className="btn-secondary" style={{ height: 32, padding: '0 12px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => void pickImage()}>
                <Upload size={14} /> Elegir imagen de fondo
              </button>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={settings.autoWallpaperTheme !== false}
                  onChange={e =>
                    updateSettings({
                      autoWallpaperTheme: e.target.checked,
                      paletteImageKey: undefined,
                    })
                  }
                />
                Armonizar colores automáticamente con el fondo
              </label>
              {settings.autoWallpaperTheme !== false && settings.backgroundImage && (
                <span role="status" style={{ fontSize: 12, color: 'var(--accent)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  {paletteState === 'loading'
                    ? 'Armonizando…'
                    : paletteState === 'ready'
                      ? (
                        <>
                          <Check size={13} /> Paleta aplicada
                        </>
                      )
                      : paletteState === 'error'
                        ? 'Prueba otra imagen'
                        : ''}
                </span>
              )}
            </div>

            <input
              ref={input}
              hidden
              type="file"
              accept="image/png,image/jpeg,image/webp,image/avif"
              aria-label="Archivo de imagen de fondo"
              onChange={e => {
                const file = e.target.files?.[0];
                if (!file) return;
                if (file.size > 5000000) {
                  toast.error('Usa una imagen de hasta 5 MB.');
                  return;
                }
                const reader = new FileReader();
                reader.onload = () => {
                  const currentOpacity = settings.uiOpacity ?? 0.85;
                  updateSettings({
                    backgroundImage: String(reader.result),
                    backgroundImagePath: undefined,
                    appearanceMode: 'image',
                    paletteImageKey: undefined,
                    ...(currentOpacity >= 0.85 ? { uiOpacity: 0.68 } : {}),
                  });
                };
                reader.readAsDataURL(file);
                e.target.value = '';
              }}
            />

            {settings.backgroundImage && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <img
                  src={settings.backgroundImage}
                  alt="Fondo seleccionado"
                  style={{ width: 120, height: 68, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--line)' }}
                />
                <button
                  className="btn-secondary"
                  style={{ height: 30, padding: '0 12px', fontSize: 12 }}
                  onClick={() =>
                    updateSettings({
                      backgroundImage: undefined,
                      backgroundImagePath: undefined,
                      paletteImageKey: undefined,
                    })
                  }
                >
                  Quitar imagen
                </button>
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                <span>Ajuste de imagen</span>
                <WestSelect
                  ariaLabel="Ajuste del fondo"
                  compact
                  value={settings.backgroundSize || 'cover'}
                  onChange={val =>
                    updateSettings({
                      backgroundSize: val as 'cover' | 'contain' | 'fill' | 'tile',
                    })
                  }
                  options={[
                    { value: 'cover', label: 'Cubrir' },
                    { value: 'contain', label: 'Contener' },
                    { value: 'fill', label: 'Llenar' },
                    { value: 'tile', label: 'Mosaico' },
                  ]}
                  style={{ width: '100%' }}
                />
              </div>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12, color: 'var(--ink-2)' }}>
                <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Opacidad de paneles</span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--ink-3)' }}>
                    {Math.round((settings.uiOpacity ?? 0.72) * 100)}%
                  </span>
                </span>
                <input
                  aria-label="Opacidad de paneles con fondo"
                  type="range"
                  min="25"
                  max="100"
                  value={Math.round((settings.uiOpacity ?? 0.72) * 100)}
                  onChange={e => updateSettings({ uiOpacity: Number(e.target.value) / 100 })}
                  style={{ width: '100%', accentColor: 'var(--accent)', cursor: 'pointer' }}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12, color: 'var(--ink-2)' }}>
                <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Oscurecimiento</span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--ink-3)' }}>
                    {settings.backgroundOverlay ?? 18}%
                  </span>
                </span>
                <input
                  aria-label="Oscurecimiento del fondo"
                  type="range"
                  min="0"
                  max="80"
                  value={settings.backgroundOverlay ?? 18}
                  onChange={e => updateSettings({ backgroundOverlay: Number(e.target.value) })}
                  style={{ width: '100%', accentColor: 'var(--accent)', cursor: 'pointer' }}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12, color: 'var(--ink-2)' }}>
                <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Brillo</span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--ink-3)' }}>
                    {settings.backgroundBrightness ?? 100}%
                  </span>
                </span>
                <input
                  aria-label="Brillo del fondo"
                  type="range"
                  min="50"
                  max="150"
                  value={settings.backgroundBrightness ?? 100}
                  onChange={e => updateSettings({ backgroundBrightness: Number(e.target.value) })}
                  style={{ width: '100%', accentColor: 'var(--accent)', cursor: 'pointer' }}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12, color: 'var(--ink-2)' }}>
                <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Desenfoque</span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--ink-3)' }}>
                    {settings.backgroundBlur ?? 0}px
                  </span>
                </span>
                <input
                  aria-label="Suavizado del fondo"
                  type="range"
                  min="0"
                  max="20"
                  value={settings.backgroundBlur ?? 0}
                  onChange={e => updateSettings({ backgroundBlur: Number(e.target.value) })}
                  style={{ width: '100%', accentColor: 'var(--accent)', cursor: 'pointer' }}
                />
              </label>
            </div>

            <details
              style={{
                marginTop: 6,
                padding: '10px 12px',
                borderRadius: 10,
                border: '1px solid var(--line-soft)',
                background: 'var(--surface-1)',
              }}
            >
              <summary style={{ fontSize: 12.5, fontWeight: 560, cursor: 'pointer', color: 'var(--ink)' }}>
                Fondo animado / vídeo en movimiento
              </summary>
              <div style={{ marginTop: 12 }}>
                <BackgroundMotionControls />
              </div>
            </details>
          </div>
        )}
      </section>

      {/* Navegación y barra lateral */}
      <PerformanceSettings />
      <section className="bento-card" data-settings-title="Barra lateral" style={{ padding: '18px 20px', border: '1px solid var(--border-subtle)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14, flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 13.5, fontWeight: 620, color: 'var(--ink)' }}>Barra lateral compacta</div>
          <div style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 2 }}>
            Contrae el menú lateral para ganar espacio de trabajo (también con Ctrl + B).
          </div>
        </div>
        <label style={{ position: 'relative', width: 40, height: 22, borderRadius: 11, background: settings.navigationCollapsed ? 'var(--accent)' : 'var(--bg-deep)', border: '1px solid var(--border-default)', cursor: 'pointer', flexShrink: 0, display: 'flex', alignItems: 'center', padding: 2, transition: 'all 180ms ease' }}>
          <div style={{ width: 16, height: 16, borderRadius: '50%', background: '#fff', transform: settings.navigationCollapsed ? 'translateX(18px)' : 'translateX(0)', transition: 'transform 180ms ease', boxShadow: '0 1px 3px rgba(0,0,0,0.25)' }} />
          <input
            type="checkbox"
            aria-label="Barra lateral compacta"
            checked={!!settings.navigationCollapsed}
            onChange={e => updateSettings({ navigationCollapsed: e.target.checked })}
            style={{ display: 'none' }}
          />
        </label>
      </section>
    </div>
  );
}
