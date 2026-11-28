import React, { useState, useEffect } from 'react';
import { useAppSlice } from '../../store/AppContext';
import {
  Music2,
  SlidersHorizontal,
  Circle,
  Waves,
  Sparkles,
  Disc3,
  BarChart3,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import './music-visualizer.css';

const MODES = [
  { id: 'orb' as const, icon: Circle, label: 'Orbe', desc: 'Aura orgánica que respira con el pulso' },
  { id: 'waves' as const, icon: Waves, label: 'Ondas', desc: 'Trazos suaves que acompañan la melodía' },
  { id: 'particles' as const, icon: Sparkles, label: 'Partículas', desc: 'Destellos sutiles sincronizados al ritmo' },
  { id: 'radial' as const, icon: Disc3, label: 'Radial', desc: 'Anillos concéntricos minimalistas' },
  { id: 'bars' as const, icon: BarChart3, label: 'Barras', desc: 'Ecualizador limpio de frecuencias' },
];

const COLOR_SCHEMES = [
  { id: 'monochrome' as const, label: 'Monocromo', dots: ['#e4e4e7', '#a1a1aa', '#52525b'] },
  { id: 'ocean' as const, label: 'Océano', dots: ['#38bdf8', '#2563eb', '#0f766e'] },
  { id: 'fire' as const, label: 'Ámbar', dots: ['#f59e0b', '#ea580c', '#dc2626'] },
  { id: 'forest' as const, label: 'Bosque', dots: ['#34d399', '#10b981', '#047857'] },
  { id: 'cosmic' as const, label: 'Índigo', dots: ['#a78bfa', '#7c3aed', '#4f46e5'] },
  { id: 'rainbow' as const, label: 'Espectro', dots: ['#fb7185', '#fbbf24', '#38bdf8'] },
];

const DEFAULT_VIS = {
  enabled: true,
  mode: 'orb' as const,
  colorScheme: 'monochrome' as const,
  sensitivity: 1.0,
  smoothing: 0.8,
  showBeatPulse: true,
  showFrequencyBars: false,
  particleCount: 200,
  orbComplexity: 3,
  showOnCover: true,
  showOnLyrics: true,
};

export default function MusicVisualizerSettings() {
  const { settings, updateSettings } = useAppSlice(['settings', 'updateSettings']);

  const mergedInitial = {
    ...DEFAULT_VIS,
    ...(settings.musicVisualizer || {}),
  };

  const [localSettings, setLocalSettings] = useState(mergedInitial);
  const [showAdvanced, setShowAdvanced] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      updateSettings({ musicVisualizer: localSettings });
    }, 220);
    return () => window.clearTimeout(timer);
  }, [localSettings, updateSettings]);

  const handleChange = <K extends keyof typeof localSettings>(
    key: K,
    value: (typeof localSettings)[K]
  ) => {
    setLocalSettings(prev => ({ ...prev, [key]: value }));
  };

  return (
    <section className="angu-block music-vis-card" aria-label="Visualizador musical">
      {/* Header row with switch */}
      <div className="music-vis-header">
        <div className="music-vis-title-wrap">
          <span className="music-vis-icon-badge" aria-hidden="true">
            <Music2 size={15} strokeWidth={1.75} />
          </span>
          <div className="music-vis-headings">
            <h3>Visualizador musical</h3>
            <p>Respuesta visual sutil al ritmo en portada y pantalla de letra.</p>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={localSettings.enabled}
          aria-label="Activar visualizador musical"
          className={`music-vis-switch ${localSettings.enabled ? 'is-on' : ''}`}
          onClick={() => handleChange('enabled', !localSettings.enabled)}
        >
          <span className="music-vis-switch-thumb" />
        </button>
      </div>

      {!localSettings.enabled ? (
        <p className="music-vis-muted-note">
          Desactivado. Actívalo para personalizar estilo, paleta y respuesta al audio.
        </p>
      ) : (
        <div className="music-vis-body">
          {/* Visibility toggles */}
          <div className="music-vis-checks">
            <label className="music-vis-check-row">
              <input
                type="checkbox"
                checked={localSettings.showOnCover}
                onChange={e => handleChange('showOnCover', e.target.checked)}
              />
              <div>
                <span className="music-vis-check-title">Mostrar en vista de portada</span>
                <span className="music-vis-check-sub">Acompaña la reproducción en el visor principal</span>
              </div>
            </label>
            <label className="music-vis-check-row">
              <input
                type="checkbox"
                checked={localSettings.showOnLyrics}
                onChange={e => handleChange('showOnLyrics', e.target.checked)}
              />
              <div>
                <span className="music-vis-check-title">Mostrar junto a letras sincronizadas</span>
                <span className="music-vis-check-sub">Atmósfera suave detrás de la letra activa</span>
              </div>
            </label>
          </div>

          {/* Style selector */}
          <div className="music-vis-section">
            <div className="music-vis-section-label">Estilo visual</div>
            <div className="music-vis-modes">
              {MODES.map(mode => {
                const Icon = mode.icon;
                const active = localSettings.mode === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    className={`music-vis-mode-btn ${active ? 'is-active' : ''}`}
                    onClick={() => handleChange('mode', mode.id)}
                  >
                    <Icon size={15} strokeWidth={1.7} />
                    <span className="music-vis-mode-name">{mode.label}</span>
                    <span className="music-vis-mode-desc">{mode.desc}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Palette selector */}
          <div className="music-vis-section">
            <div className="music-vis-section-label">Paleta cromática</div>
            <div className="music-vis-palettes">
              {COLOR_SCHEMES.map(scheme => {
                const active = localSettings.colorScheme === scheme.id;
                return (
                  <button
                    key={scheme.id}
                    type="button"
                    className={`music-vis-palette-btn ${active ? 'is-active' : ''}`}
                    onClick={() => handleChange('colorScheme', scheme.id)}
                  >
                    <span className="music-vis-dots" aria-hidden="true">
                      {scheme.dots.map((hex, i) => (
                        <span key={i} style={{ background: hex }} />
                      ))}
                    </span>
                    <span>{scheme.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Core sliders */}
          <div className="music-vis-sliders">
            <label className="music-vis-slider-field">
              <div className="music-vis-slider-head">
                <span>Sensibilidad al ritmo</span>
                <span className="music-vis-slider-val">{Math.round(localSettings.sensitivity * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.2}
                max={2.0}
                step={0.1}
                value={localSettings.sensitivity}
                onChange={e => handleChange('sensitivity', parseFloat(e.target.value))}
                className="music-vis-range"
              />
            </label>

            <label className="music-vis-slider-field">
              <div className="music-vis-slider-head">
                <span>Suavizado de movimiento</span>
                <span className="music-vis-slider-val">{Math.round(localSettings.smoothing * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.1}
                max={0.95}
                step={0.05}
                value={localSettings.smoothing}
                onChange={e => handleChange('smoothing', parseFloat(e.target.value))}
                className="music-vis-range"
              />
            </label>
          </div>

          {/* Quick intensity profiles + advanced toggle */}
          <div className="music-vis-footer">
            <div className="music-vis-profiles" role="group" aria-label="Perfiles rápidos">
              <button
                type="button"
                className="btn-secondary music-vis-profile-btn"
                onClick={() =>
                  setLocalSettings(prev => ({
                    ...prev,
                    mode: 'orb',
                    sensitivity: 0.7,
                    smoothing: 0.88,
                    showBeatPulse: true,
                    showFrequencyBars: false,
                  }))
                }
              >
                Sutil
              </button>
              <button
                type="button"
                className="btn-secondary music-vis-profile-btn"
                onClick={() =>
                  setLocalSettings(prev => ({
                    ...prev,
                    mode: 'waves',
                    sensitivity: 1.0,
                    smoothing: 0.8,
                    showBeatPulse: true,
                    showFrequencyBars: false,
                  }))
                }
              >
                Equilibrado
              </button>
              <button
                type="button"
                className="btn-secondary music-vis-profile-btn"
                onClick={() =>
                  setLocalSettings(prev => ({
                    ...prev,
                    mode: 'bars',
                    sensitivity: 1.4,
                    smoothing: 0.65,
                    showBeatPulse: true,
                    showFrequencyBars: true,
                  }))
                }
              >
                Dinámico
              </button>
            </div>

            <button
              type="button"
              className="unstyled-btn music-vis-advanced-toggle"
              onClick={() => setShowAdvanced(prev => !prev)}
            >
              <SlidersHorizontal size={12.5} />
              <span>Ajustes finos</span>
              {showAdvanced ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>
          </div>

          {showAdvanced && (
            <div className="music-vis-advanced">
              <div className="music-vis-checks">
                <label className="music-vis-check-row">
                  <input
                    type="checkbox"
                    checked={localSettings.showBeatPulse}
                    onChange={e => handleChange('showBeatPulse', e.target.checked)}
                  />
                  <div>
                    <span className="music-vis-check-title">Pulso en golpes de ritmo</span>
                    <span className="music-vis-check-sub">Expansión suave en los graves</span>
                  </div>
                </label>
                <label className="music-vis-check-row">
                  <input
                    type="checkbox"
                    checked={localSettings.showFrequencyBars}
                    onChange={e => handleChange('showFrequencyBars', e.target.checked)}
                  />
                  <div>
                    <span className="music-vis-check-title">Barras de frecuencia adicionales</span>
                    <span className="music-vis-check-sub">Superpone un ecualizador discreto en el borde inferior</span>
                  </div>
                </label>
              </div>

              {localSettings.mode === 'particles' && (
                <label className="music-vis-slider-field">
                  <div className="music-vis-slider-head">
                    <span>Densidad de partículas</span>
                    <span className="music-vis-slider-val">{localSettings.particleCount}</span>
                  </div>
                  <input
                    type="range"
                    min={60}
                    max={400}
                    step={20}
                    value={localSettings.particleCount}
                    onChange={e => handleChange('particleCount', parseInt(e.target.value, 10))}
                    className="music-vis-range"
                  />
                </label>
              )}

              {localSettings.mode === 'orb' && (
                <label className="music-vis-slider-field">
                  <div className="music-vis-slider-head">
                    <span>Complejidad orgánica del orbe</span>
                    <span className="music-vis-slider-val">Nivel {localSettings.orbComplexity}</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={5}
                    step={1}
                    value={localSettings.orbComplexity}
                    onChange={e => handleChange('orbComplexity', parseInt(e.target.value, 10))}
                    className="music-vis-range"
                  />
                </label>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}