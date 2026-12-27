import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { format } from 'date-fns';
import { X } from 'lucide-react';
import { useAppSlice, useAppSnapshot } from '../../store/AppContext';
import { useWestAccount, westAccountData } from '../../lib/westAccount';
import { answerUsage, dismissUsageLocally, flushPendingUsageOptOut, USAGE_CONSENT_EVENT, usageAnswered } from '../../lib/usageConsent';
import { IconButton } from './kit';
import './west-account.css';

const downloadEvent = 'west:download-recorded';
const flushNowEvent = 'west:usage-flush-now';

export default function WestUsageBridge() {
  const account = useWestAccount();
  const { hydrated } = useAppSlice(['hydrated']);
  const read = useAppSnapshot();
  const onRecordedRef = useRef<(() => void) | null>(null);
  const [asking, setAsking] = useState(false);

  // Record completed downloads to localStorage as soon as an account is connected, even before full hydration.
  useEffect(() => {
    if (!account.connected || !account.email) return;
    const profile = `west_usage_device_${account.email.toLowerCase()}`;
    const record = (event: Event) => {
      const day = format(new Date(), 'yyyy-MM-dd');
      const key = `${profile}:downloads:${day}`;
      const amount = Number((event as CustomEvent<number>).detail);
      if (!Number.isInteger(amount) || amount <= 0) return;
      try {
        for (const oldKey of Object.keys(localStorage).filter(k => k.startsWith(`${profile}:downloads:`) && !k.endsWith(day))) {
          localStorage.removeItem(oldKey);
        }
        localStorage.setItem(key, String((Number(localStorage.getItem(key)) || 0) + amount));
        onRecordedRef.current?.();
      } catch {
        /* No persistent counter available. */
      }
    };
    window.addEventListener(downloadEvent, record);
    return () => window.removeEventListener(downloadEvent, record);
  }, [account.connected, account.email]);

  useEffect(() => {
    if (!hydrated || !account.connected || !account.email) {
      onRecordedRef.current = null;
      setAsking(false);
      return;
    }
    let active = true;
    let consent = false;
    let busy = false;
    let dirty = false;
    let lastSend = 0;
    let lastSentSig = '';
    let lastForceAt = 0;
    let flushTimer: number | null = null;
    const profile = `west_usage_device_${account.email.toLowerCase()}`;
    try {
      const day = format(new Date(), 'yyyy-MM-dd');
      if (Number(localStorage.getItem(`${profile}:downloads:${day}`)) > 0) dirty = true;
    } catch { /* noop */ }

    const publish = async (force = false) => {
      if (!active || !consent || busy || !navigator.onLine) return;
      if (!force && (document.hidden || Date.now() - lastSend < 60_000)) return;
      const day = format(new Date(), 'yyyy-MM-dd');
      const state = read();
      const count = (value: unknown, maximum: number) => Math.min(maximum, Math.max(0, Math.round(Number(value) || 0)));
      const study = count(state.weeklyStudyTime[day], 86400);
      const music = count(state.dailyMusicTime[day], 86400);
      const downloads = count(localStorage.getItem(`${profile}:downloads:${day}`), 10000);
      const sig = `${day}|${study}|${music}|${downloads}`;
      if (!force && sig === lastSentSig) return;
      busy = true;
      try {
        const device = localStorage.getItem(profile) || crypto.randomUUID();
        localStorage.setItem(profile, device);
        const sent = await westAccountData<boolean>('west_usage_record', {
          p_day: day,
          p_device: device,
          p_study: study,
          p_music: music,
          p_downloads: downloads,
        });
        if (sent) {
          lastSentSig = sig;
          lastSend = Date.now();
          dirty = false;
        }
      } catch {
        /* A failed metric upload stays out of the work session. */
      } finally {
        busy = false;
      }
    };

    const scheduleFlush = () => {
      if (!active || !consent) return;
      if (flushTimer !== null) window.clearTimeout(flushTimer);
      flushTimer = window.setTimeout(() => {
        flushTimer = null;
        void publish(true);
      }, 2500);
    };

    let consentLoading = false;
    let answeredWhileLoading = false;
    const email = account.email;
    const readConsent = () => {
      // Sin respuesta no se envía nada, aunque una versión anterior lo activara sola.
      if (!usageAnswered(email)) {
        if (consentLoading) { answeredWhileLoading = true; return; }
        consent = false;
        setAsking(true);
        return;
      }
      setAsking(false);
      if (consentLoading) { answeredWhileLoading = true; return; }
      consentLoading = true;
      void (async () => {
        if (navigator.onLine) await flushPendingUsageOptOut(email);
        const enabled = await westAccountData<boolean>('west_usage_consent');
        // Una respuesta dada durante la lectura manda sobre el valor anterior.
        if (!active || answeredWhileLoading) return;
        consent = Boolean(enabled);
        if (consent) void publish(true);
      })().catch(() => {}).finally(() => {
        consentLoading = false;
        if (active && answeredWhileLoading) { answeredWhileLoading = false; readConsent(); }
      });
    };

    onRecordedRef.current = () => {
      dirty = true;
      if (consent) scheduleFlush();
      else readConsent();
    };

    const onVisibility = () => {
      if (document.hidden && dirty) {
        void publish(true);
      } else if (!document.hidden) {
        void publish(dirty);
      }
    };

    const onPageHide = () => {
      if (dirty) void publish(true);
    };

    const onOnline = () => {
      void publish(dirty);
    };

    let flushDelayTimer: number | null = null;
    const onFlushNow = () => {
      window.dispatchEvent(new Event('west:stats-flush-now'));
      if (!active || !consent) return;
      const now = Date.now();
      if (!dirty && now - lastForceAt < 5000) return;
      lastForceAt = now;
      if (flushDelayTimer !== null) window.clearTimeout(flushDelayTimer);
      flushDelayTimer = window.setTimeout(() => {
        flushDelayTimer = null;
        void publish(true);
      }, 40);
    };

    readConsent();
    const timer = window.setInterval(() => void publish(false), 60_000);
    window.addEventListener(USAGE_CONSENT_EVENT, readConsent);
    window.addEventListener(flushNowEvent, onFlushNow);
    window.addEventListener('online', onOnline);
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      active = false;
      onRecordedRef.current = null;
      window.clearInterval(timer);
      if (flushTimer !== null) window.clearTimeout(flushTimer);
      if (flushDelayTimer !== null) window.clearTimeout(flushDelayTimer);
      window.removeEventListener(USAGE_CONSENT_EVENT, readConsent);
      window.removeEventListener(flushNowEvent, onFlushNow);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [account.connected, account.email, hydrated, read]);

  return asking && account.email ? <UsageQuestion email={account.email} onDismissed={() => setAsking(false)} /> : null;
}

function UsageQuestion({ email, onDismissed }: { email: string; onDismissed: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dismiss = () => {
    dismissUsageLocally(email);
    onDismissed();
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"], dialog[open]')) return;
      dismissUsageLocally(email);
      onDismissed();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [email, onDismissed]);
  const answer = async (enabled: boolean) => {
    if (!enabled) {
      onDismissed();
      void answerUsage(email, false, { allowOfflineOptOut: true });
      return;
    }
    setBusy(true);
    setError('');
    try {
      await answerUsage(email, true);
      onDismissed();
    } catch {
      setError('No se pudo guardar tu respuesta. Mientras tanto no se envía nada.');
      setBusy(false);
    }
  };
  return createPortal(
    <aside className="west-usage-question" role="region" aria-label="Permiso para estadísticas de uso">
      <div className="west-usage-question-head">
        <h3>¿Compartir estadísticas de uso?</h3>
        <IconButton label="Cerrar aviso" variant="ghost" size={26} onClick={dismiss}>
          <X size={14} />
        </IconButton>
      </div>
      <p>Se enviarían los totales diarios de estudio, música y descargas. Nunca tus apuntes ni tus archivos.</p>
      {error && <p role="alert">{error}</p>}
      <div className="west-account-actions">
        <button className="btn-secondary" type="button" disabled={busy} onClick={() => void answer(false)}>No compartir</button>
        <button className="btn-secondary" type="button" disabled={busy} onClick={() => void answer(true)}>Compartir</button>
      </div>
      <small>Puedes cambiarlo en Ajustes, Perfil y Cuenta.</small>
    </aside>,
    document.body,
  );
}
