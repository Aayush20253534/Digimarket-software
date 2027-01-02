"use client";

import {useEffect,useRef,useState} from "react";
import {ChevronDown} from "lucide-react";
import {businessTypeOptions} from "@digimarket/contracts";

const options=[...businessTypeOptions.map(value=>({value,label:value})),{value:"",label:"Not specified"}];

export function BusinessTypePicker({id,value,onChange,disabled=false,label="Business type"}:{
 id:string;value:string;onChange:(value:string)=>void;disabled?:boolean;label?:string;
}){
 const [open,setOpen]=useState(false),[query,setQuery]=useState(""),[active,setActive]=useState(0);
 const input=useRef<HTMLInputElement>(null),list=useRef<HTMLDivElement>(null);
 const listId=id+"-options";
 const filtered=options.filter(option=>!query.trim()||option.label.toLowerCase().startsWith(query.trim().toLowerCase()));
 const choose=(next:string)=>{onChange(next);setOpen(false);setQuery("");setActive(0);};
 const show=()=>{setQuery("");setActive(0);setOpen(true);};
 useEffect(()=>{
   if(!open||!list.current)return;
   const option=list.current.children.item(active) as HTMLElement|null;
   if(option){
     if(option.offsetTop<list.current.scrollTop)list.current.scrollTop=option.offsetTop;
     else if(option.offsetTop+option.offsetHeight>list.current.scrollTop+list.current.clientHeight)
       list.current.scrollTop=option.offsetTop+option.offsetHeight-list.current.clientHeight;
   }
 },[active,open,query]);
 return <div className="relative min-w-0">
   <div className="relative">
    <input ref={input} id={id} role="combobox" aria-label={label} aria-autocomplete="list"
      aria-controls={listId} aria-expanded={open}
      aria-activedescendant={open&&filtered[active]?listId+"-"+active:undefined}
      className="field !pr-9" disabled={disabled} autoComplete="off"
      placeholder={open?(value||"Type to search industries"):"Select business type"}
      value={open?query:value}
      onFocus={show} onClick={()=>{if(!open)show();}} onBlur={()=>{setOpen(false);setQuery("");}}
      onChange={event=>{setQuery(event.target.value);setActive(0);setOpen(true);}}
      onKeyDown={event=>{
        if(event.key==="ArrowDown"){event.preventDefault();if(!open)show();else setActive(i=>Math.min(i+1,Math.max(0,filtered.length-1)));}
        else if(event.key==="ArrowUp"){event.preventDefault();if(!open)show();else setActive(i=>Math.max(0,i-1));}
        else if(event.key==="Enter"&&open){event.preventDefault();if(filtered[active])choose(filtered[active].value);}
        else if(event.key==="Escape"&&open){event.preventDefault();setOpen(false);setQuery("");}
        else if(!open&&event.key.length===1&&!event.ctrlKey&&!event.metaKey&&!event.altKey){event.preventDefault();setQuery(event.key);setActive(0);setOpen(true);}
      }}/>
    <button type="button" aria-label="Toggle business type options" tabIndex={-1}
      disabled={disabled} className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-slate-400"
      onPointerDown={event=>event.preventDefault()}
      onClick={()=>{if(open){setOpen(false);setQuery("");}else{input.current?.focus();show();}}}><ChevronDown size={17}/></button>
   </div>
   {open&&<div id={listId} ref={list} role="listbox" aria-label={label+" options"}
      className="absolute left-0 right-0 top-full z-50 mt-1 max-h-44 overflow-y-auto overscroll-contain rounded-xl border border-purple-400/30 bg-[#1a1c29] text-white shadow-xl shadow-black/40"
      style={{maxHeight:178}} data-testid="business-type-options">
    {filtered.length?filtered.map((option,index)=><div key={option.value} id={listId+"-"+index} role="option"
      aria-selected={value===option.value} title={option.label} className={"flex h-11 min-h-11 cursor-pointer items-center px-3 text-sm leading-tight "+(index===active?"bg-purple-500/25":"hover:bg-white/5")}
      onPointerDown={event=>event.preventDefault()} onClick={()=>choose(option.value)} onMouseEnter={()=>setActive(index)}>
        <span className="line-clamp-2">{option.label}</span>
      </div>):<p className="px-3 py-3 text-sm text-slate-400">No matching group. Clear the search to select Others.</p>}
   </div>}
 </div>;
}

export function BusinessTypeFields({id,value,subtype,onChange,label="Business type"}:{
 id:string;value:string;subtype:string;onChange:(value:string,subtype:string)=>void;label?:string;
}){
 return <div className="space-y-2 min-w-0">
   <div className="space-y-1.5">
     <label htmlFor={id} className="aw-v2-label block text-sm font-semibold">{label}</label>
     <BusinessTypePicker id={id} label={label} value={value} onChange={next=>onChange(next,next===value?subtype:"")}/>
   </div>
   <div className="space-y-1.5">
     <label htmlFor={id+"-subtype"} className="aw-v2-label block text-sm font-semibold">Business subtype <span className="font-normal text-slate-400">(optional)</span></label>
     <input id={id+"-subtype"} className="field" maxLength={120} value={subtype}
       disabled={!value} placeholder={value==="Others"?"Specify the business type":"e.g. Café, Bakery, Restaurant"} onChange={e=>onChange(value,e.target.value)}/>
   </div>
 </div>;
}
