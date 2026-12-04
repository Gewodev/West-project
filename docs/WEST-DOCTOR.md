# Diagnóstico de West

La revisión abarcó el arranque, la navegación, los widgets de Inicio, Planificador, Estudio, Música, Pizarra, Grabadora y la persistencia local. Las referencias de Inicio en tema claro y oscuro se prepararon para esta revisión. La implementación usa la cuadrícula y los componentes de West.

## Cambios aplicados

| Área | Hallazgo | Corrección |
| --- | --- | --- |
| Inicio y Hábitos | Inicio sumaba 250 a un contador que Hábitos interpretaba en vasos. La captura y la prueba reprodujeron `1250 / 8 ml`. El primer clic de un hábito nuevo perdía el registro. | Inicio, Hábitos y Orden rápida usan el mismo registro. El historial reconocible se convierte con la equivalencia previa de 250 ml por vaso, de modo que 1250 ml se muestran como 5 vasos. Las cantidades antiguas pequeñas con meta en vasos se conservan. Cuando el historial combina unidades sin indicarlas, la conversión usa la meta antigua y la magnitud como pistas. |
| Inicio y Pomodoro | El tamaño del anillo y los márgenes dependían de la cuadrícula original. Una tarjeta podía ser más estrecha al acomodar la ventana. | La tarjeta distribuye sus controles según su tamaño visible. El temporizador, la pausa y el reinicio usan las acciones compartidas con Estudio. |
| Inicio y Horario | Se repetían la hora y la etiqueta del bloque. Un evento del Planificador dejaba de estar disponible para la tarjeta una vez comenzado. El botón de Inicio abría una vista de imágenes aun si el usuario ya tenía bloques. | Horario de hoy muestra el bloque actual y el siguiente cuando caben. El botón principal abre el horario del Planificador. La cabecera semanal es más compacta y el selector de día anuncia la selección. |
| Inicio en reposo | El selector reconstruía la semana con cada cambio del contexto. También había un sondeo de planificación por minuto y una decoración de racha con animación continua. | Se reutiliza la semana cuando los minutos no cambian. Los eventos se recalculan al editar, cambiar de día o llegar a la hora de inicio. La malla se dibuja al editar la cuadrícula. La racha permanece estática y el clima suspende las consultas cuando su widget está desactivado. |
| Inicio y Meta diaria | La tarjeta duplicaba la lectura con siete barras auxiliares. Las prioridades diarias podían arrastrar los elementos del día anterior al cruzar medianoche. | Meta diaria conserva el indicador elegido y resume la semana con minutos y días activos. Las prioridades se cargan por fecha. |
| Arranque y datos | Pizarra, Ajustes y Plugins se importaban al arrancar. Las escrituras nativas del mismo respaldo podían coincidir. | Esas pantallas se cargan al abrirlas. El archivo JavaScript principal bajó de 1415 a 954 kB minificados, aproximadamente un 33 %. Sus dependencias se miden aparte. Las escrituras de cada archivo de respaldo se serializan en la sesión. |

## Hallazgos que requieren seguimiento

| Prioridad | Evidencia y alcance |
| --- | --- |
| Alta para el alcance local | La configuración de Tauri aún tiene CSP sin definir y un ámbito abierto para el protocolo de archivos. La app principal, el contador y el visor PDF comparten una capacidad amplia. Reducir esos permisos exige comprobar la apertura de música, imágenes, PDF y archivos de cursos existentes. |
| Media para equipos con poca memoria | En una observación de cinco segundos de la instalación 6.41.1, West y sus descendientes sumaron 458 MiB de conjunto de trabajo, 1287 MiB de memoria privada y 10,4% de un núcleo. Windows mostraba 1499 MiB disponibles y 85% de memoria comprometida. La suma de conjuntos de trabajo puede contar páginas compartidas más de una vez. Esta observación describe una sesión previa y la presión del equipo, sin aislar el origen de cada pausa. |
| Media para recuperación | El nuevo orden de escrituras evita solapamientos para el mismo espejo. El reemplazo del archivo de respaldo sigue sin ser atómico ante un cierre abrupto. |

## Comprobaciones

