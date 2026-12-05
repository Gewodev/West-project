const assert = require('node:assert/strict');
const { chromium } = require(process.env.WEST_PLAYWRIGHT_PATH || 'playwright');
const base = process.env.WEST_QA_URL || 'http://127.0.0.1:1451';

async function openLibrary(page) {
    await page.evaluate(async () => {
      const { default: refresh } = await import('/@react-refresh');
      refresh.injectIntoGlobalHook(window);
      window.$RefreshReg$ = () => {};
      window.$RefreshSig$ = () => type => type;
      window.__vite_plugin_react_preamble_installed__ = true;
      window.catalogRequests = [];
      const { default: React } = await import('/node_modules/.vite/deps/react.js');
      const { default: ReactDOM } = await import('/node_modules/.vite/deps/react-dom_client.js');
      const { AppProvider, useAppSnapshot } = await import('/src/store/AppContext.tsx');
      const { default: Discover } = await import('/src/components/music/MusicDiscover.tsx');
      const { default: Artists } = await import('/src/components/music/MusicArtists.tsx');
      const root = ReactDOM.createRoot(document.querySelector('#root'));
      function Fixture({view}) {
        window.snapshot = useAppSnapshot();
        return React.createElement(view);
      }
      const mount = view => root.render(React.createElement(AppProvider,null,React.createElement(Fixture,{view})));
      mount(Discover);
      window.openArtists = () => mount(Artists);
    });
}

