import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { isTauri } from '@tauri-apps/api/core';
import { Copy, Flag, ImagePlus, Lightbulb, Mail, Send, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { useWestAccount, westAccountData } from '../../lib/westAccount';
import { readValidatedReportImage, WEST_QUICK_REPORT_EVENT, type QuickReportPayload } from '../../lib/quickReport';
import WestSelect from './WestSelect';
import './quick-report.css';

const OWNER_SUPPORT_EMAIL = 'maxcerronbarrial@gmail.com';
const KIND_OPTIONS = [
  { value: 'problem', label: 'Error' },
  { value: 'suggestion', label: 'Sugerencia' },
  { value: 'proposal', label: 'Propuesta' },
];
const AREA_OPTIONS = [
  'Inicio',
  'Estudio',
  'Calendario',
  'Planificador',
  'Tareas',
  'Apuntes',
  'Cursos',
  'Música',
  'Descargas',
  'IA y Charvis',
  'YouTube Music',
  'Plugins',
  'Ajustes',
  'General',
].map(label => ({ value: label, label }));

function buildInitialDetail(payload: QuickReportPayload): string {
  if (payload.detail && payload.detail.trim().length >= 12) return payload.detail.trim();
  if (payload.errorMessage) {
    const cleanErr = payload.errorMessage.trim();
    const base = payload.summary ? `${payload.summary}\n` : '';
    const line = `${base}Error detectado: ${cleanErr}`;
    return line.length >= 12 ? line : `${line} — reportado desde West`;
  }
  if (payload.summary) {
    return payload.summary.trim().length >= 12 ? payload.summary.trim() : `${payload.summary.trim()} — detalle adicional`;
  }
  return 'Reporte enviado desde West 6.49.0';
}

function buildContextSuffix(metadata?: Record<string, string | number | undefined>): string {
  if (!metadata) return '';
  const entries = Object.entries(metadata)
    .filter(([, v]) => v !== undefined && String(v).trim() !== '')
    .map(([k, v]) => `${k}: ${String(v).trim()}`);
  if (!entries.length) return '';
  return `\n\n--- Contexto ---\n${entries.join(' · ')}`;
}

export default function QuickReportModal() {
  const account = useWestAccount();
  const [payload, setPayload] = useState<QuickReportPayload | null>(null);
  const [kind, setKind] = useState<'problem' | 'suggestion' | 'proposal'>('problem');
  const [area, setArea] = useState('General');
  const [detail, setDetail] = useState('');
  const [includeMeta, setIncludeMeta] = useState(true);
  const [snapshotUrl, setSnapshotUrl] = useState('');
  const [snapshotName, setSnapshotName] = useState('');
  const [busy, setBusy] = useState(false);
  const requestId = useRef('');
  const dialogRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const close = () => {
    if (!busy) setPayload(null);
  };
  useDialogFocus(dialogRef, !!payload, close);

  useEffect(() => {
    const onOpen = (event: Event) => {
      const next = (event as CustomEvent<QuickReportPayload>).detail || {};
      requestId.current = crypto.randomUUID();
      setPayload(next);
      setKind(next.kind || 'problem');
      setArea(next.area && AREA_OPTIONS.some(o => o.value === next.area) ? next.area : 'General');
      setDetail(buildInitialDetail(next));
      setIncludeMeta(true);
      setSnapshotUrl(next.snapshotDataUrl || '');
      setSnapshotName(next.snapshotDataUrl ? 'Imagen adjunta' : '');
      setBusy(false);
    };
    window.addEventListener(WEST_QUICK_REPORT_EVENT, onOpen);
    return () => window.removeEventListener(WEST_QUICK_REPORT_EVENT, onOpen);
  }, []);

  if (!payload) return null;

  const metaSuffix = includeMeta ? buildContextSuffix(payload.metadata) : '';
  const combinedDetail = `${detail.trim()}${metaSuffix}`.slice(0, 4000);
  const readyToSend = detail.trim().length >= 12;

  const handleImagePick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = await readValidatedReportImage(file);
      setSnapshotUrl(parsed.dataUrl);
      setSnapshotName(parsed.name);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo cargar la imagen.');
    }
  };

  const copySnapshot = async () => {
    if (!snapshotUrl) return;
    try {
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        const res = await fetch(snapshotUrl);
        const blob = await res.blob();
        await navigator.clipboard.write([new ClipboardItem({ [blob.type || 'image/png']: blob })]);
        toast.success('Captura copiada al portapapeles');
        return;
      }
    } catch {
      /* Fallback below */
    }
    try {
      await navigator.clipboard?.writeText(combinedDetail);
      toast.success('Detalle del reporte copiado');
    } catch {
      toast.error('No se pudo copiar la captura');
    }
  };

  const openMailFallback = async () => {
    const kindLabel = KIND_OPTIONS.find(k => k.value === kind)?.label || 'Reporte';
    const subject = encodeURIComponent(`[West 6.49.0 · ${kindLabel}] ${area}`);
    const body = encodeURIComponent(combinedDetail);
    const mailUrl = `mailto:${OWNER_SUPPORT_EMAIL}?subject=${subject}&body=${body}`;
    if (isTauri()) {
      try {
        const { openUrl } = await import('@tauri-apps/plugin-opener');
        await openUrl(mailUrl);
        setPayload(null);
        return;
      } catch {
        /* Fallback below */
      }
    }
    const link = document.createElement('a');
    link.href = mailUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.click();
    setPayload(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!readyToSend || busy) return;
    if (!account.connected) {
      await openMailFallback();
      return;
    }
    setBusy(true);
    try {
      const id = requestId.current || crypto.randomUUID();
      requestId.current = id;
      await westAccountData('west_feedback', {
        p_kind: kind,
        p_area: area,
        p_detail: combinedDetail,
        p_id: id,
      });
      toast.success('Reporte enviado a Centro West');
      setPayload(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo enviar el reporte.');
      setBusy(false);
    }
  };

  const headerTitle = payload.title || (kind === 'problem' ? 'Reportar error' : 'Enviar sugerencia');
  const Icon = kind === 'problem' ? Flag : Lightbulb;

  return createPortal(
    <div
      className="west-report-backdrop"
      onPointerDown={e => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        ref={dialogRef}
        className="west-report-modal"
        role="dialog"
        aria-modal="true"
        aria-label={headerTitle}
        aria-busy={busy}
      >
        <header className="west-report-head">
          <div className="west-report-title-group">
            <span className={`west-report-icon ${kind === 'problem' ? 'is-problem' : ''}`} aria-hidden="true">
              <Icon size={15} />
            </span>
            <h2>{headerTitle}</h2>
            <span className="west-report-version">West 6.49.0</span>
          </div>
          <button type="button" className="west-report-close" aria-label="Cerrar ventana de reporte" onClick={close} disabled={busy}>
            <X size={16} />
          </button>
        </header>

        <form onSubmit={e => void handleSubmit(e)} style={{ display: 'grid', gap: 11 }}>
          <div className="west-report-row">
            <div className="west-report-field">
              <span>Tipo</span>
              <WestSelect
                ariaLabel="Tipo de reporte"
                compact
                value={kind}
                options={KIND_OPTIONS}
                disabled={busy}
                onChange={v => {
                  setKind(v as 'problem' | 'suggestion' | 'proposal');
                  requestId.current = crypto.randomUUID();
                }}
              />
            </div>
            <div className="west-report-field">
              <span>Apartado</span>
              <WestSelect
                ariaLabel="Apartado del reporte"
                compact
                value={area}
                options={AREA_OPTIONS}
                disabled={busy}
                onChange={v => {
                  setArea(v);
                  requestId.current = crypto.randomUUID();
                }}
              />
            </div>
          </div>

          <label className="west-report-field">
            <span>Detalle</span>
            <textarea
              className="west-report-textarea"
              value={detail}
              required
              minLength={12}
              maxLength={3500}
              disabled={busy}
              onChange={e => {
                setDetail(e.target.value);
                requestId.current = crypto.randomUUID();
              }}
              placeholder="Describe qué pasó o qué canción/portada/letra deseas sugerir…"
            />
          </label>

          <div className="west-report-meta-row">
            <label className="west-report-context-toggle">
              <input type="checkbox" checked={includeMeta} onChange={e => setIncludeMeta(e.target.checked)} />
              <span>Adjuntar contexto automático (versión, vista, metadatos)</span>
            </label>
            <span>{combinedDetail.length}/4000</span>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            hidden
            onChange={e => void handleImagePick(e)}
          />

          <div className="west-report-attach-row">
            <button
              type="button"
              className="west-report-attach-btn"
              onClick={() => fileInputRef.current?.click()}
              disabled={busy}
            >
              <ImagePlus size={14} />
              <span>{snapshotUrl ? 'Cambiar foto (opcional)' : 'Adjuntar foto (opcional)'}</span>
            </button>
            <small>PNG, JPG o WebP · máx. 5 MB</small>
          </div>

          {snapshotUrl && (
            <div className="west-report-snap">
              <div className="west-report-snap-head">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  <ImagePlus size={13} /> {snapshotName || 'Foto adjunta'}
                </span>
                <div className="west-report-snap-actions">
                  <button type="button" onClick={() => void copySnapshot()}>
                    <Copy size={11.5} /> Copiar imagen
                  </button>
                  <button type="button" onClick={() => { setSnapshotUrl(''); setSnapshotName(''); }}>
                    Quitar
                  </button>
                </div>
              </div>
              <img className="west-report-snap-img" src={snapshotUrl} alt="Foto adjunta al reporte en West" />
            </div>
          )}

          <footer className="west-report-foot">
            <span className="west-report-account-note">
              {account.connected ? `Desde ${account.email || 'tu cuenta West'}` : `Sin cuenta conectada · destino ${OWNER_SUPPORT_EMAIL}`}
            </span>
            <div className="west-report-foot-actions">
              <button type="button" className="btn-secondary" onClick={close} disabled={busy}>
                Cancelar
              </button>
              {account.connected ? (
                <button type="submit" className="btn-primary" disabled={busy || !readyToSend}>
                  <Send size={13.5} />
                  <span>{busy ? 'Enviando…' : 'Enviar reporte'}</span>
                </button>
              ) : (
                <button type="submit" className="btn-primary" disabled={busy || !readyToSend}>
                  <Mail size={13.5} />
                  <span>Enviar por correo</span>
                </button>
              )}
            </div>
          </footer>
        </form>
      </div>
    </div>,
    document.body
  );
}
