interface NitroTestState {
  db: unknown
  config: Record<string, unknown>
}

const state: NitroTestState = { db: undefined, config: {} }

Object.assign(globalThis as unknown as Record<string, unknown>, {
  __nitroTestState: state,
  defineEventHandler: <T>(handler: T): T => handler,
  useDB: () => state.db,
  useRuntimeConfig: () => state.config,
})
