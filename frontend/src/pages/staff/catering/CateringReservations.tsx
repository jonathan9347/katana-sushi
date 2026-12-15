
import { useMemo, useState } from "react";
import { CalendarDays, Sparkles } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../../lib/api";
import { formatManilaDate, formatTime12, manilaDateKey, todayManilaDateKey } from "../../../lib/dateTime";
import { MiniCalendar } from "../../../components/ui/MiniCalendar";
import { ReservationReceipt } from "../../../components/ui/ReservationReceipt";
import { BookingDetailsDrawer } from "../../../components/ui/BookingDetailsDrawer";
import { Button } from "../../../components/ui/button";
import { Dialog } from "../../../components/ui/dialog";
import { useToast } from "../../../hooks/useToast";
import { getApiErrorMessage } from "../../../lib/errors";
import { formatCateringEventType } from "../../../lib/reservationDetails";
import { formatCateringPackageSnapshots } from "../../../lib/cateringPackageSnapshot";
import { humanizeEnum, shortRef } from "../../../lib/display";
import { matchesReferenceSearch } from "../../../lib/referenceSearch";
import { renderCateringReceipt } from "../../../print/receiptTemplates";
import { printReceiptDocument } from "../../../pages/staff/pos/printLayout";
import { CateringManualPaymentDialog } from "./CateringManualPaymentDialog";

type PaymentHistoryItem = {
  id: string;
  payment_stage: string;
  method: string;
  amount: number;
  transaction_number?: string | null;
  recorded_by_id?: string | null;
  note?: string | null;
  reference_number?: string | null;
  cash_received?: number | null;
  change_due?: number | null;
  received_at?: string | null;
};

type RawCateringReservation = {
  id: string;
  reservation_id: string;
  customer_name: string;
  customer_phone?: string;
  customer_email?: string;
  confirmed_date: string;
  event_time?: string | null;
  package_total?: number;
  mobilization_fee?: number;
  total_price: number;
  payment_plan?: string;
  payment_plan_percent?: number | null;
  required_payment_amount?: number | null;
  required_amount?: number | null;
  amount_due_to_confirm?: number | null;
  net_paid?: number;
  recorded_amount?: number;
  downpayment_amount?: number;
  downpayment_status?: string;
  remaining_balance?: number;
  final_payment_status?: string;
  payment_status?: string;
  can_decline?: boolean;
  can_record_payment?: boolean;
  can_approve?: boolean;
  can_cancel?: boolean;
  can_start?: boolean;
  can_end?: boolean;
  payment_history?: PaymentHistoryItem[];
  status: string;
  headcount: number;
  inquiry?: {
    venue_type?: string | null;
    event_type?: string | null;
    event_type_other?: string | null;
    message?: string | null;
    status?: string;
  } | null;
  package?: {
    name?: string | null;
  } | null;
  package_snapshot?: unknown;
};

type CateringReservation = {
  id: string;
  type: "catering";
  reference: string;
  customer_name: string;
  phone?: string;
  email?: string;
  date: string;
  time?: string;
  event_time?: string | null;
  guests: number;
  package_total?: number;
  mobilization_fee?: number;
  total_price: number;
  status: string;
  payment_plan?: string;
  payment_plan_percent?: number | null;
  required_payment_amount?: number | null;
  required_amount?: number | null;
  amount_due_to_confirm?: number | null;
  net_paid?: number;
  recorded_amount?: number;
  downpayment_amount?: number;
  downpayment_status?: string;
  remaining_balance?: number;
  payment_status?: string;
  can_decline?: boolean;
  can_record_payment?: boolean;
  can_approve?: boolean;
  can_cancel?: boolean;
  can_start?: boolean;
  can_end?: boolean;
  payment_history?: PaymentHistoryItem[];
  special_requests?: string | null;
  event_type?: string | null;
  event_type_other?: string | null;
  package_name?: string | null;
  package_snapshot?: unknown;
  venue_type?: string | null;
  inquiry_status?: string | null;
};

type CateringPaymentAmounts = {
  recorded_amount?: number | null;
  net_paid?: number | null;
  downpayment_amount?: number | null;
  downpayment_status?: string | null;
};

function recordedPaymentAmount(reservation: CateringPaymentAmounts) {
  const recorded = reservation.recorded_amount ?? reservation.net_paid;
  if (recorded != null) return Math.max(0, Number(recorded) || 0);
  return reservation.downpayment_status?.toLowerCase() === "paid"
    ? Math.max(0, Number(reservation.downpayment_amount) || 0)
    : 0;
}

function hasRecordedPayment(reservation: CateringReservation) {
  return recordedPaymentAmount(reservation) > 0 ||
    (reservation.payment_history ?? []).some((payment) =>
      Number(payment.amount) > 0 &&
      !["refund", "refund_downpayment", "cancellation"].includes(payment.payment_stage.toLowerCase())
    );
}

function badgeClass(status: string) {
  switch (status) {
    case "confirmed":
    case "in_progress":
      return "bg-emerald-50 text-emerald-700";
    case "pending_approval":
      return "bg-amber-50 text-amber-700";
    case "pending_final_payment":
      return "bg-amber-100 text-amber-800";
    case "completed":
      return "bg-slate-100 text-slate-700";
    case "rejected":
    case "cancelled":
      return "bg-red-50 text-red-700";
    default:
      return "bg-slate-100 text-slate-700";
  }
}

