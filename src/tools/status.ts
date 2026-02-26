/**
 * clawswap_status tool handler.
 * Check the status of a previously initiated bridge.
 */

import type { ClawSwapClient } from '@clawswap/sdk';
import type { ToolResult } from '../errors.js';
import { formatError } from '../errors.js';

interface StatusParams {
  requestId: string;
}

export function createStatusHandler(client: ClawSwapClient) {
  return async (params: StatusParams): Promise<ToolResult> => {
    try {
      const status = await client.getStatus(params.requestId);

      const summaryMap: Record<string, string> = {
        completed: `Your bridge is complete. ${status.outputAmount} tokens arrived on ${status.destinationChain}.`,
        failed: `Your bridge failed.`,
        pending: `Your bridge is in progress (status: pending). Check again shortly.`,
        submitted: `Your bridge transaction has been submitted. Waiting for confirmation.`,
        filling: `Your bridge is being filled by the relay. Almost there.`,
      };

      const summary = summaryMap[status.status] || `Bridge status: ${status.status}`;

      return {
        status: status.status === 'completed' ? 'completed' : (status.status === 'failed' ? 'failed' as any : 'pending'),
        summary,
        details: {
          requestId: status.requestId,
          status: status.status,
          sourceChain: status.sourceChain,
          destinationChain: status.destinationChain,
          outputAmount: status.outputAmount,
          ...(status.sourceTxHash && { sourceTxHash: status.sourceTxHash }),
          ...(status.destinationTxHash && { destinationTxHash: status.destinationTxHash }),
          ...(status.completedAt && { completedAt: status.completedAt }),
        },
      };
    } catch (err) {
      return formatError(err);
    }
  };
}
