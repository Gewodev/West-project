import type { ExcaliBoardDoc } from '../components/views/ExcalidrawBoard';

const CATALOG = '!catalog';
let connection: Promise<IDBDatabase> | undefined;

function openProjects() {
  if (connection) return connection;
  connection = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('west-board-projects', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('projects');
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); connection = undefined; };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
  });
  void connection.catch(() => { connection = undefined; });
  return connection;
}

async function transaction<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore, complete: (value: T) => void) => void,
): Promise<T> {
  const db = await openProjects();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction('projects', mode, { durability: 'strict' });
    let value: T;
    tx.oncomplete = () => resolve(value);
    tx.onabort = () => reject(tx.error || new Error('Se interrumpió el acceso a los proyectos'));
    run(tx.objectStore('projects'), result => { value = result; });
  });
}

export function loadBoardProjects() {
  return transaction<ExcaliBoardDoc[] | null>('readonly', (store, complete) => {
    const catalog = store.get(CATALOG);
    catalog.onsuccess = () => {
      const ids = catalog.result as string[] | undefined;
      if (!ids) { complete(null); return; }
      const projects: ExcaliBoardDoc[] = [];
      complete(projects);
      for (const id of ids) {
        const request = store.get(id);
        request.onsuccess = () => { if (request.result) projects.push(request.result); };
      }
    };
  });
}

export function saveBoardProjects(projects: ExcaliBoardDoc[], previous: ExcaliBoardDoc[]) {
  return transaction<void>('readwrite', (store, complete) => {
    const old = new Map(previous.map(board => [board.id, board]));
    for (const board of projects) {
      if (board !== old.get(board.id)) store.put(board, board.id);
      old.delete(board.id);
    }
    for (const id of old.keys()) store.delete(id);
    const ids = projects.map(board => board.id);
    if (ids.length !== previous.length || ids.some((id, index) => id !== previous[index]?.id)) {
      store.put(ids, CATALOG);
    }
    complete();
  });
}

export function purgeBoardProjects() {
  return transaction<void>('readwrite', (store, complete) => {
    store.clear();
    complete();
  });
}
