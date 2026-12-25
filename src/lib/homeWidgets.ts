import {
  BENTO_WIDGET_CATALOG,
  HOME_PRESETS,
  presetWidgets,
  widgetMeta,
  type BentoWidgetId,
  type BentoWidgetItem,
  type HomePreset,
} from './homeCatalog.ts';
import { clampWidgetRect, compactGridLayout, findFirstFreeSlot, hasGridOverlap, resolveGridLayout } from './homeLayout.ts';
import { readNewestMirroredState, writeMirroredState } from './persistentMirror';

export * from './homeCatalog.ts';
export * from './homeLayout.ts';

export const HOME_WIDGETS_STORAGE_KEY = 'west_home_bento_v9';
export const HOME_WIDGETS_LEGACY_V8_KEY = 'west_home_bento_v8';
export const HOME_WIDGETS_LEGACY_V7_KEY = 'west_home_bento_v7';
export const HOME_WIDGETS_LEGACY_V6_KEY = 'west_home_bento_v6';
export const HOME_WIDGETS_LEGACY_V5_KEY = 'west_home_bento_v5';
export const HOME_WIDGETS_LEGACY_V4_KEY = 'west_home_bento_v4';
export const HOME_WIDGETS_EVENT = 'west:home-widgets-changed';
export const HOME_GRID_EDIT_EVENT = 'west:toggle-home-grid-edit';

let homeGridEditRequested = false;

export function requestHomeGridEdit(): void {
  homeGridEditRequested = true;
  window.dispatchEvent(new Event(HOME_GRID_EDIT_EVENT));
}

export function consumeHomeGridEditRequest(): boolean {
  const requested = homeGridEditRequested;
  homeGridEditRequested = false;
  return requested;
}

export type BentoDensity = 'tight' | 'balanced' | 'airy';
export type MusicWidgetStyle = 'carrusel' | 'reproductor' | 'compacto';
export type DailyGoalWidgetStyle = 'barra' | 'anillo' | 'minimal';
export type StatsWidgetMode = 'actividad' | 'meta' | 'tendencia';
export type HomeLayoutMode = HomePreset | 'custom';
export type HeatmapMonths = 2 | 4 | 6;

export interface WeatherCityPreset {
  id: string;
  name: string;
  country: string;
  lat: number;
  lon: number;
  timezone: string;
}

export const WEATHER_CITIES: WeatherCityPreset[] = [
  { id: 'auto', name: 'Ubicación automática', country: '', lat: 0, lon: 0, timezone: '' },
  { id: 'lima', name: 'Lima', country: 'PE', lat: -12.0464, lon: -77.0428, timezone: 'America/Lima' },
  { id: 'madrid', name: 'Madrid', country: 'ES', lat: 40.4168, lon: -3.7038, timezone: 'Europe/Madrid' },
  { id: 'cdmx', name: 'Ciudad de México', country: 'MX', lat: 19.4326, lon: -99.1332, timezone: 'America/Mexico_City' },
  { id: 'bogota', name: 'Bogotá', country: 'CO', lat: 4.711, lon: -74.0721, timezone: 'America/Bogota' },
  { id: 'buenos_aires', name: 'Buenos Aires', country: 'AR', lat: -34.6037, lon: -58.3816, timezone: 'America/Argentina/Buenos_Aires' },
  { id: 'santiago', name: 'Santiago', country: 'CL', lat: -33.4489, lon: -70.6693, timezone: 'America/Santiago' },
  { id: 'quito', name: 'Quito', country: 'EC', lat: -0.1807, lon: -78.4678, timezone: 'America/Guayaquil' },
  { id: 'montevideo', name: 'Montevideo', country: 'UY', lat: -34.9011, lon: -56.1645, timezone: 'America/Montevideo' },
  { id: 'nyc', name: 'Nueva York', country: 'US', lat: 40.7128, lon: -74.006, timezone: 'America/New_York' },
  { id: 'miami', name: 'Miami', country: 'US', lat: 25.7617, lon: -80.1918, timezone: 'America/New_York' },
  { id: 'london', name: 'Londres', country: 'UK', lat: 51.5074, lon: -0.1278, timezone: 'Europe/London' },
];

