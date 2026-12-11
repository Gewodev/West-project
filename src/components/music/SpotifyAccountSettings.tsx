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

const DEFAULT_SPOTIFY_CLIENT_ID = '4169a063370e40cbbc7ebc85ac18ecde';

export function SpotifyBrandMark({ size = 18 }: { size?: number }) {
  return (
    <span className="west-spotify-mark" aria-hidden="true" style={{ '--spotify-mark-size': `${Math.max(size, 21)}px` } as React.CSSProperties} />
  );
}

export default function SpotifyAccountSettings({ compact = false }: { compact?: boolean }) {
  const sp = useSpotifyAccount();
  const [clientId, setClientId] = useState(sp.clientId || DEFAULT_SPOTIFY_CLIENT_ID);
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
            ? `${sp.displayName || 'Spotify conectado'}${sp.product ? ` · ${sp.product}` : ''} · Lectura oficial de listas, Me gusta e ISRC + Puente Windows`
            : 'Conecta tu app de Spotify Developer mediante PKCE (sin guardar secretos en el cliente) o usa enlaces y la sesión de Spotify Escritorio en Windows.'}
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
            <button type="button" className="btn-secondary west-spotify-nowrap-btn" disabled={busy || !clientId.trim()} onClick={() => void handleSaveId()}>
              Guardar ID
            </button>
          </div>
          <div className="west-spotify-redirect-row">
            <span>URI de redirección autorizada:</span>
            <code>{sp.redirectUri}</code>
            <button type="button" className="btn-ghost west-spotify-nowrap-btn" onClick={() => void handleCopyRedirect()} title="Copiar URI de redirección">
              {copied ? <Check size={13} /> : <Copy size={13} />}
              <span>{copied ? 'Copiada' : 'Copiar'}</span>
            </button>
            <button
              type="button"
              className="btn-ghost west-spotify-nowrap-btn"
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
              className={`${compact ? 'btn-secondary' : 'btn-primary'} west-spotify-nowrap-btn`}
              disabled={busy || (!clientId.trim() && !sp.clientId)}
              onClick={() => void handleConnect()}
            >
              <SpotifyBrandMark size={15} />
              <span>{authBusy ? 'Esperando a Spotify…' : 'Conectar con Spotify'}</span>
            </button>
            {authBusy && (
              <button
                type="button"
                className="btn-ghost west-spotify-nowrap-btn"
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
              <button type="button" className="btn-secondary west-spotify-nowrap-btn" disabled={busy} onClick={() => void handleDisconnect()}>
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
