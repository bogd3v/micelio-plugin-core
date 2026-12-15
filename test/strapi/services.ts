// What the suites read from Strapi's services. `strapi.service(uid)` and `plugin(id).service(name)`
// answer `any` (Strapi types a service by the project's generated registry, which the test app
// does not carry), so each suite takes a service through one of these functions and reads it typed.

import type { Core } from '@strapi/strapi'
import type { SiteExportService } from '../../server/src/services/site-export'
import type { TransitionsService } from '../../server/src/services/transitions'

/** An API token, as `admin::api-token` answers it. */
interface ApiToken {
  id: number
  accessKey: string
}

/** What a role is granted or what a record is made from: Strapi checks the fields itself. */
type Data = Record<string, unknown>

/** The methods of Strapi's admin services the suites call. */
export interface AdminServices {
  'admin::api-token': {
    create(data: Data): Promise<ApiToken>
    revoke(id: number): Promise<unknown>
  }
  'admin::user': {
    create(data: Data): Promise<{ id: number }>
  }
  'admin::role': {
    create(data: Data): Promise<{ id: number }>
    assignPermissions(roleId: number, permissions: object[]): Promise<unknown>
    addPermissions(roleId: number, permissions: object[]): Promise<unknown>
  }
  'admin::permission': {
    actionProvider: { values(): { actionId: string }[] }
  }
}

/** The services of this plugin, by name. */
export interface MicelioServices {
  siteExport: SiteExportService
  transitions: TransitionsService
}

/** The method of the i18n plugin's `locales` service the suites call. */
export interface LocalesService {
  create(data: { code: string; name: string }): Promise<unknown>
}

/** An admin service of Strapi, typed. */
export function adminService<K extends keyof AdminServices>(
  strapi: Core.Strapi,
  uid: K
): AdminServices[K] {
  return strapi.service(uid) as AdminServices[K]
}

/** A service of the `micelio` plugin, typed. */
export function micelioService<K extends keyof MicelioServices>(
  strapi: Core.Strapi,
  name: K
): MicelioServices[K] {
  return strapi.plugin('micelio').service<MicelioServices[K]>(name)
}

/** The i18n plugin's `locales` service, typed. */
export function localesService(strapi: Core.Strapi): LocalesService {
  return strapi.plugin('i18n').service<LocalesService>('locales')
}

/** The method of the upload plugin's `upload` service the suites call. */
export interface UploadService {
  upload(request: object): Promise<{ id: number; url: string }[]>
}

/** The upload plugin's `upload` service, typed. */
export function uploadService(strapi: Core.Strapi): UploadService {
  return strapi.plugin('upload').service<UploadService>('upload')
}
