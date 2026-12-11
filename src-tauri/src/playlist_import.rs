use serde_json::{json,Value};
use std::time::Duration;
use tokio::sync::Semaphore;
static IMPORTS:Semaphore=Semaphore::const_new(1);
fn best_spotify_cover(entity:&Value,oembed_cover:&str)->String{
 if let Some(imgs)=entity["visualIdentity"]["image"].as_array(){
  if let Some(best)=imgs.iter().filter_map(|v|{
   let url=v["url"].as_str()?;
   if url.is_empty(){return None;}
   let area=v["maxWidth"].as_u64().unwrap_or(0).saturating_mul(v["maxHeight"].as_u64().unwrap_or(0));
   Some((area,url))
  }).max_by_key(|(area,_)|*area){
   return best.1.to_string();
  }
  if let Some(first)=imgs.first().and_then(|v|v["url"].as_str()).filter(|s|!s.is_empty()){
   return first.to_string();
  }
 }
 if let Some(c)=entity["coverArt"]["sources"].as_array().and_then(|v|v.first()).and_then(|v|v["url"].as_str()).filter(|s|!s.is_empty()){
  return c.to_string();
 }
 oembed_cover.to_string()
}
fn spotify_embed(html:&str,id:&str,kind:&str,url:&str,transport:&str,elapsed:u128,oembed_cover:&str)->Result<Value,String>{
 let marker=html.find("id=\"__NEXT_DATA__\"").ok_or("Spotify no publicó el listado en esta vista. No se inventarán canciones.")?;
 let rest=&html[marker..];let begin=rest.find('>').ok_or("Vista pública de Spotify no válida")?+1;
 let end=rest[begin..].find("</script>").ok_or("Vista pública de Spotify incompleta")?+begin;
 let root:Value=serde_json::from_str(&rest[begin..end]).map_err(|_|"No se pudieron leer los metadatos públicos de Spotify")?;
 let entity=&root["props"]["pageProps"]["state"]["data"]["entity"];
 if entity["type"]!=kind||entity["id"]!=id{return Err("Spotify devolvió otra colección; no se importó".into());}
 let cover=best_spotify_cover(entity,oembed_cover);
 if kind == "track" {
  let title = entity["name"].as_str().or_else(|| entity["title"].as_str()).unwrap_or_default();
  let artists = spotify_artist_names(entity);
  if title.is_empty() || artists.is_empty() { return Err("Spotify no entregó los créditos de esta canción".into()); }
  return Ok(spotify_track(id, title, &artists, entity["duration"].as_f64().unwrap_or(0.0), &cover, None));
 }
 let rows=entity["trackList"].as_array().ok_or("Spotify no publicó canciones accesibles para esta colección")?;
 let entries:Vec<Value>=rows.iter().take(1000).filter_map(|row|{
  if row["entityType"]!="track"||row["isPlayable"]==false{return None;}
  let track=row["uri"].as_str()?.strip_prefix("spotify:track:")?;
  if track.len()!=22||!track.chars().all(|c|c.is_ascii_alphanumeric()){return None;}
  let row_cover=row["coverArt"]["sources"].as_array().and_then(|v|v.first()).and_then(|v|v["url"].as_str())
   .or_else(||row["image"]["url"].as_str())
   .filter(|s|!s.is_empty())
   .unwrap_or(if kind == "album" { cover.as_str() } else { "" });
  Some(json!({"id":format!("spotify:{track}"),"title":row["title"].as_str()?,"channel":row["subtitle"].as_str()?,"duration":row["duration"].as_f64().unwrap_or(0.0)/1000.0,"thumbnail":row_cover,"webpage_url":format!("https://open.spotify.com/track/{track}")}))
 }).collect();
 let title=entity["name"].as_str().unwrap_or(if kind=="album"{"Álbum de Spotify"}else{"Lista de Spotify"});
 Ok(json!({"id":id,"title":title,"thumbnail":cover,"webpage_url":url,"service":"spotify","kind":kind,"entries":entries,"playlist_count":entity["totalCount"].as_u64().unwrap_or(0),"diagnostics":{"provider":format!("Spotify público · {}",if kind=="album"{"álbum"}else{"lista"}),"transport":transport,"pages":1,"elapsedMs":elapsed,"totalKnown":entity["totalCount"].is_u64(),"note":"Listado publicado en la vista pública. Spotify puede mostrar solo una parte de la colección."}}))
}
fn identity(value:&str)->Result<(&'static str,&'static str,String),String>{
 let url=reqwest::Url::parse(value).map_err(|_|"Enlace de lista no válido")?;
 if url.scheme()!="https"||!url.username().is_empty()||url.password().is_some()||url.port().is_some(){return Err("Usa un enlace HTTPS sin credenciales".into());}
 if matches!(url.host_str(),Some("www.youtube.com"|"youtube.com"|"music.youtube.com")){
  let id=url.query_pairs().find(|(k,_)|k=="list").map(|(_,v)|v.into_owned()).filter(|v|v.len()>=3&&v.len()<=160&&v.chars().all(|c|c.is_ascii_alphanumeric()||c=='_'||c=='-')).ok_or("Enlace de lista de YouTube no válido")?;
  return Ok((if url.host_str()==Some("music.youtube.com"){"youtubeMusic"}else{"youtube"},"playlist",id));
 }
 let parts:Vec<_>=url.path_segments().ok_or("Enlace de lista no válido")?.collect();
 let kind:&'static str=match parts.iter().find(|v|matches!(**v,"playlist"|"album"|"artist"|"track")){Some(v) if *v=="playlist"=>"playlist",Some(v) if *v=="album"=>"album",Some(v) if *v=="artist"=>"artist",Some(_) if url.host_str()==Some("open.spotify.com")=>"track",_=>return Err("Pega un enlace a una canción o colección compatible".into())};
 let id=parts.get(parts.iter().position(|v|*v==kind).unwrap()+1).filter(|id|!id.is_empty()&&id.len()<=64&&id.chars().all(|c|c.is_ascii_alphanumeric())).ok_or("Identificador de colección no válido")?.to_string();
 match url.host_str(){
  Some("www.deezer.com"|"deezer.com") if id.chars().all(|c|c.is_ascii_digit())=>Ok(("deezer",kind,id)),
  Some("open.spotify.com") if kind != "track" || id.len()==22=>Ok(("spotify",kind,id)),
  _=>Err("Este servicio no está disponible para importar colecciones".into())
 }
}

