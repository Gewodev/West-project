import { useCallback, useEffect, useRef, useState } from 'react';
import { get } from 'idb-keyval';
import { format, startOfWeek, subWeeks } from 'date-fns';
import { LayoutTemplate, Plus } from 'lucide-react';
import { placeWidget } from '../../lib/homeLayout';
import { SCHEDULE_IMAGE_CHANGE_EVENT } from '../../lib/scheduleProfiles';
import { HOME_GRID_EDIT_EVENT, consumeHomeGridEditRequest, toggleHomeWidget, widgetMeta, withCustomLayout, type BentoWidgetId, type HomeBentoConfig } from '../../lib/homeWidgets';
import { useAppSlice } from '../../store/AppContext';
import { Button } from '../ui/kit';
import { useAgenda } from './data/agenda';
import { useHomeConfig } from './HomeConfig';
import { HomeGallery } from './HomeGallery';
import { HomeGrid, type HomeGridHandle } from './HomeGrid';
import { HomeHeader } from './HomeHeader';
import { HomeContextMenu, LayoutMenu } from './HomeMenus';
import './home.css';
import './home-page.css';

/** Some people keep their schedule as pictures instead of blocks. */
function useScheduleImages(): boolean {
  const [found, setFound] = useState(false);
  useEffect(() => {
    let alive = true;
    const check = async () => {
      let images: unknown = await get<unknown[]>('owa_sched_images_v3').catch(() => null);
      if (!Array.isArray(images) || !images.length) {
        try { images = JSON.parse(localStorage.getItem('owa_sched_images_v3') || localStorage.getItem('owa_sched_images_v2') || '[]'); } catch { images = []; }
      }
      if (alive) setFound(Array.isArray(images) && images.length > 0);
    };
    void check();
    window.addEventListener(SCHEDULE_IMAGE_CHANGE_EVENT, check);
    return () => { alive = false; window.removeEventListener(SCHEDULE_IMAGE_CHANGE_EVENT, check); };
  }, []);
  return found;
}

