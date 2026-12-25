import { memo, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronRight, Search, X } from 'lucide-react';
import { useAppSelector } from '../../store/AppContext';
import { useWestAccount } from '../../lib/westAccount';
import { SECTIONS } from './sections';
import { searchSettings } from './options';

const GROUPS = SECTIONS.reduce<{ title: string; sections: typeof SECTIONS[number][] }[]>((groups, section) => {
  if (!section.group) return groups;
  const last = groups[groups.length - 1];
  if (last?.title === section.group) last.sections.push(section);
  else groups.push({ title: section.group, sections: [section] });
  return groups;
}, []);

export function Avatar({ size }: { size: number }) {
  const photo = useAppSelector(state => state.settings.profilePhoto);
  const name = useAppSelector(state => state.settings.userName);
  const account = useWestAccount();
  const source = photo || account.photo;
  return (
    <span className="ws-avatar" style={{ width: size, height: size, fontSize: size * 0.42 }}>
      {source ? <img src={source} alt="" /> : (name || account.name || 'W').trim().charAt(0).toUpperCase()}
    </span>
  );
}

function AccountButton({ active, onOpen }: { active: boolean; onOpen: () => void }) {
  const userName = useAppSelector(state => state.settings.userName);
  const account = useWestAccount();
  const name = userName || account.name || 'Tu cuenta';
  return (
    <button type="button" className="unstyled-btn ws-account" aria-label={`Perfil y Cuenta: ${name}`} aria-current={active ? 'page' : undefined} onClick={onOpen}>
      <Avatar size={38} />
      <span><strong>{name}</strong><small>{account.connected ? account.email || 'Sesión iniciada' : 'Perfil y cuenta'}</small></span>
    </button>
  );
}

/** Keeps its own text, so typing never renders the open page. */
export const Sidebar = memo(function Sidebar({ current, onOpen }: { current: string; onOpen: (section: string, option?: string) => void }) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const listId = useId();
  const hits = useMemo(() => searchSettings(query), [query]);
  const searching = query.trim().length > 0;

  const move = (index: number) => {
    setActive(index);
    list.current?.children[index]?.scrollIntoView({ block: 'nearest' });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape' && query) {
      // The first Escape clears the search; the next one closes Ajustes.
      event.preventDefault();
      setQuery('');
    } else if (!hits.length) return;
    else if (event.key === 'ArrowDown') { event.preventDefault(); move((active + 1) % hits.length); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); move((active - 1 + hits.length) % hits.length); }
    else if (event.key === 'Enter') { event.preventDefault(); onOpen(hits[active].section, hits[active].option); }
  };

  return (
    <nav className="ws-side" aria-label="Categorías de ajustes">
      <h1>Ajustes</h1>
      <div className="ws-search">
        <Search size={15} aria-hidden="true" />
        <input type="text" className="unstyled-input" placeholder="Buscar" aria-label="Buscar ajustes" role="combobox" autoComplete="off" spellCheck={false}
          aria-expanded={searching} aria-controls={listId} aria-activedescendant={hits.length && searching ? `${listId}-${active}` : undefined}
          value={query} onChange={event => { setQuery(event.target.value); setActive(0); }} onKeyDown={onKeyDown} />
        {query && <button type="button" className="unstyled-btn" aria-label="Borrar búsqueda" onClick={() => setQuery('')}><X size={14} /></button>}
      </div>

      {searching ? (
        hits.length ? (
          <div className="ws-hits" id={listId} role="listbox" aria-label="Ajustes encontrados" ref={list}>
            {hits.map((hit, index) => (
              <button key={`${hit.section}/${hit.option ?? ''}`} type="button" id={`${listId}-${index}`} role="option" tabIndex={-1} className="unstyled-btn"
                aria-selected={index === active} onPointerMove={() => { if (index !== active) setActive(index); }} onClick={() => { setActive(index); onOpen(hit.section, hit.option); }}>
                <strong>{hit.label}</strong><small>{hit.place}</small>
              </button>
            ))}
          </div>
        ) : <p className="ws-no-hits" id={listId} role="status">Nada coincide con «{query.trim()}».</p>
      ) : (
        <div className="ws-sections">
          <AccountButton active={current === 'perfil'} onOpen={() => onOpen('perfil')} />
          {GROUPS.map(group => (
            <div key={group.title} role="group" aria-label={group.title}>
              <p aria-hidden="true">{group.title}</p>
              {group.sections.map(({ id, title, name, icon: Icon, preload }) => (
                <button key={id} type="button" className="unstyled-btn" aria-label={name ?? title} aria-current={current === id ? 'page' : undefined}
                  onPointerEnter={preload} onFocus={preload} onClick={() => onOpen(id)}>
                  <Icon size={17} strokeWidth={1.8} aria-hidden="true" /><span>{title}</span><ChevronRight size={15} aria-hidden="true" />
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </nav>
  );
});
