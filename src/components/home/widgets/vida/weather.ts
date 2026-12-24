import { useEffect, useMemo, useRef, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { WEATHER_CITIES, resolveTimezoneFallbackCity, type WeatherCityPreset } from '../../../../lib/homeWidgets';
import { fmtClock, useAppSelector } from '../../../../store/AppContext';
import { useNow } from '../../data/clock';
import { capitalize } from '../../data/format';
import { useHomeConfig } from '../../HomeConfig';

export interface WeatherHour { label: string; temp: number; code: number; precip: number }
export interface WeatherDay { label: string; code: number; max: number; min: number }
export interface Weather {
  temp: number | null;
  apparent: number | null;
  humidity: number | null;
  code: number;
  isDay: number;
  wind: number | null;
  precipProb: number | null;
  hourly: WeatherHour[];
  daily: WeatherDay[];
  offline: boolean;
}

const NO_WEATHER: Weather = {
  temp: null, apparent: null, humidity: null, code: 0, isDay: 1, wind: null, precipProb: null, hourly: [], daily: [], offline: false,
};
const REFRESH_MS = 10 * 60 * 1000;
const CITY_MS = 6 * 60 * 60 * 1000;

function savedCity(keys: string[]): WeatherCityPreset | null {
  try {
    const raw = keys.map(key => localStorage.getItem(key)).find(Boolean);
    const saved = JSON.parse(raw || 'null');
    return saved && Date.now() - Number(saved.ts || 0) < CITY_MS && saved.city?.lat ? saved.city : null;
  } catch {
    return null;
  }
}

const localTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || '';

function detectedCity(name: unknown, country: unknown, latitude: unknown, longitude: unknown, timezone: unknown): WeatherCityPreset {
  const lat = Number(latitude), lon = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) throw new Error('coords');
  return {
    id: `auto_${Math.round(lat * 100)}_${Math.round(lon * 100)}`,
    name: String(name || '').trim() || resolveTimezoneFallbackCity().name,
    country: String(country || '').trim(),
    lat,
    lon,
    timezone: String(timezone || '').trim() || localTimezone(),
  };
}

/** Uses the device location only when the person already allowed it. Never asks. */
async function cityFromDevice(signal: AbortSignal): Promise<WeatherCityPreset | null> {
  try {
    const permission = await navigator.permissions?.query({ name: 'geolocation' as PermissionName });
    if (permission?.state !== 'granted' || !navigator.geolocation) return null;
    const { coords } = await new Promise<GeolocationPosition>((resolve, reject) =>
      navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 4000, maximumAge: 600_000 }));
    let name = '', country = '';
    try {
      const response = await fetch(
        `https://nominatim.openstreetmap.org/reverse?lat=${coords.latitude}&lon=${coords.longitude}&format=jsonv2&zoom=10`,
        { signal },
      );
      if (response.ok) {
        const { address } = await response.json();
        name = address?.city || address?.town || address?.state || '';
        country = String(address?.country_code || '').toUpperCase();
      }
    } catch { /* Keep the city of the time zone. */ }
    return detectedCity(name, country, coords.latitude, coords.longitude, '');
  } catch {
    return null;
  }
}