const EXTRA_TZ_FALLBACKS: Record<string, WeatherCityPreset> = {
  'America/Lima': WEATHER_CITIES[1],
  'Europe/Madrid': WEATHER_CITIES[2],
  'America/Mexico_City': WEATHER_CITIES[3],
  'America/Bogota': WEATHER_CITIES[4],
  'America/Argentina/Buenos_Aires': WEATHER_CITIES[5],
  'America/Santiago': WEATHER_CITIES[6],
  'America/Guayaquil': WEATHER_CITIES[7],
  'America/Montevideo': WEATHER_CITIES[8],
  'America/New_York': WEATHER_CITIES[9],
  'Europe/London': WEATHER_CITIES[11],
  'America/La_Paz': { id: 'tz_lapaz', name: 'La Paz', country: 'BO', lat: -16.4897, lon: -68.1193, timezone: 'America/La_Paz' },
  'America/Asuncion': { id: 'tz_asuncion', name: 'Asunción', country: 'PY', lat: -25.2637, lon: -57.5759, timezone: 'America/Asuncion' },
  'America/Caracas': { id: 'tz_caracas', name: 'Caracas', country: 'VE', lat: 10.4806, lon: -66.9036, timezone: 'America/Caracas' },
  'America/Panama': { id: 'tz_panama', name: 'Panamá', country: 'PA', lat: 8.9824, lon: -79.5199, timezone: 'America/Panama' },
  'America/Costa_Rica': { id: 'tz_sanjose', name: 'San José', country: 'CR', lat: 9.9281, lon: -84.0907, timezone: 'America/Costa_Rica' },
  'America/Santo_Domingo': { id: 'tz_sdq', name: 'Santo Domingo', country: 'DO', lat: 18.4861, lon: -69.9312, timezone: 'America/Santo_Domingo' },
  'America/Guatemala': { id: 'tz_guat', name: 'Guatemala', country: 'GT', lat: 14.6349, lon: -90.5069, timezone: 'America/Guatemala' },
  'America/Chicago': { id: 'tz_chi', name: 'Chicago', country: 'US', lat: 41.8781, lon: -87.6298, timezone: 'America/Chicago' },
  'America/Los_Angeles': { id: 'tz_la', name: 'Los Ángeles', country: 'US', lat: 34.0522, lon: -118.2437, timezone: 'America/Los_Angeles' },
  'America/Sao_Paulo': { id: 'tz_sp', name: 'São Paulo', country: 'BR', lat: -23.5505, lon: -46.6333, timezone: 'America/Sao_Paulo' },
  'Europe/Paris': { id: 'tz_par', name: 'París', country: 'FR', lat: 48.8566, lon: 2.3522, timezone: 'Europe/Paris' },
  'Europe/Berlin': { id: 'tz_ber', name: 'Berlín', country: 'DE', lat: 52.52, lon: 13.405, timezone: 'Europe/Berlin' },
  'Asia/Tokyo': { id: 'tz_tok', name: 'Tokio', country: 'JP', lat: 35.6762, lon: 139.6503, timezone: 'Asia/Tokyo' },
};

export function resolveTimezoneFallbackCity(): WeatherCityPreset {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    if (tz && EXTRA_TZ_FALLBACKS[tz]) return EXTRA_TZ_FALLBACKS[tz];
    const byPreset = WEATHER_CITIES.find(c => c.id !== 'auto' && c.timezone === tz);
    if (byPreset) return byPreset;
    if (tz.includes('/')) {
      const cityLabel = tz.split('/').pop()?.replace(/_/g, ' ') || 'Tu zona';
      return { ...WEATHER_CITIES[1], id: 'tz_local', name: cityLabel, country: '', timezone: tz };
    }
  } catch { /* fallback */ }
  return WEATHER_CITIES[1];
}

export interface CustomWeatherCity {
  name: string;
  country: string;
  admin1?: string;
  lat: number;
  lon: number;
  timezone: string;
}

