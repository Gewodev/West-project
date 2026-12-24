import './agenda.css';
import type { WidgetFamily } from '../../types';
import { Calendario } from './Calendario';
import { Carga } from './Carga';
import { Enfoque } from './Enfoque';
import { Entregas } from './Entregas';
import { Eventos } from './Eventos';
import { Horario } from './Horario';
import { Proxima } from './Proxima';
import { StatTareas } from './StatTareas';
import { Tareas } from './Tareas';

export const agendaWidgets: WidgetFamily = {
  horario_tiempo_real: Horario,
  tareas_pendientes: Tareas,
  stat_tareas: StatTareas,
  destacado_eventos: Eventos,
  entregas_semana: Entregas,
  cuenta_regresiva: Proxima,
  enfoque_dia: Enfoque,
  calendario_mes: Calendario,
  carga_semana: Carga,
};
