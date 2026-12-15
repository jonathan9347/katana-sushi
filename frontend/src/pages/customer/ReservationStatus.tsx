import { CSSProperties, FormEvent, useEffect, useRef, useState } from "react";
import axios from "axios";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, CalendarPlus, Check, CheckCircle2, Clock3, LoaderCircle, Search, XCircle, ReceiptText, ShoppingBag, Star } from "lucide-react";
import { api } from "../../lib/api";
import { formatManilaDate, formatManilaDateTime, formatTime12, manilaDateKey, todayManilaDateKey } from "../../lib/dateTime";
import { formatCateringEventType } from "../../lib/reservationDetails";
import { formatCateringPackageSnapshots } from "../../lib/cateringPackageSnapshot";
import { humanizeEnum } from "../../lib/display";
import { normalizeReferenceSearch } from "../../lib/referenceSearch";
import "./ReservationStatus.css";

type StatusResult = {
  status: string;
  date?: string;
  time?: string;
  event_type?: string | null;
  event_type_other?: string | null;
  party_size?: number;
  package_total?: number;
  mobilization_fee?: number;
  total_price?: number | null;
  payment_plan?: string;
  review_status?: string | null;
  payment_plan_percent?: number | null;
  required_payment_amount?: number | null;
  amount_due_to_confirm?: number | null;
  downpayment_status?: string;
  initial_payment_due?: number;
  downpayment_amount?: number;
  net_paid?: number;
  remaining_balance?: number;
  payment_status?: string;
  ready_at?: string | null;
  pickup_time?: string | null;
  full_payment_paid?: boolean;
  remaining_paid_at_venue?: boolean;
  special_requests?: string | null;
  rejected_reason?: string | null;
  alternative_suggestions?: string | null;
  package_name?: string | null;
  package_snapshot?: unknown;
  venue_type?: string | null;
  order_items?: Array<{ name: string; quantity: number; unit_price: number; total_price: number }>;
  is_takeout?: boolean;
  is_catering?: boolean;
};

function formatCurrency(value: number) {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2
  }).format(value);
}

function isNotFoundError(error: unknown) {
  return axios.isAxiosError(error) && error.response?.status === 404;
}

