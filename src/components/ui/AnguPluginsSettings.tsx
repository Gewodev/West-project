import React from 'react';
import {
  Blocks,
  Check,
  Plus,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  Home,
  Clock,
  ListTodo,
  NotebookPen,
  Layers,
  Calendar,
  Music,
  Bot,
  Presentation,
  AudioLines,
} from 'lucide-react';
import { usePluginsStore, type WorkspacePluginDef } from '../../lib/pluginsStore';
import toast from 'react-hot-toast';

const ICON_MAP: Partial<Record<WorkspacePluginDef['iconName'], React.ComponentType<any>>> = {
  Home,
  Clock,
  ListTodo,
  NotebookPen,
  Layers,
  Calendar,
  Music,
  Bot,
  Presentation,
  AudioLines,
};

export default function AnguPluginsSettings() {
  const { catalog, isInstalled, togglePlugin, moveSidebarBlock, resetPluginConfig, resetDefaults } = usePluginsStore();

  const coreModules = catalog.filter(p => p.isCore);
  const marketplacePlugins = catalog.filter(p => !p.isCore && p.featured);

  const renderRow = (plugin: WorkspacePluginDef) => {
    const Icon = ICON_MAP[plugin.iconName] || Blocks;
    const isComingSoon = Boolean(plugin.comingSoon);
    const installed = !isComingSoon && isInstalled(plugin.id);
    const globalIdx = catalog.findIndex(item => item.id === plugin.id);

    return (
      <div
        key={plugin.id}
        className="angu-block"
        style={{
          padding: '10px 12px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          background: installed ? 'var(--canvas)' : 'var(--surface-1)',
          opacity: isComingSoon ? 0.72 : 1,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 11, minWidth: 0 }}>
          <div
            style={{
              width: 30,
              height: 30,
              borderRadius: 7,
              background: 'var(--surface-1)',
              border: '1px solid var(--line)',
              color: installed ? 'var(--ink)' : 'var(--ink-3)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Icon size={14.5} strokeWidth={1.65} />
          </div>

          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 13, fontWeight: 560, color: 'var(--ink)' }}>{plugin.title}</span>
              {!isComingSoon && (
                <span style={{ fontSize: 10.5, fontFamily: 'var(--font-mono)', color: 'var(--ink-3)' }}>
                  v{plugin.version}
                </span>
              )}
              <span
                style={{
                  fontSize: 10,
                  padding: '0 6px',
                  height: 17,
                  display: 'inline-flex',
                  alignItems: 'center',
                  borderRadius: 99,
                  border: '1px solid var(--line)',
                  color: isComingSoon ? 'var(--ink-2)' : installed ? 'var(--ink-2)' : 'var(--ink-3)',
                }}
              >
                {isComingSoon ? 'Próximamente' : installed ? 'Activo' : 'Inactivo'}
              </span>
            </div>
            <div
              style={{
                fontSize: 11.5,
                color: 'var(--ink-3)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {plugin.subtitle}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
          {!isComingSoon && plugin.settingsSchema && plugin.settingsSchema.length > 0 && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                resetPluginConfig(plugin.id);
                toast.success(`Valores de ${plugin.title} restaurados`);
              }}
              title="Restaurar valores del plugin"
              style={{
                height: 27,
                minHeight: 27,
                width: 27,
                padding: 0,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <RotateCcw size={11.5} />
            </button>
          )}
          {!isComingSoon && (
            <>
              <button
                type="button"
                className="btn-secondary"
                disabled={globalIdx <= 0}
                onClick={() => moveSidebarBlock(plugin.id, 'up')}
                title="Mover arriba"
                style={{
                  height: 27,
                  minHeight: 27,
                  width: 27,
                  padding: 0,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: globalIdx <= 0 ? 0.35 : 1,
                }}
              >
                <ArrowUp size={12} />
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={globalIdx < 0 || globalIdx >= catalog.length - 1}
                onClick={() => moveSidebarBlock(plugin.id, 'down')}
                title="Mover abajo"
                style={{
                  height: 27,
                  minHeight: 27,
                  width: 27,
                  padding: 0,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: globalIdx < 0 || globalIdx >= catalog.length - 1 ? 0.35 : 1,
                }}
              >
                <ArrowDown size={12} />
              </button>
            </>
          )}
          <button
            type="button"
            disabled={plugin.id === 'inicio' || isComingSoon}
            onClick={() => {
              if (!isComingSoon) togglePlugin(plugin.id);
            }}
            className="btn-secondary"
            style={{
              height: 27,
              minHeight: 27,
              padding: '0 10px',
              fontSize: 11.5,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              minWidth: 96,
              justifyContent: 'center',
              opacity: isComingSoon ? 0.6 : 1,
              cursor: isComingSoon ? 'not-allowed' : undefined,
            }}
          >
            {isComingSoon ? (
              'Próximamente'
            ) : installed ? (
              <>
                <Check size={12} style={{ color: 'var(--success)' }} /> Agregado
              </>
            ) : (
              <>
                <Plus size={12} /> Agregar
              </>
            )}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--ink)' }}>
            Módulos y plugins en barra lateral
          </div>
          <div style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 2 }}>
            Activa, ordena u oculta los bloques base y plugins oficiales de West.
          </div>
        </div>
        <button
          type="button"
          className="btn-secondary"
          style={{
            height: 30,
            minHeight: 30,
            padding: '0 11px',
            fontSize: 12,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
          }}
          onClick={() => {
            resetDefaults();
            toast.success('Bloques restaurados por defecto');
          }}
        >
          <RotateCcw size={12.5} /> Restaurar orden
        </button>
      </div>

      <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div
          style={{
            fontSize: 11,
            fontWeight: 600,
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
            color: 'var(--ink-3)',
          }}
        >
          Módulos predeterminados ({coreModules.length})
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {coreModules.map(renderRow)}
        </div>
      </section>

      <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div
          style={{
            fontSize: 11,
            fontWeight: 600,
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
            color: 'var(--ink-3)',
          }}
        >
          Plugins ({marketplacePlugins.length})
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {marketplacePlugins.map(renderRow)}
        </div>
      </section>
    </div>
  );
}
