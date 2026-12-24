import { Loader2 } from 'lucide-react';
import { useAppSlice } from '../../store/AppContext';

const dateOf = (savedAt: number) =>
  new Date(savedAt).toLocaleString('es', { dateStyle: 'long', timeStyle: 'short' });

/** Pantalla de arranque. Si los datos no responden, espera una decisión en vez de abrir en blanco. */
export function StartupStatus() {
  const { startupIssue, openStartupAnyway } = useAppSlice(['startupIssue', 'openStartupAnyway']);
  if (!startupIssue) {
    return <div className="desktop-startup" role="status"><Loader2 size={20} className="spin" /><span>Preparando tu espacio…</span></div>;
  }
  const { problem, best } = startupIssue;
  return (
    <div className="desktop-startup" role="alert">
      <div className="desktop-startup-issue">
        <h2>{problem === 'slow' ? 'Tus datos están tardando en cargar' : 'No pudimos leer tus datos'}</h2>
        <p>
          {problem === 'slow'
            ? 'No se ha borrado nada. West se abrirá solo cuando termine la lectura.'
            : 'No se ha borrado nada y no guardaremos nada encima mientras veas este aviso. Vuelve a intentarlo o reinicia la computadora.'}
        </p>
        {best && <p>También puedes abrir la copia del {dateOf(best.score)}. Lo que cambiaste después podría no aparecer.</p>}
        <div>
          <button className="btn-primary" onClick={() => window.location.reload()}>Reintentar</button>
          <button className="btn-secondary" onClick={openStartupAnyway}>{best ? 'Abrir esa copia' : 'Empezar sin datos'}</button>
        </div>
      </div>
    </div>
  );
}
