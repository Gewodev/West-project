import {
  createContext, useCallback, useContext, useEffect, useId, useRef, useState,
  type ButtonHTMLAttributes, type CSSProperties, type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronRight, Minus, Plus } from 'lucide-react';
import { Button, Segmented, Switch, type SegmentedOption } from '../ui/kit';
import WestColorPicker from '../ui/WestColorPicker';
import WestSelect, { type WestSelectOption } from '../ui/WestSelect';

/* ── Moving between sections ─────────────────────────────────────────── */

export interface SettingsNav {
  /** Opens a section and, with an option id, scrolls to that row. */
  open: (section: string, option?: string) => void;
  close: () => void;
}
export const SettingsNavContext = createContext<SettingsNav>({ open: () => {}, close: () => {} });
export const useSettingsNav = () => useContext(SettingsNavContext);

/* ── Values that change many times per second ────────────────────────── */

/** Shows the new value at once and hands it to the store in small batches, because every write is also saved to disk.
    Without a delay it waits for `flush`. */
export function useDraft<T>(value: T, commit: (value: T) => void, delay: number | null = 120) {
  const [draft, setDraft] = useState(value);
  const pending = useRef<{ value: T } | null>(null);
  const timer = useRef(0);
  const live = useRef(commit);
  live.current = commit;
  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = 0;
    const next = pending.current;
    pending.current = null;
    if (next) live.current(next.value);
  }, []);
  const change = useCallback((next: T) => {
    setDraft(next);
    pending.current = { value: next };
    if (delay !== null && !timer.current) timer.current = window.setTimeout(flush, delay);
  }, [delay, flush]);
  useEffect(() => { if (!pending.current) setDraft(value); }, [value]);
  useEffect(() => flush, [flush]);
  return [draft, change, flush] as const;
}

/* ── Groups and rows ─────────────────────────────────────────────────── */

export function Group({ title, label, note, action, children }: {
  title?: string;
  /** Accessible name when the visible title is not enough. */
  label?: string;
  note?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="ws-group" aria-label={label} aria-labelledby={!label && title ? id : undefined}>
      {(title || action) && <header className="ws-group-head">{title && <h3 id={id}>{title}</h3>}{action}</header>}
      <div className="ws-group-body">{children}</div>
      {note && <p className="ws-note">{note}</p>}
    </section>
  );
}

export interface RowProps {
  /** Option id: the search index uses it to scroll here. */
  id?: string;
  label: ReactNode;
  hint?: ReactNode;
  /** Puts the control below the text instead of beside it. */
  stack?: boolean;
  tone?: 'danger';
  htmlFor?: string;
  children?: ReactNode;
}

export function Row({ id, label, hint, stack, tone, htmlFor, children }: RowProps) {
  const Text = htmlFor ? 'label' : 'div';
  return (
    <div className="ws-row" data-setting={id} data-stack={stack || undefined} data-tone={tone}>
      <Text className="ws-row-text" htmlFor={htmlFor as never}>
        <span className="ws-label">{label}</span>
        {hint && <span className="ws-hint">{hint}</span>}
      </Text>
      {children && <div className="ws-row-control">{children}</div>}
    </div>
  );
}

type Common = Pick<RowProps, 'id' | 'label' | 'hint' | 'stack'> & {
  /** Accessible name of the control. Defaults to the label. */
  name?: string;
};
const nameOf = (name: string | undefined, label: ReactNode) => name ?? (typeof label === 'string' ? label : '');

export function SwitchRow({ id, label, hint, name, checked, onChange, disabled }: Common & {
  checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean;
}) {
  const control = useId();
  return (
    <Row id={id} label={label} hint={hint} htmlFor={control}>
      <Switch id={control} label={nameOf(name, label)} checked={checked} onChange={onChange} disabled={disabled} />
    </Row>
  );
}

export function ChoiceRow<T extends string | number>({ id, label, hint, name, stack, options, value, onChange }: Common & {
  options: readonly SegmentedOption<T>[]; value: T; onChange: (value: T) => void;
}) {
  return (
    <Row id={id} label={label} hint={hint} stack={stack}>
      <Segmented label={nameOf(name, label)} options={options} value={value} onChange={onChange} block={stack} />
    </Row>
  );
}

export function SelectRow({ id, label, hint, name, options, value, onChange, disabled }: Common & {
  options: WestSelectOption[]; value: string; onChange: (value: string) => void; disabled?: boolean;
}) {
  return (
    <Row id={id} label={label} hint={hint}>
      <WestSelect ariaLabel={nameOf(name, label)} value={value} options={options} onChange={onChange} disabled={disabled} className="ws-select" />
    </Row>
  );
}

