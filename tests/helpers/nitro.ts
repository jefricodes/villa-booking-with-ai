interface NitroTestState {
  db: unknown
  config: Record<string, unknown>
}

function state(): NitroTestState {
  const holder = globalThis as unknown as { __nitroTestState?: NitroTestState }
  if (!holder.__nitroTestState) throw new Error('Nitro test globals were not initialised')
  return holder.__nitroTestState
}

export function setTestDb(db: unknown): void {
  state().db = db
}

export function setTestConfig(config: Record<string, unknown>): void {
  state().config = config
}
