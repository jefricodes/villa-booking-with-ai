-- Backfill the 15-minute payment deadline for bookings created before the column existed.
UPDATE bookings
SET payment_expires_at = strftime('%Y-%m-%dT%H:%M:%fZ', created_at, '+15 minutes')
WHERE status = 'pending_payment' AND payment_expires_at IS NULL;

-- Anything already past its deadline no longer holds the villa.
UPDATE bookings
SET status = 'expired'
WHERE status = 'pending_payment'
  AND payment_expires_at IS NOT NULL
  AND payment_expires_at <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now');
