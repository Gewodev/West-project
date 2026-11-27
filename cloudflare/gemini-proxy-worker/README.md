# Proxy de Claude Code (movido fuera del proyecto)

Este proxy **ya no vive en el repositorio**. Era un error de diseño: estar
dentro de `Owa_Studio` lo ataba a este proyecto y obligaba aerealizar la
configuración del cliente cada vez que se cambiaba de carpeta.

## Ubicación real

```
~/projects/claude-proxy-worker
```

Ahí vive el worker completo (`index.js`), su `wrangler.toml`, el `README.md`
con el contrato y el instalador `setup.ps1`.

## Qué hay que saber

- Se despliega en Cloudflare Workers con el nombre **`opencode-proxy`**:
  `https://opencode-proxy.maxcerronbarrial.workers.dev`
- El cliente se configura **por usuario**, en `~/.claude/settings.json`
  (bloque `env`), de modo que Claude Code usa el proxy **desde cualquier
  carpeta** y desde cualquier harness (Orca, Claude Code CLI, Codex...).
- Los secretos viven en Cloudflare (`PROXY_TOKEN`, `OPENROUTER_API_KEY`,
  `GEMINI_API_KEY`), nunca en este repositorio.
- El token que el cliente envía es propio del proxy (`PROXY_TOKEN`); el
  cliente **no** lleva claves de proveedor.

## Rotar credenciales

```powershell
powershell -ExecutionPolicy Bypass -File ~/projects/claude-proxy-worker/setup.ps1 -GeminiKey <key>
powershell -ExecutionPolicy Bypass -File ~/projects/claude-proxy-worker/setup.ps1 -OpenRouterKey <key>
```

El script es idempotente: hace backup de `~/.claude/settings.json`, publica
el secreto, redespliega, reescribe solo el bloque `env` del cliente (con
verificación y rollback) y prueba un chat real.

Este directorio conserva únicamente este README como puntero, para que nadie
busque el worker dentro del proyecto.
