import type { Core } from '@strapi/strapi'
import { SEO_ATTRIBUTE, SEO_COMPONENT_UID, SEO_LIFTED_LIMITS } from '../constants/seo'

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

/** The attributes of a component, and the copy of them Strapi keeps of its schema. */
interface LimitedComponent {
  attributes?: Partial<Record<string, object>>
  __schema__?: { attributes?: Partial<Record<string, object>> }
}

/** Whether a content type schema has the SEO component of the host (`seo`, a `shared.seo` component). */
export function hasSeo(schema: { attributes?: object } | undefined): boolean {
  const attributes: Partial<Record<string, unknown>> = { ...schema?.attributes }
  const attribute = attributes[SEO_ATTRIBUTE]
  return (
    isObject(attribute) &&
    attribute.type === 'component' &&
    attribute.component === SEO_COMPONENT_UID
  )
}

/**
 * Takes the `maxLength` off the meta title and the meta description of the host's `shared.seo`,
 * so a counter can warn while the editor types and the save never refuses (`docs/guide/seo.md`).
 *
 * @remarks
 * Strapi enforces `maxLength` on a draft too. The limits are checked when the page leaves `draft`
 * instead (`checkSeoBeforeReview`). A host without the component is left as it is; it runs on
 * every boot and changes nothing the second time.
 */
export function liftSeoLimits(strapi: Core.Strapi): void {
  const components: Partial<Record<string, LimitedComponent>> = { ...strapi.components }
  const component = components[SEO_COMPONENT_UID]
  for (const attributes of [component?.attributes, component?.__schema__?.attributes]) {
    for (const name of SEO_LIFTED_LIMITS) {
      const attribute: { maxLength?: unknown } | undefined = attributes?.[name]
      if (attribute) delete attribute.maxLength
    }
  }
}
