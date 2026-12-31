import React, {useRef, useState} from "react";
import {Highlighter, PenLine, Underline, Strikethrough, Eraser, Undo2, Redo2, StickyNote, MousePointer2} from "lucide-react";

const colors = ["#edac19","#20b686","#4596ee","#ee638a"];
const actions = [["select",MousePointer2],["pen",PenLine],["eraser",Eraser]];
const formats = [["Highlight",Highlighter],["Underline",Underline],["Strike through",Strikethrough],["Note",StickyNote]];

export default function AnnotatedText({book, number, fontSize, save}) {
  const root = useRef(null);
  const [tool,setTool] = useState("select");
  const [color,setColor] = useState(colors[0]);
  const [draft,setDraft] = useState(null);
  const [hint,setHint] = useState("");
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
    setHint("");
  }
  function remove(id) {
    commit({highlights:marks.filter(m=>m.id!==id),notes:notes.filter(n=>n.id!==id)});
  }
  function note(existing,range={}) {
    const value = window.prompt("Note for page " + (number+1),existing?.text || "");
    if (value === null) return;
    if (!value.trim()) { if(existing) remove(existing.id); return; }
    const entry = {...(existing || {id:crypto.randomUUID(),page:number,createdAt:Date.now(),...range}),text:value.trim()};
    commit({notes:[...notes.filter(n=>n.id!==entry.id),entry]});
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
      setHint("Select words in the text first, then tap " + kind + ".");
      return;
    }
    sel.removeAllRanges();
    if(kind==="Note") return note(null,{start,end});
    commit({highlights:[...marks,{id:crypto.randomUUID(),page:number,start,end,kind,color,text:text.slice(start,end)}]});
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
    <div className="ink-tools" role="toolbar" aria-label="Annotate text" onMouseDown={e=>e.preventDefault()}>
      {actions.map(([name,Icon])=><button key={name} title={name} aria-pressed={tool===name} onClick={()=>{setTool(name);setHint("");}}><Icon/></button>)}
      {formats.map(([name,Icon])=><button key={name} title={name} onClick={()=>format(name)}><Icon/></button>)}
      <input type="color" aria-label="Ink color" value={color} onChange={e=>setColor(e.target.value)}/>
      <button title="Undo" onClick={()=>commit(null,undo.current,redo.current)}><Undo2/></button>
      <button title="Redo" onClick={()=>commit(null,redo.current,undo.current)}><Redo2/></button>
      {hint && <small role="status">{hint}</small>}
    </div>
    {notes.filter(n=>n.page===number && n.start==null).map(n=><button className="page-note" key={n.id} onClick={()=>tool==="eraser"?remove(n.id):note(n)}>✎ {n.text}</button>)}
    <div className="ink-text" ref={root}>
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
