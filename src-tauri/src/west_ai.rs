use serde_json::{json, Value};
use std::time::Duration;

const GEMINI_MODEL: &str = "gemini-2.5-flash-lite";
const ALLOWED_ACTION_TYPES: &[&str] = &[
    "create_task",
    "update_task",
    "create_note",
    "create_course_note",
    "create_event",
    "create_folder",
];

fn resolve_api_key(override_key: Option<&str>) -> Result<String, String> {
    if let Some(k) = override_key.map(str::trim).filter(|k| !k.is_empty()) {
        return Ok(k.to_string());
    }
    if let Ok(k) = std::env::var("WEST_GEMINI_API_KEY") {
        let trimmed = k.trim();
        if !trimmed.is_empty() {
            return Ok(trimmed.to_string());
        }
    }
    if let Some(k) = option_env!("WEST_GEMINI_API_KEY") {
        let trimmed = k.trim();
        if !trimmed.is_empty() {
            return Ok(trimmed.to_string());
        }
    }
    Err("No hay clave de asistente configurada en esta compilación.".into())
}

fn strip_data_url_prefix(raw: &str, fallback_mime: &str) -> (String, String) {
    let trimmed = raw.trim();
    if let Some(rest) = trimmed.strip_prefix("data:") {
        if let Some((meta, b64)) = rest.split_once(',') {
            let mime = meta
                .split(';')
                .next()
                .map(str::trim)
                .filter(|m| !m.is_empty())
                .unwrap_or(fallback_mime);
            return (mime.to_string(), b64.trim().to_string());
        }
    }
    let mime = if fallback_mime.trim().is_empty() {
        "image/jpeg"
    } else {
        fallback_mime.trim()
    };
    (mime.to_string(), trimmed.to_string())
}

fn extract_json_payload(raw: &str) -> Result<Value, String> {
    let trimmed = raw.trim();
    if let Ok(v) = serde_json::from_str::<Value>(trimmed) {
        return Ok(v);
    }
    // Strip markdown code fences if present
    let stripped = trimmed
        .strip_prefix("```json")
        .or_else(|| trimmed.strip_prefix("```JSON"))
        .or_else(|| trimmed.strip_prefix("```"))
        .unwrap_or(trimmed);
    let stripped = stripped.strip_suffix("```").unwrap_or(stripped).trim();
    if let Ok(v) = serde_json::from_str::<Value>(stripped) {
        return Ok(v);
    }
    // Locate first balanced JSON object
    if let (Some(start), Some(end)) = (stripped.find('{'), stripped.rfind('}')) {
        if end > start {
            if let Ok(v) = serde_json::from_str::<Value>(&stripped[start..=end]) {
                return Ok(v);
            }
        }
    }
    Err("La respuesta estructurada no contenía un JSON válido.".into())
}

fn sanitize_voice_plan(mut parsed: Value) -> Value {
    let summary = parsed
        .get("summary")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Acciones detectadas listas para confirmar.")
        .to_string();

    let clean_actions: Vec<Value> = parsed
        .get("actions")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    let obj = item.as_object()?;
                    let kind = obj.get("type")?.as_str()?.trim();
                    if !ALLOWED_ACTION_TYPES.contains(&kind) {
                        return None;
                    }
                    // Hard safety guard: never allow any destructive flag
                    if kind.contains("delete") || kind.contains("remove") || kind.contains("purge") {
                        return None;
                    }
                    Some(Value::Object(obj.clone()))
                })
                .take(18)
                .collect()
        })
        .unwrap_or_default();

    if let Some(obj) = parsed.as_object_mut() {
        obj.insert("summary".into(), Value::String(summary));
        obj.insert("actions".into(), Value::Array(clean_actions));
        parsed
    } else {
        json!({
            "summary": summary,
            "actions": clean_actions,
        })
    }
}

async fn call_gemini_json(api_key: &str, body: Value) -> Result<Value, String> {
    let url = format!(
        "https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent"
    );
    let client = reqwest::Client::builder()
        .https_only(true)
        .timeout(Duration::from_secs(45))
        .connect_timeout(Duration::from_secs(10))
        .build()
        .map_err(|_| "No se pudo inicializar el cliente de red.")?;

    let resp = client
        .post(&url)
        .query(&[("key", api_key)])
        .header("Content-Type", "application/json")
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("No se pudo conectar con el servicio de análisis: {e}"))?;

    let status = resp.status();
    let payload: Value = resp
        .json()
        .await
        .map_err(|_| format!("Respuesta no válida del servicio (HTTP {}).", status.as_u16()))?;

    if !status.is_success() {
        let msg = payload
            .pointer("/error/message")
            .and_then(|v| v.as_str())
            .unwrap_or("Error al procesar la solicitud.");
        return Err(format!("Servicio no disponible (HTTP {}): {}", status.as_u16(), msg));
    }

    let text = payload
        .pointer("/candidates/0/content/parts/0/text")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "El análisis no devolvió contenido utilizable.".to_string())?;

    extract_json_payload(text)
}

