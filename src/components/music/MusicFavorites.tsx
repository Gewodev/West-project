import { lazy, Suspense, useEffect, useState } from 'react';
import { favoriteSource, type FavoriteSource } from '../../lib/favoriteSource';
import { useWestAccount } from '../../lib/westAccount';
import MusicLibrary from './MusicLibrary';

const YouTubeCollectionPanel = lazy(() => import('./YouTubeCollectionPanel'));

/** West favorites and the YouTube Music likes, side by side. */
export default function MusicFavorites({ workspaceId, onSettings }: { workspaceId: string; onSettings: () => void }) {
    const account = useWestAccount();
    const linked = !!(account.youtubeLinked || account.youtubeReady);
    const [source, setSource] = useState<FavoriteSource>(favoriteSource.read);
    useEffect(() => favoriteSource.write(source), [source]);
    const shown: FavoriteSource = linked ? source : 'west';
    return <div className="msc-favorites">
        {linked && <div className="workspace-segmented msc-source" role="group" aria-label="Origen de las favoritas">
            <button type="button" aria-pressed={shown === 'west'} onClick={() => setSource('west')}>En West</button>
            <button type="button" aria-pressed={shown === 'youtube'} onClick={() => setSource('youtube')}>Me gusta de YouTube Music</button>
        </div>}
        {shown === 'west'
            ? <MusicLibrary key="favoritas" workspaceId={workspaceId} favoritesOnly/>
            : <Suspense fallback={<p role="status" className="music-service-message">Abriendo tus Me gusta…</p>}><YouTubeCollectionPanel view="favorites" locked onSettings={onSettings}/></Suspense>}
    </div>;
}
