/**
 * Whether a field is the `currency` of a plan (`section.plan`): a `string` that holds an ISO 4217
 * code, so a page template treats it as a setting, like an `enumeration`, and never as a sample
 * text. The rules of page templates and the builder's panel both ask here.
 *
 * @param component - The UID of the component the field belongs to.
 */
export function isCode(component: string, name: string): boolean {
  return component === 'section.plan' && name === 'currency'
}
