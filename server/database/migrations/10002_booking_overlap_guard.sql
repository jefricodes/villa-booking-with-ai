-- Atomic double-booking guard (integrity at the database level).
--
-- D1 has no interactive transactions, so "check availability" and "write the
-- booking" must be one statement. These triggers run *inside* the INSERT /
-- UPDATE itself: when the requested stay overlaps a booking that still holds
-- its dates, SQLite aborts the statement (no row is written) and the API turns
-- that into HTTP 409. Because D1 executes writes serially, two requests that
-- arrive at the same moment can never both succeed.
--
-- This file is numbered 10002 so it runs after 10001_backfill_payment_expiry
-- (Wrangler sorts by numeric prefix); the one-off data repair therefore cannot
-- be blocked by the new constraint.
--
-- Rules mirrored from server/utils/bookings.ts (findConflictingBooking):
--  * a stay holds its dates when status = 'confirmed', or status =
--    'pending_payment' and it is still inside its 15-minute payment window;
--  * cancelled / expired bookings never hold dates;
--  * two stays [in, out) overlap when in < other.out AND out > other.in, so
--    back-to-back stays (out = other.in) are allowed;
--  * check_in/check_out are YYYY-MM-DD, payment_expires_at is the ISO-8601 UTC
--    string produced by JS (same shape as strftime('%Y-%m-%dT%H:%M:%fZ')).
--    Text comparison is chronological for both formats.

CREATE TRIGGER bookings_no_overlap_on_insert
BEFORE INSERT ON bookings
BEGIN
  SELECT RAISE(ABORT, 'booking_invalid_range')
  WHERE (
      NEW.status = 'confirmed'
      OR (NEW.status = 'pending_payment'
          AND NEW.payment_expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    )
    AND NEW.check_out <= NEW.check_in;

  SELECT RAISE(ABORT, 'booking_overlap')
  WHERE (
      NEW.status = 'confirmed'
      OR (NEW.status = 'pending_payment'
          AND NEW.payment_expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    )
    AND EXISTS (
      SELECT 1
      FROM bookings AS other
      WHERE other.villa_id = NEW.villa_id
        AND other.check_in < NEW.check_out
        AND other.check_out > NEW.check_in
        AND (
          other.status = 'confirmed'
          OR (other.status = 'pending_payment'
              AND other.payment_expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        )
    );
END;

CREATE TRIGGER bookings_no_overlap_on_update
BEFORE UPDATE OF villa_id, check_in, check_out, status, payment_expires_at ON bookings
BEGIN
  SELECT RAISE(ABORT, 'booking_invalid_range')
  WHERE (
      NEW.status = 'confirmed'
      OR (NEW.status = 'pending_payment'
          AND NEW.payment_expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    )
    AND NEW.check_out <= NEW.check_in;

  SELECT RAISE(ABORT, 'booking_overlap')
  WHERE (
      NEW.status = 'confirmed'
      OR (NEW.status = 'pending_payment'
          AND NEW.payment_expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    )
    AND EXISTS (
      SELECT 1
      FROM bookings AS other
      WHERE other.id <> NEW.id
        AND other.villa_id = NEW.villa_id
        AND other.check_in < NEW.check_out
        AND other.check_out > NEW.check_in
        AND (
          other.status = 'confirmed'
          OR (other.status = 'pending_payment'
              AND other.payment_expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        )
    );
END;
