# Entorno de desarrollo

La aplicación de escritorio se desarrolla en Windows x64 con WebView2, Node.js 22.13 o posterior, pnpm 11.2.2, Rust estable para MSVC y Visual Studio Build Tools con C++.

```powershell
git clone https://github.com/Gewodev/West-project.git
cd West-project
pnpm install --frozen-lockfile
pnpm run dev
```

`pnpm run build` comprueba los tipos y genera el frontend de producción. Para comprobar las funciones nativas, prepara los binarios de FFmpeg y yt-dlp según [el workflow de publicación](../../.github/workflows/release.yml) y ejecuta `pnpm exec tauri dev`.

| Directorio | Responsabilidad |
| --- | --- |
| `src/components/views` | Inicio, Estudio, Pizarra y demás vistas del espacio de trabajo. |
| `src/components/music` | Biblioteca, listas, letras y controles del reproductor. |
| `src/store` y `src/lib` | Estado, persistencia y lógica compartida. |
| `src-tauri` | Backend nativo, capacidades de escritorio y empaquetado. |
| `scripts` | Compilación, publicación y comprobaciones reproducibles. |
| `docs` | Guías, historial y resultados de verificación. |

El instalador de producción se compila con `pnpm exec tauri build --config src-tauri/tauri.prod.conf.json --bundles nsis`. El canal de actualización requiere un instalador firmado y un `latest.json` que apunte al archivo de esa versión.
