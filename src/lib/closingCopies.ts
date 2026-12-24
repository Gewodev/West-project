/**
 * Espera a que las copias de cierre queden escritas. Si una ya está a salvo, no
 * retiene la ventana más de `patience` por otra atascada (antivirus, disco lento).
 * Devuelve si alguna quedó guardada.
 */
export async function enoughCopies(writes: Promise<unknown>[], patience = 3000, limit = 15000): Promise<boolean> {
  let safe = false;
  let stop!: () => void;
  const stopped = new Promise<void>(done => { stop = done; });
  const last = setTimeout(stop, limit);
  let soon: ReturnType<typeof setTimeout> | undefined;
  const all = Promise.all(writes.map(write => write.then(() => {
    safe = true;
    soon ??= setTimeout(stop, patience);
  }, () => {})));
  await Promise.race([all, stopped]);
  clearTimeout(last);
  clearTimeout(soon);
  return safe;
}
