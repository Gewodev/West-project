import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import {
  Bell, Brain, CalendarDays, CircleHelp, Download, Gauge, HardDrive, Home, Keyboard, Music, Palette, PanelLeft, Plug, Sparkles, UserRound,
  type LucideIcon,
} from 'lucide-react';

export interface SettingsSection {
  id: string;
  /** Title of the sidebar block. The account has none: it sits on top with its photo. */
  group: string | null;
  title: string;
  /** Longer accessible name for the sidebar button. */
  name?: string;
  /** Extra words that find the section in the search. */
  words?: string;
  icon: LucideIcon;
  Page: LazyExoticComponent<ComponentType>;
  /** Downloads the code of the section ahead of the click. */
  preload: () => void;
}

const page = (load: () => Promise<{ default: ComponentType }>) => ({ Page: lazy(load), preload: () => { void load().catch(() => {}); } });

/** One entry here is all a new section needs. Old ids stay: other parts of the app open them by name. */
export const SECTIONS: readonly SettingsSection[] = [
  { id: 'perfil', group: null, title: 'Perfil', name: 'Perfil y Cuenta', words: 'cuenta usuario sesion', icon: UserRound, ...page(() => import('./legacy/perfil')) },

  { id: 'inicio', group: 'Espacio', title: 'Inicio', words: 'widgets portada bento', icon: Home, ...page(() => import('./legacy/inicio')) },
  { id: 'apariencia', group: 'Espacio', title: 'Apariencia', words: 'aspecto diseño tema', icon: Palette, ...page(() => import('./legacy/apariencia')) },
  { id: 'complementos', group: 'Espacio', title: 'Barra lateral', words: 'complementos bloques plugins modulos menu', icon: PanelLeft, ...page(() => import('./legacy/complementos')) },
  { id: 'atajos', group: 'Espacio', title: 'Atajos', words: 'teclado comandos teclas', icon: Keyboard, ...page(() => import('./legacy/atajos')) },

  { id: 'estudio', group: 'Herramientas', title: 'Estudio', words: 'pomodoro temporizador cronometro', icon: Brain, ...page(() => import('./legacy/estudio')) },
  { id: 'planificador', group: 'Herramientas', title: 'Planificador', name: 'Planificador y Horario', words: 'horario clases habitos', icon: CalendarDays, ...page(() => import('./legacy/planificador')) },
  { id: 'musica', group: 'Herramientas', title: 'Música', name: 'Música y Audio', words: 'audio canciones', icon: Music, ...page(() => import('./legacy/musica')) },

  { id: 'conexiones', group: 'Servicios', title: 'Conexiones', words: 'google internet red', icon: Plug, ...page(() => import('./legacy/conexiones')) },
  { id: 'notificaciones', group: 'Servicios', title: 'Notificaciones', words: 'avisos sonidos alertas', icon: Bell, ...page(() => import('./legacy/notificaciones')) },

  { id: 'actualizaciones', group: 'Aplicación', title: 'Actualizaciones', words: 'version update', icon: Download, ...page(() => import('./legacy/actualizaciones')) },
  { id: 'sistema', group: 'Aplicación', title: 'Datos', name: 'Sistema y Datos', words: 'respaldo almacenamiento sistema', icon: HardDrive, ...page(() => import('./legacy/sistema')) },
];

const ALIASES: Record<string, string> = { navegacion: 'complementos' };
export const sectionId = (id: string | null | undefined): string | null => {
  const known = id ? ALIASES[id] ?? id : null;
  return SECTIONS.some(section => section.id === known) ? known : null;
};
