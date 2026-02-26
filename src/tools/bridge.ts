/**
 * clawswap_bridge tool handler.
 * Full end-to-end bridge: quote → execute → sign → submit → poll.
 * This is the primary tool — most agent interactions use only this.
 */

import { ClawSwapClient, isSolanaSource, isEvmSource, TimeoutError } from '@clawswap/sdk';
import type { Config } from '../config.js';
import type { ToolResult } from '../errors.js';
import { formatError } from '../errors.js';
import { resolveToken, inferDestinationToken, toBaseUnits, fromBaseUnits, type Chain } from '../tokens.js';
import type { SolanaWallet } from '../wallet/solana.js';
import type { EvmWallet } from '../wallet/evm.js';

interface BridgeParams {
  amount: string;
  token: string;
  from: string;
  to: string;
  recipient: string;
  destinationToken?: string;
  slippage?: number;
}

export function createBridgeHandler(
  client: ClawSwapClient,
  config: Config,
  solanaWallet: SolanaWallet | null,
  evmWallet: EvmWallet | null,
) {
  return async (params: BridgeParams): Promise<ToolResult> => {
    let requestId: string | undefined;

    try {
      const from = params.from as Chain;
      const to = params.to as Chain;

      // ── Phase 1: Validate ──────────────────────────────────────────────

      if (from === to) {
        return {
          status: 'failed',
          error: 'INVALID_ROUTE',
          message: `Source and destination chain cannot be the same ("${from}").`,
          suggestion: 'Specify different chains for "from" and "to".',
        };
      }

      // Resolve tokens
      const sourceToken = resolveToken(from, params.token);
      const destToken = params.destinationToken
        ? resolveToken(to, params.destinationToken)
        : inferDestinationToken(params.token, to);

      // Check wallet configured for source chain
      if (from === 'solana' && !solanaWallet) {
        return {
          status: 'failed',
          error: 'WALLET_NOT_CONFIGURED',
          message: 'No Solana wallet configured. Add SOLANA_PRIVATE_KEY to your MCP server environment variables.',
          suggestion: 'See https://docs.clawswap.dev/mcp-setup for configuration instructions.',
        };
      }
      if (from === 'base' && !evmWallet) {
        return {
          status: 'failed',
          error: 'WALLET_NOT_CONFIGURED',
          message: 'No Base wallet configured. Add BASE_PRIVATE_KEY to your MCP server environment variables.',
          suggestion: 'See https://docs.clawswap.dev/mcp-setup for configuration instructions.',
        };
      }

      // Determine addresses
      const userWallet = from === 'solana' ? config.solana.address! : config.base.address!;
      const recipient = params.recipient;

      // Convert amount
      const baseAmount = toBaseUnits(params.amount, sourceToken.decimals);

      console.error(`Bridge: ${params.amount} ${sourceToken.symbol} (${from}) → ${destToken.symbol} (${to})`);
      console.error(`  Amount in base units: ${baseAmount}`);
      console.error(`  User wallet: ${userWallet}`);
      console.error(`  Recipient: ${recipient}`);

      // ── Phase 2: Execute swap via SDK ──────────────────────────────────

      console.error('  Calling executeSwap...');
      const response = await client.executeSwap({
        sourceChain: from,
        sourceToken: sourceToken.address,
        destinationChain: to,
        destinationToken: destToken.address,
        amount: baseAmount,
        userWallet,
        recipient,
        slippageTolerance: params.slippage ?? 0.01,
      });

      requestId = response.requestId;
      console.error(`  Request ID: ${requestId}`);
      console.error(`  Estimated output: ${response.estimatedOutput}`);

      // ── Phase 3: Sign and submit ───────────────────────────────────────

      let sourceTxHash: string | undefined;

      if (isSolanaSource(response)) {
        console.error('  Signing and submitting Solana transaction...');
        const result = await solanaWallet!.signAndSubmit(response.transaction);
        sourceTxHash = result.signature;
        console.error(`  Solana signature: ${sourceTxHash}`);
      } else if (isEvmSource(response)) {
        console.error(`  Signing and submitting ${response.transactions.length} EVM transaction(s)...`);
        const result = await evmWallet!.signAndSubmitAll(response.transactions);
        sourceTxHash = result.txHashes[result.txHashes.length - 1]; // Last tx hash
        console.error(`  Base tx hashes: ${result.txHashes.join(', ')}`);
      } else {
        return {
          status: 'failed',
          error: 'INTERNAL_ERROR',
          message: 'Unexpected response from executeSwap: no transaction data.',
          suggestion: 'This may be a temporary API issue. Try again.',
        };
      }

      // ── Phase 4: Poll for settlement ───────────────────────────────────

      console.error('  Polling for settlement (up to 300s)...');
      try {
        const result = await client.waitForSettlement(requestId, {
          timeout: 300_000,
          interval: 3_000,
          onStatusUpdate: (s) => {
            console.error(`  Poll result: status=${s.status}, sourceTx=${s.sourceTxHash}, destTx=${s.destinationTxHash}`);
          },
        });

        if (result.status === 'completed') {
          const outputFormatted = fromBaseUnits(result.outputAmount, destToken.decimals);
          return {
            status: 'completed',
            summary: `Bridged ${params.amount} ${sourceToken.symbol} from ${from} to ${to}. Received ${outputFormatted} ${destToken.symbol}.`,
            details: {
              amountSent: `${params.amount} ${sourceToken.symbol}`,
              amountReceived: `${outputFormatted} ${destToken.symbol}`,
              sourceTxHash,
              destinationTxHash: result.destinationTxHash,
              fee: `${response.fees.clawswap} (ClawSwap) + ${response.fees.relay} (bridge)`,
              requestId,
            },
          };
        } else {
          return {
            status: 'failed',
            error: 'BRIDGE_FAILED',
            message: `Bridge reached terminal status: ${result.status}`,
            suggestion: 'The bridge transaction was submitted but failed during settlement. Check your wallet balances.',
          };
        }
      } catch (err) {
        // Timeout — return pending with requestId for follow-up
        if (err instanceof TimeoutError) {
          return {
            status: 'pending',
            summary: `Bridge submitted but not yet confirmed after 300 seconds. Check back with requestId.`,
            details: {
              requestId,
              sourceTxHash,
              suggestion: 'Use clawswap_status to check on the bridge progress.',
            },
          };
        }
        throw err;
      }
    } catch (err) {
      return formatError(err, { requestId });
    }
  };
}
