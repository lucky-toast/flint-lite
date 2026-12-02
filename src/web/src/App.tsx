import { useEffect, useMemo, useState } from "react";
import { shop } from "../../core/data/shop";
import { templates } from "../../core/data/templates";
import {
  buildContext,
  renderTemplate,
  validateTemplate,
} from "../../core/liquid";
import type { Template } from "../../core/types";

const PAPER_PX: Record<Template["paper"], { w: number; h: number }> = {
  letter: { w: 816, h: 1056 },
  "4x6": { w: 384, h: 576 },
};

function useWindowWidth(): number {
  const [w, setW] = useState(() =>
    typeof window === "undefined" ? 1024 : window.innerWidth,
  );
  useEffect(() => {
    const onResize = () => setW(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return w;
}

export function App() {
  const [templateId, setTemplateId] = useState(templates[0]!.id);
  const [orderId, setOrderId] = useState(shop.defaultOrderId);
  const [html, setHtml] = useState("");
  const [renderError, setRenderError] = useState<string | null>(null);
  const windowWidth = useWindowWidth();

  const template = templates.find((t) => t.id === templateId) ?? templates[0]!;
  const order = shop.orders.find((o) => o.id === orderId) ?? shop.orders[0]!;

  const validation = useMemo(
    () => validateTemplate(template.source, shop),
    [template],
  );

  useEffect(() => {
    let cancelled = false;
    setRenderError(null);
    renderTemplate(
      template.source,
      buildContext(shop, order),
    )
      .then((out) => {
        if (!cancelled) setHtml(out);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setHtml("");
          setRenderError(err instanceof Error ? err.message : String(err));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [template, order]);

  const paper = PAPER_PX[template.paper];
  const scale = Math.min(1, Math.max(0.1, (windowWidth - 48) / paper.w));

  return (
    <main className="app">
      <header className="bar">
        <h1>Flint Lite</h1>
        <span className="shop-name">{shop.name}</span>
        <div className="controls">
          <label>
            Template
            <select
              value={templateId}
              onChange={(e) => setTemplateId(e.target.value)}
            >
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Order
            <select value={orderId} onChange={(e) => setOrderId(e.target.value)}>
              {shop.orders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label} — #{o.number}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className={`validation ${validation.ok ? "ok" : "bad"}`}>
          {validation.ok
            ? `Valid against all ${shop.orders.length} orders`
            : `Invalid: ${validation.error}`}
        </p>
        {renderError ? <p className="validation bad">Render error: {renderError}</p> : null}
      </header>
      <div
        className="stage"
        style={{ width: paper.w * scale, height: paper.h * scale }}
      >
        <iframe
          title="Packing slip preview"
          sandbox=""
          srcDoc={html}
          style={{
            width: paper.w,
            height: paper.h,
            transform: `scale(${scale})`,
            transformOrigin: "top left",
            border: "1px solid #ccc",
            background: "#fff",
          }}
        />
      </div>
    </main>
  );
}
