import React, { useEffect, useRef, useState } from "react";
import { getDocument } from "pdfjs-dist";

export default function PdfPage({ file, number, zoom }) {
  const frame = useRef(null);
  const [pdf, setPdf] = useState(null);
  const [width, setWidth] = useState(0);
  const [message, setMessage] = useState("Opening PDF…");

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let disposed = false, task;
    async function open() {
      const data = await file.arrayBuffer();
      if (disposed) return;
      task = getDocument({ data });
      const document = await task.promise;
      if (!disposed) setPdf(document);
    }
    open().catch(() => {
      if (!disposed) setMessage("Could not open this PDF. Switch to Text to keep reading.");
    });
    return () => { disposed = true; task?.destroy(); };
  }, [file]);

  useEffect(() => {
    if (!pdf || !width) return;
    let disposed = false, task;
    const container = frame.current;
    container.replaceChildren();
    setMessage("Rendering page…");
    async function render() {
      const page = await pdf.getPage(number);
      if (disposed) return;
      const base = page.getViewport({ scale: 1 });
      const displayWidth = width * zoom / 100;
      // Bound the backing bitmap on high-density screens and very tall pages.
      const scale = Math.min(displayWidth * window.devicePixelRatio / base.width,
        Math.sqrt(10000000 / (base.width * base.height)), 8192 / Math.max(base.width, base.height));
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      canvas.style.width = displayWidth + "px";
      canvas.setAttribute("aria-label", "Original PDF page " + number);
      task = page.render({ canvas, viewport });
      await task.promise;
      if (!disposed) {
        container.replaceChildren(canvas);
        setMessage("");
      }
    }
    render().catch(() => {
      if (!disposed) setMessage("Unable to render this page. Try Text view or another page.");
    });
    return () => { disposed = true; task?.cancel(); };
  }, [pdf, width, number, zoom]);

  return <>
    {message && <div role="status">{message}</div>}
    <div className="pdf-frame" ref={frame} tabIndex={0} />
  </>;
}