export interface HomeBentoConfig {
  density: BentoDensity;
  weatherCityId: string;
  customWeatherCity?: CustomWeatherCity | null;
  weatherUnit?: 'C' | 'F';
  musicWidgetStyle?: MusicWidgetStyle;
  dailyGoalWidgetStyle?: DailyGoalWidgetStyle;
  statsWidgetMode?: StatsWidgetMode;
  heatmapMonths?: HeatmapMonths;
  layoutMode?: HomeLayoutMode;
  customWidgets?: BentoWidgetItem[];
  widgets: BentoWidgetItem[];
}

export const DEFAULT_HOME_BENTO: HomeBentoConfig = {
  density: 'balanced',
  layoutMode: 'balanced',
  weatherCityId: 'auto',
  customWeatherCity: null,
  weatherUnit: 'C',
  musicWidgetStyle: 'compacto',
  dailyGoalWidgetStyle: 'minimal',
  statsWidgetMode: 'actividad',
  heatmapMonths: 6,
  widgets: presetWidgets('balanced'),
};

export function toggleHomeWidget(config: HomeBentoConfig, id: BentoWidgetId): HomeBentoConfig {
  const item = config.widgets.find(widget => widget.id === id);
  const enabled = config.widgets.filter(widget => widget.enabled);
  if (!item || (item.enabled && enabled.length <= 1)) return config;

  const position = item.enabled ? {} : findFirstFreeSlot(enabled, item.w, item.h);
  return withCustomLayout(config, config.widgets.map(widget => (widget.id === id ? { ...item, ...position, enabled: !item.enabled } : widget)));
}

/** Saves a layout edited by hand: gaps close upwards and it becomes the custom layout. */
export function withCustomLayout(config: HomeBentoConfig, widgets: BentoWidgetItem[]): HomeBentoConfig {
  const packed = compactGridLayout(widgets);
  return { ...config, widgets: packed, layoutMode: 'custom', customWidgets: packed };
}

/** Switches layout. The custom one is kept when leaving it and comes back with 'custom'. */
export function applyHomeLayoutMode(current: HomeBentoConfig, mode: HomeLayoutMode): HomeBentoConfig {
  const preservedCustom =
    current.layoutMode === 'custom' || !current.customWidgets?.length
      ? current.widgets.map(w => ({ ...w }))
      : current.customWidgets.map(w => ({ ...w }));

  if (mode === 'custom') {
    return {
      ...current,
      layoutMode: 'custom',
      customWidgets: preservedCustom,
      widgets: preservedCustom.map(w => ({ ...w })),
    };
  }

  return {
    ...current,
    layoutMode: mode,
    customWidgets: preservedCustom,
    widgets: presetWidgets(mode),
  };
}

const HOME_WIDGETS_IDB_BACKUP_KEY = 'west_home_bento_v9_backup';
const HOME_WIDGETS_DISK_KEY = 'home_bento_v9';
const HOME_WIDGETS_LEGACY_V8_IDB_KEY = 'west_home_bento_v8_backup';
const HOME_WIDGETS_LEGACY_V8_DISK_KEY = 'home_bento_v8';
const HOME_WIDGETS_LEGACY_V7_IDB_KEY = 'west_home_bento_v7_backup';
const HOME_WIDGETS_LEGACY_V7_DISK_KEY = 'home_bento_v7';
const HOME_WIDGETS_LEGACY_V6_IDB_KEY = 'west_home_bento_v6_backup';
const HOME_WIDGETS_LEGACY_V6_DISK_KEY = 'home_bento_v6';
const HOME_WIDGETS_LEGACY_V5_IDB_KEY = 'west_home_bento_v5_backup';
const HOME_WIDGETS_LEGACY_V5_DISK_KEY = 'home_bento_v5';
let homeBentoLocalMutation = false;

interface PersistedHomeBento extends HomeBentoConfig {
  updatedAt?: number;
}

function normalizeMusicStyle(v: unknown): MusicWidgetStyle {
  return v === 'reproductor' || v === 'compacto' || v === 'carrusel' ? v : 'compacto';
}

function normalizeDailyGoalStyle(v: unknown): DailyGoalWidgetStyle {
  return v === 'anillo' || v === 'minimal' || v === 'barra' ? v : 'minimal';
}

