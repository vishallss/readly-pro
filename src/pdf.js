import * as pdfjsLib from "pdfjs-dist";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";
pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc;

export async function extractPdf(file, onProgress = () => {}) {
  const data = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjsLib.getDocument({ data }).promise;
  const pages = [];
  for (let pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
    const page = await pdf.getPage(pageNo);
    const content = await page.getTextContent();
    const items = content.items.filter(x => x.str?.trim());
    const rows = [];
    for (const item of items) {
      const y = item.transform[5];
      let row = rows.find(r => Math.abs(r.y - y) < 3);
      if (!row) { row = { y, items: [] }; rows.push(row); }
      row.items.push(item);
    }
    rows.sort((a,b) => b.y - a.y);
    const lines = rows.map(row => {
      row.items.sort((a,b) => a.transform[4] - b.transform[4]);
      return row.items.map(x => x.str).join(" ").replace(/\s+/g, " ").trim();
    }).filter(Boolean);

    // A blank line is approximated from larger vertical gaps.
    const paragraphs = [];
    let current = "";
    rows.forEach((row, i) => {
      const line = lines[i] || "";
      if (!line) return;
      const gap = i ? Math.abs(rows[i-1].y - row.y) : 0;
      if (gap > 24 && current) { paragraphs.push(current); current = ""; }
      current += (current ? " " : "") + line;
    });
    if (current) paragraphs.push(current);
    pages.push({ pageNumber: pageNo, paragraphs });
    onProgress(pageNo, pdf.numPages);
  }
  return { pages, totalPages: pdf.numPages };
}
