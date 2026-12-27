import MusicLibrary from './MusicLibrary';

/** West local favorites only. YouTube Music likes stay inside the YouTube Music tab. */
export default function MusicFavorites({ workspaceId }: { workspaceId: string }) {
    return <div className="msc-favorites">
        <MusicLibrary key="favoritas" workspaceId={workspaceId} favoritesOnly/>
    </div>;
}
