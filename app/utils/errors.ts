function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined
}

/** Pull the user-facing message out of an h3/$fetch error payload. */
export function apiErrorMessage(err: unknown, fallback = 'Terjadi kesalahan, coba lagi.'): string {
  if (!err || typeof err !== 'object') return nonEmptyString(err) ?? fallback

  if ('data' in err && err.data && typeof err.data === 'object') {
    const data = err.data
    if (
      'data' in data
      && data.data
      && typeof data.data === 'object'
      && 'issues' in data.data
      && Array.isArray(data.data.issues)
    ) {
      const first = data.data.issues[0]
      if (first && typeof first === 'object' && 'message' in first) {
        const message = nonEmptyString(first.message)
        if (message) return message
      }
    }
    if ('statusMessage' in data) {
      const message = nonEmptyString(data.statusMessage)
      if (message) return message
    }
    if ('message' in data) {
      const message = nonEmptyString(data.message)
      if (message) return message
    }
  }
  if ('statusMessage' in err) {
    const message = nonEmptyString(err.statusMessage)
    if (message) return message
  }
  if ('message' in err) {
    const message = nonEmptyString(err.message)
    if (message) return message
  }
  return fallback
}
