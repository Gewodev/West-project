import React from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { clockMinutes, shiftClock } from '../../lib/timeControl';
import { fmtClock, useAppSlice } from '../../store/AppContext';
import WestTimePicker from './WestTimePicker';

export default function TimeControl({
  label,
  value,
  onChange,
  clearable = true,
  presets = ['09:00', '12:00', '18:00'],
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  clearable?: boolean;
  presets?: string[];
}) {
  const { settings } = useAppSlice(['settings']);
  const tf = settings?.timeFormat || '24h';
  const adjust = (delta: number) => onChange(shiftClock(value, delta));

  return (
    <div className="time-control">
      <div className="time-control-main" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <WestTimePicker
          ariaLabel={label}
          value={value}
          onChange={onChange}
          allowClear={clearable}
          compact
          style={{ flex: 1, minWidth: 108 }}
        />
        <div className="time-control-arrows">
          <button
            type="button"
            aria-label={`Adelantar ${label} 15 minutos`}
            disabled={clockMinutes(value) === 1439}
            onMouseDown={event => event.preventDefault()}
            onClick={() => adjust(15)}
          >
            <ChevronUp size={16} />
          </button>
          <button
            type="button"
            aria-label={`Retroceder ${label} 15 minutos`}
            disabled={clockMinutes(value) === 0}
            onMouseDown={event => event.preventDefault()}
            onClick={() => adjust(-15)}
          >
            <ChevronDown size={16} />
          </button>
        </div>
        {clearable && value && (
          <button
            type="button"
            className="time-control-clear"
            aria-label="Quitar hora límite"
            onClick={() => onChange('')}
          >
            <X size={15} />
          </button>
        )}
      </div>
      <div className="time-control-presets" role="group" aria-label={`Horas sugeridas para ${label}`}>
        {presets.map(time => (
          <button
            type="button"
            key={time}
            aria-label={`${label}: ${fmtClock(time, tf)}`}
            aria-pressed={value === time}
            onClick={() => onChange(time)}
          >
            {fmtClock(time, tf)}
          </button>
        ))}
      </div>
    </div>
  );
}
