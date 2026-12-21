import { describe, expect, it } from 'vitest'
import { svgRuleOf } from '../server/src/logo-svg/rules'

const NAMESPACE = 'xmlns="http://www.w3.org/2000/svg"'
const svg = (body: string, attributes = '') =>
  `<svg ${NAMESPACE} viewBox="0 0 8 8"${attributes}>${body}</svg>`

describe('svgRuleOf', () => {
  it.each([
    ['script', '<script>alert(1)</script>'],
    ['script', '<svg:script xmlns:svg="http://www.w3.org/2000/svg"/>'],
    ['script', '<g><g><script/></g></g>'],
    ['style', '<style>path{fill:red}</style>'],
    ['image', '<image href="/uploads/a.png"/>'],
    ['foreignObject', '<foreignObject><p>x</p></foreignObject>'],
    ['a', '<a href="https://example.com"><path d="M0 0"/></a>'],
    ['externalUse', '<use href="https://example.com/a.svg#b"/>'],
    ['externalUse', '<use href="other.svg#b"/>'],
    ['eventAttribute', '<path d="M0 0" onclick="alert(1)"/>'],
    ['eventAttribute', "<path d='M0 0'\n\tonLoad = 'alert(1)'/>"],
    ['xlinkHref', '<use xlink:href="#b"/>'],
    ['xlinkHref', '<use xmlns:x="http://www.w3.org/1999/xlink" x:href="#b"/>'],
    ['id', '<path id="b" d="M0 0"/>'],
    ['id', '<path xml:id="b" d="M0 0"/>'],
  ])('answers %s for %s', (rule, body) => {
    expect(svgRuleOf(svg(body))).toBe(rule)
  })

  it.each([
    '<feImage href="data:image/png;base64,AA=="/>',
    '<path fill="url(data:image/svg+xml,x)"/>',
    `<path style="fill:url( 'DATA:image/svg+xml,x')"/>`,
    '<feImage href="&#100;ata:image/png,x"/>',
    '<feImage href="&#x64;at&#10;a:image/png,x"/>',
    '<path style="fill:url(\\64 ata:image/png,x)"/>',
    '<path style="fill:url(da\\ta:image/png,x)"/>',
    '<animate attributeName="href" values="#a;data:image/png,x"/>',
  ])('answers dataUrl for %s', (body) => {
    expect(svgRuleOf(svg(body))).toBe('dataUrl')
  })

  it('checks the root element too', () => {
    expect(svgRuleOf(svg('', ' onload="alert(1)"'))).toBe('eventAttribute')
    expect(svgRuleOf(svg('', ' id="Layer_1"'))).toBe('id')
  })

  it('answers style for an xml-stylesheet instruction', () => {
    expect(svgRuleOf(`<?xml-stylesheet href="a.css"?>${svg('')}`)).toBe('style')
  })

  it.each([
    ['an empty file', ''],
    ['text', 'not an image'],
    ['another root', `<html ${NAMESPACE}></html>`],
    ['two roots', svg('') + svg('')],
    ['text before the root', `x${svg('')}`],
    ['text after the root', `${svg('')}x`],
    ['a closing tag of another element', `<svg ${NAMESPACE}><g></path></svg>`],
    ['an element left open', `<svg ${NAMESPACE}><g></svg>`],
    ['a file cut short', `<svg ${NAMESPACE}><path d="M0`],
    ['a comment left open', `<svg ${NAMESPACE}><!-- <script/></svg>`],
    ['a comment left open after the root', `${svg('')}<!-- `],
    ['an attribute with no quotes', svg('<path d=M0/>')],
    ['an attribute with no value', svg('<path hidden/>')],
    ['a repeated attribute', svg('<path d="a" d="b"/>')],
    ['a root without the SVG namespace', '<svg><path d="M0 0"/></svg>'],
    ['a root in another namespace', '<svg xmlns="http://www.w3.org/1999/xhtml"/>'],
    ['a prefixed root whose prefix has no namespace', `<s:svg ${NAMESPACE}/>`],
    ['a declaration that is not first', `\n<?xml version="1.0"?>${svg('')}`],
    ['a NUL', svg('\0')],
    ['an unknown reference', svg('<path d="&colon;"/>')],
    ['a bare ampersand', svg('<path d="a & b"/>')],
    ['a reference to no character', svg('<path d="&#0;"/>')],
    [
      'an entity, which could hide a script',
      `<!DOCTYPE svg [<!ENTITY x "<script/>">]>${svg('&x;')}`,
    ],
    ['an entity nothing uses', `<!DOCTYPE svg [<!ENTITY x "y">]>${svg('')}`],
    ['a document type after the root', `${svg('')}<!DOCTYPE svg>`],
  ])('answers notSvg for %s', (_, source) => {
    expect(svgRuleOf(source)).toBe('notSvg')
  })

  it('answers notSvg for a script that an encoding of several bytes hides', () => {
    // In Shift_JIS 0x83 0x5D is one character, so the CDATA section ends at the second `]]>`.
    const bytes = Buffer.from(
      `<?xml version="1.0" encoding="Shift_JIS"?>${svg('<desc><![CDATA[\x83]]><!-- ]]></desc><script>alert(1)</script><desc>--></desc>')}`,
      'latin1'
    )
    expect(svgRuleOf(new TextDecoder().decode(bytes))).toBe('notSvg')
  })

  it.each(['GBK', 'Big5', 'UTF-16', 'ISO-2022-JP', ''])('refuses the encoding "%s"', (encoding) => {
    expect(svgRuleOf(`<?xml version="1.0" encoding="${encoding}"?>${svg('')}`)).toBe('notSvg')
  })

  it.each(['UTF-8', 'utf-8', 'US-ASCII', 'ISO-8859-1'])('accepts the encoding "%s"', (encoding) => {
    const declaration = `<?xml version='1.0' encoding='${encoding}' standalone="no" ?>`
    expect(svgRuleOf(declaration + svg(''))).toBeNull()
  })

  it.each([
    [
      'shapes with colours and a size',
      svg('<path d="M0 0" fill="#5a5a5a"/>', ' width="8" height="8"'),
    ],
    [
      'a declaration, a plain document type and comments',
      `<?xml version="1.0"?>\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n<!-- <script/> -->${svg('')}\n`,
    ],
    [
      'a title and a CDATA section that name a script',
      svg('<title>&lt;script></title><desc><![CDATA[<script>]]></desc>'),
    ],
    ['a use of a fragment, and one of nothing', svg('<use href="#b"/><use/>')],
    ['a style attribute', svg('<path style="fill:url(#b);content:\\201C"/>')],
    ['a label that says data', svg('', ' aria-label="Sales data: 2026" data-name="Metadata: a"')],
    [
      'the XLink namespace with no reference',
      svg('', ' xmlns:xlink="http://www.w3.org/1999/xlink"'),
    ],
    ['a prefixed root', '<s:svg xmlns:s="http://www.w3.org/2000/svg"><s:path d="M0 0"/></s:svg>'],
    ['references of XML', svg('', ' aria-label="A &amp; B &#38; C"')],
  ])('accepts %s', (_, source) => {
    expect(svgRuleOf(source)).toBeNull()
  })

  it('reads a large file in one pass', () => {
    const path = `<path d="${'M0 0 '.repeat(400_000)}"/>`
    expect(svgRuleOf(svg(path + '<g>'.repeat(50_000) + '</g>'.repeat(50_000)))).toBeNull()
    expect(svgRuleOf(svg(`<path${' '.repeat(400_000)}`))).toBe('notSvg')
  })
})
