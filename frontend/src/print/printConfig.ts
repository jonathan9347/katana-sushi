export const PRINT_SETTINGS_STORAGE_KEY = "katana.pos.print-settings.v1";
export const PAPER_WIDTH_MM = 48;
export const PRINTABLE_WIDTH_MM = 44;
export const SIDE_PADDING_MM = 2;
export const TOP_PADDING_MM = 1.5;
export const FEED_MM = 4;
export const LOGO_WIDTH_PX = 320;
export const DEFAULT_RECEIPT_PAPER_SIZE = "48mm";
export const USE_DRAWN_LOGO = false;

export type PaperWidthMm = 48 | 58 | 80;
export type PrintTextSize = "normal" | "large" | "extra-large";
export type PrintDarkness = "normal" | "dark" | "extra-dark";

export type PrintSettings = {
  paperWidthMm: PaperWidthMm;
  textSize: PrintTextSize;
  darkness: PrintDarkness;
};

export const DEFAULT_PRINT_SETTINGS: PrintSettings = {
  paperWidthMm: 48,
  textSize: "large",
  darkness: "dark"
};

export type PrintProfile = {
  paperWidthMm: number;
  printableWidthMm: number;
  sidePaddingMm: number;
  topPaddingMm: number;
  feedMm: number;
  logoWidthPx: number;
  baseFontSizePx: number;
  fontWeight: 600 | 700;
  textStrokePx: number;
  textSize: PrintTextSize;
  darkness: PrintDarkness;
};

const printWidths: Record<PaperWidthMm, Pick<PrintProfile, "paperWidthMm" | "printableWidthMm" | "sidePaddingMm" | "topPaddingMm" | "feedMm" | "logoWidthPx">> = {
  48: {
    paperWidthMm: 48,
    printableWidthMm: 44,
    sidePaddingMm: 2,
    topPaddingMm: 1.5,
    feedMm: 4,
    logoWidthPx: 320
  },
  58: {
    paperWidthMm: 58,
    printableWidthMm: 54,
    sidePaddingMm: 2,
    topPaddingMm: 2,
    feedMm: 4,
    logoWidthPx: 384
  },
  80: {
    paperWidthMm: 80,
    printableWidthMm: 76,
    sidePaddingMm: 2,
    topPaddingMm: 2,
    feedMm: 4,
    logoWidthPx: 576
  }
};

function isPrintSettings(value: unknown): value is PrintSettings {
  if (!value || typeof value !== "object") return false;
  const settings = value as Partial<PrintSettings>;
  return (
    [48, 58, 80].includes(settings.paperWidthMm as number)
    && ["normal", "large", "extra-large"].includes(settings.textSize ?? "")
    && ["normal", "dark", "extra-dark"].includes(settings.darkness ?? "")
  );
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

  if (!isPrintSettings(parsed)) {
    throw new Error("Saved printer settings are invalid. Re-save them in Settings > Printing.");
  }
  return parsed;
}

export function savePrintSettings(settings: PrintSettings) {
  if (!isPrintSettings(settings)) {
    throw new Error("Printer settings contain an unsupported option.");
  }
  if (typeof window === "undefined") {
    throw new Error("Printer settings can only be saved in this browser.");
  }
  window.localStorage.setItem(PRINT_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
}

export function getPrintProfile(settings: PrintSettings = getPrintSettings()): PrintProfile {
  const width = printWidths[settings.paperWidthMm];
  const baseFontSizePx = {
    normal: 12,
    large: 14,
    "extra-large": 16
  }[settings.textSize];
  return {
    ...width,
    baseFontSizePx,
    fontWeight: settings.darkness === "normal" ? 600 : 700,
    textStrokePx: settings.darkness === "extra-dark" ? 0.15 : 0,
    textSize: settings.textSize,
    darkness: settings.darkness
  };
}
