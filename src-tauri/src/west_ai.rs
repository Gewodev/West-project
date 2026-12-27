use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};
use serde_json::{json, Value};
use std::path::Path;
use std::time::Duration;

const GEMINI_FALLBACK_MODELS: &[&str] = &[
    "gemini-2.5-flash-lite",
    "gemini-2.5-flash",
    "gemini-2.0-flash",
    "gemini-2.0-flash-lite",
];
const ALLOWED_ACTION_TYPES: &[&str] = &[
    "create_task",
    "update_task",
    "create_note",
    "create_course_note",
    "create_event",
    "create_folder",
    "add_schedule_block",
    "start_study_session",
    "create_course",
    "create_study_tool",
    "log_habit",
];

fn resolve_api_key(override_key: Option<&str>) -> Result<String, String> {
    if let Some(key) = crate::charvis::read_key("gemini") {
        return Ok(key);
    }
    if let Some(k) = override_key.map(str::trim).filter(|k| !k.is_empty()) {
        return Ok(k.to_string());
    }
    if let Ok(k) = std::env::var("WEST_GEMINI_API_KEY") {
        let trimmed = k.trim();
        if !trimmed.is_empty() {
            return Ok(trimmed.to_string());
        }
    }
    Err("Guarda tu clave de Google Gemini en Ajustes → Conexiones → Google Gemini IA y vuelve a intentarlo.".into())
}

/// The type comes from the content: any other file never leaves the computer.
fn image_mime(bytes: &[u8]) -> Option<&'static str> {
    match bytes {
        [0x89, b'P', b'N', b'G', ..] => Some("image/png"),
        [0xFF, 0xD8, 0xFF, ..] => Some("image/jpeg"),
        [b'G', b'I', b'F', b'8', ..] => Some("image/gif"),
        [b'B', b'M', ..] => Some("image/bmp"),
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => Some("image/webp"),
        [_, _, _, _, b'f', b't', b'y', b'p', brand @ ..]
            if [b"heic", b"heix", b"hevc", b"mif1", b"msf1"].iter().any(|known| brand.starts_with(*known)) =>
        {
            Some("image/heic")
        }
        _ => None,
    }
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

fn repair_truncated_json_payload(raw: &str) -> Option<Value> {
    let start = raw.find('{').or_else(|| raw.find('['))?;
    let slice = raw[start..].trim_end();
    // Try removing trailing comma / incomplete tail back to successive complete '}' objects and closing open delimiters
    let mut candidate_ends: Vec<usize> = slice
        .match_indices('}')
        .map(|(idx, _)| idx + 1)
        .collect();
    candidate_ends.reverse();
    candidate_ends.truncate(12);

    for end in candidate_ends {
        let prefix = slice[..end].trim_end_matches(|c: char| c.is_whitespace() || c == ',');
        let mut in_str = false;
        let mut escape = false;
        let mut stack: Vec<char> = Vec::new();
        for ch in prefix.chars() {
            if in_str {
                if escape {
                    escape = false;
                } else if ch == '\\' {
                    escape = true;
                } else if ch == '"' {
                    in_str = false;
                }
                continue;
            }
            match ch {
                '"' => in_str = true,
                '{' => stack.push('}'),
                '[' => stack.push(']'),
                '}' | ']' => {
                    stack.pop();
                }
                _ => {}
            }
        }
        if in_str {
            continue;
        }
        let mut closed = String::from(prefix);
        while let Some(closer) = stack.pop() {
            closed.push(closer);
        }
        if let Ok(v) = serde_json::from_str::<Value>(&closed) {
            return Some(v);
        }
    }
    None
}

fn extract_json_payload(raw: &str) -> Result<Value, String> {
    let trimmed = raw.trim();
    if let Ok(v) = serde_json::from_str::<Value>(trimmed) {
        return Ok(v);
    }
    // Extract content inside any markdown code fence even if preceded/followed by prose
    if let Some(fence_start) = trimmed.find("```") {
        let after_ticks = &trimmed[fence_start + 3..];
        let after_lang = after_ticks
            .split_once('\n')
            .map(|(_, rest)| rest)
            .unwrap_or_else(|| {
                after_ticks
                    .strip_prefix("json")
                    .or_else(|| after_ticks.strip_prefix("JSON"))
                    .unwrap_or(after_ticks)
            });
        let inner = after_lang
            .rsplit_once("```")
            .map(|(content, _)| content)
            .unwrap_or(after_lang)
            .trim();
        if let Ok(v) = serde_json::from_str::<Value>(inner) {
            return Ok(v);
        }
        if let Some(repaired) = repair_truncated_json_payload(inner) {
            return Ok(repaired);
        }
    }
    // Locate first balanced JSON object
    if let (Some(start), Some(end)) = (trimmed.find('{'), trimmed.rfind('}')) {
        if end > start {
            if let Ok(v) = serde_json::from_str::<Value>(&trimmed[start..=end]) {
                return Ok(v);
            }
        }
    }
    // Locate first balanced JSON array
    if let (Some(start), Some(end)) = (trimmed.find('['), trimmed.rfind(']')) {
        if end > start {
            if let Ok(v) = serde_json::from_str::<Value>(&trimmed[start..=end]) {
                return Ok(v);
            }
        }
    }
    if let Some(repaired) = repair_truncated_json_payload(trimmed) {
        return Ok(repaired);
    }
    Err("La respuesta estructurada no contenía un JSON válido.".into())
}

