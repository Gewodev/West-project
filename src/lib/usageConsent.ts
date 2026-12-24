import { westAccountData } from './westAccount';

/** Avisa a Ajustes y al envío de estadísticas de que la respuesta cambió. */
export const USAGE_CONSENT_EVENT = 'west:usage-consent';

const answeredKey = (email: string) => `west_usage_answered_v1_${email.toLowerCase()}`;
/** Versiones anteriores solo guardaban la negativa. */
const optOutKey = (email: string) => `west_usage_optout_${email.toLowerCase()}`;

/**
 * True si la persona ya contestó en este equipo. Las versiones anteriores activaban
 * el envío sin preguntar, así que un permiso guardado en la cuenta no cuenta como respuesta.
 */
export function usageAnswered(email: string): boolean {
  try {
    return localStorage.getItem(answeredKey(email)) === '1' || localStorage.getItem(optOutKey(email)) === '1';
  } catch { return false; }
}

/** Guarda la respuesta en la cuenta. Al negarla, el servidor borra lo ya compartido. */
export async function answerUsage(email: string | undefined, enabled: boolean): Promise<boolean> {
  const saved = Boolean(await westAccountData<boolean>('west_usage_consent', { p_enabled: enabled }));
  if (email) {
    try {
      localStorage.setItem(answeredKey(email), '1');
      if (saved) localStorage.removeItem(optOutKey(email));
      else localStorage.setItem(optOutKey(email), '1');
    } catch { /* Sin espacio local: se volverá a preguntar. */ }
  }
  window.dispatchEvent(new Event(USAGE_CONSENT_EVENT));
  return saved;
}
