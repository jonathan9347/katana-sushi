BEGIN;

ALTER TABLE public."reservation_payments"
  ADD COLUMN IF NOT EXISTS "note" TEXT,
  ADD COLUMN IF NOT EXISTS "idempotency_key" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "reservation_payments_idempotency_key_key"
  ON public."reservation_payments"("idempotency_key");

COMMIT;
