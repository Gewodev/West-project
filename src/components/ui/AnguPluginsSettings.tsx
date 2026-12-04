import React, { useState } from 'react';
import {
  Blocks,
  Check,
  Plus,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  GripVertical,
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
  Activity,
  BarChart3,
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
  Activity,
  BarChart3,
};

export default function AnguPluginsSettings() {
  const {
    catalog,
    sidebarBlocks,
    isInstalled,
    togglePlugin,
    moveVisibleSidebarBlock,
    reorderSidebarBlocks,
    resetPluginConfig,
    resetDefaults,
  } = usePluginsStore();

  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  const visibleSidebarIds = sidebarBlocks.map(p => p.id);
  const coreModules = catalog.filter(p => p.isCore);
  const marketplacePlugins = catalog.filter(p => !p.isCore && p.featured);

  const handleDropOn = (targetId: string) => {
    const srcId = draggedId;
    setDraggedId(null);
    setDragOverId(null);
    if (!srcId || srcId === targetId) return;
    const fromIdx = visibleSidebarIds.indexOf(srcId);
    const toIdx = visibleSidebarIds.indexOf(targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    const next = [...visibleSidebarIds];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    reorderSidebarBlocks(next);
  };

  const renderRow = (plugin: WorkspacePluginDef) => {
    const Icon = ICON_MAP[plugin.iconName] || Blocks;
    const isComingSoon = Boolean(plugin.comingSoon);
    const installed = !isComingSoon && isInstalled(plugin.id);
    const visIdx = visibleSidebarIds.indexOf(plugin.id);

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
          {installed && visIdx !== -1 && (
            <>
              <button
                type="button"
                className="btn-secondary"
                disabled={visIdx <= 0}
                onClick={() => moveVisibleSidebarBlock(plugin.id, 'up', visibleSidebarIds)}
                title="Subir en la barra lateral"
                style={{
                  height: 27,
                  minHeight: 27,
                  width: 27,
                  padding: 0,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: visIdx <= 0 ? 0.35 : 1,
                }}
              >
                <ArrowUp size={12} />
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={visIdx >= visibleSidebarIds.length - 1}
                onClick={() => moveVisibleSidebarBlock(plugin.id, 'down', visibleSidebarIds)}
                title="Bajar en la barra lateral"
                style={{
                  height: 27,
                  minHeight: 27,
                  width: 27,
                  padding: 0,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: visIdx >= visibleSidebarIds.length - 1 ? 0.35 : 1,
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
            Arrastra o usa las flechas para ordenar la barra lateral. El orden se guarda automáticamente.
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
            toast.success('Orden y bloques restaurados por defecto');
          }}
        >
          <RotateCcw size={12.5} /> Restaurar orden
        </button>
      </div>

      {/* Live sidebar order list (drag & drop + instant up/down) */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: 11,
            fontWeight: 600,
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
            color: 'var(--ink-3)',
          }}
        >
          <span>Orden en la barra lateral ({sidebarBlocks.length})</span>
          <span style={{ fontSize: 10.5, fontWeight: 450, textTransform: 'none', letterSpacing: 0 }}>
            También puedes arrastrar directamente en la barra lateral
          </span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {sidebarBlocks.map((plugin, idx) => {
            const Icon = ICON_MAP[plugin.iconName] || Blocks;
            const isDragging = draggedId === plugin.id;
            const isOver = dragOverId === plugin.id && draggedId !== plugin.id;
            return (
              <div
                key={`order-${plugin.id}`}
                draggable
                onDragStart={e => {
                  setDraggedId(plugin.id);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', plugin.id);
                }}
                onDragOver={e => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (draggedId && draggedId !== plugin.id) setDragOverId(plugin.id);
                }}
                onDragLeave={() => {
                  if (dragOverId === plugin.id) setDragOverId(null);
                }}
                onDrop={e => {
                  e.preventDefault();
                  handleDropOn(plugin.id);
                }}
                onDragEnd={() => {
                  setDraggedId(null);
                  setDragOverId(null);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  padding: '7px 10px',
                  borderRadius: 9,
                  border: isOver ? '1px solid var(--accent)' : '1px solid var(--line)',
                  background: isOver ? 'color-mix(in srgb, var(--accent) 10%, var(--canvas))' : 'var(--canvas)',
                  opacity: isDragging ? 0.45 : 1,
                  cursor: 'grab',
                  transition: 'border-color 140ms ease, background 140ms ease, opacity 140ms ease',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
                  <GripVertical size={13} style={{ color: 'var(--ink-3)', flexShrink: 0 }} />
                  <span style={{ fontSize: 10.5, fontFamily: 'var(--font-mono)', color: 'var(--ink-3)', width: 16, textAlign: 'right', flexShrink: 0 }}>
                    {idx + 1}
                  </span>
                  <Icon size={14} strokeWidth={1.65} style={{ color: 'var(--ink-2)', flexShrink: 0 }} />
                  <span style={{ fontSize: 12.5, fontWeight: 540, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {plugin.title}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={idx <= 0}
                    onClick={() => moveVisibleSidebarBlock(plugin.id, 'up', visibleSidebarIds)}
                    title={`Subir ${plugin.title}`}
                    aria-label={`Subir ${plugin.title}`}
                    style={{
                      height: 25,
                      minHeight: 25,
                      width: 25,
                      padding: 0,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      opacity: idx <= 0 ? 0.35 : 1,
                    }}
                  >
                    <ArrowUp size={11.5} />
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={idx >= sidebarBlocks.length - 1}
                    onClick={() => moveVisibleSidebarBlock(plugin.id, 'down', visibleSidebarIds)}
                    title={`Bajar ${plugin.title}`}
                    aria-label={`Bajar ${plugin.title}`}
                    style={{
                      height: 25,
                      minHeight: 25,
                      width: 25,
                      padding: 0,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      opacity: idx >= sidebarBlocks.length - 1 ? 0.35 : 1,
                    }}
                  >
                    <ArrowDown size={11.5} />
                  </button>
                </div>
              </div>
            );
          })}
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
