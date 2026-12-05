import { useMemo, useState } from "react";
import { Printer } from "lucide-react";
import {
  DEFAULT_PRINT_SETTINGS,
  getPrintProfile,
  getPrintSettings,
  savePrintSettings,
  type PrintDarkness,
  type PrintSettings,
  type PrintTextSize,
  type PaperWidthMm
} from "../../print/printConfig";
import { renderPrinterTestSlip } from "../../print/receiptTemplates";
import { printReceiptDocument, renderPrintPreviewDocument } from "../../pages/staff/pos/printLayout";

const textSizeLabels: Record<PrintTextSize, string> = {
  normal: "Normal",
  large: "Large",
  "extra-large": "Extra large"
};

const darknessLabels: Record<PrintDarkness, string> = {
  normal: "Normal",
  dark: "Dark",
  "extra-dark": "Extra dark"
};

function readInitialSettings() {
  try {
    return { settings: getPrintSettings(), error: "" };
  } catch (error) {
    return {
      settings: DEFAULT_PRINT_SETTINGS,
      error: error instanceof Error ? error.message : "Saved printer settings could not be read."
    };
  }
}

export default function PrintSettings() {
  const [initialState] = useState(readInitialSettings);
  const [settings, setSettings] = useState<PrintSettings>(initialState.settings);
  const [error, setError] = useState(initialState.error);
  const [printMessage, setPrintMessage] = useState("");
  const profile = useMemo(() => getPrintProfile(settings), [settings]);
  const content = useMemo(() => renderPrinterTestSlip(profile), [profile]);
  const preview = useMemo(
    () => renderPrintPreviewDocument("Printer test slip preview", content, profile),
    [content, profile]
  );

  function updateSettings(nextSettings: PrintSettings) {
    try {
      savePrintSettings(nextSettings);
      setSettings(nextSettings);
      setError("");
      setPrintMessage("");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Printer settings could not be saved.");
    }
  }

  function handlePrintTest() {
    setPrintMessage("");
    const started = printReceiptDocument({
      key: "settings:printer-test",
      title: "Printer test slip",
      content,
      onAfterPrint: () => setPrintMessage("The test slip was sent to the browser print dialog."),
      onError: (printError) => setError(
        printError instanceof Error ? printError.message : "The printer test slip could not be prepared."
      )
    });
    if (!started) setError("A print job is already in progress. Try again after it finishes.");
  }

  return (
    <section className="settings-card" aria-labelledby="settings-printing-title">
      <header className="settings-card-heading">
        <span className="settings-card-icon"><Printer aria-hidden="true" size={19} /></span>
        <div>
          <h2 id="settings-printing-title">Printing</h2>
          <p>These printer options are saved on this device and browser.</p>
        </div>
      </header>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(260px,360px)]">
        <div className="grid content-start gap-4">
          <label className="grid gap-1 text-sm font-semibold text-slate-700">
            Paper width
            <select
              aria-label="Paper width"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2"
              value={settings.paperWidthMm}
              onChange={(event) => updateSettings({
                ...settings,
                paperWidthMm: Number(event.target.value) as PaperWidthMm
              })}
            >
              <option value={48}>48 mm</option>
              <option value={58}>58 mm</option>
              <option value={80}>80 mm</option>
            </select>
          </label>

          <label className="grid gap-1 text-sm font-semibold text-slate-700">
            Text size
            <select
              aria-label="Text size"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2"
              value={settings.textSize}
              onChange={(event) => updateSettings({
                ...settings,
                textSize: event.target.value as PrintTextSize
              })}
            >
              {Object.entries(textSizeLabels).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </label>

          <label className="grid gap-1 text-sm font-semibold text-slate-700">
            Print darkness
            <select
              aria-label="Print darkness"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2"
              value={settings.darkness}
              onChange={(event) => updateSettings({
                ...settings,
                darkness: event.target.value as PrintDarkness
              })}
            >
              {Object.entries(darknessLabels).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </label>

          {error ? <p className="text-sm font-semibold text-red-700" role="alert">{error}</p> : null}
          {printMessage ? <p className="text-sm font-semibold text-emerald-700" role="status">{printMessage}</p> : null}

          <button type="button" className="settings-primary-button w-fit" onClick={handlePrintTest}>
            <Printer aria-hidden="true" size={17} />
            Print test slip
          </button>

          <aside className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm leading-6 text-slate-700">
            <h3 className="font-bold text-slate-900">Printer setup</h3>
            <p>In the browser print dialog, set Margins to None, Scale to 100%, and turn off Headers and footers.</p>
            <p className="mt-2">The printer driver or printer utility has its own darkness or density setting; set it high for darker output.</p>
          </aside>
        </div>

        <div className="min-w-0">
          <h3 className="mb-2 text-sm font-bold text-slate-900">Live preview</h3>
          <iframe
            title="Printer test slip live preview"
            srcDoc={preview}
            className="h-[520px] w-full rounded-xl border border-slate-300 bg-slate-100"
          />
          <p className="mt-2 text-xs text-slate-500">
            {profile.paperWidthMm} mm paper · {profile.printableWidthMm} mm content · {textSizeLabels[profile.textSize]} text · {darknessLabels[profile.darkness]} darkness
          </p>
        </div>
      </div>
    </section>
  );
}
