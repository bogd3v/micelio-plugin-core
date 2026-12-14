// What a browser suite reads from the page inside `evaluate` and `evaluateAll`. The suites are
// type-checked without the DOM globals, so a callback's element is `any` unless it is annotated.
// These are types and not functions: Playwright sends the callback's source to the browser, where
// nothing of this module exists. They declare the members the suites read; add one when a suite
// reads another.

/** The box `getBoundingClientRect` answers, in CSS pixels. */
interface PageRect {
  readonly x: number
  readonly y: number
  readonly top: number
  readonly bottom: number
  readonly left: number
  readonly right: number
  readonly width: number
  readonly height: number
}

/** The properties of a computed style the suites read, each as the browser spells its value. */
interface PageStyle {
  readonly backgroundColor: string
  readonly borderBottom: string
  readonly borderRightWidth: string
  readonly borderTopColor: string
  readonly borderTopLeftRadius: string
  readonly borderTopStyle: string
  readonly borderTopWidth: string
  readonly color: string
  readonly content: string
  readonly fill: string
  readonly fontFamily: string
  readonly fontSize: string
  readonly fontWeight: string
  readonly height: string
  readonly letterSpacing: string
  readonly lineHeight: string
  readonly outlineOffset: string
  readonly outlineStyle: string
  readonly position: string
  readonly right: string
  readonly textAlign: string
  readonly textTransform: string
  readonly width: string
  getPropertyValue(name: string): string
}

/** What `querySelectorAll` answers: a list to spread or count, not an array. */
type PageList = Iterable<PageElement> & { readonly length: number }

/** An element of the page. */
export interface PageElement {
  readonly ownerDocument: PageDocument
  readonly tagName: string
  readonly textContent: string | null
  readonly ariaSelected: string | null
  readonly parentElement: PageElement | null
  readonly firstElementChild: PageElement | null
  readonly previousElementSibling: PageElement | null
  readonly nextElementSibling: PageElement | null
  readonly children: { readonly length: number }
  readonly scrollTop: number
  readonly scrollHeight: number
  readonly clientHeight: number
  contains(other: PageElement): boolean
  scrollTo(x: number, y: number): void
  getAttribute(name: string): string | null
  setAttribute(name: string, value: string): void
  closest(selector: string): PageElement | null
  querySelector(selector: string): PageElement | null
  querySelectorAll(selector: string): PageList
  getBoundingClientRect(): PageRect
}

/** The document an element belongs to. */
interface PageDocument {
  readonly defaultView: PageView | null
  readonly activeElement: PageElement | null
  elementFromPoint(x: number, y: number): PageElement | null
  createTreeWalker(
    root: PageElement,
    whatToShow: number
  ): { nextNode(): { readonly textContent: string | null } | null }
}

/** The window of a document. */
interface PageView {
  readonly innerHeight: number
  getComputedStyle(element: PageElement, pseudoElement?: string): PageStyle
}
