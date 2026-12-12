import { describe, expect, it } from 'vitest'
import { refusalOf } from '../admin/src/utils/builder/refusal'
import { outcomeOf } from '../admin/src/utils/fetchError'
import { transitionNotice } from '../admin/src/utils/review'
import { themeCards } from '../admin/src/utils/themes'
import { newThemeBehaviour } from './strapi/theme-site'

const PAGE = { uid: 'api::page.page', documentId: 'doc1', locale: 'en' }

// An optional field with no value is left out, never set to `undefined` (`exactOptionalPropertyTypes`).
describe('what the admin’s helpers answer with no value for an optional field', () => {
  it('leaves out the code and the detail a refusal lacks', () => {
    expect(outcomeOf({ data: { status: 409 } })).toStrictEqual({ ok: false })
  })

  it('leaves out the block a refused save does not name', () => {
    const error = { response: { data: { code: 'versionConflict', detail: 'Saved since' } } }
    expect(refusalOf(error)).toStrictEqual({ code: 'versionConflict', detail: 'Saved since' })
  })

  it('leaves out the target of a transition notice, and the preview path of one with a target', () => {
    const keys = (problem: unknown, page?: typeof PAGE) =>
      Object.keys(transitionNotice(problem, 'en', page)).sort()
    const plain = ['code', 'message', 'title', 'type', 'values']
    expect(keys({ code: 'seoInvalid' })).toStrictEqual(plain)
    expect(keys({ code: 'pageOverBudget' })).toStrictEqual(plain)
    expect(keys({ code: 'previewUnavailable', detail: 'No url' }, PAGE)).toStrictEqual(
      [...plain, 'previewPath'].sort()
    )
    const over = {
      code: 'pageOverBudget',
      budgetKb: 60,
      blocksKb: 146,
      overByKb: 86,
      blocks: [{ position: 2, id: 'scene', kb: 142 }],
    }
    expect(keys(over, PAGE)).toStrictEqual([...plain, 'target'].sort())
  })

  it('leaves out the report of a theme card whose version has none', () => {
    const { catalogue } = newThemeBehaviour()
    const { installed, registry, update } = themeCards({ ...catalogue, reports: [] }, null)
    const cards = [...installed, ...registry, ...update]
    expect(cards.length).toBeGreaterThan(2)
    expect(cards.filter((card) => 'report' in card)).toStrictEqual([])
  })
})
