import { useCallback, useEffect, useRef, useState } from "react";
import { shop } from "../../core/data/shop";
import { templates } from "../../core/data/templates";
import {
  buildContext,
  renderTemplate,
  validateTemplate,
} from "../../core/liquid";
import type { Template } from "../../core/types";
import { captureSlip } from "./captureSlip";

const PAPER_PX: Record<Template["paper"], { w: number; h: number }> = {
  letter: { w: 816, h: 1056 },
  "4x6": { w: 384, h: 576 },
};

const CODE_KEY = "flint-access-code";

type Screen = "start" | "editor" | "review";

type ChatMessage =
  | { role: "user"; text: string }
  | { role: "flint"; text: string; tone?: "error" }
  | { role: "clarification"; text: string; options: string[] };

type Status = { live: boolean; remainingUsd: number };

type Review = { proposal: Template; summary: string; request: string; images: string[]; referenceImage?: string; referenceMessage?: string };

function readAccessCode(): string {
  const match = /#code=(.+)/.exec(window.location.hash);
  if (match) {
    const code = decodeURIComponent(match[1]!);
    try {
      localStorage.setItem(CODE_KEY, code);
    } catch {
      // localStorage may be unavailable; the code still applies this session.
    }
    history.replaceState(
      null,
      "",
      window.location.pathname + window.location.search,
    );
    return code;
  }
  try {
    return localStorage.getItem(CODE_KEY) ?? "";
  } catch {
    return "";
  }
}

/** Runs the visual check once; returns the fixed source or null to keep the build as-is. */
async function runVisualCheck(args: {
  source: string;
  paper: Template["paper"];
  images: string[];
  referenceImage: string;
  message: string;
  accessCode: string;
  orderId: string;
}): Promise<{ source: string; summary: string; images: string[] } | null> {
  const { source, paper, images, referenceImage, message, accessCode, orderId } = args;
  try {
    const order =
      shop.orders.find((o) => o.id === orderId) ?? shop.orders[0]!;
    const html = await renderTemplate(
      source,
      buildContext(shop, order, images),
    );
    if (!html) return null;
    const renderImage = await captureSlip(html, paper);
    const res = await fetch("/api/visual-check", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Access-Code": accessCode,
      },
      body: JSON.stringify({
        source,
        paper,
        images,
        referenceImage,
        renderImage,
        message,
      }),
    });
    if (!res.ok) return null;
    const data: unknown = await res.json().catch(() => null);
    if (
      data &&
      typeof data === "object" &&
      (data as { kind?: unknown }).kind === "template" &&
      typeof (data as { source?: unknown }).source === "string" &&
      typeof (data as { summary?: unknown }).summary === "string"
    ) {
      const rawImages = (data as { images?: unknown }).images;
      const mergedImages =
        Array.isArray(rawImages) &&
        rawImages.every((name): name is string => typeof name === "string")
          ? (rawImages as string[])
          : images;
      return {
        source: (data as { source: string }).source,
        summary: (data as { summary: string }).summary,
        images: mergedImages,
      };
    }
    return null;
  } catch {
    return null;
  }
}

async function downscaleToJpeg(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const max = 1600;
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.85);
}

