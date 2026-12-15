import { getPrintProfile, type PrintProfile } from "../../../print/printConfig";

export const PRINT_LINE_WIDTH = 32;

const activePrints = new Set<string>();

export function plainText(value: unknown) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7e]/g, "?")
    .replace(/\s+/g, " ")
    .trim();
}

export function wrapPrintText(value: unknown, width = PRINT_LINE_WIDTH) {
  const text = plainText(value);
  if (!text) return [""];

  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    if (word.length > width) {
      if (line) {
        lines.push(line);
        line = "";
      }
      for (let offset = 0; offset < word.length; offset += width) {
        lines.push(word.slice(offset, offset + width));
      }
      continue;
    }

    const next = line ? `${line} ${word}` : word;
    if (next.length > width) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export function addPrintPair(lines: string[], label: string, value: unknown) {
  lines.push(...wrapPrintText(`${label}: ${plainText(value)}`));
}

export function addPrintAmount(lines: string[], label: string, value: string) {
  const amount = plainText(value);
  const safeLabel = plainText(label);
  if (safeLabel.length + amount.length + 1 <= PRINT_LINE_WIDTH) {
    lines.push(`${safeLabel}${" ".repeat(PRINT_LINE_WIDTH - safeLabel.length - amount.length)}${amount}`);
    return;
  }
  lines.push(...wrapPrintText(safeLabel));
  lines.push(...wrapPrintText(amount));
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;"
  })[character] ?? character);
}

