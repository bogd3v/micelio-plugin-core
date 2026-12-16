import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { encode, type SourceMapSegment } from '@jridgewell/sourcemap-codec'
import { afterAll, describe, expect, it } from 'vitest'
import { entryOf } from './element'

// `scripts/blocks/cost.mjs` on a build made here: one chunk in which each source file the script
// lists contributes one known line, so the bytes of a block name the files the script counts for it.
const SCRIPT = join(__dirname, '../scripts/blocks/cost.mjs')
const SOURCES = [
  ...new Set(
    readFileSync(SCRIPT, 'utf8').match(/(components|composables|helpers)\/[\w/]+\.(vue|ts)/g)
  ),
]
const ICON_FILES = ['components/myc/MycIcon.vue', 'composables/useIconSprite.ts']
const CODE_FILES = [
  'components/myc/MycCodeBlock.vue',
  'helpers/code.ts',
  'components/strapi/CodeBlock.vue',
  'components/section/SectionCode.vue',
]
const FILES = [...new Set([...SOURCES, ...ICON_FILES, ...CODE_FILES])]
const lineOf = (file: string) => `export const made="${file}";`
const gzip = (text: string) => gzipSync(text).length

const dir = mkdtempSync(join(tmpdir(), 'blocks-cost-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

// The CSS of the build and the `scriptGzKb` of the lightbox budget: the first case's by default.
const CSS = '.myc-code{a:b}.myc-code-line{c:d}.myc-codex{e:f}'

function measure(
  css = CSS,
  lightboxKb = 1
): Record<string, { x: { css: number; js: number; island?: number } }> {
  const nuxt = join(dir, '_nuxt')
  mkdirSync(nuxt, { recursive: true })
  writeFileSync(join(nuxt, 'a.js'), FILES.map(lineOf).join('\n'))
  const mappings: SourceMapSegment[][] = FILES.map((_, index) => [[0, index, 0, 0]])
  writeFileSync(
    join(nuxt, 'a.js.map'),
    JSON.stringify({
      sources: FILES.map((file) => `../../app/${file}`),
      mappings: encode(mappings),
    })
  )
  writeFileSync(join(nuxt, 'a.css'), css)
  const islands = join(dir, 'islands.json')
  writeFileSync(
    islands,
    JSON.stringify({
      islands: {
        scene: { scriptGzKb: 1 },
        playground: { scriptGzKb: 1 },
        lightbox: { scriptGzKb: lightboxKb },
      },
    })
  )
  const out = execFileSync(
    process.execPath,
    [SCRIPT, '--build', `x=${dir}`, '--islands', `x=${islands}`],
    { encoding: 'utf8' }
  )
  return (JSON.parse(out) as { byTheme: ReturnType<typeof measure> }).byTheme
}

describe('the measuring script of the block costs', () => {
  it('counts the icon component and the sprite composable for the blocks with links, and measures code', () => {
    const measured = measure()
    const bytes = (...files: string[]) => gzip(files.map(lineOf).join(''))
    const section = (name: string) => `components/section/Section${name}.vue`
    const [head, link, media] = [section('Head'), section('Link'), section('Media')]

    expect(entryOf(measured, 'hero').x.js).toBe(
      bytes(section('Hero'), head, link, media, ...ICON_FILES)
    )
    expect(entryOf(measured, 'media-showcase').x.js).toBe(
      bytes(section('MediaShowcase'), link, media, ...ICON_FILES)
    )
    expect(entryOf(measured, 'cta').x.js).toBe(bytes(section('Cta'), head, link, ...ICON_FILES))
    expect(entryOf(measured, 'pricing').x.js).toBe(
      bytes(section('Pricing'), head, link, ...ICON_FILES)
    )
    expect(entryOf(measured, 'code').x).toEqual({
      css: gzip('.myc-code{a:b}.myc-code-line{c:d}'),
      js: bytes(...CODE_FILES),
    })
  })

  it('measures gallery with its slider, its figure credit, its helpers and the lightbox budget', () => {
    const own = [
      '[data-section=gallery] .a{a:b}',
      '.myc-slider{c:d}',
      '.myc-slider-dot{e:f}',
      'micelio-lightbox{g:h}',
      'micelio-lightbox dialog{i:j}',
    ]
    // Not the gallery's: another section, a class that only starts like the slider's, and the
    // classes every section shares.
    const others = ['[data-section=hero]{k:l}', '.myc-sliderx{m:n}', '.myc-section{o:p}']
    const measured = measure([...own, ...others].join(''), 1.53)
    const bytes = (...files: string[]) => gzip(files.map(lineOf).join(''))

    expect(entryOf(measured, 'gallery').x).toEqual({
      css: gzip(own.join('')),
      js: bytes(
        'components/section/SectionGallery.vue',
        'components/section/SectionGallerySlider.vue',
        'components/section/SectionHead.vue',
        'components/section/SectionMedia.vue',
        'components/myc/MycFigureCredit.vue',
        'helpers/figures.ts',
        'helpers/gallery.ts'
      ),
      // The `scriptGzKb` of the `lightbox` budget, in bytes: 1.53 KB is 1567 B.
      island: 1567,
    })
  })
})