fn spotify_artist_names(track: &Value) -> String {
 track["artists"].as_array().into_iter().flatten().filter_map(|artist| artist["name"].as_str()).collect::<Vec<_>>().join(", ")
}

fn spotify_track(id: &str, title: &str, artists: &str, duration_ms: f64, cover: &str, popularity: Option<u64>) -> Value {
 json!({"id":format!("spotify:{id}"),"title":title,"channel":artists,"duration":duration_ms / 1000.0,
        "thumbnail":cover,"webpage_url":format!("https://open.spotify.com/track/{id}"),"popularity":popularity})
}

fn api_spotify_track(track: &Value) -> Option<Value> {
 if track["type"] != "track" || track["is_local"] == true { return None; }
 let id = track["id"].as_str().filter(|id| id.len() == 22 && id.bytes().all(|c| c.is_ascii_alphanumeric()))?;
 let title = track["name"].as_str().filter(|s| !s.is_empty())?;
 let artists = spotify_artist_names(track);
 if artists.is_empty() { return None; }
 let isrc = track["external_ids"]["isrc"].as_str().unwrap_or_default();
 let album = track["album"]["name"].as_str().unwrap_or_default();
 let mut item = spotify_track(id, title, &artists, track["duration_ms"].as_f64().unwrap_or_default(),
   track["album"]["images"][0]["url"].as_str().unwrap_or_default(), track["popularity"].as_u64());
 item["isrc"] = json!(isrc);
 item["album"] = json!(album);
 Some(item)
}

fn spotify_client(proxy_mode: Option<&str>, proxy_url: Option<&str>) -> Result<reqwest::Client, String> {
 crate::music_network::apply_proxy(reqwest::Client::builder().https_only(true).timeout(Duration::from_secs(12))
  .connect_timeout(Duration::from_secs(6)).redirect(reqwest::redirect::Policy::none()), proxy_mode, proxy_url)?
  .build().map_err(|_| "No se pudo preparar la conexión de música".into())
}

