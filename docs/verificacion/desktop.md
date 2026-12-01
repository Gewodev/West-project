# Verificación de escritorio

| Área | Escenario |
| --- | --- |
| Inicio | Revisar horario, clima, música y temporizador en tema claro y oscuro, con anchos de 520 a 1366 px. |
| Estudio | Iniciar y pausar desde Inicio. Al completar el tiempo, registrar la sesión en Estudio. Comprobar el fin de un descanso fuera de Estudio. |
| Pizarra | Importar y exportar un proyecto, dibujar, cerrar y reabrir. El PNG de trazos debe conservar transparencia y excluir los demás elementos. |
| Música | Comprobar el orden diario y la cola aleatoria. Probar repetición continua y repetición de una vez. Cambiar el ajuste de una letra, cargar otra pista y volver a la original. |
| Instalador | Verificar versión, tamaño, SHA-256 y firma. Confirmar que el manifiesto público descarga el instalador de la misma versión. |

Los scripts de integración están en [scripts](../../scripts/). Las comprobaciones de Inicio, Estudio y Pizarra aceptan una URL de Vite mediante `WEST_QA_URL`. Los scripts que importan componentes directamente requieren un servidor de desarrollo. Usa un perfil de navegador desechable con Edge y Playwright.
