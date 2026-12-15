import type { Core } from '@strapi/strapi'
import type { HookHandler, HookName, HookPayloads, MicelioHooks } from '../types/hooks'

/** The hooks API with what only the core calls: running a hook. */
export interface HookRegistry extends MicelioHooks {
  /**
   * Runs the handlers of a `before` hook in order; the first that throws stops the rest.
   *
   * @throws Whatever that handler threw.
   */
  runBefore<K extends HookName>(name: K, payload: HookPayloads[K]): Promise<void>
  /** Runs the handlers of an `after` hook in order; one that throws is logged and the rest run. */
  runAfter<K extends HookName>(name: K, payload: HookPayloads[K]): Promise<void>
}

// The handlers of each hook, in registration order. A run reads a copy, so a change during it waits
// for the next run.
type Handlers = { [K in HookName]: HookHandler<K>[] }

/** The names of the hooks the core runs. */
export const HOOK_NAMES: readonly HookName[] = [
  'beforeTransition',
  'afterTransition',
  'afterPublish',
  'afterUnpublish',
  'siteCreated',
  'blockCatalogueChanged',
]

/**
 * A new, empty hooks registry; the `hooks` service holds the one of a Strapi instance.
 *
 * @param log - Where an `after` handler's failure is reported.
 */
export function createHookRegistry(log: Pick<Core.Strapi['log'], 'error'>): HookRegistry {
  const handlers: Handlers = {
    beforeTransition: [],
    afterTransition: [],
    afterPublish: [],
    afterUnpublish: [],
    siteCreated: [],
    blockCatalogueChanged: [],
  }
  const handlersOf = <K extends HookName>(name: K): HookHandler<K>[] => [...handlers[name]]

  return {
    on<K extends HookName>(name: K, handler: HookHandler<K>): () => void {
      if (!(HOOK_NAMES as readonly string[]).includes(name))
        throw new TypeError(`micelio: "${String(name)}" is not a hook`)
      if (typeof handler !== 'function') {
        throw new TypeError(`micelio: the handler of ${name} must be a function`)
      }
      const list = handlers[name]
      list.push(handler)
      return () => {
        // Every registration of this handler, as a filter of the list would.
        for (let at = list.indexOf(handler); at !== -1; at = list.indexOf(handler)) {
          list.splice(at, 1)
        }
      }
    },
    async runBefore(name, payload) {
      const frozen = deepFreeze(structuredClone(payload))
      for (const handler of handlersOf(name)) await handler(frozen)
    },
    async runAfter(name, payload) {
      const frozen = deepFreeze(structuredClone(payload))
      for (const handler of handlersOf(name)) {
        try {
          await handler(frozen)
        } catch (error) {
          log.error(`micelio: a ${name} handler failed: ${String(error)}`)
        }
      }
    },
  }
}

/** The hooks registry of a Strapi instance with this plugin. */
export function hooksOf(strapi: Core.Strapi): HookRegistry {
  return strapi.plugin('micelio').service<HookRegistry>('hooks')
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const nested of Object.values(value)) deepFreeze(nested)
    Object.freeze(value)
  }
  return value
}
