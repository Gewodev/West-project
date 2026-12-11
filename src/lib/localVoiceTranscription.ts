import type { TranscriptSegment } from './audioRecorderEngine';

export interface LocalVoiceTranscript {
  text?: string;
  segments?: TranscriptSegment[];
  language?: string;
  engine?: string;
}

export async function transcribeLocally(
  audioDataUrl: string,
  modelId?: string,
  signal?: AbortSignal,
): Promise<LocalVoiceTranscript> {
  if (!('__TAURI_INTERNALS__' in window)) {
    throw new Error('La transcripción local requiere West de escritorio.');
  }
  const audioBase64 = audioDataUrl.slice(audioDataUrl.indexOf(',') + 1);
  if (!audioBase64) throw new Error('Audio vacío o corrupto.');

  const { invoke } = await import('@tauri-apps/api/core');
  signal?.throwIfAborted();
  const requestId = crypto.randomUUID();
  const cancel = () => {
    void invoke(modelId ? 'whisper_asr_cancel' : 'charvis_asr_cancel', { requestId }).catch(() => {});
  };
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    return await invoke<LocalVoiceTranscript>(
      modelId ? 'whisper_local_transcribe' : 'charvis_local_transcribe',
      { requestId, audioBase64, ...(modelId ? { modelId } : {}) },
    );
  } finally {
    signal?.removeEventListener('abort', cancel);
  }
}

export async function getLightestInstalledVoiceModel(): Promise<string | undefined> {
  const { invoke } = await import('@tauri-apps/api/core');
  const status = await invoke<{ binaryReady: boolean; installedModels: string[] }>('whisper_asr_status').catch(() => null);
  if (!status?.binaryReady || !Array.isArray(status.installedModels)) return undefined;
  return ['tiny', 'base', 'small', 'large-v3-turbo'].find(model => status.installedModels.includes(model));
}
