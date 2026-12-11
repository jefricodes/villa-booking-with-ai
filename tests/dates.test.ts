import { describe, expect, it } from 'vitest'
import * as appDates from '../app/utils/format'
import * as serverDates from '../server/utils/dates'

const implementations = [
  ['app', appDates],
  ['server', serverDates],
] as const

describe.each(implementations)('%s date utils', (_name, utils) => {
  it('keeps date-only values on the same calendar date', () => {
    // Formatted in UTC on purpose: these must not shift for viewers abroad.
    expect(utils.formatDateID('2026-01-01')).toBe('1 Januari 2026')
    expect(utils.formatDateID('2026-12-31')).toBe('31 Desember 2026')
    expect(utils.formatDateID('2024-02-29')).toBe('29 Februari 2024')
  })

  it('counts nights across months, years, and DST boundaries', () => {
    expect(utils.nightsBetween('2026-12-31', '2027-01-02')).toBe(2)
    expect(utils.nightsBetween('2026-03-07', '2026-03-10')).toBe(3)
    expect(utils.nightsBetween('2026-12-20', '2026-12-20')).toBe(0)
  })

  it('uses the villa calendar (WITA, UTC+8) for today', () => {
    expect(utils.todayISO(new Date('2026-12-11T15:59:00Z'))).toBe('2026-12-11')
    expect(utils.todayISO(new Date('2026-12-11T16:00:00Z'))).toBe('2026-12-12')
  })

  it('labels timestamps in the villa timezone (WITA)', () => {
    // 04:32 UTC is 12:32 in Bali (UTC+8).
    expect(utils.formatDateTimeVilla('2026-12-11 04:32:10')).toMatch(/11 Des 2026.*12\.32.*WITA/)
    expect(utils.formatDateTimeVilla('2026-12-11 04:32:10.500')).toMatch(/11 Des 2026.*12\.32.*WITA/)
    expect(utils.formatDateTimeVilla('2026-12-11T04:32:10.000Z')).toMatch(/WITA/)
    expect(utils.formatDateTimeVilla(null)).toBe('-')
  })
})

describe('server date validation', () => {
  it('accepts real calendar dates only', () => {
    expect(serverDates.isValidISODate('2026-02-28')).toBe(true)
    expect(serverDates.isValidISODate('2024-02-29')).toBe(true)
    expect(serverDates.isValidISODate('2026-02-30')).toBe(false)
    expect(serverDates.isValidISODate('2026-13-01')).toBe(false)
    expect(serverDates.isValidISODate('11/12/2026')).toBe(false)
  })
})
