import { Button, Flex, useNotifyAT } from '@strapi/design-system'

import type { StatusReport } from '../../../../server/src/types/status'
import { useMessages } from '../../messages'
import { diagnosticsText } from '../../utils/diagnostics'

/** Copies the diagnostics of the page for a support request. */
export function DiagnosticsButton({ report }: { report: StatusReport }) {
  const { t } = useMessages()
  const { notifyStatus, notifyAlert } = useNotifyAT()
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(diagnosticsText(report))
      notifyStatus(t('status.diagnostics.copied'))
    } catch {
      // Clipboard access can be refused (an insecure origin, a browser setting): say so.
      notifyAlert(t('status.diagnostics.failed'))
    }
  }
  return (
    <Flex>
      <Button variant="tertiary" size="S" onClick={copy}>
        {t('status.diagnostics.copy')}
      </Button>
    </Flex>
  )
}
