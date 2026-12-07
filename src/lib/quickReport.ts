export const WEST_QUICK_REPORT_EVENT = 'west:open-quick-report';

const ALLOWED_IMAGE_MIME = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_REPORT_IMAGE_BYTES = 5 * 1024 * 1024;

export interface QuickReportPayload {
  kind?: 'problem' | 'suggestion' | 'proposal';
  area?: string;
  title?: string;
  summary?: string;
  detail?: string;
  errorMessage?: string;
  snapshotDataUrl?: string;
  metadata?: Record<string, string | number | undefined>;
}

const VIEW_AREA_MAP: Record<string, string> = {
  inicio: 'Inicio',
  cursos: 'Cursos',
  estudio: 'Estudio',
  pomodoro: 'Estudio',
  tareas: 'Tareas',
  notas: 'Apuntes',
  apuntes: 'Apuntes',
  planificacion: 'Calendario',
  calendario: 'Calendario',
  musica: 'Música',
  descargas: 'Descargas',
  plugins: 'Plugins',
  marketplace: 'Marketplace',
  ajustes: 'Ajustes',
  charvis: 'IA y Charvis',
  pizarra: 'Plugins',
};

export function inferReportArea(activeView?: string, text?: string): string {
  const probe = `${activeView || ''} ${text || ''}`.toLowerCase();
  if (/(descarg|yt-dlp|cola de descarga|formato de salida|mp3|mp4)/i.test(probe)) return 'Descargas';
  if (/(letra|sincroniz|portada|lrc|lrclib|lyrics|spotify|deezer|reprodu|audio|cola musical|artista)/i.test(probe)) return 'Música';
  if (/(gemini|charvis|\bia\b|transcrib|modelo de voz|dictado)/i.test(probe)) return 'IA y Charvis';
  if (/(horario|schedule)/i.test(probe)) return 'Calendario';
  if (/(calendario|evento|sesi[oó]n)/i.test(probe)) return 'Calendario';
  if (/(tarea|subtarea|pendiente)/i.test(probe)) return 'Tareas';
  if (/(apunte|nota|latex|pdf)/i.test(probe)) return 'Apuntes';
  if (/(curso|materia|asignatura)/i.test(probe)) return 'Cursos';
  if (/(pomodoro|temporizador|estudio|enfoque|descanso)/i.test(probe)) return 'Estudio';
  if (/(ajuste|comando|atajo|cuenta west|google|backup|copia|tema)/i.test(probe)) return 'Ajustes';
  if (/(grabadora|pizarra|plugin)/i.test(probe)) return 'Plugins';
  const normalizedView = (activeView || '').trim().toLowerCase();
  return VIEW_AREA_MAP[normalizedView] || 'General';
}

function activeDomViewHint(): { view: string; heading: string } {
  if (typeof document === 'undefined') return { view: '', heading: '' };
  const activeNav = document.querySelector<HTMLElement>('[aria-current="page"], .orca-nav-item.active, .angu-mobile-tab.active');
  const navLabel = activeNav?.innerText?.trim() || activeNav?.getAttribute('aria-label') || '';
  const headingEl = document.querySelector<HTMLElement>('.main-content h1, .main-content h2, [role="dialog"] h2, [role="dialog"] h4');
  const heading = headingEl?.innerText?.trim().replace(/\s+/g, ' ').slice(0, 80) || '';
  return { view: navLabel, heading };
}

/**
 * Validate and re-encode a user-selected image (PNG, JPEG or WebP <= 5 MB)
 * through an isolated canvas to strip EXIF/GPS metadata and neutralize malformed payloads.
 */
export async function readValidatedReportImage(file: File): Promise<{ dataUrl: string; name: string }> {
  if (!ALLOWED_IMAGE_MIME.has(file.type)) {
    throw new Error('Formato no permitido. Usa PNG, JPG o WebP.');
  }
  if (file.size <= 0 || file.size > MAX_REPORT_IMAGE_BYTES) {
    throw new Error('La imagen debe pesar máximo 5 MB.');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        try {
          const maxW = 1280;
          const scale = img.naturalWidth > maxW ? maxW / img.naturalWidth : 1;
          const w = Math.max(1, Math.round(img.naturalWidth * scale));
          const h = Math.max(1, Math.round(img.naturalHeight * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('No se pudo procesar la imagen.'));
            return;
          }
          ctx.drawImage(img, 0, 0, w, h);
          const outMime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
          resolve(canvas.toDataURL(outMime, 0.84));
        } catch {
          reject(new Error('No se pudo leer la imagen seleccionada.'));
        }
      };
      img.onerror = () => reject(new Error('El archivo seleccionado no es una imagen válida.'));
      img.src = objectUrl;
    });
    const cleanName = file.name.replace(/[^\w.\-\s()áéíóúüñÁÉÍÓÚÜÑ]/g, '').trim() || 'imagen-adjunta';
    return { dataUrl, name: cleanName.slice(0, 80) };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function openQuickReport(payload: QuickReportPayload): Promise<void> {
  const domHint = activeDomViewHint();
  const area = payload.area || inferReportArea(domHint.view, `${payload.errorMessage || ''} ${payload.summary || ''} ${payload.detail || ''}`);
  const enriched: QuickReportPayload = {
    ...payload,
    area,
    snapshotDataUrl: payload.snapshotDataUrl || undefined,
    metadata: {
      Versión: '6.53.0',
      ...(domHint.view ? { Vista: domHint.view } : {}),
      ...(payload.metadata || {}),
    },
  };
  window.dispatchEvent(new CustomEvent(WEST_QUICK_REPORT_EVENT, { detail: enriched }));
}
