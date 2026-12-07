import React,{useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {get} from 'idb-keyval';
import {CalendarDays,X,ChevronLeft,ChevronRight} from 'lucide-react';
import {useDialogFocus} from '../../hooks/useDialogFocus';
import {isShortcutCapturingOrCommitted} from '../../lib/commandShortcuts';
import {readScheduleShortcut,matchesScheduleShortcut,SCHEDULE_COMMAND_EVENT,SCHEDULE_SHORTCUT_EVENT} from '../../lib/scheduleShortcut';
import {
  SCHEDULE_IMAGE_CHANGE_EVENT,
  hydrateActiveScheduleImageRef,
  readActiveScheduleImageRef,
  resolveActiveScheduleImageIndex,
  saveActiveScheduleImageRef,
  type ActiveScheduleImageRef,
} from '../../lib/scheduleProfiles';
type ImageItem={id:string;title:string;dataUrl:string};
function Panel({onClose,onConfigure}:{onClose:()=>void;onConfigure:()=>void}){
 const ref=useRef<HTMLElement>(null),[images,setImages]=useState<ImageItem[]>([]),imagesRef=useRef<ImageItem[]>([]),activeRef=useRef<ActiveScheduleImageRef>(readActiveScheduleImageRef()),[index,setIndex]=useState(()=>activeRef.current.index),[loading,setLoading]=useState(true),[error,setError]=useState('');
 imagesRef.current=images;
 useDialogFocus(ref,true,onClose);
 useEffect(()=>{
  let live=true;
  const applyRef=(nextRef:ActiveScheduleImageRef)=>{
    activeRef.current=nextRef;
    const list=imagesRef.current;
    if(list.length>0)setIndex(resolveActiveScheduleImageIndex(list,nextRef));
    else setIndex(nextRef.index);
  };
  (async()=>{
   try{
    let items=await get<ImageItem[]>('owa_sched_images_v3');
    if(!items?.length){try{items=JSON.parse(localStorage.getItem('owa_sched_images_v3')||'[]');}catch{}}
    const hydratedRef=await hydrateActiveScheduleImageRef();
    if(hydratedRef)activeRef.current=hydratedRef;
    if(live){
     const safeList=Array.isArray(items)?items:[];
     imagesRef.current=safeList;
     setImages(safeList);
     setIndex(resolveActiveScheduleImageIndex(safeList,activeRef.current));
    }
   }catch{
    if(live)setError('No se pudo leer el horario guardado. Tus imágenes se conservan.');
   }finally{
    if(live)setLoading(false);
   }
  })().catch(()=>{});
  const onImageRefChanged=(ev:Event)=>{
   const detail=(ev as CustomEvent<ActiveScheduleImageRef>).detail;
   applyRef(detail&&typeof detail.index==='number'?detail:readActiveScheduleImageRef());
  };
  window.addEventListener(SCHEDULE_IMAGE_CHANGE_EVENT,onImageRefChanged);
  return()=>{
   live=false;
   window.removeEventListener(SCHEDULE_IMAGE_CHANGE_EVENT,onImageRefChanged);
  };
 },[]);
 const stepTo=(nextIdx:number)=>{
  const list=imagesRef.current;
  if(!list.length)return;
  const clamped=Math.max(0,Math.min(nextIdx,list.length-1));
  activeRef.current=saveActiveScheduleImageRef(clamped,list[clamped]?.id);
  setIndex(clamped);
 };
 const safeIdx=images.length>0?Math.max(0,Math.min(index,images.length-1)):0;
 const image=images[safeIdx];
 return createPortal(<div className="schedule-peek-backdrop" onPointerDown={e=>{if(e.target===e.currentTarget)onClose();}}><section ref={ref} className="schedule-peek schedule-peek-compact" role="dialog" aria-modal="true" aria-label="Horario rápido" tabIndex={-1} onKeyDown={e=>{if(images.length<=1)return;if(e.key==='ArrowLeft'){e.preventDefault();stepTo(safeIdx-1);}else if(e.key==='ArrowRight'){e.preventDefault();stepTo(safeIdx+1);}}}>
 <header><div><span><CalendarDays size={16}/>Horario</span><h2>{image?.title||'Tu horario a mano'}</h2></div><button aria-label="Cerrar horario" onClick={onClose}><X size={18}/></button></header>
 <div className="schedule-peek-body">{loading?<p>Cargando horario…</p>:error?<p role="alert">{error}</p>:image?<img src={image.dataUrl} alt={image.title||'Horario'} decoding="async"/>:<div className="schedule-peek-empty"><CalendarDays size={30}/><h3>Aún no hay un horario</h3><p>Añade tu imagen desde Planificador → Horario.</p><button className="btn-secondary" onClick={()=>{onClose();onConfigure();}}>Ir al planificador</button></div>}</div>
 {images.length>1&&<footer><button aria-label="Horario anterior" disabled={safeIdx===0} onClick={()=>stepTo(safeIdx-1)}><ChevronLeft size={16}/></button><span>{safeIdx+1} de {images.length}</span><button aria-label="Horario siguiente" disabled={safeIdx>=images.length-1} onClick={()=>stepTo(safeIdx+1)}><ChevronRight size={16}/></button></footer>}
 </section></div>,document.body);
}
export default function SchedulePeek({onConfigure}:{onConfigure:()=>void}){
 const [open,setOpen]=useState(false),[shortcut,setShortcut]=useState(readScheduleShortcut);
 useEffect(()=>{const changed=()=>setShortcut(readScheduleShortcut()),toggle=()=>setOpen(v=>!v);window.addEventListener(SCHEDULE_COMMAND_EVENT,toggle);window.addEventListener(SCHEDULE_SHORTCUT_EVENT,changed);return()=>{window.removeEventListener(SCHEDULE_COMMAND_EVENT,toggle);window.removeEventListener(SCHEDULE_SHORTCUT_EVENT,changed);};},[]);
 useEffect(()=>{const key=(event:KeyboardEvent)=>{if(event.defaultPrevented||!matchesScheduleShortcut(event,shortcut))return;if(isShortcutCapturingOrCommitted(event.code))return;if((event.target as Element)?.closest?.('input,textarea,[contenteditable=true],select'))return;if(document.querySelector('[role=dialog][aria-modal=true]:not(.schedule-peek):not(.angu-settings-backdrop)'))return;event.preventDefault();setOpen(v=>!v);};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[shortcut]);
 return open?<Panel onClose={()=>setOpen(false)} onConfigure={onConfigure}/>:null;
}
