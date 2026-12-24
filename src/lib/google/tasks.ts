import { apiFetch } from './index';
import { dismissedGoogleItems, googleSyncLedger } from './syncLedger';
import { taskFingerprint } from './syncDedupe';

interface TaskList {
  id: string;
  title: string;
}

interface TaskItem {
  id: string;
  title: string;
  notes?: string;
  due?: string;
  status: 'needsAction' | 'completed';
  completed?: string;
  updated?: string;
}

interface TaskListsResponse {
  items: TaskList[];
  nextPageToken?: string;
}

interface TasksResponse {
  items: TaskItem[];
  nextPageToken?: string;
}

export interface AppTaskLike {
  id: string;
  title: string;
  notes?: string;
  dueDate?: string;
  status: 'pending' | 'in_progress' | 'completed';
  googleTaskId?: string;
}

export interface TasksSyncResult {
  created: number;    // tareas de Google importadas a la app
  updated: number;    // tareas actualizadas (en la app o en Google)
  pushed: number;     // tareas de la app creadas/actualizadas en Google
  deleted: number;    // tareas eliminadas en Google
  errors: number;
  newMappings: { appTaskId: string; googleTaskId: string }[];
  imported: { title: string; notes: string; dueDate?: string; status: 'pending' | 'completed'; googleTaskId: string }[];
  updates: { id: string; changes: { title: string; notes: string; dueDate?: string; status: 'pending' | 'in_progress' | 'completed' } }[];
  /** Guarda lo ya sincronizado. Se llama cuando la app aplicó los cambios. */
  commit(): void;
}

export async function listTaskLists(): Promise<TaskList[]> {
  const all: TaskList[] = [];
  let token = '';
  for (let page = 0; page < 10; page++) {
    const params = new URLSearchParams({ maxResults: '100', ...(token && { pageToken: token }) });
    const res = await apiFetch<TaskListsResponse>(`/tasks/v1/users/@me/lists?${params}`);
    all.push(...(res.items || []));
    token = res.nextPageToken || '';
    if (!token) break;
  }
  return all;
}

export async function createDefaultList(): Promise<string> {
  const lists = await listTaskLists();
  const owa = lists.find(l => l.title === 'West') || lists.find(l => l.title === 'APHEKA') || lists.find(l => l.title === 'POUH') || lists.find(l => l.title === 'POHU') || lists.find(l => l.title === 'OWA Studio');
  if (owa) return owa.id;
  const created = await apiFetch<TaskList>('/tasks/v1/users/@me/lists', {
    method: 'POST',
    body: JSON.stringify({ title: 'West' }),
  });
  return created.id;
}

export async function listTasks(taskListId: string): Promise<TaskItem[]> {
  const all: TaskItem[] = [];
  let token = '';
  for (let page = 0; page < 20; page++) {
    const params = new URLSearchParams({ maxResults: '100', showCompleted: 'true', showHidden: 'true', ...(token && { pageToken: token }) });
    const res = await apiFetch<TasksResponse>(`/tasks/v1/lists/${encodeURIComponent(taskListId)}/tasks?${params}`);
    all.push(...(res.items || []));
    token = res.nextPageToken || '';
    if (!token) break;
  }
  return all;
}

export async function createTask(
  taskListId: string,
  title: string,
  notes?: string,
  due?: string,
  status: TaskItem['status'] = 'needsAction',
): Promise<TaskItem> {
  return apiFetch<TaskItem>(`/tasks/v1/lists/${taskListId}/tasks`, {
    method: 'POST',
    body: JSON.stringify({ title, notes, due, status }),
  });
}

export async function updateTaskStatus(
  taskListId: string,
  taskId: string,
  completed: boolean,
): Promise<TaskItem> {
  return apiFetch<TaskItem>(`/tasks/v1/lists/${taskListId}/tasks/${taskId}`, {
    method: 'PATCH',
    body: JSON.stringify({ status: completed ? 'completed' : 'needsAction', completed: completed ? new Date().toISOString() : undefined }),
  });
}

export async function updateTaskItem(
  taskListId: string,
  taskId: string,
  fields: { title?: string; notes?: string; due?: string | null; status?: 'needsAction' | 'completed' },
): Promise<TaskItem> {
  return apiFetch<TaskItem>(`/tasks/v1/lists/${taskListId}/tasks/${taskId}`, {
    method: 'PATCH',
    body: JSON.stringify(fields),
  });
}

