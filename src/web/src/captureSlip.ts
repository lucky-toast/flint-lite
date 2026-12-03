// Capturing the built slip for the visual check.
//
// The visible preview iframes use sandbox="allow-same-origin" without
// allow-scripts (same sandbox as this module uses), which keeps template
// code from running. For the capture only, this module renders the slip
// HTML a second time in its own off-screen iframe with
// sandbox="allow-same-origin" (and deliberately no
// allow-scripts, so nothing in the template can run). Same-origin access
// lets us read that document: wait for load and for its images to finish,
// measure the content's full height, then hand
// iframe.contentDocument.documentElement to html-to-image's toPng, which
// renders it to a PNG data URL. The iframe is removed after.
//
// Capture height is one page when the content fits on one page; otherwise
// it is the full content height rounded up to a whole number of pages
// (capped at 4 pages) so nothing past the first page is clipped. The
// iframe's height is set to that before capturing, and the width stays the
// paper width. When the capture spans more than one page, a dashed red
// line marks each page boundary, drawn onto the PNG after toPng (nothing
// is injected into the template's document), matching the visual-check
// prompt's "dashed red line marks the page edge" convention.
//
// html-to-image cannot take a cross-document node blindly, but because the
// capture iframe is same-origin we can capture its documentElement directly;
// that is what we do here. If that ever stops working, the fallback is to
// clone the iframe document's <style> and body into an off-screen element
// in the main document and capture that instead.

import { toPng } from "html-to-image";
import type { Template } from "../../core/types";

const PAPER_PX: Record<Template["paper"], { w: number; h: number }> = {
  letter: { w: 816, h: 1056 },
  "4x6": { w: 384, h: 576 },
};

const MAX_PAGES = 4;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Slip capture image decode failed"));
    img.src = src;
  });
}

/**
 * Render the slip HTML in an off-screen iframe at the paper's width and
 * return the document's full content height. The iframe is sandboxed with
 * allow-same-origin (and no allow-scripts), is removed before returning.
 */
export async function measureSlipHeight(
  html: string,
  paper: Template["paper"],
): Promise<number> {
  const dims = PAPER_PX[paper];
  const iframe = document.createElement("iframe");
  iframe.setAttribute("sandbox", "allow-same-origin");
  iframe.title = "Slip measure";
  iframe.style.position = "fixed";
  iframe.style.left = "-10000px";
  iframe.style.top = "0";
  iframe.style.width = `${dims.w}px`;
  iframe.style.height = `${dims.h}px`;
  iframe.style.border = "none";
  iframe.srcdoc = html;
  document.body.appendChild(iframe);

  try {
    await new Promise<void>((resolve, reject) => {
      iframe.addEventListener("load", () => resolve(), { once: true });
      iframe.addEventListener("error", () => reject(new Error("Slip measure failed to load")), {
        once: true,
      });
    });

    const doc = iframe.contentDocument;
    if (!doc) throw new Error("Slip measure document unavailable");
    // Wait for the slip's images to finish loading before measuring.
    const images = Array.from(doc.images);
    await Promise.all(
      images.map(async (img) => {
        if (img.complete && img.naturalWidth > 0) return;
        await img.decode().catch(() => undefined);
      }),
    );

    return Math.max(
      doc.documentElement.scrollHeight,
      doc.body?.scrollHeight ?? 0,
    );
  } finally {
    iframe.remove();
  }
}

export async function captureSlip(
  html: string,
  paper: Template["paper"],
): Promise<string> {
  const dims = PAPER_PX[paper];
  const contentHeight = await measureSlipHeight(html, paper);
  const pages = Math.min(
    MAX_PAGES,
    Math.max(1, Math.ceil(contentHeight / dims.h)),
  );
  const captureHeight = pages * dims.h;

  const iframe = document.createElement("iframe");
  iframe.setAttribute("sandbox", "allow-same-origin");
  iframe.title = "Slip capture";
  iframe.style.position = "fixed";
  iframe.style.left = "-10000px";
  iframe.style.top = "0";
  iframe.style.width = `${dims.w}px`;
  iframe.style.height = `${captureHeight}px`;
  iframe.style.border = "none";
  iframe.srcdoc = html;
  document.body.appendChild(iframe);

  try {
    await new Promise<void>((resolve, reject) => {
      iframe.addEventListener("load", () => resolve(), { once: true });
      iframe.addEventListener("error", () => reject(new Error("Slip capture failed to load")), {
        once: true,
      });
    });

    const doc = iframe.contentDocument;
    if (!doc) throw new Error("Slip capture document unavailable");
    // Wait for the slip's images to finish loading before capturing.
    const images = Array.from(doc.images);
    await Promise.all(
      images.map(async (img) => {
        if (img.complete && img.naturalWidth > 0) return;
        await img.decode().catch(() => undefined);
      }),
    );

    const dataUrl = await toPng(doc.documentElement, {
      width: dims.w,
      height: captureHeight,
      canvasWidth: dims.w,
      canvasHeight: captureHeight,
      pixelRatio: 1,
      cacheBust: false,
    });
    if (pages === 1) return dataUrl;

    const img = await loadImage(dataUrl);
    const canvas = document.createElement("canvas");
    canvas.width = dims.w;
    canvas.height = captureHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");
    ctx.drawImage(img, 0, 0);
    ctx.strokeStyle = "#e11d48";
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    for (let n = 1; n < pages; n++) {
      const y = dims.h * n;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(dims.w, y);
      ctx.stroke();
    }
    return canvas.toDataURL("image/png");
  } finally {
    iframe.remove();
  }
}
