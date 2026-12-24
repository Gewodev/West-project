import { isStateSnapshot, snapshotScore } from './stateSnapshot.ts';

/**
 * Lectura de las copias del espacio de trabajo al arrancar.
 *
 * «No hay datos» y «no respondió» son cosas distintas: solo la primera permite
 * empezar en blanco. Tratar una lectura lenta como vacía hacía que el guardado
 * automático escribiera ese vacío encima de los datos reales.
 */

/** `read` devuelve null si la copia no existe y lanza si no se pudo leer. */
export interface StartupSource {
  name: string;
  read: () => Promise<string | null>;
}

export interface StartupCopy {
  name: string;
  raw: string;
  score: number;
  /** Orden de preferencia cuando dos copias son del mismo guardado. */
  order: number;
}

/** `slow`: alguna copia sigue sin responder. `unreadable`: respondió con error o con datos dañados. */
export type StartupProblem = 'slow' | 'unreadable';

export interface StartupIssue {
  problem: StartupProblem;
  /** Copia más reciente que sí se pudo leer, si hay alguna. */
  best: StartupCopy | null;
}

export interface StartupResult {
  best: StartupCopy | null;
  /** Contenido que existe pero no se entiende: se conserva aparte antes de guardar encima. */
  damaged: { name: string; raw: string }[];
  /** Copias que dieron error al leerlas. Si se abrió otra, podría no ser la más reciente. */
  failed: string[];
}

export interface StartupOptions {
  /** Repara el texto guardado por versiones antiguas antes de interpretarlo. */
  repair?: (raw: string) => string;
  /** Tiempo de espera antes de avisar. El aviso no cancela la lectura. */
  patienceMs: number;
  onIssue: (issue: StartupIssue | null) => void;
  /** Se resuelve cuando la persona elige abrir sin esperar más. */
  openAnyway: Promise<unknown>;
  /** Una copia más reciente que la usada llegó cuando la app ya estaba abierta. */
  onLateCopy?: (copy: StartupCopy) => void;
}

export async function readStartupCopies(sources: StartupSource[], options: StartupOptions): Promise<StartupResult> {
  const repair = options.repair ?? ((raw: string) => raw);
  const copies: StartupCopy[] = [];
  const damaged: { name: string; raw: string }[] = [];
  const failed: string[] = [];
  let opened: StartupCopy | null | undefined;

  const freshest = () =>
    copies.reduce<StartupCopy | null>(
      (best, copy) => (!best || copy.score > best.score || (copy.score === best.score && copy.order < best.order) ? copy : best),
      null,
    );

  const readAll = Promise.all(
    sources.map(async (source, order) => {
      try {
        const raw = await source.read();
        if (!raw) return;
        const data = parseSnapshot(raw, repair);
        if (!data) {
          damaged.push({ name: source.name, raw });
          return;
        }
        const copy = { name: source.name, raw, score: snapshotScore(data), order };
        copies.push(copy);
        if (opened !== undefined && copy.score > (opened?.score ?? -1)) options.onLateCopy?.(copy);
      } catch {
        failed.push(source.name);
      }
    }),
  ).then(() => 'read' as const);
  const openAnyway = options.openAnyway.then(() => 'open' as const);

  let patience: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<'slow'>(resolve => {
    patience = setTimeout(() => resolve('slow'), options.patienceMs);
  });
  let outcome: 'read' | 'open' | 'slow' = await Promise.race([readAll, slow]);
  clearTimeout(patience);
  if (outcome === 'slow') {
    options.onIssue({ problem: 'slow', best: freshest() });
    outcome = await Promise.race([readAll, openAnyway]);
  }
  if (outcome === 'read' && !copies.length && (failed.length || damaged.length)) {
    options.onIssue({ problem: 'unreadable', best: null });
    await openAnyway;
  }
  options.onIssue(null);
  opened = freshest();
  return { best: opened, damaged, failed };
}

function parseSnapshot(raw: string, repair: (raw: string) => string): Record<string, unknown> | null {
  try {
    const data: unknown = JSON.parse(repair(raw));
    return isStateSnapshot(data) ? data : null;
  } catch {
    return null;
  }
}
