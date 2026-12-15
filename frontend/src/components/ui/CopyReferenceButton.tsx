import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { useToast } from "../../hooks/useToast";

type CopyReferenceButtonProps = {
  value: string;
  label?: string;
};

export function CopyReferenceButton({ value, label = "transaction number" }: CopyReferenceButtonProps) {
  const [copied, setCopied] = useState(false);
  const { toast } = useToast();

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch (error) {
      console.error(`Unable to copy ${label}.`, error);
      toast(`Unable to copy ${label}.`, "error");
    }
  }

  return (
    <button
      type="button"
      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border border-slate-300 text-slate-600 hover:bg-slate-100"
      aria-label={`Copy ${label}`}
      title={`Copy ${label}`}
      onClick={() => void handleCopy()}
    >
      {copied ? <Check aria-hidden="true" className="h-3.5 w-3.5" /> : <Copy aria-hidden="true" className="h-3.5 w-3.5" />}
    </button>
  );
}
