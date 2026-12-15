import type { Core } from '@strapi/strapi'
import { z } from 'zod'
import { readAs, withMethods } from '../utils/shape'

/**
 * Registers the permission to ask for a preview URL, so a role can be given it in Settings → Roles.
 *
 * @remarks
 * The super admin has it at once. The route also needs the permission to read the document, so a
 * role previews only what it may read.
 */
export async function registerPreviewPermission(strapi: Core.Strapi): Promise<void> {
  const schema = z.looseObject({
    actionProvider: withMethods<{ registerMany(actions: object[]): Promise<void> }>('registerMany'),
  })
  const permissions = readAs(schema, strapi.service('admin::permission'), 'the permission service')
  await permissions.actionProvider.registerMany([
    {
      section: 'plugins',
      displayName: 'Preview drafts on the frontend',
      uid: 'preview',
      pluginName: 'micelio',
    },
  ])
}
