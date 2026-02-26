/**
 * EVM (Base) wallet module.
 * Handles signing and sequential submission of EVM transactions.
 */

import { createWalletClient, createPublicClient, http } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { base } from 'viem/chains';
import type { EvmTransaction } from '@clawswap/sdk';

export interface EvmWallet {
  address: string;
  signAndSubmitAll(transactions: EvmTransaction[]): Promise<{ txHashes: string[] }>;
}

export function createEvmWallet(privateKey: string, rpcUrl: string): EvmWallet {
  const account = privateKeyToAccount(privateKey as `0x${string}`);

  const walletClient = createWalletClient({
    account,
    chain: base,
    transport: http(rpcUrl),
  });

  const publicClient = createPublicClient({
    chain: base,
    transport: http(rpcUrl),
  });

  return {
    address: account.address,

    async signAndSubmitAll(transactions: EvmTransaction[]): Promise<{ txHashes: string[] }> {
      const txHashes: string[] = [];

      // Fetch current nonce from the network to avoid stale nonce issues
      let nonce = await publicClient.getTransactionCount({ address: account.address });
      console.error(`  Starting nonce: ${nonce}`);

      // Transactions MUST be executed in order (e.g., approve before bridge)
      for (const [i, tx] of transactions.entries()) {
        const stepLabel = tx.description || `Step ${i + 1}/${transactions.length}`;
        console.error(`  Submitting EVM transaction: ${stepLabel} (nonce: ${nonce})`);

        const txHash = await walletClient.sendTransaction({
          to: tx.to as `0x${string}`,
          data: tx.data as `0x${string}`,
          value: BigInt(tx.value),
          nonce,
        });

        console.error(`  Transaction submitted: ${txHash}`);

        // Wait for confirmation before next tx
        await publicClient.waitForTransactionReceipt({ hash: txHash });
        console.error(`  Transaction confirmed: ${stepLabel}`);

        txHashes.push(txHash);
        nonce++;
      }

      return { txHashes };
    },
  };
}
