import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { readAs, withMethods } from '../server/src/utils/shape'

describe('readAs', () => {
  const schema = z.object({ blocks: z.array(z.object({ fixed: z.boolean() })) })

  it('names the source and the failing path, never the value', () => {
    const value = { blocks: [{ fixed: true }, { fixed: 'a-secret-value' }] }

    expect(() => readAs(schema, value, 'a page template')).toThrow(
      new TypeError('[micelio] unexpected shape of a page template: blocks.1.fixed')
    )
  })

  it('names the value itself when it has no path', () => {
    expect(() => readAs(schema, 'a-secret-value', 'a page template')).toThrow(
      new TypeError('[micelio] unexpected shape of a page template: (value)')
    )
  })

  it('hands back the value itself, with what the schema does not declare', () => {
    const value = { blocks: [], other: 1 }

    expect(readAs(schema, value, 'a page template')).toBe(value)
  })
})

describe('withMethods', () => {
  interface Service {
    registerMany(): void
  }
  const schema = withMethods<Service>('registerMany')

  it('hands back a service that has the method, on its prototype too', () => {
    class Provider {
      registerMany() {}
    }
    const service = new Provider()

    expect(readAs(schema, service, 'a service')).toBe(service)
  })

  it.each([undefined, null, 'registerMany', {}, { registerMany: true }])(
    'refuses %j, which has no such method',
    (value) => {
      expect(() => readAs(schema, value, 'a service')).toThrow(
        'unexpected shape of a service: (value)'
      )
    }
  )
})
