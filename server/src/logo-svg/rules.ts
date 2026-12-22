/** The component of the `logo-cloud` block, whose `logos` are the logos. */
const LOGO_CLOUD = 'section.logo-cloud'

/** The component of the `feature-grid` block, whose `items` have the `badges`. */
const FEATURE_GRID = 'section.feature-grid'

/**
 * The rule the SVG image of a logo or of a badge breaks: the element rules of ADR-0021, section 4
 * (`a` is a link element, `externalUse` a `<use>` of anything but a fragment of the file), `notSvg`
 * for a file that does not parse as SVG and `unreadable` for one whose bytes cannot be read, neither
 * of which can be checked.
 */
export type LogoSvgRule =
  | 'script'
  | 'style'
  | 'image'
  | 'foreignObject'
  | 'a'
  | 'externalUse'
  | 'eventAttribute'
  | 'xlinkHref'
  | 'dataUrl'
  | 'id'
  | 'notSvg'
  | 'unreadable'

/** Where the block of an image is. */
interface BlockPlace {
  /** The dynamic zone that holds the block. */
  zone: string
  /** The block's position in its zone, from 0. */
  position: number
}

/** Where a logo is. */
interface LogoPlace extends BlockPlace {
  /** The `id` of the block in the catalogue. */
  block: 'logo-cloud'
  /** The logo's position in the block's `logos`, from 0. */
  item: number
}

/** Where a badge is. */
interface BadgePlace extends BlockPlace {
  /** The `id` of the block in the catalogue. */
  block: 'feature-grid'
  /** The position in the block's `items` of the item that has the badge, from 0. */
  item: number
  /** The badge's position in the item's `badges`, from 0. */
  badge: number
}

/** A logo or a badge whose SVG image a save refuses: where it is and the rule its image breaks. */
export type LogoSvgViolation = (LogoPlace | BadgePlace) & { rule: LogoSvgRule }

