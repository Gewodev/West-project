import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { isTauri } from '@tauri-apps/api/core';
import { getVersion } from '@tauri-apps/api/app';
import {
  MoreHorizontal,
  ChevronRight,
  Maximize2,
  FilePlus2,
  CheckSquare,
  FolderPlus,
  Settings,
  RotateCw,
  Power,
  Search,
  Undo2,
  Redo2,
  Copy,
  PanelLeft,
  LayoutGrid,
  Blocks,
  Terminal,
  Moon,
  Sun,
  Monitor,
  Minimize2,
  Check,
  Plug,
  Download,
  Expand,
} from 'lucide-react';

export interface AppMenuActions {
  onNewNote: () => void;
  onNewTask: () => void;
  onNewCourse: () => void;
  onOpenSettings: () => void;
  onOpenLauncher: () => void;
  onToggleSidebar: () => void;
  onSetTheme: (theme: 'oscuro' | 'claro' | 'sistema') => void;
  onOpenPlugins: () => void;
  onOpenShortcuts: () => void;
  onCustomizeHomeGrid?: () => void;
  activeTheme?: string;
}

interface SubMenuItem {
  id: string;
  label: string;
  shortcut?: string;
  separatorBefore?: boolean;
  checked?: boolean;
  icon?: React.ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;
  danger?: boolean;
  action: () => void | Promise<void>;
}

interface TopMenuCategory {
  id: string;
  label: string;
  items: SubMenuItem[];
}

