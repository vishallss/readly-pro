import ReaderPopup from "./ReaderPopup";
import React, {useEffect, useRef, useState} from "react";
import {Highlighter, PenLine, Underline, Strikethrough, Eraser, Undo2, Redo2, Notebook, StickyNote, PanelLeft, MousePointer2, X} from "lucide-react";

const colors = ["#edac19","#20b686","#4596ee","#ee638a"];
const actions = [["select",MousePointer2],["pen",PenLine],["eraser",Eraser]];
const formats = [["Highlight",Highlighter],["Underline",Underline],["Strike through",Strikethrough],["Note",StickyNote]];

export default function AnnotatedText({book, number, fontSize, save, jump, toolsOpen, closeTools, storage, preview, togglePreview}) {
  const root = useRef(null);
  useEffect(() => {
    if (!toolsOpen) {
      setTool("select");
      setDraft(null);
      drag.current = null;
      return;
    }
    function escape(event) {
      if (event.key === "Escape" && !document.querySelector("dialog[open]")) closeTools();
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [toolsOpen, closeTools]);
  const [tool,setTool] = useState("select");
  const [color,setColor] = useState(colors[0]);
  const [draft,setDraft] = useState(null);
  const drag = useRef(null);
  const drawingText = formats.some(([name])=>name===tool && name!=="Note");
  const undo = useRef([]), redo = useRef([]);
  const paragraphs = book.pages[number].paragraphs;
  const text = paragraphs.join("\n");
  const marks = book.highlights || [];
  const notes = book.notes || [];
  const snapshot = {highlights:marks,notes};
  const pageMarks = marks.filter(m=>m.page===number).map(m=>{
    if (m.points || m.start != null) return m;
    const start = text.indexOf(m.text);
    return {...m,start,end:start+m.text.length};
  });
  function commit(change,from,to) {
    if (from && !from.length) return;
    if (!from) redo.current = [];
    const stack = to || undo.current;
    stack.push(snapshot);
    if (stack.length>40) stack.shift();
    save({...book,...(from ? from.pop() : change)});

  }
  function remove(id) {
    commit({highlights:marks.filter(m=>m.id!==id),notes:notes.filter(n=>n.id!==id)});
  }
  const [panel,setPanel] = useState(null);
  const hold = useRef(null);
  function cancelHold(){
    clearTimeout(hold.current?.timer);
    hold.current=null;
  }
  useEffect(()=>cancelHold,[]);
  function note(existing,range={}) {
    const {start,end}=existing || range;
    setPanel({mode:"edit",entry:existing,range,quote:start!=null?text.slice(start,end):""});
  }
  function saveNote(data) {
    const entry={id:crypto.randomUUID(),page:number,createdAt:Date.now(),...data};
    commit({notes:[...notes.filter(n=>n.id!==entry.id),entry]});
    setPanel(null);
  }
  function wordAt(e) {
    const hit=caret(e);
    if (!hit) return;
    const [node,index]=hit;
    const p=node.parentElement.closest("p[data-start]");
    if(!p) return;
    const prefix=document.createRange();
    prefix.selectNodeContents(p);
    prefix.setEnd(node,index);
    const pos=prefix.toString().length;
    for(const word of p.textContent.matchAll(/[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*/gu)){
      if(word.index<=pos && pos<=word.index+word[0].length){
        const start=Number(p.dataset.start)+word.index;
        return {mode:"word",quote:word[0],range:{start,end:start+word[0].length}};
      }
    }
  }
  function press(e) {
    cancelHold();
    if(tool!=="select" || !e.isPrimary || e.button!==0) return;
    const word=wordAt(e);
    if(!word) return;
    hold.current={x:e.clientX,y:e.clientY,timer:setTimeout(()=>{
      window.getSelection().removeAllRanges();
      setPanel(word);
      cancelHold();
    },380)};
  }
  function format(kind) {
    const sel = window.getSelection();
    const range = sel.rangeCount && !sel.isCollapsed && sel.getRangeAt(0);
    const offset = (node,pos) => {
      const p = (node.nodeType===1 ? node : node.parentElement).closest("p[data-start]");
      if (!p || !root.current.contains(p)) return null;
      const prefix = document.createRange();
      prefix.selectNodeContents(p);
      prefix.setEnd(node,pos);
      return Number(p.dataset.start)+prefix.toString().length;
    };
    const start = range ? offset(range.startContainer,range.startOffset) : null;
    const end = range ? offset(range.endContainer,range.endOffset) : null;
    setTool("select");
    if(start==null || end==null || end<=start) {
      if(kind==="Note") return note();
      setTool(tool===kind ? "select" : kind);
      return;
    }
    sel.removeAllRanges();
    if(kind==="Note") return note(null,{start,end});
    commit({highlights:[...marks,{id:crypto.randomUUID(),page:number,start,end,kind,color,text:text.slice(start,end)}]});
  }
  function caret(e) {
    const pos = document.caretPositionFromPoint?.(e.clientX,e.clientY);
    const range = pos ? null : document.caretRangeFromPoint?.(e.clientX,e.clientY);
    const node = pos?.offsetNode || range?.startContainer;
    if (node?.nodeType!==3 || !root.current.contains(node)) return null;
    return [node,pos?.offset ?? range.startOffset];
  }
  function startText(e) {
    if (!drawingText || !e.isPrimary) return;
    const start = caret(e);
    if (!start) return;
    e.preventDefault();
    drag.current = start;
    e.currentTarget.setPointerCapture(e.pointerId);
    window.getSelection().collapse(...start);
  }
  function moveText(e) {
    if (!drag.current || !e.isPrimary) return;
    const end = caret(e);
    if (end) window.getSelection().setBaseAndExtent(...drag.current,...end);
  }
  function endText(e) {
    if (!drag.current || !e.isPrimary) return;
    moveText(e);
    const [node,index] = drag.current;
    drag.current = null;
    const sel = window.getSelection();
    if (sel.isCollapsed) {
      const word = [...node.data.matchAll(/\S+/gu)].find(m=>m.index<=index && index<=m.index+m[0].length);
      if (!word) return;
      sel.setBaseAndExtent(node,word.index,node,word.index+word[0].length);
    }
    format(tool);
  }
  function renderParagraph(line,i,start) {
    const end = start+line.length;
    const visible = [...pageMarks,...notes.filter(n=>n.page===number && n.start!=null)]
      .filter(m=>m.start>=0 && m.start<end && m.end>start);
    const cuts = [...new Set([start,end,...visible.flatMap(m=>[Math.max(start,m.start),Math.min(end,m.end)])])].sort((a,b)=>a-b);
    return <p key={i} data-start={start} style={{fontSize}}>{cuts.slice(1).map((to,j)=>{
      const from = cuts[j];
      const segment = text.slice(from,to);
      const layers = visible.filter(m=>m.start<=from && m.end>=to);
      if (!layers.length) return segment;
      const style = {};
      const lines = new Set();
      for(const m of layers) {
        if(notes.includes(m)) style.borderBottom="2px dotted var(--accent)";
        else if(m.kind==="Underline" || m.kind==="Strike through") {
          lines.add(m.kind==="Underline"?"underline":"line-through");
          style.textDecorationColor=m.color;
          style.textDecorationLine=[...lines].join(" ");
        } else style.backgroundColor=(m.color || colors[0])+"66";
      }
      const n=layers.find(m=>notes.includes(m));
      return <mark key={from} style={style} title={n?.text || "Use eraser to remove"}
        onClick={()=>tool==="eraser"?remove(layers.at(-1).id):n && note(n)}>{segment}</mark>;
    })}</p>;
  }
  function point(e) {
    const r=e.currentTarget.getBoundingClientRect();
    return [(e.clientX-r.left)/r.width*1000,(e.clientY-r.top)/r.height*1000].join(",");
  }
  let cursor=0;
  return <div className="annotated">
    {toolsOpen && <div id="annotation-tools" className="ink-tools" role="toolbar" aria-label="Annotate text" onMouseDown={e=>e.preventDefault()}>
      <button title="Close tools" onClick={closeTools}><X/></button>
      <button className="preview-toggle" title={preview?"Hide PDF preview":"Show PDF preview"} aria-pressed={preview} onClick={togglePreview}><PanelLeft/></button>
      {actions.map(([name,Icon])=><button key={name} title={name} aria-pressed={tool===name} onClick={()=>{setTool(name);}}><Icon/></button>)}
      {formats.map(([name,Icon])=><button key={name} title={name} aria-pressed={tool===name} onClick={()=>format(name)}><Icon/></button>)}
      <button title="Book notes" onClick={()=>setPanel({mode:"list",pages:book.pages})}><Notebook/></button>
      <input type="color" aria-label="Ink color" value={color} onChange={e=>setColor(e.target.value)}/>
      <button title="Undo" disabled={!undo.current.length} onClick={()=>commit(null,undo.current,redo.current)}><Undo2/></button>
      <button title="Redo" disabled={!redo.current.length} onClick={()=>commit(null,redo.current,undo.current)}><Redo2/></button>
    </div>}
    {panel && <ReaderPopup key={panel.mode} panel={panel} close={()=>setPanel(null)} edit={setPanel} store={saveNote} remove={id=>{remove(id);setPanel(null);}} notes={notes} number={number} jump={jump} storage={storage}/> }
    {notes.filter(n=>n.page===number && n.start==null).map(n=><button className="page-note" key={n.id} onClick={()=>tool==="eraser"?remove(n.id):note(n)}>✎ {n.text}</button>)}
    <div className={drawingText ? "ink-text marking" : "ink-text"} ref={root}
      onPointerDown={e=>{press(e);startText(e);}}
      onPointerMove={e=>{
        const h=hold.current;
        if(h && Math.hypot(e.clientX-h.x,e.clientY-h.y)>9) cancelHold();
        moveText(e);
      }}
      onPointerUp={e=>{cancelHold();endText(e);}}
      onContextMenu={e=>{
        if(tool!=="select") return;
        const word=wordAt(e);
        if(!word) return;
        e.preventDefault();
        cancelHold();
        setPanel(word);
      }}
      onPointerCancel={()=>{cancelHold();drag.current=null;}}>
      {paragraphs.map((line,i)=>{const start=cursor;cursor+=line.length+1;return renderParagraph(line,i,start);})}
      {!text && <p>Use the PDF preview for this scanned page, or upload with OCR to extract text.</p>}
      <svg className={"ink-layer "+tool} viewBox="0 0 1000 1000" preserveAspectRatio="none"
        onPointerDown={e=>{
          if(tool!=="pen" || !e.isPrimary) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          setDraft({id:crypto.randomUUID(),color,page:number,points:[point(e)]});
        }}
        onPointerMove={e=>{
          if(!draft || !e.isPrimary) return;
          const xy=point(e);
          setDraft(prev=>prev && {...prev,points:[...prev.points,xy]});
        }}
        onPointerCancel={()=>setDraft(null)}
        onPointerUp={e=>{
          if(!draft || !e.isPrimary) return;
          commit({highlights:[...marks,{...draft,points:[...draft.points,point(e)]}]});
          setDraft(null);
        }}>
        {[...pageMarks.filter(m=>m.points),...(draft?[draft]:[])].map(m=>
          <polyline key={m.id} points={m.points.join(" ")} stroke={m.color} fill="none" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" onClick={()=>tool==="eraser" && remove(m.id)}/>)}
      </svg>
    </div>
  </div>;
}
