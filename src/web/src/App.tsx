import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { getShop, shop, shops } from "../../core/data/shop";
import type { Shop } from "../../core/types";
import { templates } from "../../core/data/templates";
import {
  buildContext,
  renderTemplate,
  validateTemplate,
} from "../../core/liquid";
import type { Template } from "../../core/types";
import { diffLines } from "diff";
import { captureSlip, measureSlipHeight } from "./captureSlip";
import {
  createSavedTemplate,
  entryToImages,
  entryToTemplate,
  loadSavedTemplates,
  updateSavedTemplate,
  upsertSavedTemplate,
  type SavedTemplate,
} from "./savedTemplates";

const PAPER_PX: Record<Template["paper"], { w: number; h: number }> = {
  letter: { w: 816, h: 1056 },
  "4x6": { w: 384, h: 576 },
};

const CODE_KEY = "flint-access-code";

type Screen = "shops" | "start" | "editor" | "review";

type PreviewMode = "preview" | "code";

type ChatMessage =
  | { role: "user"; text: string }
  | { role: "flint"; text: string; tone?: "error" }
  | { role: "clarification"; text: string; options: string[] };

type Status = { live: boolean; remainingUsd: number };

type ChainInfo = { responseId: string; callId: string; tool: string; storedBytes: number };

type Review = { proposal: Template; summary: string; request: string; images: string[]; referenceImage?: string; referenceMessage?: string; chain?: ChainInfo | null };

