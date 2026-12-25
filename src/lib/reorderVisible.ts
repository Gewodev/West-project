/** Reorders only the items being shown; the hidden ones keep their place. */
export function reorderVisible<T extends { id: string }>(list: readonly T[], visibleOrder: readonly string[]): T[] {
  const byId = new Map(list.map(item => [item.id, item]));
  const queue = visibleOrder.filter(id => byId.has(id));
  const shown = new Set(queue);
  let next = 0;
  return list.map(item => (shown.has(item.id) ? byId.get(queue[next++])! : item));
}
