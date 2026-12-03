import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { ChevronDown, X } from "lucide-react";
import { createPortal } from "react-dom";

export type SearchableSelectOption = {
  value: string;
  label: string;
  searchText?: string;
};

type SearchableSelectProps = {
  value: string;
  options: SearchableSelectOption[];
  onChange: (value: string) => void;
  placeholder: string;
  ariaLabel?: string;
  required?: boolean;
  disabled?: boolean;
  clearable?: boolean;
  className?: string;
};

function normalizeSearchText(value: string) {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

export function SearchableSelect({
  value,
  options,
  onChange,
  placeholder,
  ariaLabel,
  required = false,
  disabled = false,
  clearable = false,
  className = ""
}: SearchableSelectProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const baseId = useId();
  const listId = `${baseId}-options`;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [listStyle, setListStyle] = useState<CSSProperties>({ position: "fixed", visibility: "hidden" });
  const selectedOption = options.find((option) => option.value === value);
  const normalizedQuery = normalizeSearchText(query);
  const filteredOptions = options.filter((option) => {
    if (!normalizedQuery) return true;
    if (!option.value) return false;
    return normalizeSearchText(option.searchText ?? option.label).includes(normalizedQuery);
  });

  function closeList() {
    setOpen(false);
    setQuery("");
    setActiveIndex(0);
  }

  function chooseOption(option: SearchableSelectOption) {
    onChange(option.value);
    closeList();
    inputRef.current?.blur();
  }

  function openList() {
    if (disabled) return;
    setQuery("");
    setActiveIndex(0);
    setOpen(true);
  }

  useEffect(() => {
    inputRef.current?.setCustomValidity(required && !value ? "Select a material from the list." : "");
  }, [required, value]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (inputRef.current?.parentElement?.contains(target) || listRef.current?.contains(target)) return;
      closeList();
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !inputRef.current) return;
    const updatePosition = () => {
      const rect = inputRef.current?.getBoundingClientRect();
      if (!rect) return;
      const gap = 4;
      const viewportPadding = 8;
      const desiredHeight = Math.min(288, Math.max(48, filteredOptions.length * 44 + 2));
      const roomBelow = Math.max(0, window.innerHeight - rect.bottom - gap - viewportPadding);
      const roomAbove = Math.max(0, rect.top - gap - viewportPadding);
      const openAbove = roomBelow < desiredHeight && roomAbove > roomBelow;
      const availableHeight = openAbove ? roomAbove : roomBelow;
      const maxHeight = Math.max(80, Math.min(288, availableHeight));
      const actualHeight = Math.min(desiredHeight, maxHeight);
      const left = Math.max(viewportPadding, Math.min(rect.left, window.innerWidth - rect.width - viewportPadding));
      setListStyle({
        position: "fixed",
        left,
        top: openAbove ? Math.max(viewportPadding, rect.top - actualHeight - gap) : rect.bottom + gap,
        width: Math.min(rect.width, window.innerWidth - viewportPadding * 2),
        maxHeight,
        zIndex: 100,
        visibility: "visible"
      });
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, filteredOptions.length]);

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    listRef.current?.querySelector<HTMLElement>(`[data-option-index="${activeIndex}"]`)?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open]);

  function handleKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) openList();
      if (!filteredOptions.length) return;
      setActiveIndex((current) => {
        if (event.key === "ArrowDown") return current < 0 ? 0 : (current + 1) % filteredOptions.length;
        return current < 0 ? filteredOptions.length - 1 : (current - 1 + filteredOptions.length) % filteredOptions.length;
      });
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (open && filteredOptions.length) {
        chooseOption(filteredOptions[Math.max(0, activeIndex)]);
      } else {
        closeList();
        inputRef.current?.blur();
      }
      return;
    }
    if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      closeList();
      return;
    }
    if (event.key === "Tab") closeList();
  }

  const list = open && typeof document !== "undefined"
    ? createPortal(
        <div
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label={ariaLabel ? `${ariaLabel} options` : "Material options"}
          className="overflow-y-auto rounded-md border border-slate-300 bg-white py-1 text-sm shadow-xl"
          style={listStyle}
        >
          {filteredOptions.length ? filteredOptions.map((option, index) => (
            <button
              key={option.value || `empty-${index}`}
              id={`${baseId}-option-${index}`}
              data-option-index={index}
              type="button"
              role="option"
              aria-selected={option.value === value}
              className={`flex min-h-11 w-full items-center px-3 text-left text-slate-900 hover:bg-red-50 focus:bg-red-50 focus:outline-none${index === activeIndex ? " bg-red-50" : ""}`}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => chooseOption(option)}
            >
              {option.label}
            </button>
          )) : (
            <p className="px-3 py-3 text-sm text-slate-500">No matching material</p>
          )}
        </div>,
        document.body
      )
    : null;

  return (
    <>
      <div className="relative min-w-0">
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          autoComplete="off"
          aria-label={ariaLabel}
          aria-autocomplete="list"
          aria-controls={listId}
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-activedescendant={open && activeIndex >= 0 && activeIndex < filteredOptions.length ? `${baseId}-option-${activeIndex}` : undefined}
          aria-required={required || undefined}
          required={required}
          disabled={disabled}
          value={open ? query : selectedOption?.label ?? ""}
          placeholder={placeholder}
          className={`h-10 w-full rounded-md border border-slate-300 bg-white px-3 pr-10 text-sm text-slate-900 outline-none focus:border-red-700 focus:ring-2 focus:ring-red-100 disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
          onFocus={openList}
          onClick={() => {
            if (!open) openList();
          }}
          onChange={(event) => {
            setQuery(event.target.value);
            setActiveIndex(0);
            setOpen(true);
          }}
          onKeyDown={handleKeyDown}
        />
        {clearable && value ? (
          <button
            type="button"
            aria-label={`Clear ${ariaLabel ?? "selection"}`}
            disabled={disabled}
            className="absolute right-1 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              onChange("");
              closeList();
              inputRef.current?.focus();
            }}
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        ) : (
          <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
        )}
      </div>
      {list}
    </>
  );
}