fn collect_candidate_text(payload: &Value) -> Option<String> {
    let parts = payload.pointer("/candidates/0/content/parts")?.as_array()?;
    let mut out = String::new();
    for part in parts {
        if part.get("thought").and_then(|v| v.as_bool()) == Some(true) {
            continue;
        }
        if let Some(t) = part.get("text").and_then(|v| v.as_str()) {
            if !t.is_empty() {
                if !out.is_empty() {
                    out.push('\n');
                }
                out.push_str(t);
            }
        }
    }
    if out.trim().is_empty() {
        None
    } else {
        Some(out)
    }
}

fn sanitize_voice_plan(mut parsed: Value) -> Value {
    let transcript = parsed
        .get("transcript")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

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
        if let Some(t) = transcript {
            obj.insert("transcript".into(), Value::String(t));
        }
        parsed
    } else {
        let mut out = json!({
            "summary": summary,
            "actions": clean_actions,
        });
        if let (Some(t), Some(obj)) = (transcript, out.as_object_mut()) {
            obj.insert("transcript".into(), Value::String(t));
        }
        out
    }
}

async fn post_gemini_request(
    client: &reqwest::Client,
    api_key: &str,
    model: &str,
    body: &Value,
) -> Result<(reqwest::StatusCode, Value), String> {
    let url = format!("https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent");
    let resp = client
        .post(&url)
        .header("x-goog-api-key", api_key)
        .header("Content-Type", "application/json")
        .json(body)
        .send()
        .await
        .map_err(|e| {
            if e.is_timeout() { "El servicio de análisis tardó demasiado en responder." }
            else { "No se pudo conectar con el servicio de análisis." }
        })?;

    let status = resp.status();
    let payload: Value = resp
        .json()
        .await
        .map_err(|_| format!("Respuesta no válida del servicio (HTTP {}).", status.as_u16()))?;
    Ok((status, payload))
}

fn supports_thinking_budget(model: &str) -> bool {
    model.starts_with("gemini-2.5") || model.starts_with("gemini-3")
}

fn should_abort_gemini_cascade(status: u16) -> bool {
    matches!(status, 401 | 403)
}

fn should_retry_without_schema(status: u16) -> bool {
    status == 400
}

async fn call_gemini_json(
    api_key: &str,
    mut body: Value,
    thinking_level: Option<&str>,
) -> Result<Value, String> {
    let client = reqwest::Client::builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(90))
        .connect_timeout(Duration::from_secs(12))
        .build()
        .map_err(|_| "No se pudo inicializar el cliente de red.")?;

    if let Some(cfg) = body.get_mut("generationConfig").and_then(|v| v.as_object_mut()) {
        cfg.entry("temperature").or_insert_with(|| json!(0.1));
    }

    let mut last_error: Option<String> = None;

    for model in GEMINI_FALLBACK_MODELS {
        let mut attempt_body = body.clone();
        if let Some(cfg) = attempt_body.get_mut("generationConfig").and_then(|v| v.as_object_mut()) {
            if thinking_level.is_some() && supports_thinking_budget(model) {
                cfg.insert("thinkingConfig".into(), json!({ "thinkingBudget": 0 }));
            } else {
                cfg.remove("thinkingConfig");
            }
        }

        let resp = match post_gemini_request(&client, api_key, model, &attempt_body).await {
            Ok(v) => v,
            Err(net_err) => {
                last_error = Some(net_err);
                continue;
            }
        };
        let (mut status, mut payload) = resp;

        // If the model rejects responseSchema or thinkingConfig (HTTP 400), retry the same model once with bare responseMimeType JSON.
        if should_retry_without_schema(status.as_u16()) {
            let mut stripped_body = body.clone();
            if let Some(cfg) = stripped_body.get_mut("generationConfig").and_then(|v| v.as_object_mut()) {
                cfg.remove("thinkingConfig");
                cfg.remove("responseSchema");
                cfg.remove("responseJsonSchema");
                cfg.insert("responseMimeType".into(), json!("application/json"));
            }
            if let Ok(retried) = post_gemini_request(&client, api_key, model, &stripped_body).await {
                status = retried.0;
                payload = retried.1;
            }
        }

        if should_abort_gemini_cascade(status.as_u16()) {
            let msg = payload
                .pointer("/error/message")
                .and_then(|v| v.as_str())
                .unwrap_or("Clave API no válida o sin permisos.");
            return Err(format!("Clave de Google Gemini inválida o sin permisos (HTTP {}): {}", status.as_u16(), msg.replace(api_key, "[clave]")));
        }

        if !status.is_success() {
            let msg = payload
                .pointer("/error/message")
                .and_then(|v| v.as_str())
                .unwrap_or("Error al procesar la solicitud.");
            last_error = Some(format!("Servicio no disponible en {model} (HTTP {}): {}", status.as_u16(), msg.replace(api_key, "[clave]")));
            continue;
        }

        let finish_reason = payload
            .pointer("/candidates/0/finishReason")
            .or_else(|| payload.pointer("/promptFeedback/blockReason"))
            .and_then(|v| v.as_str())
            .unwrap_or("sin contenido");

        let Some(text) = collect_candidate_text(&payload) else {
            last_error = Some(if finish_reason == "MAX_TOKENS" {
                "La respuesta superó el límite de salida. Prueba con una imagen o fragmento más concreto.".to_string()
            } else {
                format!("El análisis con {model} no devolvió contenido utilizable ({finish_reason}).")
            });
            continue;
        };

        match extract_json_payload(&text) {
            Ok(parsed) => return Ok(parsed),
            Err(err) => {
                last_error = Some(if finish_reason == "MAX_TOKENS" {
                    "La respuesta quedó incompleta (MAX_TOKENS). Intenta con una imagen más nítida o dividida.".to_string()
                } else {
                    err
                });
                continue;
            }
        }
    }

    Err(last_error.unwrap_or_else(|| "No se pudo completar el análisis con ninguno de los modelos de respaldo.".into()))
}