function normalizeStatsMode(_v: unknown): StatsWidgetMode {
  return 'actividad';
}

function normalizeHeatmapMonths(v: unknown): HeatmapMonths {
  return v === 2 || v === 4 || v === 6 ? v : 6;
}

function normalizeLayoutMode(v: unknown): HomeLayoutMode {
  return v === 'balanced' || v === 'focus' || v === 'academic' || v === 'essential' || v === 'custom'
    ? v
    : 'custom';
}

function sanitizeWidgetList(list: unknown): BentoWidgetItem[] | null {
  if (!Array.isArray(list) || list.length === 0) return null;
  const seen = new Set<BentoWidgetId>();
  const merged: BentoWidgetItem[] = [];
  for (const item of list as Partial<BentoWidgetItem>[]) {
    const meta = item?.id && widgetMeta(item.id);
    if (item?.id && meta && !seen.has(item.id)) {
      seen.add(item.id);
      const [w, h] = meta.sizes.M;
      merged.push(
        clampWidgetRect({
          id: item.id,
          enabled: Boolean(item.enabled),
          x: typeof item.x === 'number' ? item.x : 0,
          y: typeof item.y === 'number' ? item.y : 0,
          w: typeof item.w === 'number' ? item.w : w,
          h: typeof item.h === 'number' ? item.h : h,
        })
      );
    }
  }
  for (const cat of BENTO_WIDGET_CATALOG) {
    if (!seen.has(cat.id)) {
      const [w, h] = cat.sizes.M;
      merged.push({ id: cat.id, enabled: false, x: 0, y: 0, w, h });
    }
  }
  if (!merged.some(m => m.enabled) && merged.length > 0) {
    merged[0] = { ...merged[0], enabled: true };
  }
  return hasGridOverlap(merged) ? resolveGridLayout(merged) : merged;
}

function sanitizeParsedBento(parsed: Partial<HomeBentoConfig> | null | undefined): HomeBentoConfig | null {
  if (!parsed || typeof parsed !== 'object') return null;
  const finalWidgets = sanitizeWidgetList(parsed.widgets);
  if (!finalWidgets) return null;
  const cleanCustomWidgets = sanitizeWidgetList(parsed.customWidgets) || undefined;
  const rawCustom = parsed.customWeatherCity;
  const customWeatherCity: CustomWeatherCity | null =
    rawCustom &&
    typeof rawCustom === 'object' &&
    typeof rawCustom.name === 'string' &&
    rawCustom.name.trim() &&
    typeof rawCustom.lat === 'number' &&
    Number.isFinite(rawCustom.lat) &&
    typeof rawCustom.lon === 'number' &&
    Number.isFinite(rawCustom.lon)
      ? {
          name: rawCustom.name.trim(),
          country: String(rawCustom.country || '').trim(),
          admin1: typeof rawCustom.admin1 === 'string' && rawCustom.admin1.trim() ? rawCustom.admin1.trim() : undefined,
          lat: rawCustom.lat,
          lon: rawCustom.lon,
          timezone: String(rawCustom.timezone || '').trim(),
        }
      : null;
  const weatherUnit: 'C' | 'F' = parsed.weatherUnit === 'F' ? 'F' : 'C';
  return {
    density: (['tight', 'balanced', 'airy'].includes(String(parsed.density)) ? parsed.density : 'balanced') as BentoDensity,
    weatherCityId: parsed.weatherCityId || 'auto',
    customWeatherCity,
    weatherUnit,
    musicWidgetStyle: normalizeMusicStyle(parsed.musicWidgetStyle),
    dailyGoalWidgetStyle: normalizeDailyGoalStyle(parsed.dailyGoalWidgetStyle),
    statsWidgetMode: normalizeStatsMode(parsed.statsWidgetMode),
    heatmapMonths: normalizeHeatmapMonths(parsed.heatmapMonths),
    layoutMode: normalizeLayoutMode(parsed.layoutMode),
    customWidgets: cleanCustomWidgets,
    // Presets always come from the catalog, so an improved preset reaches whoever uses it. A custom layout is never touched.
    widgets: HOME_PRESETS.some(preset => preset.id === parsed.layoutMode) ? presetWidgets(parsed.layoutMode as HomePreset) : finalWidgets,
  };
}

