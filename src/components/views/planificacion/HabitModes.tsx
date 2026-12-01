import React,{useState} from 'react';
import {Droplets,Dumbbell,Minus,Plus,Sparkles} from 'lucide-react';
import {useAppSlice} from '../../../store/AppContext';
import { habitMetrics } from '../../../lib/habitMetrics';

/**
 * Medidores diarios de agua y ejercicio. La activacion de estas metricas vive
 * en Ajustes (categoria Planificador); aqui solo se registra el progreso.
 */
export default function HabitModes({date}:{date:string}){
  const a=useAppSlice(['habits','updateHabit','recordHabitMetric']);
  return <section className="habit-modes" aria-label="Medidores de agua y ejercicio">
   <div className="habit-metric-grid">
    {a.habits.map(h=>{
     const kind = h.metricKind;
     if (!kind || h.isArchived) return null;
     const water=kind==='water',mode=habitMetrics[kind];
     const goal=Math.max(1,h.dailyGoal||mode.goal),value=h.amountOn?.[date]||0,step=water?1:5;
     const done=value>=goal,percent=Math.min(100,Math.round(value/goal*100));
     return <article key={h.id} data-kind={h.metricKind} data-complete={done} style={{'--habit-fill':`${percent}%`} as React.CSSProperties}>
      <div className="habit-meter" aria-hidden="true">{water?<Droplets size={30}/>:<Dumbbell size={30}/>}<span className="habit-meter-fill"/></div>
      <div className="habit-metric-body">
       <strong>{h.name}</strong>
       <p><output>{value}</output><span className="habit-metric-goal">/ {goal} {mode.unit}</span>{done&&<span className="habit-metric-done"><Sparkles size={12}/>Completado</span>}</p>
       <div className="habit-progress" role="progressbar" aria-label={'Progreso de '+h.name} aria-valuenow={Math.min(goal,value)} aria-valuemin={0} aria-valuemax={goal}><span style={{width:percent+'%'}}/></div>
       <label className="habit-goal">Meta personal<input aria-label={'Meta de '+h.name} type="number" min="1" max={water?30:300} value={goal} onChange={e=>{const n=Number(e.target.value);if(n>=1&&n<=(water?30:300)){a.updateHabit(h.id,{dailyGoal:n,completedOn:value>=n?[...new Set([...h.completedOn,date])]:h.completedOn.filter(d=>d!==date)});}}}/><span>{mode.unit}</span></label>
      </div>
      <div className="habit-metric-actions">
       <button type="button" aria-label={'Restar '+h.name} title={'Restar '+step+' '+mode.unit} onClick={()=>a.recordHabitMetric(kind,date,-step,h.id)} disabled={value===0}><Minus size={15}/></button>
       <button type="button" className="habit-metric-add" aria-label={'Registrar '+h.name} title={'Añadir '+step+' '+mode.unit} onClick={()=>a.recordHabitMetric(kind,date,step,h.id)}><Plus size={15}/><span>{step}</span></button>
      </div>
     </article>;
    })}
   </div>
   {!a.habits.some(h=>h.metricKind&&!h.isArchived)&&<p className="habit-empty">Activa el agua o el ejercicio en Ajustes · Planificador para registrar tu cantidad diaria y aprender de tu ritmo.</p>}
  </section>;
}
