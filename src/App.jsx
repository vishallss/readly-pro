import PdfPage from "./PdfPage";
import React, { useEffect, useMemo, useRef, useState } from "react";
import "./App.css";
import {
  BookOpen, Upload, Moon, Sun, Trash2, Search, ChevronLeft, ChevronRight,
  Plus, Minus, Bookmark, Highlighter, StickyNote, Volume2, Square, Play,
  Clock3, BarChart3, List, MessageCircle, X, Library, FileText, LogIn, UserPlus, LogOut
} from "lucide-react";
import { deleteBook, getBooks, saveBook } from "./db";
import { extractPdf } from "./pdf";

const uid = () => crypto.randomUUID();
function accountStorage(id) {
  const prefix = (id || "guest") + ":";
  return {
    getItem: key => localStorage.getItem(prefix + key),
    setItem: (key, value) => localStorage.setItem(prefix + key, value),
    removeItem: key => localStorage.removeItem(prefix + key)
  };
}

function MediumReader({ storage }) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(() => JSON.parse(storage.getItem("readly-medium-links") || "[]"));
  function validMediumUrl(value) {
    try { const parsed = new URL(value); return parsed.protocol === "https:" && (parsed.hostname === "medium.com" || parsed.hostname.endsWith(".medium.com")); } catch { return false; }
  }
  function openArticle(value = url) {
    if (!validMediumUrl(value)) { setError("Enter a valid HTTPS Medium article URL."); return; }
    setError("");
    // This is an external redirect to a third-party service, not an in-app paywall bypass.
    window.open(`https://freedium-mirror.cfd/${value}`, "_blank", "noopener,noreferrer");
  }
  function saveArticle() {
    if (!validMediumUrl(url)) { setError("Enter a valid HTTPS Medium article URL."); return; }
    const next = [...saved.filter(item => item.url !== url), { url, title: new URL(url).pathname.split("/").filter(Boolean).pop() || "Medium article" }];
    setSaved(next); storage.setItem("readly-medium-links", JSON.stringify(next)); setError("");
  }
  function removeArticle(value) { const next = saved.filter(item => item.url !== value); setSaved(next); storage.setItem("readly-medium-links", JSON.stringify(next)); }
  return <main className="medium-reader">
    <div className="medium-heading"><BookOpen size={30}/><p className="eyebrow">READ FROM THE WEB</p><h1>Medium Reader</h1><p>Save Medium article links and open them through an external reading service.</p></div>
    <div className="medium-input"><input type="url" value={url} onChange={e => setUrl(e.target.value)} onKeyDown={e => e.key === "Enter" && openArticle()} placeholder="https://medium.com/@author/article…" /></div>
    {error && <p className="medium-error">{error}</p>}
    <div className="medium-actions"><button className="primary" onClick={() => openArticle()}>Open article ↗</button><button className="secondary" onClick={saveArticle}>Save link</button></div>
    <p className="medium-disclaimer">Opens a third-party website in a new tab. Availability and access depend on that service and the article publisher. Use authorized access, author-provided Friend Links, or content you have permission to read. Readly does not remove paywalls.</p>
    <section className="saved-medium"><h2>Saved articles</h2>{saved.length === 0 ? <p className="muted">No saved article links yet.</p> : saved.map(item => <div className="saved-medium-row" key={item.url}><span>{item.title}</span><button onClick={() => openArticle(item.url)}>Open ↗</button><button onClick={() => removeArticle(item.url)}>Remove</button></div>)}</section>
  </main>;
}

export default function App() {
  const [user, setUser] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    async function restore() {
      try {
        const response = await fetch("/api/auth/me", { signal: controller.signal });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!controller.signal.aborted) setUser(data.user);
      } catch {
        if (!controller.signal.aborted) setError("Could not connect to the Readly server. Start the backend with npm run server.");
      }
    }
    restore();
    return () => controller.abort();
  }, []);

  // Unmount the entire reader when identity changes, including unsaved drafts.
  return <ReadingSpace key={user?.id || "guest"} user={user} setUser={setUser} serverError={error} />;
}