export default function NativeAppMenu({
  actions,
}: {
  actions: AppMenuActions;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const submenuRef = useRef<HTMLDivElement>(null);
  const hoverTimerRef = useRef<number | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeSubmenu, setActiveSubmenu] = useState<string | null>(null);
  const [anchorPos, setAnchorPos] = useState<{ top: number; left: number }>({ top: 44, left: 12 });
  const [subPos, setSubPos] = useState<{ top: number; left: number }>({ top: 44, left: 230 });
  const [appVersion, setAppVersion] = useState<string>('6.37.4');

  useEffect(() => {
    if (!isTauri()) return;
    let mounted = true;
    void getVersion()
      .then(v => {
        if (mounted && v) setAppVersion(v);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current);
    };
  }, []);

  const clearHoverTimer = () => {
    if (hoverTimerRef.current) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  };

  const openSettingsSection = (tab: 'conexiones' | 'actualizaciones') => {
    actions.onOpenSettings();
    window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent('west:open-settings-tab', { detail: { tab } }));
    }, 30);
  };

  const curTheme = actions.activeTheme;

  const categories: TopMenuCategory[] = [
    {
      id: 'archivo',
      label: 'Archivo',
      items: [
        { id: 'new-note', label: 'Nueva nota', shortcut: 'Ctrl+N', icon: FilePlus2, action: actions.onNewNote },
        { id: 'new-task', label: 'Nueva tarea', icon: CheckSquare, action: actions.onNewTask },
        { id: 'new-course', label: 'Nuevo curso', icon: FolderPlus, action: actions.onNewCourse },
        { id: 'settings', label: 'Configuración', shortcut: 'Ctrl+,', icon: Settings, separatorBefore: true, action: actions.onOpenSettings },
        { id: 'connections', label: 'Conexiones', icon: Plug, action: () => openSettingsSection('conexiones') },
        { id: 'updates', label: 'Actualizaciones', icon: Download, action: () => openSettingsSection('actualizaciones') },
        { id: 'reload', label: 'Recargar ventana', icon: RotateCw, separatorBefore: true, action: () => window.location.reload() },
        {
          id: 'quit',
          label: 'Salir',
          shortcut: 'Alt+F4',
          icon: Power,
          danger: true,
          action: async () => {
            if (isTauri()) {
              try {
                const { getCurrentWindow } = await import('@tauri-apps/api/window');
                await getCurrentWindow().close();
                return;
              } catch { /* fallback */ }
            }
            window.close();
          },
        },
      ],
    },
    {
      id: 'editar',
      label: 'Editar',
      items: [
        { id: 'launcher', label: 'Buscar o comando', shortcut: 'Ctrl+K', icon: Search, action: actions.onOpenLauncher },
        { id: 'undo', label: 'Deshacer', shortcut: 'Ctrl+Z', icon: Undo2, separatorBefore: true, action: () => document.execCommand?.('undo') },
        { id: 'redo', label: 'Rehacer', shortcut: 'Ctrl+Y', icon: Redo2, action: () => document.execCommand?.('redo') },
        { id: 'copy', label: 'Copiar', shortcut: 'Ctrl+C', icon: Copy, separatorBefore: true, action: () => document.execCommand?.('copy') },
      ],
    },
    {
      id: 'vista',
      label: 'Vista',
      items: [
        { id: 'toggle-sidebar', label: 'Panel lateral', shortcut: 'Ctrl+B', icon: PanelLeft, action: actions.onToggleSidebar },
        ...(actions.onCustomizeHomeGrid ? [{ id: 'home-grid', label: 'Cuadrícula de Inicio', icon: LayoutGrid, action: actions.onCustomizeHomeGrid }] : []),
        { id: 'open-plugins', label: 'Plugins', icon: Blocks, action: actions.onOpenPlugins },
        { id: 'commands-palette', label: 'Comandos', shortcut: 'Ctrl+Shift+P', icon: Terminal, action: actions.onOpenShortcuts },
        { id: 'theme-dark', label: 'Tema oscuro', icon: Moon, checked: curTheme === 'oscuro', separatorBefore: true, action: () => actions.onSetTheme('oscuro') },
        { id: 'theme-light', label: 'Tema claro', icon: Sun, checked: curTheme === 'claro', action: () => actions.onSetTheme('claro') },
        { id: 'theme-sys', label: 'Seguir sistema', icon: Monitor, checked: curTheme === 'sistema', action: () => actions.onSetTheme('sistema') },
      ],
    },
    {
      id: 'ventana',
      label: 'Ventana',
      items: [
        {
          id: 'win-fullscreen',
          label: 'Pantalla completa',
          shortcut: 'F11',
          icon: Expand,
          action: async () => {
            if (isTauri()) {
              try {
                const { getCurrentWindow } = await import('@tauri-apps/api/window');
                const win = getCurrentWindow();
                const cur = await win.isFullscreen();
                await win.setFullscreen(!cur);
                return;
              } catch {}
            }
            if (document.fullscreenElement) {
              await document.exitFullscreen?.().catch(() => {});
            } else {
              await document.documentElement.requestFullscreen?.().catch(() => {});
            }
          },
        },
        {
          id: 'win-min',
          label: 'Minimizar',
          icon: Minimize2,
          separatorBefore: true,
          action: async () => {
            if (!isTauri()) return;
            try { const { getCurrentWindow } = await import('@tauri-apps/api/window'); await getCurrentWindow().minimize(); } catch {}
          },
        },
        {
          id: 'win-max',
          label: 'Maximizar / Restaurar',
          icon: Maximize2,
          action: async () => {
            if (!isTauri()) return;
            try { const { getCurrentWindow } = await import('@tauri-apps/api/window'); await getCurrentWindow().toggleMaximize(); } catch {}
          },
        },
      ],
    },
  ];

  const closeAll = () => {
    clearHoverTimer();
    setMenuOpen(false);
    setActiveSubmenu(null);
  };

  const toggleMainMenu = () => {
    if (menuOpen) {
      closeAll();
      return;
    }
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      setAnchorPos({
        top: Math.min(rect.bottom + 6, Math.max(12, window.innerHeight - 310)),
        left: Math.max(8, Math.min(rect.left, Math.max(8, window.innerWidth - 246))),
      });
    }
    setActiveSubmenu(null);
    setMenuOpen(true);
  };

  const computeAndOpenSub = (catId: string, rowEl?: HTMLElement | null) => {
    if (rowEl && menuRef.current) {
      const mRect = menuRef.current.getBoundingClientRect();
      const rRect = rowEl.getBoundingClientRect();
      const subWidth = 232;
      const rightSpace = window.innerWidth - mRect.right;
      const left = rightSpace >= subWidth + 10 ? mRect.right + 4 : Math.max(8, mRect.left - subWidth - 4);
      const itemCount = categories.find(c => c.id === catId)?.items.length || 4;
      const estHeight = itemCount * 32 + 24;
      const top = Math.max(8, Math.min(rRect.top - 4, window.innerHeight - estHeight - 10));
      setSubPos({ top, left });
    }
    setActiveSubmenu(catId);
  };

  const scheduleSub = (catId: string | null, rowEl?: HTMLElement | null) => {
    clearHoverTimer();
    if (!catId) {
      hoverTimerRef.current = window.setTimeout(() => setActiveSubmenu(null), 110);
      return;
    }
    const delay = activeSubmenu && activeSubmenu !== catId ? 75 : 30;
    hoverTimerRef.current = window.setTimeout(() => computeAndOpenSub(catId, rowEl), delay);
  };

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      if (submenuRef.current?.contains(target)) return;
      closeAll();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (activeSubmenu) {
          setActiveSubmenu(null);
          const catBtn = menuRef.current?.querySelector(`[data-cat="${activeSubmenu}"]`) as HTMLButtonElement | null;
          catBtn?.focus();
        } else {
          closeAll();
          triggerRef.current?.focus({ preventScroll: true });
        }
        return;
      }

      const activeEl = document.activeElement as HTMLElement | null;
      const inSub = Boolean(submenuRef.current && activeEl && submenuRef.current.contains(activeEl));
      const scope = inSub ? submenuRef.current : menuRef.current;
      if (!scope) return;

      const focusable = Array.from(scope.querySelectorAll<HTMLButtonElement>('button.west-menu-item:not(:disabled)'));
      if (!focusable.length) return;
      const curIdx = activeEl ? focusable.indexOf(activeEl as HTMLButtonElement) : -1;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        focusable[(curIdx + 1) % focusable.length]?.focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        focusable[(curIdx - 1 + focusable.length) % focusable.length]?.focus();
      } else if (e.key === 'ArrowRight' && !inSub && activeEl?.dataset.cat) {
        e.preventDefault();
        computeAndOpenSub(activeEl.dataset.cat, activeEl);
        window.requestAnimationFrame(() => {
          const firstSub = submenuRef.current?.querySelector<HTMLButtonElement>('button.west-menu-item:not(:disabled)');
          firstSub?.focus();
        });
      } else if (e.key === 'ArrowLeft' && inSub) {
        e.preventDefault();
        const prevCat = activeSubmenu;
        setActiveSubmenu(null);
        if (prevCat) {
          (menuRef.current?.querySelector(`[data-cat="${prevCat}"]`) as HTMLButtonElement | null)?.focus();
        }
      }
    };
    document.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [menuOpen, activeSubmenu]);

  const currentSubCat = activeSubmenu ? categories.find(c => c.id === activeSubmenu) : null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`west-topbar-icon-btn west-dots-menu-btn ${menuOpen ? 'is-open' : ''}`}
        aria-label="Menú de West"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        title="Menú de West"
        onMouseDown={e => e.stopPropagation()}
        onClick={toggleMainMenu}
      >
        <MoreHorizontal size={16} strokeWidth={1.8} />
      </button>

      {menuOpen && createPortal(
        <>
          <div
            ref={menuRef}
            className="west-menu-surface west-menu-dropdown"
            role="menu"
            aria-label="Menú principal"
            style={{ position: 'fixed', top: anchorPos.top, left: anchorPos.left, zIndex: 9950 }}
            onMouseEnter={clearHoverTimer}
          >
            {categories.map(cat => {
              const isActive = activeSubmenu === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="menuitem"
                  data-cat={cat.id}
                  aria-haspopup="menu"
                  aria-expanded={isActive}
                  className={`west-menu-item ${isActive ? 'is-active' : ''}`}
                  onMouseEnter={e => scheduleSub(cat.id, e.currentTarget)}
                  onClick={e => {
                    clearHoverTimer();
                    if (isActive) setActiveSubmenu(null);
                    else computeAndOpenSub(cat.id, e.currentTarget);
                  }}
                >
                  <span className="west-menu-label">{cat.label}</span>
                  <ChevronRight size={13} strokeWidth={1.7} className="west-menu-chevron" />
                </button>
              );
            })}

            <div className="west-menu-sep" />

            <button
              type="button"
              role="menuitem"
              className="west-menu-item"
              onMouseEnter={() => scheduleSub(null)}
              onClick={() => {
                closeAll();
                actions.onOpenLauncher();
              }}
            >
              <span className="west-menu-item-main">
                <Search size={13} strokeWidth={1.7} className="west-menu-item-icon" />
                <span className="west-menu-label">Buscar o comando</span>
              </span>
              <kbd className="west-menu-kbd">Ctrl+K</kbd>
            </button>

            {actions.onCustomizeHomeGrid && (
              <button
                type="button"
                role="menuitem"
                className="west-menu-item"
                onMouseEnter={() => scheduleSub(null)}
                onClick={() => {
                  closeAll();
                  actions.onCustomizeHomeGrid?.();
                }}
              >
                <span className="west-menu-item-main">
                  <LayoutGrid size={13} strokeWidth={1.7} className="west-menu-item-icon" />
                  <span className="west-menu-label">Personalizar Inicio</span>
                </span>
              </button>
            )}

            <button
              type="button"
              role="menuitem"
              className="west-menu-item"
              onMouseEnter={() => scheduleSub(null)}
              onClick={() => {
                closeAll();
                actions.onOpenSettings();
              }}
            >
              <span className="west-menu-item-main">
                <Settings size={13} strokeWidth={1.7} className="west-menu-item-icon" />
                <span className="west-menu-label">Ajustes</span>
              </span>
              <span className="west-menu-right-meta">
                <span className="west-menu-ver">v{appVersion}</span>
                <kbd className="west-menu-kbd">Ctrl+,</kbd>
              </span>
            </button>
          </div>

          {currentSubCat && (
            <div
              ref={submenuRef}
              className="west-menu-surface west-menu-dropdown west-menu-submenu"
              role="menu"
              aria-label={currentSubCat.label}
              style={{ position: 'fixed', top: subPos.top, left: subPos.left, zIndex: 9955 }}
              onMouseEnter={clearHoverTimer}
            >
              {currentSubCat.items.map(item => {
                const ItemIcon = item.icon;
                return (
                  <React.Fragment key={item.id}>
                    {item.separatorBefore && <div className="west-menu-sep" />}
                    <button
                      type="button"
                      role="menuitem"
                      className={`west-menu-item ${item.danger ? 'is-danger' : ''}`}
                      onClick={() => {
                        closeAll();
                        void item.action();
                      }}
                    >
                      <span className="west-menu-item-main">
                        {ItemIcon && <ItemIcon size={13} strokeWidth={1.7} className="west-menu-item-icon" />}
                        <span className="west-menu-label">{item.label}</span>
                      </span>
                      <span className="west-menu-right-meta">
                        {item.checked && <Check size={12.5} strokeWidth={2.1} className="west-menu-check" />}
                        {item.shortcut && <kbd className="west-menu-kbd">{item.shortcut}</kbd>}
                      </span>
                    </button>
                  </React.Fragment>
                );
              })}
            </div>
          )}
        </>,
        document.body
      )}
    </>
  );
}
