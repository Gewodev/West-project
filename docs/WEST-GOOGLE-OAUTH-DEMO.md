# Verificación de Google OAuth (`west-top`) — Guía completa de envío y grabación

URL directa de envío en Google Cloud Console:
`https://console.cloud.google.com/auth/verification/submit?project=west-top`

---

## 1. Campos listos para copiar en Branding y App Info

| Campo en Google Cloud Console | Valor exacto recomendado |
| --- | --- |
| **App name** | `West` |
| **User support email** | `maxcerronbarrial@gmail.com` |
| **Developer contact email** | `maxcerronbarrial@gmail.com` |
| **Application home page** | `https://west.authomia.cloud/` |
| **Privacy policy link** | `https://west.authomia.cloud/legal/privacy.html` *(corresponde a `docs/legal/privacy.html`)* |
| **Terms of service link** | `https://west.authomia.cloud/legal/terms.html` *(corresponde a `docs/legal/terms.html`)* |
| **Authorized domains** | `west.authomia.cloud`, `supabase.co` |
| **OAuth Client Name** | `West · Supabase` (Desktop / loopback `http://127.0.0.1:47183/west-auth`) |

> Asegúrate antes de enviar que las páginas públicas en `west.authomia.cloud/` muestren **West**, enlacen a la Política de Privacidad (`privacy.html`) y a los Términos (`terms.html`), y no mencionen alcances que la aplicación no solicita (`docs`/`sheets` ya fueron retirados).

---

## 2. Explicación general de por qué la app solicita permisos de Google (campo *"How will the scopes be used?"*)

Copia este texto en inglés en el campo principal del formulario:

> West is an academic desktop productivity workspace for Windows. All core study tools work locally offline without sign-in. Optional Google integration is split into three distinct steps requested only when initiated by the user:
> 1. Basic Google Sign-In (`openid`, `email`, `profile`) identifies the user profile inside West.
> 2. Google Workspace integration (`calendar.events`, `tasks`, `classroom.courses.readonly`, `classroom.coursework.me.readonly`, `classroom.topics.readonly`, `classroom.courseworkmaterials.readonly`, `drive.file`) synchronizes study events with Calendar, assignments with Tasks, imports the user's Classroom courses/assignments/topics/materials, and saves/restores an app backup JSON file inside a dedicated `West_Backup` folder in Google Drive.
> 3. Optional YouTube read-only access (`youtube.readonly`) is requested separately in the Music section to list the user's playlists and liked tracks.
> Google user data is used exclusively to provide these user-facing features inside the local app, is never shared with third-party advertisers, and is never used to train AI/ML models.

---

## 3. Justificación exacta por permiso (*Data Access*)

| Scope exacto (de `src-tauri/src/youtube_account.rs`) | Justificación para copiar en Data Access |
| --- | --- |
| `https://www.googleapis.com/auth/calendar.events` | West reads the user's Calendar events and lets the user create, update or delete study events through two-way sync in the Planner. |
| `https://www.googleapis.com/auth/tasks` | West reads Google Tasks and synchronizes task creation, edits and completion between West Tasks and Google Tasks. |
| `https://www.googleapis.com/auth/classroom.courses.readonly` | West lists accessible Classroom courses so the user can choose which courses to link or import into their study workspace. |
| `https://www.googleapis.com/auth/classroom.coursework.me.readonly` | West displays the signed-in user's Classroom assignments and deadlines inside the Tasks and Courses sections. |
| `https://www.googleapis.com/auth/classroom.topics.readonly` | West reads Classroom topic names to organize imported assignments and study materials by topic. |
| `https://www.googleapis.com/auth/classroom.courseworkmaterials.readonly` | West displays the selected Classroom course's reading materials and reference links inside West. |
| `https://www.googleapis.com/auth/drive.file` | West creates and restores JSON workspace backups exclusively inside the `West_Backup` folder created by the app. |
| `https://www.googleapis.com/auth/youtube.readonly` | Requested separately when linking YouTube Music in the Music tab to list the user's playlists and liked music videos. |

---

## 4. Lista de verificación previa a grabar el video de demostración

1. Instala/abre la compilación de **West** (`West_6.49.0_Instalador_x64.exe` conectado al proyecto `west-top`).
2. Cambia el idioma de la cuenta de prueba de Google a **English (United States)** para que todas las pantallas de consentimiento muestren los textos y los scopes desplegados en inglés ([requisitos oficiales](https://support.google.com/cloud/answer/13804565)).
3. Prepara la cuenta de prueba con:
   - Al menos 1 evento futuro en Google Calendar.
   - 1 tarea en Google Tasks.
   - 1 curso de ejemplo en Google Classroom con tema, tarea y material.
   - Al menos 1 lista pública o privada + canciones con Me gusta en YouTube.
4. Oculta cualquier ventana o dato confidencial (claves API, paneles de administración, correos personales ajenos).

---

## 5. Guion plano por toma para el video de YouTube (No listado / Unlisted)

| Toma | Qué hacer en pantalla (sin cortes bruscos) | Locución o subtítulo recomendado (en inglés) |
| --- | --- | --- |
| **1. Cuenta básica** | Abre *Ajustes → Perfil y Cuenta → Cuentas Conectadas* y pulsa **Conectar con Google**. Selecciona la cuenta, muestra la URL con `client_id` visible de `West · Supabase`, acepta identidad básica y muestra `west.authomia.cloud/cuenta-conectada.html` y el perfil cargado en West. | *"West allows optional Google sign-in using only basic profile info (`account` flow) to identify the user in the desktop app."* |
| **2. Consentimiento Workspace** | En West pulsa **Autorizar servicios de Google**. Muestra toda la pantalla de consentimiento en inglés, **despliega los detalles de cada permiso** (Calendar, Tasks, Classroom y Drive), y presiona **Continue / Allow**. | *"Workspace permissions are requested separately when the user clicks 'Autorizar servicios de Google'. Here we see Calendar, Tasks, Classroom (read-only), and Drive (`drive.file`)."* |
| **3. Calendar y Tasks** | Crea un evento en Planificador y pulsa Calendar Sync; luego pulsa Tasks Sync. Abre Google Calendar y Google Tasks en el navegador mostrando ambos registros sincronizados. | *"Two-way sync keeps study schedule events in sync with Google Calendar and assignments in sync with Google Tasks."* |
| **4. Classroom** | Pulsa **Classroom** en West → importa los cursos y entregas → abre un curso en West y muestra el tema, material y tarea importados. | *"West reads the user's Classroom courses, topics, coursework, and materials (read-only) to organize them inside local study folders."* |
| **5. Google Drive (`West_Backup`)** | Pulsa **Drive** en West → espera la confirmación *"Respaldo creado en Google Drive"* → muestra la carpeta `West_Backup` con el archivo `backup_...json` abierto en Drive. | *"Using the restricted `drive.file` scope, West saves workspace backups only inside its own `West_Backup` folder."* |
| **6. YouTube Music (separado)** | Ve a *Música → YouTube Music* → pulsa **Conectar YouTube Music**. Muestra el consentimiento independiente de `youtube.readonly` y las listas personales cargadas en West. | *"YouTube read-only access is requested independently from Music to load the user's playlists and liked tracks."* |

Sube el video a YouTube en visibilidad **No listado (Unlisted)** (accesible sin iniciar sesión) y pega su enlace en `https://console.cloud.google.com/auth/verification/submit?project=west-top`.