function stylesheet(profile: PrintProfile, preview = false) {
  const bodyWidth = preview ? "100%" : `${profile.paperWidthMm}mm`;
  const scaledFont = (size: number) => `${Number((size * profile.fontScale).toFixed(1))}px`;

  return `
    * { box-sizing: border-box; }
    @page { size: ${profile.paperWidthMm}mm auto; margin: 0; }
    html, body { margin: 0; width: ${bodyWidth}; background: #fff; color: #000; height: auto; }
    body { font-family: "Courier New", Courier, monospace; font-size: ${profile.baseFontSizePx}px; line-height: 1.7; font-weight: 400; }
    body.print-preview { display: flex; justify-content: center; min-height: 100vh; padding: 12px; background: #eee; }
    .receipt { width: ${profile.paperWidthMm}mm; max-width: 100%; margin: 0 auto; padding: ${profile.topPaddingMm}mm ${profile.sidePaddingMm}mm 0; box-sizing: border-box; color: #000; background: #fff; break-inside: avoid; page-break-inside: avoid; }
    .print-preview .receipt { flex: 0 0 auto; }
    .receipt-header { margin: 0 0 2mm; text-align: center; }
    .logo-wrap { width: 100%; margin: 0 auto; }
    .receipt-logo { display: block; width: 100%; height: auto; margin: 0 auto; image-rendering: pixelated; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .receipt-logo-fallback { display: none; font-size: ${scaledFont(20)}; font-weight: 700; letter-spacing: .2em; text-align: center; }
    .receipt-logo-fallback.is-visible { display: block; }
    .logo { display: block; width: 100%; height: auto; margin: 0 auto; }
    .brand-name { margin-top: 1mm; text-align: center; font-size: ${scaledFont(11)}; font-weight: 700; letter-spacing: .2em; }
    .receipt-title { margin: 1mm 0 0; text-align: center; font-size: ${scaledFont(14)}; line-height: 1.25; font-weight: 700; letter-spacing: .06em; }
    .receipt-transaction-id { margin: .7mm 0 0; color: #000; text-align: center; font-size: ${scaledFont(11)}; line-height: 1.2; overflow-wrap: anywhere; }
    .receipt-transaction-id-long { font-size: ${scaledFont(8)}; }
    .transaction-id-value { font-weight: 700; overflow-wrap: anywhere; word-break: normal; }
    .payment-transaction-id { margin: 0; color: #000; text-align: right; font-size: ${scaledFont(9)}; line-height: 1.2; overflow-wrap: anywhere; }
    .order-title { font-size: ${scaledFont(16.5)}; letter-spacing: 0; }
    .not-a-receipt { width: max-content; max-width: 100%; margin: 1mm auto 2mm; border: 2px solid #000; padding: 0 5px; text-align: center; font-size: ${scaledFont(9)}; font-weight: 700; letter-spacing: .12em; }
    .inverse-block { margin: 2mm 0; padding: 2mm; background: #000; color: #fff; text-align: center; font-weight: 700; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .table-block { width: 100%; font-size: ${scaledFont(20)}; letter-spacing: .1em; }
    .paid-block { width: max-content; margin: 2mm auto; padding: 4px 16px; font-size: ${scaledFont(14)}; }
    .status-block { width: 100%; font-size: ${scaledFont(12)}; letter-spacing: .1em; }
    .plain-inverse .inverse-block { border: 2px solid #000; background: #fff; color: #000; }
    .reprint-label { margin: 1mm 0; text-align: center; font-weight: 700; letter-spacing: .12em; }
    .label-value { min-width: 0; margin: 2mm 0; }
    .label { display: block; font-size: ${scaledFont(9)}; font-weight: 700; letter-spacing: .12em; }
    .value { display: block; overflow-wrap: anywhere; font-weight: 700; }
    .receipt-section { margin-top: 3mm; }
    .section-title { display: table; margin: 0 0 1mm; border-bottom: 1px dashed #000; font-size: ${scaledFont(9)}; line-height: 1.4; font-weight: 700; letter-spacing: .2em; }
    .receipt-row { display: flex; min-width: 0; align-items: flex-start; justify-content: space-between; gap: 2px; padding: .35mm 0; line-height: 1.25; }
    .row-label { min-width: 0; flex: 1 1 auto; overflow-wrap: anywhere; }
    .row-value { max-width: 55%; flex: 0 1 auto; overflow-wrap: anywhere; text-align: right; }
    .row-value.amount { max-width: none; flex: 0 0 auto; white-space: nowrap; }
    .strong { font-weight: 700; }
    .item-row { display: grid; min-width: 0; grid-template-columns: minmax(0, 1fr) 24mm; align-items: start; gap: 1mm; margin: .8mm 0; font-size: ${scaledFont(13)}; line-height: 1.25; }
    .item-row.order-item-row { grid-template-columns: minmax(0, 1fr); font-size: ${scaledFont(14)}; }
    .item-copy { display: flex; min-width: 0; align-items: flex-start; gap: 1mm; }
    .item-quantity { flex: 0 0 auto; font-weight: 700; }
    .item-name { min-width: 0; flex: 1 1 auto; overflow-wrap: normal; word-break: normal; white-space: normal; hyphens: manual; }
    .item-note { display: block; padding-left: 2mm; overflow-wrap: normal; font-size: ${scaledFont(9)}; }
    .item-amount { width: 24mm; white-space: nowrap; text-align: right; font-size: ${scaledFont(11)}; font-weight: 700; }
    .print-details { display: flex; min-width: 0; align-items: baseline; gap: 1mm; margin: 0 0 1mm; font-size: ${scaledFont(11)}; line-height: 1.25; white-space: nowrap; }
    .details-date { flex: 0 0 auto; }
    .details-place { flex: 0 0 auto; font-weight: 700; }
    .details-customer { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .order-details { margin: 0 0 1mm; font-size: ${scaledFont(11)}; line-height: 1.25; }
    .order-details .details-date-line { display: flex; min-width: 0; overflow: hidden; white-space: nowrap; }
    .order-details .details-date-line .details-date { flex: 0 0 auto; }
    .order-details .details-date-line .details-customer { flex: 1 1 auto; }
    .order-details .details-line { display: flex; min-width: 0; align-items: baseline; overflow: hidden; white-space: nowrap; }
    .order-details .details-line > strong,
    .order-details .details-line > span:not(.details-customer) { flex: 0 0 auto; }
    .order-details .details-customer { flex: 1 1 auto; }
    .round-info, .order-payment-note { margin: .5mm 0; font-size: ${scaledFont(11)}; line-height: 1.2; }
    .divider { height: 0; margin: 1.5mm 0; border-top: 1px dashed #000; }
    .heavy-divider { height: 0; margin: 1.5mm 0; border-top: 1px dashed #000; }
    .total-block { margin: 1mm 0; text-align: center; }
    .total-label { display: block; font-size: ${scaledFont(10)}; font-weight: 700; letter-spacing: .08em; }
    .total-amount { display: block; overflow: hidden; font-size: ${scaledFont(14)}; line-height: 1.25; font-weight: 700; white-space: nowrap; }
    .bill-note, .receipt-footer { margin: 1mm 0; text-align: center; font-size: ${scaledFont(10)}; line-height: 1.2; }
    .bill-note p, .receipt-footer p { margin: 0; }
    .bill-note p + p, .receipt-footer p + p { margin-top: .5mm; }
    .receipt-section { margin-top: 1.5mm; }
    .receipt-thanks { margin: 1mm 0; overflow-wrap: anywhere; text-align: center; font-size: ${scaledFont(9)}; }
    .strong-thanks { font-weight: 700; }
    .booking-status { margin: 0 0 2mm; text-align: center; font-size: ${scaledFont(9)}; }
    .payment-history-entry { margin: 1mm 0; }
    .payment-reference { margin: 0; padding-left: 7mm; font-size: ${scaledFont(9)}; overflow-wrap: anywhere; }
    .receipt-feed { height: 0; }
    .plain-lines { width: 100%; margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; }
    .staff-details-print-copy { position: static !important; inset: auto !important; width: 100% !important; max-width: none !important; min-height: 0 !important; margin: 0 auto !important; overflow: visible !important; border: 0 !important; border-radius: 0 !important; background: #fff !important; color: #000 !important; box-shadow: none !important; }
    .staff-details-print-copy .receipt { width: 100%; max-width: ${profile.paperWidthMm}mm; margin: 0 auto; padding: ${profile.topPaddingMm}mm ${profile.sidePaddingMm}mm 0; border: 0 !important; border-radius: 0 !important; box-shadow: none !important; }
    .staff-details-print-copy .staff-details-close,
    .staff-details-print-copy .staff-details-tabs,
    .staff-details-print-copy .staff-details-footer { display: none !important; }
    .staff-details-print-copy,
    .staff-details-print-copy * { color: #000 !important; font-size: ${profile.baseFontSizePx}px !important; }
    .staff-details-print-copy h1,
    .staff-details-print-copy h2,
    .staff-details-print-copy h3 { font-size: ${scaledFont(14)} !important; }
    .staff-details-print-copy .staff-details-header { background: #fff !important; color: #000 !important; }
    .staff-details-print-copy .staff-details-body { max-height: none !important; overflow: visible !important; }
    @media print {
      html, body { margin: 0 !important; padding: 0 !important; }
      .receipt { break-inside: avoid; page-break-inside: avoid; }
      .receipt-page { break-after: page; page-break-after: always; }
      .receipt-page:last-child { break-after: auto; page-break-after: auto; }
      .inverse-block { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }
  `;
}

