-- Additive and safe to rerun. Existing commitments keep their times and get 0.
-- Run through `npm run db:migrate`, which wraps this file in a transaction.
ALTER TABLE availability_blocks
  ADD COLUMN IF NOT EXISTS buffer_before_minutes INTEGER NOT NULL DEFAULT 0
    CHECK (buffer_before_minutes IN (0, 15, 30, 60)),
  ADD COLUMN IF NOT EXISTS buffer_after_minutes INTEGER NOT NULL DEFAULT 0
    CHECK (buffer_after_minutes IN (0, 15, 30, 60));
