import { useSyncExternalStore } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';

export type PerformanceMode = 'auto' | 'fluid' | 'stylized';
export type ResolvedPerformanceTier = 'fluid' | 'stylized';

export interface HardwareProfileInfo {
  totalRamGb: number;
  availableRamGb: number;
  logicalCores: number;
  recommendedTier: ResolvedPerformanceTier;
  source: 'native' | 'browser';
}

export interface PerformanceSnapshot {
  mode: PerformanceMode;
  tier: ResolvedPerformanceTier;
  hardware: HardwareProfileInfo;
}

const PERF_MODE_KEY = 'west_perf_mode_v1';
const HARDWARE_CACHE_KEY = 'west_hw_profile_v1';

function normalizeMode(raw: unknown): PerformanceMode {
  return raw === 'fluid' || raw === 'stylized' || raw === 'auto' ? raw : 'auto';
}

function readStoredMode(): PerformanceMode {
  try {
    const direct = localStorage.getItem(PERF_MODE_KEY);
    if (direct) return normalizeMode(direct);
    const stored = JSON.parse(localStorage.getItem('owa_studio_data') || 'null')?.settings;
    if (stored?.performanceMode) return normalizeMode(stored.performanceMode);
  } catch {
    /* ignore */
  }
  return 'auto';
}

function estimateBrowserHardware(): HardwareProfileInfo {
  const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { deviceMemory?: number }) : undefined;
  const totalRamGb = typeof nav?.deviceMemory === 'number' && Number.isFinite(nav.deviceMemory) && nav.deviceMemory > 0
    ? nav.deviceMemory
    : 8;
  const logicalCores = typeof nav?.hardwareConcurrency === 'number' && Number.isFinite(nav.hardwareConcurrency) && nav.hardwareConcurrency > 0
    ? nav.hardwareConcurrency
    : 4;
  // In browsers deviceMemory is capped at 8 GB, so recommend fluid only for <= 6 GB or <= 4 cores.
  const recommendedTier: ResolvedPerformanceTier =
    (typeof nav?.deviceMemory === 'number' && nav.deviceMemory <= 6) ||
    (typeof nav?.hardwareConcurrency === 'number' && nav.hardwareConcurrency <= 4)
      ? 'fluid'
      : 'stylized';
  return {
    totalRamGb,
    availableRamGb: Math.round(totalRamGb * 0.5 * 10) / 10,
    logicalCores,
    recommendedTier,
    source: 'browser',
  };
}

function readCachedNativeHardware(): HardwareProfileInfo | null {
  try {
    const raw = sessionStorage.getItem(HARDWARE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<HardwareProfileInfo>;
    if (
      typeof parsed?.totalRamGb === 'number' &&
      typeof parsed?.logicalCores === 'number' &&
      (parsed.recommendedTier === 'fluid' || parsed.recommendedTier === 'stylized')
    ) {
      return {
        totalRamGb: parsed.totalRamGb,
        availableRamGb: typeof parsed.availableRamGb === 'number' ? parsed.availableRamGb : parsed.totalRamGb * 0.5,
        logicalCores: parsed.logicalCores,
        recommendedTier: parsed.recommendedTier,
        source: parsed.source === 'native' ? 'native' : 'browser',
      };
    }
  } catch {
    /* ignore */
  }
  return null;
}

let hardwareProfile: HardwareProfileInfo = readCachedNativeHardware() || estimateBrowserHardware();
let currentMode: PerformanceMode = readStoredMode();
let currentTier: ResolvedPerformanceTier = currentMode === 'auto' ? hardwareProfile.recommendedTier : currentMode;
let snapshotCache: PerformanceSnapshot = {
  mode: currentMode,
  tier: currentTier,
  hardware: hardwareProfile,
};

const listeners = new Set<() => void>();
let initPromise: Promise<HardwareProfileInfo> | null = null;

function applyDomAttributes(mode: PerformanceMode, tier: ResolvedPerformanceTier) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (root) {
    root.dataset.perfMode = mode;
    root.dataset.perfTier = tier;
  }
  if (document.body) {
    document.body.classList.toggle('west-perf-fluid', tier === 'fluid');
  }
}

function emitUpdate() {
  currentTier = currentMode === 'auto' ? hardwareProfile.recommendedTier : currentMode;
  snapshotCache = {
    mode: currentMode,
    tier: currentTier,
    hardware: hardwareProfile,
  };
  applyDomAttributes(currentMode, currentTier);
  listeners.forEach(cb => cb());
}

// Apply immediately at module import so initial paint respects cached preference/tier
applyDomAttributes(currentMode, currentTier);

export async function initHardwareProfile(): Promise<HardwareProfileInfo> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    try {
      const detected = await invoke<{
        totalRamGb: number;
        availableRamGb: number;
        logicalCores: number;
        recommendedTier: string;
      }>('get_hardware_profile');
      if (detected && typeof detected.totalRamGb === 'number' && detected.totalRamGb > 0) {
        hardwareProfile = {
          totalRamGb: detected.totalRamGb,
          availableRamGb: Number.isFinite(detected.availableRamGb) ? detected.availableRamGb : Math.round(detected.totalRamGb * 0.5 * 10) / 10,
          logicalCores: Number.isFinite(detected.logicalCores) ? detected.logicalCores : 4,
          recommendedTier: detected.recommendedTier === 'fluid' ? 'fluid' : 'stylized',
          source: isTauri() ? 'native' : 'browser',
        };
        try {
          sessionStorage.setItem(HARDWARE_CACHE_KEY, JSON.stringify(hardwareProfile));
        } catch {
          /* ignore */
        }
        emitUpdate();
      }
    } catch {
      const browserEst = estimateBrowserHardware();
      hardwareProfile = browserEst;
      emitUpdate();
    }
    return hardwareProfile;
  })();
  return initPromise;
}

export function setPerformanceMode(mode: PerformanceMode | undefined): ResolvedPerformanceTier {
  const normalized = normalizeMode(mode);
  try {
    localStorage.setItem(PERF_MODE_KEY, normalized);
  } catch {
    /* ignore */
  }
  if (normalized !== currentMode) {
    currentMode = normalized;
    emitUpdate();
  } else {
    applyDomAttributes(currentMode, currentTier);
  }
  return currentTier;
}

export function getPerformanceMode(): PerformanceMode {
  return currentMode;
}

export function getPerformanceTier(): ResolvedPerformanceTier {
  return currentTier;
}

export function getHardwareProfile(): HardwareProfileInfo {
  return hardwareProfile;
}

export function usePerformanceProfile(): PerformanceSnapshot {
  return useSyncExternalStore(
    cb => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => snapshotCache
  );
}
