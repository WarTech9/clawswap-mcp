/**
 * Static token map and amount conversion utilities.
 * Maps human-readable token symbols to chain-specific addresses and decimals.
 */

export type Chain = 'solana' | 'base';

export interface TokenInfo {
  address: string;
  decimals: number;
  symbol: string;
}

const TOKEN_MAP: Record<Chain, Record<string, TokenInfo>> = {
  solana: {
    USDC: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', decimals: 6, symbol: 'USDC' },
    USDT: { address: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', decimals: 6, symbol: 'USDT' },
    SOL:  { address: 'So11111111111111111111111111111111111111112', decimals: 9, symbol: 'SOL' },
  },
  base: {
    USDC: { address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', decimals: 6, symbol: 'USDC' },
    USDT: { address: '0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2', decimals: 6, symbol: 'USDT' },
    ETH:  { address: '0x0000000000000000000000000000000000000000', decimals: 18, symbol: 'ETH' },
    WETH: { address: '0x4200000000000000000000000000000000000006', decimals: 18, symbol: 'WETH' },
  },
};

/**
 * Resolve a token symbol to its address and decimals on a given chain.
 * Case-insensitive matching.
 */
export function resolveToken(chain: Chain, symbol: string): TokenInfo {
  const normalized = symbol.toUpperCase();
  const chainTokens = TOKEN_MAP[chain];
  const token = chainTokens[normalized];

  if (!token) {
    const supported = Object.keys(chainTokens).join(', ');
    throw new Error(
      `Token "${symbol}" is not supported on ${chain}. Supported tokens: ${supported}.`
    );
  }

  return token;
}

/**
 * Infer the destination token for a bridge.
 * - If the same symbol exists on the destination chain, use it (USDC→USDC)
 * - Otherwise, default to USDC on the destination chain
 */
export function inferDestinationToken(sourceSymbol: string, destChain: Chain): TokenInfo {
  const normalized = sourceSymbol.toUpperCase();
  const destTokens = TOKEN_MAP[destChain];

  // Same symbol on dest chain (e.g., USDC→USDC)
  if (destTokens[normalized]) {
    return destTokens[normalized];
  }

  // Default to USDC on destination chain
  return destTokens['USDC'];
}

/**
 * Convert a human-readable amount to base units (smallest denomination).
 * Uses string math to avoid floating-point drift.
 * e.g., toBaseUnits("100", 6) → "100000000"
 *        toBaseUnits("0.5", 6) → "500000"
 */
export function toBaseUnits(amount: string, decimals: number): string {
  const parts = amount.split('.');
  const wholePart = parts[0] || '0';
  let fracPart = parts[1] || '';

  // Pad or truncate fractional part to exactly `decimals` digits
  if (fracPart.length > decimals) {
    fracPart = fracPart.slice(0, decimals);
  } else {
    fracPart = fracPart.padEnd(decimals, '0');
  }

  // Combine and strip leading zeros
  const combined = wholePart + fracPart;
  const stripped = combined.replace(/^0+/, '') || '0';
  return stripped;
}

/**
 * Convert base units to a human-readable formatted amount.
 * e.g., fromBaseUnits("100000000", 6) → "100"
 *        fromBaseUnits("500000", 6) → "0.5"
 */
export function fromBaseUnits(amount: string, decimals: number): string {
  // Pad with leading zeros if shorter than decimals
  const padded = amount.padStart(decimals + 1, '0');
  const insertAt = padded.length - decimals;
  const wholePart = padded.slice(0, insertAt) || '0';
  const fracPart = padded.slice(insertAt).replace(/0+$/, '');

  if (fracPart.length === 0) {
    return wholePart;
  }
  return `${wholePart}.${fracPart}`;
}

/**
 * Get the list of supported token symbols for a chain.
 */
export function supportedTokensForChain(chain: Chain): string[] {
  return Object.keys(TOKEN_MAP[chain]);
}