async function run() {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => { errors.push(error.message); console.error(error.message); });
    await page.route(base + '/qa-artist-catalog', request => request.fulfill({ body: '<main id="root"></main>', contentType: 'text/html' }));
    await page.route('**/node_modules/.vite/deps/youtubei__js_web__bundle.js*', route => route.fulfill({
      contentType: 'application/javascript',
      body: `
        export const Log = { setLevel(){}, Level:{ERROR:1} };
        export const YTNodes = {MusicShelf:'shelf'};
        const entity = {kind:'artist',id:'UCArcticFixture',name:'Arctic Monkeys',artist:'',cover:''};
        const song = index => ({
          item_type:'song', id:String(index).padStart(11,'0'), title:'Tema '+index,
          artists:[{name:entity.name,channel_id:entity.id}], duration:{seconds:180},
          views:(900-index)+' views', thumbnails:[{url:'https://is1-ssl.mzstatic.com/image.jpg',width:600,height:600}],
        });
        const rows = (from,to) => Array.from({length:to-from},(_,i)=>song(from+i));
        const playlist = {
          contents:rows(0,15),has_continuation:true,
          async getContinuation(){window.catalogRequests.push('lista');return {contents:rows(20,40)};}
        };
        const search = {
          contents:rows(10,20),has_continuation:true,
          async getContinuation(){
            window.catalogRequests.push('búsqueda');
            return {contents:[...rows(35,61),{...song(200),title:'Homónimo',artists:[{name:entity.name,channel_id:'UCHomonym'}]}]};
          }
        };
        export const Innertube = {async create(){return {
          actions:{async execute(){return {contents:rows(0,4),contents_memo:{getType(type){
            return type==='shelf'?[{endpoint:{payload:{browseId:'VLArcticFixture'}}}]:[];
          }}};}},
          music:{async getPlaylist(){return playlist;},async search(){return search;}}
        };}};
      `,
    }));
    await page.route('https://itunes.apple.com/**', route => route.fulfill({ json: { results: [] } }));
    await page.route('https://is1-ssl.mzstatic.com/**', route => route.fulfill({ status: 404, body: '' }));
    await page.route('**/src/lib/combinedMusic.ts*', route => route.fulfill({
      contentType: 'application/javascript',
      body: `
        const artist = {kind:'artist',id:'UCArcticFixture',name:'Arctic Monkeys',artist:'',cover:''};
        export function mergeMusic(songs){return songs;}
        export function representativeMusicSearch(songs){return songs;}
        export async function discoverMusic(query,mode){
          return {songs:[],albums:[],artists:mode==='artist'?[artist]:[],items:[],correction:query?'arctic monkeys':undefined};
        }
      `,
    }));
    await page.goto(base + '/qa-artist-catalog');
    const result = await page.evaluate(async () => {
      const catalog = await import('/src/lib/artistCatalog.ts');
      const order = catalog.orderArtistSongs || catalog.featuredArtistSongs;
      const artist = { id: 'UCArtistTarget', name: 'Artista de prueba' };
      const song = { id: 'abcdefghijk', title: 'Una canción', artist: artist.name, duration: 180, artistIds: [artist.id], playCount: 25 };
      const originals = Array.from({ length: 61 }, (_, index) => ({ ...song, id: 'song-'+index, title: 'Tema '+index, playCount: 700-index }));
      const tracks = order([...originals.reverse(), { ...originals.at(-1), id: 'duplicate', title: 'Tema 0 (Video oficial)', playCount: 600 }]);
      return {
        total: tracks.length,
        first: tracks[0]?.id,
        lowCountAccepted: catalog.artistSongMatches(song, artist),
        matchingNameWrongId: catalog.artistSongMatches({ ...song, artistIds: ['UCHomonym'] }, artist, new Set(['una cancion'])),
        collaborator: catalog.artistSongMatches({ ...song, artist: 'Otra persona, '+artist.name, artistIds: ['UCOther',artist.id] }, artist),
      };
    });
    assert.deepEqual(result, { total: 61, first: 'song-0', lowCountAccepted: true, matchingNameWrongId: false, collaborator: true });
    await openLibrary(page);
    await page.getByRole('button', { name: 'Artistas', exact: true }).click();
    const searchBox = page.getByRole('textbox', { name: 'Buscar en el catálogo musical' });
    await searchBox.fill('artic mokeys');
    await searchBox.press('Enter');
    await page.getByRole('button', { name: 'Arctic Monkeys Artista' }).click();
    const all = [];
    for (let index = 0; index <= 60; index += 10) {
      await page.getByRole('button', { name: 'Reproducir Tema '+index, exact: true }).waitFor();
      all.push(...await page.locator('.catalog-song h3').allTextContents());
      if (index < 60) await page.getByRole('button', { name: 'Más canciones de Descubrir' }).click();
    }
    assert.equal(all.length, 61);
    assert.equal(new Set(all).size, 61);
    assert.equal(await page.getByRole('button', { name: 'Más canciones de Descubrir' }).isDisabled(), true);
    assert.deepEqual(await page.evaluate(() => window.catalogRequests), ['lista', 'búsqueda']);
    await page.getByRole('button', { name: 'Volver a artistas de Descubrir' }).click();
    await page.getByRole('button', { name: 'Arctic Monkeys Artista' }).waitFor();
    assert.equal(await page.getByRole('button', { name: /Buscar «/ }).count(), 0);
    await page.getByRole('button', { name: 'Arctic Monkeys Artista' }).click();
    await page.getByRole('button', { name: 'Guardar artista', exact: true }).click();
    await page.getByRole('dialog', { name: 'Guardar artista' }).getByRole('button', { name: 'Guardar artista', exact: true }).click();
    await page.waitForFunction(() => window.snapshot().artists.some(artist => artist.catalogTrackIds?.length === 61));
    assert.equal(await page.evaluate(() => window.snapshot().tracks.filter(track => track.librarySaved === false).length), 61);
    await page.evaluate(() => window.openArtists());
    await page.getByRole('button', { name: /Arctic Monkeys.*61 canciones/ }).click();
    await page.getByRole('button', { name: 'Página siguiente del artista' }).click();
    await page.getByText('Tema 60', { exact: true }).waitFor();
    assert.equal(await page.locator('.artist-track-identity strong').count(), 29);
    await page.evaluate(() => {
      const app = window.snapshot();
      const track = app.tracks[0];
      void app.updateTrack(track.id, {librarySaved:true,isFavorite:true},true);
      app.addPlaylist('Lista de prueba', [track.id]);
    });
    await page.waitForFunction(() => window.snapshot().playlists.some(list => list.name === 'Lista de prueba'));
    await page.evaluate(() => {
      const app = window.snapshot();
      localStorage.setItem('owa_studio_data_backup', JSON.stringify({artists:app.artists,playlists:app.playlists}));
    });
    await page.getByRole('button', { name: 'Quitar artista', exact: true }).click();
    let removeDialog = page.getByRole('dialog', { name: 'Quitar artista' });
    await removeDialog.getByRole('button', { name: 'Cancelar' }).click();
    assert.equal(await page.evaluate(() => window.snapshot().artists.length), 1);
    await page.reload();
    await openLibrary(page);
    await page.waitForFunction(() => window.snapshot?.().hydrated);
    await page.evaluate(() => window.openArtists());
    await page.getByRole('button', { name: /Arctic Monkeys.*61 canciones/ }).click();
    await page.getByRole('button', { name: 'Quitar artista', exact: true }).click();
    removeDialog = page.getByRole('dialog', { name: 'Quitar artista' });
    await removeDialog.getByRole('button', { name: 'Quitar artista' }).click();
    await page.reload();
    await openLibrary(page);
    await page.waitForFunction(() => window.snapshot?.().hydrated);
    assert.equal(await page.evaluate(() => window.snapshot().artists.length), 0, 'A deleted artist must not return from an older copy');
    assert.equal(await page.evaluate(() => window.snapshot().playlists.some(list => list.name === 'Lista de prueba')), true);
    assert.equal(await page.evaluate(() => window.snapshot().tracks.some(track => track.librarySaved && track.isFavorite)), true);
    assert.deepEqual(errors, []);
    console.log('PASS 61 canciones, guardado, paginación y eliminación persistente.');
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
