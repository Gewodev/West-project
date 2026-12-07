import { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { openUrl } from '@tauri-apps/plugin-opener';
import { isTauri } from '@tauri-apps/api/core';
import {
  cancelSpotifyConnect,
  connectSpotifyAccount,
  disconnectSpotifyAccount,
  isSpotifyAuthCancelled,
  saveSpotifyClientId,
  useSpotifyAccount,
} from '../../lib/spotifyAccount';
import './youtube-account.css';

export function SpotifyBrandMark({ size = 18 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" style={{ flexShrink: 0 }}>
      <circle cx="12" cy="12" r="11.5" fill="#1DB954" />
      <path
        d="M7.2 9.4c3.4-1 7-.7 10 .8M8 12.6c2.7-.8 5.6-.6 8.1.7M8.8 15.6c2.1-.6 4.4-.4 6.3.6"
        fill="none"
        stroke="#0a0d12"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

export default function SpotifyAccountSettings({ compact = false }: { compact?: boolean }) {
  const sp = useSpotifyAccount();
  const [clientId, setClientId] = useState(sp.clientId || '');
  const [busy, setBusy] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (sp.clientId) setClientId(sp.clientId);
  }, [sp.clientId]);

  const handleCopyRedirect = async () => {
    try {
      await navigator.clipboard.writeText(sp.redirectUri);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* ignore clipboard refusal */
    }
  };

  const handleSaveId = async () => {
    setBusy(true);
    setError('');
    setStatusMsg('');
    try {
      const next = await saveSpotifyClientId(clientId);
      setClientId(next.clientId);
      setStatusMsg('Client ID guardado en el almacén cifrado de West.');
    } catch (err) {
      setError(String(err instanceof Error ? err.message : err));
    } finally {
      setBusy(false);
    }
  };

  const handleConnect = async () => {
    setBusy(true);
    setAuthBusy(true);
    setError('');
    setStatusMsg('');
    try {
      const cid = clientId.trim();
      if (cid) await saveSpotifyClientId(cid);
      await connectSpotifyAccount(cid || undefined);
      setStatusMsg('Cuenta de Spotify conectada mediante OAuth PKCE.');
    } catch (err) {
      if (!isSpotifyAuthCancelled(err)) {
        setError(String(err instanceof Error ? err.message : err));
      }
    } finally {
      setBusy(false);
      setAuthBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    setError('');
    setStatusMsg('');
    try {
      await disconnectSpotifyAccount();
      setStatusMsg('Sesión de Spotify desconectada.');
    } catch (err) {
      setError(String(err instanceof Error ? err.message : err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="west-youtube-settings west-spotify-settings" data-compact={compact || undefined} aria-label="Cuenta oficial de Spotify">
      <div>
        <h3>
          <SpotifyBrandMark /> Spotify (OAuth oficial PKCE)
        </h3>
        <p>
          {sp.connected
            ? `${sp.displayName || 'Spotify conectado'}${sp.product ? ` · ${sp.product}` : ''} · Lectura oficial de tus listas, Me gusta e ISRC`
            : 'Conecta tu propia app de Spotify Developer mediante PKCE sin exponer contraseñas ni cookies privadas.'}
        </p>
      </div>

      {!compact && (
        <div className="west-spotify-config">
          <div className="west-spotify-row">
            <label className="west-spotify-field">
              <span>Client ID de Spotify</span>
              <input
                aria-label="Client ID oficial de Spotify"
                className="input-base"
                type="text"
                autoComplete="off"
                spellCheck={false}
                maxLength={64}
                placeholder="32 caracteres hexadecimales (Spotify Dashboard)"
                value={clientId}
                disabled={busy}
                onChange={e => setClientId(e.target.value)}
              />
            </label>
            <button type="button" className="btn-secondary" disabled={busy || !clientId.trim()} onClick={() => void handleSaveId()}>
              Guardar ID
            </button>
          </div>
          <div className="west-spotify-redirect-row">
            <span>URI de redirección autorizada:</span>
            <code>{sp.redirectUri}</code>
            <button type="button" className="btn-ghost" onClick={() => void handleCopyRedirect()} title="Copiar URI de redirección">
              {copied ? <Check size={13} /> : <Copy size={13} />}
              <span>{copied ? 'Copiada' : 'Copiar'}</span>
            </button>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => {
                const url = 'https://developer.spotify.com/dashboard';
                if (isTauri()) void openUrl(url).catch(() => {});
                else window.open(url, '_blank', 'noopener,noreferrer');
              }}
            >
              <ExternalLink size={13} />
              <span>Dashboard</span>
            </button>
          </div>
        </div>
      )}

      <div className="west-youtube-actions">
        {!sp.connected ? (
          <>
            <button
              type="button"
              className={compact ? 'btn-secondary' : 'btn-primary'}
              disabled={busy || (!clientId.trim() && !sp.clientId)}
              onClick={() => void handleConnect()}
            >
              {authBusy ? 'Esperando a Spotify…' : 'Conectar con Spotify'}
            </button>
            {authBusy && (
              <button
                type="button"
                className="btn-ghost"
                onClick={() => {
                  void cancelSpotifyConnect();
                  setBusy(false);
                  setAuthBusy(false);
                }}
              >
                Cancelar
              </button>
            )}
          </>
        ) : (
          <>
            {compact && <span className="west-yt-connected-pill">Conectado</span>}
            {!compact && (
              <button type="button" className="btn-secondary" disabled={busy} onClick={() => void handleDisconnect()}>
                Desconectar Spotify
              </button>
            )}
          </>
        )}
      </div>

      {statusMsg && <p role="status">{statusMsg}</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
