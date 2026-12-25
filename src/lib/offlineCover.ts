/** The saved library copy drops pictures over 160,000 characters. */
const MAX_CHARS = 155_000;

/**
 * The cover itself, small enough to live next to the song, so it still shows
 * without a connection. Null when it cannot be downloaded or read.
 */
export async function offlineCover(url: string, signal?: AbortSignal): Promise<string | null> {
  if (!/^https:\/\//.test(url)) return null;
  const timeout = AbortSignal.timeout(12000);
  const response = await fetch(url.replace(/=w\d+-h\d+[^/\s]*$/i, '=w600-h600-l90-rj'), {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    referrerPolicy: 'no-referrer',
  }).catch(() => null);
  if (!response?.ok) return null;
  const picture = await createImageBitmap(await response.blob()).catch(() => null);
  if (!picture) return null;
  try {
    const canvas = document.createElement('canvas');
    for (const size of [600, 480, 360]) {
      const scale = Math.min(1, size / Math.max(picture.width, picture.height));
      canvas.width = Math.round(picture.width * scale);
      canvas.height = Math.round(picture.height * scale);
      canvas.getContext('2d')?.drawImage(picture, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL('image/jpeg', 0.86);
      if (data.startsWith('data:image/jpeg') && data.length <= MAX_CHARS) return data;
    }
    return null;
  } catch {
    return null;
  } finally {
    picture.close();
  }
}
