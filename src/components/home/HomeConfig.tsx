import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  HOME_WIDGETS_EVENT,
  HOME_WIDGETS_STORAGE_KEY,
  hydrateHomeBentoFromBackup,
  loadHomeBento,
  saveHomeBento,
  type HomeBentoConfig,
} from '../../lib/homeWidgets';

interface HomeConfigValue {
  config: HomeBentoConfig;
  /** Saves and repaints. Takes the new configuration or a change over the current one. */
  update: (next: HomeBentoConfig | ((current: HomeBentoConfig) => HomeBentoConfig)) => void;
}
const HomeConfigContext = createContext<HomeConfigValue | null>(null);

export function HomeConfigProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<HomeBentoConfig>(loadHomeBento);
  const latest = useRef(config);
  latest.current = config;

  useEffect(() => {
    let alive = true;
    void hydrateHomeBentoFromBackup().then(saved => {
      if (alive && Array.isArray(saved?.widgets)) setConfig(saved);
    });
    const sync = (event: Event) => {
      const detail = (event as CustomEvent<HomeBentoConfig>).detail;
      setConfig(Array.isArray(detail?.widgets) ? detail : loadHomeBento());
    };
    const onStorage = (event: StorageEvent) => {
      if (!event.key || event.key === HOME_WIDGETS_STORAGE_KEY) setConfig(loadHomeBento());
    };
    window.addEventListener(HOME_WIDGETS_EVENT, sync);
    window.addEventListener('storage', onStorage);
    return () => {
      alive = false;
      window.removeEventListener(HOME_WIDGETS_EVENT, sync);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const update = useCallback<HomeConfigValue['update']>(next => {
    const value = typeof next === 'function' ? next(latest.current) : next;
    latest.current = value;
    setConfig(value);
    saveHomeBento(value);
  }, []);
  const value = useMemo(() => ({ config, update }), [config, update]);
  return <HomeConfigContext.Provider value={value}>{children}</HomeConfigContext.Provider>;
}

export function useHomeConfig(): HomeConfigValue {
  const value = useContext(HomeConfigContext);
  if (!value) throw new Error('useHomeConfig needs HomeConfigProvider');
  return value;
}