function shopDescription(s: Shop): string {
  const platform = s.platform === "ebay" ? "eBay" : "Etsy";
  if (s.id === "aurora-maple-works") return `Handmade goods on ${platform}`;
  if (s.id === "peel-and-stick-studio") return `Stickers on ${platform}`;
  if (s.id === "juniper-grove-coffee") return `Coffee on ${platform}`;
  return `Goods on ${platform}`;
}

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
  shop: Shop;
}): Promise<{ source: string; summary: string; images: string[] } | null> {
  const { source, paper, images, referenceImage, message, accessCode, orderId } = args;
  const activeShop = args.shop;
  try {
    const order =
      activeShop.orders.find((o) => o.id === orderId) ?? activeShop.orders[0]!;
    const html = await renderTemplate(
      source,
      buildContext(activeShop, order, images),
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
        shopId: activeShop.id,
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

function useRenderedHtml(source: string, orderId: string, activeShop: Shop, imageNames: string[] = []): { html: string; error: string | null } {
  const [html, setHtml] = useState("");
  const [error, setError] = useState<string | null>(null);
  const key = imageNames.join(",");

  useEffect(() => {
    let cancelled = false;
    const order =
      activeShop.orders.find((o) => o.id === orderId) ?? activeShop.orders[0]!;
    setError(null);
    renderTemplate(source, buildContext(activeShop, order, key ? key.split(",") : []))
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
  }, [source, orderId, activeShop, key]);

  return { html, error };
}

const MAX_PREVIEW_PAGES = 4;

const CARD_ACCENTS = ["#2F4858", "#C8435A", "#E8B04A", "#9C8BD9"];

export function SlipPreview({
  html,
  paper,
  title,
  onPageCount,
}: {
  html: string;
  paper: Template["paper"];
  title: string;
  onPageCount?: (pages: number) => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [height, setHeight] = useState(0);
  const [contentHeight, setContentHeight] = useState<number | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const observe = () => {
      setWidth(el.clientWidth);
      setHeight(el.clientHeight);
    };
    observe();
    const ro = new ResizeObserver(observe);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!html) {
      setContentHeight(null);
      return;
    }
    let cancelled = false;
    setContentHeight(null);
    measureSlipHeight(html, paper)
      .then((height) => {
        if (!cancelled) setContentHeight(height);
      })
      .catch(() => {
        if (!cancelled) setContentHeight(null);
      });
    return () => {
      cancelled = true;
    };
  }, [html, paper]);

  const dims = PAPER_PX[paper];
  const scale =
    width > 0
      ? height > 0
        ? Math.min(1, width / dims.w, height / dims.h)
        : Math.min(1, width / dims.w)
      : 0;
  const pages =
    contentHeight === null
      ? 1
      : Math.min(MAX_PREVIEW_PAGES, Math.max(1, Math.ceil(contentHeight / dims.h)));
  const previewHeight = pages * dims.h;

  useEffect(() => {
    onPageCount?.(pages);
  }, [pages, onPageCount]);

  return (
    <div ref={wrapRef} className="slip-wrap">
      {width > 0 && (
        <div
          className="slip-frame"
          style={{
            width: dims.w * scale,
            height: previewHeight * scale,
            position: "relative",
          }}
        >
          <iframe
            title={title}
            /* allow-same-origin without allow-scripts: Chrome sometimes fails to paint
               opaque-origin empty-sandbox scaled-down Letter iframes, so previews use the
               same same-origin, script-free sandbox as the measuring/capture iframe —
               template code still cannot run. */
            sandbox="allow-same-origin"
            scrolling="no"
            srcDoc={html}
            style={{
              width: dims.w,
              height: previewHeight,
              transform: `scale(${scale})`,
              transformOrigin: "top left",
              border: "1px solid #ccc",
              background: "#fff",
            }}
          />
          {pages > 1 &&
            Array.from({ length: pages - 1 }, (_, index) => index + 1).map(
              (n) => (
                <div
                  key={n}
                  aria-hidden="true"
                  style={{
                    position: "absolute",
                    left: 0,
                    top: dims.h * n * scale,
                    width: "100%",
                    borderTop: "2px dashed #e11d48",
                    pointerEvents: "none",
                  }}
                />
              ),
            )}
        </div>
      )}
    </div>
  );
}

function ViewToggle({
  value,
  onChange,
  label,
}: {
  value: PreviewMode;
  onChange: (mode: PreviewMode) => void;
  label: string;
}) {
  return (
    <div className="seg-toggle" role="group" aria-label={label}>
      <button
        type="button"
        className={value === "preview" ? "seg-btn selected" : "seg-btn"}
        aria-pressed={value === "preview"}
        onClick={() => onChange("preview")}
      >
        Preview
      </button>
      <button
        type="button"
        className={value === "code" ? "seg-btn selected" : "seg-btn"}
        aria-pressed={value === "code"}
        onClick={() => onChange("code")}
      >
        Code
      </button>
    </div>
  );
}

const LIQUID_TOKEN = /({%.*?%}|{{.*?}})/g;

function renderCodeLine(line: string) {
  return line.split(LIQUID_TOKEN).map((part, index) =>
    part.startsWith("{%") || part.startsWith("{{") ? (
      <span key={index} className="tok-liquid">
        {part}
      </span>
    ) : (
      <span key={index}>{part}</span>
    ),
  );
}

function splitIntoLines(source: string): string[] {
  if (source === "") return [""];
  return (source.endsWith("\n") ? source.slice(0, -1) : source).split("\n");
}

function CodeSheet({ source }: { source: string }) {
  const lines = splitIntoLines(source);
  return (
    <div className="code-sheet">
      <div className="code-scroll">
        {lines.map((line, index) => (
          <div key={index} className="code-line">
            <span className="code-gutter" aria-hidden="true">
              {index + 1}
            </span>
            <span className="code-text">{renderCodeLine(line)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

type FlatDiffLine = {
  kind: "add" | "del" | "same";
  text: string;
  proposedNumber: number | null;
  runId: number;
};

function DiffSheet({
  originalSource,
  proposedSource,
}: {
  originalSource: string;
  proposedSource: string;
}) {
  const flat = useMemo<FlatDiffLine[]>(() => {
    const out: FlatDiffLine[] = [];
    let proposed = 0;
    let run = -1;
    for (const change of diffLines(originalSource, proposedSource)) {
      const kind = change.added ? "add" : change.removed ? "del" : "same";
      if (kind === "same") run += 1;
      for (const text of splitIntoLines(change.value)) {
        if (kind === "del") {
          out.push({ kind, text, proposedNumber: null, runId: -1 });
        } else {
          proposed += 1;
          out.push({ kind, text, proposedNumber: proposed, runId: kind === "same" ? run : -1 });
        }
      }
    }
    return out;
  }, [originalSource, proposedSource]);

  const addedCount = flat.filter((l) => l.kind === "add").length;
  const removedCount = flat.filter((l) => l.kind === "del").length;

  const [expandedRuns, setExpandedRuns] = useState<Set<number>>(new Set());
  useEffect(() => {
    setExpandedRuns(new Set());
  }, [originalSource, proposedSource]);

  const visible: (FlatDiffLine | { collapseRun: number; hidden: number; total: number })[] = [];
  let i = 0;
  while (i < flat.length) {
    const line = flat[i]!;
    if (line.kind !== "same") {
      visible.push(line);
      i += 1;
      continue;
    }
    const runId = line.runId;
    const runLines: FlatDiffLine[] = [];
    while (i < flat.length && flat[i]!.kind === "same" && flat[i]!.runId === runId) {
      runLines.push(flat[i]!);
      i += 1;
    }
    if (runLines.length > 6 && !expandedRuns.has(runId)) {
      visible.push(...runLines.slice(0, 3));
      visible.push({
        collapseRun: runId,
        hidden: runLines.length - 6,
        total: runLines.length,
      });
      visible.push(...runLines.slice(-3));
    } else {
      visible.push(...runLines);
    }
  }

  return (
    <div className="code-sheet diff-sheet">
      <div className="diff-summary">
        <span className="diff-add-count">+{addedCount}</span> <span className="diff-del-count">&minus;{removedCount} lines</span>
      </div>
      <div className="code-scroll">
        {visible.map((row, index) =>
          "collapseRun" in row ? (
            <button
              key={`collapse-${row.collapseRun}-${index}`}
              type="button"
              className="code-line diff-collapse"
              onClick={() =>
                setExpandedRuns((prev) => {
                  const next = new Set(prev);
                  next.add(row.collapseRun);
                  return next;
                })
              }
            >
              <span className="code-gutter" aria-hidden="true">
                ⋯
              </span>
              <span className="code-text">
                ⋯ {row.hidden} unchanged line{row.hidden === 1 ? "" : "s"}
              </span>
            </button>
          ) : (
            <div
              key={`${row.kind}-${row.proposedNumber ?? "del"}-${index}`}
              className={`code-line diff-line ${row.kind === "add" ? "diff-add" : row.kind === "del" ? "diff-del" : ""}`}
            >
              <span className="code-gutter" aria-hidden="true">
                <span className="diff-sign">{row.kind === "add" ? "+" : row.kind === "del" ? "−" : ""}</span>
                {row.proposedNumber ?? ""}
              </span>
              <span className="code-text">{renderCodeLine(row.text)}</span>
            </div>
          ),
        )}
      </div>
    </div>
  );
}

export function App() {
  const [screen, setScreen] = useState<Screen>("shops");
  const [selectedShopId, setSelectedShopId] = useState<string>(shop.id);
  const activeShop = getShop(selectedShopId) ?? shop;
  const [workingTemplate, setWorkingTemplate] = useState<Template>(templates[0]!);
  const [workingImages, setWorkingImages] = useState<string[]>([]);
  const [refPaper, setRefPaper] = useState<Template["paper"]>("letter");
  const [refMessage, setRefMessage] = useState("");
  const [refBuilding, setRefBuilding] = useState(false);
  const [refChecking, setRefChecking] = useState(false);
  const [refNotice, setRefNotice] = useState<string | null>(null);
  const refFileRef = useRef<File | null>(null);
  const [refFileName, setRefFileName] = useState<string | null>(null);
  const [refPreviewUrl, setRefPreviewUrl] = useState<string | null>(null);
  const [refPendingImage, setRefPendingImage] = useState<string | null>(null);
  const [orderId, setOrderId] = useState(shop.defaultOrderId);
  const [accessCode, setAccessCode] = useState(() => readAccessCode());
  const [accessDenied, setAccessDenied] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chain, setChain] = useState<ChainInfo | null>(null);
  const chainRef = useRef<ChainInfo | null>(null);
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const [review, setReview] = useState<Review | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);
  const [savedTemplates, setSavedTemplates] = useState<SavedTemplate[]>(() =>
    loadSavedTemplates(),
  );
  const [savedId, setSavedId] = useState<string | null>(null);
  const [defaultSaveName, setDefaultSaveName] = useState("");
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [saveNameError, setSaveNameError] = useState<string | null>(null);
  const [editorMode, setEditorMode] = useState<PreviewMode>("preview");
  const [reviewMode, setReviewMode] = useState<PreviewMode>("preview");

  const setChainAndRef = useCallback((next: ChainInfo | null) => {
    chainRef.current = next;
    setChain(next);
  }, []);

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
    async (text: string, opts?: { tryAgain?: boolean; chainOverride?: ChainInfo | null }) => {
      const trimmed = text.trim();
      if (!trimmed || sendDisabled) return;
      const tryAgain = opts?.tryAgain ?? false;
      const sentChain =
        opts?.chainOverride !== undefined
          ? opts.chainOverride
          : chainRef.current;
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
            chain: sentChain,
            shopId: activeShop.id,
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
          | { kind: "clarification"; question: string; options: string[]; chain?: ChainInfo | null }
          | { kind: "reply"; message: string; chain?: ChainInfo | null }
          | { kind: "error"; message: string };
        switch (result.kind) {
          case "template":
            setReview({
              proposal: { ...workingTemplate, source: result.source },
              summary: result.summary,
              request: trimmed,
              images: result.images ?? workingImages,
              chain: sentChain,
            });
            setScreen("review");
            break;
          case "clarification":
            setChainAndRef(result.chain ?? null);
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
            setChainAndRef(result.chain ?? null);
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
    [accessCode, sendDisabled, setChainAndRef, workingTemplate, workingImages, activeShop],
  );

  const showToast = (message: string) => {
    setToast(message);
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2000);
  };

  const showSaveToast = () => showToast("Saved ✓");

  const showSaveErrorToast = () =>
    showToast("Couldn't save: your browser's storage is full.");

  // Leaving the editor (Save, breadcrumb, logo, or any other exit to the
  // template list or shop picker) clears the Flint chat, so opening any
  // template next time starts with an empty chat.
  useEffect(() => {
    if (screen === "shops" || screen === "start") {
      setMessages([]);
      setChainAndRef(null);
    }
  }, [screen, setChainAndRef]);

  useEffect(() => {
    if (screen === "start") {
      setSavedTemplates(loadSavedTemplates());
    }
  }, [screen]);

  const onSaveClick = () => {
    if (savedId !== null) {
      const existing = loadSavedTemplates().find((e) => e.id === savedId);
      if (!existing) {
        // Saved entry no longer exists; fall back to first-save flow.
        setSaveName(defaultSaveName || workingTemplate.name);
        setSaveNameError(null);
        setSaveModalOpen(true);
        return;
      }
      const updated = updateSavedTemplate(
        existing,
        workingTemplate,
        workingImages,
      );
      if (!upsertSavedTemplate(updated)) {
        showSaveErrorToast();
        return;
      }
      setSavedTemplates(loadSavedTemplates());
      showSaveToast();
      setChainAndRef(null);
      setScreen("start");
      return;
    }
    setSaveName(defaultSaveName || workingTemplate.name);
    setSaveNameError(null);
    setSaveModalOpen(true);
  };

  const confirmFirstSave = () => {
    const name = saveName.trim();
    if (name.length < 1 || name.length > 60) {
      setSaveNameError("Name must be 1 to 60 characters.");
      return;
    }
    const entry = createSavedTemplate(name, workingTemplate, workingImages, activeShop.id);
    if (!upsertSavedTemplate(entry)) {
      setSaveModalOpen(false);
      showSaveErrorToast();
      return;
    }
    setSavedId(entry.id);
    setSavedTemplates(loadSavedTemplates());
    setSaveModalOpen(false);
    setSaveName("");
    setSaveNameError(null);
    showSaveToast();
    setChainAndRef(null);
    setScreen("start");
  };

  const cancelFirstSave = () => {
    setSaveModalOpen(false);
    setSaveName("");
    setSaveNameError(null);
  };

  useEffect(() => {
    if (!saveModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") cancelFirstSave();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saveModalOpen]);

  const pickShop = (next: Shop) => {
    setSelectedShopId(next.id);
    setOrderId(next.defaultOrderId);
    setScreen("start");
  };

  const startWith = (template: Template) => {
    setWorkingTemplate(template);
    setWorkingImages([]);
    setSavedId(null);
    setDefaultSaveName(`${template.name} (edited)`);
    setChainAndRef(null);
    setReview(null);
    setScreen("editor");
  };

  const startWithSaved = (entry: SavedTemplate) => {
    setWorkingTemplate(entryToTemplate(entry));
    setWorkingImages(entryToImages(entry));
    setSavedId(entry.id);
    setDefaultSaveName(entry.name);
    setChainAndRef(null);
    setReview(null);
    setScreen("editor");
  };

  const handleOrderChange = (nextOrderId: string) => {
    setOrderId(nextOrderId);
    setChainAndRef(null);
  };

  const keepProposal = () => {
    if (!review) return;
    const wasReference = review.referenceImage !== undefined;
    const summary = review.summary;
    const request = review.request;
    setMessages((msgs) => {
      const flintMessage: ChatMessage = { role: "flint", text: summary };
      if (!request) return [...msgs, flintMessage];
      const requestIndex = msgs
        .map((m, i) => (m.role === "user" && m.text === request ? i : -1))
        .filter((i) => i >= 0)
        .pop();
      if (requestIndex === undefined) return [...msgs, flintMessage];
      return [
        ...msgs.slice(0, requestIndex + 1),
        flintMessage,
        ...msgs.slice(requestIndex + 1),
      ];
    });
    setWorkingTemplate(review.proposal);
    setWorkingImages(review.images);
    if (wasReference) {
      setSavedId(null);
      setDefaultSaveName(review.proposal.name);
    }
    setChainAndRef(null);
    setReview(null);
    setScreen("editor");
  };

  const discardProposal = () => {
    const wasReference = review?.referenceImage !== undefined;
    setChainAndRef(null);
    setReview(null);
    setScreen(wasReference ? "start" : "editor");
  };

  const buildReference = useCallback(
    async (imageDataUrl: string, paper: Template["paper"], tryAgain: boolean, message = "") => {
      if (accessCode === "" || refBuilding) return;
      setRefBuilding(true);
      setRefChecking(false);
      setRefNotice(null);
      setReview(null);
      setRefPendingImage(imageDataUrl);
      setScreen("review");
      try {
        const res = await fetch("/api/reference", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Access-Code": accessCode,
          },
          body: JSON.stringify({ image: imageDataUrl, paper, tryAgain, message, shopId: activeShop.id }),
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
          setRefPendingImage(null);
          setScreen("start");
          return;
        }
        if (!res.ok) {
          setRefNotice(errText ?? "Flint is unavailable right now. Try again in a bit.");
          setRefPendingImage(null);
          setScreen("start");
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
                shop: activeShop,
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
            setRefPendingImage(null);
            setScreen("review");
            break;
          }
          case "rejected":
            setRefNotice(result.reason);
            setRefPendingImage(null);
            setScreen("start");
            break;
          case "reply":
            setRefNotice(result.message);
            setRefPendingImage(null);
            setScreen("start");
            break;
          case "error":
            setRefNotice(result.message);
            setRefPendingImage(null);
            setScreen("start");
            break;
          default:
            setRefNotice("Hmm, that answer didn't parse. Try again.");
            setRefPendingImage(null);
            setScreen("start");
            break;
        }
      } catch {
        setRefNotice("Couldn't reach Flint. Check your connection and try again.");
        setRefPendingImage(null);
        setScreen("start");
      } finally {
        setRefBuilding(false);
      }
    },
    [accessCode, refBuilding, orderId, activeShop],
  );

  const tryAgainProposal = () => {
    if (!review) return;
    if (review.referenceImage) {
      const imageDataUrl = review.referenceImage;
      const paper = review.proposal.paper;
      const message = review.referenceMessage ?? "";
      void buildReference(imageDataUrl, paper, true, message);
      return;
    }
    const request = review.request;
    const originChain = review.chain ?? null;
    setReview(null);
    setScreen("editor");
    void send(request, { tryAgain: true, chainOverride: originChain });
  };

  const onReferenceFile = (file: File | null) => {
    refFileRef.current = file;
    setRefNotice(null);
    setRefPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return file ? URL.createObjectURL(file) : null;
    });
    setRefFileName(file ? file.name : null);
  };

  useEffect(() => {
    return () => {
      if (refPreviewUrl) URL.revokeObjectURL(refPreviewUrl);
    };
  }, [refPreviewUrl]);

  useEffect(() => {
    document.body.classList.toggle("page-scroll", screen === "start");
    return () => {
      document.body.classList.remove("page-scroll");
    };
  }, [screen]);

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
    <div className="app-shell">
      <header className="bar">
        <button
          type="button"
          className="logo-pill"
          onClick={() => setScreen("shops")}
        >
          Flint Lite
        </button>
        <div className="bar-right">
          <div className="controls">
            {screen === "editor" && (
              <button type="button" onClick={onSaveClick}>
                Save
              </button>
            )}
            {status && (
              <span className="status">
                {status.live
                  ? `$${status.remainingUsd.toFixed(2)} left`
                  : "Flint offline"}
              </span>
            )}
          </div>
        </div>
        {toast && <div className="toast">{toast}</div>}
      </header>

      <main className={screen === "start" ? "app app--page-scroll" : "app"}>
      {screen !== "shops" && (
        <nav className="crumbs" aria-label="Breadcrumb">
          <button
            type="button"
            className="crumb-link"
            onClick={() => setScreen("shops")}
          >
            Shops
          </button>
          <span className="crumb-sep" aria-hidden="true">
            &rsaquo;
          </span>
          {screen === "start" ? (
            <span className="crumb-current">{activeShop.name}</span>
          ) : (
            <>
              <button
                type="button"
                className="crumb-link"
                onClick={() => setScreen("start")}
              >
                {activeShop.name}
              </button>
              <span className="crumb-sep" aria-hidden="true">
                &rsaquo;
              </span>
              <span className="crumb-current">
                {screen === "review" && (review?.referenceImage ?? refPendingImage)
                  ? "From a reference"
                  : workingTemplate.name}
              </span>
            </>
          )}
        </nav>
      )}

      {screen === "shops" && (
        <section className="pick-shop">
          <h1 className="pick-title">Pick a Shop</h1>
          <p className="pick-sub">
            Every slip you design uses its logo, products and sample orders.
          </p>
          <div className="shop-grid">
            {shops.map((s) => (
              <button
                key={s.id}
                type="button"
                className="shop-card"
                onClick={() => pickShop(s)}
              >
                <span className="shop-card-top">
                  <img
                    src={s.assets.logo}
                    alt=""
                    className="shop-card-logo"
                  />
                  <span className="shop-card-name">{s.name}</span>
                </span>
                <span className="shop-card-foot">
                  <span>{shopDescription(s)}</span>
                  <span>({s.orders.length} sample orders)</span>
                  <span className="shop-card-arrow" aria-hidden="true">
                    &rarr;
                  </span>
                </span>
              </button>
            ))}
          </div>
          <p className="pick-note">
            Sample orders only. No real customer data.
          </p>
        </section>
      )}

      {screen === "start" && (
        <section className="start-screen">
          <h2 className="screen-title">Built-in templates</h2>
          <div className="cards">
            {templates.map((t, index) => (
              <StartCard
                key={t.id}
                template={t}
                orderId={orderId}
                shop={activeShop}
                accent={CARD_ACCENTS[index % CARD_ACCENTS.length]!}
                onPick={() => startWith(t)}
              />
            ))}
            <div className="card ref-card">
              <span className="card-name">Your own design</span>
              {refPreviewUrl && refFileName ? (
                <>
                  <div className="mat ref-preview">
                    <img
                      src={refPreviewUrl}
                      alt="Chosen reference image"
                      className="ref-preview-img"
                    />
                  </div>
                  <span className="ref-preview-name">{refFileName}</span>
                </>
              ) : (
                <p className="ref-note">
                  Already know what you want? Show Flint a photo or screenshot of
                  a slip you like, and it builds the template for you.
                </p>
              )}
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
                    : "Start from a reference"}
              </button>
              {refChecking && <span>Flint is checking its work…</span>}
              {refBuilding && !refChecking && <span>Flint is building your slip…</span>}
              {refNotice && <p className="validation bad">{refNotice}</p>}
            </div>
          </div>
          <h2 className="screen-title">Your Templates</h2>
          {savedTemplates.filter((e) => (e.shopId ?? shop.id) === activeShop.id).length === 0 ? (
            <p className="empty-note">Templates you customize and save show up here.</p>
          ) : (
            <div className="cards">
              {savedTemplates
                .filter((e) => (e.shopId ?? shop.id) === activeShop.id)
                .map((entry, index) => (
                  <SavedCard
                    key={entry.id}
                    entry={entry}
                    orderId={orderId}
                    shop={activeShop}
                    accent={CARD_ACCENTS[index % CARD_ACCENTS.length]!}
                    onPick={() => startWithSaved(entry)}
                  />
                ))}
            </div>
          )}
        </section>
      )}

      {screen === "editor" && (
        <EditorScreen
          shop={activeShop}
          workingTemplate={workingTemplate}
          workingImages={workingImages}
          editorMode={editorMode}
          onEditorModeChange={setEditorMode}
          orderId={orderId}
          onOrderChange={handleOrderChange}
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

      {screen === "review" && (review || refPendingImage) && (
        <ReviewScreen
          shop={activeShop}
          workingTemplate={workingTemplate}
          workingImages={workingImages}
          reviewMode={reviewMode}
          onReviewModeChange={setReviewMode}
          proposal={review?.proposal ?? null}
          proposalImages={review?.images ?? []}
          referenceImage={review?.referenceImage ?? refPendingImage ?? undefined}
          summary={review?.summary ?? null}
          isLoading={!review && refPendingImage !== null}
          isChecking={refChecking}
          orderId={orderId}
          onOrderChange={handleOrderChange}
          onKeep={keepProposal}
          onTryAgain={tryAgainProposal}
          onDiscard={discardProposal}
        />
      )}

      {saveModalOpen && (
        <div
          className="modal-overlay"
          onClick={cancelFirstSave}
          onKeyDown={(e) => {
            if (e.key === "Escape") cancelFirstSave();
          }}
        >
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label="Save template"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="modal-title">Name your template</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                confirmFirstSave();
              }}
            >
              <label className="modal-label" htmlFor="save-template-name">
                Name
              </label>
              <input
                id="save-template-name"
                className="modal-input"
                type="text"
                value={saveName}
                autoFocus
                onChange={(e) => {
                  setSaveName(e.target.value);
                  if (saveNameError) setSaveNameError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") cancelFirstSave();
                }}
              />
              {saveNameError && <p className="validation bad">{saveNameError}</p>}
              <div className="modal-actions">
                <button type="submit">Save</button>
                <button
                  type="button"
                  onClick={cancelFirstSave}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") cancelFirstSave();
                  }}
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
    </div>
  );
}

function StartCard({
  template,
  orderId,
  shop,
  accent,
  onPick,
}: {
  template: Template;
  orderId: string;
  shop: Shop;
  accent: string;
  onPick: () => void;
}) {
  const { html } = useRenderedHtml(template.source, orderId, shop);
  return (
    <div
      className="card"
      style={{ "--accent": accent } as CSSProperties}
    >
      <span className="card-head">
        <span className="card-name">{template.name}</span>
        <span className="card-paper badge">
          {template.paper === "letter" ? "Letter" : "4×6"}
        </span>
      </span>
      <span className="mat mat-card card-thumb">
        <SlipPreview html={html} paper={template.paper} title={`${template.name} preview`} />
      </span>
      <button type="button" className="card-action" onClick={onPick}>
        Customize with Flint
      </button>
    </div>
  );
}

function SavedCard({
  entry,
  orderId,
  shop,
  accent,
  onPick,
}: {
  entry: SavedTemplate;
  orderId: string;
  shop: Shop;
  accent: string;
  onPick: () => void;
}) {
  const { html } = useRenderedHtml(entry.source, orderId, shop, entry.images);
  return (
    <div
      className="card"
      style={{ "--accent": accent } as CSSProperties}
    >
      <span className="card-head">
        <span className="card-name">{entry.name}</span>
        <span className="card-paper badge">
          {entry.paper === "letter" ? "Letter" : "4×6"}
        </span>
      </span>
      <span className="mat mat-card card-thumb">
        <SlipPreview html={html} paper={entry.paper} title={`${entry.name} preview`} />
      </span>
      <button type="button" className="card-action" onClick={onPick}>
        Customize with Flint
      </button>
    </div>
  );
}

function EditorScreen({
  shop,
  workingTemplate,
  workingImages,
  editorMode,
  onEditorModeChange,
  orderId,
  onOrderChange,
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
  shop: Shop;
  workingTemplate: Template;
  workingImages: string[];
  editorMode: PreviewMode;
  onEditorModeChange: (mode: PreviewMode) => void;
  orderId: string;
  onOrderChange: (orderId: string) => void;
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
  const messagesRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = messagesRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, thinking]);

  const { html, error: renderError } = useRenderedHtml(
    workingTemplate.source,
    orderId,
    shop,
    workingImages,
  );
  const validation = validateTemplate(workingTemplate.source, shop, workingImages);
  const [pageCount, setPageCount] = useState(1);
  const sizeLabel =
    workingTemplate.paper === "letter" ? "Letter · 8.5 × 11 in" : "4×6 in";
  const caption = `${sizeLabel} · ${pageCount} page${pageCount === 1 ? "" : "s"}`;

  return (
    <section className="editor">
      <div className="editor-slip">
        <div className="editor-toggle-row">
          <ViewToggle value={editorMode} onChange={onEditorModeChange} label="Working slip view" />
          <div className="controls review-order">
            <select
              aria-label="Order"
              value={orderId}
              onChange={(e) => onOrderChange(e.target.value)}
            >
              {shop.orders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label} — #{o.number}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="mat mat-editor">
          {editorMode === "preview" ? (
            <>
              <SlipPreview
                html={html}
                paper={workingTemplate.paper}
                title="Working slip preview"
                onPageCount={setPageCount}
              />
              <span className="mat-caption">{caption}</span>
            </>
          ) : (
            <CodeSheet source={workingTemplate.source} />
          )}
        </div>
        <p className={`validation ${validation.ok ? "ok" : "bad"}`}>
          {validation.ok
            ? `Valid against all ${shop.orders.length} orders`
            : `Invalid: ${validation.error}`}
        </p>
        {renderError && <p className="validation bad">Render error: {renderError}</p>}
      </div>

      <div className="chat">
        <div className="chat-head">✦ Flint</div>
        {(accessCode === "" || accessDenied) && (
          <p className="notice">
            Ask for an access link to chat with Flint.
          </p>
        )}
        {accessCode !== "" && !accessDenied && status !== null && !status.live && (
          <p className="notice">Flint is offline right now. Try again later.</p>
        )}
        <div className="messages" ref={messagesRef}>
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
  shop,
  workingTemplate,
  workingImages,
  reviewMode,
  onReviewModeChange,
  proposal,
  proposalImages,
  referenceImage,
  summary,
  isLoading,
  isChecking,
  orderId,
  onOrderChange,
  onKeep,
  onTryAgain,
  onDiscard,
}: {
  shop: Shop;
  workingTemplate: Template;
  workingImages: string[];
  reviewMode: PreviewMode;
  onReviewModeChange: (mode: PreviewMode) => void;
  proposal: Template | null;
  proposalImages: string[];
  referenceImage?: string;
  summary: string | null;
  isLoading?: boolean;
  isChecking?: boolean;
  orderId: string;
  onOrderChange: (orderId: string) => void;
  onKeep: () => void;
  onTryAgain: () => void;
  onDiscard: () => void;
}) {
  const original = useRenderedHtml(workingTemplate.source, orderId, shop, workingImages);
  const proposed = useRenderedHtml(proposal?.source ?? "", orderId, shop, proposalImages);
  const isReference = referenceImage !== undefined;
  const showLoading = isLoading || proposal === null;

  return (
    <section className="review">
      <div className="review-title-row">
        <h2 className="screen-title">{isReference ? "Review your new slip" : "Review Flint's change"}</h2>
        {!showLoading && (
          <ViewToggle value={reviewMode} onChange={onReviewModeChange} label="Review view" />
        )}
        <div className="controls review-order">
          <select
            aria-label="Order"
            value={orderId}
            onChange={(e) => onOrderChange(e.target.value)}
          >
            {shop.orders.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label} — #{o.number}
              </option>
            ))}
          </select>
        </div>
      </div>
      {showLoading ? (
        <div className="review-viewer"><div className="review-grid">
          <div className="review-column">
            <h3>{isReference ? "Reference" : "Original"}</h3>
            <div className="mat mat-card">
              {isReference ? (
                <img src={referenceImage!} alt="Reference packing slip" className="ref-image" />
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
          </div>
          <div className="review-column">
            <h3>Proposed</h3>
            <div className="mat mat-card">
              <div className="building-msg">
                <span>
                  {isChecking ? "Flint is checking its work" : "Flint is building your slip"}
                  <span className="loading-dots" aria-hidden="true" />
                </span>
              </div>
            </div>
          </div>
        </div></div>
      ) : (
        <>
          <div className="review-viewer">
          {reviewMode === "code" ? (
            isReference ? (
              <CodeSheet source={proposal!.source} />
            ) : (
              <DiffSheet originalSource={workingTemplate.source} proposedSource={proposal!.source} />
            )
          ) : (
            <div className="review-grid">
              <div className="review-column">
                <h3>{isReference ? "Reference" : "Original"}</h3>
                <div className="mat mat-card">
                  {isReference ? (
                    <img src={referenceImage!} alt="Reference packing slip" className="ref-image" />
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
              </div>
              <div className="review-column">
                <h3>Proposed</h3>
                <div className="mat mat-card">
                  <SlipPreview
                    html={proposed.html}
                    paper={proposal!.paper}
                    title="Proposed slip"
                  />
                  {proposed.error && (
                    <p className="validation bad">Render error: {proposed.error}</p>
                  )}
                </div>
              </div>
            </div>
          )}
          </div>
          {summary && <p className="summary">{summary}</p>}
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
        </>
      )}
    </section>
  );
}
