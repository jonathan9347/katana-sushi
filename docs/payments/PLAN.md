# PURE CASH Catering Payments Revision Plan

**Status:** Approved for the catering cash-payment workflow.

Implementation status: the catering backend, staff/customer screens, and migration
file are implemented. The migration and legacy status repair must still be reviewed
and manually applied by the database owner; no database action is performed here.

## 1. Target catering flow

| Step | Target behavior | Existing status used |
|---|---|---|
| 1. Customer books catering | Create inquiry and reservation; no payment is collected. | `pending_approval` |
| 2. Customer chooses 50% or 100% plan | Store plan on the booking; no method is collected. | `pending_approval` |
| 3. Booking is submitted | Submit form and show that staff will contact the customer. | `pending_approval` |
| 4. Staff reviews | Staff reviews package, event details, total and selected plan. | `pending_approval` |
| 5. Staff contacts customer outside system | Staff follows up by phone/message; no in-system gateway or customer pay button. | `pending_approval` |
| 6. Customer pays outside system | Payment happens externally, not through Katana. | `pending_approval` |
| 7. Staff types amount paid and confirms | Record one or more staff payments, require confirmation threshold, then set confirmed. Stock is reserved at confirmation as today. | `pending_approval` -> `confirmed` |
| 8. Event can start | Start is allowed only for a confirmed booking and paid required amount. | `confirmed` -> `in_progress` |
| 9. Before end, collect and record remaining balance for 50% plan | Remaining balance must be 0 before completion. | `in_progress` (and existing `pending_final_payment` only as a compatibility label if needed) |
| 10. End event | Complete only after full balance and in-progress state. | `in_progress` -> `completed` |

No new status is proposed for the first six steps: reuse `pending_approval`.

## 2. Status mapping

| Status | Treatment |
|---|---|
| `pending` / `pending_approval` | Reuse for submitted, not-yet-confirmed catering. Staff contact/payment/partial payments do not change status. |
| `confirmed` | Booking has enough recorded payment and approval; ingredient locks exist. |
| `approved` | Legacy compatibility alias only. New code should treat it as confirmed, and migrate existing rows to `confirmed` if no operational reason requires separate status. |
| `in_progress` / `preparing` | Event started/preparation is active. Existing aliases remain readable and accepted by end/start guards. |
| `pending_final_payment` | Optional compatibility alias for in-progress 50% bookings awaiting balance. It is not required by the data model. |
| `completed` | Event ended and balance 0. |
| `declined` | Staff declined before confirmation; existing payments require external refund handling if any. |
| `cancelled` | Cancelled by staff/customer; preserve payment history and stock movement behavior. |
| `expired` / `no_show` | Existing terminal states remain unchanged. |

Existing rows at change time:
- `pending_approval`: remain and use the new staff-record-payment/confirm action.
- `confirmed` / `approved`: remain startable only if the required amount is established; otherwise flag them for staff review and do not silently confirm.
- `in_progress` / `preparing` / `pending_final_payment`: remain active; completion requires the computed 0 balance.
- `completed`, `declined`, `cancelled`, `expired`, `no_show`: remain terminal and readable.
- Pending PayMongo intents: mark abandoned/historical and remove gateway actions. Do not delete.
- Completed PayMongo payments: remain historical in `reservation_payments`, `payment_intents`, and existing columns.

## 3. Data model

The existing `reservation_payments` table is suitable for several payments per booking. Proposed fields already present can support the revision:
- `catering_reservation_id`
- `payment_stage`
- `method`
- `amount`
- `reference_number`
- `cash_received`
- `change_due`
- `source`
- `recorded_by_id`
- `override_reason`
- `received_at`

No online-method column is deleted or repurposed. Gateway/online values remain historical.

### Proposed exact schema change
Add staff-only attribution if it is not sufficient from `recorded_by_id`:
- `received_at` already provides date/time.
- `recorded_by_id` already provides staff identity.
- `override_reason` already provides a note/override field.

Add `note String?` for staff payment notes and nullable unique `idempotency_key String?` for retry safety. Existing `recorded_by_id` and `received_at` provide staff attribution and payment date/time. The unique key is only populated for new manual catering payments; historical rows remain unchanged.

No column drop is proposed for this revision.