function ReadingSpace({ user, setUser, serverError }) {
  const storage = useMemo(() => accountStorage(user?.id), [user?.id]);
  const [library, setLibrary] = useState([]);
  const [authMode, setAuthMode] = useState("login");
  const [authForm, setAuthForm] = useState({ name: "", email: "", password: "" });
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState("");
  const [active, setActive] = useState(null);
  const [activeTab, setActiveTab] = useState(storage.getItem("readly-tab") || "library");
  const [dark, setDark] = useState(storage.getItem("readly-dark") === "true");
  const [pdfView, setPdfView] = useState(() => storage.getItem("view") === "pdf");
  const [zoom, setZoom] = useState(100);
  function chooseView(pdf) {
    setPdfView(pdf);
    storage.setItem("view", pdf ? "pdf" : "text");
  }
  const [fontSize, setFontSize] = useState(19);
  const [progress, setProgress] = useState({});
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [tocOpen, setTocOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [stats, setStats] = useState(() => JSON.parse(storage.getItem("readly-stats") || '{"minutes":0,"sessions":0,"pages":0}'));
  const [noteText, setNoteText] = useState("");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [asking, setAsking] = useState(false);
  const [ocr, setOcr] = useState(false);
  const fileRef = useRef(null);
  const readerRef = useRef(null);
  const timerRef = useRef(null);
  const sessionStart = useRef(Date.now());

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    getBooks(user.id).then(books => {
      if (cancelled) return;
      setProgress(JSON.parse(storage.getItem("readly-progress") || "{}"));
      setLibrary(books);
      const lastId = storage.getItem("readly-active-book");
      const last = books.find(book => book.id === lastId);
      if (last) setActive(last);
    }).catch(() => {
      if (!cancelled) setStatus("Could not load your saved library.");
    });
    return () => { cancelled = true; };
  }, [user, storage]);

  async function submitAuth(event) {
    event.preventDefault();
    setAuthBusy(true); setAuthError("");
    try {
      const response = await fetch(`/api/auth/${authMode === "signup" ? "register" : "login"}`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(authForm)
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Authentication failed.");
      setUser(data.user);
    } catch (error) { setAuthError(error.message); }
    finally { setAuthBusy(false); }
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
    setUser(null); storage.removeItem("readly-active-book"); window.speechSynthesis.cancel();
  }

  useEffect(() => {
    storage.setItem("readly-dark", String(dark));
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }, [dark]);

  useEffect(() => {
    if (!active) return;
    sessionStart.current = Date.now();
    timerRef.current = setInterval(() => {
      const minutes = Math.floor((Date.now() - sessionStart.current) / 60000);
      if (minutes > 0) {
        setStats(prev => {
          const next = { ...prev, minutes: Math.max(prev.minutes, prev.minutes + 0) };
          storage.setItem("readly-stats", JSON.stringify(next)); return next;
        });
      }
    }, 30000);
    return () => clearInterval(timerRef.current);
  }, [active?.id]);

  const currentPage = active ? (progress[active.id]?.page || 0) : 0;
  const page = active?.pages?.[currentPage];
  const toc = useMemo(() => {
    if (!active) return [];
    const entries = [];
    active.pages.forEach((p, i) => p.paragraphs.forEach(text => {
      const clean = text.trim();
      if (clean.length > 3 && clean.length < 90 &&
        (/^(chapter|part|section)\s+[\divxlc]+/i.test(clean) ||
         (/^[A-Z0-9][A-Z0-9\s:,'’()-]{3,65}$/.test(clean) && clean.split(" ").length <= 9))) {
        entries.push({ title: clean, page: i });
      }
    }));
    return entries.slice(0, 100);
  }, [active]);

  const percent = active ? Math.round(((currentPage + 1) / active.pages.length) * 100) : 0;
  const filtered = library.filter(b => b.name.toLowerCase().includes(query.toLowerCase()));

  async function upload(file) {
    if (!user) return;
    if (!file || file.type !== "application/pdf") { setStatus("Please choose a PDF file."); return; }
    setBusy(true); setStatus("Reading PDF…");
    try {
      const { pages, totalPages } = await extractPdf(file, (n, total) => setStatus(`Extracting page ${n} of ${total}…`));
      let extracted = pages.reduce((n,p) => n + p.paragraphs.join(" ").length, 0);
      if (extracted < 80 && ocr) {
        setStatus("This PDF appears scanned. OCR is starting…");
        const { createWorker } = await import("tesseract.js");
        const worker = await createWorker("eng");
        for (let i = 0; i < pages.length; i++) {
          if (!pages[i].paragraphs.join("").trim()) {
            setStatus(`OCR page ${i+1} of ${pages.length}…`);
            // Render the PDF page to an image for OCR.
            const pdf = await (await import("pdfjs-dist")).getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
            const pdfPage = await pdf.getPage(i + 1);
            const viewport = pdfPage.getViewport({ scale: 1.5 });
            const canvas = document.createElement("canvas");
            canvas.width = viewport.width; canvas.height = viewport.height;
            await pdfPage.render({ canvas, viewport }).promise;
            const result = await worker.recognize(canvas);
            pages[i].paragraphs = result.data.text.split(/\n{2,}/).map(x => x.trim()).filter(Boolean);
          }
        }
        await worker.terminate();
      }
      const book = {
        id: uid(), name: file.name.replace(/\.pdf$/i, ""), addedAt: Date.now(),
        original: file, pages, totalPages, notes: [], highlights: [], bookmarks: []
      };
      await saveBook(user.id, book);
      setLibrary(await getBooks(user.id));
      setProgress(prev => ({ ...prev, [book.id]: { page: 0 } }));
      storage.setItem("readly-progress", JSON.stringify({ ...progress, [book.id]: { page: 0 } }));
      if (!extracted && !ocr) chooseView(true);
      setActive(book);
      storage.setItem("readly-active-book", book.id);
      setStatus("");
    } catch (e) {
      console.error(e); setStatus("Could not process this PDF. Try another file.");
    } finally { setBusy(false); }
  }

  async function updateBook(updated) {
    await saveBook(user.id, updated);
    setActive(updated);
    setLibrary(await getBooks(user.id));
  }

  async function attachOriginal(file) {
    if (!file) return;
    try {
      const { pages } = await extractPdf(file);
      if (pages.length !== active.pages.length || pages.some((p, i) =>
        p.paragraphs.length && p.paragraphs.join(" ") !== active.pages[i].paragraphs.join(" "))) {
        setStatus("This PDF does not match this book. Choose the original file.");
        return;
      }
      await updateBook({ ...active, original: file });
      setStatus("");
    } catch {
      setStatus("Could not attach this PDF. Check the file and available browser storage.");
    }
  }

  function goToPage(index) {
    if (!active) return;
    const next = Math.max(0, Math.min(active.pages.length - 1, index));
    setProgress(prev => {
      const value = { ...prev, [active.id]: { page: next } };
      storage.setItem("readly-progress", JSON.stringify(value)); return value;
    });
    if (readerRef.current) readerRef.current.scrollTop = 0;
  }

  async function removeBook(id) {
    if (!confirm("Remove this book and its notes from this browser?")) return;
    await deleteBook(user.id, id); setLibrary(await getBooks(user.id));
    if (active?.id === id) { setActive(null); storage.removeItem("readly-active-book"); }
  }

  function addBookmark() {
    if (!active) return;
    const bookmarks = [...(active.bookmarks || [])];
    if (!bookmarks.some(x => x.page === currentPage)) bookmarks.push({ page: currentPage, label: `Page ${currentPage+1}` });
    updateBook({ ...active, bookmarks });
  }

  function highlightSelection() {
    const selected = window.getSelection()?.toString().trim();
    if (!selected) { setStatus("Select some text first, then press Highlight."); return; }
    updateBook({ ...active, highlights: [...(active.highlights || []), { id: uid(), text: selected, page: currentPage }] });
    window.getSelection()?.removeAllRanges();
    setStatus("Highlight saved.");
  }

  function addNote() {
    if (!noteText.trim()) return;
    updateBook({ ...active, notes: [...(active.notes || []), { id: uid(), text: noteText.trim(), page: currentPage, createdAt: Date.now() }] });
    setNoteText("");
  }

  const [isSpeaking, setIsSpeaking] = useState(false);
  function speak() {
    if (window.speechSynthesis.speaking) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
      return;
    }
    if (!page) return;
    const utterance = new SpeechSynthesisUtterance(page.paragraphs.join("\n\n"));
    utterance.rate = 0.95;
    utterance.onstart = () => setIsSpeaking(true);
    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);
    window.speechSynthesis.speak(utterance);
  }
  function stopSpeak() { window.speechSynthesis.cancel(); setIsSpeaking(false); }

  async function askBook(e) {
    e.preventDefault();
    if (!question.trim() || !active) return;
    setAsking(true); setAnswer("");
    try {
      const response = await fetch("/api/ask", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question,
          bookTitle: active.name,
          context: active.pages.map((p,i) => `Page ${i+1}: ${p.paragraphs.join(" ")}`).join("\n").slice(0, 45000)
        })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Assistant request failed");
      setAnswer(data.answer);
    } catch (err) {
      setAnswer("AI assistant is not configured yet. Add OPENAI_API_KEY to server/.env, then restart the API server. Error: " + err.message);
    } finally { setAsking(false); }
  }

  function finishSession() {
    if (!active) return;
    const elapsed = Math.max(1, Math.round((Date.now() - sessionStart.current) / 60000));
    const next = { ...stats, minutes: stats.minutes + elapsed, sessions: stats.sessions + 1, pages: stats.pages + 1 };
    setStats(next); storage.setItem("readly-stats", JSON.stringify(next)); setActive(null); storage.removeItem("readly-active-book"); window.speechSynthesis.cancel();
  }

  return <div className="app-shell">
    <header className="topbar">
      <button className="brand" onClick={() => { setActive(null); setActiveTab("library"); storage.setItem("readly-tab", "library"); storage.removeItem("readly-active-book"); }}><BookOpen size={23}/> readly<span>.</span></button>
      <div className="top-actions">
        <button className="ghost" onClick={() => setDark(!dark)} title="Toggle theme">{dark ? <Sun/> : <Moon/>}</button>
        {user && <><button className="ghost" onClick={() => { setActive(null); setActiveTab("library"); storage.setItem("readly-tab", "library"); }}>My Library</button><button className="ghost" onClick={() => { setActive(null); setActiveTab("medium"); storage.setItem("readly-tab", "medium"); }}>Medium Reader</button><span className="account-name">{user.name}</span><button className="ghost" onClick={logout} title="Log out"><LogOut size={18}/></button></>}
        {user && <button className="primary" onClick={() => fileRef.current?.click()}><Upload size={17}/> Upload PDF</button>}
        <input ref={fileRef} type="file" accept="application/pdf,.pdf" hidden onChange={e => upload(e.target.files?.[0])}/>
      </div>
    </header>

    {!user ? <main className="auth-page">
      <section className="auth-card">
        <div className="auth-logo"><BookOpen size={28}/></div>
        <p className="eyebrow">YOUR PERSONAL READING SPACE</p>
        <h1>{authMode === "signup" ? "Create your account" : "Welcome back."}</h1>
        <p className="auth-description">{authMode === "signup" ? "Create an account to start your reading space." : "Log in to continue reading your books."}</p>
        <form onSubmit={submitAuth} className="auth-form">
          {authMode === "signup" && <label>Full name<input autoComplete="name" value={authForm.name} onChange={e=>setAuthForm({...authForm,name:e.target.value})} placeholder="Your name" required minLength={2}/></label>}
          <label>Email address<input type="email" autoComplete="email" value={authForm.email} onChange={e=>setAuthForm({...authForm,email:e.target.value})} placeholder="you@example.com" required/></label>
          <label>Password<input type="password" autoComplete={authMode === "signup" ? "new-password" : "current-password"} value={authForm.password} onChange={e=>setAuthForm({...authForm,password:e.target.value})} placeholder="At least 8 characters" required minLength={8}/></label>
          {(authError || serverError) && <p className="auth-error">{authError || serverError}</p>}
          <button className="primary auth-submit" disabled={authBusy}>{authBusy ? "Please wait…" : authMode === "signup" ? <><UserPlus size={17}/> Create account</> : <><LogIn size={17}/> Log in</>}</button>
        </form>
        <p className="auth-footer">{authMode === "signup" ? "Already have an account?" : "New to Readly?"} <button onClick={() => {setAuthMode(authMode === "signup" ? "login" : "signup");setAuthError("");}}> {authMode === "signup" ? "Log in" : "Create account"}</button></p>
        <p className="auth-description">Your books are currently stored in this browser on this device.</p>
      </section>
    </main> : activeTab === "medium" ? <MediumReader storage={storage} /> : !active ? <main className="library-view">
      <section className="hero">
        <p className="eyebrow">YOUR PERSONAL READING SPACE</p>
        <h1>Make time for<br/><em>good reading.</em></h1>
        <p className="hero-copy">Turn your PDFs into a calm, comfortable reading experience.</p>
        <div className="upload-card" onClick={() => fileRef.current?.click()}>
          <Upload size={30}/><h3>{busy ? "Preparing your book…" : "Drop in a book, or browse files"}</h3>
          <p>PDF files · Stored privately in this browser</p>
          <label className="ocr-toggle" onClick={e => e.stopPropagation()}>
            <input type="checkbox" checked={ocr} onChange={e => setOcr(e.target.checked)}/> Try OCR for scanned/image-only PDFs
          </label>
        </div>
        {status && <p className="status">{status}</p>}
      </section>
      <section className="library-section">
        <div className="section-heading"><div><p className="eyebrow">COLLECTION</p><h2>Your library</h2></div>
          <label className="search"><Search size={17}/><input placeholder="Find a book…" value={query} onChange={e => setQuery(e.target.value)}/></label>
        </div>
        {filtered.length ? <div className="book-grid">{filtered.map(book => {
          const p = progress[book.id]?.page || 0;
          return <article className="book-card" key={book.id}>
            <button className="book-cover" onClick={() => { setActive(book); storage.setItem("readly-active-book", book.id); }}><BookOpen size={34}/><span>OPEN BOOK</span></button>
            <div className="book-card-info"><button className="book-title" onClick={() => { setActive(book); storage.setItem("readly-active-book", book.id); }}>{book.name}</button>
              <p>{book.totalPages} pages · {Math.round(((p+1)/book.totalPages)*100)}% read</p>
              <div className="mini-progress"><i style={{width: `${((p+1)/book.totalPages)*100}%`}}/></div>
              <button className="remove" onClick={() => removeBook(book.id)} title="Remove book"><Trash2 size={15}/></button>
            </div>
          </article>;
        })}</div> : <div className="empty"><Library size={30}/><p>Your library is waiting for its first book.</p></div>}
      </section>
      <section className="stats-row">
        <div><Clock3/><strong>{stats.minutes}</strong><span>Reading minutes</span></div>
        <div><BookOpen/><strong>{library.length}</strong><span>Books in library</span></div>
        <div><BarChart3/><strong>{stats.sessions}</strong><span>Reading sessions</span></div>
      </section>
    </main> : <main className="reader">
      <div className="reader-top">
        <button className="back-link" onClick={finishSession}><ChevronLeft size={17}/> Library</button>
        <div className="reader-book-name">{active.name}</div>
        <div className="reader-tools">
          <div className="view-switch" role="group" aria-label="Reading view">
            <button aria-pressed={!pdfView} onClick={() => chooseView(false)}>Text</button>
            <button aria-pressed={pdfView} onClick={() => chooseView(true)}>Original PDF</button>
          </div>
          {pdfView ? <>
            <button className="ghost" title="Zoom out" disabled={zoom <= 50} onClick={() => setZoom(zoom - 25)}><Minus/></button>
            <button title="Fit width" onClick={() => setZoom(100)}>{zoom}%</button>
            <button className="ghost" title="Zoom in" disabled={zoom >= 300} onClick={() => setZoom(zoom + 25)}><Plus/></button>
          </> : <><button className="ghost" onClick={() => setFontSize(Math.max(14,fontSize-1))}><Minus/></button><span>{fontSize}px</span><button className="ghost" onClick={() => setFontSize(Math.min(30,fontSize+1))}><Plus/></button></>}
          <button className="ghost" onClick={() => setTocOpen(!tocOpen)} title="Contents"><List/></button>
          <button className="ghost" onClick={addBookmark} title="Bookmark page"><Bookmark/></button>
          {!pdfView && <button className="ghost" onClick={highlightSelection} title="Highlight selected text"><Highlighter/></button>}
          <button className="ghost" onClick={() => setNotesOpen(!notesOpen)} title="Notes"><StickyNote/></button>
          <button className={`ghost ${isSpeaking ? "speaking" : ""}`} onClick={speak} title={isSpeaking ? "Stop reading" : "Start reading"}>{isSpeaking ? <Square/> : <Volume2/>}</button>
          <button className="ghost" onClick={() => setAssistantOpen(!assistantOpen)} title="Ask about this book"><MessageCircle/></button>
        </div>
      </div>
      <div className="reading-progress"><i style={{width:`${percent}%`}}/></div>
      <div className="reader-columns">
        {tocOpen && <aside className="side-panel"><div className="panel-head"><b>Contents</b><button onClick={() => setTocOpen(false)}><X/></button></div>
          {toc.length ? toc.map((item,i)=><button className="toc-item" key={i} onClick={() => goToPage(item.page)}>{item.title}<small>Page {item.page+1}</small></button>) : <p className="muted">No clear chapter headings found in this PDF.</p>}
          <hr/><b>Bookmarks</b>{(active.bookmarks || []).map((b,i)=><button className="toc-item" key={i} onClick={() => goToPage(b.page)}>{b.label}</button>)}
        </aside>}
        <article className={pdfView ? "paper pdf-paper" : "paper"} ref={readerRef}>
          <div className="page-kicker">PAGE {currentPage+1} OF {active.totalPages}</div>
          {pdfView ? active.original
            ? <PdfPage key={active.id} file={active.original} number={currentPage + 1} zoom={zoom} />
            : <div className="attach-pdf">
                <p>This book was saved as text. Attach the original PDF to see its layout and images. Your notes and progress will stay here.</p>
                <label>Choose original PDF <input type="file" accept=".pdf,application/pdf" onChange={e => {
                  attachOriginal(e.target.files?.[0]);
                  e.target.value = "";
                }}/></label>
              </div>
            : <>
          {page?.paragraphs.map((paragraph,i) => <p key={i} style={{fontSize}}>{paragraph}</p>)}
          {!page?.paragraphs.length && <p className="muted">No selectable text found on this page. If this is a scanned book, return to the library and upload it with OCR enabled.</p>}
          {(active.highlights || []).filter(h => h.page === currentPage).length > 0 && <div className="saved-highlights"><b>Highlights on this page</b>{active.highlights.filter(h=>h.page===currentPage).map(h=><blockquote key={h.id}>{h.text}</blockquote>)}</div>}
          </>}
        </article>
        {(notesOpen || assistantOpen) && <aside className="side-panel right-panel">
          {notesOpen && <><div className="panel-head"><b><StickyNote size={16}/> Notes</b><button onClick={() => setNotesOpen(false)}><X/></button></div>
            <textarea value={noteText} onChange={e=>setNoteText(e.target.value)} placeholder={`Write a note for page ${currentPage+1}…`}/>
            <button className="primary full" onClick={addNote}>Save note</button>
            {(active.notes || []).map(n=><div className="note-card" key={n.id}><small>Page {n.page+1}</small><p>{n.text}</p></div>)}
          </>}
          {assistantOpen && <><div className="panel-head"><b><MessageCircle size={16}/> Ask this book</b><button onClick={() => setAssistantOpen(false)}><X/></button></div>
            <p className="muted">Ask a question about the extracted text. Requires an API key on your own server.</p>
            <form onSubmit={askBook}><textarea value={question} onChange={e=>setQuestion(e.target.value)} placeholder="What is the main idea of this chapter?"/><button className="primary full" disabled={asking}>{asking ? "Thinking…" : "Ask question"}</button></form>
            {answer && <div className="answer">{answer}</div>}
          </>}
        </aside>}
      </div>
      <div className="page-controls">
        <button className="secondary" disabled={currentPage===0} onClick={()=>goToPage(currentPage-1)}><ChevronLeft/> Previous</button>
        <span>{currentPage+1} / {active.totalPages} · {percent}%</span>
        <button className="secondary" disabled={currentPage===active.totalPages-1} onClick={()=>goToPage(currentPage+1)}>Next <ChevronRight/></button>
      </div>
      <div className="mobile-session"><button onClick={speak}><Play size={15}/> Listen</button><button onClick={()=>setAssistantOpen(!assistantOpen)}><MessageCircle size={15}/> Ask</button></div>
    </main>}
    {status && active && <div className="toast">{status}<button onClick={()=>setStatus("")}><X size={14}/></button></div>}
  </div>;
}
