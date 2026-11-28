import React, { useState } from 'react';
import { Film, X } from 'lucide-react';
import { open } from '@tauri-apps/plugin-dialog';
import { isTauri } from '@tauri-apps/api/core';
import toast from 'react-hot-toast';
import { useAppSlice } from '../../store/AppContext';

export default function BackgroundMotionControls() {
  const { settings, updateSettings } = useAppSlice(['settings', 'updateSettings']);
  const [busy, setBusy] = useState(false);
  const name = settings.backgroundVideoPath?.split(/[/\\]/).pop();

  const pickVideo = async () => {
    setBusy(true);
    try {
      const path = await open({
        multiple: false,
        filters: [{ name: 'Vídeos', extensions: ['mp4', 'webm', 'm4v'] }],
        title: 'Elegir un vídeo de fondo local',
      });
      if (typeof path === 'string') {
        updateSettings({ backgroundVideoPath: path, backgroundMotion: 'smart' });
      }
    } catch {
      toast.error('No se pudo abrir el selector de vídeos.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      className="background-motion-controls"
      aria-label="Fondo en movimiento"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        padding: 14,
        borderRadius: 10,
        border: '1px solid var(--line)',
        background: 'var(--surface-1)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 14, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0, flex: '1 1 220px' }}>
          <h4 style={{ margin: 0, fontSize: 13, fontWeight: 600, color: 'var(--ink)' }}>
            Vídeo local en movimiento
          </h4>
          <p style={{ margin: 0, fontSize: 11.5, color: 'var(--ink-3)', lineHeight: 1.45 }}>
            Se pausa automáticamente al minimizar West o activar pantalla completa. La imagen estática queda como respaldo.
          </p>
        </div>

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <button
            type="button"
            className="btn-secondary"
            disabled={busy || !isTauri()}
            title={!isTauri() ? 'Disponible en la aplicación de escritorio' : undefined}
            style={{
              height: 32,
              minHeight: 32,
              padding: '0 12px',
              fontSize: 12,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
            onClick={() => void pickVideo()}
          >
            <Film size={14} />
            <span>{name ? 'Cambiar vídeo' : 'Elegir vídeo local'}</span>
          </button>

          {name && (
            <button
              type="button"
              className="btn-secondary"
              aria-label="Quitar vídeo de fondo"
              title="Quitar vídeo de fondo"
              style={{
                width: 32,
                height: 32,
                minHeight: 32,
                padding: 0,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
              onClick={() => updateSettings({ backgroundVideoPath: undefined, backgroundMotion: 'off' })}
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {name && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
            padding: '8px 10px',
            borderRadius: 8,
            border: '1px solid var(--line-soft)',
            background: 'var(--canvas)',
          }}
        >
          <span
            className="background-motion-name"
            style={{
              fontSize: 12,
              fontFamily: 'var(--font-mono)',
              color: 'var(--ink-2)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              maxWidth: '100%',
            }}
          >
            {name}
          </span>
          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 7,
              fontSize: 12,
              color: 'var(--ink)',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <input
              type="checkbox"
              style={{ width: 14, height: 14, accentColor: 'var(--accent)', cursor: 'pointer' }}
              checked={settings.backgroundMotion === 'smart'}
              onChange={e => updateSettings({ backgroundMotion: e.target.checked ? 'smart' : 'off' })}
            />
            <span>Movimiento inteligente</span>
          </label>
        </div>
      )}

      <small style={{ fontSize: 11, color: 'var(--ink-3)', lineHeight: 1.4 }}>
        El vídeo se reproduce desde su ruta original sin copiarse ni convertirse.
      </small>
    </section>
  );
}
