const assert = require('node:assert/strict');
const { chromium } = require(process.env.WEST_PLAYWRIGHT_PATH || 'playwright');
const base = process.env.WEST_QA_URL || 'http://127.0.0.1:1451';

async function main() {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 780 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route(base + '/qa-spotify', route => route.fulfill({ contentType: 'text/html', body: '<main id="root"></main>' }));
    await page.route('**/src/lib/youtubeMusic.ts*', async route => {
      if (route.request().url().includes('original=1')) return route.continue();
      return route.fulfill({ contentType: 'application/javascript', body: `
        export * from '/src/lib/youtubeMusic.ts?original=1';
        export async function searchMusicCatalog(query) {
          if (query.startsWith('Pista pendiente')) throw Error('Catálogo temporalmente inaccesible');
          if (query.startsWith('Última pista')) return { songs: [{id:'abcdefghijk',title:'Última pista',artist:'Rick Astley',duration:214}],artists:[],albums:[] };
          return { songs: [{id:'dQw4w9WgXcQ',title:'Never Gonna Give You Up',artist:'Rick Astley',duration:214,cover:'/qa-spotify-cover.svg',provider:'youtube'}],artists:[],albums:[] };
        }
      ` });
    });
    await page.route('https://i.scdn.co/image/qa-spotify-cover', route => route.fulfill({
      contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="#26374b"/></svg>',
    }));
    await page.goto(base + '/qa-spotify');
    const searchAudit = await page.evaluate(async () => {
      const { default: refresh } = await import('/@react-refresh');
      refresh.injectIntoGlobalHook(window);
      window.$RefreshReg$ = () => {};
      window.$RefreshSig$ = () => type => type;
      window.__vite_plugin_react_preamble_installed__ = true;
      const { default: React } = await import('/node_modules/.vite/deps/react.js');
      const { default: ReactDOM } = await import('/node_modules/.vite/deps/react-dom_client.js');
      const { AppProvider, useAppSnapshot } = await import('/src/store/AppContext.tsx');
      const { default: Musica } = await import('/src/components/views/Musica.tsx');
      const { curateSongs } = await import('/src/lib/musicSearch.ts');
      const { normalizeMusicNodes } = await import('/src/lib/youtubeMusic.ts?original=1');
      const { mediaLink } = await import('/src/lib/mediaSource.ts');
      const { parseSpotifyLink } = await import('/src/lib/spotifyLinksStore.ts');
      const canonical = 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC';
      const spotify = { id: 'spotify:4uLU6hMCjMI75M1A2tKUQC', title: 'Never Gonna Give You Up', channel: 'Rick Astley',
        duration: 213.573, thumbnail: 'https://i.scdn.co/image/qa-spotify-cover', webpage_url: canonical, popularity: 91 };
      const entries = Array.from({length:1002}, (_, index) => {
        const id = String(index).padStart(22, '0');
        return {...spotify,id:'spotify:'+id,title:index===0?'Pista pendiente':index===1001?'Última pista':`Pista ${index+1}`,
          webpage_url:'https://open.spotify.com/track/'+id};
      });
      const cover = '/qa-spotify-cover.svg';
      const name = 'Never Gonna Give You Up', artist = 'Rick Astley';
      const rows = curateSongs([
        { id: 'episode', title: name + ' Episodio 3 Netflix', artist, duration: 360, cover, playCount: 999999 },
        { id: 'less', title: name, artist, duration: 215, cover, playCount: 3 },
        { id: 'official', title: name, artist, duration: 213, cover, playCount: 600 },
      ], name);
      const nodes = normalizeMusicNodes([
        { id:'abcdefghijk',item_type:'song',title:'Programa Episodio 1',artists:[{name:artist}],duration:{seconds:500} },
        { id:'ABCDEFGHIJK',item_type:'non_music_track',title:name,artists:[{name:artist}],duration:{seconds:214} },
        { id:'dQw4w9WgXcQ',item_type:'video',title:name,artists:[{name:artist}],duration:{seconds:214},
          flex_columns:[{title:{runs:[{endpoint:{payload:{watchEndpointMusicSupportedConfigs:{watchEndpointMusicConfig:{musicVideoType:'MUSIC_VIDEO_TYPE_OMV'}}}}}]}}] },
      ]);
      localStorage.setItem('owa_studio_data', JSON.stringify({
        _savedAt: Date.now(), settings: { notifications: false, musicOffline: true },
        playlists: [{ id: 'qa-list', name: 'Favoritas de prueba', trackIds: [], createdAt: Date.now() }],
      }));
      window.calls = [];
      sessionStorage.setItem('apheka_music_studio_default', JSON.stringify('spotify'));
      const h=React.createElement;
      function Fixture() { window.snapshot=useAppSnapshot(); return h(Musica); }
      ReactDOM.createRoot(document.querySelector('#root')).render(h(AppProvider,null,h(Fixture)));
      window.enableNative = () => {
        window.isTauri = true;
        window.__TAURI_INTERNALS__ = {
          metadata: { currentWindow: {label:'main'}, currentWebview: {label:'main'} },
          invoke: async (cmd,args) => {
            window.calls.push({cmd,args});
            if (cmd === 'read_external_playlist') return args.url.includes('/playlist/')
              ? {entries,id:'qa-spotify-list',kind:'playlist',title:'Colección extensa',playlist_count:1002,diagnostics:{pages:21,provider:'Spotify · lista'}}
              : spotify;
            if (cmd === 'search_spotify_tracks') return [{...spotify,title:name+' Episodio 1 Netflix',popularity:100},spotify];
            return null;
          },
        };
      };
      return { curated: rows.map(row=>row.id), provider: nodes.songs.map(row=>row.id),
        uri: mediaLink('spotify:track:4uLU6hMCjMI75M1A2tKUQC').href, canonical,
        playlist: mediaLink('spotify:playlist:37i9dQZF1DXcBWIGoYBM5M').href,
        spoofed: parseSpotifyLink('https://open.spotify.com.example.test/track/4uLU6hMCjMI75M1A2tKUQC') };
    });
    assert.deepEqual(searchAudit.curated, ['official']);
    assert.deepEqual(searchAudit.provider, ['dQw4w9WgXcQ']);
    assert.equal(searchAudit.uri, searchAudit.canonical);
    assert.equal(searchAudit.playlist, 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M');
    assert.equal(searchAudit.spoofed, null);
    await page.waitForFunction(() => window.snapshot?.().hydrated);
    await page.evaluate(() => window.enableNative());
    assert.equal(await page.getByRole('navigation',{name:'Apartados de música'}).getByRole('button',{name:'Spotify',exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Descargas de música'}).getAttribute('aria-pressed'),'true');
    const query = page.getByRole('textbox', {name:'Buscar canción o pegar enlace'});
    await query.fill(searchAudit.canonical + '?si=fixture');
    await page.getByRole('button', {name:'Analizar enlace',exact:true}).click();
    await page.getByText('Rick Astley', {exact:false}).first().waitFor();
    await page.waitForFunction(() => document.querySelector('.music-import-song-art img')?.naturalWidth > 0);
    await page.getByRole('button',{name:'Guardar en biblioteca',exact:true}).click();
    await page.waitForFunction(() => window.snapshot().tracks.some(track => track.coverUrl?.includes('qa-spotify-cover') && track.librarySaved));
    await page.evaluate(async () => {
      const article = window.snapshot().tracks.find(track => track.librarySaved);
      await window.snapshot().updateTrack(article.id, { genre: 'QA', coverUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg' }, true);
    });
    await page.waitForFunction(() => window.snapshot().tracks.some(track => track.genre === 'QA'));
    const maintained = await page.evaluate(() => window.snapshot().tracks.find(track => track.genre === 'QA').coverUrl);
    assert.equal(maintained, 'https://i.scdn.co/image/qa-spotify-cover', 'Descubrir y las consultas automáticas conservan la portada de Spotify');
    await page.evaluate(async () => {
      const track = window.snapshot().tracks.find(track => track.genre === 'QA');
      await window.snapshot().updateTrack(track.id, {coverSource:'manual',coverUrl:'https://covers.example.test/manual.png'},true);
      await window.snapshot().updateTrack(track.id, {genre:'QA manual',coverUrl:'https://i.scdn.co/image/qa-spotify-cover',coverSource:'spotify'},true);
    });
    await page.waitForFunction(() => window.snapshot().tracks.some(track => track.genre === 'QA manual'));
    assert.equal(await page.evaluate(() => window.snapshot().tracks.find(track => track.genre === 'QA manual').coverUrl), 'https://covers.example.test/manual.png');
    await page.getByRole('button',{name:'Lista de destino',exact:true}).click();
    await page.getByRole('option',{name:'Favoritas de prueba',exact:true}).click();
    await page.getByRole('button',{name:'Añadir a lista',exact:true}).click();
    await page.waitForFunction(() => window.snapshot().playlists[0]?.trackIds.length === 1);
    await page.getByRole('button',{name:'Descargar',exact:true}).click();
    await page.waitForFunction(() => window.snapshot().downloadQueue.length > 0);
    const queued = await page.evaluate(() => window.snapshot().downloadQueue);
    assert.equal(queued[0].url, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    assert.equal(queued[0].thumbnail, 'https://i.scdn.co/image/qa-spotify-cover');
    await page.getByRole('button',{name:'Catálogo de búsqueda'}).click();
    await page.getByRole('option',{name:'Spotify',exact:true}).click();
    await query.fill('Never Gonna Give You Up');
    await page.getByRole('button',{name:'Buscar en Spotify',exact:true}).click();
    await page.waitForFunction(() => window.calls.some(call => call.cmd.includes('opener') && JSON.stringify(call.args).includes('open.spotify.com/search/Never')));
    await page.getByText('Acceso a listas de Spotify',{exact:true}).click();
    await page.getByLabel('Token de acceso de Spotify').fill('qa-session-token');
    await page.getByRole('button',{name:'Buscar',exact:true}).click();
    await page.getByText('Never Gonna Give You Up',{exact:true}).first().waitFor();
    assert.equal(await page.getByText(/Episodio 1 Netflix/).count(),0);
    assert.equal(await page.evaluate(() => Object.values(localStorage).some(value=>value.includes('qa-session-token'))),false);
    await page.getByRole('button',{name:'Catálogo de búsqueda'}).click();
    await page.getByRole('option',{name:'Catálogo general',exact:true}).click();
    await query.fill(searchAudit.playlist);
    await page.getByRole('button',{name:'Analizar enlace',exact:true}).click();
    await page.getByText('1002 de 1002 seleccionadas',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Deseleccionar todo',exact:true}).click();
    await page.getByRole('checkbox',{name:/Pista pendiente/}).check();
    const next = page.getByRole('navigation',{name:'Páginas de la lista a importar'}).getByRole('button',{name:'Siguiente'});
    for(let i=0;i<20;i++) await next.click();
    await page.getByRole('checkbox',{name:/Última pista/}).check();
    await page.getByRole('button',{name:'Descargar (2)',exact:true}).click();
    await page.getByRole('alert').filter({hasText:'1 canción quedó pendiente'}).waitFor();
    await page.getByText('1 de 1002 seleccionadas',{exact:true}).waitFor();
    assert.equal(await page.evaluate(() => window.snapshot().downloadQueue.some(job=>job.url==='https://www.youtube.com/watch?v=abcdefghijk' && job.subfolder==='Colección extensa')),true);
    await page.evaluate(() => {
      for(let index=0;index<53;index++) window.snapshot().addToDownloadQueue({title:`Descarga QA ${index}`,url:`https://example.test/${index}`,type:'video',totalItems:1});
    });
    const downloads = page.getByRole('navigation',{name:'Páginas de descargas'});
    await downloads.getByText('1–50 de 55',{exact:true}).waitFor();
    assert.equal(await page.locator('.download-job-list article').count(),50);
    await downloads.getByRole('button',{name:'Siguiente'}).click();
    await downloads.getByText('51–55 de 55',{exact:true}).waitFor();
    assert.equal(await page.locator('.download-job-list article').count(),5);
    assert.deepEqual(errors,[]);
    console.log('PASS downloads-only Spotify, covers, search, 1,002-track selection, and recovery after a failed item.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode=1; });
