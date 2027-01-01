import {Button} from '@/components/ui/Button';
import { useId } from 'react';
type Task = {id:string;title:string;description:string};
/** Navigation never submits or unmounts a form; each page owns its request guards. */
export function TaskNavigation({label,tasks,value,onChange}:{label:string;tasks:Task[];value:string;onChange:(id:string)=>void}){
 const id=useId(),active=tasks.find(task=>task.id===value);
 // WCAG 2.5.3 (label in name): a button shows only its title, which is its whole name. Each task description is its
 // accessible description, and the selected task's description is shown once below the navigation.
 return <div>
  <nav className="product-task-navigation" aria-label={label}>{tasks.map(task=><Button variant="secondary" key={task.id} type="button" aria-describedby={id+task.id} aria-pressed={value===task.id} onClick={()=>onChange(task.id)}><span><strong>{task.title}</strong></span></Button>)}</nav>
  <div hidden>{tasks.map(task=><span key={task.id} id={id+task.id}>{task.description}</span>)}</div>
  {active&&<p className="-mt-4 mb-4 text-[13px] text-fx-ink3">{active.description}</p>}
 </div>;
}
/** Explicit reference fallback where the existing API has no record catalogue. */
export function ReferenceField({label,value,onChange,selectedLabel,help,optional=false,disabled=false,error}:{label:string;value:string;onChange:(value:string)=>void;selectedLabel?:string;help:string;optional?:boolean;disabled?:boolean;error?:string}){
 const id=useId();return <div className="product-reference">{selectedLabel?<p className="product-selected-record"><img src="/product-icons/clipboard-list.svg" alt=""/>{selectedLabel}</p>:<p className="product-reference-hint">{optional?'Kaitan opsional':'Pilih dari alur kerja atau gunakan referensi tersimpan'}</p>}<details><summary>{selectedLabel?'Lihat atau ganti referensi':'Gunakan referensi tersimpan'}</summary><label htmlFor={id}>{label}</label><input id={id} disabled={disabled} aria-invalid={!!error} value={value} onChange={e=>onChange(e.target.value)} aria-describedby={id+'-help'+(error?' '+id+'-error':'')} autoComplete="off"/><p id={id+'-help'}>{help}</p></details>{error&&<p id={id+'-error'} role="alert">{error}</p>}</div>;
}
