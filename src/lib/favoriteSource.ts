export type FavoriteSource = 'west' | 'youtube';
const KEY = 'west_favorite_source_v1';

/** Which favorites are on screen: the ones saved in West or the YouTube Music likes. */
export const favoriteSource = {
    read: (): FavoriteSource => sessionStorage.getItem(KEY) === 'youtube' ? 'youtube' : 'west',
    write: (source: FavoriteSource) => { sessionStorage.setItem(KEY, source); },
};

/** Opens the Favoritas area for West favorites, or YouTube Music when requested. */
export function openFavorites(source: FavoriteSource) {
    favoriteSource.write(source);
    window.dispatchEvent(new CustomEvent('apheka:music-area', { detail: source === 'youtube' ? 'youtube' : 'favoritas' }));
}
