import React, { useEffect, useState } from 'react';
import { Globe, Loader2, MapPin, Navigation, Search, X } from 'lucide-react';
import type { CustomWeatherCity, HomeBentoConfig } from '../../lib/homeWidgets';
import { WEATHER_CITIES } from '../../lib/homeWidgets';

interface GeoSearchResult {
  id: number;
  name: string;
  country: string;
  country_code?: string;
  admin1?: string;
  latitude: number;
  longitude: number;
  timezone?: string;
}

export default function WeatherLocationSettings({
  bento,
  onCommit,
}: {
  bento: HomeBentoConfig;
  onCommit: (next: HomeBentoConfig) => void;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GeoSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setSearchError(null);
      setLoading(false);
      return;
    }

    const ctrl = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      setSearchError(null);
      const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
        trimmed
      )}&count=6&language=es&format=json`;
      fetch(url, { signal: ctrl.signal })
        .then(r => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))))
        .then(json => {
          if (ctrl.signal.aborted) return;
          const list = Array.isArray(json?.results) ? (json.results as GeoSearchResult[]) : [];
          setResults(list);
          if (list.length === 0) setSearchError('Sin resultados para esa ciudad.');
        })
        .catch(() => {
          if (ctrl.signal.aborted) return;
          setResults([]);
          setSearchError('Sin conexión para buscar ciudades.');
        })
        .finally(() => { if (!ctrl.signal.aborted) setLoading(false); });
    }, 320);

    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [query]);

  const activeLabel = (() => {
    if (bento.customWeatherCity) {
      const c = bento.customWeatherCity;
      return [c.name, c.admin1, c.country].filter(Boolean).join(', ');
    }
    const preset = WEATHER_CITIES.find(c => c.id === bento.weatherCityId);
    if (preset && preset.id !== 'auto') {
      return preset.country ? `${preset.name} (${preset.country})` : preset.name;
    }
    return 'Ubicación automática';
  })();

  const handleSelectCity = (item: GeoSearchResult) => {
    const chosen: CustomWeatherCity = {
      name: item.name,
      country: item.country_code || item.country || '',
      admin1: item.admin1,
      lat: item.latitude,
      lon: item.longitude,
      timezone: item.timezone || '',
    };
    onCommit({
      ...bento,
      weatherCityId: 'custom',
      customWeatherCity: chosen,
    });
    setQuery('');
    setResults([]);
    setSearchError(null);
  };

  const handleSetAuto = () => {
    onCommit({
      ...bento,
      weatherCityId: 'auto',
      customWeatherCity: null,
    });
    setQuery('');
    setResults([]);
  };

  const unit = bento.weatherUnit === 'F' ? 'F' : 'C';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--ink-2)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <Globe size={12.5} style={{ color: 'var(--accent)' }} />
          <span>Ubicación del clima (cualquier ciudad)</span>
        </label>

        {/* °C / °F toggle */}
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          {(['C', 'F'] as const).map(u => (
            <button
              key={u}
              type="button"
              className={`west-chip-btn ${unit === u ? 'active' : ''}`}
              style={{ height: 24, padding: '0 8px', fontSize: 11, fontFamily: 'var(--font-mono)' }}
              onClick={() => onCommit({ ...bento, weatherUnit: u })}
            >
              °{u}
            </button>
          ))}
        </div>
      </div>

      {/* Active city pill + auto-detect reset */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '7px 10px',
          borderRadius: 8,
          background: 'var(--surface-1)',
          border: '1px solid var(--line)',
          fontSize: 12,
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--ink)', fontWeight: 540, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          <MapPin size={12.5} style={{ color: 'var(--accent)', flexShrink: 0 }} />
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{activeLabel}</span>
        </span>
        {(bento.customWeatherCity || bento.weatherCityId !== 'auto') && (
          <button
            type="button"
            className="unstyled-btn"
            onClick={handleSetAuto}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              fontSize: 11,
              color: 'var(--ink-3)',
              cursor: 'pointer',
              flexShrink: 0,
            }}
            title="Volver a detección automática"
          >
            <Navigation size={11} />
            <span>Automática</span>
          </button>
        )}
      </div>

      {/* Global city search input */}
      <div style={{ position: 'relative' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            height: 33,
            padding: '0 10px',
            borderRadius: 8,
            border: '1px solid var(--line)',
            background: 'var(--canvas)',
          }}
        >
          {loading ? (
            <Loader2 size={13} className="animate-spin" style={{ color: 'var(--accent)', flexShrink: 0 }} />
          ) : (
            <Search size={13} style={{ color: 'var(--ink-3)', flexShrink: 0 }} />
          )}
          <input
            type="text"
            aria-label="Buscar ciudad para el clima"
            className="unstyled-input"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Buscar ciudad (ej. Huancayo, Tokio, París, Bogotá…)"
            style={{
              flex: 1,
              minWidth: 0,
              fontSize: 12.5,
              color: 'var(--ink)',
              background: 'transparent',
              border: 'none',
              outline: 'none',
            }}
          />
          {query && (
            <button
              type="button"
              className="unstyled-btn"
              onClick={() => {
                setQuery('');
                setResults([]);
                setSearchError(null);
              }}
              style={{ color: 'var(--ink-3)', cursor: 'pointer', display: 'inline-flex' }}
              aria-label="Limpiar búsqueda"
            >
              <X size={12.5} />
            </button>
          )}
        </div>

        {(results.length > 0 || searchError) && (
          <div
            style={{
              marginTop: 5,
              borderRadius: 9,
              border: '1px solid var(--line)',
              background: 'var(--canvas)',
              boxShadow: '0 10px 28px rgba(0,0,0,0.18)',
              overflow: 'hidden',
            }}
          >
            {results.map(r => (
              <button
                key={r.id}
                type="button"
                className="unstyled-btn"
                onClick={() => handleSelectCity(r)}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  padding: '8px 11px',
                  fontSize: 12,
                  color: 'var(--ink)',
                  textAlign: 'left',
                  cursor: 'pointer',
                  borderBottom: '1px solid var(--line-soft)',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                  <MapPin size={12} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                  <strong style={{ fontWeight: 560 }}>{r.name}</strong>
                  <span style={{ color: 'var(--ink-3)', fontSize: 11.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {[r.admin1, r.country].filter(Boolean).join(', ')}
                  </span>
                </span>
                <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--ink-3)', flexShrink: 0 }}>
                  {r.latitude.toFixed(2)}, {r.longitude.toFixed(2)}
                </span>
              </button>
            ))}
            {searchError && results.length === 0 && (
              <div style={{ padding: '9px 11px', fontSize: 11.5, color: 'var(--ink-3)' }}>
                {searchError}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