#[tauri::command]
pub async fn search_spotify_tracks(window: tauri::WebviewWindow, query: String, access_token: Option<String>,
 proxy_mode: Option<String>, proxy_url: Option<String>) -> Result<Vec<Value>, String> {
 if window.label() != "main" { return Err("Ventana no permitida".into()); }
 let query = query.trim();
 let manual = access_token.as_deref().map(str::trim).filter(|t| !t.is_empty()).map(str::to_owned);
 let token = if let Some(t) = manual {
  t
 } else {
  crate::spotify_account::active_access_token(&window, proxy_mode.as_deref(), proxy_url.as_deref()).await
   .ok_or("Conecta Spotify con OAuth o introduce un token de acceso válido")?
 };
 if !(2..=200).contains(&query.chars().count()) { return Err("Escribe entre 2 y 200 caracteres".into()); }
 if token.is_empty() || token.len() > 4096 || token.chars().any(char::is_whitespace) { return Err("Introduce un token de acceso válido de Spotify".into()); }
 let client = spotify_client(proxy_mode.as_deref(), proxy_url.as_deref())?;
 let url = reqwest::Url::parse_with_params("https://api.spotify.com/v1/search", &[("q", query), ("type", "track"), ("limit", "10")])
  .map_err(|_| "Búsqueda de Spotify no válida")?;
 let result = get(&client, url.to_string(), Some(&token)).await?;
 Ok(result["tracks"]["items"].as_array().into_iter().flatten().filter_map(api_spotify_track).collect())
}

async fn resolve_spotify_short_link(client: &reqwest::Client, url: &str) -> Result<String, String> {
 let parsed = reqwest::Url::parse(url).map_err(|_| "Enlace de Spotify no válido")?;
 if parsed.host_str() != Some("spotify.link") { return Ok(url.to_owned()); }
 if parsed.scheme() != "https" || !parsed.username().is_empty() || parsed.password().is_some() || parsed.port().is_some() {
  return Err("El enlace corto de Spotify no es válido".into());
 }
 let response = client.get(parsed).send().await.map_err(|_| "No se pudo abrir el enlace corto de Spotify")?;
 if !response.status().is_redirection() { return Err("Spotify no pudo resolver este enlace corto".into()); }
 let location = response.headers().get(reqwest::header::LOCATION).and_then(|value| value.to_str().ok()).ok_or("Enlace corto incompleto")?;
 let (service,kind,id) = identity(location)?;
 if service != "spotify" { return Err("El enlace corto no lleva a Spotify".into()); }
 Ok(format!("https://open.spotify.com/{kind}/{id}"))
}
const PLAYLIST_AUTH_REQUIRED: &str = "El servicio requiere autorización válida para esta lista.";
const PLAYLIST_NOT_FOUND: &str = "El servicio no pudo entregar la lista (HTTP 404)";

async fn get(client:&reqwest::Client,url:String,token:Option<&str>)->Result<Value,String>{
 let mut request=client.get(url);if let Some(token)=token{request=request.bearer_auth(token);}
 let mut response=request.send().await.map_err(|_|"No se pudo conectar con el servicio de listas")?;
 match response.status().as_u16(){401|403=>return Err(PLAYLIST_AUTH_REQUIRED.into()),404=>return Err(PLAYLIST_NOT_FOUND.into()),429=>return Err("El servicio alcanzó su límite de consultas. Espera antes de reintentar.".into()),200=>{},_=>return Err(format!("El servicio no pudo entregar la lista (HTTP {})",response.status().as_u16()))}
 let mut bytes=Vec::new();while let Some(chunk)=response.chunk().await.map_err(|_|"La lectura de la lista se interrumpió")?{if bytes.len()+chunk.len()>2*1024*1024{return Err("La página de la lista supera el límite de lectura".into());}bytes.extend_from_slice(&chunk);}
 let value:Value=serde_json::from_slice(&bytes).map_err(|_|"El servicio no entregó datos de lista válidos")?;
 if value.get("error").is_some(){return Err("La lista no es pública o el servicio no permite consultarla".into());}Ok(value)
}
fn deezer_entry(row:&Value,fallback_cover:&str)->Option<Value>{
 let title=row["title"].as_str().unwrap_or("");if title.is_empty(){return None;}
 let artist=row["artist"]["name"].as_str().unwrap_or("").to_string();
 let cover=row["album"]["cover_big"].as_str()
  .or_else(||row["album"]["cover_xl"].as_str())
  .or_else(||row["album"]["cover_medium"].as_str())
  .filter(|s|!s.is_empty())
  .unwrap_or(fallback_cover);
 Some(json!({"id":format!("deezer:{}",row["id"].as_str().map(str::to_owned).unwrap_or_else(||row["id"].to_string())),"title":title,"channel":artist,"duration":row["duration"].as_f64().unwrap_or(0.0),"thumbnail":cover,"webpage_url":row["link"].as_str().unwrap_or("")}))
}