export function SliderRow({ id, label, hint, name, value, min, max, step = 1, format = String, onChange }: Common & {
  value: number; min: number; max: number; step?: number; format?: (value: number) => string; onChange: (value: number) => void;
}) {
  const [draft, change, flush] = useDraft(value, onChange);
  return (
    <Row id={id} label={label} hint={hint}>
      <input type="range" className="w-slider ws-slider" aria-label={nameOf(name, label)} aria-valuetext={format(draft)}
        min={min} max={max} step={step} value={draft} style={{ '--w-value': `${((draft - min) / (max - min)) * 100}%` } as CSSProperties}
        onChange={event => change(Number(event.target.value))} onPointerUp={flush} onKeyUp={flush} onBlur={flush} />
      <output className="ws-value" data-slider="">{format(draft)}</output>
    </Row>
  );
}

/** Minus, the number (which can be typed) and plus. Holding a button keeps counting. */
export function StepperRow({ id, label, hint, name, value, min, max, step = 1, unit, onChange }: Common & {
  value: number; min: number; max: number; step?: number; unit: string; onChange: (value: number) => void;
}) {
  const [draft, change, flush] = useDraft(value, onChange, 160);
  const [text, setText] = useState<string | null>(null);
  const live = useRef(draft);
  live.current = draft;
  const hold = useRef(0);
  const spoken = nameOf(name, label);

  const set = (next: number) => {
    const result = Math.max(min, Math.min(max, Math.round(next)));
    live.current = result;
    if (result !== draft) change(result);
  };
  // The buttons land on multiples of the step, so 26 goes to 30 and not to 31.
  const move = (direction: 1 | -1, size = step) => {
    const from = live.current / size;
    set((direction > 0 ? Math.floor(from + 1e-6) + 1 : Math.ceil(from - 1e-6) - 1) * size);
  };
  const release = () => { window.clearTimeout(hold.current); flush(); };
  const press = (direction: 1 | -1) => {
    move(direction);
    const repeat = (wait: number) => { hold.current = window.setTimeout(() => { move(direction); repeat(80); }, wait); };
    repeat(420);
  };
  useEffect(() => () => window.clearTimeout(hold.current), []);
  const commitText = () => {
    if (text !== null && text.trim() && Number.isFinite(Number(text))) { set(Number(text)); flush(); }
    setText(null);
  };
  const shown = text ?? String(draft);
  const button = (direction: 1 | -1) => (
    <button type="button" className="unstyled-btn" aria-label={`${direction > 0 ? 'Aumentar' : 'Reducir'} ${spoken}`}
      disabled={direction > 0 ? draft >= max : draft <= min}
      onPointerDown={event => { if (event.button === 0) press(direction); }} onPointerUp={release} onPointerLeave={release} onPointerCancel={release}
      onClick={event => { if (event.detail === 0) { move(direction); flush(); } }}>
      {direction > 0 ? <Plus size={15} /> : <Minus size={15} />}
    </button>
  );
  return (
    <Row id={id} label={label} hint={hint}>
      <div className="ws-stepper">
        {button(-1)}
        <label>
          <input className="unstyled-input" type="number" inputMode="numeric" aria-label={spoken} min={min} max={max} value={shown}
            style={{ width: `${Math.max(1, shown.length)}ch` }} onFocus={event => event.target.select()}
            onChange={event => setText(event.target.value)} onBlur={commitText}
            onKeyDown={event => {
              if (event.key === 'Enter') { commitText(); event.currentTarget.select(); }
              if (event.key === 'Escape' && text !== null) { event.preventDefault(); setText(null); }
              if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                event.preventDefault();
                setText(null);
                move(event.key === 'ArrowUp' ? 1 : -1, event.shiftKey ? step : 1);
              }
            }} />
          <span>{unit}</span>
        </label>
        {button(1)}
      </div>
    </Row>
  );
}

/** Saves with Enter or when leaving the field. */
export function TextRow({ id, label, hint, name, stack, value, onChange, ...input }: Common & {
  value: string; onChange: (value: string) => void; placeholder?: string; maxLength?: number;
}) {
  const [draft, change, flush] = useDraft(value, onChange, null);
  return (
    <Row id={id} label={label} hint={hint} stack={stack}>
      <input type="text" className="input-base ws-field" aria-label={nameOf(name, label)} value={draft} {...input}
        onChange={event => change(event.target.value)} onBlur={flush} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
    </Row>
  );
}

/** A round colour that opens the picker. */
export function ColorRow({ id, label, hint, name, value, onChange }: Common & { value: string; onChange: (hex: string) => void }) {
  return <Row id={id} label={label} hint={hint}><ColorWell label={nameOf(name, label)} value={value} onChange={onChange} /></Row>;
}
export function ColorWell({ label, value, onChange }: { label: string; value: string; onChange: (hex: string) => void }) {
  const [draft, change] = useDraft(value, onChange);
  return (
    <WestColorPicker ariaLabel={label} value={draft} onChange={change} className="unstyled-btn ws-well" style={{ '--color': draft } as CSSProperties}>
      <span aria-hidden="true" />
    </WestColorPicker>
  );
}

