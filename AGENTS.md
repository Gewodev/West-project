# West: guía para agentes

Lee solo esta página para empezar. Responde a Gus en español.

## Qué es
App de estudio para Windows: React 19 + TypeScript + Vite, Tauri 2 (Rust), pnpm 11.2.2.
Versión publicada: 6.56.0 (etiqueta `v6.56.0`). Nombres antiguos: OWA, APHEKA, POHU.

## Gastar pocos tokens
- No leas `docs/historial/AGENTS-historial.md` entero (456 KB): busca en él con `rg <tema>`.
- Archivos enormes, ábrelos por tramos tras buscar: `src/store/AppContext.tsx`, y en `src/components/views/`
  `Cursos.tsx`, `Notas.tsx`, `ExcalidrawBoard.tsx`, `Ajustes.tsx`, `Inicio.tsx`.
- No abras `docs/*.png` ni los `docs/APHEKA-*` (historia antigua).

## Dónde está cada cosa
- Estado, guardado, audio y sincronización con Google: `src/store/AppContext.tsx`.
- Música: `src/components/music/`, `src/lib/music*.ts`, `src/lib/lyrics.ts`, `src-tauri/src/youtube_stream.rs`, `spotify_account.rs`.
- Planificador: `src/lib/plannerStore.ts`. Grabadora y voz: `src/components/recorder/`, `src-tauri/src/local_asr.rs`, `class_asr/`, `west_ai.rs`.
- Comandos Rust: lista `generate_handler` en `src-tauri/src/main.rs`.
- Interfaz: reglas en `docs/WEST-UI.md`, estilos en `src/west-ui.css`, piezas en `src/components/ui/kit/`.
- Una opción nueva de Ajustes va en `src/components/settings/options.ts`.
- Una vista diferida nueva usa `lazyView` (`src/lib/lazyView.tsx`) y se añade a `PRELOAD` en `src/App.tsx`.
- Datos: localStorage, IndexedDB, JSON en AppData y Supabase (`supabase/`).
- `extension/` es una extensión de Chrome aparte. Charvis está apagado (`charvisAvailability.ts`).

## Comandos
- Instalar: `pnpm install --frozen-lockfile`
- Comprobar y compilar la web: `pnpm run build`
- App de escritorio: `pnpm tauri dev`
- Rust: `cargo test --manifest-path src-tauri/Cargo.toml`
- Pruebas de interfaz: `scripts/test-west-*.cjs` (usan Edge y la variable `WEST_QA_URL`).

## Carpeta nueva (por ejemplo, un espacio de Orca)
Git no trae `node_modules`, `.env`, `src-tauri/bin/` (yt-dlp y ffmpeg), los modelos de `src-tauri/resources/asr/`
ni `.west-signing/`. Para compilar la web basta instalar. Para la app de escritorio, copia `.env`,
`src-tauri/bin/` y `src-tauri/resources/asr/` desde `D:\VIBE\Owa_Studio`.

## No hagas
- No renombres las claves guardadas `owa_*`, `apheka_*`, `west_*` ni el id `com.west.studio`: se pierden datos.
- No ejecutes `pnpm run release` ni `scripts/release.mjs`: hace `git add -A`, etiqueta y sube.
- No subas las ramas locales `release/*`: tienen historia privada.
- El repositorio es público: nada de claves, contraseñas ni datos personales en el código o en las notas.
- No publiques una versión ni toques Supabase sin que Gus lo pida.

## Publicar (solo si Gus lo pide)
En `D:\VIBE\Owa_Studio`, con `scripts/publish-release.ps1` (lee la clave de `.west-signing/`). Detalle en `docs/WEST-updater.md`.

## Pendiente (25 dic 2026)
1. Probar el botón **Actualizar** en la segunda laptop.
2. Revisar a mano las pantallas en Windows: micrófono, descargas y sincronización con Google sin probar.
3. Cambiar la contraseña de firma del actualizador (la hace Gus).
4. Gus dará los detalles a pulir; no empieces cambios sin ellos.

Sin urgencia: varias secciones de Ajustes siguen en `src/components/settings/legacy/Legacy.tsx`;
Notas y Pizarra solo tienen un pulido pequeño; `ffmpeg.exe` es probablemente lo que más pesa del instalador.

## Al terminar un trabajo
Añade como máximo cinco líneas al principio de `docs/historial/AGENTS-historial.md`. No hagas crecer esta página.