### Total and required amount
- `package_total` = selected package/snapshot calculations.
- `mobilization_fee` = optional staff fee added at review/approval.
- `total_price` = `package_total + mobilization_fee`.
- For `downpayment`: required amount = `round(total_price * 0.50)`.
- For `full_payment`: required amount = `total_price`.
- Balance = `max(total_price - sum(valid positive payment rows), 0)`.
- Reject any entered payment greater than the remaining balance. Do not create an overpayment credit.
- Existing refund/forfeiture/cancellation rows are excluded from paid totals.
- Existing downpayment fields are compatibility summaries and should be synchronized from payment history after staff actions.

## 4. Rules and edge cases

### Partial payment
- Staff may record partial amounts that do not meet the required threshold.
- The booking stays `pending_approval`.
- The payment is visible in history and remaining balance.
- Confirmation is blocked until cumulative recorded payments reach the required amount.

### Overpayment
- Reject an entered amount greater than the remaining balance. No overpayment credit is created.

### Plan change after review
- Allow only while `pending_approval` and only for admin/event coordinator.
- 50% to 100% recalculates required amount upward.
- 100% to 50% recalculates required amount downward; already-recorded excess becomes overpayment/credit only if approved policy allows.
- Recompute total only after final mobilization fee and package review.
- Activity log the old/new plan and old/new required amount.

### Cancellation after payment
- No automatic refund.
- Staff records a simple cancellation/refund record outside the gateway if refund is handled manually.
- Proposed stages: reuse `refund_downpayment` or `refund` for an external refund and `forfeited_fee` for forfeiture.
- Stock is released; if preparation started, retain existing waste behavior and no automatic refund.

### Stock
- Keep today's moment: reserve calculated ingredients on confirmation/approval; deduct and release the lock at start event; release unused stock on cancellation before preparation; waste consumed quantities if cancellation occurs after preparation.
- Do not change this flow unless the owner explicitly chooses otherwise.

### Staff visibility and print
- Show selected plan, required amount, cumulative paid, remaining balance, payment history, recorded-by, date/time and note.
- Print an itemized catering slip/receipt with plan, external-payment history, remaining balance and final status.
- Historical PayMongo and GCash/BPI rows remain readable and labeled as historical.
- Mark gateway-only controls as removed; do not silently relabel an old online payment as cash.

### Customer visibility
- Booking lookup shows status, selected plan, required amount, amount paid, remaining balance, and a clear message that staff will contact the customer.
- Remove hosted PayMongo/payment result pages or retain only as historical/retired routes with no start-payment buttons.
- Customer is not asked to provide a payment method.

### Audit log entries
- `catering.payment_recorded`
- `catering.plan_changed`
- `catering.confirmed`
- `catering.event_started`
- `catering.balance_recorded`
- `catering.event_completed`
- `catering.cancelled`
- `catering.refund_recorded` or `catering.forfeiture_recorded`

Each entry should include actor ID/name, booking ID, old/new values, amount, and optional note.

### Permissions
- Record payments and change plan: `admin`, `event_coordinator`.
- Confirm booking: `admin`, `event_coordinator`.
- Start event: `admin`, `event_coordinator`.
- Record final balance/end event: `admin`, `event_coordinator`.
- Customer and other staff roles have no record-payment or lifecycle authority.

### Implemented decisions
- Overpayment is rejected.
- `pending_approval` remains the booking status through review, customer contact, and partial payments; confirmation occurs when the plan threshold is reached.
- `approved` is retained as a legacy compatibility alias and safely normalized based on recorded payment.
- Manual payments use a separate optional note and an idempotency key.
- Partial payments count toward the plan threshold; only reaching the threshold confirms the booking.
- Cancellation does not automatically issue a refund; existing stock release/waste behavior and manual forfeiture handling are preserved.

## 5. Gateway removal

### Code removal
- Remove payment routes and UI start/return pages.
- Remove PayMongo gateway/client/factory/fake-gateway dependencies if no other flow needs them.
- Remove catering/payment create-intent calls and customer hosted-checkout state.
- Remove wallet/card/QR channel labels from active catering UI.
- Preserve historical payment records and labels.

### Render environment variables
Remove from Render:
- `PAYMENT_GATEWAY`
- `PAYMONGO_SECRET_KEY`
- `PAYMONGO_PUBLIC_KEY`
- `PAYMONGO_WEBHOOK_SECRET`
- `PAYMONGO_PAYMENT_METHODS`
- `PAYMONGO_CHECKOUT_TTL_MINUTES`
- `FAKE_PAYMENT_MODE`
- `FAKE_PAYMENT_DELAY_MS`

