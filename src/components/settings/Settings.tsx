import { memo, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, X } from 'lucide-react';
import { IconButton } from '../ui/kit';
import { SettingsNavContext } from './parts';
import { SECTIONS, sectionId } from './sections';
import { optionById } from './options';
import { Sidebar } from './Sidebar';
import './settings.css';

const STORAGE_KEY = 'owa_settings_category_v1';
const readSection = () => {
  try { return sectionId(localStorage.getItem(STORAGE_KEY)); } catch { return null; }
};

/** Finds the row of an option, or the one of its switch when the option is hidden.
    `h:Title` finds the card with that heading, for pages that have no option ids. */
function findRow(root: HTMLElement, option: string) {
  if (option.startsWith('h:')) {
    const heading = Array.from(root.querySelectorAll<HTMLElement>('h2, h3, h4')).find(node => node.textContent?.trim() === option.slice(2));
    return heading ? heading.closest<HTMLElement>('.bento-card') ?? heading : null;
  }
  for (let id: string | undefined = option; id; id = optionById(id)?.parent) {
    const row = root.querySelector<HTMLElement>(`[data-setting="${id}"]`);
    if (row) return row;
  }
  return null;
}

/** Scrolls to the row that the search asked for and marks it for a moment. It mounts with the page, once its code is there. */
function Target({ option, times }: { option: string; times: number }) {
  const anchor = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const root = anchor.current?.closest<HTMLElement>('.ws-scroll');
    const row = root && findRow(root, option);
    if (!root || !row) return;
    row.scrollIntoView({ block: 'center', behavior: times > 1 ? 'smooth' : 'instant' });
    row.dataset.found = '';
    const timer = window.setTimeout(() => { delete row.dataset.found; }, 1900);
    return () => { window.clearTimeout(timer); delete row.dataset.found; };
  }, [option, times]);
  return <span ref={anchor} hidden />;
}

/** Only the open section is mounted: the others run no effects and take no measurements. */
const Page = memo(function Page({ section, option, times }: { section: string; option?: string; times: number }) {
  const { Page: Content } = SECTIONS.find(entry => entry.id === section)!;
  return (
    <div className="ws-page" key={section}>
      <Suspense fallback={<div className="ws-loading" />}>
        <Content />
        {option && <Target option={option} times={times} />}
      </Suspense>
    </div>
  );
});

export default function Settings({ isModal = false, onClose }: { isModal?: boolean; onClose?: () => void } = {}) {
  const [place, setPlace] = useState<{ section: string; option?: string; times: number }>(() => ({ section: readSection() ?? 'inicio', times: 0 }));
  // On a narrow window the list and the page take turns, as on a phone.
  const [pane, setPane] = useState<'list' | 'page'>('list');
  const scroll = useRef<HTMLDivElement>(null);
  // The sidebar answers at once; the page follows when it is ready, without an empty flash.
  const shown = useDeferredValue(place);

  const open = useCallback((section: string, option?: string) => {
    const id = sectionId(section);
    if (!id) return;
    setPane('page');
    setPlace(current => ({ section: id, option, times: current.section === id ? current.times + 1 : 1 }));
  }, []);
  const close = useCallback(() => onClose?.(), [onClose]);
  const nav = useMemo(() => ({ open, close }), [open, close]);

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, place.section); } catch { /* optional preference */ }
  }, [place.section]);
  useEffect(() => { if (!shown.option) scroll.current?.scrollTo({ top: 0 }); }, [shown.section, shown.option]);

  useEffect(() => {
    const onTab = (event: Event) => open((event as CustomEvent<{ tab?: string }>).detail?.tab ?? '');
    const onMusic = () => open('musica');
    const onCharvis = () => open('sistema', 'h:Charvis IA');
    window.addEventListener('west:open-settings-tab', onTab);
    window.addEventListener('apheka:open-music-network-settings', onMusic);
    window.addEventListener('apheka:charvis-settings', onCharvis);
    return () => {
      window.removeEventListener('west:open-settings-tab', onTab);
      window.removeEventListener('apheka:open-music-network-settings', onMusic);
      window.removeEventListener('apheka:charvis-settings', onCharvis);
    };
  }, [open]);

  const title = SECTIONS.find(section => section.id === shown.section)!.title;
  return (
    <SettingsNavContext.Provider value={nav}>
      <div className="ws-shell" data-modal={isModal || undefined} data-pane={pane} onClick={event => event.stopPropagation()}>
        <div className="ws-panes">
          <Sidebar current={place.section} onOpen={open} />
          <div className="ws-main" role="region" aria-label={title}>
            <header className="ws-bar">
              <button type="button" className="unstyled-btn ws-back" onClick={() => setPane('list')}><ChevronLeft size={18} aria-hidden="true" />Ajustes</button>
              <h2>{title}</h2>
              {isModal && onClose && <IconButton label="Cerrar Ajustes" size={30} onClick={onClose}><X size={16} /></IconButton>}
            </header>
            <div className="ws-scroll" ref={scroll}><Page section={shown.section} option={shown.option} times={shown.times} /></div>
          </div>
        </div>
      </div>
    </SettingsNavContext.Provider>
  );
}
