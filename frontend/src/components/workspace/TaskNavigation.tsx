import {Button} from '@/components/ui/Button';
import { useId } from 'react';
type Task = {id:string;title:string;description:string};
/** Navigation never submits or unmounts a form; each page owns its request guards. */
export function TaskNavigation({label,tasks,value,onChange}:{label:string;tasks:Task[];value:string;onChange:(id:string)=>void}){
 return <nav className="product-task-navigation" aria-label={label}>{tasks.map(task=><Button variant="secondary" key={task.id} type="button" aria-label={task.title} aria-pressed={value===task.id} onClick={()=>onChange(task.id)}><span><strong>{task.title}</strong><small>{task.description}</small></span></Button>)}</nav>;
}
/** Explicit reference fallback where the existing API has no record catalogue. */
export function ReferenceField({label,value,onChange,selectedLabel,help,optional=false,disabled=false,error}:{label:string;value:string;onChange:(value:string)=>void;selectedLabel?:string;help:string;optional?:boolean;disabled?:boolean;error?:string}){
 const id=useId();return <div className="product-reference">{selectedLabel?<p className="product-selected-record"><img src="/product-icons/clipboard-list.svg" alt=""/>{selectedLabel}</p>:<p className="product-reference-hint">{optional?'Kaitan opsional':'Pilih dari alur kerja atau gunakan referensi tersimpan'}</p>}<details><summary>{selectedLabel?'Lihat atau ganti referensi':'Gunakan referensi tersimpan'}</summary><label htmlFor={id}>{label}</label><input id={id} disabled={disabled} aria-invalid={!!error} value={value} onChange={e=>onChange(e.target.value)} aria-describedby={id+'-help'+(error?' '+id+'-error':'')} autoComplete="off"/><p id={id+'-help'}>{help}</p></details>{error&&<p id={id+'-error'} role="alert">{error}</p>}</div>;
}