export function HomePage() {
  const { settings, updateSettings, setNavigateTo } = useAppSlice(['settings', 'updateSettings', 'setNavigateTo']);
  const { config, update } = useHomeConfig();
  const { schedule, slots } = useAgenda();
  const scheduleImages = useScheduleImages();
  const pageRef = useRef<HTMLDivElement>(null);
  const grid = useRef<HomeGridHandle>(null);
  const [editing, setEditing] = useState(false);
  const [gallery, setGallery] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; id?: BentoWidgetId } | null>(null);
  const [layouts, setLayouts] = useState<{ x: number; y: number } | null>(null);
  const [undo, setUndo] = useState<{ id: BentoWidgetId; before: HomeBentoConfig; after: HomeBentoConfig } | null>(null);

  const startEditing = useCallback(() => setEditing(true), []);
  const stopEditing = useCallback(() => { setEditing(false); setGallery(false); setLayouts(null); }, []);

  useEffect(() => {
    const onToggle = (event: Event) => {
      const force = (event as CustomEvent<{ force?: boolean }>).detail?.force;
      const requested = consumeHomeGridEditRequest();
      setMenu(null);
      setEditing(value => requested || (typeof force === 'boolean' ? force : !value));
    };
    window.addEventListener(HOME_GRID_EDIT_EVENT, onToggle);
    if (consumeHomeGridEditRequest()) setEditing(true);
    return () => window.removeEventListener(HOME_GRID_EDIT_EVENT, onToggle);
  }, []);

  useEffect(() => {
    if (!editing) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (gallery) setGallery(false);
      else stopEditing();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editing, gallery, stopEditing]);

  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), 6000);
    return () => clearTimeout(timer);
  }, [undo]);

  // Estadísticas counts weeks from this day. Inicio has always been the one that sets it.
  useEffect(() => {
    if (!settings || settings.heatmapStartDate) return;
    const monday = startOfWeek(new Date(), { weekStartsOn: 1 });
    updateSettings({ heatmapStartDate: format(subWeeks(monday, 15), 'yyyy-MM-dd') });
  }, [settings, updateSettings]);

  const latest = useRef(config);
  latest.current = config;
  const add = useCallback((id: BentoWidgetId) => {
    update(current => toggleHomeWidget(current, id));
    grid.current?.reveal(id);
  }, [update]);
  const remove = useCallback((id: BentoWidgetId) => {
    const before = latest.current;
    const next = toggleHomeWidget(before, id);
    if (next === before) return;
    update(next);
    setUndo({ id, before, after: next });
  }, [update]);
  const restore = () => {
    if (!undo) return;
    const { id, before, after } = undo;
    update(current => {
      // Nothing else changed: go back exactly, preset included. Otherwise only this widget returns.
      if (JSON.stringify(current.widgets) === JSON.stringify(after.widgets)) return before;
      const old = before.widgets.find(item => item.id === id);
      if (!old || current.widgets.some(item => item.id === id && item.enabled)) return current;
      return withCustomLayout(current, placeWidget(current.widgets, id, old));
    });
    setUndo(null);
  };
  const openGallery = useCallback(() => { setEditing(true); setGallery(true); }, []);
  const openCitySettings = useCallback(() => {
    setNavigateTo('ajustes');
    setTimeout(() => window.dispatchEvent(new CustomEvent('west:open-settings-tab', { detail: { tab: 'inicio' } })), 30);
  }, [setNavigateTo]);

  return (
    <div
      ref={pageRef}
      className="page-container custom-scroll wh-page"
      data-editing={editing || undefined}
      data-gallery={gallery || undefined}
      onContextMenu={event => {
        event.preventDefault();
        const cell = (event.target as Element).closest<HTMLElement>('[data-widget-id]');
        // The keyboard menu key reports no pointer position.
        const box = cell?.getBoundingClientRect();
        const keyboard = !event.clientX && !event.clientY && box;
        setMenu({ x: keyboard ? box.left + 24 : event.clientX, y: keyboard ? box.top + 24 : event.clientY, id: cell?.dataset.widgetId as BentoWidgetId | undefined });
      }}
    >
      <div className="wh-canvas">
        <HomeHeader editing={editing}>
          {editing ? (
            <>
              <Button onClick={() => setGallery(value => !value)} aria-expanded={gallery}><Plus size={15} />Añadir</Button>
              <Button aria-haspopup="dialog" aria-expanded={Boolean(layouts)} onClick={event => {
                const box = event.currentTarget.getBoundingClientRect();
                setLayouts(value => (value ? null : { x: box.right, y: box.bottom + 8 }));
              }}><LayoutTemplate size={15} />Diseño</Button>
              <Button variant="primary" onClick={stopEditing}>Listo</Button>
            </>
          ) : (
            <Button variant="ghost" onClick={startEditing}>Personalizar</Button>
          )}
        </HomeHeader>
        <HomeGrid ref={grid} page={pageRef} editing={editing} onEdit={startEditing} onRemove={remove}
          hasSchedule={slots.length > 0 || scheduleImages || schedule.profiles.some(profile => profile.blocks.length > 0)} />
      </div>
      {gallery && <HomeGallery left={(pageRef.current?.getBoundingClientRect().left ?? 0) + 14} onAdd={add} onRemove={remove} onClose={() => setGallery(false)} />}
      {layouts && <LayoutMenu {...layouts} onClose={() => setLayouts(null)} />}
      {menu && (
        <HomeContextMenu {...menu} editing={editing} onClose={() => setMenu(null)} onEdit={startEditing} onAdd={openGallery} onRemove={remove} onSettings={openCitySettings} />
      )}
      {undo && (
        <div className="wh-toast" role="status">
          <span>Quitaste {widgetMeta(undo.id).title}</span>
          <Button size="sm" variant="ghost" onClick={restore}>Deshacer</Button>
        </div>
      )}
    </div>
  );
}
