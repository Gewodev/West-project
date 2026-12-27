import { westAccountData } from './westAccount';

/** Avisa a Ajustes y al envío de estadísticas de que la respuesta cambió. */
export const USAGE_CONSENT_EVENT = 'west:usage-consent';

const answeredKey = (email: string) => `west_usage_answered_v1_${email.toLowerCase()}`;
/** Versiones anteriores solo guardaban la negativa. */
const optOutKey = (email: string) => `west_usage_optout_${email.toLowerCase()}`;
/** Negativa guardada localmente cuando aún no había conexión para avisar al servidor. */
const pendingOptOutKey = (email: string) => `west_usage_pending_optout_${email.toLowerCase()}`;

function markOptOutLocally(email: string) {
  try {
    localStorage.setItem(answeredKey(email), '1');
    localStorage.setItem(optOutKey(email), '1');
    localStorage.setItem(pendingOptOutKey(email), '1');
  } catch { /* Sin espacio local: se mantiene en memoria de esta sesión. */ }
}

/**
 * True si la persona ya contestó en este equipo. Las versiones anteriores activaban
 * el envío sin preguntar, así que un permiso guardado en la cuenta no cuenta como respuesta.
 */
export function usageAnswered(email: string): boolean {
  try {
    return localStorage.getItem(answeredKey(email)) === '1' || localStorage.getItem(optOutKey(email)) === '1';
  } catch { return false; }
}

/** Cierra el aviso como «No compartir» al instante y sincroniza el rechazo en segundo plano. */
export function dismissUsageLocally(email: string): void {
  markOptOutLocally(email);
  window.dispatchEvent(new Event(USAGE_CONSENT_EVENT));
  void westAccountData<boolean>('west_usage_consent', { p_enabled: false })
    .then(() => {
      try { localStorage.removeItem(pendingOptOutKey(email)); } catch { /* noop */ }
    })
    .catch(() => { /* Queda pendiente para reintentar cuando vuelva la conexión. */ });
}

/** Reintenta silenciosamente una negativa guardada sin conexión. */
export async function flushPendingUsageOptOut(email: string): Promise<void> {
  try {
    if (localStorage.getItem(pendingOptOutKey(email)) !== '1') return;
    await westAccountData<boolean>('west_usage_consent', { p_enabled: false });
    localStorage.removeItem(pendingOptOutKey(email));
  } catch { /* Seguirá pendiente hasta el próximo intento. */ }
}

/** Guarda la respuesta en la cuenta. Al negarla, el servidor borra lo ya compartido. */
export async function answerUsage(
  email: string | undefined,
  enabled: boolean,
  options?: { allowOfflineOptOut?: boolean },
): Promise<boolean> {
  if (!enabled && options?.allowOfflineOptOut && email) {
    markOptOutLocally(email);
    window.dispatchEvent(new Event(USAGE_CONSENT_EVENT));
    try {
      await westAccountData<boolean>('west_usage_consent', { p_enabled: false });
      try { localStorage.removeItem(pendingOptOutKey(email)); } catch { /* noop */ }
    } catch { /* Se reintentará al recuperar conexión. */ }
    return false;
  }
  const saved = Boolean(await westAccountData<boolean>('west_usage_consent', { p_enabled: enabled }));
  if (email) {
    try {
      localStorage.setItem(answeredKey(email), '1');
      localStorage.removeItem(pendingOptOutKey(email));
      if (saved) localStorage.removeItem(optOutKey(email));
      else localStorage.setItem(optOutKey(email), '1');
    } catch { /* Sin espacio local: se volverá a preguntar. */ }
  }
  window.dispatchEvent(new Event(USAGE_CONSENT_EVENT));
  return saved;
}
