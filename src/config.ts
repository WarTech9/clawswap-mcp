/**
 * Environment variable loading and validation.
 * Reads wallet keys and RPC URLs from process.env at startup.
 * Missing keys are non-fatal — the server works for the configured direction(s).
 */

export interface Config {
  solana: {
    privateKey: string | null;
    rpcUrl: string;
    address: string | null;
  };
  base: {
    privateKey: string | null;
    rpcUrl: string;
    address: string | null;
  };
  apiUrl: string;
  debug: boolean;
}

/**
 * Load config from environment variables.
 * Derives wallet addresses from private keys.
 * Logs warnings to stderr for missing keys.
 */
export async function loadConfig(): Promise<Config> {
  const solanaKey = process.env.SOLANA_PRIVATE_KEY || null;
  const baseKey = process.env.BASE_PRIVATE_KEY || null;
  const debug = process.env.MCP_DEBUG === 'true';

  let solanaAddress: string | null = null;
  let baseAddress: string | null = null;

  // Derive Solana address from private key using @solana/signers
  if (solanaKey) {
    try {
      const bs58 = await import('bs58');
      const { createKeyPairSignerFromBytes } = await import('@solana/signers');
      const secretKey = bs58.default.decode(solanaKey);
      const signer = await createKeyPairSignerFromBytes(secretKey);
      solanaAddress = signer.address;
    } catch (err) {
      console.error(`Warning: Invalid SOLANA_PRIVATE_KEY format: ${err instanceof Error ? err.message : err}`);
    }
  } else {
    console.error('Warning: SOLANA_PRIVATE_KEY not set — Solana-to-Base bridging disabled');
  }

  // Derive Base address from private key
  if (baseKey) {
    try {
      if (!baseKey.startsWith('0x') || baseKey.length !== 66) {
        throw new Error('Must be 0x-prefixed hex, 66 characters');
      }
      const { privateKeyToAccount } = await import('viem/accounts');
      const account = privateKeyToAccount(baseKey as `0x${string}`);
      baseAddress = account.address;
    } catch (err) {
      console.error(`Warning: Invalid BASE_PRIVATE_KEY format: ${err instanceof Error ? err.message : err}`);
    }
  } else {
    console.error('Warning: BASE_PRIVATE_KEY not set — Base-to-Solana bridging disabled');
  }

  const apiUrl = process.env.CLAWSWAP_API_URL || 'https://api.clawswap.dev';

  return {
    solana: {
      privateKey: solanaKey,
      rpcUrl: process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com',
      address: solanaAddress,
    },
    base: {
      privateKey: baseKey,
      rpcUrl: process.env.BASE_RPC_URL || 'https://mainnet.base.org',
      address: baseAddress,
    },
    apiUrl,
    debug,
  };
}
