import { useCallback, useEffect, useRef, useState } from "react";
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

const CODE_KEY = "flint-access-code";

type Screen = "start" | "editor" | "review";

type ChatMessage =
  | { role: "user"; text: string }
  | { role: "flint"; text: string; tone?: "error" }
  | { role: "clarification"; text: string; options: string[] };

type Status = { live: boolean; remainingUsd: number };

type Review = { proposal: Template; summary: string; request: string };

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

function useRenderedHtml(source: string, orderId: string): { html: string; error: string | null } {
  const [html, setHtml] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const order =
      shop.orders.find((o) => o.id === orderId) ?? shop.orders[0]!;
    setError(null);
    renderTemplate(source, buildContext(shop, order))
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
  }, [source, orderId]);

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
          | { kind: "template"; source: string; summary: string }
          | { kind: "clarification"; question: string; options: string[] }
          | { kind: "reply"; message: string }
          | { kind: "error"; message: string };
        switch (result.kind) {
          case "template":
            setReview({
              proposal: { ...workingTemplate, source: result.source },
              summary: result.summary,
              request: trimmed,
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
    [accessCode, sendDisabled, workingTemplate],
  );

  const showSaveToast = () => {
    setToast("Saved ✓");
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2000);
  };

  const startWith = (template: Template) => {
    setWorkingTemplate(template);
    setReview(null);
    setScreen("editor");
  };

  const keepProposal = () => {
    if (!review) return;
    setWorkingTemplate(review.proposal);
    setReview(null);
    setScreen("editor");
  };

  const discardProposal = () => {
    setReview(null);
    setScreen("editor");
  };

  const tryAgainProposal = () => {
    if (!review) return;
    const request = review.request;
    setReview(null);
    setScreen("editor");
    void send(request, { tryAgain: true });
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
          </div>
        </section>
      )}

      {screen === "editor" && (
        <EditorScreen
          workingTemplate={workingTemplate}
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
          proposal={review.proposal}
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
  );
  const validation = validateTemplate(workingTemplate.source, shop);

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
  proposal,
  summary,
  orderId,
  onKeep,
  onTryAgain,
  onDiscard,
}: {
  workingTemplate: Template;
  proposal: Template;
  summary: string;
  orderId: string;
  onKeep: () => void;
  onTryAgain: () => void;
  onDiscard: () => void;
}) {
  const original = useRenderedHtml(workingTemplate.source, orderId);
  const proposed = useRenderedHtml(proposal.source, orderId);

  return (
    <section className="review">
      <h2 className="screen-title">Review Flint's change</h2>
      <p className="summary">{summary}</p>
      <div className="review-grid">
        <div className="review-column">
          <h3>Current</h3>
          <SlipPreview
            html={original.html}
            paper={workingTemplate.paper}
            title="Original slip"
          />
          {original.error && (
            <p className="validation bad">Render error: {original.error}</p>
          )}
        </div>
        <div className="review-column">
          <h3>Proposed</h3>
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