function useRenderedHtml(source: string, orderId: string, imageNames: string[] = []): { html: string; error: string | null } {
  const [html, setHtml] = useState("");
  const [error, setError] = useState<string | null>(null);
  const key = imageNames.join(",");

  useEffect(() => {
    let cancelled = false;
    const order =
      shop.orders.find((o) => o.id === orderId) ?? shop.orders[0]!;
    setError(null);
    renderTemplate(source, buildContext(shop, order, key ? key.split(",") : []))
      .then((out) => {
        if (!cancelled) setHtml(out);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setHtml("");
          setError(err instanceof Error ? err.message : String(err));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [source, orderId, key]);

  return { html, error };
}

export function SlipPreview({
  html,
  paper,
  title,
}: {
  html: string;
  paper: Template["paper"];
  title: string;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const observe = () => setWidth(el.clientWidth);
    observe();
    const ro = new ResizeObserver(observe);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const dims = PAPER_PX[paper];
  const scale = width > 0 ? Math.min(1, width / dims.w) : 0;

  return (
    <div ref={wrapRef} className="slip-wrap">
      {width > 0 && (
        <div
          className="slip-frame"
          style={{ width: dims.w * scale, height: dims.h * scale }}
        >
          <iframe
            title={title}
            sandbox=""
            scrolling="no"
            srcDoc={html}
            style={{
              width: dims.w,
              height: dims.h,
              transform: `scale(${scale})`,
              transformOrigin: "top left",
              border: "1px solid #ccc",
              background: "#fff",
            }}
          />
        </div>
      )}
    </div>
  );
}

export function App() {
  const [screen, setScreen] = useState<Screen>("start");
  const [workingTemplate, setWorkingTemplate] = useState<Template>(templates[0]!);
  const [workingImages, setWorkingImages] = useState<string[]>([]);
  const [refPaper, setRefPaper] = useState<Template["paper"]>("letter");
  const [refMessage, setRefMessage] = useState("");
  const [refBuilding, setRefBuilding] = useState(false);
  const [refChecking, setRefChecking] = useState(false);
  const [refNotice, setRefNotice] = useState<string | null>(null);
  const refFileRef = useRef<File | null>(null);
  const [orderId, setOrderId] = useState(shop.defaultOrderId);
  const [accessCode, setAccessCode] = useState(() => readAccessCode());
  const [accessDenied, setAccessDenied] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const [review, setReview] = useState<Review | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/status")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: Status | null) => {
        if (!cancelled && data) setStatus(data);
      })
      .catch(() => {
        if (!cancelled) setStatus(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    };
  }, []);

  const sendDisabled =
    accessCode === "" ||
    accessDenied ||
    thinking ||
    (status !== null && !status.live);

  const send = useCallback(
    async (text: string, opts?: { tryAgain?: boolean }) => {
      const trimmed = text.trim();
      if (!trimmed || sendDisabled) return;
      const tryAgain = opts?.tryAgain ?? false;
      setMessages((msgs) => [...msgs, { role: "user", text: trimmed }]);
      setInput("");
      setThinking(true);
      try {
        const res = await fetch("/api/edit", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Access-Code": accessCode,
          },
          body: JSON.stringify({
            template: workingTemplate,
            request: trimmed,
            tryAgain,
            images: workingImages,
          }),
        });
        const data: unknown = await res.json().catch(() => null);
        if (res.status === 401) {
          setAccessDenied(true);
          setMessages((msgs) => [
            ...msgs,
            {
              role: "flint",
              tone: "error",
              text: "That access code didn't work. Ask for a fresh link and try again.",
            },
          ]);
          return;
        }
        if (res.status === 503 || res.status === 400) {
          const message =
            data &&
            typeof data === "object" &&
            typeof (data as { error?: unknown }).error === "string"
              ? (data as { error: string }).error
              : "Flint is unavailable right now. Try again in a bit.";
          setMessages((msgs) => [
            ...msgs,
            { role: "flint", tone: "error", text: message },
          ]);
          return;
        }
        if (!res.ok) {
          setMessages((msgs) => [
            ...msgs,
            {
              role: "flint",
              tone: "error",
              text: "Flint hit a snag. Try again in a moment.",
            },
          ]);
          return;
        }
        const result = data as
          | { kind: "template"; source: string; summary: string; name?: string; images?: string[] }
          | { kind: "clarification"; question: string; options: string[] }
          | { kind: "reply"; message: string }
          | { kind: "error"; message: string };
        switch (result.kind) {
          case "template":
            setReview({
              proposal: { ...workingTemplate, source: result.source },
              summary: result.summary,
              request: trimmed,
              images: result.images ?? workingImages,
            });
            setScreen("review");
            break;
          case "clarification":
            setMessages((msgs) => [
              ...msgs,
              {
                role: "clarification",
                text: result.question,
                options: result.options,
              },
            ]);
            break;
          case "reply":
            setMessages((msgs) => [...msgs, { role: "flint", text: result.message }]);
            break;
          case "error":
            setMessages((msgs) => [
              ...msgs,
              { role: "flint", tone: "error", text: result.message },
            ]);
            break;
          default:
            setMessages((msgs) => [
              ...msgs,
              { role: "flint", text: "Hmm, that answer didn't parse. Try again." },
            ]);
            break;
        }
      } catch {
        setMessages((msgs) => [
          ...msgs,
          {
            role: "flint",
            tone: "error",
            text: "Couldn't reach Flint. Check your connection and try again.",
          },
        ]);
      } finally {
        setThinking(false);
      }
    },
    [accessCode, sendDisabled, workingTemplate, workingImages],
  );

  const showSaveToast = () => {
    setToast("Saved ✓");
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2000);
  };

  const startWith = (template: Template) => {
    setWorkingTemplate(template);
    setWorkingImages([]);
    setReview(null);
    setScreen("editor");
  };

  const keepProposal = () => {
    if (!review) return;
    setWorkingTemplate(review.proposal);
    setWorkingImages(review.images);
    setReview(null);
    setScreen("editor");
  };

  const discardProposal = () => {
    const wasReference = review?.referenceImage !== undefined;
    setReview(null);
    setScreen(wasReference ? "start" : "editor");
  };

  const buildReference = useCallback(
    async (imageDataUrl: string, paper: Template["paper"], tryAgain: boolean, message = "") => {
      if (accessCode === "" || refBuilding) return;
      setRefBuilding(true);
      setRefNotice(null);
      try {
        const res = await fetch("/api/reference", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Access-Code": accessCode,
          },
          body: JSON.stringify({ image: imageDataUrl, paper, tryAgain, message }),
        });
        const data: unknown = await res.json().catch(() => null);
        const errText =
          data &&
          typeof data === "object" &&
          typeof (data as { error?: unknown }).error === "string"
            ? (data as { error: string }).error
            : null;
        if (res.status === 401) {
          setAccessDenied(true);
          setRefNotice("That access code didn't work. Ask for a fresh link and try again.");
          return;
        }
        if (!res.ok) {
          setRefNotice(errText ?? "Flint is unavailable right now. Try again in a bit.");
          return;
        }
        const result = data as
          | { kind: "template"; source: string; summary: string; name?: string; images?: string[] }
          | { kind: "rejected"; reason: string }
          | { kind: "reply"; message: string }
          | { kind: "error"; message: string };
        switch (result.kind) {
          case "template": {
            let finalSource = result.source;
            let finalSummary = result.summary;
            let finalImages = result.images ?? [];
            setRefChecking(true);
            try {
              const check = await runVisualCheck({
                source: result.source,
                paper,
                images: result.images ?? [],
                referenceImage: imageDataUrl,
                message,
                accessCode,
                orderId,
              });
              if (check) {
                finalSource = check.source;
                finalSummary = `${result.summary} ${check.summary}`;
                finalImages = check.images;
              }
            } finally {
              setRefChecking(false);
            }
            setReview({
              proposal: {
                id: "built",
                name: result.name ?? "Built",
                builtIn: false,
                paper,
                source: finalSource,
              },
              summary: finalSummary,
              request: "",
              images: finalImages,
              referenceImage: imageDataUrl,
              referenceMessage: message,
            });
            setScreen("review");
            break;
          }
          case "rejected":
            setRefNotice(result.reason);
            break;
          case "reply":
            setRefNotice(result.message);
            break;
          case "error":
            setRefNotice(result.message);
            break;
          default:
            setRefNotice("Hmm, that answer didn't parse. Try again.");
            break;
        }
      } catch {
        setRefNotice("Couldn't reach Flint. Check your connection and try again.");
      } finally {
        setRefBuilding(false);
      }
    },
    [accessCode, refBuilding, orderId],
  );

  const tryAgainProposal = () => {
    if (!review) return;
    if (review.referenceImage) {
      const imageDataUrl = review.referenceImage;
      const paper = review.proposal.paper;
      const message = review.referenceMessage ?? "";
      setReview(null);
      setScreen("start");
      void buildReference(imageDataUrl, paper, true, message);
      return;
    }
    const request = review.request;
    setReview(null);
    setScreen("editor");
    void send(request, { tryAgain: true });
  };

  const onReferenceFile = (file: File | null) => {
    refFileRef.current = file;
    setRefNotice(null);
  };

  const onBuildFromReference = async () => {
    const file = refFileRef.current;
    if (!file || accessCode === "" || refBuilding) return;
    try {
      const dataUrl = await downscaleToJpeg(file);
      void buildReference(dataUrl, refPaper, false, refMessage);
    } catch {
      setRefNotice("That image couldn't be read. Try a different picture.");
    }
  };

  return (
    <main className="app">
      <header className="bar">
        <h1>Flint Lite</h1>
        <span className="shop-name">{shop.name}</span>
        <div className="controls">
          {screen !== "start" && (
            <label>
              Order
              <select
                value={orderId}
                onChange={(e) => setOrderId(e.target.value)}
              >
                {shop.orders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label} — #{o.number}
                  </option>
                ))}
              </select>
            </label>
          )}
          {screen === "editor" && (
            <button type="button" onClick={showSaveToast}>
              Save
            </button>
          )}
        </div>
        {toast && <div className="toast">{toast}</div>}
      </header>

      {screen === "start" && (
        <section>
          <h2 className="screen-title">Pick a packing slip to start</h2>
          <div className="cards">
            {templates.map((t) => (
              <StartCard
                key={t.id}
                template={t}
                orderId={orderId}
                onPick={() => startWith(t)}
              />
            ))}
            <div className="card ref-card">
              <span className="card-name">Build from a reference image</span>
              <span className="card-paper">Upload a packing slip you like</span>
              <label className="ref-row">
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => onReferenceFile(e.target.files?.[0] ?? null)}
                />
              </label>
              <label className="ref-row">
                Paper
                <select
                  value={refPaper}
                  onChange={(e) => setRefPaper(e.target.value as Template["paper"])}
                >
                  <option value="letter">Letter</option>
                  <option value="4x6">4×6</option>
                </select>
              </label>
              <label className="ref-row">
                <textarea
                  value={refMessage}
                  onChange={(e) => setRefMessage(e.target.value.slice(0, 1000))}
                  placeholder="Anything Flint should know? (optional)"
                  maxLength={1000}
                  rows={3}
                />
              </label>
              <button
                type="button"
                className="ref-build"
                disabled={accessCode === "" || refBuilding}
                onClick={() => void onBuildFromReference()}
              >
                {refChecking
                  ? "Flint is checking its work…"
                  : refBuilding
                    ? "Flint is building your slip…"
                    : "Build"}
              </button>
              {refChecking && <span>Flint is checking its work…</span>}
              {refBuilding && !refChecking && <span>Flint is building your slip…</span>}
              {refNotice && <p className="validation bad">{refNotice}</p>}
            </div>
          </div>
        </section>
      )}

      {screen === "editor" && (
        <EditorScreen
          workingTemplate={workingTemplate}
          workingImages={workingImages}
          orderId={orderId}
          messages={messages}
          input={input}
          onInputChange={setInput}
          thinking={thinking}
          sendDisabled={sendDisabled}
          accessCode={accessCode}
          accessDenied={accessDenied}
          status={status}
          onSend={() => void send(input)}
          onChip={(option) => void send(option)}
        />
      )}

      {screen === "review" && review && (
        <ReviewScreen
          workingTemplate={workingTemplate}
          workingImages={workingImages}
          proposal={review.proposal}
          proposalImages={review.images}
          referenceImage={review.referenceImage}
          summary={review.summary}
          orderId={orderId}
          onKeep={keepProposal}
          onTryAgain={tryAgainProposal}
          onDiscard={discardProposal}
        />
      )}
    </main>
  );
}

