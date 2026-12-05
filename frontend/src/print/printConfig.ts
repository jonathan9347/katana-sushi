export const PRINT_SETTINGS_STORAGE_KEY = "katana.pos.print-settings.v1";
export const PAPER_WIDTH_MM = 48;
export const PRINTABLE_WIDTH_MM = 48;
export const CONTENT_WIDTH_MM = 44;
export const SIDE_PADDING_MM = 2;
export const TOP_PADDING_MM = 6;
export const FEED_MM = 25;
export const MIN_HEIGHT_MM = 120;
export const LOGO_WIDTH_PX = 384;
export const INVERSE_BLOCKS = true;
export const USE_DRAWN_LOGO = false;
export const DEFAULT_RECEIPT_PAPER_SIZE = "48mm";

export type PrintTextSize = "normal" | "slightly-larger" | "larger";

export type PrintSettings = {
  textSize: PrintTextSize;
};

export const DEFAULT_PRINT_SETTINGS: PrintSettings = {
  textSize: "slightly-larger"
};

export type PrintProfile = {
  paperWidthMm: number;
  printableWidthMm: number;
  contentWidthMm: number;
  sidePaddingMm: number;
  topPaddingMm: number;
  feedMm: number;
  minHeightMm: number;
  logoWidthPx: number;
  inverseBlocks: boolean;
  baseFontSizePx: number;
  fontScale: number;
  textSize: PrintTextSize;
};

const textSizes: Record<PrintTextSize, { baseFontSizePx: number; fontScale: number }> = {
  normal: { baseFontSizePx: 10, fontScale: 1 },
  "slightly-larger": { baseFontSizePx: 12, fontScale: 1.2 },
  larger: { baseFontSizePx: 13, fontScale: 1.3 }
};

function isPrintTextSize(value: unknown): value is PrintTextSize {
  return value === "normal" || value === "slightly-larger" || value === "larger";
}

function normalizeSavedTextSize(value: unknown): PrintTextSize | null {
  if (isPrintTextSize(value)) return value;
  if (value === "large") return "slightly-larger";
  if (value === "extra-large") return "larger";
  return null;
}

export function getPrintSettings(): PrintSettings {
  if (typeof window === "undefined") return DEFAULT_PRINT_SETTINGS;
  const saved = window.localStorage.getItem(PRINT_SETTINGS_STORAGE_KEY);
  if (!saved) return DEFAULT_PRINT_SETTINGS;

  let parsed: unknown;
  try {
    parsed = JSON.parse(saved);
  } catch {
    throw new Error("Saved printer settings are unreadable. Re-save them in Settings > Printing.");
  }

  const textSize = parsed && typeof parsed === "object"
    ? normalizeSavedTextSize((parsed as { textSize?: unknown }).textSize)
    : null;
  if (!textSize) {
    throw new Error("Saved printer settings are invalid. Re-save them in Settings > Printing.");
  }
  return { textSize };
}

export function savePrintSettings(settings: PrintSettings) {
  if (!isPrintTextSize(settings.textSize)) {
    throw new Error("Printer settings contain an unsupported text size.");
  }
  if (typeof window === "undefined") {
    throw new Error("Printer settings can only be saved in this browser.");
  }
  window.localStorage.setItem(PRINT_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
}

export function getPrintProfile(settings: PrintSettings = getPrintSettings()): PrintProfile {
  return {
    paperWidthMm: PAPER_WIDTH_MM,
    printableWidthMm: PRINTABLE_WIDTH_MM,
    contentWidthMm: CONTENT_WIDTH_MM,
    sidePaddingMm: SIDE_PADDING_MM,
    topPaddingMm: TOP_PADDING_MM,
    feedMm: FEED_MM,
    minHeightMm: MIN_HEIGHT_MM,
    logoWidthPx: LOGO_WIDTH_PX,
    inverseBlocks: INVERSE_BLOCKS,
    ...textSizes[settings.textSize],
    textSize: settings.textSize
  };
}
