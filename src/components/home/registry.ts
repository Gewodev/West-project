import type { WidgetFamily } from './types';
import { agendaWidgets } from './widgets/agenda';
import { tiempoWidgets } from './widgets/tiempo';
import { vidaWidgets } from './widgets/vida';

export const HOME_WIDGETS: WidgetFamily = { ...tiempoWidgets, ...agendaWidgets, ...vidaWidgets };
