import './vida.css';
import type { WidgetFamily } from '../../types';
import { Accesos } from './Accesos';
import { Agua } from './Agua';
import { Captura } from './Captura';
import { Clima } from './Clima';
import { Cursos } from './Cursos';
import { Habitos } from './Habitos';
import { Musica } from './Musica';
import { Notas, StatNotas } from './Notas';
import { Orden } from './Orden';
import { Tarjetas } from './Tarjetas';

export const vidaWidgets: WidgetFamily = {
  clima_hora: Clima,
  musica_reciente: Musica,
  habitos_hoy: Habitos,
  agua_ejercicio: Agua,
  notas_recientes: Notas,
  stat_notas: StatNotas,
  cursos_progreso: Cursos,
  accesos_rapidos: Accesos,
  orden_rapida: Orden,
  repaso_tarjetas: Tarjetas,
  captura_rapida: Captura,
};