fn spotify_next_offset(page: &Value, offset: usize, rows: usize) -> Result<Option<usize>, String> {
 if page["next"].is_null() { return Ok(None); }
 let next = page["next"].as_str().and_then(|url| reqwest::Url::parse(url).ok());
 let next_offset = next.as_ref().and_then(|url| {
  url.query_pairs().find(|(name, _)| name == "offset").and_then(|(_, value)| value.parse::<usize>().ok())
 });
 next_offset.filter(|next| rows != 0 && *next > offset && *next < 10_000)
  .map(Some).ok_or_else(|| "Spotify indicó otra página, pero no se pudo continuar la lectura de la colección.".into())
}

async fn spotify_collection(
 client: &reqwest::Client, id: &str, kind: &str, url: &str, token: &str, transport: &str,
 started: std::time::Instant,
) -> Result<Value, String> {
 let album = kind == "album";
 let base = format!("https://api.spotify.com/v1/{}s/{id}", kind);
 let root = get(client, base.clone(), Some(token)).await?;
 let name = root["name"].as_str().unwrap_or("Colección importada");
 let cover = root["images"][0]["url"].as_str().unwrap_or("");
 let mut total = root["items"]["total"].as_u64().or_else(|| root["tracks"]["total"].as_u64());
 let mut entries = Vec::new();
 let mut offset = 0;
 let mut pages = 0;
 let mut route = if album { "tracks" } else { "items" };
 loop {
  let data = match get(client, format!("{base}/{route}?limit=50&offset={offset}"), Some(token)).await {
   Err(error) if error == PLAYLIST_NOT_FOUND && offset == 0 && route == "items" => {
    route = "tracks";
    continue;
   }
   result => result?,
  };
  let rows = data["items"].as_array().ok_or("Spotify no devolvió las pistas de la colección.")?;
  total = data["total"].as_u64().or(total);
  entries.extend(rows.iter().filter_map(|row| {
   let mut entry = api_spotify_track(row.get("item").or_else(|| row.get("track")).unwrap_or(row))?;
   if album { entry["album"] = json!(name); entry["thumbnail"] = json!(cover); }
   Some(entry)
  }));
  pages += 1;
  let Some(next) = spotify_next_offset(&data, offset, rows.len())? else { break; };
  offset = next;
 }
 let count = total.unwrap_or(entries.len() as u64);
 Ok(json!({"id":id,"service":"spotify","kind":kind,"title":name,
  "thumbnail":cover,"webpage_url":url,"entries":entries,"playlist_count":count,
  "diagnostics":{"provider":if album {"Spotify · álbum"} else {"Spotify · lista"},"transport":transport,"pages":pages,"elapsedMs":started.elapsed().as_millis()}}))
}
#[tauri::command]
pub async fn read_external_playlist(window:tauri::WebviewWindow,url:String,access_token:Option<String>,proxy_mode:Option<String>,proxy_url:Option<String>)->Result<Value,String>{
 if window.label()!="main"{return Err("Ventana no permitida".into());}
 let manual = access_token.filter(|v| !v.trim().is_empty());
 let resolved_token = if manual.is_some() {
  manual
 } else if url.contains("spotify") {
  crate::spotify_account::active_access_token(&window, proxy_mode.as_deref(), proxy_url.as_deref()).await
 } else {
  None
 };
 read_playlist(url,resolved_token,proxy_mode,proxy_url).await
}
async fn read_playlist(url:String,access_token:Option<String>,proxy_mode:Option<String>,proxy_url:Option<String>)->Result<Value,String>{
 let token=access_token.as_deref().filter(|v|!v.is_empty());
 let _permit=IMPORTS.try_acquire().map_err(|_|"Ya se está consultando una lista; espera a que termine")?;
 if token.is_some_and(|v|v.len()>4096||v.chars().any(char::is_control)){return Err("Autorización no válida".into());}
 let timeout = if token.is_some() && url.contains("spotify") { 180 } else { 75 };
 tokio::time::timeout(Duration::from_secs(timeout),async{
  let started=std::time::Instant::now();
  let client=spotify_client(proxy_mode.as_deref(),proxy_url.as_deref())?;
  let url=resolve_spotify_short_link(&client,&url).await?;
  let (service,kind,id)=identity(&url)?;
  if matches!(service,"youtube"|"youtubeMusic"){return Err("Las listas de YouTube se revisan con el extractor nativo.".into());}
  if service=="spotify"&&kind=="artist"{return Err("Pega una canción, un álbum o una lista de Spotify.".into());}
  if service=="spotify"{
   let transport = proxy_mode.as_deref().unwrap_or("system");
   let denied = if let Some(token) = token.filter(|_| matches!(kind, "playlist" | "album")) {
    match spotify_collection(&client, &id, kind, &url, token, transport, started).await {
     Ok(list) => return Ok(list),
     Err(error) if error == PLAYLIST_AUTH_REQUIRED || error == PLAYLIST_NOT_FOUND => Some(error),
     Err(error) => return Err(error),
    }
   } else { None };
   let public = async {
   // Official public oEmbed API confirms the entity; the public embed publishes
   // its own track list. No cookies, anonymous-token minting or access bypass.
   let query=reqwest::Url::parse_with_params("https://open.spotify.com/oembed",&[("url",url.as_str())]).map_err(|_|"Enlace no válido")?;
   let meta=get(&client,query.to_string(),None).await?;
   if meta["provider_name"]!="Spotify"{return Err("El enlace no corresponde a Spotify".into());}
   let oembed_cover=meta["thumbnail_url"].as_str().unwrap_or("");
   let embed_kind=kind;
   let mut response=client.get(format!("https://open.spotify.com/embed/{}/{}",embed_kind,id)).send().await.map_err(|_|"No se pudo leer la vista pública de Spotify")?;
   if response.status()!=reqwest::StatusCode::OK{return Err("Spotify no permite leer esta colección públicamente. Revisa el enlace o conecta tu cuenta en Descargas.".into());}
   let mut bytes=Vec::new();while let Some(chunk)=response.chunk().await.map_err(|_|"La vista pública de Spotify se interrumpió")?{if bytes.len()+chunk.len()>2*1024*1024{return Err("La vista de Spotify supera el límite de lectura".into());}bytes.extend_from_slice(&chunk);}
   spotify_embed(&String::from_utf8_lossy(&bytes),&id,embed_kind,&url,transport,started.elapsed().as_millis(),oembed_cover)
   };
   return public.await.map_err(|error| denied.unwrap_or(error));
  }
  if service=="deezer"&&kind=="artist"{
   let root=get(&client,format!("https://api.deezer.com/artist/{id}"),None).await?;
   let albums=get(&client,format!("https://api.deezer.com/artist/{id}/albums?limit=25"),None).await?;
   let list=albums["data"].as_array().cloned().unwrap_or_default();
   let cover=root["picture_big"].as_str().or_else(||root["picture_medium"].as_str()).unwrap_or("");
   let mut entries=Vec::new();let mut pages=0;
   for album in list.iter().take(3){
    let album_id=album["id"].as_str().map(str::to_owned).unwrap_or_else(||album["id"].to_string());if album_id.is_empty()||album_id=="null"{continue;}
    let album_cover=album["cover_big"].as_str().or_else(||album["cover_medium"].as_str()).unwrap_or(cover);
    let tracks=get(&client,format!("https://api.deezer.com/album/{album_id}/tracks?limit=100"),None).await?;
    let rows=tracks["data"].as_array().cloned().unwrap_or_default();
    for row in rows{ if let Some(entry)=deezer_entry(&row,album_cover){entries.push(entry);} }
    pages+=1;if entries.len()>=150{break;}
   }
   return Ok(json!({"id":id,"service":"deezer","kind":"artist","title":root["name"].as_str().unwrap_or("Artista de Deezer"),"thumbnail":cover,"webpage_url":url,"entries":entries,"playlist_count":entries.len() as u64,"diagnostics":{"provider":"Deezer · artista","transport":proxy_mode.as_deref().unwrap_or("system"),"pages":pages,"elapsedMs":started.elapsed().as_millis(),"note":"Se listan los primeros álbumes públicos del artista."}}));
  }
  if service=="deezer"&&kind=="album"{
   let root=get(&client,format!("https://api.deezer.com/album/{id}"),None).await?;
   let cover=root["cover_big"].as_str().or_else(||root["cover_xl"].as_str()).or_else(||root["cover_medium"].as_str()).unwrap_or("");
   let tracks=get(&client,format!("https://api.deezer.com/album/{id}/tracks?limit=100"),None).await?;
   let rows=tracks["data"].as_array().cloned().unwrap_or_default();
   let entries:Vec<Value>=rows.iter().filter_map(|row|deezer_entry(row,cover)).collect();
   return Ok(json!({"id":id,"service":"deezer","kind":"album","title":root["title"].as_str().unwrap_or("Álbum de Deezer"),"thumbnail":cover,"webpage_url":url,"entries":entries,"playlist_count":root["nb_tracks"].as_u64().unwrap_or(entries.len() as u64),"diagnostics":{"provider":"Deezer · álbum","transport":proxy_mode.as_deref().unwrap_or("system"),"pages":1,"elapsedMs":started.elapsed().as_millis()}}));
  }
  let root=get(&client,format!("https://api.deezer.com/playlist/{id}"),None).await?;
  let root_cover=root["picture_big"].as_str().or_else(||root["picture_medium"].as_str()).unwrap_or("");
  let total=root["nb_tracks"].as_u64().unwrap_or(0);
  let mut entries=Vec::new();let mut page=0;
  loop {
   let data=get(&client,format!("https://api.deezer.com/playlist/{id}/tracks?limit=100&index={}",page*100),None).await?;
   let rows=data["data"].as_array().ok_or("La lista no contiene canciones accesibles")?;
   entries.extend(rows.iter().filter_map(|row| deezer_entry(row, root_cover)));
   page+=1;if data["next"].is_null()||rows.is_empty()||page>=20{break;}
  }
  Ok(json!({"id":id,"service":service,"kind":"playlist","title":root["title"].as_str().unwrap_or("Lista importada"),"thumbnail":root_cover,"webpage_url":url,"entries":entries,"playlist_count":total,"diagnostics":{"provider":service,"transport":proxy_mode.as_deref().unwrap_or("system"),"pages":page,"elapsedMs":started.elapsed().as_millis()}}))
 }).await.map_err(|_|"La consulta de lista agotó el tiempo de espera; no se ha guardado una lista parcial".to_string())?
}

