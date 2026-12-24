import React, { useEffect, useState, useRef } from 'react';
import { Lock, Unlock, RefreshCw, Pencil } from 'lucide-react';
import './window-titlebar.css';
import { isTauri } from '@tauri-apps/api/core';
import { fmtClock, useAppSlice } from '../../store/AppContext';
import NotificationBell from './NotificationBell';
import UpdateBadge from './UpdateBadge';
import { useWindowFullscreen, windowFullscreen } from '../../hooks/useWindowFullscreen';
import {
  getTopPhraseState,
  setTopPhraseText,
  toggleTopPhraseLock,
  cycleDailyPhrase,
  TOP_PHRASE_EVENT,
  type TopPhraseState,
} from '../../lib/topPhrase';

interface WindowTitleBarProps {
  title?: string;
}

export default function WindowTitleBar({ title }: WindowTitleBarProps) {
  const nativeDesktop = isTauri();
  const { settings } = useAppSlice(['settings']);
  const [now, setNow] = useState(() => new Date());
  const [phraseState, setPhraseState] = useState<TopPhraseState>(getTopPhraseState);
  const [editingPhrase, setEditingPhrase] = useState(false);
  const [draftPhrase, setDraftPhrase] = useState('');
  const [isMaximized, setIsMaximized] = useState(true);
  const { active: fullscreen, busy: changingFullscreen } = useWindowFullscreen();
  const canRestore = fullscreen || isMaximized;
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (nativeDesktop) document.documentElement.dataset.windowMaximized = String(canRestore);
  }, [canRestore, nativeDesktop]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 20000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!nativeDesktop) return;
    let active = true;
    let unlistenResize: (() => void) | null = null;
    let resizeDebounce: number | null = null;
    let lastMax: boolean | null = null;

    import('@tauri-apps/api/window')
      .then(async ({ getCurrentWindow }) => {
        const win = getCurrentWindow();
        const syncMax = async () => {
          try {
            const max = await win.isMaximized();
            if (active && max !== lastMax) {
              lastMax = max;
              setIsMaximized(max);
            }
          } catch { /* noop */ }
        };
        await syncMax();
        const unlisten = await win.onResized(() => {
          if (resizeDebounce !== null) window.clearTimeout(resizeDebounce);
          resizeDebounce = window.setTimeout(() => {
            resizeDebounce = null;
            void syncMax();
          }, 140);
        });
        if (!active) {
          unlisten();
        } else {
          unlistenResize = unlisten;
        }
      })
      .catch(() => {});

    return () => {
      active = false;
      if (resizeDebounce !== null) window.clearTimeout(resizeDebounce);
      if (unlistenResize) unlistenResize();
    };
  }, [nativeDesktop]);

  useEffect(() => {
    const sync = () => setPhraseState(getTopPhraseState());
    window.addEventListener(TOP_PHRASE_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(TOP_PHRASE_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  useEffect(() => {
    if (editingPhrase) {
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    }
  }, [editingPhrase]);

  const startEditPhrase = () => {
    setDraftPhrase(phraseState.customPhrase || phraseState.phrase);
    setEditingPhrase(true);
  };

  const commitPhrase = () => {
    setTopPhraseText(draftPhrase);
    setEditingPhrase(false);
  };

  const handleMinimize = () => {
    if (!nativeDesktop) return;
    import('@tauri-apps/api/window')
      .then(({ getCurrentWindow }) => getCurrentWindow().minimize())
      .catch(() => {});
  };

  const handleToggleMaximize = () => {
    if (!nativeDesktop) return;
    import('@tauri-apps/api/window')
      .then(async ({ getCurrentWindow }) => {
        const win = getCurrentWindow();
        if (windowFullscreen.getSnapshot().active) {
          await windowFullscreen.exit();
          return;
        }
        await win.toggleMaximize();
        const max = await win.isMaximized();
        setIsMaximized(max);
      })
      .catch(() => {});
  };

  const handleClose = () => {
    if (!nativeDesktop) return;
    import('@tauri-apps/api/window')
      .then(({ getCurrentWindow }) => getCurrentWindow().close())
      .catch(() => {});
  };

  const handleBarDoubleClick = (e: React.MouseEvent) => {
    if (!nativeDesktop) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input, a, [role="button"], .west-titlebar-phrase-wrap, .west-titlebar-phrase-edit')) {
      return;
    }
    handleToggleMaximize();
  };

  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const timeStr = fmtClock(hhmm, settings?.timeFormat || '24h');
  const rawDate = now.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });
  const dateStr = rawDate.replace(/\./g, '');

  return (
    <div
      className={`west-titlebar${nativeDesktop ? ' west-titlebar--native' : ''}`}
      data-tauri-drag-region={nativeDesktop ? '' : undefined}
      onDoubleClick={handleBarDoubleClick}
    >
      <div className="west-titlebar-left" data-tauri-drag-region={nativeDesktop ? '' : undefined}>
        {title && <span className="west-titlebar-view" data-tauri-drag-region={nativeDesktop ? '' : undefined}>{title}</span>}
      </div>

      <div className="west-titlebar-center" data-tauri-drag-region={nativeDesktop ? '' : undefined}>
        {editingPhrase ? (
          <div className="west-titlebar-phrase-edit">
            <input
              ref={inputRef}
              type="text"
              className="unstyled-input west-titlebar-phrase-input"
              maxLength={110}
              placeholder="Escribe tu frase o recordatorio…"
              value={draftPhrase}
              onChange={e => setDraftPhrase(e.target.value)}
              onBlur={commitPhrase}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitPhrase();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setEditingPhrase(false);
                }
              }}
            />
          </div>
        ) : (
          <div className="west-titlebar-phrase-wrap">
            <button
              type="button"
              className="unstyled-btn west-titlebar-phrase-btn"
              onClick={startEditPhrase}
              title="Haz clic para modificar tu frase"
            >
              <span className="west-titlebar-phrase-text">{phraseState.phrase}</span>
              <Pencil size={11.5} className="west-phrase-pencil" />
            </button>
            <div className="west-titlebar-phrase-actions">
              <button
                type="button"
                className="unstyled-btn west-phrase-micro-btn"
                onClick={toggleTopPhraseLock}
                title={phraseState.locked ? 'Desbloquear frase' : 'Fijar frase'}
                aria-label={phraseState.locked ? 'Desbloquear frase' : 'Fijar frase'}
              >
                {phraseState.locked ? <Lock size={11} /> : <Unlock size={11} />}
              </button>
              {!phraseState.locked && (
                <button
                  type="button"
                  className="unstyled-btn west-phrase-micro-btn"
                  onClick={cycleDailyPhrase}
                  title="Cambiar frase"
                  aria-label="Cambiar frase"
                >
                  <RefreshCw size={11} />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="west-titlebar-right">
        <div className="west-titlebar-clock" title={`${dateStr} · ${timeStr}`}>
          <span className="west-titlebar-date">{dateStr}</span>
          <span className="west-titlebar-clock-sep" aria-hidden="true" />
          <span className="west-titlebar-time">{timeStr}</span>
        </div>

        <UpdateBadge />

        <NotificationBell compact={true} />

        {nativeDesktop && (
          <div className="west-win-controls" role="group" aria-label="Controles de ventana">
            <button
              type="button"
              className="unstyled-btn west-win-btn"
              onClick={handleMinimize}
              title="Minimizar"
              aria-label="Minimizar ventana"
            >
              <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                <line x1="0" y1="5" x2="10" y2="5" stroke="currentColor" strokeWidth="1" />
              </svg>
            </button>
            <button
              type="button"
              className="unstyled-btn west-win-btn"
              onClick={handleToggleMaximize}
              disabled={changingFullscreen}
              title={canRestore ? 'Restaurar' : 'Maximizar'}
              aria-label={canRestore ? 'Restaurar ventana' : 'Maximizar ventana'}
            >
              {canRestore ? (
                <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                  <path d="M2.5 2.5V0.5H9.5V7.5H7.5" stroke="currentColor" strokeWidth="1" />
                  <rect x="0.5" y="2.5" width="7" height="7" stroke="currentColor" strokeWidth="1" />
                </svg>
              ) : (
                <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                  <rect x="0.5" y="0.5" width="9" height="9" stroke="currentColor" strokeWidth="1" />
                </svg>
              )}
            </button>
            <button
              type="button"
              className="unstyled-btn west-win-btn west-win-btn--close"
              onClick={handleClose}
              title="Cerrar"
              aria-label="Cerrar ventana"
            >
              <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                <line x1="0.7" y1="0.7" x2="9.3" y2="9.3" stroke="currentColor" strokeWidth="1.05" />
                <line x1="9.3" y1="0.7" x2="0.7" y2="9.3" stroke="currentColor" strokeWidth="1.05" />
              </svg>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