- `pnpm run build` comprueba TypeScript y genera la compilación de producción. `cargo check --offline --manifest-path src-tauri/Cargo.toml` valida la parte nativa.
- `scripts/test-west-home-doctor.cjs` verifica recuperación de cantidades anteriores, primer registro, recarga, el horario en curso y siguiente, y márgenes entre 520 y 1366 px.
- `scripts/measure-workspace-performance.cjs` registró cero renderizados de Inicio durante 20 cambios de progreso musical y en 2,3 s de reposo antes y después. La optimización elimina trabajo interno del selector que esa prueba de React no contabiliza.
- `scripts/measure-west-doctor.cjs` abrió Inicio, Tareas, Notas, Estudio, Planificador, Cursos, Música, Pizarra, Plugins y el diálogo de Ajustes en Edge con datos locales de prueba y red externa bloqueada. Las nueve vistas pasaron de 1366 a 720 px sin errores de ejecución, desbordamiento horizontal global ni tareas JavaScript de 50 ms o más en la ventana de observación. En la primera carga de Inicio hubo tres tareas de esa duración o más. También se comprobó que Inicio no solicitó los módulos de Pizarra, Ajustes y Plugins.
- `scripts/test-west-workspace-followup.cjs` verificó arrastre y recarga de la cuadrícula, edición de horario, vínculo del temporizador y desplazamiento horizontal con diez pestañas de Notas. `scripts/test-west-641-regressions.cjs` registró cero renderizados por puntero en reposo en Pizarra y cero escrituras durante el arrastre. También comprobó portadas, letras y órdenes de voz en escenarios controlados.
- `scripts/test-west-recorder-performance.cjs` registró 23–24 lecturas y redibujos de onda por segundo durante la captura, cero mientras estaba en pausa y 13 redibujos por segundo durante la reproducción, sin errores en la sesión de prueba.

## Revisión para West 6.41.2

- Grabadora guarda los audios individualmente y muestra el listado desde un índice de metadatos. La migración desde el historial anterior conserva títulos, transcripciones, marcadores, fechas y audios. La creación del índice, el guardado de cada audio y la retirada de la clave anterior ocurren en la misma transacción de IndexedDB. Volver a una versión anterior de West dejaría ese historial fuera de su vista.
- En la prueba de producción se interrumpió la primera migración y se recuperaron las diez grabaciones al volver a abrir Grabadora. Abrir el historial leyó un audio y seleccionar otro leyó su registro individual. El cambio de título escribió solo el índice. El borrado retiró también el audio asociado. El título y los demás registros persistieron al recargar. En esta sesión la onda reprodujo 12 redibujos por segundo y permaneció en cero durante la pausa de captura.
- Nueve módulos volvieron a pasar la reducción de 1366 a 720 px y se abrió Ajustes. Inicio, Horario, cuadrícula, pestañas de Notas, letras, carátulas y la pizarra se probaron con datos controlados. Las mediciones de arranque variaron durante la compilación nativa.
- La compilación de producción y el empaquetado NSIS finalizaron. La suite nativa registró 63 pruebas correctas, dos omitidas y cero fallos.
- Se descargaron el manifiesto público y el instalador Windows x64 de GitHub Releases. Coincidieron con los archivos locales y la firma pasó la verificación con la clave pública de West. El instalador mide 54 958 321 bytes. SHA-256 `689ad0387f66f1c277c4fe809a25ef460702127b888b20467be1c869870182ee`. [West 6.41.2](https://github.com/Gewodev/West-project/releases/tag/v6.41.2)

## Revisión para West 6.41.3

- **Temporizador flotante.** Windows conservaba estilos nativos de marco aunque el constructor pedía una ventana sin decoraciones. Se retiraron de esa ventana y se volvió a medir. La prueba nativa en un perfil aislado confirmó 176 × 104 px de área útil y de tamaño exterior, sin estilo de barra de título, con la ventana principal restaurada, maximizada y en pantalla completa. También verificó cierre, reapertura y los cuatro estilos de reloj.
- **Inicio.** Horario de hoy muestra la hora actual, cuánto queda del bloque activo y cuándo empieza el siguiente. Clima, Pomodoro y Meta diaria usan menos espacio. El diseño inicial incluye una meta compacta y deja Agua y movimiento como widget opcional. Los widgets personalizados conservan el orden y se aplican los nuevos límites de altura a las tarjetas compactadas.
- **Planificador.** El apartado Horario conserva las imágenes. La edición de bloques semanales se abre con Configurar bloques en Ajustes, donde también se conservan los perfiles anteriores.
- **Música.** Los enlaces de pistas de Spotify se resuelven mediante la vista pública. Se comprobó un enlace real con su artista y portada, y se probaron con respuestas controladas el guardado, la incorporación a una lista y la puesta en cola de una grabación pública coincidente. Descubrir filtra contenido no musical y ordena resultados comparables por la popularidad que entrega el proveedor. La búsqueda dentro de West utiliza un token de Spotify para la sesión. La opción sin token abre el buscador oficial.
- **Release.** Se aprobaron 65 pruebas nativas y las nueve vistas superaron la prueba de reducción de ventana. Se verificó el manifiesto del canal estable y la firma del instalador descargado de GitHub. El instalador ocupa 54 969 843 bytes. SHA-256 `56d43e208ff11c5ef647c0becbe97803b8306d79042a8bd1500d39c3d76200c7`. [West 6.41.3](https://github.com/Gewodev/West-project/releases/tag/v6.41.3)
