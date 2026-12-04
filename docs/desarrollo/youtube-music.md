# YouTube Music en West

## Qué aporta la referencia

Revisión de Glassy Music en el commit [`aa1bff1`](https://github.com/NanKillBro/glassy-music-nankill/tree/aa1bff1adb1fc6b04ee96744a74199ccec3a10cb), versión 4.3.0.

| Área de Glassy | Cómo funciona | Aplicación en West |
| --- | --- | --- |
| Escritorio y sesión | Electron abre el sitio de YouTube Music en su ventana. La sesión, la biblioteca, las recomendaciones y la navegación son las del sitio. | Tauri conserva las vistas de West y autoriza una cuenta en el navegador del usuario. YouTube Data API atiende las consultas compatibles. |
| Explore y biblioteca | La web de YouTube Music muestra sus propias colecciones. Los plugins se enganchan a la navegación del sitio. | Descubrir ofrece búsquedas y popularidad de música. Listas tiene paginación. Favoritas y Mis canciones muestran los vídeos con «Me gusta». Artistas agrupa los canales que publicaron esos vídeos. |
| Vídeo | `video-toggle` controla el vídeo de la página y su posición mediante el DOM de YouTube Music. | El reproductor oficial se muestra al elegir un resultado compatible. West aplica el color fuera del cuadro de vídeo y ofrece abrir la canción en YouTube Music. |
| Letras | `better-lyrics` y `synced-lyrics` consultan fuentes independientes. La calidad del resaltado depende de que existan marcas de tiempo. | West mantiene sus proveedores y ajustes por canción. Una línea corta termina de iluminarse antes de una pausa instrumental; las marcas explícitas tienen prioridad. |
| Temas y rendimiento | Los plugins cambian el DOM o aplican efectos de shaders. La compilación y distribución están a cargo de Electron Builder. | West usa CSS para el ambiente, carga la integración al seleccionarla y cierra el vídeo al ocultarlo. Inicio, el reproductor local y el instalador conservan su arquitectura Tauri. |

Glassy se distribuye bajo GPL-3.0. La integración de West se ha implementado con código, estilos e iconos de West. La API pública de YouTube sirve para listas accesibles, «Me gusta», búsqueda y reproducción embebida. No expone el historial interno de YouTube Music, su biblioteca completa, sus recomendaciones personales ni sus letras sincronizadas. [Referencia de YouTube Data API](https://developers.google.com/youtube/v3/docs), [políticas del reproductor](https://developers.google.com/youtube/terms/developer-policies).

## Proyecto y credenciales

**West-app** está activo en Supabase, en São Paulo, con ID `nnvicndxxxeusekmavxd`. La migración de `west_music_preferences` permite leer y modificar el filtro de música solo al dueño de la fila. Las solicitudes de YouTube salen del puente nativo y la sesión se cifra con DPAPI en Windows. El secreto de Google pertenece al proveedor de Auth en Supabase.

**West-TOP** (`west-top`) tiene habilitadas las API de Calendar, Tasks, Classroom, Drive y YouTube Data v3. El cliente web **West · Supabase** usa `https://nnvicndxxxeusekmavxd.supabase.co/auth/v1/callback`. Supabase autoriza el retorno de Windows en `http://127.0.0.1:47183/west-auth` y conserva el secreto en su proveedor de Google. La audiencia de Google permanece en pruebas.

**Perfil y Cuenta → Conectar con Google** vincula Calendar, Tasks, Classroom y Drive. **Autorizar YouTube Music**, disponible en Perfil y en Música, concede el acceso musical para la misma cuenta de West. Google rechaza la combinación de `drive.file` y `youtube.readonly` en un mismo consentimiento. West solicita cada conjunto por separado y conserva ambos en la misma sesión cifrada. Drive alcanza archivos que West crea o que se le autorizan. Classroom incorpora cursos, temas y enlaces a materiales en modo lectura. Cuando caduca un permiso, la interfaz permite autorizarlo otra vez.

Las métricas requieren aceptación y el panel privado consulta totales por día. Los reportes autenticados conservan nombre y correo, y son visibles solo para la cuenta administradora verificada. El respaldo de cuenta incluye el espacio de trabajo y metadatos de música en línea. Los archivos locales hacen parte del respaldo manual que corresponda al espacio que los creó.

Para empaquetar la edición privada en PowerShell, ejecuta `$env:VITE_WEST_OWNER_BUILD='1'; pnpm run tauri build --config src-tauri/tauri.owner.conf.json --bundles nsis`. Su perfil `com.west.owner` tiene almacenamiento independiente y no recibe actualizaciones públicas. El instalador se entrega por separado del release de GitHub.

Para activar el ingreso con códigos de correo, West-app requiere un SMTP configurado y una plantilla con `{{ .Token }}`. La distribución a usuarios fuera de la audiencia de pruebas requiere completar la verificación pública de Google. [Google en Supabase](https://supabase.com/docs/guides/auth/social-sign-in/auth-google), [Redirecciones](https://supabase.com/docs/guides/auth/redirect-urls), [Códigos por correo](https://supabase.com/docs/guides/auth/auth-email-passwordless#with-otp).