These are manual Render Environment edits. `FAKE_PAYMENT_*` are only relevant if no remaining fake-payment test flow exists.

### Vercel environment
No PayMongo variable is currently found in repository configuration. Confirm and remove any PayMongo/public-key or gateway variables manually in Vercel if they exist outside the repository.

### PayMongo dashboard
Manually delete the webhook registered for `/api/payments/paymongo/webhook` in both test and live modes, if present. Do not delete historical dashboard records needed for accounting until they are reconciled.

## 6. Phased order and risks

1. Approve this plan and decide the open items.
2. Export database and inventory a read-only count of online/pending/payment records.
3. Create Prisma migration only for any agreed optional note field or compatibility status.
4. Update catering booking to submit with plan and no payment.
5. Replace staff approval gate with staff-entered cumulative payment validation.
6. Remove active PayMongo routes/UI and retire return/payment routes.
7. Update customer status, receipts, balance watch and audit records.
8. Update and run backend tests, frontend build and applicable Playwright tests.
9. Deploy backend after `npx prisma generate` is run with the backend stopped.
10. Export/applied-SQL/resolve/deploy order remains: export, apply SQL, resolve migration, push, Render deploy, Vercel deploy.

### Main risks
- Existing rows may contain online or pending payment intents and must not be deleted or relabeled incorrectly.
- Partial historical payments can make old summary fields disagree with payment history.
- Plan changes and mobilization fees can change required amounts after approval.
- A status alias or migration can block start/completion unexpectedly.
- Stock is tightly coupled to approval/start/cancel; any status change must preserve existing inventory transactions.
- PayMongo refunds, in-flight intents and webhook events must be reconciled manually outside the system.
- The wrong deployment order or an active backend during `prisma generate` can fail or deploy stale code.

## 7. Manual migration and legacy status repair

The migration adds only `note` and nullable unique `idempotency_key` to
`public.reservation_payments`. Do not drop or rewrite historical payment fields or rows.
Export the database before applying SQL. Neither the migration nor the status repair
below has been run by the development workflow.

### Supabase SQL editor: schema migration

```sql
BEGIN;

ALTER TABLE public."reservation_payments"
  ADD COLUMN IF NOT EXISTS "note" TEXT,
  ADD COLUMN IF NOT EXISTS "idempotency_key" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "reservation_payments_idempotency_key_key"
  ON public."reservation_payments"("idempotency_key");

COMMIT;
```

### Legacy status mapping

| Existing status | Repair action |
|---|---|
| `pending` | Normalize to `pending_approval`. |
| `pending_approval` | Leave unchanged. |
| `approved` | Change to `confirmed` only when a recognized 50%/100% plan and recorded net payments meet its threshold; otherwise leave for staff review. |
| `preparing`, `pending_final_payment` | Normalize to `in_progress`. |
| `confirmed`, `in_progress`, and terminal statuses | Leave unchanged. |

This repair changes statuses only. It preserves payment methods, payment rows, plan
fields, inventory locks, and terminal records. First run this preview:

