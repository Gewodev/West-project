import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import { useAppSlice } from '../../store/AppContext';
import {
  BENTO_WIDGET_CATALOG, HOME_PRESETS, HOME_WIDGETS_EVENT, WEATHER_CITIES, WIDGET_GROUPS,
  applyHomeLayoutMode, loadHomeBento, presetWidgets, requestHomeGridEdit, saveHomeBento, toggleHomeWidget,
  type BentoWidgetItem, type HomeBentoConfig, type HomeLayoutMode, type WidgetGroup,
} from '../../lib/homeWidgets';
import { TOP_PHRASE_EVENT, cycleDailyPhrase, getTopPhraseState, setTopPhraseText, toggleTopPhraseLock } from '../../lib/topPhrase';
import { Button } from '../ui/kit';
import { ActionRow, ChoiceRow, Feedback, FoldRow, Group, Row, SwitchRow, TextRow, Tiles, useSettingsNav } from './parts';

/** The page seen from far away: one block per widget. */
function LayoutPreview({ widgets }: { widgets: readonly BentoWidgetItem[] }) {
  return (
    <svg viewBox="0 0 120 76" className="ws-layout-preview" preserveAspectRatio="xMidYMin slice">
      {widgets.filter(widget => widget.enabled).map(widget => (
        <rect key={widget.id} x={widget.x * 10 + 1} y={widget.y * 8 + 1} width={widget.w * 10 - 2} height={widget.h * 8 - 2} rx="3" />
      ))}
    </svg>
  );
}
const PRESETS = HOME_PRESETS.map(preset => ({ value: preset.id as HomeLayoutMode, label: preset.title, preview: <LayoutPreview widgets={presetWidgets(preset.id)} /> }));

function Phrase() {
  const [phrase, setPhrase] = useState(getTopPhraseState);
  useEffect(() => {
    const sync = () => setPhrase(getTopPhraseState());
    window.addEventListener(TOP_PHRASE_EVENT, sync);
    return () => window.removeEventListener(TOP_PHRASE_EVENT, sync);
  }, []);
  return (
    <Group title="Frase de la barra superior" note="También puedes editarla con un clic en la propia barra.">
      <TextRow id="frase" stack label="Tu frase" value={phrase.customPhrase || phrase.phrase} maxLength={140} placeholder="Escribe tu frase" onChange={setTopPhraseText} />
      <SwitchRow id="frase-fija" label="Fijar esta frase" hint="Si no, cambia cada día." checked={phrase.locked} onChange={() => toggleTopPhraseLock()} />
      <ActionRow id="frase-dia" tone="accent" label="Mostrar otra frase del día" onClick={() => cycleDailyPhrase()} />
    </Group>
  );
}

interface City { id: number; name: string; country: string; country_code?: string; admin1?: string; latitude: number; longitude: number; timezone?: string }

