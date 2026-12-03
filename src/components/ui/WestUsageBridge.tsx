import { useEffect } from 'react';
import { format } from 'date-fns';
import { useAppSlice, useAppSnapshot } from '../../store/AppContext';
import { useWestAccount, westAccountData } from '../../lib/westAccount';

const consentEvent = 'west:usage-consent';
const downloadEvent = 'west:download-recorded';

export default function WestUsageBridge() {
  const account = useWestAccount();
  const { hydrated } = useAppSlice(['hydrated']);
  const read = useAppSnapshot();
  useEffect(() => {
    if (!hydrated || !account.connected || !account.email) return;
    let active = true;
    let consent = false;
    let busy = false;
    let lastSend = 0;
    const profile = `west_usage_device_${account.email.toLowerCase()}`;
    const publish = async () => {
      if (!active || !consent || busy || document.hidden || !navigator.onLine || Date.now() - lastSend < 60_000) return;
      busy = true;
      try {
        const day = format(new Date(), 'yyyy-MM-dd');
        const device = localStorage.getItem(profile) || crypto.randomUUID();
        localStorage.setItem(profile, device);
        const state = read();
        const count = (value: unknown, maximum: number) => Math.min(maximum, Math.max(0, Math.round(Number(value) || 0)));
        const sent = await westAccountData<boolean>('west_usage_record', { p_day: day, p_device: device,
          p_study: count(state.weeklyStudyTime[day], 86400), p_music: count(state.dailyMusicTime[day], 86400),
          p_downloads: count(localStorage.getItem(`${profile}:downloads:${day}`), 10000),
        });
        if (sent) lastSend = Date.now();
      } catch { /* A failed metric upload stays out of the work session. */ }
      finally { busy = false; }
    };
    const readConsent = () => { void westAccountData<boolean>('west_usage_consent').then(enabled => {
      if (active) { consent = enabled; if (enabled) void publish(); }
    }).catch(() => {}); };
    const record = (event: Event) => {
      if (!consent) return;
      const day = format(new Date(), 'yyyy-MM-dd');
      const key = `${profile}:downloads:${day}`;
      const amount = Number((event as CustomEvent<number>).detail);
      if (!Number.isInteger(amount) || amount <= 0) return;
      try {
        for (const oldKey of Object.keys(localStorage).filter(key => key.startsWith(`${profile}:downloads:`) && !key.endsWith(day))) localStorage.removeItem(oldKey);
        localStorage.setItem(key, String((Number(localStorage.getItem(key)) || 0) + amount));
      } catch { /* No persistent counter available. */ }
    };
    readConsent();
    const timer = window.setInterval(publish, 15 * 60_000);
    window.addEventListener(consentEvent, readConsent);
    window.addEventListener(downloadEvent, record);
    window.addEventListener('online', publish);
    document.addEventListener('visibilitychange', publish);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener(consentEvent, readConsent);
      window.removeEventListener(downloadEvent, record); window.removeEventListener('online', publish);
      document.removeEventListener('visibilitychange', publish); };
  }, [account.connected, account.email, hydrated, read]);
  return null;
}
