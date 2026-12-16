import { factories } from '@strapi/strapi'
import { SITE_UID } from '../constants/site'
import { REUSABLE_BLOCK_UID } from '../constants/reusable-blocks'
import { CATEGORY_UID, TAG_UID } from '../constants/taxonomy'
import about from './about'
import blocks from './blocks'
import blockSettings from './block-settings'
import budget from './budget'
import entries from './entries'
import pageTemplates from './page-templates'
import preview from './preview'
import redirects from './redirects'
import reusableBlocks from './reusable-blocks'
import extensions from './extensions'
import icons from './icons'
import status from './status'
import themes from './themes'
import transfers from './transfers'
import transitions from './transitions'

export default {
  site: factories.createCoreController(SITE_UID),
  category: factories.createCoreController(CATEGORY_UID),
  tag: factories.createCoreController(TAG_UID),
  'reusable-block': factories.createCoreController(REUSABLE_BLOCK_UID),
  blocks,
  blockSettings,
  pageTemplates,
  budget,
  transitions,
  status,
  preview,
  redirects,
  reusableBlocks,
  extensions,
  transfers,
  about,
  icons,
  entries,
  themes,
}
