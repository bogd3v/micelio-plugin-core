// The services of Strapi's admin that the browser suites call to set up their users and tokens.
// `strapi.service` answers `any`: a suite asserts the service to one of these and calls it typed.
// They declare what the suites pass and read, not the whole of each service.

/** A role of the admin. */
export interface AdminRole {
  id: number
}

/** A permission to give a role. */
interface AdminPermission {
  action: string
  subject: string | null
  properties: Record<string, unknown>
  conditions: string[]
}

/** `strapi.service('admin::role')`. */
export interface AdminRoles {
  create(role: { name: string; description: string }): Promise<AdminRole>
  assignPermissions(roleId: number, permissions: AdminPermission[]): Promise<unknown>
}

/** `strapi.service('admin::user')`. */
export interface AdminUsers {
  create(user: {
    email: string
    firstname: string
    lastname: string
    password: string
    roles: number[]
    isActive: boolean
    preferedLanguage?: string | null
  }): Promise<unknown>
}

/** `strapi.service('admin::api-token')`. */
export interface AdminApiTokens {
  create(token: {
    name: string
    type: 'custom'
    lifespan: null
    permissions: string[]
  }): Promise<{ accessKey: string }>
}
