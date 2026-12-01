//! Charvis uses fixed provider routes. Credentials never enter localStorage or tool context.
use serde_json::{json,Value};
use std::{collections::HashMap,sync::Mutex,time::Duration};

pub struct CharvisState{client:Result<reqwest::Client,reqwest::Error>,requests:Mutex<HashMap<String,tokio::sync::oneshot::Sender<()>>>,slots:tokio::sync::Semaphore}
impl Default for CharvisState{fn default()->Self{Self{client:reqwest::Client::builder().https_only(true).redirect(reqwest::redirect::Policy::none()).connect_timeout(Duration::from_secs(8)).timeout(Duration::from_secs(90)).pool_idle_timeout(Duration::from_secs(90)).build(),requests:Mutex::new(HashMap::new()),slots:tokio::sync::Semaphore::new(2)}}}
fn base(provider:&str)->Result<&'static str,String>{match provider{
 "openrouter"=>Ok("https://openrouter.ai/api/v1"),"opencode"=>Ok("https://opencode.ai/inference/openai/v1"),"openai"=>Ok("https://api.openai.com/v1"),"gemini"=>Ok("https://generativelanguage.googleapis.com/v1beta/openai"),"anthropic"=>Ok("https://api.anthropic.com/v1"),"deepseek"=>Ok("https://api.deepseek.com"),"kimi"=>Ok("https://api.moonshot.ai/v1"),"mistral"=>Ok("https://api.mistral.ai/v1"),"groq"=>Ok("https://api.groq.com/openai/v1"),"xai"=>Ok("https://api.x.ai/v1"),_=>Err("Proveedor de Charvis no reconocido.".into())}}
fn main_only(window:&tauri::WebviewWindow)->Result<(),String>{if window.label()=="main"{Ok(())}else{Err("Charvis solo está disponible en la ventana principal.".into())}}
fn target(provider:&str)->Result<String,String>{base(provider)?;Ok(format!("APHEKA/Charvis/{provider}"))}
#[cfg(windows)]pub(crate) fn read_key(provider:&str)->Option<String>{use windows_sys::Win32::Security::Credentials::*;let name:Vec<u16>=target(provider).ok()?.encode_utf16().chain(Some(0)).collect();let mut value=std::ptr::null_mut();unsafe{if CredReadW(name.as_ptr(),CRED_TYPE_GENERIC,0,&mut value)==0||value.is_null(){return None;}let result=if (*value).CredentialBlobSize>0&&(*value).CredentialBlobSize<=2048&&!(*value).CredentialBlob.is_null(){String::from_utf8(std::slice::from_raw_parts((*value).CredentialBlob,(*value).CredentialBlobSize as usize).to_vec()).ok()}else{None};CredFree(value.cast());result}}
#[cfg(not(windows))]pub(crate) fn read_key(_: &str)->Option<String>{None}
#[cfg(windows)]fn save_key(provider:&str,key:&str)->Result<(),String>{use windows_sys::Win32::Security::Credentials::*;let mut name:Vec<u16>=target(provider)?.encode_utf16().chain(Some(0)).collect();let mut user:Vec<u16>="APHEKA".encode_utf16().chain(Some(0)).collect();let mut bytes=key.as_bytes().to_vec();let mut value:CREDENTIALW=unsafe{std::mem::zeroed()};value.Type=CRED_TYPE_GENERIC;value.TargetName=name.as_mut_ptr();value.UserName=user.as_mut_ptr();value.CredentialBlobSize=bytes.len() as u32;value.CredentialBlob=bytes.as_mut_ptr();value.Persist=CRED_PERSIST_LOCAL_MACHINE;let saved=unsafe{CredWriteW(&value,0)}!=0;bytes.fill(0);if saved{Ok(())}else{Err("No se pudo guardar la clave en el Administrador de credenciales de Windows.".into())}}
#[cfg(not(windows))]fn save_key(_: &str,_: &str)->Result<(),String>{Err("El almacén seguro de Charvis requiere Windows.".into())}
#[tauri::command]pub fn charvis_credential(window:tauri::WebviewWindow,provider:String,action:String,api_key:Option<String>)->Result<Value,String>{main_only(&window)?;target(&provider)?;match action.as_str(){
 "status"=>{},
 "save"=>{let key=api_key.as_deref().unwrap_or_default().trim();if key.len()<8||key.len()>2048||key.chars().any(char::is_whitespace){return Err("Escribe una clave válida, sin espacios.".into());}save_key(&provider,key)?;},
 "remove"=>{#[cfg(windows)]{use windows_sys::Win32::Security::Credentials::*;let name:Vec<u16>=target(&provider)?.encode_utf16().chain(Some(0)).collect();if read_key(&provider).is_some()&&unsafe{CredDeleteW(name.as_ptr(),CRED_TYPE_GENERIC,0)}==0{return Err("No se pudo retirar la clave guardada.".into());}}},
 _=>return Err("Acción de credencial no permitida.".into())};Ok(json!({"configured":read_key(&provider).is_some()}))}