#[tauri::command]
pub async fn west_ai_parse_schedule_image(
    window: tauri::WebviewWindow,
    image_base64: String,
    mime_type: String,
    existing_courses: Vec<String>,
    api_key_override: Option<String>,
) -> Result<Value, String> {
    if window.label() != "main" {
        return Err("Ventana no permitida.".into());
    }
    if image_base64.trim().is_empty() {
        return Err("Selecciona una imagen de horario válida.".into());
    }
    if image_base64.len() > 14 * 1024 * 1024 {
        return Err("La imagen es demasiado grande. Usa una imagen menor a 10 MB.".into());
    }

    let api_key = resolve_api_key(api_key_override.as_deref())?;
    let (clean_mime, clean_b64) = strip_data_url_prefix(&image_base64, &mime_type);
    let courses_hint = if existing_courses.is_empty() {
        "Sin cursos previos".to_string()
    } else {
        existing_courses.join(", ")
    };

    let prompt = format!(
        "Analiza con precisión esta imagen de un horario semanal (clases, universidad, colegio o rutina) y devuelve ÚNICAMENTE un objeto JSON válido sin texto extra.\n\
         Estructura exacta requerida:\n\
         {{\n\
           \"name\": \"Nombre corto del horario (ej. Horario Ciclo 2026)\",\n\
           \"blocks\": [\n\
             {{\n\
               \"title\": \"Nombre claro del curso o clase\",\n\
               \"day\": 0,\n\
               \"startTime\": \"08:00\",\n\
               \"endTime\": \"09:30\",\n\
               \"room\": \"Aula, salón o modalidad si aparece, o cadena vacía\",\n\
               \"courseName\": \"Nombre exacto de uno de los cursos del usuario si coincide, o cadena vacía\",\n\
               \"color\": \"#5468d4\"\n\
             }}\n\
           ]\n\
         }}\n\
         Reglas estrictas:\n\
         - day: número entero 0=Lunes, 1=Martes, 2=Miércoles, 3=Jueves, 4=Viernes, 5=Sábado, 6=Domingo.\n\
         - startTime y endTime: siempre formato 24h HH:MM (dos dígitos, ej. \"07:30\", \"14:00\"). Asegúrate de que endTime > startTime.\n\
         - Si una clase se repite varios días, crea un objeto separado en blocks por cada día.\n\
         - Usa colores distintos y agradables de esta paleta para diferenciar materias: #5468d4, #e07a5f, #2a9d8f, #d97706, #8b5cf6, #ec4899, #0ea5e9, #10b981.\n\
         - No inventes clases que no estén visibles en la imagen.\n\
         - Cursos existentes del usuario para vincular (courseName): {courses_hint}."
    );

    let body = json!({
        "contents": [{
            "role": "user",
            "parts": [
                { "text": prompt },
                { "inline_data": { "mime_type": clean_mime, "data": clean_b64 } }
            ]
        }],
        "generationConfig": {
            "temperature": 0.1,
            "maxOutputTokens": 4096,
            "responseMimeType": "application/json"
        }
    });

    let parsed = call_gemini_json(&api_key, body).await?;
    if !parsed.get("blocks").and_then(|v| v.as_array()).is_some() {
        return Err("No se detectaron bloques de horario válidos en la imagen.".into());
    }
    Ok(parsed)
}