function Weather({ bento, commit }: { bento: HomeBentoConfig; commit: (next: HomeBentoConfig) => void }) {
  const [query, setQuery] = useState('');
  const [cities, setCities] = useState<City[]>([]);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    const name = query.trim();
    setProblem('');
    if (name.length < 2) { setCities([]); setLoading(false); return; }
    const request = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=6&language=es&format=json`, { signal: request.signal })
        .then(response => (response.ok ? response.json() : Promise.reject(new Error(`HTTP ${response.status}`))))
        .then(json => {
          const found: City[] = Array.isArray(json?.results) ? json.results : [];
          setCities(found);
          if (!found.length) setProblem('No hay ninguna ciudad con ese nombre.');
        })
        .catch(() => { if (!request.signal.aborted) { setCities([]); setProblem('No se pudo buscar. Revisa tu conexión.'); } })
        .finally(() => { if (!request.signal.aborted) setLoading(false); });
    }, 320);
    return () => { window.clearTimeout(timer); request.abort(); };
  }, [query]);

  const choose = (city: City) => {
    commit({
      ...bento, weatherCityId: 'custom',
      customWeatherCity: { name: city.name, country: city.country_code || city.country || '', admin1: city.admin1, lat: city.latitude, lon: city.longitude, timezone: city.timezone || '' },
    });
    setQuery('');
  };
  const own = bento.customWeatherCity;
  const preset = WEATHER_CITIES.find(city => city.id === bento.weatherCityId && city.id !== 'auto');
  const place = own ? [own.name, own.admin1, own.country].filter(Boolean).join(', ') : preset ? [preset.name, preset.country].filter(Boolean).join(', ') : '';

  return (
    <Group title="Clima">
      <Row id="clima-ciudad" label="Ciudad" hint={place || 'La de tu ubicación'}>
        <div className="ws-find">
          {loading ? <Loader2 size={14} className="spin" aria-hidden="true" /> : <Search size={14} aria-hidden="true" />}
          <input type="text" className="input-base ws-field" aria-label="Buscar ciudad para el clima" placeholder="Buscar otra ciudad" value={query} onChange={event => setQuery(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter' && cities[0]) choose(cities[0]);
              if (event.key === 'Escape' && query) { event.preventDefault(); setQuery(''); }
            }} />
        </div>
      </Row>
      {cities.map(city => (
        <ActionRow key={city.id} label={city.name} aria-label={[city.name, city.country, city.admin1].filter(Boolean).join(' ')} value={[city.admin1, city.country].filter(Boolean).join(', ')} onClick={() => choose(city)} />
      ))}
      <Feedback tone="error">{problem}</Feedback>
      {place && <ActionRow id="clima-auto" tone="accent" label="Usar mi ubicación" onClick={() => commit({ ...bento, weatherCityId: 'auto', customWeatherCity: null })} />}
      <ChoiceRow id="clima-unidad" label="Temperatura" name="Unidad de temperatura" value={bento.weatherUnit === 'F' ? 'F' : 'C'}
        options={[{ value: 'C', label: '°C' }, { value: 'F', label: '°F' }]} onChange={weatherUnit => commit({ ...bento, weatherUnit })} />
    </Group>
  );
}

export default function Inicio() {
  const { setNavigateTo } = useAppSlice(['setNavigateTo']);
  const { close } = useSettingsNav();
  const [bento, setBento] = useState(loadHomeBento);
  const [widgetsOpen, setWidgetsOpen] = useState(false);
  const latest = useRef(bento);
  latest.current = bento;

  useEffect(() => {
    const sync = (event: Event) => {
      const detail = (event as CustomEvent<HomeBentoConfig>).detail;
      setBento(Array.isArray(detail?.widgets) ? detail : loadHomeBento());
    };
    window.addEventListener(HOME_WIDGETS_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(HOME_WIDGETS_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  const commit = useCallback((next: HomeBentoConfig) => {
    latest.current = next;
    setBento(next);
    saveHomeBento(next);
  }, []);
  const editPage = () => {
    close();
    setNavigateTo('inicio');
    requestHomeGridEdit();
  };
  const active = bento.widgets.filter(widget => widget.enabled).length;

  return <>
    <Group title="Widgets">
      <Row id="inicio-editar" label="Organizar la página" hint="Mueve, cambia de tamaño, añade o quita widgets en Inicio.">
        <Button variant="primary" aria-label="Editar cuadrícula en Inicio" onClick={editPage}>Editar Inicio</Button>
      </Row>
      <div className="ws-block" data-setting="inicio-diseno">
        <span className="ws-label">Diseño</span>
        <Tiles label="Diseño de Inicio" min={104} value={bento.layoutMode || 'custom'} onChange={mode => commit(applyHomeLayoutMode(latest.current, mode))}
          options={[...PRESETS, { value: 'custom' as HomeLayoutMode, label: 'Personalizado', preview: <LayoutPreview widgets={bento.layoutMode === 'custom' ? bento.widgets : bento.customWidgets ?? bento.widgets} /> }]} />
      </div>
      <ChoiceRow id="inicio-espacio" label="Espacio entre widgets" value={bento.density} onChange={density => commit({ ...bento, density })}
        options={[{ value: 'tight', label: 'Compacto' }, { value: 'balanced', label: 'Normal' }, { value: 'airy', label: 'Amplio' }]} />
      <FoldRow id="inicio-widgets" label="Elegir widgets" value={`${active} activos`} open={widgetsOpen} onToggle={() => setWidgetsOpen(open => !open)}>
        {(Object.keys(WIDGET_GROUPS) as WidgetGroup[]).flatMap(group => BENTO_WIDGET_CATALOG.filter(widget => widget.group === group)).map(widget => {
          const enabled = bento.widgets.some(item => item.id === widget.id && item.enabled);
          return (
            <SwitchRow key={widget.id} label={widget.title} hint={widget.description} checked={enabled} disabled={enabled && active <= 1}
              onChange={() => {
                const next = toggleHomeWidget(latest.current, widget.id);
                if (next !== latest.current) commit(next);
              }} />
          );
        })}
      </FoldRow>
    </Group>

    <Group title="Opciones de los widgets">
      <ChoiceRow id="inicio-musica" label="Música" name="Estilo del widget de Música" value={bento.musicWidgetStyle === 'carrusel' ? 'carrusel' : 'reproductor'}
        options={[{ value: 'reproductor', label: 'Reproductor' }, { value: 'carrusel', label: 'Carrusel' }]} onChange={musicWidgetStyle => commit({ ...bento, musicWidgetStyle })} />
      <ChoiceRow id="inicio-meta" label="Meta diaria" name="Estilo del widget de Meta diaria" value={bento.dailyGoalWidgetStyle ?? 'minimal'}
        options={[{ value: 'minimal', label: 'Número' }, { value: 'anillo', label: 'Anillo' }, { value: 'barra', label: 'Barra' }]} onChange={dailyGoalWidgetStyle => commit({ ...bento, dailyGoalWidgetStyle })} />
      <ChoiceRow id="inicio-actividad" label="Actividad" name="Meses del widget de Actividad" value={bento.heatmapMonths ?? 6}
        options={[{ value: 2, label: '2 meses' }, { value: 4, label: '4 meses' }, { value: 6, label: '6 meses' }]} onChange={heatmapMonths => commit({ ...bento, heatmapMonths })} />
    </Group>

    <Weather bento={bento} commit={commit} />
    <Phrase />
  </>;
}
