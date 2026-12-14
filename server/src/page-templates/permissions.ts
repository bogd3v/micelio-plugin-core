import type { Core } from '@strapi/strapi'
import { z } from 'zod'
import { readAs, withMethods } from '../utils/shape'

/**
 * Registers the permission to manage page templates, so a role can be given it in Settings → Roles.
 *
 * @remarks
 * The super admin has it at once. It lets a role save a page as a template, export and import
 * templates: what every editor of the site may start a page from, so it is a grant of its own.
 */
export async function registerTemplatesPermission(strapi: Core.Strapi): Promise<void> {
  const schema = z.looseObject({
    actionProvider: withMethods<{ registerMany(actions: object[]): Promise<void> }>('registerMany'),
  })
  const permissions = readAs(schema, strapi.service('admin::permission'), 'the permission service')
  await permissions.actionProvider.registerMany([
    {
      section: 'plugins',
      displayName: 'Manage the page templates of a site',
      uid: 'templates.manage',
      pluginName: 'micelio',
    },
  ])
}
