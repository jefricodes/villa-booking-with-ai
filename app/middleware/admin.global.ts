/**
 * Protects every /admin/** page by default, including future pages that
 * forget to opt in. The /api/admin/* middleware remains the real enforcement
 * point; this only keeps unauthenticated users out of the backoffice UI.
 */
export default defineNuxtRouteMiddleware(async (to) => {
  if (!to.path.startsWith('/admin') || to.path === '/admin/login') return
  try {
    await useRequestFetch()('/api/admin/me')
  }
  catch {
    return navigateTo('/admin/login')
  }
})