export default function ReservationStatus() {
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const [bookingId, setBookingId] = useState(searchParams.get("bookingId") ?? "");
  const [pickupPhone, setPickupPhone] = useState(() => {
    const state = location.state;
    const statePhone = state && typeof state === "object" && "pickupPhone" in state
      ? state.pickupPhone
      : null;
    return typeof statePhone === "string" ? statePhone : searchParams.get("phone") ?? "";
  });
  const [result, setResult] = useState<StatusResult | null>(null);
  const [message, setMessage] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [loadingLine, setLoadingLine] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const [homeRipple, setHomeRipple] = useState<{ left: number; top: number; id: number } | null>(null);
  const [homeWipe, setHomeWipe] = useState<{ left: number; top: number } | null>(null);
  const homeButtonRef = useRef<HTMLButtonElement>(null);
  const homeTimersRef = useRef<number[]>([]);
  const navigate = useNavigate();

  useEffect(() => () => homeTimersRef.current.forEach(window.clearTimeout), []);

  function goHome(event: React.MouseEvent<HTMLButtonElement>) {
    if (leaving) return;
    const button = homeButtonRef.current;
    if (!button) return;
    const rect = button.getBoundingClientRect();
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) {
      navigate("/");
      return;
    }
    const clickX = event.clientX || rect.left + rect.width / 2;
    const clickY = event.clientY || rect.top + rect.height / 2;
    setHomeRipple({ left: clickX - rect.left, top: clickY - rect.top, id: Date.now() });
    setHomeWipe({ left: rect.left + rect.width / 2, top: rect.top + rect.height / 2 });
    setLeaving(true);
    homeTimersRef.current.push(window.setTimeout(() => setHomeRipple(null), 700));
    homeTimersRef.current.push(window.setTimeout(() => navigate("/"), 700));
  }

  const statusIcon =
    result?.status === "completed" || (result?.is_takeout && result.status === "released") ? (
      <Check className="h-6 w-6 text-green-500" strokeWidth={3} />
    ) : result?.status === "approved" || result?.status === "confirmed" ? (
      <CheckCircle2 className="h-6 w-6 text-emerald-400" />
    ) : ["rejected", "declined", "cancelled", "canceled", "expired", "no_show", "no-show"].includes(result?.status ?? "") ? (
      <XCircle className="h-6 w-6 text-katana-red" />
    ) : (
      <Clock3 className="h-6 w-6 text-amber-400" />
    );

  async function checkStatus(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    setMessage("");
    setResult(null);
    const normalizedId = bookingId.trim().toUpperCase().replace(/\s/g, "");
    const compactId = normalizeReferenceSearch(normalizedId);
    const isLegacyPickup = /^KTO[A-Z0-9]{4,}$/.test(compactId);
    const isLegacyTable = /^KTN[A-Z0-9]{4,}$/.test(compactId);
    const isLegacyCatering = /^CAT[A-Z0-9]{4,}$/.test(compactId);
    const isShortReference = /^(?:P|C|R)[A-HJ-KM-NP-Z2-9]{4,8}$/.test(compactId);
    const hasKnownPrefix = /^(?:P|C|R|KTO|KTN|CAT)/.test(compactId);
    const isUnprefixedFragment = !hasKnownPrefix && /^[A-Z0-9]{4,}$/.test(compactId);

    if (!isLegacyPickup && !isLegacyTable && !isLegacyCatering && !isShortReference && !isUnprefixedFragment) {
      setMessage("Enter a booking ID such as P-7K3QX9AB, C-7K3QX9AB, or R-7K3QX9AB.");
      return;
    }

    const isPickup = compactId.startsWith("KTO") || compactId.startsWith("P");
    const isCatering = compactId.startsWith("CAT") || compactId.startsWith("C");
    const hasPhone = /^\d{1,11}$/.test(pickupPhone.trim());
    if ((isPickup || (isUnprefixedFragment && pickupPhone.trim())) && !hasPhone) {
      setMessage("Enter the phone number used for your pickup order.");
      return;
    }

    setBookingId(normalizedId);
    setIsLoading(true);
    const minimumLoad = new Promise<void>((resolve) => window.setTimeout(resolve, 2000));
    try {
      const bookingKey = normalizedId;
      if (isUnprefixedFragment) {
        const lookups: Array<{ request: Promise<StatusResult> }> = [
          {
            request: api.get<StatusResult>(`/api/reservations/status/${encodeURIComponent(bookingKey)}`)
              .then((response) => response.data)
          },
          {
            request: api.get<StatusResult>(`/api/catering/reservations/status/${encodeURIComponent(bookingKey)}`)
              .then((response) => ({ ...response.data, is_catering: true }))
          }
        ];
        if (hasPhone) {
          lookups.push({
            request: api.get<{
              order: {
                status: string;
                payment_plan: "pay_now" | "pay_at_pickup";
                payment_status: string;
                ready_at: string | null;
                pickup_time?: string | null;
                total: number;
                items: NonNullable<StatusResult["order_items"]>;
              };
            }>(`/api/takeout/orders/${encodeURIComponent(bookingKey)}`, { params: { phone: pickupPhone.trim() } })
              .then((response) => ({
                status: response.data.order.status,
                payment_plan: response.data.order.payment_plan,
                payment_status: response.data.order.payment_status,
                ready_at: response.data.order.ready_at,
                pickup_time: response.data.order.pickup_time,
                total_price: response.data.order.total,
                order_items: response.data.order.items,
                is_takeout: true
              }))
          });
        }

        const outcomes = await Promise.allSettled(lookups.map(({ request }) => request));
        await minimumLoad;
        const matches: StatusResult[] = [];
        let lookupFailed = false;
        outcomes.forEach((outcome) => {
          if (outcome.status === "fulfilled") {
            matches.push(outcome.value);
          } else if (!isNotFoundError(outcome.reason)) {
            lookupFailed = true;
          }
        });
        if (lookupFailed) {
          setMessage("Unable to check booking status. Please try again.");
          return;
        }
        if (matches.length > 1) {
          setMessage("More than one booking matches. Enter the full booking ID.");
          return;
        }
        if (matches.length === 1) {
          setResult(matches[0]);
          return;
        }
        setMessage(hasPhone
          ? "Booking not found."
          : "No table or catering booking matched. For pickup orders, enter the phone number used for pickup.");
        return;
      }

      if (isPickup) {
        const phone = pickupPhone.trim();
        const response = await api.get<{
          order: {
            status: string;
            payment_plan: "pay_now" | "pay_at_pickup";
            payment_status: string;
            ready_at: string | null;
            pickup_time?: string | null;
            total: number;
            items: NonNullable<StatusResult["order_items"]>;
          };
        }>(`/api/takeout/orders/${encodeURIComponent(bookingKey)}`, { params: { phone } });
        await minimumLoad;
        setResult({
          status: response.data.order.status,
          payment_plan: response.data.order.payment_plan,
          payment_status: response.data.order.payment_status,
          ready_at: response.data.order.ready_at,
          pickup_time: response.data.order.pickup_time,
          total_price: response.data.order.total,
          order_items: response.data.order.items,
          is_takeout: true
        });
        return;
      }
      const endpoint = isCatering
        ? `/api/catering/reservations/status/${encodeURIComponent(bookingKey)}`
        : `/api/reservations/status/${encodeURIComponent(bookingKey)}`;
      const response = await api.get<StatusResult>(endpoint);
      await minimumLoad;
      setResult(isCatering ? { ...response.data, is_catering: true } : response.data);
    } catch (error) {
      await minimumLoad;
      setMessage(isNotFoundError(error) ? "Booking not found." : "Unable to check booking status. Please try again.");
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    if (bookingId) {
      void checkStatus();
    }
  }, []);

  useEffect(() => {
    if (!isLoading) return;
    const timer = window.setInterval(() => setLoadingLine((line) => (line + 1) % 3), 650);
    return () => window.clearInterval(timer);
  }, [isLoading]);

  const statusTone = result
    ? ["rejected", "declined", "cancelled", "canceled", "expired", "no_show", "no-show"].includes(result.status)
      ? "red"
      : result.is_takeout
      ? result.status === "released" || result.status === "completed" || result.status === "ready"
        ? "green"
        : result.status === "pending_approval"
          ? "amber"
          : "green"
      : result.is_catering
        ? result.status === "pending_approval" ? "amber" : "green"
        : result.status === "confirmed" ? "green" : "amber"
    : "amber";

  const statusTitle = result
    ? result.is_takeout
      ? result.status === "released" || result.status === "completed"
        ? "Completed"
        : result.status === "ready"
          ? "Ready for pickup"
          : result.status === "pending_approval"
            ? "Waiting for approval"
            : result.status === "approved"
              ? "Approved"
              : result.status === "confirmed"
                ? "Confirmed"
                : "Status"
      : result.is_catering
        ? result.status === "pending_approval"
          ? result.review_status === "contacted" ? "Awaiting cash payment" : "Waiting for staff review"
          : result.status === "approved"
            ? "Approved"
            : result.status === "confirmed"
                ? "Booking confirmed"
                : ["in_progress", "preparing", "pending_final_payment"].includes(result.status)
                  ? "Event in progress"
                  : result.status === "completed"
                    ? "Event complete"
              : "Status"
        : result.status === "confirmed"
          ? "Table confirmed"
          : "Pending approval"
    : "Status";

  const statusMessage = result
    ? result.is_takeout
      ? result.status === "pending_approval"
        ? "We received your order. Staff will confirm it soon."
        : result.status === "ready" || result.status === "released" || result.status === "completed"
          ? "Your order is ready for pickup."
          : "Your order is being processed."
      : result.is_catering
        ? result.status === "pending_approval"
          ? result.review_status === "contacted"
            ? "Staff have reviewed your booking. Follow their instructions to arrange cash payment outside the system."
            : "We received your request. Staff will review it and contact you to arrange cash payment outside the system."
          : ["confirmed", "approved"].includes(result.status)
            ? "Your booking is confirmed. Staff will contact you about any remaining balance."
            : ["in_progress", "preparing", "pending_final_payment"].includes(result.status)
              ? "Your event is in progress. Any remaining balance must be paid before the event can be completed."
              : result.status === "completed"
                ? "Your event booking is complete."
                : "Your event request status is up to date."
        : result.status === "confirmed"
          ? "Your table is reserved."
          : "We received your request."
    : "";

  const progressSteps = result
    ? result.is_takeout
      ? ["Received", "Approved", "Ready", "Picked up"]
      : result.is_catering
        ? ["Request sent", "Staff review", "Cash payment", "Event day"]
        : ["Requested", "Confirmed", "Dined"]
    : [];

  const currentStepIndex = result
    ? result.is_takeout
      ? result.status === "pending_approval"
        ? 0
        : result.status === "approved"
          ? 1
          : result.status === "ready"
            ? 2
            : result.status === "released" || result.status === "completed"
              ? 3
              : 0
      : result.is_catering
        ? result.status === "pending_approval"
          ? result.review_status === "contacted" ? 2 : 1
          : result.status === "approved"
            ? 2
            : result.status === "confirmed"
              ? 2
              : ["in_progress", "preparing", "pending_final_payment", "completed"].includes(result.status)
                ? 3
              : 0
        : result.status === "confirmed"
          ? 1
          : 0
    : 0;

  type DetailPair = {
    label: string;
    value: string;
    fullWidth?: boolean;
    isTag?: boolean;
  };

  type PaymentRow = {
    label: string;
    value: string;
    strong?: boolean;
    red?: boolean;
  };

  const detailPairs: DetailPair[] = result
    ? result.is_takeout
      ? [
          { label: "Ordered items", value: result.order_items?.length ? `${result.order_items.length} item${result.order_items.length === 1 ? "" : "s"}` : "—" },
          { label: "Total to pay", value: result.total_price != null ? `₱${result.total_price.toFixed(2)}` : "—" },
          { label: "Payment", value: result.payment_status ? humanizeEnum(result.payment_status) : result.payment_plan ? humanizeEnum(result.payment_plan) : "Pay at pickup", isTag: Boolean(result.payment_status) || Boolean(result.payment_plan) }
        ]
      : result.is_catering
        ? [
            { label: "Event type", value: result.event_type ? formatCateringEventType(result.event_type, result.event_type_other) : "—" },
            { label: "Date & time", value: result.date && result.time ? `${formatManilaDate(result.date)} · ${formatTime12(result.time)}` : "—" },
            { label: "Payment plan", value: result.payment_plan_percent ? `Pay ${result.payment_plan_percent}%` : result.payment_plan === "full_payment" ? "Pay 100%" : result.payment_plan ? "Pay 50%" : "—" },
            { label: "Package", value: result.package_name ?? "—", fullWidth: true }
          ]
        : [
            { label: "Date", value: result.date ? formatManilaDate(result.date) : "—" },
            { label: "Time", value: result.time ? formatTime12(result.time) : "—" },
            { label: "Party size", value: result.party_size != null ? `${result.party_size} guest${result.party_size === 1 ? "" : "s"}` : "—" },
            { label: "Payment", value: result.payment_status ? humanizeEnum(result.payment_status) : result.payment_plan ? humanizeEnum(result.payment_plan) : "Pay at restaurant" }
          ]
    : [];

  const paymentRows: PaymentRow[] = result
    ? result.is_takeout
      ? [
          { label: "Item total", value: result.total_price != null ? `₱${result.total_price.toFixed(2)}` : "—" },
          { label: "Total to pay at pickup", value: result.total_price != null ? `₱${result.total_price.toFixed(2)}` : "—", strong: true }
        ]
      : result.is_catering
        ? [
            { label: "Total", value: result.total_price != null ? formatCurrency(result.total_price) : result.package_total != null ? formatCurrency(result.package_total) : "—" },
            { label: "Amount required to confirm", value: result.required_payment_amount != null ? formatCurrency(Number(result.required_payment_amount)) : "To be confirmed by staff" },
            { label: "Amount recorded", value: result.net_paid != null ? formatCurrency(Number(result.net_paid)) : formatCurrency(0) },
            { label: "Current balance", value: result.remaining_balance != null ? formatCurrency(Number(result.remaining_balance)) : "—", strong: true, red: true }
          ]
        : []
    : [];

  const venueDetails = result && result.is_catering
    ? [
        result.venue_type ? ["Venue address", result.venue_type] : null,
        result.total_price != null ? ["Approved total", formatCurrency(result.total_price)] : null,
        result.payment_plan ? ["Payment choice", result.payment_plan === "full_payment" ? "100% of package total" : "50% of package total"] : null,
        result.full_payment_paid !== undefined ? ["Full payment status", result.full_payment_paid ? "Paid" : "Not yet paid"] : null,
        result.package_name ? ["Package details", result.package_name] : null,
        ...formatCateringPackageSnapshots(result.package_snapshot).map((snapshot, index) => [`Package item ${index + 1}`, snapshot]),
        result.special_requests ? ["Special requests", result.special_requests] : null,
        result.rejected_reason ? ["Reason", result.rejected_reason] : null
      ].filter(Boolean) as Array<[string, string]>
    : [];

  const isPaid = result?.payment_status?.toLowerCase() === "paid";
  const pickupStages = [
    { label: "Received", icon: <ReceiptText aria-hidden="true" /> },
    { label: "Approved", icon: <Check aria-hidden="true" /> },
    { label: "Ready", icon: <ShoppingBag aria-hidden="true" /> },
    { label: "Picked up", icon: <Star aria-hidden="true" /> }
  ];
  const stageIndex = result?.status === "approved" ? 1 : result?.status === "ready" ? 2 : ["released", "completed"].includes(result?.status ?? "") ? 3 : 0;
  const terminalStatus = ["rejected", "declined", "cancelled", "canceled", "expired", "no_show", "no-show"].includes(result?.status ?? "");
  const loadingMessages = ["Finding your order…", "Checking with the kitchen…", "Rolling up your status…"];
  const compactBookingId = normalizeReferenceSearch(bookingId);
  const showPickupPhone = compactBookingId.startsWith("P")
    || compactBookingId.startsWith("KTO")
    || (!/^(?:C|R|CAT|KTN)/.test(compactBookingId) && /^[A-Z0-9]{4,}$/.test(compactBookingId));

  return (
    <main className="booking-status-page">
      <aside className="booking-status-sidebar">
        <button ref={homeButtonRef} type="button" aria-label="Back to Home" className={`booking-home-link${leaving ? " leave" : ""}`} onClick={goHome} disabled={leaving}>
          <ArrowLeft aria-hidden="true" stroke="currentColor" /><span>Home</span>
          {homeRipple && <i key={homeRipple.id} className="booking-home-ripple" style={{ left: homeRipple.left, top: homeRipple.top }} />}
        </button>
        <p className="booking-eyebrow">Check booking status</p>
        <form onSubmit={checkStatus} className="booking-search-form">
          <label htmlFor="booking-id" className="booking-field-label">Booking ID</label>
          <input id="booking-id" className="booking-id-input" value={bookingId} onChange={(event) => setBookingId(event.target.value)} placeholder="P-7K3QX9AB, C-7K3QX9AB, or R-7K3QX9AB" autoCapitalize="characters" />
          {showPickupPhone && (
            <>
              <label htmlFor="pickup-phone" className="booking-field-label">Phone used for pickup</label>
              <input
                id="pickup-phone"
                className="booking-id-input"
                type="tel"
                inputMode="numeric"
                autoComplete="tel"
                value={pickupPhone}
                onChange={(event) => setPickupPhone(event.target.value)}
              />
            </>
          )}
          <button className="booking-check-button" type="submit" disabled={isLoading}>
            {isLoading ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <Search aria-hidden="true" />}
            {isLoading ? "Checking status" : "Check status"}
          </button>
          {message && <p className="booking-inline-error" role="alert">{message}</p>}
        </form>
        <div className="booking-mobile-tips" aria-label="How it works">
          <div><b>1. Enter your booking ID.</b><span>KTN for tables, KTO for pickup.</span></div>
          <div><b>2. Watch it move.</b><span>Updates as staff act.</span></div>
          <div><b>3. Pick it up.</b><span>Pay at the counter.</span></div>
        </div>
        <div className="booking-sidebar-divider" />
        <section className="booking-how-it-works">
          <h1>Where’s your order?</h1>
          <p className="booking-how-label">How it works</p>
          <ol>
            <li><span>1</span><p><b>Enter your booking ID.</b><small>KTN for tables, KTO for pickup.</small></p></li>
            <li><span>2</span><p><b>Watch it move.</b><small>Updates as staff act.</small></p></li>
            <li><span>3</span><p><b>Pick it up.</b><small>Pay at the counter.</small></p></li>
          </ol>
        </section>
        <div className="booking-ready-note">We show “Ready for pickup” here the moment staff mark it ready.</div>
      </aside>

      <section className="booking-status-content" aria-live="polite">
        {isLoading ? (
          <div className="booking-loading-view"><div className="booking-loading-dots"><i/><i/><i/></div><h2 key={loadingLine}>{loadingMessages[loadingLine]}</h2></div>
        ) : result ? (
          <article className="booking-result-view">
            <header className="booking-result-order"><span>Order</span><b>{bookingId}</b><span className={`booking-live-pill booking-tone-${statusTone}`}><i/>Live</span></header>
            <div className={`booking-status-heading booking-tone-${statusTone}`}>
              <h2>{statusTitle === "Status" ? humanizeEnum(result.status) : statusTitle}</h2>
              <p>{statusMessage}</p>
            </div>
            {terminalStatus ? <div className="booking-terminal-banner"><XCircle aria-hidden="true"/><span>{result.rejected_reason || statusMessage || "This booking is no longer active."}</span></div> : result.is_takeout ? (
              <div className="booking-stepper booking-stepper-result" style={{"--booking-progress": `${(stageIndex / 3) * 100}%`} as CSSProperties}>
                <div className="booking-step-rail"><span /></div>
                {pickupStages.map((step, index) => <div key={step.label} className={`booking-step-node ${index < stageIndex ? "is-done" : index === stageIndex ? "is-current" : ""}`}><span className="booking-step-icon">{step.icon}</span><small>{step.label}</small></div>)}
              </div>
            ) : (
              <div className="booking-simple-progress"><div className="booking-simple-progress-icon">{statusIcon}</div><div><b>{progressSteps[currentStepIndex] || statusTitle}</b><span>{result.is_catering ? "Your event booking is moving through its review." : "Your table booking status is up to date."}</span></div></div>
            )}

            {result.is_takeout ? <div className="booking-info-tiles">
              <div className="booking-info-tile"><span>Ordered items</span><b>{result.order_items?.length ? `${result.order_items.length} item${result.order_items.length === 1 ? "" : "s"}` : "—"}</b></div>
              <div className="booking-info-tile"><span>Total</span><b>{result.total_price != null ? `₱${result.total_price.toFixed(2)}` : "—"}</b></div>
              <div className="booking-info-tile"><span>Payment</span><b>{isPaid ? "Paid" : "Unpaid"}</b><small>{isPaid ? "Settled at pickup" : "Pay at pickup"}</small></div>
            </div> : <div className="booking-info-tiles booking-info-tiles-general">{detailPairs.map((detail) => <div key={detail.label} className={`booking-info-tile ${detail.fullWidth ? "booking-tile-wide" : ""}`}><span>{detail.label}</span><b>{detail.value}</b></div>)}</div>}
            {paymentRows.length > 0 && <div className="booking-receipt-card">{paymentRows.map((row, index) => <div key={row.label} className={index === paymentRows.length - 1 ? "booking-receipt-total" : ""}><span>{row.label}</span><b>{row.value}</b></div>)}</div>}
            {result.is_catering && venueDetails.length > 0 && <details className="booking-more-details"><summary>Venue and more details</summary><div>{venueDetails.map(([label, value]) => <p key={label}><span>{label}</span><b>{value}</b></p>)}</div></details>}
            <Link className="booking-another-link" to="/reserve"><CalendarPlus aria-hidden="true"/>Make another reservation<ArrowRight aria-hidden="true"/></Link>
          </article>
        ) : (
          <article className="booking-idle-view">
            <p className="booking-idle-eyebrow">Your status</p>
            <h2>Four steps from kitchen to counter.</h2>
            <div className="booking-stepper booking-stepper-demo">
              <div className="booking-step-rail"><span /></div>
              {pickupStages.map((step, index) => <div key={step.label} className="booking-demo-node" style={{"--step-delay": `${index * 1.5}s`} as CSSProperties}><span className="booking-step-icon">{step.icon}</span><small>{step.label}</small></div>)}
            </div>
            <p className="booking-waiting-copy">Waiting for your booking ID <span className="booking-waiting-dots"><i/><i/><i/></span></p>
          </article>
        )}

      </section>
      {homeWipe && <div className="booking-home-wipe" style={{ left: homeWipe.left, top: homeWipe.top }} aria-hidden="true" />}
    </main>
  );
}