#[tauri::command]
pub async fn west_ai_parse_schedule_image(
    window: tauri::WebviewWindow,
    image_base64: Option<String>,
    image_path: Option<String>,
    mime_type: Option<String>,
    existing_courses: Vec<String>,
    api_key_override: Option<String>,
) -> Result<Value, String> {
    if window.label() != "main" {
        return Err("Ventana no permitida.".into());
    }

    let fallback_mime = mime_type.as_deref().unwrap_or("image/jpeg");
    let (clean_mime, clean_b64) = if let Some(path_str) = image_path
        .as_deref()
        .map(str::trim)
        .filter(|p| !p.is_empty())
    {
        let path = Path::new(path_str);
        let bytes = std::fs::read(path)
            .map_err(|_| "No se pudo leer el archivo de imagen seleccionado.".to_string())?;
        if bytes.is_empty() {
            return Err("El archivo de imagen está vacío.".into());
        }
        if bytes.len() > 12 * 1024 * 1024 {
            return Err("La imagen es demasiado grande. Usa una imagen menor a 12 MB.".into());
        }
        let mime = image_mime(&bytes)
            .ok_or("Ese archivo no es una imagen compatible. Usa PNG, JPG, WEBP, GIF, BMP o HEIC.")?;
        (mime.to_string(), BASE64_STANDARD.encode(&bytes))
    } else {
        let raw_b64 = image_base64.unwrap_or_default();
        if raw_b64.trim().is_empty() {
            return Err("Selecciona una imagen de horario válida.".into());
        }
        if raw_b64.len() > 16 * 1024 * 1024 {
            return Err("La imagen es demasiado grande. Usa una imagen menor a 12 MB.".into());
        }
        strip_data_url_prefix(&raw_b64, fallback_mime)
    };

    let api_key = resolve_api_key(api_key_override.as_deref())?;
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
           \"detectedCourses\": [\n\
             {{\n\
               \"name\": \"Nombre limpio del curso sin código ni aula\",\n\
               \"code\": \"Código visible opcional o cadena vacía\",\n\
               \"teacher\": \"Docente si aparece o cadena vacía\",\n\
               \"color\": \"#5468d4\"\n\
             }}\n\
           ],\n\
           \"blocks\": [\n\
             {{\n\
               \"title\": \"Nombre claro y consistente del curso o clase\",\n\
               \"day\": 0,\n\
               \"startTime\": \"08:00\",\n\
               \"endTime\": \"09:30\",\n\
               \"room\": \"Aula, salón, edificio o modalidad si aparece, o cadena vacía\",\n\
               \"teacher\": \"Docente si aparece en la celda o leyenda, o cadena vacía\",\n\
               \"courseName\": \"Nombre exacto de uno de los cursos existentes si coincide, o el nombre limpio detectado\",\n\
               \"color\": \"#5468d4\"\n\
             }}\n\
           ]\n\
         }}\n\
         Reglas estrictas:\\n\\
         - day: número entero 0=Lunes, 1=Martes, 2=Miércoles, 3=Jueves, 4=Viernes, 5=Sábado, 6=Domingo.\\n\\
         - Si las columnas usan abreviaturas (L/M/X/J/V/S, Lu/Ma/Mi/Ju/Vi, Mon/Tue/Wed/Thu/Fri), tradúcelas exactamente a su día 0..6.\\n\\
         - startTime y endTime: SIEMPRE formato 24h HH:MM (dos dígitos). Convierte horarios de 12 horas (ej. \"1:30 PM\" -> \"13:30\", \"12:15 PM\" -> \"12:15\", \"12:00 AM\" -> \"00:00\"). Asegúrate de que endTime > startTime.\\n\\
         - Inspecciona primero los encabezados de los días y las etiquetas/franjas horarias de filas. Si una celda abarca varias horas combinadas, cubre toda la duración real.\\n\\
         - Si una clase se repite varios días, crea un objeto separado por día manteniendo exactamente el mismo nombre y color del curso.\\n\\
         - Omite recreos, almuerzos vacíos, encabezados y celdas vacías. Nunca inventes ni completes clases donde no hay texto.\\n\\
         - Separa el nombre limpio de la materia (title / detectedCourses.name) de su docente (teacher), código (code) y aula/modalidad (room).\\n\\
         - En detectedCourses lista los cursos distintos realmente visibles en la imagen; si alguno equivale a un curso existente del usuario (aunque cambien acentos, números romanos o códigos, p. ej. 'Matemática II' ↔ 'Matemáticas 2'), reutiliza exactamente ese nombre en courseName.\\n\\
         - Usa colores distintos y agradables de esta paleta por materia: #5468d4, #e07a5f, #2a9d8f, #d97706, #8b5cf6, #ec4899, #0ea5e9, #10b981.\\n\\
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
            "maxOutputTokens": 6144,
            "responseMimeType": "application/json",
            "responseSchema": {
                "type": "OBJECT",
                "required": ["name", "detectedCourses", "blocks"],
                "properties": {
                    "name": { "type": "STRING" },
                    "detectedCourses": {
                        "type": "ARRAY",
                        "items": {
                            "type": "OBJECT",
                            "required": ["name", "color"],
                            "properties": {
                                "name": { "type": "STRING" },
                                "code": { "type": "STRING" },
                                "teacher": { "type": "STRING" },
                                "color": { "type": "STRING" }
                            }
                        }
                    },
                    "blocks": {
                        "type": "ARRAY",
                        "items": {
                            "type": "OBJECT",
                            "required": ["title", "day", "startTime", "endTime", "courseName", "room", "color"],
                            "properties": {
                                "title": { "type": "STRING" },
                                "day": { "type": "INTEGER" },
                                "startTime": { "type": "STRING" },
                                "endTime": { "type": "STRING" },
                                "courseName": { "type": "STRING" },
                                "room": { "type": "STRING" },
                                "teacher": { "type": "STRING" },
                                "color": { "type": "STRING" }
                            }
                        }
                    }
                }
            }
        }
    });

    let parsed = call_gemini_json(&api_key, body, Some("low")).await?;
    if parsed.get("blocks").and_then(|v| v.as_array()).is_some() {
        return Ok(parsed);
    }
    if let Some(arr) = parsed.as_array() {
        return Ok(json!({
            "name": "Horario importado",
            "detectedCourses": [],
            "blocks": arr,
        }));
    }
    Err("No se detectaron bloques de horario válidos en la imagen.".into())
}

