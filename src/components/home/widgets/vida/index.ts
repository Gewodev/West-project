import './vida.css';
import type { WidgetFamily } from '../../types';
import { Clima } from './Clima';
import { Musica } from './Musica';

export const vidaWidgets: WidgetFamily = {
  clima_hora: Clima,
  musica_reciente: Musica,
};