/** The image of a logo or of a badge in a save, as written, with where it is. */
interface PlacedImage {
  place: LogoPlace | BadgePlace
  image: unknown
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

/**
 * The images a save checks, in their order: the `image` of each logo of the `logo-cloud` blocks and
 * the `customIcon` of each badge of the `feature-grid` blocks.
 */
export function imagesIn(zones: Readonly<Record<string, readonly unknown[]>>): PlacedImage[] {
  return Object.entries(zones).flatMap(([zone, components]) =>
    components.flatMap((component, position): PlacedImage[] => {
      if (!isRecord(component)) return []
      if (component.__component === LOGO_CLOUD) return logosOf(component, { zone, position })
      if (component.__component === FEATURE_GRID) return badgesOf(component, { zone, position })
      return []
    })
  )
}

const logosOf = (component: Record<string, unknown>, at: BlockPlace): PlacedImage[] =>
  listOf(component.logos).flatMap((logo, item) =>
    isRecord(logo) ? [{ place: { ...at, block: 'logo-cloud', item }, image: logo.image }] : []
  )

const badgesOf = (component: Record<string, unknown>, at: BlockPlace): PlacedImage[] =>
  listOf(component.items).flatMap((feature, item) =>
    (isRecord(feature) ? listOf(feature.badges) : []).flatMap((entry, badge) =>
      isRecord(entry)
        ? [{ place: { ...at, block: 'feature-grid', item, badge }, image: entry.customIcon }]
        : []
    )
  )

/** The elements an image may not have, by their name in lower case. */
const REFUSED_ELEMENTS: ReadonlyMap<string, LogoSvgRule> = new Map([
  ['script', 'script'],
  ['style', 'style'],
  ['image', 'image'],
  ['foreignobject', 'foreignObject'],
  ['a', 'a'],
])

/** The five references XML defines without a document type. */
const NAMED_REFERENCES: ReadonlyMap<string, string> = new Map([
  ['lt', '<'],
  ['gt', '>'],
  ['amp', '&'],
  ['quot', '"'],
  ['apos', "'"],
])

const MAX_CODE_POINT = 0x10ffff
const CONTROL_CHARACTER = /[^\P{Cc}\t\n\r]/u
// A document type that declares nothing: an entity or a default attribute could hide a script.
const DOCTYPE = /<!DOCTYPE\s[^<>[\]]*>/y
// The XML declaration, with an encoding whose every ASCII byte is that character. In others, such as
// Shift_JIS, the second byte of a character can be a `]`, so markup would end in another place.
const XML_DECLARATION =
  /<\?xml\s+version\s*=\s*["']1\.\d["'](?:\s+encoding\s*=\s*["'](?:utf-8|us-ascii|iso-8859-1)["'])?(?:\s+standalone\s*=\s*["'](?:yes|no)["'])?\s*\?>/iy
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'
const TAG_NAME = /<(\/?)([^\s/>=<"'!?&]+)/y
const ATTRIBUTE = /\s+([^\s/>=<"'&]+)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y
const TAG_END = /\s*(\/?)>/y
// Where a URL may start in an attribute: the value, a `url()`, a quoted string of CSS, or the next
// value of an animation. Prose such as `aria-label="Sales data: 2026"` is not one.
const DATA_URL = /(?:^|[;"']|url\()\s*data:/i

/**
 * The first rule of ADR-0021, section 4, that an SVG file breaks, in the order of the document;
 * `null` when it keeps them all.
 *
 * @remarks
 * Only the element rules are checked, not those of a glyph (its `viewBox`, colours and size): the
 * image of a logo or of a badge is a brand's own mark. A name is compared without its namespace
 * prefix and in lower case, so `<svg:script>` is a script. What an XML parser could read in another way than this one is
 * `notSvg`: markup that is not well formed, a control character, an unknown reference, a document
 * type with declarations, or a declared encoding other than UTF-8, US-ASCII or ISO-8859-1. So is a
 * root outside the SVG namespace, which no browser draws. An `xml-stylesheet` instruction is a style.
 */
export function svgRuleOf(source: string): LogoSvgRule | null {
  if (CONTROL_CHARACTER.test(source)) return 'notSvg'
  const open: string[] = []
  let hasRoot = false
  let at = 0
  for (;;) {
    const next = source.indexOf('<', at)
    const text = source.slice(at, next === -1 ? undefined : next)
    if (open.length === 0 && text.trim() !== '') return 'notSvg'
    if (next === -1) return hasRoot && open.length === 0 ? null : 'notSvg'

    const skipped = endOfMarkup(source, next, hasRoot)
    if (typeof skipped === 'string') return skipped
    if (skipped !== undefined) {
      at = skipped
      continue
    }

    const tag = readTag(source, next)
    if (!tag) return 'notSvg'
    at = tag.end
    if (tag.isClosing) {
      if (open.pop() !== tag.name) return 'notSvg'
      continue
    }
    if (open.length === 0) {
      if (hasRoot || !isSvgRoot(tag)) return 'notSvg'
      hasRoot = true
    }
    const rule = ruleOfElement(tag)
    if (rule) return rule
    if (!tag.isEmpty) open.push(tag.name)
  }
}

interface Tag {
  name: string
  attributes: [name: string, value: string][]
  isClosing: boolean
  isEmpty: boolean
  /** Where the source goes on after it. */
  end: number
}

// The end of a comment, a CDATA section, an instruction or the document type that starts at `at`,
// or the rule it breaks; `undefined` when a tag starts there.
function endOfMarkup(
  source: string,
  at: number,
  hasRoot: boolean
): number | LogoSvgRule | undefined {
  const after = (start: string, end: string): number | 'notSvg' => {
    const found = source.indexOf(end, at + start.length)
    return found === -1 ? 'notSvg' : found + end.length
  }
  if (source.startsWith('<!--', at)) return after('<!--', '-->')
  if (source.startsWith('<![CDATA[', at)) return after('<![CDATA[', ']]>')
  if (source.startsWith('<?xml-stylesheet', at)) return 'style'
  if (/^<\?xml\s/i.test(source.slice(at, at + 6))) {
    const declaration = at === 0 ? matchAt(XML_DECLARATION, source, at) : null
    return declaration ? at + declaration[0].length : 'notSvg'
  }
  if (source.startsWith('<?', at)) return after('<?', '?>')
  if (!source.startsWith('<!', at)) return undefined
  const doctype = matchAt(DOCTYPE, source, at)
  return doctype && !hasRoot ? at + doctype[0].length : 'notSvg'
}

function readTag(source: string, at: number): Tag | null {
  const start = matchAt(TAG_NAME, source, at)
  if (!start) return null
  let end = at + start[0].length
  const attributes: Tag['attributes'] = []
  const names = new Set<string>()
  for (
    let found = matchAt(ATTRIBUTE, source, end);
    found;
    found = matchAt(ATTRIBUTE, source, end)
  ) {
    const value = decode(found[2] ?? found[3] ?? '')
    const name = found[1] ?? ''
    if (value === null || names.has(name)) return null
    names.add(name)
    attributes.push([name.toLowerCase(), value])
    end += found[0].length
  }
  const close = matchAt(TAG_END, source, end)
  if (!close) return null
  return {
    name: start[2] ?? '',
    attributes,
    isClosing: start[1] === '/',
    isEmpty: close[1] === '/',
    end: end + close[0].length,
  }
}

// An `svg` element whose prefix, or lack of one, is bound to the SVG namespace.
function isSvgRoot({ name, attributes }: Tag): boolean {
  const colon = name.indexOf(':')
  const binding = colon === -1 ? 'xmlns' : `xmlns:${name.slice(0, colon).toLowerCase()}`
  return (
    localNameOf(name) === 'svg' &&
    attributes.some(([attribute, value]) => attribute === binding && value === SVG_NAMESPACE)
  )
}

function ruleOfElement({ name, attributes }: Tag): LogoSvgRule | null {
  const element = localNameOf(name)
  const refused = REFUSED_ELEMENTS.get(element)
  if (refused) return refused
  for (const [attribute, value] of attributes) {
    // Any prefix: a file may bind another one to the XLink namespace.
    if (attribute.endsWith(':href')) return 'xlinkHref'
    if (attribute === 'id' || attribute === 'xml:id') return 'id'
    if (attribute.startsWith('on')) return 'eventAttribute'
    if (hasDataUrl(value)) return 'dataUrl'
    if (element === 'use' && attribute === 'href' && !value.trim().startsWith('#')) {
      return 'externalUse'
    }
  }
  return null
}

const localNameOf = (name: string): string => name.slice(name.indexOf(':') + 1).toLowerCase()

// A URL parser drops tabs and line ends inside a URL, and CSS reads its escapes.
function hasDataUrl(value: string): boolean {
  const url = value.replace(/[\t\n\r]/g, '')
  return DATA_URL.test(url) || (url.includes('\\') && DATA_URL.test(withoutCssEscapes(url)))
}

function withoutCssEscapes(value: string): string {
  return value.replace(
    /\\(?:([0-9a-f]{1,6}) ?|(.))/gi,
    (_, hex: string | undefined, character: string | undefined) =>
      hex === undefined ? (character ?? '') : (characterOf(Number.parseInt(hex, 16)) ?? '')
  )
}

// The value of an attribute with its references read, or `null` for one XML does not define.
function decode(raw: string): string | null {
  if (!raw.includes('&')) return raw
  let isKnown = true
  const value = raw.replace(/&([^&;]*;?)/g, (_, body: string) => {
    const character = referenceOf(body)
    if (character === undefined) isKnown = false
    return character ?? ''
  })
  return isKnown ? value : null
}

function referenceOf(body: string): string | undefined {
  if (!body.endsWith(';')) return undefined
  const name = body.slice(0, -1)
  const [, hex, decimal] = /^#(?:x([0-9a-f]+)|([0-9]+))$/i.exec(name) ?? []
  if (hex !== undefined) return characterOf(Number.parseInt(hex, 16))
  if (decimal !== undefined) return characterOf(Number.parseInt(decimal, 10))
  return NAMED_REFERENCES.get(name)
}

function characterOf(code: number): string | undefined {
  return code > 0 && code <= MAX_CODE_POINT ? String.fromCodePoint(code) : undefined
}

function matchAt(pattern: RegExp, source: string, at: number): RegExpExecArray | null {
  pattern.lastIndex = at
  return pattern.exec(source)
}