fn build_voice_prompt(mode_hint: &str, today_iso: &str, bounded_context: &str) -> String {
    format!(
        "Eres el planificador estructurado interno de la aplicación académica West.\n\
         {mode_hint}\n\
         Fecha actual de referencia: {today_iso}.\n\
         Contexto real actual del usuario (cursos, carpetas, tareas, eventos, hábitos y horario):\n\
         {bounded_context}\n\n\
         REGLAS DE SEGURIDAD ABSOLUTAS:\n\
         - NUNCA propongas eliminar, borrar ni limpiar ningún elemento.\n\
         - Puedes coordinar acciones en TODA la aplicación usando EXCLUSIVAMENTE estos 11 tipos:\n\
           1) \"create_task\": {{\"type\":\"create_task\",\"title\":\"...\",\"description\":\"...\",\"dueDate\":\"YYYY-MM-DD\",\"priority\":\"low|medium|high\",\"courseId\":\"id si coincide\",\"courseName\":\"nombre del curso\"}}\n\
           2) \"update_task\": {{\"type\":\"update_task\",\"taskId\":\"id real del contexto\",\"title\":\"...\",\"description\":\"...\",\"dueDate\":\"YYYY-MM-DD\",\"priority\":\"low|medium|high\",\"completed\":false}}\n\
           3) \"create_note\": {{\"type\":\"create_note\",\"title\":\"...\",\"content\":\"Texto estructurado claro en párrafos o viñetas\",\"courseName\":\"General o nombre del curso\",\"folderId\":\"id real si coincide\",\"folderName\":\"nombre de carpeta\",\"tags\":[\"etiqueta\"]}}\n\
           4) \"create_course_note\": {{\"type\":\"create_course_note\",\"courseId\":\"id real si coincide\",\"courseName\":\"nombre del curso\",\"title\":\"...\",\"content\":\"Apunte limpio y útil del curso\"}}\n\
           5) \"create_event\": {{\"type\":\"create_event\",\"title\":\"...\",\"date\":\"YYYY-MM-DD\",\"startTime\":\"HH:MM\",\"endTime\":\"HH:MM\",\"description\":\"...\",\"courseId\":\"id real si coincide\",\"courseName\":\"nombre del curso\",\"eventType\":\"event|exam|deadline|study\"}}\n\
           6) \"create_folder\": {{\"type\":\"create_folder\",\"name\":\"Nombre de nueva carpeta\",\"color\":\"#5468d4\"}}\n\
           7) \"add_schedule_block\": {{\"type\":\"add_schedule_block\",\"title\":\"Nombre del bloque o clase\",\"day\":0,\"startTime\":\"08:00\",\"endTime\":\"09:30\",\"room\":\"Aula opcional\",\"courseName\":\"curso si aplica\",\"color\":\"#5468d4\"}} (day: 0=Lunes..6=Domingo; si son varios días crea 1 acción por día)\n\
           8) \"start_study_session\": {{\"type\":\"start_study_session\",\"title\":\"Descripción breve de la sesión\",\"durationMinutes\":25,\"mode\":\"pomodoro|chrono\",\"courseName\":\"curso opcional\",\"autoStart\":true}}\n\
           9) \"create_course\": {{\"type\":\"create_course\",\"name\":\"Nombre del curso nuevo\",\"color\":\"#5468d4\"}}\n\
          10) \"create_study_tool\": {{\"type\":\"create_study_tool\",\"courseId\":\"id si existe\",\"courseName\":\"Nombre del curso\",\"topicTitle\":\"Nombre del tema\",\"toolMode\":\"flashcardsDeck|quizDeck|matchDeck|clozeDeck|feynmanDeck|vfDeck|seqDeck|catDeck\",\"title\":\"Nombre del mazo\",\"items\":[...]}}\n\
              Formato exacto de \"items\" según toolMode:\n\
              - flashcardsDeck: [{{\"q\":\"Pregunta\",\"a\":\"Respuesta\"}}]\n\
              - quizDeck: [{{\"q\":\"Pregunta\",\"options\":[\"Opción A\",\"Opción B\",\"Opción C\"],\"correct\":0}}]\n\
              - matchDeck: [{{\"a\":\"Término\",\"b\":\"Definición\"}}] (mínimo 2)\n\
              - clozeDeck: [{{\"text\":\"La [mitosis] produce dos células\",\"answers\":[\"mitosis\"]}}]\n\
              - feynmanDeck: [{{\"concept\":\"Concepto\",\"source\":\"Explicación breve\",\"points\":[\"Punto 1\",\"Punto 2\"]}}]\n\
              - vfDeck: [{{\"text\":\"Afirmación\",\"answer\":true}}]\n\
              - seqDeck: [{{\"name\":\"Proceso\",\"steps\":[\"Paso 1\",\"Paso 2\",\"Paso 3\"]}}]\n\
              - catDeck: [{{\"item\":\"Elemento\",\"cat\":\"Categoría\"}}]\n\
          11) \"log_habit\": {{\"type\":\"log_habit\",\"habitName\":\"Nombre del hábito (ej. Agua, Ejercicio, Leer)\",\"done\":true,\"amount\":500,\"metricKind\":\"water|exercise|binary\"}}\n\
         - Vincula siempre courseId o folderId exactos del contexto cuando coincidan (incluso abreviados, ej. 'mate' -> 'Matemáticas').\n\
         - La entrada puede ser una orden directa o la voz de un docente en clase. Si explica el tema, extrae un apunte fiel con conceptos, ejemplos y aclaraciones; conserva las fórmulas mencionadas. Si asigna una entrega o ejercicios, propón una tarea adicional; si anuncia un examen, reunión o cita con fecha verificable, propón un evento. Un ejemplo hipotético o una pregunta retórica no son una tarea ni una fecha real.\n\
         - Si no puedes determinar una fecha necesaria, no inventes una ni la sustituyas por hoy. Omite el evento ambiguo y pide la fecha en summary. Conserva los apuntes y demás acciones claras de la misma grabación. Si el curso es ambiguo, deja su identificador vacío.\n\
         - Resuelve fechas relativas ('hoy', 'mañana', 'el viernes', 'próxima semana') usando {today_iso}.\n\
         - Usa horas en formato 24h HH:MM.\n\
         - Si el usuario pide crear flashcards, quiz, verdadero/falso, emparejar, completar, secuencias, categorizar o Feynman sobre un tema, genera entre 4 y 8 elementos útiles y verídicos dentro de create_study_tool.\n\
         - Devuelve ÚNICAMENTE JSON válido con esta forma:\n\
         {{\n\
           \"summary\": \"Resumen breve y claro en 1 frase de lo que hará West\",\n\
           \"actions\": [ ... ]\n\
         }}"
    )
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
    let bounded_transcript: String = clean_transcript.chars().take(200_000).collect();
    let bounded_context: String = context_json.chars().take(12_000).collect();

    let mode_hint = if mode == "quick_order" {
        "El usuario dictó una ORDEN RÁPIDA directa para crear o actualizar elementos en su espacio de trabajo West. Sé conciso, preciso y práctico."
    } else {
        "El usuario grabó un audio o clase (posiblemente indicaciones de un profesor o notas habladas). Extrae TODAS las tareas, entregas, fechas de examen/eventos, apuntes de cursos, notas generales o carpetas nuevas que se mencionen o convenga organizar."
    };

    let base_prompt = build_voice_prompt(mode_hint, &today_iso, &bounded_context);
    let prompt = format!("{base_prompt}\n\nTranscripción:\n\"\"\"{bounded_transcript}\"\"\"");

    let body = json!({
        "contents": [{
            "role": "user",
            "parts": [{ "text": prompt }]
        }],
        "generationConfig": {
            "maxOutputTokens": 4096,
            "responseMimeType": "application/json"
        }
    });

    let parsed = call_gemini_json(&api_key, body, Some("low")).await?;
    Ok(sanitize_voice_plan(parsed))
}

