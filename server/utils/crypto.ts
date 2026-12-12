const encoder = new TextEncoder()

export function toHex(buffer: ArrayBuffer | Uint8Array): string {
  return [...new Uint8Array(buffer)]
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('')
}

/**
 * Constant-time string comparison. Length is compared first because the
 * caller only uses this for fixed-length signatures (hex digests).
 */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value))
  return toHex(digest)
}

async function getAesKey() {
  const configured = String(useRuntimeConfig().encryptionKey ?? '')
  if (configured.length < 32) {
    throw new Error('NUXT_ENCRYPTION_KEY belum diset (minimal 32 karakter)')
  }
  const rawKey = encoder.encode(configured.slice(0, 32))
  return await crypto.subtle.importKey('raw', rawKey, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
}

export async function encryptSensitiveData(plainText: string): Promise<string> {
  const key = await getAesKey()
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encoder.encode(plainText),
  )

  const ivB64 = Buffer.from(iv).toString('base64')
  const cipherB64 = Buffer.from(encrypted).toString('base64')
  return `${ivB64}.${cipherB64}`
}

export async function decryptSensitiveData(cipherText: string): Promise<string> {
  const [ivB64, cipherB64] = cipherText.split('.')
  if (!ivB64 || !cipherB64) {
    throw new Error('Format chiperText tidak valid')
  }
  const key = await getAesKey()
  const iv = new Uint8Array(Buffer.from(ivB64, 'base64'))
  const data = new Uint8Array(Buffer.from(cipherB64, 'base64'))

  const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data)
  return new TextDecoder().decode(decrypted)
}