function pageStylesMarkup() {
  if (typeof document === "undefined") return "";
  return Array.from(document.querySelectorAll("style, link[rel='stylesheet']"))
    .map((node) => node.outerHTML)
    .join("\n");
}

function buildDocument(
  title: string,
  content: string,
  profile: PrintProfile,
  pages?: string[],
  options: { preview?: boolean; includePageStyles?: boolean } = {}
) {
  const blockClass = profile.inverseBlocks ? "" : "plain-inverse";
  const receiptContent = pages
    ? pages.map((page) => `<main class="receipt receipt-page">${page}</main>`).join("")
    : `<main class="receipt">${content}</main>`;
  const copiedStyles = options.includePageStyles ? pageStylesMarkup() : "";
  return `<!doctype html>
    <html class="${blockClass}">
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>${escapeHtml(title)}</title>
        ${copiedStyles}
        <style>${stylesheet(profile, options.preview)}</style>
      </head>
      <body class="${options.preview ? "print-preview" : ""}">${receiptContent}</body>
    </html>`;
}

export function renderPrintPreviewDocument(title: string, content: string, profile: PrintProfile) {
  return buildDocument(title, content, profile, undefined, { preview: true });
}

function imageReady(image: HTMLImageElement) {
  if (image.complete) {
    if (image.naturalWidth === 0) return Promise.resolve(false);
    return image.decode().then(() => true).catch(() => image.naturalWidth > 0);
  }

  let timeout = 0;
  const loaded = new Promise<boolean>((resolve) => {
    image.addEventListener("load", () => resolve(image.naturalWidth > 0), { once: true });
    image.addEventListener("error", () => resolve(false), { once: true });
  });
  const decoded = image.decode
    ? image.decode().then(() => true).catch(() => loaded)
    : loaded;
  const timedOut = new Promise<false>((resolve) => {
    timeout = window.setTimeout(() => resolve(false), 3000);
  });
  return Promise.race([decoded, loaded, timedOut]).finally(() => window.clearTimeout(timeout));
}

function showLogoFallback(image: HTMLImageElement) {
  const fallback = image.parentElement?.querySelector<HTMLElement>(".receipt-logo-fallback");
  if (fallback) fallback.classList.add("is-visible");
  image.remove();
}

