import type { H3Event } from 'h3'

export const AUTH_COOKIE = 'auth_token'
export const AUTH_COOKIE_MAX_AGE = 60 * 60 * 2 // 2 jam, sama dengan umur JWT

export function setAuthCookie(event: H3Event, token: string) {
  setCookie(event, AUTH_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: AUTH_COOKIE_MAX_AGE,
    priority: 'high',
  })
}

export function clearAuthCookie(event: H3Event) {
  deleteCookie(event, AUTH_COOKIE, { path: '/' })
}
