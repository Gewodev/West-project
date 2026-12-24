import './tiempo.css';
import type { WidgetFamily } from '../../types';
import { Constancia } from './Constancia';
import { EstudioCursos } from './EstudioCursos';
import { MetaDiaria } from './MetaDiaria';
import { PomodoroRapido } from './Pomodoro';
import { Pulso } from './Pulso';
import { Racha } from './Racha';
import { Reloj } from './Reloj';
import { Ritmo } from './Ritmo';

export const tiempoWidgets: WidgetFamily = {
  racha: Racha,
  meta_diaria: MetaDiaria,
  pomodoro_rapido: PomodoroRapido,
  constancia: Constancia,
  progreso_semanal: Ritmo,
  pulso_dia: Pulso,
  reloj_analogico: Reloj,
  estudio_cursos: EstudioCursos,
};
