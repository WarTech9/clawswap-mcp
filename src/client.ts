/**
 * ClawSwapClient factory.
 * Creates a single SDK client instance, optionally wrapped with x402 payment.
 * The x402 wrapper is a no-op for non-402 responses, so one client handles everything.
 */

import { ClawSwapClient } from '@clawswap/sdk';
import type { Config } from './config.js';

/**
 * Create a ClawSwapClient with x402 payment wrapping (if Solana key is available).
 * If no Solana key, returns a plain client — Solana-source executeSwap will fail
 * with PaymentRequiredError, which the error handler turns into a clear message.
 */
export async function createClient(config: Config): Promise<ClawSwapClient> {
  // If Solana key is available, wrap fetch with x402 payment
  if (config.solana.privateKey) {
    try {
      const { x402Client } = await import('@x402/core/client');
      const { registerExactSvmScheme } = await import('@x402/svm/exact/client');
      const { wrapFetchWithPayment } = await import('@x402/fetch');
      const { createKeyPairSignerFromBytes } = await import('@solana/signers');
      const bs58 = await import('bs58');

      const secretKey = bs58.default.decode(config.solana.privateKey);
      const signer = await createKeyPairSignerFromBytes(secretKey);

      const client = new x402Client();
      registerExactSvmScheme(client, {
        signer,
        networks: ['solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp'],
        x402Versions: [2, 1],
      } as any);

      const fetchWithPayment = wrapFetchWithPayment(fetch, client);

      console.error('x402 payment configured (Solana SVM scheme)');
      console.error(`  API URL: ${config.apiUrl}`);
      return new ClawSwapClient({ fetch: fetchWithPayment, baseUrl: config.apiUrl });
    } catch (err) {
      console.error(`Warning: Failed to setup x402 payment: ${err instanceof Error ? err.message : err}`);
      console.error('Falling back to plain client (Solana-source executeSwap will fail)');
      return new ClawSwapClient({ baseUrl: config.apiUrl });
    }
  }

  // No Solana key — plain client
  console.error(`  API URL: ${config.apiUrl}`);
  return new ClawSwapClient({ baseUrl: config.apiUrl });
}
