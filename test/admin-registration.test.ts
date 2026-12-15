import { describe, expect, it, vi } from 'vitest'
import {
  addToContentManager,
  translationsOf,
  type EditViewAdditions,
} from '../admin/src/utils/registration'

// The admin app as `bootstrap` gets it: the Content Manager's `apis`.
const hostOf = (apis: Record<string, unknown>) => ({
  getPlugin: (name: string) => {
    expect(name).toBe('content-manager')
    return { apis }
  },
})

const ADDITIONS: EditViewAdditions = {
  headerActions: () => Promise.resolve(['PreviewHeaderAction', 'NewFromTemplateAction']),
  sidePanels: () => Promise.resolve(['EditorialPanel', 'CostPanel']),
}

describe('what the admin entry registers', () => {
  it('adds the header actions, then the side panels in their order', async () => {
    const addDocumentHeaderAction = vi.fn()
    const addEditViewSidePanel = vi.fn()
    await addToContentManager(hostOf({ addDocumentHeaderAction, addEditViewSidePanel }), ADDITIONS)
    expect(addDocumentHeaderAction).toHaveBeenCalledExactlyOnceWith([
      'PreviewHeaderAction',
      'NewFromTemplateAction',
    ])
    expect(addEditViewSidePanel).toHaveBeenCalledExactlyOnceWith(['EditorialPanel', 'CostPanel'])
  })

  it('adds nothing, and loads nothing, to a Content Manager that offers no header actions', async () => {
    const addEditViewSidePanel = vi.fn()
    const headerActions = vi.fn(ADDITIONS.headerActions)
    await addToContentManager(
      hostOf({ addDocumentHeaderAction: 'not a function', addEditViewSidePanel }),
      { ...ADDITIONS, headerActions }
    )
    expect(headerActions).not.toHaveBeenCalled()
    expect(addEditViewSidePanel).not.toHaveBeenCalled()
  })

  it('adds the actions alone to a Content Manager that offers no side panels', async () => {
    const addDocumentHeaderAction = vi.fn()
    const sidePanels = vi.fn(ADDITIONS.sidePanels)
    await addToContentManager(hostOf({ addDocumentHeaderAction }), { ...ADDITIONS, sidePanels })
    expect(addDocumentHeaderAction).toHaveBeenCalledOnce()
    expect(sidePanels).not.toHaveBeenCalled()
  })

  it('gives the translations of each locale it has, prefixed, and none for another', async () => {
    const es = await translationsOf('es')
    expect(es.locale).toBe('es')
    expect(es.data['micelio.plugin.name']).toBe('Micelio')
    expect(Object.keys(es.data).every((key) => key.startsWith('micelio.'))).toBe(true)
    expect(await translationsOf('fr')).toEqual({ data: {}, locale: 'fr' })
    expect(await translationsOf('constructor')).toEqual({ data: {}, locale: 'constructor' })
  })
})
