import { memo } from 'react';
import { BookOpen, CalendarDays, ListChecks, Music, NotebookPen, Timer } from 'lucide-react';
import { useAppSlice, type ViewId } from '../../../../store/AppContext';
import type { WidgetProps } from '../../types';
import { WidgetCard } from '../../WidgetCard';

const LINKS: [ViewId, string, typeof Timer][] = [
  ['estudio', 'Estudio', Timer], ['tareas', 'Tareas', ListChecks], ['notas', 'Notas', NotebookPen],
  ['cursos', 'Cursos', BookOpen], ['planificacion', 'Agenda', CalendarDays], ['musica', 'Música', Music],
];

export const Accesos = memo(function Accesos(_: WidgetProps) {
  const { setNavigateTo } = useAppSlice(['setNavigateTo']);
  return (
    <WidgetCard plain title="Accesos rápidos" className="wv-links">
      <nav aria-label="Accesos rápidos">
        {LINKS.map(([view, label, Icon]) => (
          <button key={view} type="button" className="unstyled-btn wv-btn wv-hover" onClick={() => setNavigateTo(view)}><Icon strokeWidth={1.6} aria-hidden="true" /><span>{label}</span></button>
        ))}
      </nav>
    </WidgetCard>
  );
});