function StartCard({
  template,
  orderId,
  onPick,
}: {
  template: Template;
  orderId: string;
  onPick: () => void;
}) {
  const { html } = useRenderedHtml(template.source, orderId);
  return (
    <button type="button" className="card" onClick={onPick}>
      <span className="card-name">{template.name}</span>
      <span className="card-paper">{template.paper === "letter" ? "Letter" : "4×6"}</span>
      <span className="card-thumb">
        <SlipPreview html={html} paper={template.paper} title={`${template.name} preview`} />
      </span>
    </button>
  );
}

function EditorScreen({
  workingTemplate,
  workingImages,
  orderId,
  messages,
  input,
  onInputChange,
  thinking,
  sendDisabled,
  accessCode,
  accessDenied,
  status,
  onSend,
  onChip,
}: {
  workingTemplate: Template;
  workingImages: string[];
  orderId: string;
  messages: ChatMessage[];
  input: string;
  onInputChange: (value: string) => void;
  thinking: boolean;
  sendDisabled: boolean;
  accessCode: string;
  accessDenied: boolean;
  status: Status | null;
  onSend: () => void;
  onChip: (option: string) => void;
}) {
  const { html, error: renderError } = useRenderedHtml(
    workingTemplate.source,
    orderId,
    workingImages,
  );
  const validation = validateTemplate(workingTemplate.source, shop, workingImages);

  return (
    <section className="editor">
      <div className="editor-slip">
        <SlipPreview
          html={html}
          paper={workingTemplate.paper}
          title="Working slip preview"
        />
        <p className={`validation ${validation.ok ? "ok" : "bad"}`}>
          {validation.ok
            ? `Valid against all ${shop.orders.length} orders`
            : `Invalid: ${validation.error}`}
        </p>
        {renderError && <p className="validation bad">Render error: {renderError}</p>}
      </div>

      <div className="chat">
        {(accessCode === "" || accessDenied) && (
          <p className="notice">
            Ask for an access link to chat with Flint.
          </p>
        )}
        {accessCode !== "" && !accessDenied && status !== null && !status.live && (
          <p className="notice">Flint is offline right now. Try again later.</p>
        )}
        <div className="messages">
          {messages.map((message, index) => {
            if (message.role === "user") {
              return (
                <div key={index} className="message user">
                  {message.text}
                </div>
              );
            }
            if (message.role === "clarification") {
              return (
                <div key={index} className="message flint">
                  <p className="message-text">{message.text}</p>
                  <div className="chips">
                    {message.options.map((option) => (
                      <button
                        key={option}
                        type="button"
                        className="chip"
                        disabled={sendDisabled}
                        onClick={() => onChip(option)}
                      >
                        {option}
                      </button>
                    ))}
                  </div>
                </div>
              );
            }
            return (
              <div
                key={index}
                className={`message flint ${message.tone === "error" ? "error" : ""}`}
              >
                {message.text}
              </div>
            );
          })}
          {thinking && (
            <div className="message flint thinking">Flint is thinking…</div>
          )}
        </div>
        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault();
            onSend();
          }}
        >
          <input
            value={input}
            onChange={(e) => onInputChange(e.target.value)}
            placeholder="Describe a change…"
            disabled={sendDisabled}
          />
          <button type="submit" disabled={sendDisabled || input.trim() === ""}>
            Send
          </button>
        </form>
      </div>
    </section>
  );
}

