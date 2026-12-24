import { useEffect, useRef } from 'react';
import { format } from 'date-fns';
import { useAppSlice, useAppSnapshot } from '../../store/AppContext';
import { useWestAccount, westAccountData } from '../../lib/westAccount';

const consentEvent = 'west:usage-consent';
const downloadEvent = 'west:download-recorded';
const flushNowEvent = 'west:usage-flush-now';

export default function WestUsageBridge() {
  const account = useWestAccount();
  const { hydrated } = useAppSlice(['hydrated']);
  const read = useAppSnapshot();
  const onRecordedRef = useRef<(() => void) | null>(null);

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
    const emailKey = account.email.toLowerCase();
    const optOutKey = `west_usage_optout_${emailKey}`;
    const defaultInitKey = `west_usage_default_init_v1_${emailKey}`;
    const readConsent = () => {
      if (consentLoading) return;
      consentLoading = true;
      void westAccountData<boolean>('west_usage_consent').then(async enabled => {
        if (!active) return;
        let nextConsent = Boolean(enabled);
        if (!nextConsent) {
          let optedOut = false;
          let initialized = false;
          try {
            optedOut = localStorage.getItem(optOutKey) === '1';
            initialized = localStorage.getItem(defaultInitKey) === '1';
          } catch { /* ignore */ }
          if (!optedOut && !initialized) {
            try {
              const saved = await westAccountData<boolean>('west_usage_consent', { p_enabled: true });
              if (!active) return;
              nextConsent = Boolean(saved);
              try { localStorage.setItem(defaultInitKey, '1'); } catch { /* ignore */ }
              window.dispatchEvent(new Event(consentEvent));
            } catch { /* ignore until next check */ }
          }
        } else {
          try { localStorage.setItem(defaultInitKey, '1'); } catch { /* ignore */ }
        }
        consent = nextConsent;
        if (consent) void publish(true);
      }).catch(() => {}).finally(() => {
        consentLoading = false;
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
    window.addEventListener(consentEvent, readConsent);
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
      window.removeEventListener(consentEvent, readConsent);
      window.removeEventListener(flushNowEvent, onFlushNow);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [account.connected, account.email, hydrated, read]);
  return null;
}