pub(crate) fn retry_seconds(header:Option<&str>,error:&Value)->u64{
 let from_header=header.and_then(|v|v.parse::<f64>().ok().filter(|s|s.is_finite()).map(|s|s.ceil().clamp(1.0,86400.0) as u64).or_else(||httpdate::parse_http_date(v).ok().map(|date|date.duration_since(std::time::SystemTime::now()).map(|d|d.as_secs()+u64::from(d.subsec_nanos()>0)).unwrap_or(1).clamp(1,86400))));
 let details=error["error"]["details"].as_array().into_iter().flatten().filter_map(|item|item["retryDelay"].as_str().and_then(|v|v.trim_end_matches('s').parse::<f64>().ok()).map(|s|s.ceil().clamp(1.0,86400.0) as u64)).max();
 from_header.into_iter().chain(details).max().unwrap_or(30)
}
pub(crate) fn error_status(error:&Value,fallback:u16)->u16{error["error"]["code"].as_u64().and_then(|v|u16::try_from(v).ok()).or_else(||error["error"]["code"].as_str().and_then(|v|v.parse().ok())).unwrap_or(if error["error"]["status"]=="RESOURCE_EXHAUSTED"||error["error"]["type"]=="rate_limit_error"||error["error"]["code"]=="rate_limit_exceeded"{429}else{fallback})}
fn provider_failure(status:u16,error:&Value,retry:Option<&str>,key:&str)->String{
 let detail=error["error"]["message"].as_str().or_else(||error["message"].as_str()).unwrap_or("").replace(key,"[clave protegida]");
 let detail=detail.chars().filter(|c|!c.is_control()).take(450).collect::<String>();
 let title=match status{400|422=>"El proveedor rechazó un parámetro del modelo.",401|403=>"El proveedor rechazó la clave o sus permisos.",402=>"El modelo requiere saldo en el proveedor.",429=>"El proveedor alcanzó su límite. Espera antes de reenviar.",404=>"El modelo o ruta seleccionados no están disponibles.",_=>"El proveedor no pudo completar la consulta."};
 format!("{title} (HTTP {status}) {}{}",if status==429{format!("[retry-after={}] ",retry_seconds(retry,error))}else{String::new()},detail)
}
async fn bounded(mut response:reqwest::Response,on_event:Option<&tauri::ipc::Channel<Value>>,key:&str)->Result<Value,String>{
 let status=response.status().as_u16();
 if !(200..300).contains(&status){
  let retry=response.headers().get(reqwest::header::RETRY_AFTER).and_then(|value|value.to_str().ok()).map(str::to_owned);
  let mut bytes=Vec::new();while let Ok(Some(chunk))=response.chunk().await{if bytes.len()+chunk.len()>16384{break;}bytes.extend_from_slice(&chunk);}
  let error=serde_json::from_slice::<Value>(&bytes).unwrap_or(Value::Null);
  return Err(provider_failure(status,&error,retry.as_deref(),key));
 }
 let streaming=response.headers().get(reqwest::header::CONTENT_TYPE).and_then(|v|v.to_str().ok()).is_some_and(|v|v.contains("text/event-stream"));
 let mut bytes=Vec::new();let mut total=0usize;
 if !streaming{while let Some(chunk)=response.chunk().await.map_err(|_|"La respuesta se interrumpió.")?{total+=chunk.len();if total>4*1024*1024{return Err("La respuesta supera el límite de Charvis.".into());}bytes.extend_from_slice(&chunk);}let value:Value=serde_json::from_slice(&bytes).map_err(|_|"El proveedor devolvió una respuesta no válida.")?;if value.get("error").is_some(){return Err(provider_failure(error_status(&value,502),&value,None,key));}return Ok(value);}
 let mut completion=crate::charvis_stream::Completion::default();let mut data=String::new();let mut last=std::time::Instant::now();
 while let Some(chunk)=response.chunk().await.map_err(|_|"La respuesta en directo se interrumpió.")?{
  total+=chunk.len();if total>4*1024*1024{return Err("La respuesta supera el límite de Charvis.".into());}bytes.extend_from_slice(&chunk);
  while let Some(end)=bytes.iter().position(|b|*b==b'\n'){
   let line=bytes.drain(..=end).collect::<Vec<_>>();let line=std::str::from_utf8(&line).map_err(|_|"El proveedor devolvió texto no válido.")?.trim_end_matches(['\r','\n']);
   if line.is_empty(){if !data.is_empty(){completion.accept(data.trim_end())?;data.clear();}}else if let Some(part)=line.strip_prefix("data:"){data.push_str(part.trim_start());data.push('\n');}
  }
  if last.elapsed()>=Duration::from_millis(100){if let Some(channel)=on_event{let _=channel.send(json!({"type":"text","text":completion.text}));}last=std::time::Instant::now();}
 }
 if !data.is_empty(){completion.accept(data.trim_end())?;}
 if let Some(channel)=on_event{let _=channel.send(json!({"type":"text","text":completion.text}));}
 completion.response()
}
fn payload_valid(operation:&str,payload:&Value)->Result<(),String>{
 if payload.to_string().len()>10*1024*1024{return Err("Los adjuntos superan el límite del mensaje.".into());}
 if operation=="chat"{let messages=payload["messages"].as_array().ok_or("Faltan los mensajes del chat.")?;if messages.is_empty()||messages.len()>100{return Err("Mensajes de Charvis fuera de los límites.".into());}let model=payload["model"].as_str().unwrap_or("");if model.is_empty()||model.len()>160{return Err("Selecciona un modelo del proveedor.".into());}}
 if operation=="transcribe"{if let Some(model)=payload["model"].as_str(){if model.len()>120||!model.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'-'|b'.'|b'_')){return Err("Modelo de transcripción no válido.".into());}}}
 Ok(())
}
fn parse_gemini_transcript(raw:&str)->Result<Value,String>{
 let cleaned=raw.trim();
 let unfenced=if let Some(rest)=cleaned.strip_prefix("```json"){rest.trim().strip_suffix("```").unwrap_or(rest).trim()}else if let Some(rest)=cleaned.strip_prefix("```"){rest.trim().strip_suffix("```").unwrap_or(rest).trim()}else{cleaned};
 if let Ok(v)=serde_json::from_str::<Value>(unfenced){if v.is_object(){return Ok(v);}}
 if let (Some(start),Some(end))=(unfenced.find('{'),unfenced.rfind('}')){if start<end{if let Ok(v)=serde_json::from_str::<Value>(&unfenced[start..=end]){if v.is_object(){return Ok(v);}}}}
 Err("El modelo no devolvió una transcripción estructurada.".into())
}
#[tauri::command]pub fn charvis_cancel(window:tauri::WebviewWindow,state:tauri::State<'_,CharvisState>,request_id:String)->Result<(),String>{main_only(&window)?;if let Some(cancel)=state.requests.lock().map_err(|_|"Consulta ocupada.")?.remove(&request_id){let _=cancel.send(());}Ok(())}
#[tauri::command]pub async fn charvis_request(window:tauri::WebviewWindow,state:tauri::State<'_,CharvisState>,provider:String,operation:String,payload:Value,request_id:String,audio:Option<Vec<u8>>,audio_base64:Option<String>,mime:Option<String>,on_event:tauri::ipc::Channel<Value>)->Result<Value,String>{
 main_only(&window)?;let endpoint=base(&provider)?;if !matches!(operation.as_str(),"models"|"chat"|"transcribe"){return Err("Operación no permitida.".into());}payload_valid(&operation,&payload)?;
 if request_id.is_empty()||request_id.len()>64||!request_id.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'-'){return Err("Identificador de consulta no válido.".into());}
 if provider=="openrouter"&&operation=="chat"{let model=payload["model"].as_str().unwrap_or_default();if model!="openrouter/free"&&!model.ends_with(":free"){return Err("Esta conexión admite únicamente modelos gratuitos de OpenRouter.".into());}}
 let key=read_key(&provider).ok_or("Guarda la clave de este proveedor en Ajustes → Sistema → Charvis.")?;
 let (sender,cancelled)=tokio::sync::oneshot::channel();{let mut pending=state.requests.lock().map_err(|_|"Consulta ocupada.")?;if pending.len()>=4||pending.contains_key(&request_id){return Err("Charvis ya tiene consultas en curso.".into());}pending.insert(request_id.clone(),sender);}
 let query=async{
  let _slot=state.slots.acquire().await.map_err(|_|"Charvis se cerró.")?;let client=state.client.as_ref().map_err(|_|"No se pudo preparar la conexión HTTPS.")?;
  if operation=="transcribe"{
   if !matches!(provider.as_str(),"gemini"|"groq"|"openai"){return Err("Selecciona Gemini, Groq u OpenAI para transcripción IA multilingüe.".into());}
   let bytes=if let Some(encoded)=audio_base64{use base64::Engine;if encoded.len()>34*1024*1024{return Err("El audio supera el límite de transporte.".into());}base64::engine::general_purpose::STANDARD.decode(encoded.trim()).map_err(|_|"El audio recibido no es válido.")?}else{audio.ok_or("No hay audio para transcribir.")?};
   if bytes.is_empty()||bytes.len()>24*1024*1024{return Err("El audio debe ocupar como máximo 24 MB.".into());}
   let kind=mime.as_deref().unwrap_or("audio/webm").split(';').next().unwrap_or("audio/webm").trim();
   let ext=match kind{"audio/webm"|"video/webm"=>"webm","audio/mp4"|"audio/x-m4a"|"video/mp4"=>"mp4","audio/mpeg"|"audio/mp3"=>"mp3","audio/wav"|"audio/x-wav"=>"wav","audio/ogg"=>"ogg","audio/flac"=>"flac",_=>return Err("Formato de audio no admitido. Usa WebM, MP3, M4A, WAV, OGG o FLAC.".into())};
   let hint=payload["prompt"].as_str().map(|p|p.chars().take(1200).collect::<String>()).unwrap_or_default();
   let lang_hint=payload["language"].as_str().map(|l|l.trim().chars().take(16).collect::<String>()).filter(|l|!l.is_empty()&&l!="auto");
   if provider=="gemini"{
    use base64::Engine;
    let model=payload["model"].as_str().filter(|m|m.starts_with("gemini-")).unwrap_or("gemini-2.5-flash");
    let url=format!("https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent");
    let b64=base64::engine::general_purpose::STANDARD.encode(&bytes);
    let sys="You are an ultra-accurate multilingual speech-to-text transcription engine. Automatically detect any spoken language or code-switching between multiple languages (Spanish, English, French, Portuguese, German, Italian, Japanese, Chinese, Korean, Arabic, etc.). Transcribe EVERY spoken word verbatim, word-for-word, preserving exact phrasing, numbers, dates, equations, technical terminology, proper nouns, hesitations when meaningful, and natural punctuation in the exact original language(s) spoken. NEVER translate, NEVER summarize, NEVER paraphrase, NEVER omit spoken words, and NEVER hallucinate words not spoken in the audio. Split the transcript into chronological timestamped segments (`startSec`, `endSec` in decimal seconds, and `text`) every sentence or natural speaker pause (roughly 6 to 22 seconds each). Output strictly valid JSON.";
    let user_msg=if hint.is_empty(){"Transcribe this audio verbatim word-for-word in the exact language(s) spoken and return JSON with fields: language, text, and segments ([{startSec, endSec, text}]).".to_string()}else{format!("Transcribe this audio verbatim word-for-word in the exact language(s) spoken and return JSON with fields: language, text, and segments ([{{startSec, endSec, text}}]). Domain/vocabulary context to recognize accurately: {hint}")};
    let body=json!({
     "systemInstruction":{"parts":[{"text":sys}]},
     "contents":[{"role":"user","parts":[{"inline_data":{"mime_type":kind,"data":b64}},{"text":user_msg}]}],
     "generationConfig":{
      "temperature":0.0,
      "responseMimeType":"application/json",
      "responseSchema":{
       "type":"OBJECT",
       "properties":{
        "language":{"type":"STRING"},
        "text":{"type":"STRING"},
        "segments":{
         "type":"ARRAY",
         "items":{
          "type":"OBJECT",
          "properties":{
           "startSec":{"type":"NUMBER"},
           "endSec":{"type":"NUMBER"},
           "text":{"type":"STRING"}
          },
          "required":["startSec","endSec","text"]
         }
        }
       },
       "required":["language","text","segments"]
      }
     }
    });
    let response=client.post(url).header("x-goog-api-key",&key).timeout(Duration::from_secs(180)).json(&body).send().await.map_err(|error|if error.is_timeout(){"La transcripción agotó el tiempo de espera. Reinténtalo."}else{"No se pudo conectar por HTTPS con Gemini."})?;
    let raw=bounded(response,None,&key).await?;
    let parts=raw["candidates"][0]["content"]["parts"].as_array().ok_or("Gemini no devolvió contenido de transcripción.")?;
    let raw_text=parts.iter().filter_map(|p|p["text"].as_str()).collect::<Vec<_>>().join("");
    let parsed=parse_gemini_transcript(&raw_text)?;
    let full_text=parsed["text"].as_str().unwrap_or("").trim().to_string();
    let detected_lang=parsed["language"].as_str().unwrap_or("auto").trim().to_string();
    let segs:Vec<Value>=parsed["segments"].as_array().into_iter().flatten().filter_map(|s|{
     let txt=s["text"].as_str()?.trim();
     if txt.is_empty(){return None;}
     let st=s["startSec"].as_f64().unwrap_or(0.0).max(0.0);
     let en=s["endSec"].as_f64().unwrap_or(st+1.0).max(st);
     Some(json!({"startSec":(st*100.0).round()/100.0,"endSec":(en*100.0).round()/100.0,"text":txt}))
    }).collect();
    return Ok(json!({"text":full_text,"segments":segs,"language":detected_lang,"engine":model}));
   }
   let model=if provider=="groq"{
    payload["model"].as_str().filter(|m|matches!(*m,"whisper-large-v3"|"whisper-large-v3-turbo")).unwrap_or("whisper-large-v3")
   }else{
    payload["model"].as_str().filter(|m|matches!(*m,"whisper-1"|"gpt-4o-transcribe"|"gpt-4o-mini-transcribe")).unwrap_or("whisper-1")
   };
   let supports_verbose=model=="whisper-1"||provider=="groq";
   let file=reqwest::multipart::Part::bytes(bytes).file_name(format!("audio.{ext}")).mime_str(kind).map_err(|_|"Audio no válido.")?;
   let mut form=reqwest::multipart::Form::new()
    .part("file",file)
    .text("model",model.to_string())
    .text("temperature","0")
    .text("response_format",if supports_verbose{"verbose_json"}else{"json"});
   if supports_verbose{form=form.text("timestamp_granularities[]","segment");}
   if let Some(lang)=lang_hint{form=form.text("language",lang);}
   if !hint.is_empty(){form=form.text("prompt",hint);}
   let response=client.post(format!("{endpoint}/audio/transcriptions")).bearer_auth(&key).timeout(Duration::from_secs(180)).multipart(form).send().await.map_err(|error|if error.is_timeout(){"La transcripción agotó el tiempo de espera. Reinténtalo."}else{"No se pudo conectar por HTTPS con el proveedor."})?;
   let raw=bounded(response,None,&key).await?;
   let full_text=raw["text"].as_str().unwrap_or("").trim().to_string();
   let detected_lang=raw["language"].as_str().unwrap_or("auto").trim().to_string();
   let segs:Vec<Value>=raw["segments"].as_array().into_iter().flatten().filter_map(|s|{
    let txt=s["text"].as_str()?.trim();
    if txt.is_empty(){return None;}
    let st=s["start"].as_f64().or_else(||s["startSec"].as_f64()).unwrap_or(0.0).max(0.0);
    let en=s["end"].as_f64().or_else(||s["endSec"].as_f64()).unwrap_or(st+1.0).max(st);
    Some(json!({"startSec":(st*100.0).round()/100.0,"endSec":(en*100.0).round()/100.0,"text":txt}))
   }).collect();
   return Ok(json!({"text":full_text,"segments":segs,"language":detected_lang,"engine":model}));
  }
  // OpenRouter's model catalog is public. Authenticate the key separately so
  // a successful catalog response is never mistaken for an authorized account.
  if provider=="openrouter"&&operation=="models"{
   let response=client.get(format!("{endpoint}/key")).bearer_auth(&key).timeout(Duration::from_secs(15)).send().await.map_err(|_|"No se pudo verificar la clave de OpenRouter por HTTPS.")?;
   let account=bounded(response,None,&key).await?;if !account["data"].is_object(){return Err("OpenRouter no confirmó esta clave API.".into());}
  }
  let path=match operation.as_str(){"models"=>"models",_=>"chat/completions"};
  let mut req=if operation=="models"{client.get(if provider=="opencode"{"https://opencode.ai/inference/v1/models".to_owned()}else{format!("{endpoint}/{path}")})}else{client.post(format!("{endpoint}/{path}"))};
  req=req.bearer_auth(&key);if provider=="anthropic"{req=req.header("x-api-key",&key).header("anthropic-version","2023-06-01");}
  if operation=="chat"{req=req.json(&payload);}else{req=req.timeout(Duration::from_secs(15));}
  bounded(req.send().await.map_err(|error|if error.is_timeout(){"La consulta agotó el tiempo de espera. Puedes volver a enviarla."}else{"No se pudo conectar por HTTPS con el proveedor."})?,Some(&on_event),&key).await
 };
 let result=tokio::select!{_=cancelled=>Err("Consulta cancelada.".into()),result=query=>result};if let Ok(mut pending)=state.requests.lock(){pending.remove(&request_id);}result
}
#[cfg(test)]mod tests{use super::*;#[test]fn fixed_routes_and_bounded_messages(){assert!(base("openai").unwrap().starts_with("https://"));assert!(base("https://evil.test").is_err());assert!(payload_valid("chat",&json!({"model":"chosen","messages":[{"role":"user","content":"test"}]})).is_ok());assert!(payload_valid("chat",&json!({"model":"chosen","messages":[],"stream":true})).is_err());assert!(payload_valid("chat",&json!({"model":"chosen","messages":[{"role":"user","content":"test"}],"stream":true})).is_ok());}}

