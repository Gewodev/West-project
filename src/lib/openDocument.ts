import { invoke } from '@tauri-apps/api/core';

/** Aviso para archivos que Windows ejecutaría: West los muestra en su carpeta. */
export const SHOWN_IN_FOLDER = 'Este archivo es un programa. Te lo mostramos en su carpeta para que decidas si abrirlo.';

/**
 * Abre un archivo o carpeta con su aplicación predeterminada.
 * Devuelve false si era un programa y solo se mostró en su carpeta.
 */
export function openDocument(path: string): Promise<boolean> {
  return invoke<boolean>('open_document', { path });
}
