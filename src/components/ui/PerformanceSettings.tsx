import { useEffect } from 'react';
import { Cpu, Feather, Sparkles, SlidersHorizontal } from 'lucide-react';
import { useAppSlice } from '../../store/AppContext';
import {
  initHardwareProfile,
  setPerformanceMode,
  usePerformanceProfile,
  type PerformanceMode,
} from '../../lib/performanceProfile';

const MODES: {
  id: PerformanceMode;
  label: string;
  desc: string;
  Icon: typeof Cpu;
}[] = [
  {
    id: 'auto',
    label: 'Automático (según RAM)',
    desc: 'Detecta la memoria RAM y el procesador del equipo para elegir el perfil ideal.',
    Icon: SlidersHorizontal,
  },
  {
    id: 'fluid',
    label: 'Fluido (bajo consumo)',
    desc: 'Para laptops de 4–8 GB RAM: sin capas blur costosas, Canvas 720p H.264 y animaciones ligeras.',
    Icon: Feather,
  },
  {
    id: 'stylized',
    label: 'Estilizado (optimizado)',
    desc: 'Efectos completos y fondos dinámicos con composición GPU optimizada sin saltos.',
    Icon: Sparkles,
  },
];

export default function PerformanceSettings() {
  const { settings, updateSettings } = useAppSlice(['settings', 'updateSettings']);
  const perf = usePerformanceProfile();

  useEffect(() => {
    void initHardwareProfile();
  }, []);

  const selectedMode: PerformanceMode = settings.performanceMode || perf.mode || 'auto';
  const activeTierLabel = perf.tier === 'fluid' ? 'Fluido activo' : 'Estilizado activo';
  const recommendedLabel = perf.hardware.recommendedTier === 'fluid' ? 'Fluido' : 'Estilizado';

  const handleSelect = (mode: PerformanceMode) => {
    setPerformanceMode(mode);
    updateSettings({ performanceMode: mode });
  };

  return (
    <section
      className="bento-card mcp-settings"
      data-settings-title="Rendimiento y memoria RAM"
      aria-labelledby="perf-settings-heading"
    >
      <div className="mcp-card-heading" style={{ justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
          <span className="mcp-mark">
            <Cpu size={19} />
          </span>
          <div style={{ minWidth: 0 }}>
            <h3 id="perf-settings-heading">Rendimiento y memoria RAM</h3>
            <p>
              {perf.hardware.source === 'native'
                ? `RAM detectada: ${perf.hardware.totalRamGb.toFixed(1)} GB (${perf.hardware.availableRamGb.toFixed(1)} GB libres) · ${perf.hardware.logicalCores} núcleos · Sugerido: ${recommendedLabel}`
                : `Estimación del navegador: ~${perf.hardware.totalRamGb} GB RAM · ${perf.hardware.logicalCores} núcleos · Sugerido: ${recommendedLabel}`}
            </p>
          </div>
        </div>
        <span
          data-testid="perf-active-tier-badge"
          style={{
            fontSize: 11,
            fontWeight: 620,
            padding: '4px 10px',
            borderRadius: 999,
            border: perf.tier === 'fluid'
              ? '1px solid rgba(16, 185, 129, 0.35)'
              : '1px solid color-mix(in srgb, var(--accent) 35%, var(--line))',
            background: perf.tier === 'fluid'
              ? 'rgba(16, 185, 129, 0.12)'
              : 'color-mix(in srgb, var(--accent) 12%, var(--surface-1))',
            color: perf.tier === 'fluid' ? '#10B981' : 'var(--accent)',
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
        >
          {activeTierLabel}
        </span>
      </div>

      <div
        role="radiogroup"
        aria-label="Perfil de rendimiento"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: 10,
          marginTop: 4,
        }}
      >
        {MODES.map(({ id, label, desc, Icon }) => {
          const active = selectedMode === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={active}
              data-perf-option={id}
              onClick={() => handleSelect(id)}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-start',
                gap: 6,
                padding: '12px 13px',
                borderRadius: 10,
                border: active
                  ? '1.5px solid var(--accent)'
                  : '1px solid var(--line)',
                background: active
                  ? 'color-mix(in srgb, var(--accent) 10%, var(--canvas))'
                  : 'var(--surface-1)',
                color: 'var(--ink)',
                textAlign: 'left',
                cursor: 'pointer',
                transition: 'border-color 140ms ease, background-color 140ms ease',
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 12.5, fontWeight: 620 }}>
                <Icon size={14} style={{ color: active ? 'var(--accent)' : 'var(--ink-2)', flexShrink: 0 }} />
                <span>{label}</span>
              </span>
              <span style={{ fontSize: 11.5, lineHeight: 1.4, color: 'var(--ink-3)' }}>
                {desc}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
