/**
 * Agent-friendly error formatting.
 * Translates internal errors into structured JSON that agents can relay to users.
 * Tool handlers never throw — they always return structured responses.
 */

import { ClawSwapError, TimeoutError } from '@clawswap/sdk';

export interface ToolSuccess {
  status: 'completed' | 'pending';
  summary: string;
  details: Record<string, unknown>;
}

export interface ToolError {
  status: 'failed';
  error: string;
  message: string;
  suggestion?: string;
}

export type ToolResult = ToolSuccess | ToolError;

/**
 * Wrap a ToolResult into the MCP tool response format.
 */
export function formatToolResult(result: ToolResult): { content: Array<{ type: 'text'; text: string }> } {
  return {
    content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
  };
}

/**
 * Convert any error into an agent-friendly ToolError.
 */
export function formatError(error: unknown, context?: { requestId?: string }): ToolResult {
  // Always log the full error to stderr for debugging
  if (error instanceof ClawSwapError) {
    console.error(`  SDK error [${error.code}]: ${error.message}`);
  } else if (error instanceof Error) {
    console.error(`  Error: ${error.message}`);
  } else {
    console.error(`  Unknown error: ${String(error)}`);
  }

  // SDK timeout — return pending, not failed
  if (error instanceof TimeoutError && context?.requestId) {
    return {
      status: 'pending',
      summary: `Bridge submitted but not yet confirmed after timeout. Check back with requestId.`,
      details: {
        requestId: context.requestId,
        suggestion: 'Use clawswap_status to check on the bridge progress.',
      },
    };
  }

  // SDK typed errors — pass through code, message, suggestion
  if (error instanceof ClawSwapError) {
    return {
      status: 'failed',
      error: error.code,
      message: error.message,
      suggestion: error.suggestion,
    };
  }

  // Standard errors
  if (error instanceof Error) {
    // Solana transaction failures with logs
    const anyErr = error as any;
    if (anyErr.logs && Array.isArray(anyErr.logs)) {
      return {
        status: 'failed',
        error: 'TX_FAILED',
        message: `Solana transaction failed: ${error.message}`,
        suggestion: 'Check that your wallet has sufficient balance and the transaction parameters are correct.',
      };
    }

    // viem transaction reverts
    if (anyErr.shortMessage) {
      return {
        status: 'failed',
        error: 'TX_FAILED',
        message: `Base transaction failed: ${anyErr.shortMessage}`,
        suggestion: 'Check that your wallet has sufficient token balance and ETH for gas on Base.',
      };
    }

    return {
      status: 'failed',
      error: 'INTERNAL_ERROR',
      message: error.message,
      suggestion: 'Try again. If the problem persists, check your configuration.',
    };
  }

  return {
    status: 'failed',
    error: 'INTERNAL_ERROR',
    message: String(error),
    suggestion: 'An unexpected error occurred. Try again.',
  };
}
