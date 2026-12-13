import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import axios from "axios";
import { api } from "../../../lib/api";
import { getApiErrorMessage } from "../../../lib/errors";
import { formatDateTime, humanizeEnum, shortRef } from "../../../lib/display";
import { useToast } from "../../../hooks/useToast";
import type { ReservationReceiptData } from "../../../components/ui/ReservationReceipt";
import { Button } from "../../../components/ui/button";
import { Dialog } from "../../../components/ui/dialog";

type Props = {
  open: boolean;
  reservation: ReservationReceiptData | null;
  prefillAmount?: number;
  onClose: () => void;
  onPaymentRecorded: (status: string) => Promise<void>;
};

function money(value: number) {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2
  }).format(value);
}

function newIdempotencyKey(reservationId: string) {
  return `catering-${reservationId}-${crypto.randomUUID()}`;
}

export function CateringManualPaymentDialog({
  open,
  reservation,
  prefillAmount,
  onClose,
  onPaymentRecorded
}: Props) {
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const idempotencyKey = useRef("");
  const requestFingerprint = useRef("");
  const { toast } = useToast();

  const total = Number(reservation?.total_price ?? reservation?.package_total ?? 0);
  const recordedAmount = reservation?.recorded_amount ?? reservation?.net_paid;
  const recorded = recordedAmount == null
    ? reservation?.downpayment_status?.toLowerCase() === "paid"
      ? Number(reservation.downpayment_amount ?? 0)
      : 0
    : Number(recordedAmount);
  const balance = Number(reservation?.remaining_balance ?? Math.max(total - recorded, 0));
  const requiredValue = reservation?.required_amount ?? reservation?.required_payment_amount;
  const required = requiredValue == null ? null : Number(requiredValue);
  const dueToConfirm = reservation?.amount_due_to_confirm == null
    ? required == null ? null : Math.max(required - recorded, 0)
    : Number(reservation.amount_due_to_confirm);
  const planLabel = reservation?.payment_plan_percent === 50 || reservation?.payment_plan === "downpayment"
    ? "50% plan"
    : reservation?.payment_plan_percent === 100 || reservation?.payment_plan === "full_payment"
      ? "100% plan"
      : "Legacy payment plan";
  const pendingApproval = ["pending", "pending_approval"].includes(reservation?.status?.toLowerCase() ?? "");
  const canRecordPayment = reservation?.can_record_payment
    ?? (balance > 0 && ["pending", "pending_approval", "confirmed", "approved", "in_progress", "preparing", "pending_final_payment"].includes(reservation?.status?.toLowerCase() ?? ""));

  useEffect(() => {
    if (!open || !reservation?.id) return;
    setAmount(prefillAmount != null && prefillAmount > 0 ? prefillAmount.toFixed(2) : "");
    setNote("");
    setError("");
    idempotencyKey.current = newIdempotencyKey(reservation.id);
    requestFingerprint.current = "";
  }, [open, reservation?.id, prefillAmount]);

  async function submitPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reservation?.id || isSubmitting) return;

    const enteredAmount = Number(amount);
    if (!Number.isFinite(enteredAmount) || enteredAmount <= 0) {
      setError("Enter an amount greater than zero.");
      return;
    }
    if (enteredAmount > balance) {
      setError(`Amount cannot exceed the remaining balance of ${money(balance)}.`);
      return;
    }
    if (!idempotencyKey.current) {
      idempotencyKey.current = newIdempotencyKey(reservation.id);
    }

    const trimmedNote = note.trim();
    const fingerprint = `${enteredAmount}|${trimmedNote}`;
    if (requestFingerprint.current && requestFingerprint.current !== fingerprint) {
      setError("Retry the same amount and note to verify the previous request before making changes.");
      return;
    }
    requestFingerprint.current = fingerprint;
    setIsSubmitting(true);
    setError("");

    let paymentRecorded = false;
    try {
      const response = await api.post<{
        reservation: {
          status: string;
        };
      }>(`/api/staff/catering/reservations/${reservation.id}/record-payment`, {
        amount: enteredAmount,
        idempotency_key: idempotencyKey.current,
        note: trimmedNote || undefined
      });
      paymentRecorded = true;
      await onPaymentRecorded(response.data.reservation.status);
      toast(["pending", "pending_approval"].includes(response.data.reservation.status.toLowerCase())
        ? "Payment recorded successfully. The booking still needs staff approval."
        : "Payment recorded successfully.");
      onClose();
    } catch (requestError) {
      if (axios.isAxiosError(requestError) && requestError.response && requestError.response.status < 500) {
        requestFingerprint.current = "";
        idempotencyKey.current = newIdempotencyKey(reservation.id);
      }
      setError(paymentRecorded
        ? "Payment was recorded, but the booking could not be refreshed. Refresh the list before trying again."
        : getApiErrorMessage(requestError, "Unable to record this payment."));
    } finally {
      setIsSubmitting(false);
    }
  }

  if (!reservation || reservation.type !== "catering") return null;

  const paymentHistory = [...(reservation.payment_history ?? [])]
    .sort((first, second) =>
      new Date(String(second.received_at ?? 0)).getTime() - new Date(String(first.received_at ?? 0)).getTime()
    );

  return (
    <Dialog
      open={open}
      title={`Record payment · ${shortRef(reservation.reference ?? reservation.reservation_id ?? "CATERING")}`}
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      panelClassName="max-w-xl"
      overlayClassName="!z-[80]"
    >
      <div className="grid gap-5">
        <dl className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-4 text-sm sm:grid-cols-4">
          <div><dt className="text-xs font-semibold uppercase text-slate-500">Plan</dt><dd className="mt-1 font-bold">{planLabel}</dd></div>
          <div><dt className="text-xs font-semibold uppercase text-slate-500">Total</dt><dd className="mt-1 font-bold">{money(total)}</dd></div>
          <div><dt className="text-xs font-semibold uppercase text-slate-500">Required</dt><dd className="mt-1 font-bold">{required == null ? "Unavailable" : money(required)}</dd></div>
          <div><dt className="text-xs font-semibold uppercase text-slate-500">Recorded</dt><dd className="mt-1 font-bold">{money(recorded)}</dd></div>
          <div className="col-span-2 sm:col-span-4">
            <dt className="text-xs font-semibold uppercase text-slate-500">Remaining balance</dt>
            <dd className="mt-1 text-lg font-black text-red-800">{money(balance)}</dd>
          </div>
        </dl>

        {required == null ? (
          <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" role="status">
            The required payment amount is unavailable. Refresh the booking details before recording a payment.
          </p>
        ) : (
          <p className="text-sm text-slate-600" role="status">
            {dueToConfirm != null && dueToConfirm > 0
              ? pendingApproval
                ? `${money(dueToConfirm)} more is required for approval. Payment does not approve the booking automatically.`
                : `${money(dueToConfirm)} remains to reach the required amount.`
              : pendingApproval
                ? "The required amount has been met. Staff must approve the booking; any remaining balance can be recorded here."
                : "The required amount has been met. Any remaining balance can be recorded here."}
          </p>
        )}

        <form className="grid gap-4" onSubmit={submitPayment}>
          <label className="grid gap-1 text-sm font-semibold text-slate-800">
            Amount received
            <input
              aria-label="Amount received"
              autoComplete="off"
              inputMode="decimal"
              type="number"
              min="0.01"
              max={balance}
              step="0.01"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              className="h-11 rounded-md border border-slate-300 px-3 text-base outline-none focus:border-red-700 focus:ring-2 focus:ring-red-100"
              required
              disabled={isSubmitting || balance <= 0 || required == null || !canRecordPayment}
            />
          </label>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting || dueToConfirm == null || dueToConfirm <= 0 || !canRecordPayment}
              onClick={() => setAmount(dueToConfirm?.toFixed(2) ?? "")}
            >
              Required amount
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting || balance <= 0 || required == null || !canRecordPayment}
              onClick={() => setAmount(balance.toFixed(2))}
            >
              Remaining balance
            </Button>
          </div>

          <label className="grid gap-1 text-sm font-semibold text-slate-800">
            Note (optional)
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={500}
              rows={2}
              className="rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-red-700 focus:ring-2 focus:ring-red-100"
              disabled={isSubmitting}
            />
          </label>

          {error && <p className="text-sm font-semibold text-red-700" role="alert">{error}</p>}

          <Button type="submit" className="w-full"           disabled={isSubmitting || balance <= 0 || required == null || !canRecordPayment}>
            {isSubmitting ? "Recording payment..." : "Confirm payment"}
          </Button>
        </form>

        <section aria-label="Recorded payments" className="grid gap-2 border-t border-slate-200 pt-4">
          <h3 className="text-sm font-bold text-slate-900">Recorded payments</h3>
          {paymentHistory.length === 0 ? (
            <p className="text-sm text-slate-600">No payments recorded.</p>
          ) : (
            <ul className="max-h-48 divide-y divide-slate-100 overflow-y-auto">
              {paymentHistory.map((payment) => (
                <li key={payment.id} className="grid gap-1 py-3 text-sm sm:grid-cols-[1fr_auto]">
                  <div>
                    <p className="font-bold text-slate-900">{money(Number(payment.amount))} · {humanizeEnum(payment.method)}</p>
                    <p className="text-xs text-slate-600">
                      {payment.received_at ? formatDateTime(payment.received_at) : "Date not recorded"}
                      {" · "}
                      {payment.recorded_by_id ? `Staff ${shortRef(payment.recorded_by_id)}` : "Staff account"}
                    </p>
                    {payment.note && <p className="text-xs text-slate-500">{payment.note}</p>}
                  </div>
                  <span className="text-xs text-slate-500">{humanizeEnum(payment.payment_stage)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Dialog>
  );
}
