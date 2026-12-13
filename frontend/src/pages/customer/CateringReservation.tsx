import { FormEvent, ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, CheckCircle2, ChevronDown, ChevronUp, Clock3, Send, ShieldCheck, ShoppingBag, X } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Dialog } from "../../components/ui/dialog";
import BackToHome from "../../components/layout/BackToHome";
import { api, resolveImageUrl } from "../../lib/api";
import { isFutureManilaReservationTime, todayManilaDateKey } from "../../lib/dateTime";
import { getApiErrorMessage } from "../../lib/errors";
import { defaultSystemSettings, fetchSystemSettings } from "../../lib/systemSettings";
import "./CateringReservation.css";
import "./ReservationForm.css";

type CateringPackage = {
  id: string;
  stationType?: string;
  name: string;
  description: string | null;
  pricePerPerson: number;
  minPax: number;
  maxPax: number;
  items: {
    pricingType?: "flat" | "range" | "quote";
    pricingModel?: "tier" | "per_unit" | "fixed" | "quote";
    flatPrice?: number;
    fixedPrice?: number;
    minPrice?: number;
    maxPrice?: number;
    pricePerUnit?: number;
    pricePerKg?: number;
    unit?: string;
    minimum?: number;
    step?: number;
    maximum?: number;
    minKg?: number;
    stepKg?: number;
    maxKg?: number;
    fixedPax?: number;
    inclusions?: Array<string | { name: string; description?: string }>;
    galleryImages?: string[];
  } | null;
  imageUrl: string | null;
};

type CateringModalProps = {
  title: string;
  onClose: () => void;
  children: ReactNode;
};

function CateringModal({ title, onClose, children }: CateringModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const getFocusableElements = () => Array.from(
      dialog.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), [href], select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )
    );

    getFocusableElements()[0]?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;

      const focusableElements = getFocusableElements();
      const first = focusableElements[0];
      const last = focusableElements[focusableElements.length - 1];
      if (!first || !last) {
        event.preventDefault();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 px-4 py-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--customer-border)] bg-[var(--customer-surface)] text-[var(--customer-text)] shadow-2xl"
      >
        <header className="flex shrink-0 items-center justify-between border-b border-[var(--customer-border)] px-5 py-4">
          <h2 id={titleId} className="text-lg font-bold">{title}</h2>
          <button
            type="button"
            aria-label="Close dialog"
            onClick={onClose}
            className="rounded-lg p-2 text-[var(--customer-muted)] transition hover:bg-[var(--customer-surface-2)] hover:text-[var(--customer-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-katana-red"
          >
            <X className="h-5 w-5" />
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}

const EMPTY_CATERING_PACKAGES: CateringPackage[] = [];

function money(value: number) {
  return new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", minimumFractionDigits: 2 }).format(value);
}

function today() {
  return todayManilaDateKey();
}

function earliestEventDate() {
  const minimum = new Date(`${today()}T00:00:00.000Z`);
  minimum.setUTCDate(minimum.getUTCDate() + 1);
  return minimum.toISOString().slice(0, 10);
}

function getStationType(item: CateringPackage) {
  const stationType = item.stationType?.trim().toLowerCase().replace(/[\s-]+/g, "_");
  const packageIdentity = `${item.id} ${item.name} ${item.description ?? ""}`.toLowerCase();

  if (stationType === "sashimi_bar" || stationType === "sashimi") {
    const minimum = item.items?.minimum ?? item.items?.minKg;
    const maximum = item.items?.maximum ?? item.items?.maxKg;
    const isWholeTuna = packageIdentity.includes("whole tuna") ||
      item.id.toLowerCase().includes("whole_tuna") ||
      (minimum === 20 && maximum === 40);
    if (isWholeTuna) {
      return "whole_tuna";
    }
    if (isPerUnitPackage(item)) {
      const hasTuna = /\btuna\b/.test(packageIdentity);
      const hasSalmon = /\bsalmon\b/.test(packageIdentity);
      if (hasTuna !== hasSalmon) {
        return hasTuna ? "tuna_add_on" : "salmon_add_on";
      }
    }
    return "sashimi_bar";
  }

  if (stationType) {
    return stationType;
  }

  if (
    packageIdentity.includes("whole_tuna") ||
    packageIdentity.includes("whole tuna") ||
    item.id.includes("sashimi_20") ||
    item.id.includes("sashimi_30")
  ) {
    return "whole_tuna";
  }

  if (item.id.toLowerCase().includes("sashimi") && isPerUnitPackage(item)) {
    const hasTuna = /\btuna\b/.test(packageIdentity);
    const hasSalmon = /\bsalmon\b/.test(packageIdentity);
    if (hasTuna !== hasSalmon) {
      return hasTuna ? "tuna_add_on" : "salmon_add_on";
    }
  }

  const packageDetails = `${packageIdentity} ${item.description ?? ""}`.toLowerCase();
  if (packageDetails.includes("tempura")) {
    return "tempura_live";
  }

  return stationType ?? "sushi_station";
}

function isPerUnitPackage(item?: CateringPackage) {
  return Boolean(
    item?.items?.pricingModel === "per_unit" ||
    item?.items?.pricingType === "range" ||
    item?.items?.pricePerUnit !== undefined ||
    item?.items?.pricePerKg !== undefined
  );
}

