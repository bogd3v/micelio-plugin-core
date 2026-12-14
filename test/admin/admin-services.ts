// The services of Strapi's admin, and of its i18n and upload plugins, that the browser suites call
// to set up their users, tokens, locales and files. `strapi.service` answers `any`: a suite asserts
// an admin service to one of these and calls it typed, and gives a plugin's to `service<...>` as its
// type argument. They declare what the suites pass and read, not the whole of each service.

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
  create(role: { name: string; description?: string; code?: string }): Promise<AdminRole>
  addPermissions(roleId: number, permissions: AdminPermission[]): Promise<unknown>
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
  }): Promise<{ id: number }>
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

/** `strapi.plugin('i18n').service('locales')`. */
export interface LocalesService {
  create(locale: { code: string; name: string }): Promise<unknown>
}

/** `strapi.plugin('upload').service('upload')`. */
export interface UploadService {
  upload(upload: {
    data: { fileInfo: { name: string; alternativeText: string } }
    files: { filepath: string; originalFilename: string; mimetype: string; size: number }
  }): Promise<{ id: number }[]>
}