const INSTANT_AUDIO_MAX_DIRECT_BYTES: u64 = 14 * 1024 * 1024;
const INSTANT_AUDIO_CHUNK_SEC: u64 = 600;

static INSTANT_TRANSCRIBE_JOBS: std::sync::OnceLock<
    std::sync::Mutex<std::collections::HashMap<String, std::sync::Arc<std::sync::atomic::AtomicBool>>>,
> = std::sync::OnceLock::new();

fn instant_jobs() -> &'static std::sync::Mutex<std::collections::HashMap<String, std::sync::Arc<std::sync::atomic::AtomicBool>>> {
    INSTANT_TRANSCRIBE_JOBS.get_or_init(Default::default)
}

fn checked_request_id(id: &str) -> Result<String, String> {
    uuid::Uuid::parse_str(id.trim())
        .map(|u| u.to_string())
        .map_err(|_| "Identificador no válido.".into())
}

fn audio_mime_from_bytes(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0x1A, 0x45, 0xDF, 0xA3]) {
        return Some("audio/webm");
    }
    if bytes.starts_with(b"OggS") {
        return Some("audio/ogg");
    }
    if bytes.starts_with(b"RIFF") && bytes.len() >= 12 && &bytes[8..12] == b"WAVE" {
        return Some("audio/wav");
    }
    if bytes.starts_with(b"ID3") || (bytes.len() >= 2 && bytes[0] == 0xFF && (bytes[1] & 0xE0) == 0xE0) {
        return Some("audio/mpeg");
    }
    if bytes.len() >= 8 && &bytes[4..8] == b"ftyp" {
        return Some("audio/mp4");
    }
    if bytes.starts_with(b"fLaC") {
        return Some("audio/flac");
    }
    None
}