export async function deleteTask(taskListId: string, taskId: string): Promise<void> {
  await apiFetch<void>(`/tasks/v1/lists/${taskListId}/tasks/${taskId}`, {
    method: 'DELETE',
  });
}

// ── Conversión de fechas (local ↔ Google Tasks RFC3339) ────────────────────
// Google Tasks solo guarda el día. La hora de entrega es de West y no viaja.
function dueDay(dueDate?: string): string | undefined {
  if (!dueDate) return undefined;
  if (!/T.*(Z|[+-]\d\d:?\d\d)$/.test(dueDate)) return dueDate.slice(0, 10);
  const d = new Date(dueDate);
  if (Number.isNaN(d.getTime())) return undefined;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function toGoogleDue(dueDate?: string): string | undefined {
  const day = dueDay(dueDate);
  return day && /^\d{4}-\d\d-\d\d$/.test(day) ? `${day}T00:00:00.000Z` : undefined;
}

function fromGoogleDue(due?: string): string | undefined {
  if (!due) return undefined;
  return due.slice(0, 10);
}

function toGoogleStatus(s: AppTaskLike['status']): 'needsAction' | 'completed' {
  return s === 'completed' ? 'completed' : 'needsAction';
}

function fromGoogleStatus(s: TaskItem['status']): 'pending' | 'completed' {
  return s === 'completed' ? 'completed' : 'pending';
}

function taskDirty(a: AppTaskLike, g: TaskItem): boolean {
  const expectedStatus = a.status === 'completed' ? 'completed' : 'pending';
  return (
    g.title !== a.title ||
    (g.notes || '') !== (a.notes || '') ||
    fromGoogleDue(g.due) !== dueDay(a.dueDate) ||
    fromGoogleStatus(g.status) !== expectedStatus
  );
}

/**
 * Sincronización bidireccional real entre OWA y Google Tasks.
 * Todo el tráfico usa la lista "OWA Studio" de Google Tasks.
 *
 *  - App → Google: crea/actualiza tareas de la app (por googleTaskId).
 *  - Google → App: importa tareas añadidas directamente en la lista OWA y
 *    actualiza en la app las que ya existen.
 *  - Una tarea borrada en West sigue en Google, pero no se vuelve a importar.
 *    Una que falta en Google se conserva en West.
 */
export async function syncTasksTwoWay(appTasks: AppTaskLike[]): Promise<TasksSyncResult> {
  const result: TasksSyncResult = { created: 0, updated: 0, pushed: 0, deleted: 0, errors: 0, newMappings: [], imported: [], updates: [], commit() {} };
  let listId: string;
  try {
    listId = await createDefaultList();
  } catch (e) {
    console.error('Tasks sync: no se pudo acceder a la lista', e);
    return { ...result, errors: 1 };
  }

  let googleTasks: TaskItem[] = [];
  try {
    googleTasks = await listTasks(listId);
  } catch (e) {
    console.error('Tasks sync: no se pudieron listar tareas', e);
    return { ...result, errors: 1 };
  }

  const googleById = new Map(googleTasks.map(task => [task.id, task]));
  const googleByFp = new Map<string, TaskItem[]>();
  const ledger = googleSyncLedger('tasks');
  const matched = new Set<string>();
  const fields = (task: Pick<AppTaskLike,'title'|'notes'|'dueDate'|'status'>) =>
    [task.title, task.notes || '', dueDay(task.dueDate) || '', toGoogleStatus(task.status)];
  const fromGoogle = (task: TaskItem) => ({
    title: task.title, notes: task.notes || '', dueDate: fromGoogleDue(task.due),
    status: fromGoogleStatus(task.status), googleTaskId: task.id,
  });

  for (const task of googleTasks) {
    if (!task.title?.trim()) continue;
    const fp = taskFingerprint(fromGoogle(task));
    const bucket = googleByFp.get(fp);
    if (bucket) bucket.push(task);
    else googleByFp.set(fp, [task]);
  }

  const markSameFingerprintMatched = (task: Pick<AppTaskLike, 'title' | 'dueDate'>) => {
    const bucket = googleByFp.get(taskFingerprint(task));
    if (bucket) for (const dup of bucket) matched.add(dup.id);
  };

  const seenFingerprints = new Set<string>(appTasks.map(task => taskFingerprint(task)));
  // Una tarea de Google ya vinculada no puede quedarse también con otra del mismo título.
  const claimed = new Set(appTasks.map(task => task.googleTaskId).filter(Boolean));
  const dismissed = dismissedGoogleItems();

  for (const local of appTasks) {
    const localFp = taskFingerprint(local);
    const remote =
      (local.googleTaskId && googleById.get(local.googleTaskId)) ||
      googleByFp.get(localFp)?.find(task => !matched.has(task.id) && !claimed.has(task.id) && !dismissed.has(task.id));
    try {
      if (!remote) {
        if (local.googleTaskId) continue;
        const created = await createTask(listId, local.title, local.notes, toGoogleDue(local.dueDate), toGoogleStatus(local.status));
        result.newMappings.push({ appTaskId: local.id, googleTaskId: created.id });
        matched.add(created.id);
        markSameFingerprintMatched(local);
        ledger.remember(created.id, fields(local), fields(fromGoogle(created)));
        result.pushed++;
        continue;
      }
      matched.add(remote.id);
      markSameFingerprintMatched(local);
      if (local.googleTaskId !== remote.id) {
        result.newMappings.push({ appTaskId: local.id, googleTaskId: remote.id });
      }
      const next = fromGoogle(remote);
      markSameFingerprintMatched(next);
      if (!taskDirty(local, remote)) {
        ledger.remember(remote.id, fields(local), fields(next));
      } else if (ledger.settled(remote.id, fields(local), fields(next))) {
        continue;
      } else if (ledger.push(remote.id, fields(local), fields(next))) {
        const saved = await updateTaskItem(listId, remote.id, {
          title: local.title, notes: local.notes || '', due: toGoogleDue(local.dueDate) ?? null, status: toGoogleStatus(local.status),
        });
        ledger.remember(remote.id, fields(local), fields(fromGoogle(saved)));
        result.pushed++;
      } else {
        // Primera vez que se comparan: un campo vacío en Google no borra el de West.
        const changes = ledger.known(remote.id) ? next : { ...next, notes: next.notes || local.notes || '', dueDate: next.dueDate || local.dueDate };
        if (changes.dueDate === dueDay(local.dueDate)) changes.dueDate = local.dueDate;
        result.updates.push({ id: local.id, changes });
        ledger.remember(remote.id, fields(next), fields(next));
        result.updated++;
      }
    } catch { result.errors++; }
  }

  for (const remote of googleTasks) {
    if (matched.has(remote.id) || claimed.has(remote.id) || dismissed.has(remote.id) || !remote.title?.trim()) continue;
    const task = fromGoogle(remote);
    const fp = taskFingerprint(task);
    if (seenFingerprints.has(fp)) {
      matched.add(remote.id);
      continue;
    }
    seenFingerprints.add(fp);
    matched.add(remote.id);
    result.imported.push(task);
    ledger.remember(remote.id, fields(task), fields(task));
    result.created++;
  }
  result.commit = ledger.save;

  return result;
}

// ── Funciones heredadas (usadas por otros flujos de la app) ────────────────
export async function syncAppTasksToGoogle(
  appTasks: { id: string; title: string; description: string; status: 'pending' | 'in_progress' | 'completed'; dueDate?: string }[],
): Promise<{ synced: number }> {
  const listId = await createDefaultList();
  let synced = 0;
  for (const t of appTasks) {
    try {
      await createTask(listId, t.title, t.description, toGoogleDue(t.dueDate));
      synced++;
    } catch { /* skip */ }
  }
  return { synced };
}

export async function importGoogleTasks(): Promise<{
  imported: { title: string; description: string; dueDate?: string; status: 'pending' | 'completed' }[];
}> {
  const listId = await createDefaultList();
  const items = await listTasks(listId);
  const imported = items.map(t => ({
    title: t.title,
    description: t.notes || '',
    dueDate: fromGoogleDue(t.due),
    status: fromGoogleStatus(t.status),
  }));
  return { imported };
}
