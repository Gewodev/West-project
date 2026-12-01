/** The native default is the source of truth for redirected Windows Downloads folders. */
export function musicDownloadPath(saved: string, nativeDefault: string): string {
  if (!saved) return nativeDefault;
  const normalize = (path: string) => path.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const current = normalize(nativeDefault);
  const legacy = normalize(saved);
  const root = current.endsWith('/west music') ? current.slice(0, -'/west music'.length) : null;
  return root !== null && ['owa music', 'apheka music', 'pohu music'].some(name => legacy === `${root}/${name}`)
    ? nativeDefault
    : saved;
}