fn parse_transcript_segments(payload: &Value, offset_sec: f64, max_sec: f64) -> Vec<Value> {
    let raw_items = payload
        .get("segments")
        .and_then(|v| v.as_array())
        .or_else(|| payload.as_array());
    let Some(items) = raw_items else {
        if let Some(text) = payload.get("text").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) {
            let end = if max_sec > offset_sec { max_sec } else { offset_sec + 5.0 };
            return vec![json!({
                "startSec": (offset_sec * 100.0).round() / 100.0,
                "endSec": (end * 100.0).round() / 100.0,
                "text": text,
            })];
        }
        return Vec::new();
    };
    let mut out: Vec<Value> = Vec::new();
    let mut prev_end = offset_sec.max(0.0);
    for item in items {
        let Some(text) = item.get("text").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) else {
            continue;
        };
        let raw_start = item.get("startSec").or_else(|| item.get("start")).and_then(|v| v.as_f64()).unwrap_or(0.0);
        let raw_end = item.get("endSec").or_else(|| item.get("end")).and_then(|v| v.as_f64()).unwrap_or(raw_start + 3.0);
        let mut start = (offset_sec + raw_start.max(0.0)).max(prev_end);
        let mut end = (offset_sec + raw_end.max(raw_start + 0.25)).max(start + 0.25);
        if max_sec > offset_sec + 0.5 {
            start = start.min(max_sec - 0.1);
            end = end.min(max_sec).max(start + 0.1);
        }
        prev_end = end;
        out.push(json!({
            "startSec": (start * 100.0).round() / 100.0,
            "endSec": (end * 100.0).round() / 100.0,
            "text": text,
        }));
    }
    out
}

struct InstantTempGuard {
    upload: std::path::PathBuf,
    chunks_dir: std::path::PathBuf,
    id: String,
}

impl Drop for InstantTempGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.upload);
        let _ = std::fs::remove_dir_all(&self.chunks_dir);
        if let Ok(mut map) = instant_jobs().lock() {
            map.remove(&self.id);
        }
    }
}

fn prepare_audio_chunks(
    app: &tauri::AppHandle,
    upload: &Path,
    chunks_dir: &Path,
    start_sec: f64,
) -> Result<Vec<(std::path::PathBuf, &'static str, f64)>, String> {
    if let Ok(ffmpeg) = crate::resolve_binary(app, "ffmpeg") {
        let _ = std::fs::create_dir_all(chunks_dir);
        let pattern = chunks_dir.join("part-%03d.mp3");
        let mut cmd = std::process::Command::new(ffmpeg);
        crate::quiet(&mut cmd);
        cmd.args(["-nostdin", "-y", "-v", "error"]);
        if start_sec > 0.5 {
            cmd.args(["-ss", &format!("{start_sec:.2}")]);
        }
        cmd.arg("-i")
            .arg(upload)
            .args([
                "-vn",
                "-ac",
                "1",
                "-ar",
                "16000",
                "-b:a",
                "24k",
                "-f",
                "segment",
                "-segment_time",
                &INSTANT_AUDIO_CHUNK_SEC.to_string(),
                "-reset_timestamps",
                "1",
            ])
            .arg(&pattern)
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null());

        if let Ok(status) = cmd.status() {
            if status.success() {
                let mut files: Vec<std::path::PathBuf> = std::fs::read_dir(chunks_dir)
                    .ok()
                    .into_iter()
                    .flatten()
                    .filter_map(|entry| entry.ok().map(|e| e.path()))
                    .filter(|p| p.extension().and_then(|e| e.to_str()) == Some("mp3"))
                    .collect();
                files.sort();
                if !files.is_empty() {
                    let base = start_sec.max(0.0);
                    return Ok(files
                        .into_iter()
                        .enumerate()
                        .map(|(i, path)| (path, "audio/mpeg", base + (i as f64) * (INSTANT_AUDIO_CHUNK_SEC as f64)))
                        .collect());
                }
            }
        }
    }

    let len = std::fs::metadata(upload)
        .map_err(|_| "No se encontró el audio temporal para transcribir.".to_string())?
        .len();
    if len == 0 {
        return Err("La grabación está vacía.".into());
    }
    if len > INSTANT_AUDIO_MAX_DIRECT_BYTES {
        return Err("Esta grabación es muy larga para enviarla sin ffmpeg. Prepara el motor en tu equipo o recórtala.".into());
    }
    let mut head = [0u8; 16];
    let mut file = std::fs::File::open(upload)
        .map_err(|_| "No se pudo abrir el audio temporal.".to_string())?;
    let read_n = std::io::Read::read(&mut file, &mut head).unwrap_or(0);
    let mime = audio_mime_from_bytes(&head[..read_n]).unwrap_or("audio/webm");
    Ok(vec![(upload.to_path_buf(), mime, start_sec.max(0.0))])
}