#[cfg(test)] mod limit_tests {
 use super::*;
 #[test] fn quota_delay_preserves_header_and_gemini_retry_info(){let error=json!({"error":{"details":[{"retryDelay":"45.2s"}]}});assert_eq!(retry_seconds(Some("20"),&error),46);assert_eq!(retry_seconds(None,&json!({})),30);let date=httpdate::fmt_http_date(std::time::SystemTime::now()+Duration::from_secs(120));assert!((118..=120).contains(&retry_seconds(Some(&date),&json!({}))));}
 #[test] fn rate_errors_are_recognized_in_successful_http_streams(){assert_eq!(error_status(&json!({"error":{"code":429}}),502),429);assert_eq!(error_status(&json!({"error":{"type":"rate_limit_error"}}),502),429);assert_eq!(error_status(&json!({"error":{"status":"RESOURCE_EXHAUSTED"}}),502),429);let text=provider_failure(429,&json!({"error":{"message":"fixture-secret"}}),Some("90"),"fixture-secret");assert!(text.contains("[retry-after=90]"));assert!(!text.contains("fixture-secret"));}
 #[test] fn all_configured_providers_use_fixed_independent_routes(){for id in ["openrouter","opencode","openai","gemini","anthropic","deepseek","kimi","mistral","groq","xai"]{assert!(base(id).unwrap().starts_with("https://"));assert!(target(id).unwrap().ends_with(id));}assert_eq!(base("openrouter").unwrap(),"https://openrouter.ai/api/v1");}
}
