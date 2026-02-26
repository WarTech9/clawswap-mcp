/**
 * clawswap_quote tool handler.
 * Preview a bridge quote without executing — shows estimated output, fees, and time.
 */

import type { ClawSwapClient } from '@clawswap/sdk';
import type { Config } from '../config.js';
import type { ToolResult } from '../errors.js';
import { formatError } from '../errors.js';
import { resolveToken, inferDestinationToken, toBaseUnits, fromBaseUnits, type Chain } from '../tokens.js';

interface QuoteParams {
  amount: string;
  token: string;
  from: string;
  to: string;
  destinationToken?: string;
  slippage?: number;
}

export function createQuoteHandler(client: ClawSwapClient, config: Config) {
  return async (params: QuoteParams): Promise<ToolResult> => {
    try {
      const from = params.from as Chain;
      const to = params.to as Chain;

      // Validate chains
      if (from === to) {
        return {
          status: 'failed',
          error: 'INVALID_ROUTE',
          message: `Source and destination chain cannot be the same ("${from}").`,
          suggestion: 'Specify different chains for "from" and "to".',
        };
      }

      // Resolve source token
      const sourceToken = resolveToken(from, params.token);

      // Resolve destination token
      const destToken = params.destinationToken
        ? resolveToken(to, params.destinationToken)
        : inferDestinationToken(params.token, to);

      // Convert human amount to base units
      const baseAmount = toBaseUnits(params.amount, sourceToken.decimals);

      // Determine wallet addresses — use placeholders for quotes if wallets not configured.
      // The API only needs valid-format addresses to compute a quote; it doesn't verify ownership.
      const PLACEHOLDER_SOLANA = '11111111111111111111111111111111';
      const PLACEHOLDER_EVM = '0x0000000000000000000000000000000000000001';

      const userWallet = (from === 'solana' ? config.solana.address : config.base.address)
        || (from === 'solana' ? PLACEHOLDER_SOLANA : PLACEHOLDER_EVM);
      const recipient = (to === 'solana' ? config.solana.address : config.base.address)
        || (to === 'solana' ? PLACEHOLDER_SOLANA : PLACEHOLDER_EVM);

      // Call SDK
      const quote = await client.getQuote({
        sourceChain: from,
        sourceToken: sourceToken.address,
        destinationChain: to,
        destinationToken: destToken.address,
        amount: baseAmount,
        userWallet,
        recipient,
        slippageTolerance: params.slippage ?? 0.01,
      });

      const outputFormatted = quote.estimatedOutputFormatted || fromBaseUnits(quote.estimatedOutput, destToken.decimals);

      return {
        status: 'completed',
        summary: `Bridging ${params.amount} ${sourceToken.symbol} from ${from} to ${to}: you'd receive ~${outputFormatted} ${destToken.symbol}. Fees: ${quote.fees.clawswap} (ClawSwap) + ${quote.fees.relay} (bridge) + ${quote.fees.gas} (gas). Estimated time: ~${quote.estimatedTime}s.`,
        details: {
          estimatedOutput: outputFormatted,
          sourceToken: sourceToken.symbol,
          destinationToken: destToken.symbol,
          fees: quote.fees,
          estimatedTime: `${quote.estimatedTime} seconds`,
          supported: quote.supported,
        },
      };
    } catch (err) {
      return formatError(err);
    }
  };
}
