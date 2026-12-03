import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import { Cloud, Headphones, LockKeyhole } from 'lucide-react';
import { useAppSnapshot } from '../../store/AppContext';
import { useWestAccount, westAccountData } from '../../lib/westAccount';
import type { OwaBackupFile } from '../../lib/owaBackup';
import WestSelect from './WestSelect';

const Owner = import.meta.env.VITE_WEST_OWNER_BUILD === '1' ? lazy(() => import('./WestOwnerPanel')) : null;
const areas = ['Inicio', 'Estudio', 'Planificador', 'Tareas', 'Cursos', 'Música', 'Pizarra', 'Grabadora', 'Ajustes', 'Otro'].map(label => ({value:label,label}));
const kinds = [{value:'suggestion',label:'Sugerencia'}, {value:'problem',label:'Error'}, {value:'proposal',label:'Propuesta'}];
const cloudKeys = new Set(['west_home_bento_v9', 'west_schedule_store_v1', 'owa_featured_v2', 'owa_planner_v3', 'owa_timer_link_v1']);
type Backup = { revision: number; updatedAt: string; payload?: OwaBackupFile };
type Panel = 'backup' | 'privacy' | 'support';
type Feedback = { text: string; error?: boolean };

function PanelFeedback({ feedback }: { feedback?: Feedback }) {
  return <p className="west-account-feedback" role={feedback?.error ? 'alert' : 'status'}>{feedback?.text}</p>;
}

function cloudStorage(entries: Record<string, string> | undefined) {
  return Object.fromEntries(Object.entries(entries || {}).filter(([key, value]) => cloudKeys.has(key) && typeof value === 'string'));
}

