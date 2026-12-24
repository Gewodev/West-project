import './tiempo.css';
import type { WidgetFamily } from '../../types';
import { MetaDiaria } from './MetaDiaria';
import { PomodoroRapido } from './Pomodoro';
import { Racha } from './Racha';

export const tiempoWidgets: WidgetFamily = {
  racha: Racha,
  pomodoro_rapido: PomodoroRapido,
  meta_diaria: MetaDiaria,
};
