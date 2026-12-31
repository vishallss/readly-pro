import React, {useEffect, useRef, useState} from "react";
import {Languages, StickyNote, Trash2, X} from "lucide-react";

const languages = {en:"English",hi:"Hindi",mr:"Marathi",ta:"Tamil",te:"Telugu",kn:"Kannada",bn:"Bengali",gu:"Gujarati",ml:"Malayalam",pa:"Punjabi",ur:"Urdu",fr:"French",es:"Spanish",de:"German",ar:"Arabic",ja:"Japanese",zh:"Chinese"};

export default function ReaderPopup({panel, close, edit, store, remove, notes, number, jump, storage}) {
  const dialog = useRef(null);
  const [value,setValue] = useState(panel.entry?.text || panel.initial || "");
  const [source,setSource] = useState(storage.getItem("translate-from") || "en");
  const [target,setTarget] = useState(storage.getItem("translate-to") || "hi");
  const [result,setResult] = useState("");
  const [busy,setBusy] = useState(false);
  const [confirm,setConfirm] = useState(false);
  const {mode,entry,quote,range} = panel;
  useEffect(()=>{
    const el = dialog.current;
    el.showModal();
    return ()=>el.close();
  },[]);
  useEffect(()=>{
    if(mode!=="translate" || !window.Translator || source===target) return;
    let cancelled=false, engine;
    const options={sourceLanguage:source,targetLanguage:target};
    async function translate(){
      setBusy(true);
      if(await window.Translator.availability(options)!=="available" || cancelled) return;
      engine=await window.Translator.create(options);
      if(cancelled) return engine.destroy();
      const translated=await engine.translate(quote);
      if(!cancelled) setResult(translated);
    }
    translate().catch(()=>{}).finally(()=>{if(!cancelled) setBusy(false);});
    return ()=>{cancelled=true; engine?.destroy();};
  },[source,target,mode,quote]);
  function language(label,code,set,key){
    return <select aria-label={label} value={code} onChange={e=>{
      setResult(""); setBusy(false); set(e.target.value); storage.setItem(key,e.target.value);
    }}>{Object.entries(languages).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select>;
  }
  const matches=notes.filter(n=>n.text.toLowerCase().includes(value.trim().toLowerCase())).sort((a,b)=>a.page-b.page);
  const url="https://translate.google.com/?"+new URLSearchParams({sl:source,tl:target,text:quote||"",op:"translate"});
  return <dialog className="reader-popup" ref={dialog} aria-labelledby="popup-title" onCancel={close}
    onPointerDown={e=>{if(e.target===dialog.current && mode!=="edit")close();}}>
    <div className="popup-body">
      <header><strong id="popup-title">{{word:"Word options",translate:"Translate",list:"Book notes",edit:entry?"Edit note":"New note"}[mode]}</strong>
        <button aria-label="Close" onClick={close}><X size={18}/></button></header>
      {quote && <blockquote dir="auto">{quote}</blockquote>}
      {mode==="word" && <footer>
        <button onClick={()=>edit({mode:"edit",quote,range})}><StickyNote size={16}/> Add note</button>
        <button className="primary" onClick={()=>edit({...panel,mode:"translate"})}><Languages size={16}/> Translate</button>
      </footer>}
      {mode==="translate" && <>
        <div className="language-pair">{language("From",source,setSource,"translate-from")} → {language("To",target,setTarget,"translate-to")}</div>
        {busy && <span role="status">Translating…</span>}
        {result && <strong dir="auto">{result}</strong>}
        <a className="primary" target="_blank" rel="noopener noreferrer" href={url}>Open in Google Translate ↗</a>
        <button onClick={()=>edit({mode:"edit",quote,range,entry:null,initial:result})}>Add note</button>
      </>}
      {mode==="edit" && <form onSubmit={e=>{e.preventDefault();if(value.trim())store({...entry,...range,text:value.trim()});}}>
        <textarea autoFocus aria-label="Note text" dir="auto" placeholder="Write a note…" value={value} onChange={e=>setValue(e.target.value)}
          onKeyDown={e=>{if(e.key==="Enter" && (e.ctrlKey||e.metaKey))e.currentTarget.form.requestSubmit();}}/>
        <footer>{entry && <button type="button" onClick={()=>confirm?remove(entry.id):setConfirm(true)}><Trash2 size={16}/>{confirm?"Confirm delete":"Delete"}</button>}
        <button className="primary" disabled={!value.trim()}>Save note</button></footer>
      </form>}
      {mode==="list" && <>
        <input type="search" placeholder="Search notes" value={value} onChange={e=>setValue(e.target.value)}/>
        <button className="primary" onClick={()=>edit({mode:"edit"})}>+ Note on page {number+1}</button>
        {!matches.length && <span>{notes.length?"No matches":"No notes yet"}</span>}
        {matches.map(n=><div className="note-row" key={n.id}>
          <button onClick={()=>edit({mode:"edit",entry:n,quote:n.start!=null?panel.pages[n.page].paragraphs.join("\n").slice(n.start,n.end):""})}>{n.text}</button>
          <button onClick={()=>{close();jump(n.page);}}>Page {n.page+1} ↗</button>
        </div>)}
      </>}
    </div>
  </dialog>;
}