function statusLabel(status: string) {
  return humanizeEnum(status);
}

function formatMoney(value: number) {
  return new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" }).format(value);
}

function paymentPlanLabel(reservation: CateringReservation) {
  const percent = reservation.payment_plan_percent ??
    (reservation.payment_plan === "full_payment" ? 100 : reservation.payment_plan === "downpayment" ? 50 : null);
  return percent ? `Pay ${percent}%` : "Legacy plan";
}

function today() {
  return todayManilaDateKey();
}

function isActive(status: string) {
  return ["pending", "pending_approval", "confirmed", "approved", "in_progress", "preparing", "pending_final_payment"].includes(status);
}

export default function CateringReservations() {
  const [selectedDate, setSelectedDate] = useState("");
  const [cursor, setCursor] = useState(() => new Date(`${today()}T00:00:00+08:00`));
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState("open");
  const [search, setSearch] = useState("");
  const [activeReservation, setActiveReservation] = useState<CateringReservation | null>(null);
  const [isPrintingReceipt, setIsPrintingReceipt] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [paymentTarget, setPaymentTarget] = useState<CateringReservation | null>(null);
  const [paymentPrefillAmount, setPaymentPrefillAmount] = useState<number | undefined>();
  const [declineTarget, setDeclineTarget] = useState<CateringReservation | null>(null);
  const [declineReason, setDeclineReason] = useState("Declined by staff.");
  const [cancelTarget, setCancelTarget] = useState<CateringReservation | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [completionTarget, setCompletionTarget] = useState<CateringReservation | null>(null);
  const [actionLoading, setActionLoading] = useState<Record<string, boolean>>({});
  const { toast } = useToast();

  const query = useQuery<RawCateringReservation[]>({
    queryKey: ["staff-catering-reservations"],
    queryFn: async () => {
      const response = await api.get<{ reservations: RawCateringReservation[] }>("/api/staff/catering/reservations");
      return response.data.reservations;
    }
  });

  const toCateringReservation = (reservation: RawCateringReservation): CateringReservation => ({
      id: reservation.id,
      type: "catering" as const,
      reference: reservation.reservation_id,
      customer_name: reservation.customer_name,
      phone: reservation.customer_phone,
      email: reservation.customer_email,
      date: reservation.confirmed_date,
      time: reservation.event_time ?? undefined,
      event_time: reservation.event_time,
      guests: reservation.headcount,
      package_total: reservation.package_total,
      mobilization_fee: reservation.mobilization_fee,
      total_price: reservation.total_price,
      status: reservation.status,
      payment_plan: reservation.payment_plan,
      payment_plan_percent: reservation.payment_plan_percent,
      required_payment_amount: reservation.required_payment_amount,
      required_amount: reservation.required_amount ?? reservation.required_payment_amount,
      amount_due_to_confirm: reservation.amount_due_to_confirm,
      net_paid: reservation.net_paid,
      recorded_amount: recordedPaymentAmount(reservation),
      downpayment_amount: reservation.downpayment_amount,
      downpayment_status: reservation.downpayment_status,
      remaining_balance: reservation.remaining_balance,
      can_decline: reservation.can_decline,
      can_record_payment: reservation.can_record_payment,
      can_approve: reservation.can_approve,
      can_cancel: reservation.can_cancel,
      can_start: reservation.can_start,
      can_end: reservation.can_end,
      payment_status: reservation.payment_status ?? reservation.final_payment_status,
      payment_history: reservation.payment_history ?? [],
      special_requests: reservation.inquiry?.message ?? null,
      event_type: reservation.inquiry?.event_type ?? null,
      event_type_other: reservation.inquiry?.event_type_other ?? null,
      package_name: reservation.package?.name ?? null,
      package_snapshot: reservation.package_snapshot,
      venue_type: reservation.inquiry?.venue_type ?? null,
      inquiry_status: reservation.inquiry?.status ?? null
    });

  const reservations = useMemo(() => {
    return (query.data ?? []).map(toCateringReservation);
  }, [query.data]);

  const activeReservations = useMemo(
    () => reservations.filter((reservation) => isActive(reservation.status)),
    [reservations]
  );

  const eventsByDate = useMemo(() => {
    const map = new Map<string, number>();
    activeReservations.forEach((reservation) => {
      const key = manilaDateKey(reservation.date);
      map.set(key, (map.get(key) ?? 0) + 1);
    });
    return map;
  }, [activeReservations]);

  const selectedReservations = useMemo(() => {
    return reservations
      .filter((reservation) => !selectedDate || manilaDateKey(reservation.date) === selectedDate)
      .filter((reservation) => {
        if (statusFilter === "open") return isActive(reservation.status);
        if (statusFilter === "needs_action") return reservation.status === "pending_approval";
        if (statusFilter === "active") return ["confirmed", "in_progress", "pending_final_payment", "preparing"].includes(reservation.status);
        if (statusFilter === "completed") return reservation.status === "completed";
        return true;
      })
      .filter((reservation) => {
        const query = search.trim();
        if (!query) return true;
        if (reservation.customer_name.toLocaleLowerCase().includes(query.toLocaleLowerCase())) return true;
        return matchesReferenceSearch([
          reservation.reference,
          ...(reservation.payment_history ?? []).map((payment) => payment.transaction_number)
        ], query);
      })
      .sort((a, b) =>
        manilaDateKey(a.date).localeCompare(manilaDateKey(b.date)) ||
        (a.time ?? "").localeCompare(b.time ?? "") ||
        a.reference.localeCompare(b.reference)
      );
  }, [reservations, selectedDate, statusFilter, search]);

  const pendingCount = reservations.filter((reservation) => reservation.status === "pending_approval").length;
  const activeCount = activeReservations.length;
  const balanceWatch = activeReservations.filter((reservation) =>
    ["Balance due", "Balance overdue", "Partial"].includes(reservation.payment_status ?? "") &&
    Number(reservation.remaining_balance ?? 0) > 0
  );
  function hasOpenPayment(reservation: CateringReservation) {
    const recorded = recordedPaymentAmount(reservation);
    const balance = reservation.remaining_balance == null
      ? Number(reservation.total_price ?? reservation.package_total ?? 0) - recorded
      : Number(reservation.remaining_balance);
    return balance > 0;
  }

  function canRecordPayment(reservation: CateringReservation) {
    return reservation.can_record_payment ?? (
      hasOpenPayment(reservation) &&
      ["pending", "pending_approval", "confirmed", "approved", "in_progress", "preparing", "pending_final_payment"].includes(reservation.status)
    );
  }

  function canDeclineRequest(reservation: CateringReservation) {
    return ["pending", "pending_approval"].includes(reservation.status.trim().toLowerCase()) &&
      !hasRecordedPayment(reservation);
  }

  function canApproveRequest(reservation: CateringReservation) {
    const recorded = recordedPaymentAmount(reservation);
    const required = reservation.required_amount ?? reservation.required_payment_amount;
    return reservation.can_approve ?? (
      ["pending", "pending_approval"].includes(reservation.status) &&
      required != null &&
      recorded >= Number(required)
    );
  }

  function shiftMonth(delta: number) {
    setCursor((current) => new Date(current.getFullYear(), current.getMonth() + delta, 1));
  }

  function closeReservationPanels() {
    setDrawerOpen(false);
    setPaymentTarget(null);
    setPaymentPrefillAmount(undefined);
    setCancelTarget(null);
    setCompletionTarget(null);
    setActiveReservation(null);
  }

  const handleDrawerClose = () => {
    closeReservationPanels();
  };

  async function handleApprove(reservation: CateringReservation) {
    if (actionLoading[reservation.id]) return;
    setActionLoading((current) => ({ ...current, [reservation.id]: true }));
    try {
      await api.put(`/api/staff/catering/reservations/${reservation.id}/approve`);
      const refreshed = await query.refetch();
      const updated = refreshed.data?.find((item) => item.id === reservation.id);
      if (updated && activeReservation?.id === reservation.id) {
        setActiveReservation(toCateringReservation(updated));
      }
      toast("Catering request approved.");
    } catch (error) {
      toast(getApiErrorMessage(error, "Unable to approve the catering reservation."));
    } finally {
      setActionLoading((current) => ({ ...current, [reservation.id]: false }));
    }
  }

  async function handleDecline(reservation: CateringReservation) {
    const reason = declineReason.trim() || "Declined by staff.";
    setActionLoading((current) => ({ ...current, [reservation.id]: true }));
    try {
      await api.put(`/api/staff/catering/reservations/${reservation.id}/decline`, { reason });
      await query.refetch();
      setDeclineTarget(null);
      closeReservationPanels();
      if (recordedPaymentAmount(reservation) > 0) {
        toast("Request declined. Any refund must be handled manually.");
      } else {
        toast("Catering request declined successfully.");
      }
    } catch (error) {
      toast(getApiErrorMessage(error, "Unable to decline the catering request."));
    } finally {
      setActionLoading((current) => ({ ...current, [reservation.id]: false }));
    }
  }

  async function handleNoShow(reservation: CateringReservation) {
    const reason = window.prompt("Enter the reason for marking this catering booking as a no-show.");
    if (!reason?.trim()) return;
    setActionLoading((current) => ({ ...current, [reservation.id]: true }));
    try {
      await api.put(`/api/staff/catering/reservations/${reservation.id}/no-show`, { reason: reason.trim() });
      console.log("SUCCESS TRIGGERED", { action: "no-show", reservationId: reservation.id });
      await query.refetch();
      console.log("CLOSING DRAWER", { action: "no-show", reservationId: reservation.id });
      closeReservationPanels();
      toast("Catering booking marked as no-show.");
    } catch (error) {
      toast(getApiErrorMessage(error, "Unable to mark the catering reservation as a no-show."));
    } finally {
      setActionLoading((current) => ({ ...current, [reservation.id]: false }));
    }
  }

  async function handleStart(reservation: CateringReservation) {
    setActionLoading((current) => ({ ...current, [reservation.id]: true }));
    try {
      await api.put(`/api/staff/catering/reservations/${reservation.id}/start-event`);
      console.log("SUCCESS TRIGGERED", { action: "start-event", reservationId: reservation.id });
      await query.refetch();
      console.log("CLOSING DRAWER", { action: "start-event", reservationId: reservation.id });
      closeReservationPanels();
      toast("Catering event started successfully.");
    } catch (error) {
      toast(getApiErrorMessage(error, "Unable to start catering preparation."));
    } finally {
      setActionLoading((current) => ({ ...current, [reservation.id]: false }));
    }
  }

  async function handleCancel(reservation: CateringReservation) {
    setActionLoading((current) => ({ ...current, [reservation.id]: true }));
    try {
      await api.put(`/api/staff/catering/reservations/${reservation.id}/cancel`, {
        reason: cancelReason || "Cancelled from the dashboard."
      });
      console.log("SUCCESS TRIGGERED", { action: "cancel", reservationId: reservation.id });
      setCancelReason("");
      await query.refetch();
      console.log("CLOSING DRAWER", { action: "cancel", reservationId: reservation.id });
      closeReservationPanels();
      toast("Catering reservation cancelled.");
    } catch (error) {
      toast(getApiErrorMessage(error, "Unable to cancel the catering reservation."));
    } finally {
      setActionLoading((current) => ({ ...current, [reservation.id]: false }));
    }
  }

  function handleComplete(reservation: CateringReservation) {
    setCompletionTarget(reservation);
  }

  function openPaymentDialog(reservation: CateringReservation, prefillAmount?: number) {
    setPaymentPrefillAmount(prefillAmount);
    setPaymentTarget(reservation);
  }

  async function handlePaymentRecorded() {
    const result = await query.refetch();
    if (result.isError) throw result.error;
    const updatedRaw = result.data?.find((reservation) => reservation.id === paymentTarget?.id);
    if (!updatedRaw) throw new Error("The updated booking could not be found after recording payment.");
    setActiveReservation(toCateringReservation(updatedRaw));
  }

  async function confirmComplete() {
    if (!completionTarget) {
      return;
    }

    const reservation = completionTarget;
    setActionLoading((current) => ({ ...current, [reservation.id]: true }));
    try {
      const response = await api.put<{ reservation?: { status?: string } }>(
        `/api/staff/catering/reservations/${reservation.id}/complete`,
        undefined,
        { timeout: 30_000 }
      );
      if (response.data.reservation?.status !== "completed") {
        throw new Error("The server did not mark this event as completed.");
      }
      console.log("SUCCESS TRIGGERED", { action: "complete", reservationId: reservation.id });
      await query.refetch();
      console.log("CLOSING DRAWER", { action: "complete", reservationId: reservation.id });
      closeReservationPanels();
      toast("Catering event marked as completed.");
    } catch (error) {
      toast(getApiErrorMessage(error, "Unable to complete the catering event."));
    } finally {
      setActionLoading((current) => ({ ...current, [reservation.id]: false }));
      setCompletionTarget(null);
    }
  }

  function handlePrintReceipt() {
    if (!activeReservation) return;

    const history = (activeReservation.payment_history ?? []).filter((payment) =>
      !["refund", "refund_downpayment", "cancellation"].includes(payment.payment_stage.toLowerCase())
    );
    const totalPaid = history.length > 0
      ? Math.max(history.reduce((sum, payment) =>
          sum + (payment.payment_stage.toLowerCase() === "forfeited_fee" ? 0 : Number(payment.amount ?? 0)), 0), 0)
      : recordedPaymentAmount(activeReservation);
    const total = Number(activeReservation.total_price ?? activeReservation.package_total ?? 0);
    const remainingBalance = Number(activeReservation.remaining_balance ?? Math.max(total - totalPaid, 0));
    const started = printReceiptDocument({
      key: `catering:${activeReservation.reference}`,
      title: `Catering receipt ${activeReservation.reference}`,
      content: renderCateringReceipt(activeReservation, {
        totalPaid,
        remainingBalance,
        total
      }),
      onAfterPrint: () => setIsPrintingReceipt(false),
      onError: (error) => {
        console.error("Catering receipt printing failed", error);
        setIsPrintingReceipt(false);
        toast("The catering receipt could not be prepared for printing.");
      }
    });

    if (started) setIsPrintingReceipt(true);
    else toast("This catering receipt is already being printed.");
  }

  const modalActions: Array<{
    label: string;
    onClick: () => void;
    variant?: "default" | "outline" | "ghost" | "danger";
    disabled?: boolean;
  }> = activeReservation
    ? [
        ...(["pending", "pending_approval"].includes(activeReservation.status)
          ? [
              ...(canDeclineRequest(activeReservation) ? [{
                label: "Decline request",
                onClick: () => {
                  setDeclineReason("Declined by staff.");
                  setDeclineTarget(activeReservation);
                },
                variant: "outline" as const,
                disabled: actionLoading[activeReservation.id]
              }] : []),
              ...(canApproveRequest(activeReservation) ? [{
                label: "Approve request",
                onClick: () => void handleApprove(activeReservation),
                variant: "default" as const,
                disabled: actionLoading[activeReservation.id]
              }] : []),
              ...(canRecordPayment(activeReservation) ? [{
                label: "Record payment",
                onClick: () => openPaymentDialog(activeReservation),
                variant: "outline" as const,
                disabled: actionLoading[activeReservation.id]
              }] : [])
            ]
          : []),
        ...(hasOpenPayment(activeReservation) && !["pending", "pending_approval"].includes(activeReservation.status) && ["confirmed", "approved", "in_progress", "preparing", "pending_final_payment"].includes(activeReservation.status)
          ? [{
              label: "Record payment",
              onClick: () => {
                openPaymentDialog(activeReservation);
              },
              variant: "outline" as const,
              disabled: actionLoading[activeReservation.id] || !canRecordPayment(activeReservation)
            }]
          : []),
        ...(["confirmed", "approved"].includes(activeReservation.status)
          ? [{
              label: "Start event",
              onClick: () => void handleStart(activeReservation),
              variant: "outline" as const,
              disabled: actionLoading[activeReservation.id] || activeReservation.can_start === false
            }]
          : []),
        ...(["in_progress", "preparing", "pending_final_payment"].includes(activeReservation.status)
          ? [{
              label: "End event",
              onClick: () => void handleComplete(activeReservation),
              variant: "danger" as const,
              disabled: actionLoading[activeReservation.id] ||
                activeReservation.can_end === false
            }]
          : []),
        ...(["confirmed", "approved"].includes(activeReservation.status)
          ? [
              {
                label: "Cancel event",
                onClick: () => {
                  setCancelTarget(activeReservation);
                  setCancelReason("Cancelled from the dashboard.");
                },
                variant: "danger" as const,
                disabled: actionLoading[activeReservation.id]
              }
            ]
          : [])
      ]
    : [];

  return (
    <main className="min-h-screen bg-[#f4f4f8] p-4 lg:p-6">
      <section className="w-full overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-4 border-b border-slate-200 px-6 py-6 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-red-700">Catering management</p>
            <h1 className="mt-2 text-3xl font-black tracking-tight text-slate-950">Catering operations</h1>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500">Open events</p>
              <p className="mt-2 text-3xl font-black text-slate-950">{activeCount}</p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500">Pending approvals</p>
              <p className="mt-2 text-3xl font-black text-amber-700">{pendingCount}</p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500">Bookings shown</p>
              <p className="mt-2 text-3xl font-black text-slate-950">{reservations.length}</p>
            </div>
          </div>
        </div>

        <div className="grid gap-5 p-4 sm:p-5">
          <div className="space-y-6">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-5">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-xs uppercase tracking-wide text-slate-500">Bookings</p>
                  <p className="mt-2 text-lg font-black text-slate-950">{selectedReservations.length} event{selectedReservations.length === 1 ? "" : "s"}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-2 text-xs font-semibold uppercase text-slate-600 shadow-sm">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-red-600" aria-hidden="true" />
                    <Sparkles className="h-4 w-4 text-red-700" /> Live status
                  </span>
                  <Button variant="outline" size="sm" onClick={() => setCalendarOpen(true)}>
                    <CalendarDays className="mr-2 h-4 w-4" /> Event calendar
                  </Button>
                  {selectedDate && (
                    <Button variant="ghost" size="sm" onClick={() => setSelectedDate("")}>
                      Clear date filter
                    </Button>
                  )}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap gap-2" aria-label="Catering booking filters">
                {[
                  ["open", "Open"],
                  ["needs_action", "Needs approval"],
                  ["active", "Active"],
                  ["completed", "Completed"],
                  ["all", "All"]
                ].map(([value, label]) => (
                  <Button
                    key={value}
                    size="sm"
                    variant={statusFilter === value ? "default" : "outline"}
                    aria-pressed={statusFilter === value}
                    onClick={() => setStatusFilter(value)}
                  >
                    {label}
                  </Button>
                ))}
                <span className="self-center text-sm text-slate-600">
                  {selectedDate ? formatManilaDate(selectedDate) : "All event dates"}
                </span>
                <input
                  type="search"
                  aria-label="Search catering bookings"
                  className="h-10 min-w-56 flex-1 rounded-md border border-slate-300 bg-white px-3 text-sm"
                  placeholder="Search customer, booking ID, or Txn ID"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>

              <div className="mt-5 grid gap-4">
                {query.isLoading ? (
                  <div className="grid gap-3" role="status">
                    {[1, 2, 3].map((item) => <div key={item} className="h-28 animate-pulse rounded-lg border border-slate-200 bg-white" />)}
                  </div>
                ) : query.isError ? (
                  <div className="rounded-lg border border-red-200 bg-red-50 p-6 text-sm text-red-800" role="alert">
                    <p>Unable to load catering bookings.</p>
                    <Button className="mt-3" size="sm" variant="outline" onClick={() => void query.refetch()}>Retry</Button>
                  </div>
                ) : selectedReservations.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-200 bg-white p-6 text-sm text-slate-600">No catering bookings match these filters.</div>
                ) : (
                  selectedReservations.map((reservation, index) => (
                    <div key={reservation.id} className="contents">
                    {(index === 0 || manilaDateKey(selectedReservations[index - 1].date) !== manilaDateKey(reservation.date)) && (
                      <div className="flex items-center gap-3 pt-2 text-sm font-black uppercase tracking-wide text-slate-600">
                        <span>{formatManilaDate(reservation.date, { weekday: "long", month: "short", day: "numeric" })}</span>
                        <span className="h-px flex-1 bg-slate-200" />
                      </div>
                    )}
                    <article key={reservation.id} role="button" aria-label={`${shortRef(reservation.reference)} ${reservation.customer_name}`} tabIndex={0} onClick={() => { setActiveReservation(reservation); setDrawerOpen(true); }} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setActiveReservation(reservation); setDrawerOpen(true); } }} className="relative overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600">
                      <div className="absolute inset-y-0 left-0 w-2 bg-red-600" />
                      <div className="grid gap-4 p-5 sm:grid-cols-[minmax(0,1fr)_auto]">
                        <div className="space-y-2 pl-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold uppercase tracking-wide text-slate-500" title={reservation.reference}>{shortRef(reservation.reference)}</span>
                            <span className={`rounded-full px-2 py-1 text-xs font-black uppercase ${badgeClass(reservation.status)}`}>
                              {statusLabel(reservation.status)}
                            </span>
                          </div>
                          <p className="text-base font-black text-slate-950">{reservation.customer_name}</p>
                          <p className="text-sm text-slate-600">{reservation.package_name ?? "Catering"} · {reservation.venue_type ?? "Venue address TBD"}</p>
                          <div className="flex flex-wrap gap-2 text-xs font-semibold text-slate-600">
                            <span className="rounded-full bg-slate-100 px-2 py-1">{reservation.guests} guests</span>
                            <span className="rounded-full bg-slate-100 px-2 py-1">{reservation.package_name ?? "Catering package"}</span>
                            <span className="rounded-full bg-slate-100 px-2 py-1">{reservation.venue_type ?? "Venue TBD"}</span>
                            {reservation.event_type && <span className="rounded-full bg-slate-100 px-2 py-1">{formatCateringEventType(reservation.event_type, reservation.event_type_other)}</span>}
                          </div>
                          <div className="pt-1">
                            <div className="mb-2 grid gap-1 text-[11px] font-semibold text-slate-600 sm:grid-cols-2">
                              <span>{paymentPlanLabel(reservation)} · Total {formatMoney(Number(reservation.total_price ?? 0))}</span>
                              <span>Required {(reservation.required_amount ?? reservation.required_payment_amount) == null ? "Unavailable for legacy plan" : formatMoney(Number(reservation.required_amount ?? reservation.required_payment_amount))}</span>
                              <span>Recorded {formatMoney(recordedPaymentAmount(reservation))}</span>
                              <span>Balance {formatMoney(Number(reservation.remaining_balance ?? 0))}</span>
                            </div>
                            <div className="h-2 overflow-hidden rounded-full bg-slate-200">
                              <div className="h-full rounded-full bg-red-700 transition-all" style={{ width: `${Math.min(100, Math.max(0, ((reservation.total_price - Number(reservation.remaining_balance ?? reservation.total_price)) / Math.max(reservation.total_price, 1)) * 100))}%` }} />
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-col gap-2 text-right sm:text-left">
                          <Button variant="outline" size="sm" onClick={(event) => { event.stopPropagation(); setActiveReservation(reservation); setDrawerOpen(true); }}>
                            View details
                          </Button>
                          {["pending", "pending_approval"].includes(reservation.status) ? (
                            <>
                              {canDeclineRequest(reservation) ? (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    setDeclineReason("Declined by staff.");
                                    setDeclineTarget(reservation);
                                  }}
                                  disabled={actionLoading[reservation.id]}
                                >
                                  Decline request
                                </Button>
                              ) : null}
                              {canApproveRequest(reservation) ? (
                                <Button
                                  size="sm"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    void handleApprove(reservation);
                                  }}
                                  disabled={actionLoading[reservation.id]}
                                >
                                  {actionLoading[reservation.id] ? "Approving..." : "Approve request"}
                                </Button>
                              ) : null}
                              {canRecordPayment(reservation) ? (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    openPaymentDialog(reservation);
                                  }}
                                  disabled={actionLoading[reservation.id]}
                                >
                                  Record payment
                                </Button>
                              ) : null}
                            </>
                          ) : null}
                          {reservation.status === "confirmed" ? (
                            <>
                              <Button size="sm" onClick={(event) => { event.stopPropagation(); void handleStart(reservation); }} disabled={actionLoading[reservation.id]}>
                                {actionLoading[reservation.id] ? "Processing..." : "Start event"}
                              </Button>
                              {hasOpenPayment(reservation) && (
                                <Button size="sm" variant="outline" onClick={(event) => { event.stopPropagation(); openPaymentDialog(reservation); }}>
                                  Record payment
                                </Button>
                              )}
                            </>
                          ) : null}
                          {reservation.status === "approved" ? (
                            <>
                              <Button size="sm" onClick={(event) => { event.stopPropagation(); void handleStart(reservation); }} disabled={actionLoading[reservation.id]}>Start event</Button>
                              {hasOpenPayment(reservation) && <Button size="sm" variant="outline" onClick={(event) => { event.stopPropagation(); openPaymentDialog(reservation); }}>Record payment</Button>}
                            </>
                          ) : null}
                          {reservation.status === "in_progress" ? (
                          <>
                            {hasOpenPayment(reservation) && (
                              <Button size="sm" variant="outline" onClick={(event) => { event.stopPropagation(); openPaymentDialog(reservation); }}>
                                Record payment
                              </Button>
                            )}
                            <Button variant="danger" size="sm" onClick={(event) => { event.stopPropagation(); void handleComplete(reservation); }} disabled={actionLoading[reservation.id]}>
                              {actionLoading[reservation.id] ? "Processing..." : "End event"}
                            </Button>
                          </>
                          ) : null}
                          {["preparing", "pending_final_payment"].includes(reservation.status) ? (
                            <>
                              {hasOpenPayment(reservation) && <Button size="sm" variant="outline" onClick={(event) => { event.stopPropagation(); openPaymentDialog(reservation); }}>Record payment</Button>}
                              <Button variant="danger" size="sm" onClick={(event) => { event.stopPropagation(); void handleComplete(reservation); }} disabled={actionLoading[reservation.id]}>End event</Button>
                            </>
                          ) : null}
                        </div>
                      </div>
                    </article>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="grid gap-4">
              <div className={`rounded-lg border p-5 ${balanceWatch.some((reservation) => reservation.payment_status === "Balance overdue") ? "border-amber-300 bg-amber-50/60" : "border-slate-200 bg-white"}`}>
                <p className="text-xs uppercase tracking-wide text-slate-500">Balance watch</p>
                <p className="mt-2 text-sm text-slate-700">{balanceWatch.filter((reservation) => reservation.payment_status === "Balance overdue").length} overdue · {balanceWatch.filter((reservation) => reservation.payment_status !== "Balance overdue").length} due.</p>
                {balanceWatch.length > 0 ? (
                  <ul className="mt-3 grid gap-2">
                    {balanceWatch.slice(0, 5).map((reservation) => (
                      <li key={reservation.id}>
                        <button
                          type="button"
                          className="flex w-full items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2 text-left text-sm hover:bg-slate-50"
                          onClick={() => setActiveReservation(reservation)}
                        >
                          <span className="min-w-0 truncate font-semibold text-slate-800" title={reservation.reference}>{shortRef(reservation.reference)} · {reservation.customer_name}</span>
                          <span className={`shrink-0 font-bold ${reservation.payment_status === "Balance overdue" ? "text-red-700" : "text-amber-700"}`}>
                            {humanizeEnum(reservation.payment_status)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-5">
                <p className="text-xs uppercase tracking-wide text-slate-500">Workflow tip</p>
                <p className="mt-2 text-sm text-slate-700">Use the booking list for daily work. Each booking has one next-step action; the calendar is a read-only date filter.</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <Dialog open={calendarOpen} title="Catering event calendar" onClose={() => setCalendarOpen(false)} panelClassName="max-w-4xl">
        <p className="mb-3 text-sm text-slate-600">Calendar is view-only. Selecting a date filters the booking list.</p>
        <MiniCalendar
          month={cursor}
          selectedDate={selectedDate}
          eventsByDate={eventsByDate}
          onPreviousMonth={() => shiftMonth(-1)}
          onNextMonth={() => shiftMonth(1)}
          onSelectDate={(date) => {
            setSelectedDate(date);
            setCalendarOpen(false);
          }}
        />
      </Dialog>

      <CateringManualPaymentDialog
        open={Boolean(paymentTarget)}
        reservation={paymentTarget}
        prefillAmount={paymentPrefillAmount}
        onClose={() => {
          setPaymentTarget(null);
          setPaymentPrefillAmount(undefined);
        }}
        onPaymentRecorded={handlePaymentRecorded}
      />
      <BookingDetailsDrawer
        open={drawerOpen && Boolean(activeReservation)}
        title={activeReservation ? shortRef(activeReservation.reference) : "Catering booking"}
        typeLabel="CATERING BOOKING"
        customerName={activeReservation?.customer_name ?? ""}
        status={activeReservation?.status ?? ""}
        onClose={handleDrawerClose}
        actions={modalActions.map((action) => (
          <Button key={action.label} type="button" variant={action.variant ?? "default"} disabled={action.disabled} onClick={() => {
            action.onClick();
          }}>
            {action.label}
          </Button>
        )).concat(
          <Button key="print-receipt" type="button" variant="outline" onClick={handlePrintReceipt} disabled={isPrintingReceipt}>
            {isPrintingReceipt ? "Preparing receipt..." : "Print Receipt"}
          </Button>
        )}
        helperText={activeReservation ? (
          ["in_progress", "preparing", "pending_final_payment"].includes(activeReservation.status) &&
          hasOpenPayment(activeReservation)
            ? `Balance of ${formatMoney(Number(activeReservation.remaining_balance ?? 0))} must be paid before ending the event.`
            : ["confirmed", "approved"].includes(activeReservation.status)
              ? "The booking is confirmed. The event can start now; record any remaining balance before ending it."
              : undefined
        ) : undefined}
        body={activeReservation ? (
          <div className="grid gap-4">
            <section className="grid gap-2 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
              <h3 className="font-bold text-slate-900">Payment summary</h3>
              <p>Plan: <strong>{paymentPlanLabel(activeReservation)}</strong></p>
              <p>Total: <strong>{formatMoney(Number(activeReservation.total_price ?? 0))}</strong></p>
              <p>Required: <strong>{(activeReservation.required_amount ?? activeReservation.required_payment_amount) == null ? "Unavailable for legacy plan" : formatMoney(Number(activeReservation.required_amount ?? activeReservation.required_payment_amount))}</strong></p>
              <p>Recorded: <strong>{formatMoney(recordedPaymentAmount(activeReservation))}</strong></p>
              <p>Balance: <strong>{formatMoney(Number(activeReservation.remaining_balance ?? 0))}</strong></p>
              {["pending", "pending_approval"].includes(activeReservation.status) && (
                <p className="font-semibold text-amber-800" role="status">
                  Staff approval is still required after the payment-plan amount is reached.
                </p>
              )}
            </section>
            <ReservationReceipt
              reservation={activeReservation}
              showPrintButton={false}
            />
          </div>
        ) : null}
      />

      <Dialog open={Boolean(cancelTarget)} title="Cancel catering reservation" onClose={() => setCancelTarget(null)} panelClassName="max-w-xl">
        {cancelTarget ? (
          <div className="grid gap-4">
            <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              {["in_progress", "preparing", "pending_final_payment"].includes(cancelTarget.status)
                ? "Preparation has started. All remaining locked ingredients will be recorded as Waste."
                : "Preparation has not started. Locked ingredients will be released back to available stock."}
            </p>
            <label className="grid gap-1 text-sm font-semibold text-slate-700">
              Cancellation reason
              <textarea required className="min-h-24 rounded-md border border-slate-300 px-3 py-2 text-sm" value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} />
            </label>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setCancelTarget(null)}>
                Close
              </Button>
              <Button variant="danger" onClick={() => void handleCancel(cancelTarget)} disabled={actionLoading[cancelTarget.id] || !cancelReason.trim()}>
                {actionLoading[cancelTarget.id] ? "Cancelling..." : "Confirm cancellation"}
              </Button>
            </div>
          </div>
        ) : null}
      </Dialog>

      <Dialog
        open={Boolean(declineTarget)}
        title="Decline catering request"
        onClose={() => {
          if (!declineTarget || !actionLoading[declineTarget.id]) setDeclineTarget(null);
        }}
        panelClassName="max-w-xl"
      >
        {declineTarget ? (
          <div className="grid gap-4">
            <p className="text-sm text-slate-700">
              Decline {declineTarget.reference} for {declineTarget.customer_name}? This cannot be undone.
            </p>
            <label className="grid gap-1 text-sm font-semibold text-slate-700">
              Reason
              <textarea
                className="min-h-20 rounded-md border border-slate-300 px-3 py-2 text-sm"
                value={declineReason}
                onChange={(event) => setDeclineReason(event.target.value)}
                maxLength={500}
              />
            </label>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setDeclineTarget(null)} disabled={actionLoading[declineTarget.id]}>
                Keep request
              </Button>
              <Button
                variant="danger"
                onClick={() => void handleDecline(declineTarget)}
                disabled={actionLoading[declineTarget.id]}
              >
                {actionLoading[declineTarget.id] ? "Declining..." : "Confirm decline"}
              </Button>
            </div>
          </div>
        ) : null}
      </Dialog>

      <Dialog open={Boolean(completionTarget)} title="End catering event" onClose={() => setCompletionTarget(null)} panelClassName="max-w-xl">
        {completionTarget && (
          <div className="grid gap-4 text-sm text-slate-700">
            <div className={`rounded-md p-4 ${hasOpenPayment(completionTarget) ? "border border-amber-200 bg-amber-50 text-amber-900" : "bg-slate-50 text-slate-800"}`}>
              <p className="font-semibold">
                {hasOpenPayment(completionTarget)
                  ? `A remaining balance of ${formatMoney(Number(completionTarget.remaining_balance ?? 0))} must be paid before this event can end.`
                  : "This event will be marked complete."}
              </p>
            </div>
            <div className="rounded-md border border-slate-200 bg-white p-4">
              <p className="text-sm font-semibold uppercase tracking-wide text-slate-500">Event summary</p>
              <p className="mt-3 text-sm text-slate-800">Reference: {shortRef(completionTarget.reference)}</p>
              <p className="text-sm text-slate-800">Customer: {completionTarget.customer_name}</p>
              <p className="text-sm text-slate-800">Date: {formatManilaDate(completionTarget.date)}</p>
              <p className="text-sm text-slate-800">Amount due: ₱{completionTarget.remaining_balance?.toFixed(2) ?? "0.00"}</p>
              <p className="text-sm text-slate-800">Payment status: {humanizeEnum(completionTarget.payment_status ?? "pending")}</p>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setCompletionTarget(null)}>
                Cancel
              </Button>
              {hasOpenPayment(completionTarget) && (
                <Button
                  variant="outline"
                  onClick={() => {
                    const reservation = completionTarget;
                    setCompletionTarget(null);
                    openPaymentDialog(reservation, Number(reservation.remaining_balance ?? 0));
                  }}
                  disabled={actionLoading[completionTarget.id]}
                >
                  Record remaining balance
                </Button>
              )}
              <Button variant="danger" onClick={() => void confirmComplete()} disabled={actionLoading[completionTarget.id] || hasOpenPayment(completionTarget)}>
                {actionLoading[completionTarget.id] ? "Processing..." : "Confirm completion"}
              </Button>
            </div>
          </div>
        )}
      </Dialog>

    </main>
  );
}
