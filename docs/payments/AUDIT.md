# Payments Revision Audit

> Status: this audit is retained as a historical record of the gateway that was removed.
> It is not a list of active payment capabilities. Active customer payments are cash:
> POS and dine-in pay at checkout, pickup pays at the counter, and catering staff record
> manual payments. Historical GCash, BPI, PayMongo and payment-intent records remain readable
> and are not deleted or relabeled.

**Scope:** Read-only repository audit performed without database connection or source changes.

## 1. PayMongo / online gateway

### Backend
- [backend/src/routes/payment.routes.ts](/backend/src/routes/payment.routes.ts): payment config, create/verify/status, hosted channel start, billing, and PayMongo webhook.
- [backend/src/services/payment/paymongo.gateway.ts](/backend/src/services/payment/paymongo.gateway.ts): PayMongo gateway implementation.
- [backend/src/services/payment/paymongo.client.ts](/backend/src/services/payment/paymongo.client.ts): PayMongo HTTP and webhook-signature client.
- [backend/src/services/payment/paymentGateway.factory.ts](/backend/src/services/payment/paymentGateway.factory.ts): selects fake or PayMongo gateway.
- [backend/src/services/payment/fakePayment.gateway.ts](/backend/src/services/payment/fakePayment.gateway.ts): development fake gateway.
- [backend/src/services/payment.service.ts](/backend/src/services/payment.service.ts), [backend/src/services/paymentGateway.service.ts](/backend/src/services/paymentGateway.service.ts), [backend/src/services/payment/paymentIntentStore.ts](/backend/src/services/payment/paymentIntentStore.ts), [backend/src/services/payment/paymentHooks.ts](/backend/src/services/payment/paymentHooks.ts): intent creation, verification, persistence and booking hooks.
- [backend/src/interfaces/paymentGateway.interface.ts](/backend/src/interfaces/paymentGateway.interface.ts): gateway contracts.
- [backend/src/scripts/paymongo-webhook.ts](/backend/src/scripts/paymongo-webhook.ts): webhook list/create/update CLI.
- [backend/src/app.ts](/backend/src/app.ts): mounts payment routes, payment helpers, catering booking/payment endpoints, takeout online state, and catering lifecycle.
- [backend/src/app.ts](/backend/src/app.ts): startup warning and fake/PayMongo availability handling.
- [backend/src/routes/payment.routes.test.ts](/backend/src/routes/payment.routes.test.ts), [backend/src/services/payment/paymongo.gateway.test.ts](/backend/src/services/payment/paymongo.gateway.test.ts): gateway tests.

### Routes and webhook
- `GET /api/payments/config`
- `POST /api/payments/create-intent`
- `GET /api/payments/status/:referenceId`
- `GET /api/payments/:referenceId/billing`
- `POST /api/payments/:referenceId/pay`
- `POST /api/payments/verify`
- `POST /api/payments/paymongo/webhook`

The PayMongo webhook expects `Paymongo-Signature`, the `PAYMONGO_WEBHOOK_SECRET`, `payment.paid`, `payment.failed`, and legacy `checkout_session.payment.paid`.

### Environment variable names
Backend:
- `PAYMENT_GATEWAY`
- `PAYMONGO_SECRET_KEY`
- `PAYMONGO_PUBLIC_KEY`
- `PAYMONGO_WEBHOOK_SECRET`
- `PAYMONGO_PAYMENT_METHODS`
- `PAYMONGO_CHECKOUT_TTL_MINUTES`
- `FAKE_PAYMENT_MODE`
- `FAKE_PAYMENT_DELAY_MS`

Frontend configuration currently exposes no PayMongo environment variable; [frontend/.env.example](/frontend/.env.example) only contains `VITE_API_URL`.

Render manifests in [render.yaml](/render.yaml) and [backend/render.yaml](/backend/render.yaml) contain `PAYMENT_GATEWAY`, `PAYMONGO_SECRET_KEY`, `PAYMONGO_PUBLIC_KEY`, and `PAYMONGO_WEBHOOK_SECRET`.

