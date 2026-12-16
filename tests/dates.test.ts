import { describe, expect, it } from 'vitest'
import * as dates from '../shared/utils/dates'

describe('shared date utils', () => {
  it('keeps date-only values on the same calendar date', () => {
    // Formatted in UTC on purpose: these must not shift for viewers abroad.
    expect(dates.formatDateID('2026-01-01')).toBe('1 Januari 2026')
    expect(dates.formatDateID('2026-12-31')).toBe('31 Desember 2026')
    expect(dates.formatDateID('2024-02-29')).toBe('29 Februari 2024')
  })

  it('counts nights across months, years, and DST boundaries', () => {
    expect(dates.nightsBetween('2026-12-31', '2027-01-02')).toBe(2)
    expect(dates.nightsBetween('2026-03-07', '2026-03-10')).toBe(3)
    expect(dates.nightsBetween('2026-12-20', '2026-12-20')).toBe(0)
    expect(dates.nightsBetween('not-a-date', '2026-12-20')).toBe(0)
  })

  it('uses the villa calendar (WITA, UTC+8) for today', () => {
    expect(dates.todayISO(new Date('2026-12-11T15:59:00Z'))).toBe('2026-12-11')
    expect(dates.todayISO(new Date('2026-12-11T16:00:00Z'))).toBe('2026-12-12')
  })

  it('labels timestamps in the villa timezone (WITA)', () => {
    // 04:32 UTC is 12:32 in Bali (UTC+8).
    expect(dates.formatDateTimeVilla('2026-12-11 04:32:10')).toMatch(/11 Des 2026.*12\.32.*WITA/)
    expect(dates.formatDateTimeVilla('2026-12-11 04:32:10.500')).toMatch(/11 Des 2026.*12\.32.*WITA/)
    expect(dates.formatDateTimeVilla('2026-12-11T04:32:10.000Z')).toMatch(/WITA/)
    expect(dates.formatDateTimeVilla(null)).toBe('-')
  })

  it('accepts real calendar dates only', () => {
    expect(dates.isValidISODate('2026-02-28')).toBe(true)
    expect(dates.isValidISODate('2024-02-29')).toBe(true)
    expect(dates.isValidISODate('2026-02-30')).toBe(false)
    expect(dates.isValidISODate('2026-13-01')).toBe(false)
    expect(dates.isValidISODate('11/12/2026')).toBe(false)
  })

  it('adds calendar days without timezone drift', () => {
    expect(dates.addDaysISO('2026-12-31', 1)).toBe('2027-01-01')
    expect(dates.addDaysISO('2024-02-28', 1)).toBe('2024-02-29')
  })
})
