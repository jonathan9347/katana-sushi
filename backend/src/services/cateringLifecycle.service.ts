export type CateringLifecycleAction =
  | "decline"
  | "record_payment"
  | "approve"
  | "cancel"
  | "start"
  | "end";

export type CateringLifecycleSnapshot = {
  status: string | null;
  total: number;
  netPaid: number;
  planPercent: 50 | 100 | null;
  hasRecordedPayment: boolean;
};

export type CateringLifecycleGuard =
  | { allowed: true }
  | { allowed: false; code: string; message: string };

const pendingStatuses = new Set(["pending", "pending_approval"]);
const approvedStatuses = new Set(["confirmed", "approved"]);
const startedStatuses = new Set(["in_progress", "preparing", "pending_final_payment"]);
const closedStatuses = new Set([
  "cancelled",
  "canceled",
  "completed",
  "declined",
  "rejected",
  "expired",
  "no-show",
  "no_show"
]);

function money(value: number) {
  return Number(value.toFixed(2));
}

export function getCateringLifecycleActionGuard(
  action: CateringLifecycleAction,
  booking: CateringLifecycleSnapshot
): CateringLifecycleGuard {
  const status = (booking.status ?? "").toLowerCase();
  const requiredAmount = booking.planPercent === null
    ? null
    : money(booking.total * booking.planPercent / 100);
  const remainingBalance = money(Math.max(booking.total - booking.netPaid, 0));

  if (action === "decline") {
    if (!pendingStatuses.has(status)) {
      return { allowed: false, code: "BOOKING_NOT_PENDING", message: "Only a pending catering booking can be declined." };
    }
    if (booking.hasRecordedPayment) {
      return { allowed: false, code: "BOOKING_HAS_PAYMENT", message: "A catering booking with a recorded payment cannot be declined." };
    }
    return { allowed: true };
  }

  if (action === "approve") {
    if (!pendingStatuses.has(status)) {
      return { allowed: false, code: "BOOKING_NOT_PENDING", message: "Only a pending catering booking can be approved." };
    }
    if (requiredAmount === null) {
      return {
        allowed: false,
        code: "CATERING_PAYMENT_PLAN_UNRECOGNIZED",
        message: "This legacy booking has no recognized 50% or 100% payment plan and needs staff review."
      };
    }
    const amountDue = money(Math.max(requiredAmount - booking.netPaid, 0));
    if (amountDue > 0) {
      return {
        allowed: false,
        code: "APPROVAL_PAYMENT_DUE",
        message: `Approval requires PHP ${amountDue.toFixed(2)} more to reach the selected payment plan amount.`
      };
    }
    return { allowed: true };
  }

  if (action === "record_payment") {
    if (closedStatuses.has(status) || (!pendingStatuses.has(status) && !approvedStatuses.has(status) && !startedStatuses.has(status))) {
      return { allowed: false, code: "BOOKING_CLOSED", message: "This catering booking cannot receive payments in its current status." };
    }
    if (booking.planPercent === null) {
      return {
        allowed: false,
        code: "CATERING_PAYMENT_PLAN_UNRECOGNIZED",
        message: "This legacy booking has no recognized 50% or 100% payment plan and needs staff review."
      };
    }
    if (remainingBalance <= 0) {
      return { allowed: false, code: "BOOKING_ALREADY_PAID", message: "This catering booking has no remaining balance." };
    }
    return { allowed: true };
  }

  if (action === "cancel") {
    return approvedStatuses.has(status)
      ? { allowed: true }
      : {
        allowed: false,
        code: "BOOKING_NOT_APPROVED",
        message: "Only an approved catering booking that has not started can be cancelled."
      };
  }

  if (action === "start") {
    if (!approvedStatuses.has(status)) {
      return { allowed: false, code: "BOOKING_NOT_CONFIRMED", message: "Only an approved catering booking can be started." };
    }
    if (requiredAmount === null) {
      return {
        allowed: false,
        code: "CATERING_PAYMENT_PLAN_UNRECOGNIZED",
        message: "This legacy booking has no recognized 50% or 100% payment plan and needs staff review."
      };
    }
    const amountDue = money(Math.max(requiredAmount - booking.netPaid, 0));
    return amountDue > 0
      ? {
        allowed: false,
        code: "CATERING_CONFIRMATION_PAYMENT_DUE",
        message: `This booking needs PHP ${amountDue.toFixed(2)} more to reach its payment-plan confirmation amount.`
      }
      : { allowed: true };
  }

  if (!startedStatuses.has(status)) {
    return { allowed: false, code: "BOOKING_NOT_IN_PROGRESS", message: "Start the catering event before completing this booking." };
  }
  return remainingBalance > 0
    ? {
      allowed: false,
      code: "CATERING_BALANCE_DUE",
      message: `Catering booking cannot be completed; PHP ${remainingBalance.toFixed(2)} is still due.`
    }
    : { allowed: true };
}

export function getCateringLifecycleActionFields(booking: CateringLifecycleSnapshot) {
  return {
    can_decline: getCateringLifecycleActionGuard("decline", booking).allowed,
    can_record_payment: getCateringLifecycleActionGuard("record_payment", booking).allowed,
    can_approve: getCateringLifecycleActionGuard("approve", booking).allowed,
    can_cancel: getCateringLifecycleActionGuard("cancel", booking).allowed,
    can_start: getCateringLifecycleActionGuard("start", booking).allowed,
    can_end: getCateringLifecycleActionGuard("end", booking).allowed
  };
}