#[cfg(test)]
mod spotify_track_tests {
 use super::*;

 #[test]
 fn spotify_pagination_advances_beyond_a_thousand_tracks() {
   let page = |offset| json!({"next":format!("https://api.spotify.com/v1/playlists/list/items?limit=50&offset={offset}")});
   assert_eq!(spotify_next_offset(&page(1_050), 1_000, 50).unwrap(), Some(1_050));
   assert_eq!(spotify_next_offset(&json!({"next":null}), 9_950, 50).unwrap(), None);
   assert!(spotify_next_offset(&page(1_000), 1_000, 50).is_err());
   assert!(spotify_next_offset(&page(1_050), 1_000, 0).is_err());
 }

 #[test]
 fn public_track_preserves_credits_duration_and_cover() {
   let id = "4uLU6hMCjMI75M1A2tKUQC";
   let url = format!("https://open.spotify.com/intl-es/track/{id}?si=abc");
   assert_eq!(identity(&url).unwrap(), ("spotify", "track", id.to_owned()));
   let entity = json!({"id":id,"type":"track","name":"Never Gonna Give You Up",
     "artists":[{"name":"Rick Astley"}],"duration":213573,
     "visualIdentity":{"image":[{"url":"https://i.scdn.co/image/small","maxWidth":64,"maxHeight":64},
       {"url":"https://i.scdn.co/image/official","maxWidth":640,"maxHeight":640}]}});
   let props = json!({"props":{"pageProps":{"state":{"data":{"entity":entity}}}}});
   let html = format!("<script id=\"__NEXT_DATA__\">{props}</script>");
   let result = spotify_embed(&html,id,"track",&url,"system",0,"").unwrap();
   assert_eq!(result["channel"], "Rick Astley");
   assert_eq!(result["duration"], 213.573);
   assert_eq!(result["thumbnail"], "https://i.scdn.co/image/official");
   assert_eq!(result["webpage_url"], format!("https://open.spotify.com/track/{id}"));
   assert!(spotify_embed(&html,"0000000000000000000000","track",&url,"system",0,"").is_err());
 }