async function readJson(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

function firstOf<T>(attempts: Promise<T>[]): Promise<T | null> {
  return new Promise(resolve => {
    let pending = attempts.length;
    const fail = () => { pending -= 1; if (pending === 0) resolve(null); };
    attempts.forEach(attempt => attempt.then(resolve, fail));
  });
}

/** First answer from three free services that locate the network address. */
function cityFromNetwork(signal: AbortSignal): Promise<WeatherCityPreset | null> {
  return firstOf([
    readJson('https://ipwho.is/', signal).then(j => {
      if (j?.success === false) throw new Error('ipwho');
      return detectedCity(j?.city || j?.region, j?.country_code, j?.latitude, j?.longitude, j?.timezone?.id);
    }),
    readJson('https://get.geojs.io/v1/ip/geo.json', signal)
      .then(j => detectedCity(j?.city, j?.country_code, j?.latitude, j?.longitude, j?.timezone)),
    readJson('https://ipapi.co/json/', signal)
      .then(j => detectedCity(j?.city || j?.region, j?.country_code, j?.latitude, j?.longitude, j?.timezone)),
  ]);
}

/** City for the "automática" option, remembered for six hours. */
function useAutoCity(enabled: boolean): WeatherCityPreset {
  const [city, setCity] = useState(() => savedCity(['west_auto_geo_v2', 'west_auto_geo_v1']) ?? resolveTimezoneFallbackCity());
  useEffect(() => {
    if (!enabled || savedCity(['west_auto_geo_v2'])) return;
    let alive = true;
    const request = new AbortController();
    const timeout = setTimeout(() => request.abort(), 9000);
    void cityFromDevice(request.signal)
      .then(found => found ?? cityFromNetwork(request.signal))
      .then(found => {
        if (!alive || !found) return;
        setCity(found);
        try {
          const saved = JSON.stringify({ ts: Date.now(), city: found });
          localStorage.setItem('west_auto_geo_v2', saved);
          localStorage.setItem('west_auto_geo_v1', saved);
        } catch { /* Storage is full: ask again next time. */ }
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      alive = false;
      clearTimeout(timeout);
      request.abort();
    };
  }, [enabled]);
  return city;
}

const round = (value: unknown) => Math.round(Number(value));
const rounded = (value: unknown) => (value == null || !Number.isFinite(Number(value)) ? null : round(value));
const list = (value: unknown): any[] => (Array.isArray(value) ? value : []);

/** Turns an Open-Meteo answer into eight steps of three hours and five days. */
function parseWeather(json: any): Weather {
  const { current, hourly = {}, daily = {} } = json;
  const times: string[] = list(hourly.time);
  const start = Math.max(0, times.findIndex(time => time >= String(current.time || '')));
  const steps = times.flatMap((time, index) => (index > start && (index - start - 1) % 3 === 0 ? [index] : [])).slice(0, 8);
  return {
    temp: rounded(current.temperature_2m),
    apparent: rounded(current.apparent_temperature),
    humidity: rounded(current.relative_humidity_2m),
    code: Number(current.weather_code ?? 1),
    isDay: Number(current.is_day ?? 1),
    wind: rounded(current.wind_speed_10m),
    precipProb: rounded(daily.precipitation_probability_max?.[0]),
    hourly: steps.map(index => ({
      label: times[index].slice(11, 16) || '00:00',
      temp: round(list(hourly.temperature_2m)[index] ?? current.temperature_2m),
      code: Number(list(hourly.weather_code)[index] ?? 1),
      precip: round(list(hourly.precipitation_probability)[index] ?? 0),
    })),
    daily: list(daily.time).slice(0, 5).map((day: string, index) => ({
      label: capitalize(format(parseISO(day), 'EEE', { locale: es }).replace('.', '').slice(0, 3)),
      code: Number(list(daily.weather_code)[index] ?? 1),
      max: round(list(daily.temperature_2m_max)[index] ?? 0),
      min: round(list(daily.temperature_2m_min)[index] ?? 0),
    })),
    offline: false,
  };
}

function cityClock(now: Date, timeZone: string | undefined): string {
  try {
    return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: timeZone || undefined }).format(now);
  } catch {
    return format(now, 'HH:mm');
  }
}

/** Weather of the chosen city. Asks again every ten minutes and when the connection returns. */
export function useWeather() {
  const { config } = useHomeConfig();
  const custom = config.customWeatherCity;
  const cityId = custom ? 'custom' : config.weatherCityId || 'auto';
  const unit = config.weatherUnit === 'F' ? 'F' as const : 'C' as const;
  const autoCity = useAutoCity(config.weatherCityId === 'auto');
  const city = useMemo<WeatherCityPreset>(() => (custom
    ? {
      id: `custom_${Math.round(custom.lat * 100)}_${Math.round(custom.lon * 100)}`,
      name: custom.name, country: custom.country || '', lat: custom.lat, lon: custom.lon, timezone: custom.timezone || '',
    }
    : (cityId !== 'auto' && WEATHER_CITIES.find(item => item.id === cityId)) || autoCity), [custom, cityId, autoCity]);

  const now = useNow();
  const timeFormat = useAppSelector(state => (state.settings?.timeFormat === '12h' ? '12h' as const : '24h' as const));
  const there = cityClock(now, city.timezone);
  /** Time in the city, only when it differs from the time here. */
  const cityTime = there === format(now, 'HH:mm') ? null : fmtClock(there, timeFormat);

  const [weather, setWeather] = useState<Weather>(NO_WEATHER);
  const [reconnected, setReconnected] = useState(0);
  const refresh = Math.floor(now.getTime() / REFRESH_MS);
  const lastKey = useRef('');
  const { id, lat, lon } = city;

  useEffect(() => {
    const onOnline = () => setReconnected(value => value + 1);
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);

  useEffect(() => {
    const cacheKey = `west_weather_v5_${unit}_${id}_${lat.toFixed(2)}_${lon.toFixed(2)}`;
    const changedCity = lastKey.current !== cacheKey;
    lastKey.current = cacheKey;
    try {
      const cached = JSON.parse(sessionStorage.getItem(cacheKey) || 'null');
      if (cached && Date.now() - cached.ts < REFRESH_MS) {
        setWeather(cached.data);
        return;
      }
    } catch { /* Ask again. */ }
    if (changedCity) setWeather(NO_WEATHER);

    const request = new AbortController();
    const timeout = setTimeout(() => request.abort(), 10_000);
    let active = true;
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day&hourly=temperature_2m,weather_code,precipitation_probability&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=6&timezone=auto${unit === 'F' ? '&temperature_unit=fahrenheit' : ''}`;
    readJson(url, request.signal)
      .then(json => {
        if (!active || !json?.current) return;
        const data = parseWeather(json);
        setWeather(data);
        try { sessionStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), data })); } catch { /* No cache then. */ }
      })
      .catch(() => { if (active) setWeather(old => ({ ...old, offline: true })); })
      .finally(() => clearTimeout(timeout));
    return () => {
      active = false;
      clearTimeout(timeout);
      request.abort();
    };
  }, [id, lat, lon, unit, refresh, reconnected]);

  return { weather, city, unit, cityTime, timeFormat };
}