```sql
WITH payment_totals AS (
  SELECT
    r.id,
    r.reservation_id,
    r.status,
    r.payment_plan,
    r.downpayment_percent,
    r.total_price,
    CASE
      WHEN r.payment_plan = 'full_payment' OR r.downpayment_percent = 100 THEN 100
      WHEN r.payment_plan = 'downpayment' OR r.downpayment_percent = 50 THEN 50
      ELSE NULL
    END AS plan_percent,
    CASE
      WHEN COUNT(p.id) FILTER (
        WHERE p.payment_stage IN ('downpayment', 'full_payment')
      ) > 0 THEN COALESCE(SUM(p.amount) FILTER (
        WHERE p.payment_stage IN ('downpayment', 'full_payment')
      ), 0)
      WHEN r.downpayment_status = 'paid' THEN COALESCE(r.downpayment_amount, 0)
      ELSE 0
    END AS recorded_downpayment,
    COALESCE(SUM(p.amount) FILTER (
      WHERE p.payment_stage IN ('remaining_balance', 'balance')
    ), 0) AS recorded_balance,
    COALESCE(SUM(p.amount) FILTER (
      WHERE p.payment_stage IN ('refund', 'refund_downpayment')
    ), 0) AS recorded_refunds
  FROM public.catering_reservations r
  LEFT JOIN public.reservation_payments p
    ON p.catering_reservation_id = r.id
  WHERE r.status IN ('pending', 'approved', 'preparing', 'pending_final_payment')
  GROUP BY r.id
)
SELECT
  id,
  reservation_id,
  status AS old_status,
  CASE
    WHEN status = 'pending' THEN 'pending_approval'
    WHEN status IN ('preparing', 'pending_final_payment') THEN 'in_progress'
    WHEN status = 'approved'
      AND plan_percent IS NOT NULL
      AND GREATEST(recorded_downpayment + recorded_balance - recorded_refunds, 0)
        >= ROUND(total_price::numeric * plan_percent / 100, 2)
      THEN 'confirmed'
    ELSE status
  END AS proposed_status,
  payment_plan,
  plan_percent,
  total_price,
  GREATEST(recorded_downpayment + recorded_balance - recorded_refunds, 0) AS recorded_net_paid
FROM payment_totals
ORDER BY reservation_id;
```

After reviewing the preview, run this status repair:

```sql
BEGIN;

WITH payment_totals AS (
  SELECT
    r.id,
    r.status,
    r.total_price,
    CASE
      WHEN r.payment_plan = 'full_payment' OR r.downpayment_percent = 100 THEN 100
      WHEN r.payment_plan = 'downpayment' OR r.downpayment_percent = 50 THEN 50
      ELSE NULL
    END AS plan_percent,
    CASE
      WHEN COUNT(p.id) FILTER (
        WHERE p.payment_stage IN ('downpayment', 'full_payment')
      ) > 0 THEN COALESCE(SUM(p.amount) FILTER (
        WHERE p.payment_stage IN ('downpayment', 'full_payment')
      ), 0)
      WHEN r.downpayment_status = 'paid' THEN COALESCE(r.downpayment_amount, 0)
      ELSE 0
    END AS recorded_downpayment,
    COALESCE(SUM(p.amount) FILTER (
      WHERE p.payment_stage IN ('remaining_balance', 'balance')
    ), 0) AS recorded_balance,
    COALESCE(SUM(p.amount) FILTER (
      WHERE p.payment_stage IN ('refund', 'refund_downpayment')
    ), 0) AS recorded_refunds
  FROM public.catering_reservations r
  LEFT JOIN public.reservation_payments p
    ON p.catering_reservation_id = r.id
  WHERE r.status IN ('pending', 'approved', 'preparing', 'pending_final_payment')
  GROUP BY r.id
)
UPDATE public.catering_reservations r
SET status = CASE
  WHEN r.status = 'pending' THEN 'pending_approval'
  WHEN r.status IN ('preparing', 'pending_final_payment') THEN 'in_progress'
  WHEN r.status = 'approved'
    AND p.plan_percent IS NOT NULL
    AND GREATEST(p.recorded_downpayment + p.recorded_balance - p.recorded_refunds, 0)
      >= ROUND(p.total_price::numeric * p.plan_percent / 100, 2)
    THEN 'confirmed'
  ELSE r.status
END
FROM payment_totals p
WHERE r.id = p.id
  AND (
    r.status IN ('pending', 'preparing', 'pending_final_payment')
    OR (
      r.status = 'approved'
      AND p.plan_percent IS NOT NULL
      AND GREATEST(p.recorded_downpayment + p.recorded_balance - p.recorded_refunds, 0)
        >= ROUND(p.total_price::numeric * p.plan_percent / 100, 2)
    )
  );

COMMIT;
```

### Post-migration check

```sql
SELECT 'column' AS object_type, column_name AS object_name, data_type AS definition
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'reservation_payments'
  AND column_name IN ('note', 'idempotency_key')
UNION ALL
SELECT 'index', indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename = 'reservation_payments'
  AND indexname = 'reservation_payments_idempotency_key_key'
ORDER BY object_type, object_name;

SELECT status, COUNT(*) AS booking_count
FROM public.catering_reservations
GROUP BY status
ORDER BY status;
```

Resolve the migration only after manually applying and checking the SQL, from `backend`:

```powershell
npx prisma migrate resolve --applied 20261204152200_catering_manual_payment_fields
```
