import { isTauri } from '@tauri-apps/api/core';
import toast from 'react-hot-toast';

export interface SaveFilter {
  name: string;
  extensions: string[];
}

export interface SaveDialogOptions {
  defaultName: string;
  filters?: SaveFilter[];
  title?: string;
}

function sanitizeFilename(name: string): string {
  return (name || 'archivo').replace(/[\\/:*?"<>|]/g, '_').trim() || 'archivo';
}

function triggerBrowserDownload(blob: Blob, fileName: string) {
  const objUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objUrl;
  a.download = sanitizeFilename(fileName);
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(objUrl), 4000);
}

export async function saveBytesWithDialog(
  bytes: Uint8Array,
  opts: SaveDialogOptions & { mime?: string }
): Promise<boolean> {
  const safeName = sanitizeFilename(opts.defaultName);
  if (isTauri()) {
    try {
      const { save } = await import('@tauri-apps/plugin-dialog');
      const { writeFile } = await import('@tauri-apps/plugin-fs');
      const targetPath = await save({
        defaultPath: safeName,
        title: opts.title || 'Guardar archivo',
        filters: opts.filters,
      });
      if (!targetPath) return false;
      await writeFile(targetPath, bytes);
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(`No se pudo guardar el archivo (${msg})`);
      return false;
    }
  }
  const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  triggerBrowserDownload(new Blob([ab], { type: opts.mime || 'application/octet-stream' }), safeName);
  return true;
}

export async function saveTextWithDialog(
  content: string,
  opts: SaveDialogOptions & { mime?: string }
): Promise<boolean> {
  const safeName = sanitizeFilename(opts.defaultName);
  if (isTauri()) {
    try {
      const { save } = await import('@tauri-apps/plugin-dialog');
      const { writeTextFile } = await import('@tauri-apps/plugin-fs');
      const targetPath = await save({
        defaultPath: safeName,
        title: opts.title || 'Guardar archivo',
        filters: opts.filters,
      });
      if (!targetPath) return false;
      await writeTextFile(targetPath, content);
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(`No se pudo guardar el archivo (${msg})`);
      return false;
    }
  }
  triggerBrowserDownload(new Blob([content], { type: opts.mime || 'text/plain;charset=utf-8' }), safeName);
  return true;
}

export async function saveBlobWithDialog(
  blob: Blob,
  opts: SaveDialogOptions
): Promise<boolean> {
  const buf = await blob.arrayBuffer();
  return saveBytesWithDialog(new Uint8Array(buf), {
    ...opts,
    mime: blob.type || 'application/octet-stream',
  });
}

export async function saveDataUrlWithDialog(
  url: string,
  opts: SaveDialogOptions
): Promise<boolean> {
  try {
    if (url.startsWith('data:')) {
      const parts = url.split(',');
      if (parts.length < 2) throw new Error('DataURL inválida');
      const mime = (parts[0].match(/^data:([^;,]+)/)?.[1]) || 'application/octet-stream';
      const isBase64 = /;base64/i.test(parts[0]);
      if (isBase64) {
        const bin = atob(parts[1]);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return saveBytesWithDialog(bytes, { ...opts, mime });
      } else {
        const decoded = decodeURIComponent(parts[1]);
        return saveTextWithDialog(decoded, { ...opts, mime });
      }
    }
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    return saveBlobWithDialog(blob, opts);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    toast.error(`No se pudo preparar la descarga (${msg})`);
    return false;
  }
}