export function loadHomeBento(): HomeBentoConfig {
  try {
    const rawV9 = localStorage.getItem(HOME_WIDGETS_STORAGE_KEY);
    if (rawV9) {
      const parsed = JSON.parse(rawV9) as Partial<HomeBentoConfig>;
      const clean = sanitizeParsedBento(parsed);
      if (clean) return clean;
    }

    // Preserve user's custom widgets AND preferences from v8/v7/v6/v5 instead of wiping them
    for (const legacyKey of [
      HOME_WIDGETS_LEGACY_V8_KEY,
      HOME_WIDGETS_LEGACY_V7_KEY,
      HOME_WIDGETS_LEGACY_V6_KEY,
      HOME_WIDGETS_LEGACY_V5_KEY,
    ]) {
      const rawLegacy = localStorage.getItem(legacyKey);
      if (!rawLegacy) continue;
      const parsed = JSON.parse(rawLegacy) as Partial<HomeBentoConfig>;
      const preserved = sanitizeParsedBento(parsed);
      if (preserved) return preserved;
    }

    const rawV4 = localStorage.getItem(HOME_WIDGETS_LEGACY_V4_KEY);
    if (rawV4) {
      const parsed = JSON.parse(rawV4) as {
        density?: BentoDensity;
        weatherCityId?: string;
      };
      return {
        ...DEFAULT_HOME_BENTO,
        layoutMode: 'balanced',
        heatmapMonths: 6,
        density: (['tight', 'balanced', 'airy'].includes(String(parsed.density)) ? parsed.density : 'balanced') as BentoDensity,
        weatherCityId: parsed.weatherCityId || 'auto',
        widgets: DEFAULT_HOME_BENTO.widgets.map(w => ({ ...w })),
      };
    }
  } catch {
    /* fallback */
  }
  return { ...DEFAULT_HOME_BENTO, layoutMode: 'balanced', heatmapMonths: 6 };
}