### Frontend pages and controls (historical)
- The previous customer PaymentPage and PaymentReturn implementations were removed.
- The previous `frontend/src/lib/payment.ts` gateway helper was removed.
- Catering now submits a 50%/100% plan without payment.
- Takeout now submits `pay_at_pickup`.
- POS completion accepts cash and asks for amount received/change.

## 2. Payment methods and selectors

### POS / dine-in
- POS checkout is currently cash, GCash or bank transfer in [frontend/src/pages/staff/pos/PaymentModal.tsx](/frontend/src/pages/staff/pos/PaymentModal.tsx), [frontend/src/pages/staff/pos/DiningService.tsx](/frontend/src/pages/staff/pos/DiningService.tsx), and [backend/src/routes/diningPos.routes.ts](/backend/src/routes/diningPos.routes.ts).
- GCash and bank transfer are present as UI/API choices in parts of the POS even though the common rule for this revision is pure cash. Historical POS rows must remain readable; do not remove them.
- `pos_transactions.payment_method`, `cash_received`, `change_due`, `transaction_type`, `status` hold POS payment data.

### Takeout / pickup
- Schema: `takeout_orders.payment_plan` (`pay_now`, `pay_at_pickup`), `payment_status`, `payment_method`, payment intent/transaction references and expiry.
- Customer flow: [frontend/src/pages/customer/TakeoutOrder.tsx](/frontend/src/pages/customer/TakeoutOrder.tsx).
- Staff/POS fulfillment: [frontend/src/pages/staff/takeout/TakeoutOrders.tsx](/frontend/src/pages/staff/takeout/TakeoutOrders.tsx), [frontend/src/pages/staff/reservations/DineInReservations.tsx](/frontend/src/pages/staff/reservations/DineInReservations.tsx), and POS pickup completion routes.
- Common target: cash at counter/pickup; historical online takeout records remain readable.

### Dining reservations / unlimited
- [frontend/src/pages/staff/reservations/DineInPayRemainingModal.tsx](/frontend/src/pages/staff/reservations/DineInPayRemainingModal.tsx) supports staff cash, GCash and bank transfer for remaining balances.
- [backend/src/app.ts](/backend/src/app.ts) and [backend/src/routes/diningPos.routes.ts](/backend/src/routes/diningPos.routes.ts) handle dine-in checkout, Unlimited sessions and rounds.
- Unlimited checkout remains part of the POS and must not be altered beyond removing online-gateway dependencies.

### Catering
- `CateringReservation.payment_plan`: `downpayment` / `full_payment` in the current implementation.
- Downpayment 50%, full payment 100%, plus `downpayment_status`, `downpayment_method`, `downpayment_date`, `downpayment_transaction_id`, `remaining_balance`, `final_payment_status`, `final_payment_method`, `final_payment_date`.
- Staff payment UI is in [frontend/src/components/ui/ReservationDetailsModal.tsx](/frontend/src/components/ui/ReservationDetailsModal.tsx), [frontend/src/pages/staff/catering/CateringReservations.tsx](/frontend/src/pages/staff/catering/CateringReservations.tsx), and receipt components.
- Multiple payment rows are stored in `reservation_payments`, including downpayment, full payment, remaining balance, refund, forfeiture and cancellation stages.

### History, reports and receipts
- POS history filters/report values use `cash`, `gcash`, and `bank_transfer`.
- Reservation/catering history and status displays use `reservation_payments` and flattened fields.
- [frontend/src/components/ui/ReservationReceipt.tsx](/frontend/src/components/ui/ReservationReceipt.tsx) and [frontend/src/print/receiptTemplates.ts](/frontend/src/print/receiptTemplates.ts) print payment plan, stage, method and remaining balance.
- [frontend/src/print/receiptFormatters.ts](/frontend/src/print/receiptFormatters.ts) maps Cash, GCash, BPI, and PayMongo labels.

## 3. Current catering flow

### Booking and customer submission
- Customer can book through `/catering/book` or submit an inquiry through `/catering/inquiry`.
- Package/station rules, pax, per-kilogram quantities, package snapshots, subtotal and 0 tax are computed in `POST /api/catering/reservations`.
- The current customer form offers an initial plan and can require a PayMongo transaction or hosted checkout before staff approval.
- `CateringInquiry.status` starts `pending`; the linked reservation starts `pending_approval`.

