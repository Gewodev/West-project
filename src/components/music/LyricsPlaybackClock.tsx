import {useEffect,useRef} from 'react';
import {globalAudio,useAppSlice} from '../../store/AppContext';
import {generalYtControl} from '../../lib/ytEngine';
import {lyricIndex,type LyricLine} from '../../lib/lyrics';

/** Playback-synced highlighting at a fixed visual cadence. */
export default function LyricsPlaybackClock({lines,duration,recordingDuration: _recordingDuration,offset,onActive,onLineProgress,enabled,youtube,trackId}:{
  lines:LyricLine[];duration:number;recordingDuration?:number;offset:number;onActive:(index:number)=>void;
  onLineProgress?:(index:number,progress:number)=>void;
  enabled:boolean;youtube:boolean;trackId:string;
}) {
  const {musicProgress}=useAppSlice(['musicProgress']);
  const progress=useRef(musicProgress);progress.current=musicProgress;
  const updateRef=useRef<()=>void>(()=>{});
  const previous=useRef(-2);
  const ytAnchorRef=useRef<{raw:number;at:number;smooth:number;lastPoll:number}>({raw:0,at:0,smooth:0,lastPoll:0});
  const audioAnchorRef=useRef<{raw:number;at:number;smooth:number}>({raw:-1,at:0,smooth:0});
  const onLineProgressRef=useRef(onLineProgress);
  onLineProgressRef.current=onLineProgress;

  useEffect(()=>{
    ytAnchorRef.current={raw:0,at:0,smooth:0,lastPoll:0};
    audioAnchorRef.current={raw:-1,at:0,smooth:0};
    let paintTimer=0;
    const cadence = onLineProgressRef.current ? 33 : 85;

    const snapAudioAnchor=()=>{
      const t=globalAudio.currentTime;
      const now=performance.now();
      if(Number.isFinite(t)&&t>=0){
        audioAnchorRef.current={raw:t,at:now,smooth:t};
      }
    };

    const readPlaybackSeconds=():number=>{
      const now=performance.now();
      if(youtube){
        const anchor=ytAnchorRef.current;
        // Poll the cross-iframe YouTube bridge at most every 240ms and smoothly interpolate via performance.now() in between.
        const shouldPoll=anchor.at===0||!enabled||(now-anchor.lastPoll>=240);
        if(!shouldPoll){
          const elapsed=Math.min(0.65,Math.max(0,(now-anchor.at)/1000));
          return Math.max(0,anchor.smooth+elapsed);
        }
        let raw=NaN;
        try {
          const t=generalYtControl.getTime?.();
          if(typeof t==='number'&&Number.isFinite(t)&&t>=0)raw=t;
        } catch {
          raw=NaN;
        }
        if(!Number.isFinite(raw)){
          return Math.max(0,progress.current*duration);
        }
        if(anchor.at===0||Math.abs(raw-anchor.raw)>0.003){
          const predicted=anchor.at===0
            ? raw
            : anchor.smooth+Math.min(0.65,Math.max(0,(now-anchor.at)/1000));
          const drift=raw-predicted;
          const nextSmooth=Math.abs(drift)>0.65||anchor.at===0?raw:predicted+drift*0.42;
          ytAnchorRef.current={raw,at:now,smooth:Math.max(0,nextSmooth),lastPoll:now};
          return ytAnchorRef.current.smooth;
        }
        ytAnchorRef.current={...anchor,lastPoll:now};
        if(enabled){
          const elapsed=Math.min(0.65,Math.max(0,(now-anchor.at)/1000));
          return Math.max(0,anchor.smooth+elapsed);
        }
        return Math.max(0,anchor.smooth);
      }

      const audioTime=globalAudio.currentTime;
      if(Number.isFinite(audioTime)&&audioTime>=0){
        const anchor=audioAnchorRef.current;
        const playing=enabled&&!globalAudio.paused&&!globalAudio.ended;
        const rate=Number.isFinite(globalAudio.playbackRate)&&globalAudio.playbackRate>0?globalAudio.playbackRate:1;
        if(!playing||anchor.raw<0){
          audioAnchorRef.current={raw:audioTime,at:now,smooth:audioTime};
          return audioTime;
        }
        if(Math.abs(audioTime-anchor.raw)>0.001){
          const predicted=anchor.smooth+Math.min(0.28,Math.max(0,(now-anchor.at)/1000))*rate;
          const drift=audioTime-predicted;
          // Snap immediately on seeks or drift > 0.22s; otherwise softly phase-lock without micro-stutter
          const nextSmooth=Math.abs(drift)>0.22?audioTime:predicted+drift*0.45;
          audioAnchorRef.current={raw:audioTime,at:now,smooth:Math.max(0,nextSmooth)};
          return audioAnchorRef.current.smooth;
        }
        const elapsed=Math.min(0.24,Math.max(0,(now-anchor.at)/1000))*rate;
        return Math.max(0,anchor.smooth+elapsed);
      }
      return Math.max(0,progress.current*duration);
    };

    const VISUAL_LEAD_SECONDS = 0.055;

    const update=()=>{
      const rawSeconds=readPlaybackSeconds();
      const activelyPlaying=enabled&&(youtube||(!globalAudio.paused&&!globalAudio.ended));
      // Exact 1:1 playback clock with subtle 55ms visual lead compensation when actively playing
      const adjusted=Math.max(0,rawSeconds+(activelyPlaying?VISUAL_LEAD_SECONDS:0)-offset);
      const nextIdx=lyricIndex(lines,adjusted);
      // Small backward hysteresis (75ms) prevents flicker at line boundaries when YT ticks jitter.
      let index=nextIdx;
      const prev=previous.current;
      if(prev>=0&&prev<lines.length&&nextIdx===prev-1&&adjusted>=lines[prev].time-0.075){
        index=prev;
      }
      if(index!==previous.current){
        previous.current=index;
        onActive(index);
      }
      const reportProgress=onLineProgressRef.current;
      if(reportProgress&&index>=0&&index<lines.length){
        const curLine=lines[index];
        const lineStart=curLine.time;
        // If enhanced LRC word timestamps are available, compute exact word-level sweep progress!
        if(curLine.words&&curLine.words.length>=2){
          const words=curLine.words;
          const totalChars=Math.max(1,curLine.text.length);
          let charAcc=0;
          let matchedProgress=0;
          for(let wi=0;wi<words.length;wi++){
            const w=words[wi];
            const wEnd=wi+1<words.length
              ? words[wi+1].time
              : (curLine.endTime&&curLine.endTime>w.time
                ? curLine.endTime
                : Math.min(lines[index+1]?.time ?? Infinity, w.time + Math.max(0.35, Math.min(1.2, w.text.length * 0.095))));
            const wLen=w.text.length+(wi+1<words.length?1:0);
            if(adjusted>=wEnd){
              charAcc+=wLen;
              matchedProgress=charAcc/totalChars;
            }else if(adjusted>=w.time){
              const frac=Math.max(0,Math.min(1,(adjusted-w.time)/Math.max(0.08,wEnd-w.time)));
              matchedProgress=(charAcc+frac*wLen)/totalChars;
              break;
            }else{
              matchedProgress=charAcc/totalChars;
              break;
            }
          }
          reportProgress(index,Math.max(0,Math.min(1,matchedProgress)));
          return;
        }

        const nextBoundary=curLine.endTime&&curLine.endTime>lineStart+0.25
          ? curLine.endTime
          : (index+1<lines.length
            ? lines[index+1].time
            : (duration>lineStart+0.35?duration:lineStart+4));
        const rawSpan=Math.max(0.35,nextBoundary-lineStart);
        const charLen=(curLine.text||'').trim().length;
        // Honor explicit LRC end marker directly; otherwise cap long instrumental gaps to natural vocal cadence.
        const effectiveSpan=curLine.endTime&&curLine.endTime>lineStart+0.25
          ? Math.max(0.35,rawSpan*0.97)
          : Math.min(rawSpan*0.94,Math.max(1.5,charLen*0.098+1.15));
        const p=Math.max(0,Math.min(1,(adjusted-lineStart)/effectiveSpan));
        reportProgress(index,p);
      }
    };

    previous.current=-2;
    updateRef.current=update;
    update();

    const snapEvents=['seeking','seeked','loadedmetadata','play','pause','ratechange','emptied'] as const;
    const onSnapAndUpdate=()=>{
      snapAudioAnchor();
      update();
    };
    if(!youtube){
      if(!enabled)globalAudio.addEventListener('timeupdate',update);
      for(const event of snapEvents)globalAudio.addEventListener(event,onSnapAndUpdate);
    }

    let cancelled=false;
    const tick=()=>{
      paintTimer=0;
      if(cancelled||document.hidden)return;
      update();
      startTick();
    };
    const startTick=()=>{
      if(cancelled||!enabled||document.hidden||paintTimer)return;
      paintTimer=window.setTimeout(tick,cadence);
    };
    const onVisibility=()=>{
      if(document.hidden){
        if(paintTimer){window.clearTimeout(paintTimer);paintTimer=0;}
      }else{
        ytAnchorRef.current.lastPoll=0;
        snapAudioAnchor();
        update();
        startTick();
      }
    };
    document.addEventListener('visibilitychange',onVisibility);
    startTick();

    return()=>{
      cancelled=true;
      document.removeEventListener('visibilitychange',onVisibility);
      if(paintTimer)window.clearTimeout(paintTimer);
      if(!youtube){
        globalAudio.removeEventListener('timeupdate',update);
        for(const event of snapEvents)globalAudio.removeEventListener(event,onSnapAndUpdate);
      }
      updateRef.current=()=>{};
    };
  },[lines,duration,offset,onActive,onLineProgress,enabled,youtube,trackId]);

  useEffect(()=>{if(!enabled)updateRef.current();},[musicProgress,enabled]);
  return null;
}

