import { SECTIONS } from './sections';

export interface SettingsOption {
  /** Same id as the `data-setting` of its row. */
  id: string;
  section: string;
  label: string;
  /** Other words people use for it. */
  words?: string;
  /** Row to show when this one is hidden because its switch is off. */
  parent?: string;
}

const list = (section: string, rows: [id: string, label: string, words?: string, parent?: string][]): SettingsOption[] =>
  rows.map(([id, label, words, parent]) => ({ id, section, label, words, parent }));

/** Everything the search can find, in the order the pages show it. */
export const OPTIONS: readonly SettingsOption[] = [
  ...list('inicio', [
    ['inicio-editar', 'Organizar la página', 'editar cuadricula mover tamaño'],
    ['inicio-diseno', 'Diseño de Inicio', 'preajuste equilibrado enfoque academico esencial'],
    ['inicio-espacio', 'Espacio entre widgets', 'densidad separacion compacto amplio'],
    ['inicio-widgets', 'Elegir widgets', 'mostrar ocultar activar'],
    ['inicio-musica', 'Widget de Música', 'reproductor carrusel'],
    ['inicio-meta', 'Widget de Meta diaria', 'anillo barra numero'],
    ['inicio-actividad', 'Widget de Actividad', 'constancia meses mapa'],
    ['clima-ciudad', 'Ciudad del clima', 'tiempo ubicacion'],
    ['clima-unidad', 'Temperatura', 'celsius fahrenheit grados clima'],
    ['frase', 'Frase de la barra superior', 'motivacional motivadora cita'],
    ['frase-fija', 'Fijar la frase', 'bloquear'],
    ['frase-dia', 'Frase del día', 'cambiar otra'],
  ]),
  ...list('perfil', [
    ['h:Cuentas Conectadas', 'Cuentas Conectadas', 'google sesion'],
    ['h:Servicios de Google', 'Servicios de Google', 'calendario classroom drive'],
    ['h:Uso en este dispositivo', 'Uso en este dispositivo', 'tiempo estadisticas'],
  ]),
  ...list('apariencia', [
    ['h:Barra lateral', 'Barra lateral', 'ancho menu lateral'],
  ]),
  ...list('atajos', [
    ['h:Acciones y atajos', 'Acciones y atajos', 'teclado comandos'],
    ['h:Atajos del espacio de trabajo', 'Atajos del espacio de trabajo', 'teclas'],
    ['h:Horario rápido', 'Horario rápido', 'atajo horario'],
  ]),
  ...list('estudio', [
    ['h:Tiempos y descansos', 'Tiempos y descansos', 'pomodoro enfoque descanso cronometro meta diaria ciclos'],
    ['h:Ventana independiente', 'Ventana independiente', 'temporizador flotante'],
  ]),
  ...list('planificador', [
    ['h:Hábitos de agua y ejercicio', 'Hábitos de agua y ejercicio', 'agua ejercicio metricas'],
  ]),
  ...list('musica', [
    ['h:Calidad de canal y Canvas', 'Calidad de canal y Canvas', 'streaming calidad canvas video'],
    ['h:Perfil de sonido', 'Perfil de sonido', 'ecualizador volumen nivelacion'],
    ['h:Letras sincronizadas', 'Letras sincronizadas', 'lyrics letra iluminacion'],
    ['h:Zona de Peligro', 'Zona de Peligro', 'borrar eliminar biblioteca'],
  ]),
  ...list('conexiones', [
    ['h:Estado de red', 'Estado de red', 'internet latencia velocidad'],
    ['h:Cuenta y servicios de Google', 'Cuenta y servicios de Google', 'google'],
    ['h:Google Gemini IA', 'Google Gemini IA', 'clave api gemini ia'],
  ]),
  ...list('sistema', [
    ['h:Sobre West', 'Sobre West', 'version tauri entorno'],
    ['h:Peso de la app', 'Peso de la app', 'almacenamiento espacio disco'],
    ['h:Rutas de la aplicación', 'Rutas de la aplicación', 'carpetas datos explorador'],
  ]),
];

export const optionById = (id: string) => OPTIONS.find(option => option.id === id);

export const plain = (text: string) => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export interface SearchHit { section: string; option?: string; label: string; place: string }

const INDEX = [
  ...SECTIONS.map(section => ({
    hit: { section: section.id, label: section.title, place: section.group ?? 'Tu cuenta' } as SearchHit,
    title: plain(section.title), text: plain(`${section.title} ${section.name ?? ''} ${section.words ?? ''}`),
  })),
  ...OPTIONS.map(option => {
    const place = SECTIONS.find(section => section.id === option.section)?.title ?? '';
    return {
      hit: { section: option.section, option: option.id, label: option.label, place } as SearchHit,
      title: plain(option.label), text: plain(`${option.label} ${option.words ?? ''} ${place}`),
    };
  }),
];

export function searchSettings(query: string): SearchHit[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return INDEX
    .map((entry, order) => {
      if (!words.every(word => entry.text.includes(word))) return null;
      // Names that start with the query first, then names that contain it, then related words.
      const rank = entry.title.startsWith(words[0]) ? 0 : words.every(word => entry.title.includes(word)) ? 1 : 2;
      return { hit: entry.hit, rank, order };
    })
    .filter(entry => entry !== null)
    .sort((a, b) => a.rank - b.rank || a.order - b.order)
    .map(entry => entry.hit);
}
