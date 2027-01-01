import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { request } from "../api/client.js";
import workerURL from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";

export function OriginalPdf({
  url,
  token,
  page,
  zoom,
  y,
}: {
  url: string;
  token: string;
  page: number;
  zoom: number;
  y?: number;
}) {
  const [pdf, setPdf] = useState<PDFDocumentProxy>();
  const [error, setError] = useState("");
  const holder = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let closed = false;
    let release = () => {};
    const controller = new AbortController();
    async function open() {
      const lib = await import("pdfjs-dist/legacy/build/pdf.mjs");
      lib.GlobalWorkerOptions.workerSrc = workerURL;
      const response = await request(url, {
        headers: { Authorization: "Bearer " + token },
        signal: controller.signal,
      });
      if (!response.ok) throw Error();
      const data = await response.arrayBuffer();
      if (closed) return;
      const task = lib.getDocument({ data, wasmUrl: new URL("/pdf-codecs/", window.location.href).href, disableFontFace: true });
      release = () => {
        void task.destroy();
      };
      const loaded = await task.promise;
      if (!closed) setPdf(loaded);
    }
    open().catch(() => {
      if (!closed)
        setError(
          "Unable to load the original. Check the document scan status.",
        );
    });
    return () => {
      closed = true;
      controller.abort();
      release();
    };
  }, [url, token]);
  useEffect(() => {
    const box = holder.current;
    if (!pdf || !box) return;
    let closed = false;
    let cancel = () => {};
    box.replaceChildren();
    setError("");
    async function render() {
      const p = await pdf!.getPage(page);
      if (closed) return;
      const base = p.getViewport({ scale: 1 });
      const viewport = p.getViewport({
        scale: Math.min(2100 / base.width, 3000 / base.height),
      });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      canvas.setAttribute("aria-label", "Original PDF page " + page);
      canvas.style.width = "100%";
      const task = p.render({ canvas, viewport });
      cancel = () => task.cancel();
      await task.promise;
      if (closed) return;
      box!.replaceChildren(canvas);
      if (y !== undefined) {
        const row = document.createElement("div");
        row.style.cssText =
          "position:absolute;inset-inline:0;background:#ffd24a4d;outline:1.5px solid #d99a06;pointer-events:none;height:2.3%";
        row.style.top =
          (y * 100 * base.width) / (600 * base.height) - 1.5 + "%";
        box!.append(row);
      }
      const parent = box!.parentElement!;
      parent.scrollTop =
        y === undefined
          ? 0
          : (y * canvas.clientWidth) / 600 - parent.clientHeight / 2;
    }
    render().catch(() => {
      if (!closed) setError("Unable to draw this page. Use the text view.");
    });
    return () => {
      closed = true;
      cancel();
    };
  }, [pdf, page, y, zoom]);
  return (
    <>
      {error && <p role="alert" className="muted p-8 text-center">{error}</p>}
      {!error && !pdf && <p role="status" className="muted p-8 text-center">Opening the original…</p>}
      <div ref={holder} style={{ width: zoom + "%", position: "relative" }} />
    </>
  );
}