export default function WestAccountData() {
  const account = useWestAccount();
  const read = useAppSnapshot();
  const [consent, setConsent] = useState<boolean>();
  const [backup, setBackup] = useState<Backup | null>();
  const [busy, setBusy] = useState<Partial<Record<Panel, boolean>>>({});
  const [messages, setMessages] = useState<Partial<Record<Panel, Feedback>>>({});
  const activeActions = useRef(new Set<Panel>());
  const [kind, setKind] = useState('suggestion');
  const [area, setArea] = useState('Inicio');
  const [detail, setDetail] = useState('');
  const [restore, setRestore] = useState(false);
  const requestId = useRef('');

  useEffect(() => {
    setConsent(undefined); setBackup(undefined); setRestore(false); setMessages({}); requestId.current = '';
    if (!account.connected) return;
    let active = true;
    void westAccountData<boolean>('west_usage_consent').then(value => { if (active) setConsent(value); }).catch(() => {
      if (active) show('privacy', 'No se pudo consultar tu preferencia. Puedes reintentar.', true);
    });
    void westAccountData<Backup | null>('west_backup').then(value => { if (active) setBackup(value); }).catch(() => {
      if (active) show('backup', 'No se pudo consultar la copia. Puedes reintentar.', true);
    });
    return () => { active = false; };
  }, [account.connected, account.email]);

  function show(panel: Panel, text: string, error = false) {
    setMessages(previous => ({ ...previous, [panel]: { text, error } }));
  }

  async function run(panel: Panel, pending: string, operation: () => Promise<void>) {
    if (activeActions.current.has(panel)) return;
    activeActions.current.add(panel);
    setBusy(previous => ({ ...previous, [panel]: true }));
    show(panel, pending);
    try { await operation(); }
    catch (error) { show(panel, error instanceof Error ? error.message : String(error), true); }
    finally {
      activeActions.current.delete(panel);
      setBusy(previous => ({ ...previous, [panel]: false }));
    }
  }

  const checkBackup = () => run('backup', 'Consultando la copia…', async () => {
    const copy = await westAccountData<Backup | null>('west_backup');
    setBackup(copy);
    show('backup', copy ? 'Copia disponible.' : 'Aún puedes guardar tu primera copia.');
  });

  const readPrivacy = () => run('privacy', 'Consultando tu preferencia…', async () => {
    const enabled = await westAccountData<boolean>('west_usage_consent');
    setConsent(enabled);
    show('privacy', enabled ? 'Estadísticas compartidas.' : 'Estadísticas privadas.');
  });

  const changePrivacy = () => run('privacy', 'Guardando tu preferencia…', async () => {
    const enabled = await westAccountData<boolean>('west_usage_consent', { p_enabled: !consent });
    setConsent(enabled);
    window.dispatchEvent(new Event('west:usage-consent'));
    show('privacy', enabled ? 'Compartir estadísticas está activado.' : 'Permiso retirado. Las métricas compartidas se eliminaron.');
  });

  const saveBackup = () => run('backup', 'Guardando tu copia…', async () => {
    const { collectBackup } = await import('../../lib/owaBackup');
    const exported = await collectBackup();
    const state = read();
    const musicTracks = state.tracks.filter(track => track.source !== 'local' && track.url?.startsWith('https://')).map(track => ({
      ...track, localAudioPath: undefined, filePath: undefined, audioFile: undefined,
      coverImage: track.coverImage?.startsWith('https://') ? track.coverImage : undefined,
    }));
    const { tracks: _tracks, ...base } = (exported.idb?.value || {}) as Record<string, unknown>;
    const localStorage = cloudStorage(exported.localStorage);
    const payload = { ...exported, localStorage, idb: exported.idb ? { ...exported.idb, value: base } : null, musicTracks };
    if (backup === undefined) throw new Error('Consulta primero el estado de tu copia.');
    setBackup(await westAccountData<Backup>('west_backup', { p_revision: backup?.revision || 0, p_payload: payload }));
    show('backup', 'Copia guardada en tu cuenta.');
  });

  const restoreBackup = () => run('backup', 'Restaurando tu copia…', async () => {
    const cloud = await westAccountData<Backup | null>('west_backup', { p_read: true });
    const payload = cloud?.payload;
    if (!payload) throw new Error('Tu cuenta todavía no tiene una copia.');
    if (payload.version !== 2 || (payload.idb && (payload.idb.key !== 'owa_studio_data'
      || !payload.idb.value || typeof payload.idb.value !== 'object' || Array.isArray(payload.idb.value)))) {
      throw new Error('La copia de la cuenta tiene un formato incompatible.');
    }
    const { applyBackup } = await import('../../lib/owaBackup');
    const result = await applyBackup({ ...payload, localStorage: cloudStorage(payload.localStorage) });
    if (!result.ok) throw new Error(result.message);
    window.location.reload();
  });

  const send = (event: FormEvent) => {
    event.preventDefault();
    const text = detail.trim();
    if (text.length < 12 || text.length > 4000) return;
    void run('support', 'Enviando tu reporte…', async () => {
      requestId.current ||= crypto.randomUUID();
      await westAccountData('west_feedback', { p_kind: kind, p_area: area, p_detail: text, p_id: requestId.current });
      setDetail(''); requestId.current = ''; show('support', 'Reporte recibido. Gracias por describirlo.');
    });
  };

  return <div className="west-account-data">
    {account.connected && <>
      <section className="west-account-card bento-card" aria-label="Copia en la cuenta">
        <header><Cloud size={17}/><h3>Copia en la cuenta</h3></header>
        <p>{backup ? `Última copia · ${new Date(backup.updatedAt).toLocaleString('es')}` : backup === null ? 'Aún no hay una copia.' : 'Estado de la copia sin confirmar.'}</p>
        <p>Incluye el espacio de trabajo y la biblioteca en línea. Los archivos de audio locales siguen en este equipo.</p>
        <div className="west-account-actions">
          <button className="btn-secondary" type="button" disabled={busy.backup} onClick={checkBackup}>Consultar</button>
          <button className="btn-primary" type="button" disabled={busy.backup || backup === undefined || restore} onClick={saveBackup}>Guardar copia</button>
          {backup && !restore && <button className="btn-secondary" type="button" disabled={busy.backup} onClick={()=>setRestore(true)}>Restaurar copia</button>}
        </div>
        {restore && <div className="west-account-restore"><p>Se aplicarán las tareas, apuntes y ajustes guardados.</p><div className="west-account-actions">
          <button className="btn-secondary" type="button" disabled={busy.backup} onClick={()=>setRestore(false)}>Cancelar</button>
          <button className="btn-primary" type="button" disabled={busy.backup} onClick={restoreBackup}>Confirmar restauración</button></div></div>}
        <PanelFeedback feedback={messages.backup} />
      </section>
      <section className="west-account-card bento-card" aria-label="Privacidad y métricas">
        <header><LockKeyhole size={17}/><h3>Privacidad</h3></header>
        <div className="west-privacy-row">
          <div><strong>Compartir estadísticas de uso</strong><p>Totales diarios de estudio, música y descargas. Puedes retirar el permiso cuando quieras.</p></div>
          {consent === undefined ? <button className="btn-secondary" type="button" disabled={busy.privacy} onClick={readPrivacy}>Consultar preferencia</button> :
            <button className="west-privacy-switch" type="button" role="switch" aria-label="Compartir estadísticas de uso" aria-checked={consent} disabled={busy.privacy} onClick={changePrivacy}>
              <span aria-hidden="true" />
            </button>}
        </div>
        <PanelFeedback feedback={messages.privacy} />
      </section>
    </>}
    <section className="west-account-card bento-card" aria-label="Soporte">
      <header><Headphones size={18}/><h3>Soporte</h3></header>
      {account.connected ? <form onSubmit={send}>
        <div className="west-support-fields">
          <div><label htmlFor="west-report-kind">Tipo</label><WestSelect id="west-report-kind" ariaLabel="Tipo de reporte" value={kind} options={kinds} disabled={busy.support} onChange={value=>{setKind(value);requestId.current='';}} /></div>
          <div><label htmlFor="west-report-area">Apartado</label><WestSelect id="west-report-area" ariaLabel="Apartado del reporte" value={area} options={areas} disabled={busy.support} onChange={value=>{setArea(value);requestId.current='';}} /></div>
        </div>
        <label>Descripción<textarea className="input-base" value={detail} required minLength={12} maxLength={4000} rows={4} disabled={busy.support}
          onChange={e=>{setDetail(e.target.value);requestId.current='';}} placeholder="Qué ocurrió, qué esperabas y cómo reproducirlo" /></label>
        <p>Tu correo de cuenta se adjunta al reporte para poder responderte.</p>
        <button className="btn-primary" disabled={busy.support || detail.trim().length < 12} type="submit">Enviar reporte</button>
      </form> : <p>Conecta tu cuenta para enviar un reporte.</p>}
      <PanelFeedback feedback={messages.support} />
    </section>
    {Owner && account.connected && <Suspense fallback={null}><Owner/></Suspense>}
  </div>;
}