### Review and approval
- Staff staff-only endpoints: `GET /api/staff/catering/reservations/pending`, `PUT .../:id/approve`, `PUT .../:id/decline`, and inquiry/contact endpoints.
- Approval currently requires `downpayment_status = paid` and requires a verified initial payment.
- Approval adds an optional mobilization fee, changes total/remaining balance, creates catering ingredient locks, and moves status to `confirmed`.

### Existing statuses
Observed in code/UI: `pending`, `pending_approval`, `confirmed`, `approved`, `preparing`, `in_progress`, `pending_final_payment`, `completed`, `declined`, `cancelled`, `expired`, `no_show`, and legacy terminal forms.

### Stock moments
- **Reservation:** on approval, `createCateringIngredientLocks` reserves calculated recipe quantities and writes an inventory `Reserved` movement.
- **Start:** `start-event` creates locks if absent, calls `releaseCateringLocks`, which consumes/deducts stock, releases reservation lock quantity, writes a `deduct` inventory transaction, and marks the lock released. The booking becomes `in_progress`.
- **End/completion:** `complete` releases any remaining locks (normally none after start), requires remaining balance to be 0, then sets `completed`.
- **Cancel before preparation:** active locks are released back with `Released`/`release` movements.
- **Cancel after preparation starts:** locked quantities are recorded as waste through existing waste movements.
- No source change has been made to these moments.

### Payment moments
- Customer booking: current online gateway verifies or starts initial payment.
- Approval: approval only when the downpayment is already paid.
- Staff: `POST /api/staff/catering/reservations/:id/record-payment` and `/record-cash-payment` record payments.
- Legacy customer balance: `POST /api/catering/reservations/:reservationId/pay-remaining` and customer direct remaining-payment endpoint exist.
- Completion: `FULL_PAYMENT_REQUIRED` blocks completion while balance remains.
- Cancellation/no-show/expiry: current code can record forfeiture/refund-like payment stages outside a real refund processor.

### Notifications and prints
- Email confirmations and approval notifications exist in `email.service.ts` calls.
- Customer status lookup and booking status are present.
- Staff drawer, calendar, balance watch and receipt print use catering payment fields.
- [frontend/src/print/receiptTemplates.ts](/frontend/src/print/receiptTemplates.ts) prints charges and positive payment history.

## 4. Data impact

### Tables and columns
- `pos_transactions`: POS totals and payment method/cash/change.
- `takeout_orders`: payment plan/status/method/intent/transaction/expiry.
- `reservations`: dine-in/downpayment and remaining balance fields plus payment history.
- `catering_reservations`: package/total, plan, downpayment, remaining balance, full/final payment fields, status and stock-lock flag.
- `reservation_payments`: several payment records per booking; amount, stage, method, reference, cash/change, source, recorder, override reason and received/created timestamps.
- `payment_intents`: online intent reference, gateway reference, amount, method, purpose, status, transaction ID and paid/expiry timestamps.
- `payment_transaction_claims`: prevents reuse of an online transaction across bookings.
- `catering_ingredient_locks`, `reservation_ingredient_locks`, inventory movements/transactions: stock reservations and consumption/release.
- `reservation_activity`: lifecycle and payment audit activity.
- `audit_logs`: general audit data where used.

### Existing online / pending online rows
The repository does not prove actual database contents because no database connection was made. Before implementation, use read-only Supabase SQL to count:
- `payment_intents` by `status` and `payment_method`;
- takeout rows with `payment_plan = 'pay_now'`, online methods, or nonterminal intent/status;
- catering reservations with PayMongo/downpayment/remaining balance fields and linked payments;
- `reservation_payments` with methods `paymongo`, GCash, bank transfer and online stages;
- rows with nonterminal intents or pending/created payment status.

### In-flight online payments
When the gateway is removed:
- pending `payment_intents` should no longer be treated as payable;
- staff must reconcile them as abandoned or historical before any future action;
- completed historical PayMongo payments remain readable, do not delete them and do not remove method columns;
- takeout/catering status logic must not send customers back to a payment page;
- cancellation/refund of historical paid amounts remains outside the system and is represented by staff-entered audit/payment records only if a refund policy is later implemented.
