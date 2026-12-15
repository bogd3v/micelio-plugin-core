import type { Core } from '@strapi/strapi'
import { z } from 'zod'
import { readAs, withMethods } from '../utils/shape'

/**
 * Registers the permissions of the Export and import page, so a role can be given them in
 * Settings → Roles.
 *
 * @remarks
 * The super admin has them at once. The second lets an export hold personal data and is logged.
 */
export async function registerTransferPermissions(strapi: Core.Strapi): Promise<void> {
  const schema = z.looseObject({
    actionProvider: withMethods<{ registerMany(actions: object[]): Promise<void> }>('registerMany'),
  })
  const permissions = readAs(schema, strapi.service('admin::permission'), 'the permission service')
  await permissions.actionProvider.registerMany([
    {
      section: 'plugins',
      displayName: 'Export and import sites',
      uid: 'transfer',
      pluginName: 'micelio',
    },
    {
      section: 'plugins',
      displayName: 'Include personal data in an export',
      uid: 'transfer.personal',
      pluginName: 'micelio',
    },
  ])
}
