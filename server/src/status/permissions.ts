import type { Core } from '@strapi/strapi'
import { z } from 'zod'
import { readAs, withMethods } from '../utils/shape'

/**
 * Registers the permission of the status page, so a role can be given it in Settings → Roles.
 *
 * @remarks
 * The super admin has it at once. The page reads the host's configuration (database client,
 * middlewares, frontends), which an author or an editor does not need.
 */
export async function registerStatusPermission(strapi: Core.Strapi): Promise<void> {
  const schema = z.looseObject({
    actionProvider: withMethods<{ registerMany(actions: object[]): Promise<void> }>('registerMany'),
  })
  const permissions = readAs(schema, strapi.service('admin::permission'), 'the permission service')
  await permissions.actionProvider.registerMany([
    {
      section: 'plugins',
      displayName: 'Read the Micelio status page',
      uid: 'status.read',
      pluginName: 'micelio',
    },
  ])
}
