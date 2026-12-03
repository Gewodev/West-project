import { useEffect, useState } from 'react';
import { connectWestAccount, musicPreference, useWestAccount } from '../../lib/westAccount';
import './youtube-account.css';

export function YouTubeMusicMark() {
  return <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
    <circle cx="12" cy="12" r="11.5" fill="#f03" />
    <circle cx="12" cy="12" r="6.8" fill="none" stroke="#fff" strokeWidth=".9" />
    <path d="M10 8.8v6.4l5.6-3.2z" fill="#fff" />
  </svg>;
}

export default function YouTubeAccountSettings({ compact = false }: { compact?: boolean }) {
  const account = useWestAccount();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [onlyMusic, setOnlyMusic] = useState(true);

  useEffect(() => {
    if (compact || !account.connected) return;
    let active = true;
    setOnlyMusic(true);
    void musicPreference().then(value => { if (active) setOnlyMusic(value); }).catch(() => {});
    return () => { active = false; };
  }, [compact, account.connected, account.email]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try { await action(); }
    catch (error) { setError(String(error instanceof Error ? error.message : error)); }
    finally { setBusy(false); }
  };

  return <section className="west-youtube-settings" data-compact={compact || undefined} aria-label="Cuenta de YouTube Music">
    <div>
      <h3><YouTubeMusicMark /> YouTube Music</h3>
      <p>{account.connected
        ? `${account.name || 'Cuenta de West'} · ${account.youtubeReady ? 'Lectura de YouTube activa' : 'Autoriza las listas y los vídeos que te gustan con esta cuenta'}`
        : 'Vincula Google para consultar tus listas y vídeos que te gustan desde West.'}</p>
    </div>
    {!account.youtubeReady && <div className="west-youtube-actions">
      <button className={compact ? 'btn-secondary' : 'btn-primary'} type="button" disabled={busy}
        onClick={() => void run(() => connectWestAccount('youtube'))}>
        {busy ? 'Esperando a Google…' : 'Autorizar YouTube Music'}
      </button>
    </div>}
    {!compact && account.youtubeReady && <label className="west-youtube-filter"><input type="checkbox" checked={onlyMusic} disabled={busy}
      onChange={event => { const checked = event.currentTarget.checked; void run(async () => setOnlyMusic(await musicPreference(checked))); }} />
      Mostrar solo música en listas y favoritos
    </label>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