function ReviewScreen({
  workingTemplate,
  workingImages,
  proposal,
  proposalImages,
  referenceImage,
  summary,
  orderId,
  onKeep,
  onTryAgain,
  onDiscard,
}: {
  workingTemplate: Template;
  workingImages: string[];
  proposal: Template;
  proposalImages: string[];
  referenceImage?: string;
  summary: string;
  orderId: string;
  onKeep: () => void;
  onTryAgain: () => void;
  onDiscard: () => void;
}) {
  const original = useRenderedHtml(workingTemplate.source, orderId, workingImages);
  const proposed = useRenderedHtml(proposal.source, orderId, proposalImages);
  const isReference = referenceImage !== undefined;

  return (
    <section className="review">
      <h2 className="screen-title">{isReference ? "Review your new slip" : "Review Flint's change"}</h2>
      <p className="summary">{summary}</p>
      <div className="review-grid">
        <div className="review-column">
          <h3>{isReference ? "Reference" : "Current"}</h3>
          {isReference ? (
            <img src={referenceImage!} alt="Reference packing slip" style={{ width: "100%", display: "block" }} />
          ) : (
            <>
              <SlipPreview
                html={original.html}
                paper={workingTemplate.paper}
                title="Original slip"
              />
              {original.error && (
                <p className="validation bad">Render error: {original.error}</p>
              )}
            </>
          )}
        </div>
        <div className="review-column">
          <h3>{isReference ? "Built slip" : "Proposed"}</h3>
          <SlipPreview
            html={proposed.html}
            paper={proposal.paper}
            title="Proposed slip"
          />
          {proposed.error && (
            <p className="validation bad">Render error: {proposed.error}</p>
          )}
        </div>
      </div>
      <div className="review-actions">
        <button type="button" className="primary" onClick={onKeep}>
          Keep it
        </button>
        <button type="button" onClick={onTryAgain}>
          Try again
        </button>
        <button type="button" onClick={onDiscard}>
          Discard
        </button>
      </div>
    </section>
  );
}
