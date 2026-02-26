/**
 * Solana wallet module using @solana/kit (modern Solana SDK).
 * Handles deserialization of partially-signed transactions, signing, and RPC submission.
 *
 * Note: @solana/kit uses branded types designed for building transactions from scratch.
 * Since we're working with pre-built, partially-signed transactions from the API,
 * we use type assertions where the kit's type system is overly strict.
 * The runtime behavior is correct — the underlying data structures are compatible.
 */

import {
  createSolanaRpc,
  getTransactionDecoder,
  partiallySignTransaction,
  sendTransactionWithoutConfirmingFactory,
  getSignatureFromTransaction,
  type Transaction,
} from '@solana/kit';
import { createKeyPairSignerFromBytes } from '@solana/signers';
import bs58 from 'bs58';

export interface SolanaWallet {
  publicKey: string;
  signAndSubmit(base64Tx: string): Promise<{ signature: string }>;
}

export async function createSolanaWallet(privateKey: string, rpcUrl: string): Promise<SolanaWallet> {
  const secretKey = bs58.decode(privateKey);
  const signer = await createKeyPairSignerFromBytes(secretKey);

  const rpc = createSolanaRpc(rpcUrl);
  const sendTransaction = sendTransactionWithoutConfirmingFactory({ rpc });

  return {
    publicKey: signer.address,

    async signAndSubmit(base64Tx: string): Promise<{ signature: string }> {
      // 1. Decode base64 → bytes (use Node.js Buffer since @solana/kit codecs expect Uint8Array)
      const txBytes = new Uint8Array(Buffer.from(base64Tx, 'base64'));

      // 2. Deserialize bytes → transaction object
      const transactionDecoder = getTransactionDecoder();
      const transaction = transactionDecoder.decode(txBytes);

      // 3. Partially sign with our keypair
      // The API transaction is already signed by the server (fee payer).
      // We add our signature. Type assertion needed because the deserialized
      // transaction doesn't carry the branded TransactionWithLifetime type.
      const signedTx = await partiallySignTransaction(
        [signer.keyPair],
        transaction as Parameters<typeof partiallySignTransaction>[1],
      );

      // 4. Get signature for tracking
      const sig = getSignatureFromTransaction(
        signedTx as Parameters<typeof getSignatureFromTransaction>[0],
      );
      console.error(`  Solana transaction signed, signature: ${sig}`);

      // 5. Submit to RPC (without waiting for confirmation — we poll via ClawSwap API)
      console.error('  Submitting to Solana RPC...');
      try {
        await sendTransaction(
          signedTx as unknown as Parameters<typeof sendTransaction>[0],
          { commitment: 'confirmed' },
        );
        console.error('  Transaction submitted to Solana');
      } catch (err) {
        console.error(`  Solana submission error: ${err instanceof Error ? err.message : err}`);
        throw err;
      }

      return { signature: sig };
    },
  };
}
