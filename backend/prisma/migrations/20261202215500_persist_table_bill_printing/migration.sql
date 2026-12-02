ALTER TABLE "dining_table_sessions"
  ADD COLUMN "bill_printed_at" TIMESTAMP(3),
  ADD COLUMN "bill_printed_guest_count" INTEGER,
  ADD COLUMN "bill_printed_senior_pwd_count" INTEGER;
