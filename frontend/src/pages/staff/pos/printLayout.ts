import { getPrintProfile, type PrintProfile } from "../../../print/printConfig";

const activePrints = new Set<string>();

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
  const stroke = profile.textStrokePx > 0
    ? `body, body * { -webkit-text-stroke: ${profile.textStrokePx}px #000; }`
    : "";
  const noteFontSize = Math.max(11, profile.baseFontSizePx - 1);
  const sectionFontSize = Math.max(12, profile.baseFontSizePx - 1);
  const titleFontSize = Math.round(profile.baseFontSizePx * 1.45);
  const stationFontSize = Math.round(profile.baseFontSizePx * 1.8);
  const tableFontSize = Math.round(profile.baseFontSizePx * 1.9);
  const totalFontSize = Math.round(profile.baseFontSizePx * 1.7);

  return `
    * { box-sizing: border-box; }
    @page { size: ${profile.paperWidthMm}mm auto; margin: 0; }
    html, body { margin: 0 !important; padding: 0 !important; width: ${bodyWidth}; height: auto; background: #fff !important; color: #000 !important; }
    body { font-family: Arial, Helvetica, sans-serif; font-size: ${profile.baseFontSizePx}px; line-height: 1.35; font-weight: ${profile.fontWeight}; }
    body * { color: #000 !important; border-color: #000 !important; border-style: solid !important; }
    ${stroke}
    body.print-preview { display: flex; justify-content: center; min-height: 100vh; padding: 12px; background: #eee !important; }
    .receipt { width: ${profile.paperWidthMm}mm; max-width: ${profile.paperWidthMm}mm; margin: 0 auto; padding: ${profile.topPaddingMm}mm ${profile.sidePaddingMm}mm 0; box-sizing: border-box; color: #000; background: #fff; break-inside: avoid; page-break-inside: avoid; }
    .print-preview .receipt { flex: 0 0 auto; margin: 0 auto; }
    .receipt-header { margin: 0 0 2mm; text-align: center; }
    .logo-wrap { width: 100%; margin: 0 auto; }
    .receipt-logo { display: block; width: 100%; height: auto; margin: 0 auto; image-rendering: pixelated; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .receipt-logo-fallback { display: none; font-size: ${titleFontSize}px; font-weight: 700; letter-spacing: .1em; text-align: center; }
    .receipt-logo-fallback.is-visible { display: block; }
    .logo { display: block; width: 100%; height: auto; margin: 0 auto; }
    .brand-name { margin-top: 1mm; text-align: center; font-size: ${titleFontSize}px; font-weight: 700; letter-spacing: .1em; }
    .receipt-title { margin: 1mm 0 0; text-align: center; font-size: ${titleFontSize}px; line-height: 1.2; font-weight: 700; letter-spacing: .03em; }
    .order-title { font-size: ${Math.round(profile.baseFontSizePx * 1.6)}px; letter-spacing: 0; }
    .not-a-receipt { width: max-content; max-width: 100%; margin: 1mm auto 2mm; border: 2px solid #000; padding: 1px 5px; text-align: center; font-size: ${noteFontSize}px; font-weight: 700; letter-spacing: .06em; }
    .inverse-block { margin: 2mm 0; padding: 2mm; border: 2px solid #000; background: #fff !important; color: #000 !important; text-align: center; font-weight: 700; }
    .table-block { width: 100%; font-size: ${tableFontSize}px; letter-spacing: .04em; }
    .paid-block { width: max-content; margin: 2mm auto; padding: 2mm 4mm; font-size: ${titleFontSize}px; }
    .status-block { width: 100%; font-size: ${profile.baseFontSizePx}px; letter-spacing: .04em; }
    .reprint-label { margin: 1mm 0; text-align: center; font-weight: 700; letter-spacing: .08em; }
    .label-value { min-width: 0; margin: 1.5mm 0; }
    .label { display: block; font-size: ${noteFontSize}px; font-weight: 700; letter-spacing: .06em; }
    .value { display: block; overflow-wrap: anywhere; font-weight: 700; }
    .receipt-section { margin-top: 2mm; }
    .section-title { display: table; margin: 0 0 1.5mm; border-bottom: 2px solid #000; font-size: ${sectionFontSize}px; line-height: 1.25; font-weight: 700; letter-spacing: .08em; }
    .receipt-row { display: flex; min-width: 0; align-items: flex-start; justify-content: space-between; gap: 1.5mm; padding: .8mm 0; line-height: 1.3; }
    .row-label { min-width: 0; flex: 1 1 auto; overflow-wrap: anywhere; }
    .row-value { max-width: 55%; flex: 0 1 auto; overflow-wrap: anywhere; text-align: right; }
    .row-value.amount { max-width: none; flex: 0 0 auto; white-space: nowrap; }
    .strong { font-weight: 700; }
    .item-row { display: grid; min-width: 0; grid-template-columns: 8mm minmax(0, 1fr) max-content; align-items: start; gap: 1mm; margin: 1mm 0; }
    .item-quantity { font-weight: 700; }
    .item-name { min-width: 0; overflow-wrap: anywhere; }
    .item-note { display: block; padding-left: 2mm; overflow-wrap: anywhere; font-size: ${noteFontSize}px; }
    .item-amount { white-space: nowrap; text-align: right; font-weight: 700; }
    .kitchen-station-title { margin: 2mm 0; text-align: center; font-size: ${stationFontSize}px; line-height: 1.15; font-weight: 700; letter-spacing: .02em; }
    .slip-pair { margin: 1mm 0; text-align: center; font-size: ${profile.baseFontSizePx}px; font-weight: 700; }
    .pickup-time-block { margin: 2mm 0; padding: 2mm; border: 2px solid #000; text-align: center; }
    .pickup-time-block span { display: block; font-size: ${noteFontSize}px; font-weight: 700; letter-spacing: .06em; }
    .pickup-time-block strong { display: block; font-size: ${stationFontSize}px; line-height: 1.2; font-weight: 700; }
    .divider { height: 0; margin: 2mm 0; border-top: 1px solid #000; }
    .heavy-divider { height: 0; margin: 2mm 0; border-top: 3px solid #000; }
    .total-block { margin: 2mm 0; text-align: center; }
    .total-label { display: block; font-size: ${noteFontSize}px; font-weight: 700; letter-spacing: .06em; }
    .total-amount { display: block; overflow-wrap: anywhere; font-size: ${totalFontSize}px; line-height: 1.3; font-weight: 700; }
    .receipt-thanks { margin: 1mm 0; overflow-wrap: anywhere; text-align: center; font-size: ${noteFontSize}px; }
    .strong-thanks { font-weight: 700; }
    .booking-status { margin: 0 0 2mm; text-align: center; font-size: ${noteFontSize}px; }
    .payment-history-entry { margin: 1mm 0; }
    .payment-reference { margin: 0; padding-left: 7mm; font-size: ${noteFontSize}px; overflow-wrap: anywhere; }
    .receipt-feed { height: ${profile.feedMm}mm; }
    .plain-lines { width: 100%; margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; }
    .staff-details-print-copy { position: static !important; inset: auto !important; width: 100% !important; max-width: none !important; min-height: 0 !important; margin: 0 auto !important; overflow: visible !important; border: 0 !important; border-radius: 0 !important; background: #fff !important; color: #000 !important; box-shadow: none !important; }
    .staff-details-print-copy .staff-details-close,
    .staff-details-print-copy .staff-details-tabs,
    .staff-details-print-copy .staff-details-footer { display: none !important; }
    .staff-details-print-copy,
    .staff-details-print-copy * { color: #000 !important; font-size: ${profile.baseFontSizePx}px !important; font-weight: 700 !important; line-height: 1.35 !important; }
    .staff-details-print-copy h1,
    .staff-details-print-copy h2,
    .staff-details-print-copy h3 { font-size: ${titleFontSize}px !important; }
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
  const receiptContent = pages
    ? pages.map((page) => `<main class="receipt receipt-page">${page}</main>`).join("")
    : `<main class="receipt">${content}</main>`;
  const copiedStyles = options.includePageStyles ? pageStylesMarkup() : "";
  return `<!doctype html>
    <html class="darkness-${profile.darkness}">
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
