import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { BLOCKS } from '../contract/blocks'

// The two dynamic zones of the fixture types of compose.dev.yml (docker/cms/) are written by hand.
// The frontend names every block it renders in its populate, and the CMS refuses a draft read that
// names a component the zone lacks, so each zone follows the catalogue.

const require = createRequire(import.meta.url)

interface Zone {
  /** The schema file to change, from the repository's root. */
  file: string
  attribute: string
  group: 'section' | 'article'
  /** What the zone holds besides the blocks of its group, each with the reason. */
  extras: Record<string, string>
}

const PAGE: Zone = {
  file: 'docker/cms/src/api/page/content-types/page/schema.js',
  attribute: 'sections',
  group: 'section',
  extras: {
    'section.rich-text': 'no block of the catalogue any more; it stays until the cut-over',
    'shared.playground': 'an article block, here so the builder shows both kinds of island',
  },
}

const ARTICLE: Zone = {
  file: 'docker/cms/src/api/article/content-types/article/schema.js',
  attribute: 'blocks',
  group: 'article',
  extras: {
    'shared.slider':
      'no block of the catalogue since micelio-plugin-core#310; it stays until micelio-cms retires it',
  },
}

function componentsOf({ file, attribute }: Zone): string[] {
  return (require(`../${file}`) as { attributes: Record<string, { components: string[] }> })
    .attributes[attribute]!.components
}

/** One line for each component the zone lacks, and for each it holds that nothing asks for. */
function problems({ file, attribute, group, extras }: Zone, components: string[]): string[] {
  const expected = [
    ...BLOCKS.filter((block) => block.group === group || block.group === 'both').map(
      (block) => block.schema.component
    ),
    ...Object.keys(extras),
  ]
  return [
    ...expected
      .filter((component) => !components.includes(component))
      .map((component) => `${file}: add ${component} to ${attribute}`),
    ...components
      .filter((component) => !expected.includes(component))
      .map(
        (component) =>
          `${file}: ${component} in ${attribute} is no block of the zone and no named extra`
      ),
  ]
}

describe('the dynamic zones of compose.dev.yml', () => {
  it('the page of the dev stack holds every block of the catalogue a page may hold, and the named extras', () => {
    expect(problems(PAGE, componentsOf(PAGE))).toEqual([])
  })

  it('the article of the dev stack holds every block of the catalogue an article may hold, and the named extras', () => {
    expect(problems(ARTICLE, componentsOf(ARTICLE))).toEqual([])
  })

  it('names the block and the schema file when a zone lacks a block', () => {
    for (const zone of [PAGE, ARTICLE]) {
      const lacking = componentsOf(zone).filter((component) => component !== 'shared.rich-text')
      expect(problems(zone, lacking)).toContain(
        `${zone.file}: add shared.rich-text to ${zone.attribute}`
      )
    }
  })

  it('names the component and the schema file when a zone holds an unknown extra', () => {
    for (const zone of [PAGE, ARTICLE]) {
      expect(problems(zone, [...componentsOf(zone), 'shared.unknown'])).toContain(
        `${zone.file}: shared.unknown in ${zone.attribute} is no block of the zone and no named extra`
      )
    }
  })
})
