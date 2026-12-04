import { useEffect, useState } from 'react';
import {
  cancelWestAccountConnect,
  connectWestAccount,
  isWestAuthCancelled,
  musicPreference,
  refreshWestAccount,
  useWestAccount,
} from '../../lib/westAccount';
import './youtube-account.css';

export function YouTubeMusicMark({ size = 18 }: { size?: number }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" style={{ flexShrink: 0 }}>
    <circle cx="12" cy="12" r="11.5" fill="#f03" />
    <circle cx="12" cy="12" r="6.8" fill="none" stroke="#fff" strokeWidth=".95" />
    <path d="M10 8.8v6.4l5.6-3.2z" fill="#fff" />
  </svg>;
}

export default function YouTubeAccountSettings({ compact = false }: { compact?: boolean }) {
  const account = useWestAccount();
  const [busy, setBusy] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [error, setError] = useState('');
  const [onlyMusic, setOnlyMusic] = useState(true);

  const isRecovering = Boolean(
    account.youtubeCanRefresh && !account.youtubeReady && !account.refreshEndpointMissing,
  );

  useEffect(() => {
    if (compact || !account.connected) return;
    let active = true;
    setOnlyMusic(true);
    void musicPreference().then(value => { if (active) setOnlyMusic(value); }).catch(() => {});
    return () => { active = false; };
  }, [compact, account.connected, account.email]);

  const run = async (action: () => Promise<unknown>, isAuth = false) => {
    setBusy(true);
    if (isAuth) setAuthBusy(true);
    setError('');
    try { await action(); }
    catch (err) {
      if (!isWestAuthCancelled(err)) {
        setError(String(err instanceof Error ? err.message : err));
      }
    } finally {
      setBusy(false);
      if (isAuth) setAuthBusy(false);
    }
  };

  const buttonLabel = busy
    ? 'Esperando a Google…'
    : isRecovering
      ? 'Reintentar'
      : account.youtubeLinked
        ? 'Renovar acceso a YouTube'
        : 'Autorizar YouTube Music';

  const statusDetail = account.connected
    ? `${account.name || 'Cuenta de West'} · ${account.youtubeReady
      ? 'Lectura de YouTube activa'
      : account.hydrating
        ? 'Verificando sesión de YouTube Music…'
        : account.refreshEndpointMissing
          ? 'Falta activar west-google-refresh en Supabase · renueva la sesión manualmente'
          : isRecovering
            ? 'Sincronizando acceso automáticamente…'
            : account.youtubeLinked
              ? 'Vinculada · renueva la sesión para activar la renovación automática'
              : 'Autoriza las listas y los vídeos que te gustan con esta cuenta'}`
    : 'Vincula Google para consultar tus listas y canciones que te gustan desde West.';

  return <section className="west-youtube-settings" data-compact={compact || undefined} aria-label="Cuenta de YouTube Music">
    <div>
      <h3><YouTubeMusicMark /> YouTube Music</h3>
      <p>{statusDetail}</p>
    </div>
    {!account.youtubeReady && !account.hydrating ? <div className="west-youtube-actions">
      <button
        className={compact || isRecovering ? 'btn-secondary' : 'btn-primary'}
        type="button"
        disabled={busy}
        onClick={() => void run(
          () => (isRecovering ? refreshWestAccount() : connectWestAccount('youtube')),
          !isRecovering,
        )}
      >
        {buttonLabel}
      </button>
      {authBusy && (
        <button
          type="button"
          className="btn-ghost"
          aria-label="Cancelar conexión con YouTube Music"
          onClick={() => {
            void cancelWestAccountConnect();
            setBusy(false);
            setAuthBusy(false);
          }}
        >
          Cancelar
        </button>
      )}
    </div> : compact && account.youtubeReady && <span className="west-yt-connected-pill">Conectado</span>}
    {!compact && (account.youtubeReady || account.youtubeCanRefresh) && <label className="west-youtube-filter"><input type="checkbox" checked={onlyMusic} disabled={busy}
      onChange={event => { const checked = event.currentTarget.checked; void run(async () => setOnlyMusic(await musicPreference(checked))); }} />
      Mostrar solo música en listas y favoritos
    </label>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
