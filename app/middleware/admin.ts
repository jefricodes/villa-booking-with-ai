/**
 * Client-side companion to `server/middleware/admin-guard.ts`.
 *
 * The server already refuses to render admin pages without a valid session;
 * this runs on client-side navigation and sends the user to the login page
 * with a redirect back to where they were going.
 */
export default defineNuxtRouteMiddleware(async (to) => {
  if (to.path === '/admin/login') return

  try {
    await useRequestFetch()('/api/admin/me')
  }
  catch {
    return navigateTo(`/admin/login?redirect=${encodeURIComponent(to.fullPath)}`, { replace: true })
  }
})