export function saveHomeBento(config: HomeBentoConfig): void {
  homeBentoLocalMutation = true;
  const now = Date.now();
  const sanitizedWidgets = config.widgets.map(clampWidgetRect);
  const resolvedWidgets = hasGridOverlap(sanitizedWidgets) ? resolveGridLayout(sanitizedWidgets) : sanitizedWidgets;
  const mode = normalizeLayoutMode(config.layoutMode);
  const customWidgets =
    mode === 'custom'
      ? resolvedWidgets.map(w => ({ ...w }))
      : sanitizeWidgetList(config.customWidgets) || undefined;

  const sanitized: PersistedHomeBento = {
    density: (['tight', 'balanced', 'airy'].includes(String(config.density)) ? config.density : 'balanced') as BentoDensity,
    weatherCityId: config.weatherCityId || 'auto',
    customWeatherCity: config.customWeatherCity || null,
    weatherUnit: config.weatherUnit === 'F' ? 'F' : 'C',
    musicWidgetStyle: normalizeMusicStyle(config.musicWidgetStyle),
    dailyGoalWidgetStyle: normalizeDailyGoalStyle(config.dailyGoalWidgetStyle),
    statsWidgetMode: 'actividad',
    heatmapMonths: normalizeHeatmapMonths(config.heatmapMonths),
    layoutMode: mode,
    customWidgets,
    widgets: resolvedWidgets,
    updatedAt: now,
  };
  lastHydratedBento = sanitized;
  try {
    localStorage.setItem(HOME_WIDGETS_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    /* ignore quota */
  }
  writeMirroredState(HOME_WIDGETS_DISK_KEY, HOME_WIDGETS_IDB_BACKUP_KEY, sanitized, now);
  window.dispatchEvent(new CustomEvent(HOME_WIDGETS_EVENT, { detail: sanitized }));
}

let homeBentoHydratePromise: Promise<HomeBentoConfig | null> | null = null;
let lastHydratedBento: HomeBentoConfig | null = null;

export function hydrateHomeBentoFromBackup(): Promise<HomeBentoConfig | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (homeBentoHydratePromise) {
    return homeBentoHydratePromise.then(res => lastHydratedBento || res);
  }
  homeBentoHydratePromise = (async () => {
    try {
      const rawLs = localStorage.getItem(HOME_WIDGETS_STORAGE_KEY);
      let lsTime = 0;
      let parsedLs: PersistedHomeBento | null = null;
      if (rawLs) {
        try {
          parsedLs = JSON.parse(rawLs) as PersistedHomeBento;
          // If localStorage exists without updatedAt, treat it as authoritative current state (not 1ms epoch!)
          lsTime = typeof parsedLs.updatedAt === 'number' && parsedLs.updatedAt > 0 ? parsedLs.updatedAt : Date.now();
        } catch {
          lsTime = 0;
        }
      }
      const newer = await readNewestMirroredState<PersistedHomeBento>(
        HOME_WIDGETS_DISK_KEY,
        HOME_WIDGETS_IDB_BACKUP_KEY,
        rawLs ? lsTime : -1
      );
      if (homeBentoLocalMutation) return lastHydratedBento;
      if (newer && newer.data) {
        const clean = sanitizeParsedBento(newer.data);
        if (clean) {
          const stamped: PersistedHomeBento = { ...clean, updatedAt: newer.updatedAt || Date.now() };
          lastHydratedBento = clean;
          try {
            localStorage.setItem(HOME_WIDGETS_STORAGE_KEY, JSON.stringify(stamped));
          } catch { /* ignore */ }
          window.dispatchEvent(new CustomEvent(HOME_WIDGETS_EVENT, { detail: clean }));
          return clean;
        }
      }

      if (!parsedLs) {
        for (const [diskK, idbK] of [
          [HOME_WIDGETS_LEGACY_V8_DISK_KEY, HOME_WIDGETS_LEGACY_V8_IDB_KEY],
          [HOME_WIDGETS_LEGACY_V7_DISK_KEY, HOME_WIDGETS_LEGACY_V7_IDB_KEY],
          [HOME_WIDGETS_LEGACY_V6_DISK_KEY, HOME_WIDGETS_LEGACY_V6_IDB_KEY],
          [HOME_WIDGETS_LEGACY_V5_DISK_KEY, HOME_WIDGETS_LEGACY_V5_IDB_KEY],
        ]) {
          const legacyBackup = await readNewestMirroredState<PersistedHomeBento>(diskK, idbK, -1);
          if (homeBentoLocalMutation) return lastHydratedBento;
          if (legacyBackup && legacyBackup.data) {
            const migrated = sanitizeParsedBento(legacyBackup.data);
            if (migrated) {
              const now = Date.now();
              lastHydratedBento = migrated;
              try {
                localStorage.setItem(HOME_WIDGETS_STORAGE_KEY, JSON.stringify({ ...migrated, updatedAt: now }));
              } catch { /* ignore */ }
              writeMirroredState(HOME_WIDGETS_DISK_KEY, HOME_WIDGETS_IDB_BACKUP_KEY, migrated, now);
              window.dispatchEvent(new CustomEvent(HOME_WIDGETS_EVENT, { detail: migrated }));
              return migrated;
            }
          }
        }
      }

      if (parsedLs) {
        const clean = sanitizeParsedBento(parsedLs);
        if (clean) {
          lastHydratedBento = clean;
          writeMirroredState(HOME_WIDGETS_DISK_KEY, HOME_WIDGETS_IDB_BACKUP_KEY, clean, lsTime || Date.now());
          return clean;
        }
      }
    } catch {
      /* ignore */
    }
    return null;
  })();
  return homeBentoHydratePromise;
}

if (typeof window !== 'undefined') {
  void hydrateHomeBentoFromBackup();
  window.addEventListener('storage', e => {
    if (e.key === HOME_WIDGETS_STORAGE_KEY && e.newValue) {
      try {
        const clean = sanitizeParsedBento(JSON.parse(e.newValue));
        if (clean) {
          lastHydratedBento = clean;
          window.dispatchEvent(new CustomEvent(HOME_WIDGETS_EVENT, { detail: clean }));
        }
      } catch { /* ignore */ }
    }
  });
}
