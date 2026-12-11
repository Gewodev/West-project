import {useEffect,useState} from 'react';
import {paletteFromImage} from '../lib/imagePalette';
type Palette=Awaited<ReturnType<typeof paletteFromImage>>;
const cache=new Map<string,Palette>(),pending=new Map<string,Promise<Palette>>();
function load(src:string){let task=pending.get(src);if(!task){task=paletteFromImage(src,true).then(value=>{if(cache.size>=50)cache.delete(cache.keys().next().value!);cache.set(src,value);return value;}).finally(()=>pending.delete(src));pending.set(src,task);}return task;}
export function useCoverPalette(src?:string,retainWhileLoading=false){
 const [palette,setPalette]=useState(()=>src?cache.get(src):undefined);
 useEffect(()=>{
  if(!src){setPalette(undefined);return;}
  if(cache.has(src)){setPalette(cache.get(src));return;}
  if(!retainWhileLoading)setPalette(undefined);
  let live=true;
  void load(src).then(value=>{if(live)setPalette(value);}).catch(()=>{if(live)setPalette(undefined);});
  return()=>{live=false;};
 },[src,retainWhileLoading]);
 return palette;
}
