/** "youtube.com/watch" or "www.sitio.pe" typed by hand becomes a real web address; paths and other schemes stay. */
export function asWebLink(value: string): string {
  const text = value.trim();
  const bare = /^(www\.[^\s]+|[\w-]+(\.[\w-]+)*\.(com|org|net|edu|gob|io|pe|es|co|app|dev|ai|info|me|tv|gl|be|ly)(\/\S*)?)$/i;
  return bare.test(text) ? `https://${text}` : text;
}
