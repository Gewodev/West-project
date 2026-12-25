import { invoke, isTauri } from '@tauri-apps/api/core';

/** Older builds left the Gemini key as readable text. Move it to Windows Credential Manager. */
export async function protectLegacyAiKey() {
  const storageKey = 'west_gemini_key_override_v1';
  try {
    const legacy = localStorage.getItem(storageKey)?.trim();
    if (!legacy || !isTauri()) return;
    const args = { provider: 'gemini', apiKey: null };
    const { configured } = await invoke<{ configured: boolean }>('charvis_credential', { ...args, action: 'status' });
    // A protected key already wins over this copy, so the copy only needs to go.
    if (!configured) await invoke('charvis_credential', { ...args, action: 'save', apiKey: legacy });
    localStorage.removeItem(storageKey);
  } catch { /* The copy stays and keeps working; the next start tries again. */ }
}