 #[test]
 fn spotify_search_uses_only_catalog_tracks() {
   let base = json!({"id":"4uLU6hMCjMI75M1A2tKUQC","type":"track","name":"Song",
     "artists":[{"name":"Artist"}],"duration_ms":213573,"popularity":82,
     "album":{"images":[{"url":"https://i.scdn.co/image/cover"}]}});
   assert_eq!(api_spotify_track(&base).unwrap()["popularity"], 82);
   let mut episode = base.clone(); episode["type"] = json!("episode");
   assert!(api_spotify_track(&episode).is_none());
   let mut local = base; local["is_local"] = json!(true);
   assert!(api_spotify_track(&local).is_none());
 }

 #[tokio::test]
 #[ignore = "consulta pública en vivo"]
 async fn public_spotify_song_link() {
   let url = "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC".to_owned();
   let result = read_playlist(url,None,None,None).await.unwrap();
   assert_eq!(result["channel"], "Rick Astley");
   assert!(result["thumbnail"].as_str().unwrap().starts_with("https://"));
 }
}
#[cfg(test)]mod tests{use super::*;#[test]fn fixed_services_only(){assert_eq!(identity("https://www.deezer.com/es/playlist/908622995").unwrap(),("deezer","playlist","908622995".into()));assert_eq!(identity("https://open.spotify.com/playlist/abc123").unwrap().0,"spotify");assert_eq!(identity("https://www.deezer.com/es/album/123456").unwrap(),("deezer","album","123456".into()));assert_eq!(identity("https://www.deezer.com/es/artist/123456").unwrap(),("deezer","artist","123456".into()));assert_eq!(identity("https://open.spotify.com/album/abc123").unwrap(),("spotify","album","abc123".into()));for s in ["http://deezer.com/playlist/1","https://evil.example/playlist/1","https://api.deezer.com/playlist/1","https://name:pass@deezer.com/playlist/1","https://deezer.com/playlist/../../x"]{assert!(identity(s).is_err());}}}

