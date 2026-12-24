import './agenda.css';
import type { WidgetFamily } from '../../types';
import { Enfoque } from './Enfoque';
import { Horario } from './Horario';
import { StatTareas } from './StatTareas';
import { Tareas } from './Tareas';

export const agendaWidgets: WidgetFamily = {
  horario_tiempo_real: Horario,
  tareas_pendientes: Tareas,
  stat_tareas: StatTareas,
  enfoque_dia: Enfoque,
};