function getStationName(id: string) {
  const names: Record<string, string> = {
    sushi_station: "Sushi Station",
    sashimi_bar: "Sashimi Bar",
    whole_tuna: "Sashimi Bar",
    tuna_add_on: "Tuna by kilo",
    salmon_add_on: "Salmon by kilo",
    tempura_live: "Tempura Live"
  };
  return names[id] ?? id.split(/[_\s-]+/).map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`).join(" ");
}

function getMinimumQuantity(item: CateringPackage) {
  return ["tuna_add_on", "salmon_add_on"].includes(getStationType(item))
    ? 2
    : item.items?.minimum ?? item.items?.minKg ?? 1;
}

function getPackageDescription(item: CateringPackage) {
  const stationType = getStationType(item);
  if (stationType === "tuna_add_on" || stationType === "salmon_add_on") {
    const maximum = item.items?.maximum ?? item.items?.maxKg ?? 40;
    const rate = item.items?.pricePerUnit ?? item.items?.pricePerKg ?? 0;
    return `${item.name} add-on, 1-${maximum} kg at ${money(rate)}/kg.`;
  }
  if (stationType === "whole_tuna") {
    return "Whole tuna sold by weight, 20-40 kg at PHP 1,200/kg. Can be booked on its own or alongside other catering packages.";
  }
  return item.description ?? item.name;
}

function getPackagePrice(item?: CateringPackage, quantity?: number) {
  if (!item?.items) {
    return 0;
  }

  if (item.items.pricingModel === "per_unit" || item.items.pricingType === "range") {
    const rate = item.items.pricePerUnit ?? item.items.pricePerKg ?? 0;
    return rate * (quantity ?? 0);
  }

  if (item.items.pricingModel === "fixed" || item.items.pricingType === "flat") {
    return item.items.fixedPrice ?? item.items.flatPrice ?? 0;
  }

  return item.items.flatPrice ?? item.items.minPrice ?? 0;
}

function getPackagePriceLabel(item: CateringPackage) {
  if (item.items?.pricingModel === "per_unit" || item.items?.pricingType === "range") {
    const rate = item.items.pricePerUnit ?? item.items.pricePerKg ?? 0;
    return `From ${money(rate * getMinimumQuantity(item))} · ${money(rate)}/${item.items.unit ?? "kg"}`;
  }

  if (item.items?.pricingModel === "fixed") {
    const pax = item.items.fixedPax;
    return `Fixed package${pax ? ` - ${pax} pax` : ""} - ${money(item.items.fixedPrice ?? item.items.flatPrice ?? 0)}`;
  }

  if (item.items?.pricingType === "flat" || item.items?.pricingModel === "tier") {
    return money(item.items.flatPrice ?? item.items.fixedPrice ?? item.items.minPrice ?? 0);
  }

  return "Custom quote";
}

function getStationPriceLabel(options: CateringPackage[], selectedPackage?: CateringPackage) {
  const perUnitOptions = options.filter((item) =>
    item.items?.pricingModel === "per_unit" || item.items?.pricingType === "range"
  );
  if (perUnitOptions.length > 0) {
    const startingPrices = perUnitOptions.map((item) => {
      const rate = item.items?.pricePerUnit ?? item.items?.pricePerKg ?? 0;
      const minimum = getMinimumQuantity(item);
      return rate * minimum;
    });
    return `From ${money(Math.min(...startingPrices))}`;
  }

  if (selectedPackage) {
    return getPackagePriceLabel(selectedPackage);
  }

  const prices = options.flatMap((item) => {
    if (item.items?.pricingModel === "fixed" && item.items.fixedPrice !== undefined) {
      return [item.items.fixedPrice];
    }
    if ((item.items?.pricingType === "flat" || item.items?.pricingModel === "tier") && item.items.flatPrice !== undefined) {
      return [item.items.flatPrice];
    }
    if (item.items?.pricingType === "range" && item.items.minPrice !== undefined) {
      return [item.items.minPrice];
    }
    return [];
  });
  const hasQuoteOption = options.some((item) => item.items?.pricingType === "quote");

  if (prices.length > 0) {
    const label = `From ${money(Math.min(...prices))}`;
    return hasQuoteOption ? `${label} · custom quote available` : label;
  }

  return "Custom quote";
}

function getPackageImages(item: CateringPackage) {
  const galleryImages = (item.items?.galleryImages ?? [])
    .map((image) => resolveImageUrl(image))
    .filter((image): image is string => Boolean(image))
    .slice(0, 3);

  if (galleryImages.length > 0) {
    return galleryImages;
  }

  const fallbackImage = resolveImageUrl(item.imageUrl);
  return fallbackImage ? [fallbackImage] : [];
}

export default function CateringReservation() {
  const [form, setForm] = useState<{
    event_date: string;
    event_time: string;
    venue_address: string;
    station_types: string[];
    package_by_station: { [stationId: string]: string };
    package_quantities: Record<string, string>;
    customer_name: string;
    customer_phone: string;
    customer_email: string;
    event_type: string;
    event_type_other: string;
    payment_plan_percent: 50 | 100;
    acknowledged: boolean;
  }>({
    event_date: earliestEventDate(),
    event_time: "",
    venue_address: "",
    station_types: [],
    package_by_station: {},
    package_quantities: {},
    customer_name: "",
    customer_phone: "",
    customer_email: "",
    event_type: "",
    event_type_other: "",
    payment_plan_percent: 50,
    acknowledged: false
  });
  const [notice, setNotice] = useState("");
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [cateringModal, setCateringModal] = useState<"inclusions" | "addons" | null>(null);
  const [summaryExpanded, setSummaryExpanded] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const summaryToggleButtonRef = useRef<HTMLButtonElement>(null);
  const summaryCloseButtonRef = useRef<HTMLButtonElement>(null);
  const summaryTouchStartY = useRef<number | null>(null);
  const [submittedBooking, setSubmittedBooking] = useState<{
    reference: string;
    planPercent: number;
    total: number;
    requiredAmount: number;
    remainingBalance: number;
  } | null>(null);

  const packagesQuery = useQuery({
    queryKey: ["catering-packages"],
    queryFn: async () => (await api.get<{ packages: CateringPackage[] }>("/api/catering/packages")).data.packages,
    retry: 1
  });

  const { data: systemSettingsData } = useQuery({
    queryKey: ["system-settings"],
    queryFn: fetchSystemSettings,
    retry: 1
  });

  const systemSettings = systemSettingsData ?? defaultSystemSettings;
  const packages = packagesQuery.data ?? EMPTY_CATERING_PACKAGES;
  const catalogStations = useMemo(() => {
    const stationTypes = Array.from(new Set(packages.map(getStationType)));
    return stationTypes.map((id) => ({
      id,
      name: getStationName(id)
    }));
  }, [packages]);
  const stations = useMemo(() => catalogStations.filter((station) =>
    !["tuna_add_on", "salmon_add_on", "sashimi_bar"].includes(station.id)
  ), [catalogStations]);
  const addOnStations = useMemo(() => catalogStations.filter((station) =>
    ["tuna_add_on", "salmon_add_on"].includes(station.id)
  ), [catalogStations]);
  const allStations = useMemo(() => [...stations, ...addOnStations], [stations, addOnStations]);
  const packagesByStation = useMemo(() => {
    const map: { [k: string]: CateringPackage[] } = {};
    allStations.forEach((s) => {
      map[s.id] = packages.filter((item) => getStationType(item) === s.id);
    });
    return map;
  }, [packages, allStations]);

  const selectedPackageByStation: { [k: string]: CateringPackage | undefined } = {};
  allStations.forEach((s) => {
    const pkgId = form.package_by_station[s.id];
    selectedPackageByStation[s.id] = (packagesByStation[s.id] ?? []).find((p) => p.id === pkgId);
  });

  const selectedPackages = form.station_types
    .map((stationId) => selectedPackageByStation[stationId])
    .filter((item): item is CateringPackage => Boolean(item));
  const selectedBasePackages = selectedPackages.filter((item) =>
    ["sushi_station", "tempura_live"].includes(getStationType(item))
  );
  const selectedStationCount = selectedPackages.filter((item) =>
    !["tuna_add_on", "salmon_add_on"].includes(getStationType(item))
  ).length;
  const hasEligibleAddonStation = selectedBasePackages.length > 0;
  const headcountNumber = selectedBasePackages.length > 0
    ? Math.max(
      systemSettings.minimum_catering_pax,
      ...form.station_types.map((stationId) => {
        const selectedPackage = selectedPackageByStation[stationId];
        return selectedPackage && ["sushi_station", "tempura_live"].includes(getStationType(selectedPackage))
          ? getStationType(selectedPackage) === "tempura_live"
            ? selectedPackage.items?.fixedPax ?? selectedPackage.minPax
            : selectedPackage.minPax
          : 0;
      })
    )
    : null;
  const subtotal = useMemo(() => {
    return allStations.reduce((sum, s) => {
      if (!form.station_types.includes(s.id)) return sum;
      const pkg = selectedPackageByStation[s.id];
      const quantity = pkg && isPerUnitPackage(pkg)
        ? Number(form.package_quantities[pkg.id]) || undefined
        : undefined;
      return sum + getPackagePrice(pkg, quantity);
    }, 0);
  }, [form.station_types, packagesByStation, form.package_by_station, form.package_quantities]);
  const hasQuoteOnlyOptions = selectedPackages.some((item) => item?.items?.pricingType === "quote");
  const hasPricedOptions = selectedPackages.some((item) => item?.items?.pricingType !== "quote");
  const isZeroQuoteOnlyReservation = hasQuoteOnlyOptions;
  const subtotalTotal = Number(subtotal.toFixed(2));
  const totalPriceTotal = subtotalTotal;
  const requiredAmountPreview = Number((totalPriceTotal * form.payment_plan_percent / 100).toFixed(2));
  const balanceAfterPlanPreview = Number((totalPriceTotal - requiredAmountPreview).toFixed(2));
  const addonSubtotalTotal = Number(selectedPackages
    .filter((item) => ["tuna_add_on", "salmon_add_on"].includes(getStationType(item)))
    .reduce((sum, item) => {
      const quantity = Number(form.package_quantities[item.id]) || 0;
      return sum + getPackagePrice(item, quantity);
    }, 0).toFixed(2));
  const packageSubtotalTotal = Number((totalPriceTotal - addonSubtotalTotal).toFixed(2));
  function setField(field: keyof typeof form, value: any) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  function toggleAddon(stationId: string, selected: boolean) {
    const packageOption = packagesByStation[stationId]?.[0];
    if (!packageOption) return;

    setForm((current) => {
      const stationTypes = selected
        ? Array.from(new Set([...current.station_types, stationId]))
        : current.station_types.filter((id) => id !== stationId);
      const packageByStation = { ...current.package_by_station };
      const packageQuantities = { ...current.package_quantities };

      if (selected) {
        packageByStation[stationId] = packageOption.id;
        if (!packageQuantities[packageOption.id] || Number(packageQuantities[packageOption.id]) < getMinimumQuantity(packageOption)) {
          packageQuantities[packageOption.id] = String(getMinimumQuantity(packageOption));
        }
      } else {
        delete packageByStation[stationId];
      }

      return {
        ...current,
        station_types: stationTypes,
        package_by_station: packageByStation,
        package_quantities: packageQuantities
      };
    });
  }

  const addonSelectionSummary = selectedPackages
    .filter((item) => ["tuna_add_on", "salmon_add_on"].includes(getStationType(item)))
    .map((item) => `${getStationType(item) === "tuna_add_on" ? "tuna" : "salmon"} ${form.package_quantities[item.id] ?? getMinimumQuantity(item)} kg`)
    .join(", ");

  function getBookingDetailsError() {
    if (form.event_date < earliestEventDate()) {
      return "Catering events must be booked at least one day in advance.";
    }
    if (!isFutureManilaReservationTime(form.event_date, form.event_time)) {
      return "Choose a future event date and time.";
    }

    if (!form.event_type) {
      return "Choose an event type.";
    }

    if (form.event_type === "Others" && !form.event_type_other.trim()) {
      return "Please specify the event type.";
    }

    if (form.event_type === "Others" && /[<>]/.test(form.event_type_other)) {
      return "Event type must be plain text.";
    }

    if (form.station_types.length === 0) {
      return "Choose at least one catering station.";
    }

    if (form.station_types.some((stationId) => !selectedPackageByStation[stationId])) {
      return "Choose an option for each selected station.";
    }

    const selectedStationTypes = selectedPackages.map((item) => item ? getStationType(item) : "");
    const hasBasePackage = selectedStationTypes.some((id) => id === "sushi_station" || id === "tempura_live");
    if (
      selectedStationTypes.some((id) => id === "tuna_add_on" || id === "salmon_add_on") &&
      !hasBasePackage
    ) {
      return "Tuna and Salmon add-ons must be added to a station package.";
    }
    for (const item of selectedPackages) {
      if (!item || !isPerUnitPackage(item)) continue;
      const quantity = Number(form.package_quantities[item.id]);
      const minimum = getMinimumQuantity(item);
      const maximum = item.items?.maximum ?? item.items?.maxKg;
      const step = item.items?.step ?? item.items?.stepKg ?? 1;
      if (
        !Number.isInteger(quantity) ||
        typeof minimum !== "number" ||
        !Number.isFinite(step) ||
        step <= 0 ||
        quantity < minimum ||
        (typeof maximum === "number" && quantity > maximum) ||
        Math.abs((quantity - minimum) / step - Math.round((quantity - minimum) / step)) > 1e-9
      ) {
        return `Enter a valid ${item.items?.unit ?? "kg"} quantity for ${item.name}.`;
      }
    }

    if (hasQuoteOnlyOptions || !hasPricedOptions || totalPriceTotal <= 0) {
      return "Choose priced catering options to submit a reservation. Custom quotes are handled through catering inquiries.";
    }

    const hasWholeTuna = selectedStationTypes.includes("whole_tuna");
    const hasMixedStationSelection = selectedStationTypes.some((id) => id !== "whole_tuna");
    if (hasWholeTuna && hasMixedStationSelection) {
      return "Whole Tuna can only be booked by itself.";
    }

    if (!form.acknowledged) {
      return "Please confirm that you understand staff approval is required.";
    }

    return null;
  }

  const bookingDetailsError = getBookingDetailsError();
  const reviewDisabledReason = bookingDetailsError
    ? !form.event_date || !form.event_time || bookingDetailsError === "Choose a future event date and time."
      ? "Choose the event date and time."
      : bookingDetailsError
    : "";

  useEffect(() => {
    if (!summaryExpanded) return;

    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const getFocusableElements = () => Array.from(
      document.querySelectorAll<HTMLElement>(
        '.catering-booking-panel [data-summary-focusable]:not([disabled])'
      )
    ).filter((element) => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== "hidden");
    summaryCloseButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setSummaryExpanded(false);
        return;
      }
      if (event.key !== "Tab") return;

      const focusableElements = getFocusableElements();
      const first = focusableElements[0];
      const last = focusableElements[focusableElements.length - 1];
      if (!first || !last) {
        event.preventDefault();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, [summaryExpanded]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const bookingDetailsError = getBookingDetailsError();
    if (bookingDetailsError) {
      setNotice(bookingDetailsError);
      return;
    }

    const primaryPackage = selectedPackages[0];
    if (!primaryPackage) {
      setNotice("Choose at least one catering package.");
      return;
    }

    setNotice("");
    setIsSubmitting(true);
    try {
      const response = await api.post<{
        reservation_id: string;
        required_payment_amount: number;
        package_total: number;
        remaining_balance: number;
        payment_plan_percent: number;
      }>("/api/catering/reservations", {
        customer_name: form.customer_name.trim(),
        customer_phone: form.customer_phone,
        customer_email: form.customer_email.trim(),
        event_date: form.event_date,
        event_time: form.event_time,
        headcount: headcountNumber,
        venue_address: form.venue_address.trim(),
        event_type: form.event_type,
        event_type_other: form.event_type_other.trim() || undefined,
        package_id: primaryPackage.id,
        package_ids: selectedPackages.map((item) => item.id),
        package_quantities: Object.fromEntries(
          Object.entries(form.package_quantities)
            .filter(([packageId]) => selectedPackages.some((item) => item.id === packageId))
            .map(([packageId, quantity]) => [packageId, Number(quantity)])
        ),
        payment_plan: form.payment_plan_percent === 100 ? "full_payment" : "downpayment"
      });

      setSubmittedBooking({
        reference: response.data.reservation_id,
        planPercent: response.data.payment_plan_percent,
        total: Number(response.data.package_total),
        requiredAmount: Number(response.data.required_payment_amount),
        remainingBalance: Number(response.data.remaining_balance)
      });
      setDetailsOpen(false);
    } catch (error) {
      setNotice(getApiErrorMessage(error, "Unable to submit your catering booking. Please try again."));
    } finally {
      setIsSubmitting(false);
    }
  }

  if (submittedBooking) {
    return (
      <main className="min-h-screen bg-[#1c1214] px-4 py-10 text-white sm:py-16">
        <section className="mx-auto max-w-2xl rounded-2xl border border-white/10 bg-white p-6 text-[#1c1214] shadow-2xl sm:p-9">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
            <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
          </div>
          <p className="mt-5 text-center text-xs font-black uppercase tracking-[0.18em] text-[#a82e27]">Request received</p>
          <h1 className="mt-2 text-center text-2xl font-black sm:text-3xl">Your catering booking is under review</h1>
          <p className="mx-auto mt-3 max-w-xl text-center text-sm leading-6 text-[#62585b]">
            No payment was collected with this request. Our staff will review your event and contact you to arrange cash payment outside the system.
          </p>
          <dl className="mt-7 grid gap-3 rounded-xl bg-[#f7f5f5] p-4 sm:grid-cols-2 sm:p-5">
            <div className="sm:col-span-2">
              <dt className="text-xs font-bold uppercase tracking-wide text-[#7b6f72]">Booking reference</dt>
              <dd className="mt-1 break-all text-lg font-black" data-testid="catering-booking-reference">{submittedBooking.reference}</dd>
            </div>
            <div><dt className="text-xs font-bold uppercase tracking-wide text-[#7b6f72]">Total</dt><dd className="mt-1 font-bold">{money(submittedBooking.total)}</dd></div>
            <div><dt className="text-xs font-bold uppercase tracking-wide text-[#7b6f72]">Payment plan</dt><dd className="mt-1 font-bold">Pay {submittedBooking.planPercent}%</dd></div>
            <div><dt className="text-xs font-bold uppercase tracking-wide text-[#7b6f72]">Amount required after review</dt><dd className="mt-1 font-bold">{money(submittedBooking.requiredAmount)}</dd></div>
            <div><dt className="text-xs font-bold uppercase tracking-wide text-[#7b6f72]">Amount recorded</dt><dd className="mt-1 font-bold">{money(0)}</dd></div>
            <div className="sm:col-span-2"><dt className="text-xs font-bold uppercase tracking-wide text-[#7b6f72]">Current balance before any payment</dt><dd className="mt-1 font-bold">{money(submittedBooking.remainingBalance)}</dd></div>
          </dl>
          <div className="mt-6 flex justify-center">
            <Link to={`/reservation/status?bookingId=${encodeURIComponent(submittedBooking.reference)}`} className="customer-btn-primary inline-flex items-center gap-2 px-5 py-3">
              Check booking status
            </Link>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="catering-booking-page w-full px-4 pt-3 pb-24 md:px-6 lg:px-8">
      <div className="catering-booking-layout">
        <div className="catering-booking-form-column">
            <BackToHome className="mb-3" />
            <p className="catering-booking-intro">Choose the event details and a package size under each station. Add Tuna or Salmon by the kilo if you like.</p>

            <section className="catering-event-panel" aria-labelledby="catering-event-panel-title">
              <header className="catering-booking-header">
                <div>
                  <h2 id="catering-event-panel-title">Event and booking details</h2>
                  <p className="catering-event-subtitle">Tell us when your event is and review your selected packages.</p>
                </div>
                <p className="catering-station-summary">
                  {selectedStationCount} {selectedStationCount === 1 ? "station" : "stations"} · {money(totalPriceTotal)}
                </p>
              </header>
              <div className="catering-event-panel-body">
                <section className="catering-booking-event-fields">
                  <h3>Event</h3>
                  <div className="catering-event-fields-grid">
                    <label className="catering-field">
                      <span className="customer-label">Event Date *</span>
                      <input className="customer-input catering-form-input" type="date" min={earliestEventDate()} value={form.event_date} onChange={(event) => setField("event_date", event.target.value)} required />
                    </label>
                    <label className="catering-field">
                      <span className="customer-label">Event Time *</span>
                      <input className="customer-input catering-form-input" type="time" value={form.event_time} onChange={(event) => setField("event_time", event.target.value)} required />
                    </label>
                    <label className="catering-field catering-field-wide">
                      <span className="customer-label">Type of Event *</span>
                      <select className="customer-input catering-form-input" value={form.event_type} onChange={(event) => setField("event_type", event.target.value)} required>
                        <option value="">Select event type</option>
                        <option value="Wedding">Wedding</option>
                        <option value="Birthday">Birthday</option>
                        <option value="Corporate Event">Corporate Event</option>
                        <option value="Private Party">Private Party</option>
                        <option value="Graduation">Graduation</option>
                        <option value="Others">Others</option>
                      </select>
                    </label>
                    {form.event_type === "Others" && (
                      <label className="catering-field catering-field-wide">
                        <span className="customer-label">Please specify *</span>
                        <input className="customer-input catering-form-input" maxLength={60} value={form.event_type_other} onChange={(event) => setField("event_type_other", event.target.value)} required />
                      </label>
                    )}
                  </div>
                  {(!form.event_date || !form.event_time) && (
                    <p className="catering-inline-hint" role="status">Choose the event date and time.</p>
                  )}
                </section>

                <section className="catering-booking-order">
                  <h3>Your order</h3>
                  {selectedPackages.length === 0 ? (
                    <div className="catering-booking-empty">
                      <span aria-hidden="true"><ShoppingBag /></span>
                      <p>Select a station package to begin your order.</p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {selectedPackages.map((item) => {
                        const type = getStationType(item);
                        const isAddon = type === "tuna_add_on" || type === "salmon_add_on";
                        const quantity = Number(form.package_quantities[item.id]) || 0;
                        const rate = item.items?.pricePerUnit ?? item.items?.pricePerKg ?? 0;
                        const linePrice = getPackagePrice(item, isPerUnitPackage(item) ? quantity : undefined);
                        const title = isAddon
                          ? `${item.name} add-on`
                          : type === "whole_tuna"
                            ? "Whole Tuna"
                            : allStations.find((station) => station.id === type)?.name ?? item.name;
                        const detail = isAddon
                          ? `${quantity} kg × ${money(rate)}/kg`
                          : type === "whole_tuna"
                            ? `${quantity} kg × ${money(rate)}/kg`
                            : item.items?.fixedPax
                              ? `${item.items.fixedPax} pax`
                              : item.description ?? `${item.minPax}–${item.maxPax} pax`;

                        return (
                          <div key={item.id} className="catering-booking-order-line">
                            <div className="min-w-0">
                              <p className="font-semibold text-[var(--customer-text)]">{title}</p>
                              <p className="mt-0.5 text-xs text-[var(--customer-muted)]">{detail}</p>
                            </div>
                            <span className="shrink-0 font-bold text-[var(--customer-text)]">{money(linePrice)}</span>
                          </div>
                        );
                      })}
                      <div className="flex items-center justify-between gap-3 text-sm">
                        <span className="text-[var(--customer-muted)]">Headcount</span>
                        <span className="font-bold">{headcountNumber === null ? "Not applicable" : `${headcountNumber} pax`}</span>
                      </div>
                    </div>
                  )}
                </section>

                {isZeroQuoteOnlyReservation && (
                  <p className="catering-quote-notice">
                    This option needs a custom quote. Select priced packages here or send a catering inquiry.
                  </p>
                )}
              </div>
            </section>

            <section className="space-y-6" aria-label="Catering stations and add-ons">
              {packagesQuery.isPending && <p className="text-sm text-neutral-300" role="status">Loading catering stations...</p>}
              {packagesQuery.isError && (
                <div className="text-sm text-katana-red" role="alert">
                  <p>Catering stations could not be loaded.</p>
                  <button type="button" className="mt-1 underline" onClick={() => void packagesQuery.refetch()}>Retry</button>
                </div>
              )}
              {packagesQuery.isSuccess && (
                <div className="space-y-8">
                  {stations.map((station) => {
                    const options = packagesByStation[station.id] ?? [];
                    const selectedPackage = selectedPackageByStation[station.id];
                    const inclusions = options.find((option) => option.items?.inclusions?.length)?.items?.inclusions ?? [];
                    const subtitle = station.id === "sushi_station"
                      ? `${options.length} package options`
                      : station.id === "whole_tuna"
                        ? "20–40 kg per booking"
                        : `Fixed package${options[0]?.items?.fixedPax ? ` · ${options[0].items.fixedPax} pax` : ""}`;

                    return (
                      <section key={station.id} aria-label={station.name}>
                        <div className="flex items-center justify-between gap-3 border-b-2 border-katana-red pb-2">
                          <div>
                            <h2 className="text-xl font-bold text-[var(--customer-text)]">{station.name}</h2>
                            <p className="mt-1 text-sm text-[var(--customer-muted)]">{subtitle}</p>
                          </div>
                          {station.id === "sushi_station" && inclusions.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setCateringModal("inclusions")}
                              className="shrink-0 rounded-full border border-katana-red px-4 py-2 text-sm font-semibold text-katana-red transition hover:bg-katana-red hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-katana-red"
                            >
                              View inclusions
                            </button>
                          )}
                        </div>
                        {options.length === 0 ? (
                          <p className="mt-3 text-sm text-[var(--customer-muted)]">No package options are currently available.</p>
                        ) : (
                          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                            {options.map((item) => {
                              const images = getPackageImages(item);
                              const optionSelected = selectedPackage?.id === item.id;
                              const isQuantityPackage = isPerUnitPackage(item);
                              const quantityValue = form.package_quantities[item.id] ?? "";
                              const quantity = Number(quantityValue);
                              const hasQuantity = quantityValue !== "" && Number.isFinite(quantity);
                              const minimum = getMinimumQuantity(item);
                              const maximum = item.items?.maximum ?? item.items?.maxKg;
                              const step = item.items?.step ?? item.items?.stepKg ?? 1;
                              const title = station.id === "sushi_station"
                                ? `${item.minPax}–${item.maxPax} pax`
                                : station.id === "whole_tuna"
                                  ? "Whole Tuna"
                                  : item.description ?? item.name;
                              const paxLabel = station.id === "whole_tuna"
                                ? `${minimum}-${maximum ?? 40} kg`
                                : item.items?.fixedPax
                                  ? `Fixed ${item.items.fixedPax} pax`
                                  : `${item.minPax}–${item.maxPax} pax`;

                              return (
                                <div
                                  key={item.id}
                                  className={`relative overflow-hidden rounded-2xl border bg-[var(--customer-surface)] transition ${
                                    optionSelected ? "border-katana-red ring-1 ring-katana-red" : "border-[var(--customer-border)] hover:border-katana-red/60"
                                  }`}
                                >
                                  <button
                                    type="button"
                                    aria-pressed={optionSelected}
                                    aria-label={`${title}, ${paxLabel}, ${getPackagePriceLabel(item)}`}
                                    onClick={() => setForm((current) => {
                                      const currentlySelected = current.package_by_station[station.id] === item.id &&
                                        current.station_types.includes(station.id);
                                      const stationTypes = currentlySelected
                                        ? current.station_types.filter((id) => id !== station.id)
                                        : Array.from(new Set([...current.station_types, station.id]));
                                      const packageByStation = { ...current.package_by_station };
                                      if (currentlySelected) {
                                        delete packageByStation[station.id];
                                      } else {
                                        packageByStation[station.id] = item.id;
                                      }
                                      const quantities = { ...current.package_quantities };
                                      if (!currentlySelected && isQuantityPackage && !quantities[item.id]) {
                                        quantities[item.id] = String(minimum);
                                      }
                                      return {
                                        ...current,
                                        station_types: stationTypes,
                                        package_by_station: packageByStation,
                                        package_quantities: quantities
                                      };
                                    })}
                                    className="group flex w-full flex-col rounded-2xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-katana-red"
                                  >
                                    <div className="relative flex h-24 w-full shrink-0 items-center justify-center gap-2 overflow-hidden bg-katana-red/10 p-3">
                                      {images.length > 0 ? images.slice(0, 2).map((image, index) => (
                                        <img
                                          key={image}
                                          src={image}
                                          alt=""
                                          className="block h-full min-h-0 min-w-0 flex-1 rounded-lg object-cover"
                                          loading="lazy"
                                          decoding="async"
                                        />
                                      )) : (
                                        <span className="text-xs font-semibold uppercase tracking-wide text-[var(--customer-muted)]">
                                          {station.name}
                                        </span>
                                      )}
                                      {optionSelected && (
                                        <span className="absolute right-3 top-3 inline-flex h-7 w-7 items-center justify-center rounded-full bg-katana-red text-white">
                                          <Check className="h-4 w-4" aria-hidden="true" />
                                        </span>
                                      )}
                                    </div>
                                    <div className="relative z-10 grid min-h-28 w-full shrink-0 content-between gap-2 bg-[var(--customer-surface)] p-4">
                                      <div>
                                        <p className="text-base font-bold text-[var(--customer-text)]">{title}</p>
                                        <p className="mt-1 text-xs uppercase tracking-wide text-[var(--customer-muted)]">{paxLabel}</p>
                                      </div>
                                      <p className="text-sm font-bold text-katana-red">{getPackagePriceLabel(item)}</p>
                                    </div>
                                  </button>
                                  {optionSelected && isQuantityPackage && (
                                    <div className="grid gap-2 border-t border-[var(--customer-border)] p-3">
                                      <span className="text-xs font-semibold text-[var(--customer-muted)]">Quantity ({item.items?.unit ?? "kg"})</span>
                                      <div className="flex items-center gap-2">
                                        <button
                                          type="button"
                                          aria-label={`Decrease ${item.name} quantity`}
                                          disabled={!hasQuantity || quantity <= minimum}
                                          onClick={() => setForm((current) => ({
                                            ...current,
                                            package_quantities: {
                                              ...current.package_quantities,
                                              [item.id]: String(Math.max(minimum, quantity - step))
                                            }
                                          }))}
                                          className="h-10 w-10 rounded-lg border border-[var(--customer-border)] text-lg font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-katana-red disabled:opacity-40"
                                        >−</button>
                                        <input
                                          className="customer-input h-10 py-1 text-center"
                                          type="number"
                                          min={minimum}
                                          max={maximum}
                                          step={step}
                                          inputMode="numeric"
                                          aria-label={`${item.name} quantity`}
                                          value={quantityValue}
                                          onChange={(event) => {
                                            const value = event.target.value;
                                            const parsed = Number(value);
                                            setForm((current) => ({
                                              ...current,
                                              package_quantities: {
                                                ...current.package_quantities,
                                                [item.id]: value && Number.isFinite(parsed) && maximum !== undefined
                                                  ? String(Math.min(parsed, maximum))
                                                  : value
                                              }
                                            }));
                                          }}
                                          onBlur={() => {
                                            if (!quantityValue) return;
                                            const bounded = Math.max(minimum, Math.min(maximum ?? Number.POSITIVE_INFINITY, Number(quantityValue)));
                                            setForm((current) => ({
                                              ...current,
                                              package_quantities: { ...current.package_quantities, [item.id]: String(bounded) }
                                            }));
                                          }}
                                        />
                                        <button
                                          type="button"
                                          aria-label={`Increase ${item.name} quantity`}
                                          disabled={hasQuantity && maximum !== undefined && quantity >= maximum}
                                          onClick={() => setForm((current) => ({
                                            ...current,
                                            package_quantities: {
                                              ...current.package_quantities,
                                              [item.id]: String(Math.min(maximum ?? Number.POSITIVE_INFINITY, (hasQuantity ? quantity : minimum - step) + step))
                                            }
                                          }))}
                                          className="h-10 w-10 rounded-lg border border-[var(--customer-border)] text-lg font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-katana-red disabled:opacity-40"
                                        >+</button>
                                      </div>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </section>
                    );
                  })}

                  <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-dashed border-katana-red/60 bg-katana-red/5 p-4">
                    <div>
                      <h2 className="font-bold text-[var(--customer-text)]">Add-ons</h2>
                      <p className="mt-1 text-sm text-[var(--customer-muted)]">
                        {addonSelectionSummary || "Tuna and Salmon by the kilo. Needs a Sushi Station or Tempura Live package."}
                      </p>
                      {!hasEligibleAddonStation && (
                        <p className="mt-1 text-xs text-katana-red">Select Sushi Station or Tempura Live to add Tuna or Salmon.</p>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={!hasEligibleAddonStation || addOnStations.length === 0}
                      onClick={() => setCateringModal("addons")}
                      className="customer-btn-primary shrink-0 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Add-ons
                    </button>
                  </div>
                </div>
              )}
            </section>
        </div>
        {summaryExpanded && (
          <button
            type="button"
            className="catering-sheet-backdrop"
            aria-label="Close booking summary"
            onClick={() => setSummaryExpanded(false)}
          />
        )}
        <aside
          id="catering-mobile-details"
          className={`catering-booking-panel${summaryExpanded ? " is-expanded" : ""}`}
        >
          <header className="catering-booking-header">
            <div>
              <h2>Booking summary</h2>
              <p>Updated as you choose packages and a payment plan.</p>
            </div>
            <strong className="catering-desktop-total" aria-live="polite">
              {money(totalPriceTotal)}
            </strong>
          </header>
          <button
            ref={summaryToggleButtonRef}
            type="button"
            className="catering-mobile-summary-toggle"
            aria-label={summaryExpanded ? "Collapse booking summary" : "Expand booking summary"}
            aria-controls="catering-summary-content"
            aria-expanded={summaryExpanded}
            onClick={() => setSummaryExpanded((expanded) => !expanded)}
            data-summary-focusable
          >
            <span className="catering-mobile-total">
              <small>Total</small>
              <strong className="catering-animated-total" key={totalPriceTotal} aria-live="polite">{money(totalPriceTotal)}</strong>
            </span>
            <span className="catering-mobile-plan">Pay {form.payment_plan_percent}%</span>
            <span className="catering-mobile-expand-label">
              {summaryExpanded ? "Close" : "Details"}
              {summaryExpanded ? <ChevronDown aria-hidden="true" /> : <ChevronUp aria-hidden="true" />}
            </span>
          </button>
          <footer
            id="catering-summary-content"
            className="catering-booking-actions"
            role={summaryExpanded ? "dialog" : undefined}
            aria-modal={summaryExpanded || undefined}
            aria-labelledby="catering-summary-title"
            onTouchStart={(event) => {
              summaryTouchStartY.current = event.touches[0]?.clientY ?? null;
            }}
            onTouchEnd={(event) => {
              const startY = summaryTouchStartY.current;
              summaryTouchStartY.current = null;
              const endY = event.changedTouches[0]?.clientY;
              if (startY !== null && endY !== undefined && endY - startY > 72) {
                setSummaryExpanded(false);
              }
            }}
          >
            <div className="catering-summary-sheet-heading">
              <h2 id="catering-summary-title">Price breakdown</h2>
              <button
                ref={summaryCloseButtonRef}
                type="button"
                aria-label="Close booking summary"
                onClick={() => setSummaryExpanded(false)}
                data-summary-focusable
              >
                <X aria-hidden="true" />
              </button>
            </div>
            <section className="catering-booking-price-summary">
                  <h3 className="sr-only">Price breakdown</h3>
                  <div><span>Package subtotal</span><strong>{money(packageSubtotalTotal)}</strong></div>
                  <div><span>Add-ons</span><strong>{money(addonSubtotalTotal)}</strong></div>
                  <div className="catering-booking-price-total">
                    <span>Total</span><strong>{money(totalPriceTotal)}</strong>
                  </div>
                  <div><span>Required amount</span><strong>{money(requiredAmountPreview)}</strong></div>
                  <div><span>Remaining balance</span><strong>{money(balanceAfterPlanPreview)}</strong></div>
            </section>
            <fieldset className="catering-plan-fieldset">
                  <legend>Choose your payment plan</legend>
                  <div className={`catering-plan-control${form.payment_plan_percent === 100 ? " is-full" : ""}`}>
                    <span className="catering-plan-indicator" aria-hidden="true" />
                  {[50, 100].map((planPercent) => {
                    const requiredAmount = Number((totalPriceTotal * planPercent / 100).toFixed(2));
                    return (
                      <label key={planPercent} className="catering-plan-option">
                        <input
                          type="radio"
                          name="catering-payment-plan"
                          value={planPercent}
                          checked={form.payment_plan_percent === planPercent}
                          onChange={() => setField("payment_plan_percent", planPercent as 50 | 100)}
                        />
                        <span className="catering-plan-option-copy">
                          <strong>{planPercent}%</strong>
                          <small>{money(requiredAmount)}</small>
                        </span>
                      </label>
                    );
                  })}
                  </div>
                  <p className="catering-plan-helper">
                    {form.payment_plan_percent === 50
                      ? `Remaining ${money(balanceAfterPlanPreview)} is paid before the event ends.`
                      : "Nothing remains after this payment."}
                  </p>
            </fieldset>
            <label className="catering-booking-ack">
                  <input checked={form.acknowledged} type="checkbox" onChange={(event) => setField("acknowledged", event.target.checked)} />
                  <span>I understand this reservation is pending staff approval.</span>
            </label>
            {reviewDisabledReason && (
              <p className="catering-review-reason" role="status">{reviewDisabledReason}</p>
            )}
            <button
                  type="button"
                  aria-haspopup="dialog"
                  onClick={() => {
                    if (bookingDetailsError) return;
                    setNotice("");
                    setDetailsOpen(true);
                  }}
                  onPointerDown={(event) => {
                    const bounds = event.currentTarget.getBoundingClientRect();
                    event.currentTarget.style.setProperty("--booking-ripple-x", `${event.clientX - bounds.left}px`);
                    event.currentTarget.style.setProperty("--booking-ripple-y", `${event.clientY - bounds.top}px`);
                  }}
                  className="catering-booking-submit customer-btn-primary"
                  disabled={Boolean(reviewDisabledReason) || isSubmitting}
                  data-summary-focusable
            >
                  <Send className="h-4 w-4" aria-hidden="true" />
                  Review request
            </button>
            <p className="catering-payment-note">
              No payment is taken when you submit. Staff will contact you to arrange cash payment.
            </p>
            {notice && <p className="rounded-md bg-red-50 px-3 py-2 text-sm font-medium text-katana-red" role="alert">{notice}</p>}
          </footer>
        </aside>
      </div>
        {cateringModal === "inclusions" && (
          <CateringModal title="Sushi Station inclusions" onClose={() => setCateringModal(null)}>
            <div className="min-h-0 overflow-y-auto p-5">
              {(() => {
                const inclusions = packagesByStation.sushi_station
                  ?.find((item) => item.items?.inclusions?.length)
                  ?.items?.inclusions ?? [];
                return inclusions.length > 0 ? (
                  <ul className="grid gap-3 text-sm text-[var(--customer-text)] sm:grid-cols-2">
                    {inclusions.map((inclusion) => (
                      <li key={typeof inclusion === "string" ? inclusion : inclusion.name} className="flex items-start gap-2">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-katana-red" aria-hidden="true" />
                        <span>{typeof inclusion === "string" ? inclusion : inclusion.name}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-[var(--customer-muted)]">Inclusion details are not available for this station.</p>
                );
              })()}
              <div className="mt-6 flex justify-end border-t border-[var(--customer-border)] pt-4">
                <button type="button" className="customer-btn-primary px-6 py-2.5" onClick={() => setCateringModal(null)}>Close</button>
              </div>
            </div>
          </CateringModal>
        )}
        {cateringModal === "addons" && (
          <CateringModal title="Add-ons" onClose={() => setCateringModal(null)}>
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5">
                {!hasEligibleAddonStation ? (
                  <p className="rounded-xl border border-katana-red/40 bg-katana-red/10 p-4 text-sm">
                    Add-ons require a Sushi Station or Tempura Live package.
                  </p>
                ) : addOnStations.length === 0 ? (
                  <p className="text-sm text-[var(--customer-muted)]">No add-ons are currently available.</p>
                ) : addOnStations.map((station) => {
                  const item = packagesByStation[station.id]?.[0];
                  if (!item) return null;
                  const selected = form.station_types.includes(station.id);
                  const minimum = getMinimumQuantity(item);
                  const maximum = item.items?.maximum ?? item.items?.maxKg ?? 40;
                  const step = item.items?.step ?? item.items?.stepKg ?? 1;
                  const quantityValue = form.package_quantities[item.id] ?? String(minimum);
                  const quantity = Number(quantityValue) || minimum;
                  const rate = item.items?.pricePerUnit ?? item.items?.pricePerKg ?? 0;

                  return (
                    <section
                      key={station.id}
                      className={`rounded-xl border p-4 transition ${selected ? "border-katana-red bg-katana-red/10" : "border-[var(--customer-border)]"}`}
                    >
                      <div className="flex items-start justify-between gap-4">
                        <label className="flex min-w-0 cursor-pointer items-start gap-3">
                          <input
                            type="checkbox"
                            checked={selected}
                            onChange={(event) => toggleAddon(station.id, event.target.checked)}
                            className="mt-1 h-4 w-4 accent-katana-red focus-visible:ring-2 focus-visible:ring-katana-red"
                          />
                          <span>
                            <span className="block font-bold">{station.name === "Tuna by kilo" ? "Tuna" : "Salmon"}</span>
                            <span className="mt-1 block text-xs text-[var(--customer-muted)]">{minimum}–{maximum} kg</span>
                          </span>
                        </label>
                        <span className="shrink-0 text-sm font-bold text-katana-red">{money(rate)}/kg</span>
                      </div>
                      {selected && (
                        <div className="mt-4 flex flex-wrap items-center gap-2 pl-7">
                          <button
                            type="button"
                            aria-label={`Decrease ${item.name} add-on quantity`}
                            disabled={quantity <= minimum}
                            onClick={() => setForm((current) => ({
                              ...current,
                              package_quantities: { ...current.package_quantities, [item.id]: String(Math.max(minimum, quantity - step)) }
                            }))}
                            className="h-10 w-10 rounded-lg border border-[var(--customer-border)] text-lg font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-katana-red disabled:opacity-40"
                          >−</button>
                          <input
                            type="number"
                            min={minimum}
                            max={maximum}
                            step={step}
                            inputMode="numeric"
                            aria-label={`${item.name} add-on quantity`}
                            value={quantityValue}
                            onChange={(event) => {
                              const value = event.target.value;
                              const parsed = Number(value);
                              setForm((current) => ({
                                ...current,
                                package_quantities: {
                                  ...current.package_quantities,
                                  [item.id]: value && Number.isFinite(parsed) ? String(Math.min(parsed, maximum)) : value
                                }
                              }));
                            }}
                            onBlur={() => {
                              if (!quantityValue) return;
                              const bounded = Math.max(minimum, Math.min(maximum, Number(quantityValue)));
                              setForm((current) => ({
                                ...current,
                                package_quantities: { ...current.package_quantities, [item.id]: String(bounded) }
                              }));
                            }}
                            className="customer-input h-10 w-24 py-1 text-center"
                          />
                          <button
                            type="button"
                            aria-label={`Increase ${item.name} add-on quantity`}
                            disabled={quantity >= maximum}
                            onClick={() => setForm((current) => ({
                              ...current,
                              package_quantities: { ...current.package_quantities, [item.id]: String(Math.min(maximum, quantity + step)) }
                            }))}
                            className="h-10 w-10 rounded-lg border border-[var(--customer-border)] text-lg font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-katana-red disabled:opacity-40"
                          >+</button>
                          <span className="ml-1 text-sm text-[var(--customer-muted)]">{quantity} kg · {money(quantity * rate)}</span>
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>
              <footer className="flex shrink-0 items-center justify-between gap-4 border-t border-[var(--customer-border)] p-5">
                <span className="font-bold">{money(addonSubtotalTotal)}</span>
                <button type="button" className="customer-btn-primary px-6 py-2.5" onClick={() => setCateringModal(null)}>Done</button>
              </footer>
            </div>
          </CateringModal>
        )}
        <Dialog
          open={detailsOpen}
          title="Your contact details"
          onClose={() => setDetailsOpen(false)}
          overlayClassName="!items-center !px-3 !py-4 sm:!px-5"
          panelClassName="!max-h-[calc(100vh-32px)] !max-w-[430px] !overflow-hidden !rounded-[24px] !border-0 !bg-white !p-0 !shadow-[0_24px_80px_rgba(36,26,28,0.12)] [&>div:first-child]:!hidden [&>div:last-child]:!bg-white [&>div:last-child]:!p-0 [&>div:last-child]:!overflow-y-auto"
        >
          <div className="catering-contact-modal">
            <header className="catering-contact-header">
              <div className="catering-contact-header-copy">
                <p className="catering-contact-kicker">Almost done</p>
                <h2 className="catering-contact-title">Contact details</h2>
                <p className="catering-contact-subtitle">So we can reach you about your event.</p>
              </div>
              <button
                type="button"
                aria-label="Close dialog"
                className="catering-contact-close"
                onClick={() => setDetailsOpen(false)}
              >
                <X aria-hidden="true" />
              </button>
            </header>
            <form className="catering-contact-form" onSubmit={handleSubmit}>
              <div className="catering-contact-grid">
                <label className="catering-contact-field">
                  <span>Your name <span aria-hidden="true">*</span></span>
                  <input
                    className="customer-input catering-contact-input"
                    autoComplete="name"
                    maxLength={120}
                    value={form.customer_name}
                    onChange={(event) => setField("customer_name", event.target.value)}
                    required
                  />
                </label>
                <label className="catering-contact-field">
                  <span>Phone number <span aria-hidden="true">*</span></span>
                  <input
                    className="customer-input catering-contact-input"
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel"
                    pattern="09[0-9]{9}"
                    maxLength={11}
                    placeholder="09123456789"
                    value={form.customer_phone}
                    onChange={(event) => setField("customer_phone", event.target.value.replace(/\D/g, "").slice(0, 11))}
                    required
                  />
                </label>
              </div>
              <label className="catering-contact-field catering-contact-field-full">
                <span>Email <span aria-hidden="true">*</span></span>
                <input
                  className="customer-input catering-contact-input"
                  type="email"
                  autoComplete="email"
                  maxLength={254}
                  value={form.customer_email}
                  onChange={(event) => setField("customer_email", event.target.value)}
                  required
                />
              </label>
              <label className="catering-contact-field catering-contact-field-full">
                <span>Venue address <span aria-hidden="true">*</span></span>
                <textarea
                  className="customer-input catering-contact-input catering-contact-textarea"
                  autoComplete="street-address"
                  minLength={5}
                  maxLength={500}
                  placeholder="Complete event venue address"
                  value={form.venue_address}
                  onChange={(event) => setField("venue_address", event.target.value)}
                  required
                />
              </label>
              <div className="catering-contact-summary-box">
                <div className="catering-contact-summary-row catering-contact-summary-header-row">
                  <span className="catering-contact-summary-name">{form.station_types.map((id) => allStations.find((station) => station.id === id)?.name).filter(Boolean).join(", ") || "No station selected"}</span>
                  <span className="catering-contact-summary-total">Total {money(totalPriceTotal)}</span>
                </div>
                <div className="mt-2 grid gap-1 text-sm text-[var(--customer-muted)]">
                  <p>Payment plan: Pay {form.payment_plan_percent}%</p>
                  <p>Amount required after review: {money(requiredAmountPreview)}</p>
                  <p>Remaining balance: {money(balanceAfterPlanPreview)}</p>
                  <p>No payment is collected when you submit this request.</p>
                </div>
              </div>
              <p className="catering-contact-notice" role="status">
                Staff will review your booking and contact you to arrange cash payment outside the system.
              </p>
              <button
                type="submit"
                className="catering-contact-submit"
                disabled={isSubmitting}
              >
                {isSubmitting ? "Submitting booking..." : "Submit booking request"}
              </button>
              <button
                type="button"
                className="catering-contact-back-link"
                onClick={() => setDetailsOpen(false)}
              >
                Back
              </button>
            </form>
          </div>
        </Dialog>
    </main>
  );
}
