import { useState } from 'react';
import { useWestAccount } from '../../lib/westAccount';
import { GoogleClassroomIcon } from './GoogleIcons';
import WestSelect from './WestSelect';

export default function ClassroomCoursePicker({ value, onChange }: { value: string; onChange: (id: string, name?: string) => void }) {
  const account = useWestAccount();
  const [rows, setRows] = useState<{ id: string; name: string; section?: string }[]>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  if (!account.workspaceReady) return null;
  const load = async () => {
    if (loading) return;
    setLoading(true); setError('');
    try { setRows(await (await import('../../lib/google/classroom')).listCourses()); }
    catch { setError('No se pudo consultar Classroom. Comprueba la conexión y el permiso de lectura.'); }
    finally { setLoading(false); }
  };
  return <div className="west-classroom-picker">
    <label className="west-field-label"><GoogleClassroomIcon size={15}/> Vincular con Classroom</label>
    {rows?.length ? <WestSelect ariaLabel="Clase de Google Classroom" value={value} onChange={id=>onChange(id, rows.find(row=>row.id===id)?.name)}
      options={[{value:'',label:'Sin vincular'}, ...rows.map(row=>({value:row.id,label:row.section ? `${row.name} · ${row.section}` : row.name}))]}/> : <>
      {rows && !rows.length && <p role="status">Tu cuenta no tiene clases activas.</p>}
      {error && <p role="alert">{error}</p>}
      <button className="btn-secondary" type="button" onClick={()=>void load()} disabled={loading}>{loading ? 'Consultando clases…' : rows || error ? 'Volver a buscar clases' : 'Cargar mis clases'}</button>
    </>}
  </div>;
}
