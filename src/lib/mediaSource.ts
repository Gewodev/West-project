export function mediaLink(value:string):URL|null{
 const text = value.trim();
 const spotifyUri = /^spotify:(track|album|playlist):([A-Za-z0-9]{22})$/i.exec(text);
 const host = /^(?:https?:\/\/)?(?:((?:www\.|music\.|m\.)?youtube\.com|youtu\.be|open\.spotify\.com|spotify\.link|(?:www\.)?deezer\.com))\//i;
 if (!spotifyUri && !host.test(text)) return null;
 const url = new URL(spotifyUri ? `https://open.spotify.com/${spotifyUri[1].toLowerCase()}/${spotifyUri[2]}` : /^https?:\/\//i.test(text) ? text : 'https://' + text);
 if (url.protocol !== 'https:' || url.username || url.password || url.port) throw Error('Usa un enlace HTTPS oficial sin credenciales.');
 return url;
}
export const youtubeLink=(value:string)=>{try{return ['youtube.com','www.youtube.com','music.youtube.com','m.youtube.com','youtu.be'].includes(new URL(value).hostname);}catch{return false;}};
export const spotifyTrackLink = (value: string) => /^https:\/\/open\.spotify\.com\/track\/[A-Za-z0-9]{22}$/.test(value);