#[tauri::command]
pub fn west_ai_transcribe_cancel(window: tauri::WebviewWindow, request_id: String) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Ventana no permitida.".into());
    }
    let id = checked_request_id(&request_id)?;
    if let Ok(map) = instant_jobs().lock() {
        if let Some(flag) = map.get(&id) {
            flag.store(true, std::sync::atomic::Ordering::Relaxed);
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn west_ai_transcribe_uploaded(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    request_id: String,
    start_sec: f64,
    duration_sec: f64,
    api_key_override: Option<String>,
    on_event: tauri::ipc::Channel<Value>,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Ventana no permitida.".into());
    }
    let id = checked_request_id(&request_id)?;
    let temp = std::env::temp_dir();
    let upload = temp.join(format!("west-clase-{id}.audio"));
    let chunks_dir = temp.join(format!("west-clase-{id}-chunks"));
    let cancel = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    {
        let mut map = instant_jobs()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        map.insert(id.clone(), cancel.clone());
    }
    let _guard = InstantTempGuard {
        upload: upload.clone(),
        chunks_dir: chunks_dir.clone(),
        id: id.clone(),
    };

    let api_key = match resolve_api_key(api_key_override.as_deref()) {
        Ok(k) => k,
        Err(err) => {
            let _ = on_event.send(json!({ "type": "error", "message": err }));
            return Ok(());
        }
    };

    let app_clone = app.clone();
    let upload_clone = upload.clone();
    let chunks_clone = chunks_dir.clone();
    let safe_start = if start_sec.is_finite() && start_sec > 0.0 { start_sec } else { 0.0 };
    let chunks = match tokio::task::spawn_blocking(move || {
        prepare_audio_chunks(&app_clone, &upload_clone, &chunks_clone, safe_start)
    })
    .await
    {
        Ok(Ok(list)) => list,
        Ok(Err(err)) => {
            let _ = on_event.send(json!({ "type": "error", "message": err }));
            return Ok(());
        }
        Err(_) => {
            let _ = on_event.send(json!({ "type": "error", "message": "No se pudo preparar el audio para transcribir." }));
            return Ok(());
        }
    };

    let total_dur = if duration_sec.is_finite() && duration_sec > 0.0 {
        duration_sec
    } else {
        safe_start + (chunks.len() as f64) * (INSTANT_AUDIO_CHUNK_SEC as f64)
    };
    let chunk_count = chunks.len();
    let mut last_until = safe_start;

    for (idx, (path, mime, offset_sec)) in chunks.into_iter().enumerate() {
        if cancel.load(std::sync::atomic::Ordering::Relaxed) {
            let _ = on_event.send(json!({ "type": "cancelled" }));
            return Ok(());
        }
        let Ok(bytes) = tokio::fs::read(&path).await else {
            let _ = on_event.send(json!({ "type": "error", "message": "No se pudo leer un fragmento del audio." }));
            return Ok(());
        };
        if bytes.is_empty() {
            continue;
        }
        let b64 = BASE64_STANDARD.encode(&bytes);
        let chunk_end = if idx + 1 == chunk_count {
            total_dur.max(offset_sec + 1.0)
        } else {
            (offset_sec + INSTANT_AUDIO_CHUNK_SEC as f64).min(total_dur.max(offset_sec + 1.0))
        };
        let prompt = "Transcribe fielmente este audio en español con puntuación y mayúsculas naturales. \
                      No inventes palabras en silencios ni agregues comentarios. \
                      Divide la transcripción en segmentos cronológicos breves (una o dos frases por segmento) \
                      con marcas relativas al inicio de este fragmento en segundos. \
                      Responde únicamente con JSON válido: {\"segments\":[{\"startSec\":0.0,\"endSec\":5.5,\"text\":\"...\"}]}. \
                      Si no hay voz audible, devuelve {\"segments\":[]}.";
        let body = json!({
            "contents": [{
                "role": "user",
                "parts": [
                    { "inlineData": { "mimeType": mime, "data": b64 } },
                    { "text": prompt }
                ]
            }],
            "generationConfig": {
                "maxOutputTokens": 8192,
                "responseMimeType": "application/json",
                "responseSchema": {
                    "type": "OBJECT",
                    "required": ["segments"],
                    "properties": {
                        "segments": {
                            "type": "ARRAY",
                            "items": {
                                "type": "OBJECT",
                                "required": ["startSec", "endSec", "text"],
                                "properties": {
                                    "startSec": { "type": "NUMBER" },
                                    "endSec": { "type": "NUMBER" },
                                    "text": { "type": "STRING" }
                                }
                            }
                        }
                    }
                }
            }
        });

        let parsed = match call_gemini_json(&api_key, body, Some("low")).await {
            Ok(v) => v,
            Err(err) => {
                let _ = on_event.send(json!({ "type": "error", "message": err }));
                return Ok(());
            }
        };
        if cancel.load(std::sync::atomic::Ordering::Relaxed) {
            let _ = on_event.send(json!({ "type": "cancelled" }));
            return Ok(());
        }
        let segments = parse_transcript_segments(&parsed, offset_sec, chunk_end);
        last_until = segments
            .last()
            .and_then(|s| s.get("endSec").and_then(|v| v.as_f64()))
            .unwrap_or(chunk_end)
            .max(chunk_end);
        if segments.is_empty() {
            let _ = on_event.send(json!({ "type": "progress", "untilSec": last_until }));
        } else {
            let _ = on_event.send(json!({ "type": "piece", "untilSec": last_until, "segments": segments }));
        }
    }

    let _ = on_event.send(json!({ "type": "done", "durationSec": last_until.max(total_dur) }));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_raw_fenced_and_array_json() {
        let raw = r#"{"name":"Horario","blocks":[]}"#;
        assert_eq!(extract_json_payload(raw).unwrap()["name"], "Horario");

        let fenced = "```json\n{\"summary\":\"Ok\",\"actions\":[]}\n```";
        assert_eq!(extract_json_payload(fenced).unwrap()["summary"], "Ok");

        let arr = "```json\n[{\"title\":\"Cálculo\",\"day\":0,\"startTime\":\"08:00\",\"endTime\":\"09:30\"}]\n```";
        assert_eq!(extract_json_payload(arr).unwrap().as_array().unwrap().len(), 1);

        let wrapped = "Aquí tienes tu horario en JSON:\n```json\n{\"name\":\"Semestre I\",\"blocks\":[{\"title\":\"Álgebra\",\"day\":0,\"startTime\":\"08:00\",\"endTime\":\"09:30\"}]}\n```\nEspero te sirva.";
        assert_eq!(extract_json_payload(wrapped).unwrap()["name"], "Semestre I");
    }

    #[test]
    fn collects_non_thought_candidate_parts() {
        let payload = json!({
            "candidates": [{
                "content": {
                    "parts": [
                        { "thought": true, "text": "razonamiento interno" },
                        { "text": "{\"summary\":\"Listo\",\"actions\":[]}" }
                    ]
                }
            }]
        });
        let text = collect_candidate_text(&payload).unwrap();
        assert_eq!(extract_json_payload(&text).unwrap()["summary"], "Listo");
    }

    #[test]
    fn strips_destructive_actions_and_keeps_transcript() {
        let raw = json!({
            "transcript": "Crea una tarea de cálculo para mañana",
            "summary": "Plan",
            "actions": [
                {"type": "create_task", "title": "Estudiar cálculo"},
                {"type": "delete_task", "taskId": "1"},
                {"type": "remove_note", "noteId": "2"},
                {"type": "create_event", "title": "Examen", "date": "2026-11-30"},
                {"type": "add_schedule_block", "title": "Cálculo", "day": 0, "startTime": "08:00", "endTime": "10:00"},
                {"type": "start_study_session", "durationMinutes": 45, "mode": "pomodoro"},
                {"type": "create_study_tool", "courseName": "Física", "topicTitle": "Cinemática", "toolMode": "flashcardsDeck", "title": "Repaso", "items": [{"q":"v","a":"d/t"}]},
                {"type": "log_habit", "habitName": "Agua", "amount": 500, "metricKind": "water"}
            ]
        });
        let clean = sanitize_voice_plan(raw);
        assert_eq!(clean["transcript"], "Crea una tarea de cálculo para mañana");
        let arr = clean["actions"].as_array().unwrap();
        assert_eq!(arr.len(), 6);
        assert_eq!(arr[0]["type"], "create_task");
        assert_eq!(arr[1]["type"], "create_event");
        assert_eq!(arr[2]["type"], "add_schedule_block");
        assert_eq!(arr[5]["type"], "log_habit");
    }

    #[test]
    fn strips_data_url_header() {
        let (mime, b64) = strip_data_url_prefix("data:image/png;base64,AAAA", "image/jpeg");
        assert_eq!(mime, "image/png");
        assert_eq!(b64, "AAAA");
    }

    #[test]
    fn repairs_truncated_schedule_json_and_handles_http_fallback_rules() {
        let truncated = r#"{"name":"Ciclo II","blocks":[{"title":"Física I","day":0,"startTime":"08:00","endTime":"10:00"},{"title":"Química","day":1,"startTime":"10:00","endTime":"11:3"#;
        let recovered = extract_json_payload(truncated).expect("Should recover valid prefix block");
        assert_eq!(recovered["name"], "Ciclo II");
        assert_eq!(recovered["blocks"].as_array().unwrap().len(), 1);
        assert_eq!(recovered["blocks"][0]["title"], "Física I");

        assert!(!should_abort_gemini_cascade(400));
        assert!(!should_abort_gemini_cascade(404));
        assert!(!should_abort_gemini_cascade(429));
        assert!(!should_abort_gemini_cascade(503));
        assert!(should_abort_gemini_cascade(401));
        assert!(should_abort_gemini_cascade(403));
        assert!(should_retry_without_schema(400));
        assert!(!should_retry_without_schema(429));
    }

    #[test]
    fn detects_audio_mime_from_magic_bytes() {
        assert_eq!(audio_mime_from_bytes(&[0x1A, 0x45, 0xDF, 0xA3, 0x01]), Some("audio/webm"));
        assert_eq!(audio_mime_from_bytes(b"OggS\x00\x02"), Some("audio/ogg"));
        assert_eq!(audio_mime_from_bytes(b"RIFF\x00\x00\x00\x00WAVE"), Some("audio/wav"));
        assert_eq!(audio_mime_from_bytes(b"ID3\x04\x00"), Some("audio/mpeg"));
        assert_eq!(audio_mime_from_bytes(&[0, 0, 0, 24, b'f', b't', b'y', b'p', b'M', b'4', b'A', b' ']), Some("audio/mp4"));
        assert_eq!(audio_mime_from_bytes(b"plain text"), None);
    }

    #[test]
    fn parses_transcript_segments_with_offsets_and_clamping() {
        let payload = json!({
            "segments": [
                { "startSec": 0.0, "endSec": 4.2, "text": "  Hola clase.  " },
                { "startSec": 1.0, "endSec": 8.0, "text": "" },
                { "startSec": 3.0, "endSec": 25.0, "text": "Revisemos el capítulo." }
            ]
        });
        let segs = parse_transcript_segments(&payload, 600.0, 615.0);
        assert_eq!(segs.len(), 2);
        assert_eq!(segs[0]["startSec"], 600.0);
        assert_eq!(segs[0]["endSec"], 604.2);
        assert_eq!(segs[0]["text"], "Hola clase.");
        assert_eq!(segs[1]["startSec"], 604.2);
        assert_eq!(segs[1]["endSec"], 615.0);
        assert_eq!(segs[1]["text"], "Revisemos el capítulo.");
    }
}