#[cfg(test)]mod public_tests{
 use super::*;
 #[test]fn public_list_is_bound_to_entity_and_tracks(){
  let entity=json!({"type":"playlist","id":"list1","name":"Mi lista","trackList":[
   {"entityType":"track","uri":"spotify:track:0123456789012345678901","title":"Colaboración","subtitle":"Uno, Dos","duration":180000,"isPlayable":true},
   {"entityType":"track","uri":"spotify:track:0123456789012345678902","title":"Bloqueada","subtitle":"Uno","isPlayable":false},
   {"entityType":"episode","uri":"spotify:episode:0123456789012345678901"}
  ]});
  let html=format!("<script id=\"__NEXT_DATA__\" type=\"application/json\">{}</script>",json!({"props":{"pageProps":{"state":{"data":{"entity":entity}}}}}));
  let value=spotify_embed(&html,"list1","playlist","https://open.spotify.com/playlist/list1","system",10,"https://i.scdn.co/image/albumcover").unwrap();
  assert_eq!(value["entries"].as_array().unwrap().len(),1);
  assert_eq!(value["entries"][0]["channel"],"Uno, Dos");assert_eq!(value["entries"][0]["duration"],180.0);
  assert_eq!(value["thumbnail"],"https://i.scdn.co/image/albumcover");
  assert_eq!(value["entries"][0]["thumbnail"],"");
  assert_eq!(value["diagnostics"]["totalKnown"],false);
  assert!(spotify_embed(&html,"different","playlist","","system",0,"").is_err());assert!(spotify_embed("no data","list1","playlist","","system",0,"").is_err());
 }
 #[tokio::test]#[ignore="Requires live public services"]async fn open_playlist_services(){
  for url in ["https://www.deezer.com/playlist/908622995","https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M"]{
   let result=read_playlist(url.into(),None,Some("system".into()),None).await;
   match result {Ok(value)=>{println!("PUBLIC {}: {} rows; {}",url,value["entries"].as_array().unwrap().len(),value["diagnostics"]);assert!(!value["entries"].as_array().unwrap().is_empty());},Err(error)=>panic!("PUBLIC {url}: {error}")}
  }
 }
}