/** Whole row as a button. With `danger` the text is red; with `chevron` it leads somewhere else. */
export function ActionRow({ id, label, hint, tone, chevron, value, children, ...props }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'value' | 'id'> & {
  id?: string; label: string; hint?: ReactNode; tone?: 'danger' | 'accent'; chevron?: boolean; value?: ReactNode;
}) {
  return (
    <button type="button" className="unstyled-btn ws-row ws-row-button" data-setting={id} data-tone={tone} {...props}>
      <span className="ws-row-text"><span className="ws-label">{label}</span>{hint && <span className="ws-hint">{hint}</span>}</span>
      {(value || value === 0 || chevron || children) && <span className="ws-row-control">{(value || value === 0) && <span className="ws-value">{value}</span>}{children}{chevron && <ChevronRight size={16} aria-hidden="true" />}</span>}
    </button>
  );
}

/** Options that depend on the switch above: they open under it with a short height change. */
export function Reveal({ open, children }: { open: boolean; children: ReactNode }) {
  const [shown, setShown] = useState(open);
  const settled = useRef(false);
  if (open && !shown) setShown(true);
  useEffect(() => { settled.current = true; }, []);
  useEffect(() => {
    if (open || !shown) return;
    const timer = window.setTimeout(() => setShown(false), 260);
    return () => window.clearTimeout(timer);
  }, [open, shown]);
  if (!shown) return null;
  return <div className="ws-reveal" data-open={open || undefined} data-enter={settled.current || undefined} inert={!open}><div>{children}</div></div>;
}

/** Pictures to choose from: themes, clocks, fonts. */
export function Tiles<T extends string>({ label, options, value, onChange, min = 116 }: {
  label: string;
  options: readonly { value: T; label: string; name?: string; preview: ReactNode; data?: Record<string, string> }[];
  value: T | null;
  onChange: (value: T) => void;
  min?: number;
}) {
  return (
    <div className="ws-tiles" role="group" aria-label={label} style={{ '--min': `${min}px` } as CSSProperties}>
      {options.map(option => (
        <button key={option.value} type="button" className="unstyled-btn" aria-label={option.name} aria-pressed={option.value === value}
          onClick={() => onChange(option.value)} {...option.data}>
          <span className="ws-tile-preview" aria-hidden="true">{option.preview}</span>
          <span className="ws-tile-label">{option.label}</span>
        </button>
      ))}
    </div>
  );
}

export function Swatches({ label, options, value, onChange, children }: {
  label: string;
  options: readonly { label: string; name?: string; color: string }[];
  value: string;
  onChange: (color: string) => void;
  children?: ReactNode;
}) {
  return (
    <div className="ws-swatches" role="group" aria-label={label}>
      {options.map(option => (
        <button key={option.color} type="button" className="unstyled-btn" aria-label={option.name ?? option.label} title={option.label}
          aria-pressed={option.color.toLowerCase() === value.toLowerCase()} style={{ '--color': option.color } as CSSProperties}
          onClick={() => onChange(option.color)} />
      ))}
      {children}
    </div>
  );
}

/** Row that opens and closes the rows under it. */
export function FoldRow({ children, open, onToggle, ...row }: {
  id?: string; label: string; hint?: ReactNode; value?: ReactNode; open: boolean; onToggle: () => void; children: ReactNode;
}) {
  return <>
    <ActionRow {...row} aria-expanded={open} onClick={onToggle}><ChevronDown className="ws-fold" size={16} aria-hidden="true" /></ActionRow>
    <Reveal open={open}>{children}</Reveal>
  </>;
}

/** Result of an action, under the row that started it. */
export function Feedback({ children, tone }: { children?: ReactNode; tone?: 'error' | 'success' }) {
  if (!children) return null;
  return <p className="ws-feedback" data-tone={tone} role={tone === 'error' ? 'alert' : 'status'}>{children}</p>;
}

/* ── Confirmation ────────────────────────────────────────────────────── */

export function ConfirmSheet({ title, children, phrase, actions, onClose }: {
  title: string;
  children: ReactNode;
  /** Text that has to be typed before the actions work. */
  phrase?: string;
  actions: { label: string; run: () => void }[];
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [typed, setTyped] = useState('');
  const ready = !phrase || typed.trim().toLowerCase() === phrase.toLowerCase();
  const id = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return createPortal(
    <dialog ref={ref} className="ws-sheet" aria-labelledby={id} onClick={event => { event.stopPropagation(); if (event.target === event.currentTarget) onClose(); }}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); } }}>
      <div>
        <h2 id={id}>{title}</h2>
        <div className="ws-sheet-text">{children}</div>
        {phrase && <label>Escribe <strong>{phrase}</strong> para confirmar
          <input className="input-base" autoFocus autoComplete="off" spellCheck={false} aria-label="Texto de confirmación" value={typed} onChange={event => setTyped(event.target.value)} />
        </label>}
        <footer>
          <Button autoFocus={!phrase} onClick={onClose}>Cancelar</Button>
          {actions.map(action => <Button key={action.label} variant="danger" disabled={!ready} onClick={action.run}>{action.label}</Button>)}
        </footer>
      </div>
    </dialog>,
    document.body,
  );
}