export function printReceiptDocument(options: {
  key: string;
  title: string;
  content: string;
  pages?: string[];
  includePageStyles?: boolean;
  onAfterPrint?: () => void;
  onError?: (error: unknown) => void;
}) {
  if (activePrints.has(options.key)) return false;
  activePrints.add(options.key);

  let profile: PrintProfile;
  try {
    profile = getPrintProfile();
  } catch (error) {
    activePrints.delete(options.key);
    options.onError?.(error);
    return false;
  }

  const frame = document.createElement("iframe");
  frame.dataset.receiptPrintFrame = "true";
  frame.title = options.title;
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;";
  document.body.appendChild(frame);

  const frameWindow = frame.contentWindow;
  const frameDocument = frame.contentDocument;
  if (!frameWindow || !frameDocument) {
    frame.remove();
    activePrints.delete(options.key);
    options.onError?.(new Error("The receipt print frame could not be created."));
    return false;
  }

  frameDocument.open();
  frameDocument.write(buildDocument(options.title, options.content, profile, options.pages, {
    includePageStyles: options.includePageStyles
  }));
  frameDocument.close();

  let cleaned = false;
  let fallbackTimer = 0;
  let handleAfterPrint: (() => void) | null = null;
  const cleanup = (printed = false) => {
    if (cleaned) return;
    cleaned = true;
    if (fallbackTimer) window.clearTimeout(fallbackTimer);
    if (handleAfterPrint) frameWindow.removeEventListener("afterprint", handleAfterPrint);
    frame.remove();
    activePrints.delete(options.key);
    if (printed) options.onAfterPrint?.();
  };
  handleAfterPrint = () => cleanup(true);
  frameWindow.addEventListener("afterprint", handleAfterPrint, { once: true });
  fallbackTimer = window.setTimeout(() => cleanup(), 60000);

  void (async () => {
    await frameDocument.fonts.ready;
    const images = Array.from(frameDocument.images);
    const ready = await Promise.all(images.map(imageReady));
    images.forEach((image, index) => {
      if (!ready[index]) showLogoFallback(image);
    });

    const pageHeights = options.pages
      ? Array.from(frameDocument.querySelectorAll<HTMLElement>(".receipt-page"), (page) => page.scrollHeight)
      : [];
    const contentHeightPx = pageHeights.length > 0
      ? Math.max(...pageHeights)
      : frameDocument.documentElement.scrollHeight;
    const heightMm = Math.max(
      profile.minHeightMm,
      Math.ceil(contentHeightPx / 96 * 25.4 + profile.feedMm)
    );
    const pageStyle = frameDocument.createElement("style");
    pageStyle.textContent = `
      @page { size: ${profile.paperWidthMm}mm ${heightMm}mm; margin: 0; }
      html, body { width: ${profile.paperWidthMm}mm; margin: 0; padding: 0; height: auto; }
      .receipt { width: ${profile.paperWidthMm}mm; padding: ${profile.topPaddingMm}mm ${profile.sidePaddingMm}mm 0; }
      .receipt-feed { height: ${profile.feedMm}mm; }
    `;
    frameDocument.head.appendChild(pageStyle);

    frameWindow.focus();
    frameWindow.print();
  })().catch((error: unknown) => {
    cleanup();
    if (options.onError) options.onError(error);
    else console.error("Receipt printing failed:", error);
  });

  return true;
}

export function printReceiptElement(options: {
  key: string;
  title: string;
  element: HTMLElement;
  onAfterPrint?: () => void;
  onError?: (error: unknown) => void;
}) {
  const content = options.element.cloneNode(true) as HTMLElement;
  content.classList.add("reservation-print-scope", "staff-details-print-copy");
  content.querySelectorAll(".staff-details-close, .staff-details-tabs, .staff-details-footer, .receipt-actions")
    .forEach((element) => element.remove());
  content.querySelectorAll("button").forEach((button) => button.remove());

  return printReceiptDocument({
    key: options.key,
    title: options.title,
    content: content.outerHTML,
    includePageStyles: true,
    onAfterPrint: options.onAfterPrint,
    onError: options.onError
  });
}

export function printPlainLines(
  title: string,
  lines: string[],
  afterPrint?: () => void,
  onError?: (error: unknown) => void
) {
  const content = `<pre class="plain-lines">${escapeHtml(lines
    .flatMap((line) => wrapPrintText(line))
    .join("\n"))}</pre><div class="receipt-feed" aria-hidden="true"></div>`;
  return printReceiptDocument({
    key: `plain:${title}`,
    title,
    content,
    onAfterPrint: afterPrint,
    onError
  });
}