#[tauri::command]
pub async fn west_ai_plan_voice_actions(
    window: tauri::WebviewWindow,
    transcript: String,
    context_json: String,
    today_iso: String,
    mode: String,
    api_key_override: Option<String>,
) -> Result<Value, String> {
    if window.label() != "main" {
        return Err("Ventana no permitida.".into());
    }
    let clean_transcript = transcript.trim();
    if clean_transcript.len() < 3 {
        return Err("La transcripción está vacía o es demasiado corta.".into());
    }

    let api_key = resolve_api_key(api_key_override.as_deref())?;
    let bounded_transcript: String = clean_transcript.chars().take(24_000).collect();
    let bounded_context: String = context_json.chars().take(12_000).collect();

    let mode_hint = if mode == "quick_order" {
        "El usuario dictó una ORDEN RÁPIDA directa para crear o actualizar elementos en su espacio de trabajo West. Sé conciso, preciso y práctico."
    } else {
        "El usuario grabó un audio o clase (posiblemente indicaciones de un profesor o notas habladas). Extrae TODAS las tareas, entregas, fechas de examen/eventos, apuntes de cursos, notas generales o carpetas nuevas que se mencionen o convenga organizar."
    };

    let prompt = format!(
        "Eres el planificador estructurado interno de la aplicación académica West.\n\
         {mode_hint}\n\
         Fecha actual de referencia: {today_iso}.\n\
         Contexto real actual del usuario (cursos, carpetas, tareas recientes, eventos próximos):\n\
         {bounded_context}\n\n\
         REGLAS DE SEGURIDAD ABSOLUTAS:\n\
         - NUNCA propongas eliminar, borrar ni limpiar ningún elemento.\n\
         - Solo puedes proponer acciones de creación o actualización usando EXCLUSIVAMENTE estos 6 tipos:\n\
           1) \"create_task\": {{\"type\":\"create_task\",\"title\":\"...\",\"description\":\"...\",\"dueDate\":\"YYYY-MM-DD\",\"priority\":\"low|medium|high\",\"courseId\":\"id si coincide\",\"courseName\":\"nombre del curso\"}}\n\
           2) \"update_task\": {{\"type\":\"update_task\",\"taskId\":\"id real del contexto\",\"title\":\"...\",\"description\":\"...\",\"dueDate\":\"YYYY-MM-DD\",\"priority\":\"low|medium|high\",\"completed\":false}}\n\
           3) \"create_note\": {{\"type\":\"create_note\",\"title\":\"...\",\"content\":\"Texto estructurado claro en párrafos o viñetas\",\"courseName\":\"General o nombre del curso\",\"folderId\":\"id real si coincide\",\"folderName\":\"nombre de carpeta\",\"tags\":[\"etiqueta\"]}}\n\
           4) \"create_course_note\": {{\"type\":\"create_course_note\",\"courseId\":\"id real si coincide\",\"courseName\":\"nombre del curso\",\"title\":\"...\",\"content\":\"Apunte limpio y útil del curso\"}}\n\
           5) \"create_event\": {{\"type\":\"create_event\",\"title\":\"...\",\"date\":\"YYYY-MM-DD\",\"startTime\":\"HH:MM\",\"endTime\":\"HH:MM\",\"description\":\"...\",\"courseId\":\"id real si coincide\",\"courseName\":\"nombre del curso\",\"eventType\":\"event|exam|deadline|study\"}}\n\
           6) \"create_folder\": {{\"type\":\"create_folder\",\"name\":\"Nombre de nueva carpeta\",\"color\":\"#5468d4\"}}\n\
         - Vincula siempre courseId o folderId exactos del contexto cuando el curso o carpeta mencionados coincidan (aunque el usuario lo pronuncie abreviado, ej. 'mate' -> 'Matemáticas').\n\
         - Resuelve fechas relativas ('hoy', 'mañana', 'el viernes', 'próxima semana') usando {today_iso}.\n\
         - Si el usuario habla de un examen, entrega o reunión con fecha/hora, crea evento y/o tarea según corresponda sin duplicar innecesariamente.\n\
         - Devuelve ÚNICAMENTE JSON válido con esta forma:\n\
         {{\n\
           \"summary\": \"Resumen breve en 1 frase de lo que se detectó\",\n\
           \"actions\": [ ... ]\n\
         }}\n\n\
         Transcripción:\n\
         \"\"\"{bounded_transcript}\"\"\""
    );

    let body = json!({
        "contents": [{
            "role": "user",
            "parts": [{ "text": prompt }]
        }],
        "generationConfig": {
            "temperature": 0.15,
            "maxOutputTokens": 4096,
            "responseMimeType": "application/json"
        }
    });

    let parsed = call_gemini_json(&api_key, body).await?;
    Ok(sanitize_voice_plan(parsed))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_raw_and_fenced_json() {
        let raw = r#"{"name":"Horario","blocks":[]}"#;
        assert_eq!(extract_json_payload(raw).unwrap()["name"], "Horario");

        let fenced = "```json\n{\"summary\":\"Ok\",\"actions\":[]}\n```";
        assert_eq!(extract_json_payload(fenced).unwrap()["summary"], "Ok");
    }

    #[test]
    fn strips_destructive_actions_strictly() {
        let raw = json!({
            "summary": "Plan",
            "actions": [
                {"type": "create_task", "title": "Estudiar cálculo"},
                {"type": "delete_task", "taskId": "1"},
                {"type": "remove_note", "noteId": "2"},
                {"type": "create_event", "title": "Examen", "date": "2026-11-30"}
            ]
        });
        let clean = sanitize_voice_plan(raw);
        let arr = clean["actions"].as_array().unwrap();
        assert_eq!(arr.len(), 2);
        assert_eq!(arr[0]["type"], "create_task");
        assert_eq!(arr[1]["type"], "create_event");
    }

    #[test]
    fn strips_data_url_header() {
        let (mime, b64) = strip_data_url_prefix("data:image/png;base64,AAAA", "image/jpeg");
        assert_eq!(mime, "image/png");
        assert_eq!(b64, "AAAA");
    }
}
