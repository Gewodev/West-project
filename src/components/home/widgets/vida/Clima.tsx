import { memo } from 'react';
import { Cloud, CloudFog, CloudLightning, CloudMoon, CloudRain, CloudSnow, CloudSun, Moon, Sun, type LucideIcon } from 'lucide-react';
import type { WidgetProps } from '../../types';
import { WidgetCard } from '../../WidgetCard';
import { FitGrid } from './FitGrid';
import { useWeather, type WeatherDay } from './weather';

interface Sky { label: string; Icon: LucideIcon; fill: string }

/** Flat sky colours. The text picks black or white from the lightness of the fill. */
function skyOf(code: number, isDay = 1): Sky {
  const night = isDay === 0;
  if (code === 0) return night
    ? { label: 'Despejado', Icon: Moon, fill: 'oklch(.31 .075 268)' }
    : { label: 'Despejado', Icon: Sun, fill: 'oklch(.52 .13 250)' };
  if (code <= 2) return night
    ? { label: 'Algo nublado', Icon: CloudMoon, fill: 'oklch(.33 .055 265)' }
    : { label: 'Algo nublado', Icon: CloudSun, fill: 'oklch(.5 .09 247)' };
  if (code === 45 || code === 48) return { label: 'Neblina', Icon: CloudFog, fill: night ? 'oklch(.34 .012 250)' : 'oklch(.48 .018 240)' };
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return { label: code >= 61 ? 'Lluvia' : 'Llovizna', Icon: CloudRain, fill: night ? 'oklch(.31 .045 245)' : 'oklch(.43 .06 240)' };
  }
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { label: 'Nieve', Icon: CloudSnow, fill: night ? 'oklch(.36 .035 245)' : 'oklch(.88 .02 235)' };
  if (code >= 95) return { label: 'Tormenta', Icon: CloudLightning, fill: night ? 'oklch(.29 .06 290)' : 'oklch(.38 .06 285)' };
  return { label: 'Nublado', Icon: Cloud, fill: night ? 'oklch(.33 .02 255)' : 'oklch(.47 .035 245)' };
}

const hourLabel = (hhmm: string, format: '12h' | '24h') => {
  if (format === '24h') return hhmm;
  const hour = Number(hhmm.slice(0, 2));
  return `${hour % 12 || 12} ${hour >= 12 ? 'pm' : 'am'}`;
};

/** A missing temperature stays blank instead of reading as zero. */
const degrees = (value: number | null) => (value === null ? '—' : `${value}°`);

function Days({ days }: { days: WeatherDay[] }) {
  const known = days.flatMap(day => [day.min, day.max]).filter((value): value is number => value !== null);
  const low = known.length ? Math.min(...known) : 0;
  const span = Math.max(1, (known.length ? Math.max(...known) : 0) - low);
  return (
    <ol className="wv-sky-days" aria-label="Próximos días">
      {days.map(day => {
        const { Icon, label } = skyOf(day.code);
        return (
          <li key={day.label}>
            <span>{day.label}</span>
            <Icon size={16} role="img" aria-label={label} />
            <small aria-label={`Mínima ${day.min ?? 'sin dato'}`}>{degrees(day.min)}</small>
            <i aria-hidden="true">{day.min !== null && day.max !== null && <b style={{ left: `${((day.min - low) / span) * 100}%`, right: `${100 - ((day.max - low) / span) * 100}%` }} />}</i>
            <strong aria-label={`Máxima ${day.max ?? 'sin dato'}`}>{degrees(day.max)}</strong>
          </li>
        );
      })}
    </ol>
  );
}

export const Clima = memo(function Clima(_: WidgetProps) {
  const { weather, city, unit, cityTime, timeFormat } = useWeather();
  const { temp, hourly, daily } = weather;
  const ready = temp !== null;
  const sky = skyOf(weather.code, weather.isDay);
  const today = daily[0];
  const facts = [
    weather.apparent !== null && ['Sensación', `${weather.apparent}°`],
    weather.humidity !== null && ['Humedad', `${weather.humidity} %`],
    weather.wind !== null && ['Viento', `${weather.wind} km/h`],
    weather.precipProb !== null && ['Lluvia', `${weather.precipProb} %`],
  ].filter((fact): fact is [string, string] => Boolean(fact));

  return (
    <WidgetCard title="Clima local" plain fill={ready ? sky.fill : undefined} className="west-home-weather wv-sky">
      <div className="wv-sky-main" data-hours={hourly.length > 0 || undefined}>
        <div className="wv-sky-now west-home-weather-current">
          <header>
            <span title={city.name}>{city.name}</span>
            {cityTime && <time aria-label={`Hora en ${city.name}`}>{cityTime}</time>}
          </header>
          <p className="wv-sky-temp">
            {ready && <><strong>{temp}°<small>{unit}</small></strong><sky.Icon aria-hidden="true" /></>}
          </p>
          <p className="wv-sky-state" data-waiting={ready ? undefined : ''}>
            <span>{ready ? sky.label : weather.offline ? 'Sin conexión' : 'Cargando clima'}</span>
            {ready && today && <span className="wv-sky-range" aria-label={`Máxima ${today.max ?? 'sin dato'}, mínima ${today.min ?? 'sin dato'}`}><b>{degrees(today.max)}</b> {degrees(today.min)}</span>}
          </p>
        </div>
        {ready && facts.length > 0 && (
          <dl className="wv-sky-facts west-home-weather-details">
            {facts.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
          </dl>
        )}
        {hourly.length > 0 && (
          <FitGrid items={hourly} row={[20, 90]} maxRows={1} columnWidth={42} columnGap={4} className="wv-sky-hours" label="Próximas horas"
            render={hour => {
              const { Icon, label } = skyOf(hour.code, Number(hour.label.slice(0, 2)) >= 6 && Number(hour.label.slice(0, 2)) < 19 ? 1 : 0);
              return (
                <li key={hour.label}>
                  <small>{hourLabel(hour.label, timeFormat)}</small>
                  <Icon size={17} role="img" aria-label={label} />
                  <span>{degrees(hour.temp)}</span>
                </li>
              );
            }} />
        )}
      </div>
      {daily.length > 1 && <Days days={daily.slice(1)} />}
    </WidgetCard>
  );
});
