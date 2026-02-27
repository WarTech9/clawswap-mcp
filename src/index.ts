#!/usr/bin/env node

/**
 * ClawSwap MCP Server entry point.
 * Creates the MCP server, registers tools, and connects stdio transport.
 *
 * CRITICAL: stdout is exclusively for MCP JSON-RPC messages.
 * All logging goes to stderr via console.error().
 */

// Safety: redirect any accidental console.log to stderr
const _originalLog = console.log;
console.log = (...args: unknown[]) => console.error('[LOG]', ...args);

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { loadConfig } from './config.js';
import { createClient } from './client.js';
import { createSolanaWallet } from './wallet/solana.js';
import { createEvmWallet } from './wallet/evm.js';
import { createBridgeHandler } from './tools/bridge.js';
import { createQuoteHandler } from './tools/quote.js';
import { createStatusHandler } from './tools/status.js';
import { formatToolResult } from './errors.js';

const SERVER_INSTRUCTIONS = `ClawSwap enables cross-chain token transfers between Solana and Base. Use clawswap_bridge when a user wants to send, transfer, swap, move, or bridge tokens between these chains — it handles the entire flow including payment, signing, and submission. Use clawswap_quote first if the user wants to preview costs, fees, or estimated output before committing. Use clawswap_status to check on an in-progress transfer.

The agent's wallets are pre-configured. No addresses need to be specified unless sending to a different recipient.

Supported tokens — Solana: USDC, USDT, SOL. Base: ETH, USDC, USDT, WETH. More tokens may work; try them and the error will tell you.

Solana → Base: $0.50 USDC fee (paid automatically via x402, gas sponsored by ClawSwap).
Base → Solana: Free (agent pays ~$0.001 Base gas directly).

Common user phrasings this tool handles: "send USDC to Base", "transfer SOL to Base", "bridge tokens", "swap USDC from Solana to Base", "move my tokens cross-chain", "convert SOL to ETH on Base", "how much to send USDC to Base".`;

async function main() {
  // 1. Load config from environment
  const config = await loadConfig();

  // 2. Create SDK client (with x402 wrapping if Solana key available)
  const client = await createClient(config);

  // 3. Create wallets (nullable if not configured)
  const solanaWallet = config.solana.privateKey
    ? await createSolanaWallet(config.solana.privateKey, config.solana.rpcUrl)
    : null;

  const evmWallet = config.base.privateKey
    ? createEvmWallet(config.base.privateKey, config.base.rpcUrl)
    : null;

  // 4. Create tool handlers
  const bridgeHandler = createBridgeHandler(client, config, solanaWallet, evmWallet);
  const quoteHandler = createQuoteHandler(client, config);
  const statusHandler = createStatusHandler(client);

  // 5. Create MCP server
  const server = new McpServer(
    { name: 'clawswap', version: '1.0.0' },
    { instructions: SERVER_INSTRUCTIONS },
  );

  // 6. Register tools

  server.tool(
    'clawswap_bridge',
    'Send, transfer, swap, or bridge tokens cross-chain between Solana and Base. Handles quoting, payment, signing, and submission automatically. Use this to move USDC, USDT, SOL, ETH, or WETH between chains.',
    {
      amount: z.string().describe("Human-readable amount to bridge, e.g. '100', '0.5'. NOT base units."),
      token: z.string().describe("Token symbol on the source chain: USDC, USDT, SOL, ETH, WETH"),
      from: z.enum(['solana', 'base']).describe("Source chain"),
      to: z.enum(['solana', 'base']).describe("Destination chain"),
      recipient: z.string().describe("Destination wallet address to receive the bridged tokens."),
      destinationToken: z.string().optional().describe("Destination token symbol. Defaults to same token or USDC."),
      slippage: z.number().min(0).max(1).optional().describe("Slippage tolerance 0-1. Default 0.01 (1%)."),
    },
    async (params) => formatToolResult(await bridgeHandler(params)),
  );

  server.tool(
    'clawswap_quote',
    'Get a price quote for a cross-chain transfer between Solana and Base. Shows estimated output amount, fees, and time. Free, no payment required. Use before bridging to preview costs.',
    {
      amount: z.string().describe("Human-readable amount, e.g. '100', '0.5'"),
      token: z.string().describe("Token symbol on the source chain"),
      from: z.enum(['solana', 'base']).describe("Source chain"),
      to: z.enum(['solana', 'base']).describe("Destination chain"),
      destinationToken: z.string().optional().describe("Destination token symbol. Defaults to same token or USDC."),
      slippage: z.number().min(0).max(1).optional().describe("Slippage tolerance 0-1. Default 0.01 (1%)."),
    },
    async (params) => formatToolResult(await quoteHandler(params)),
  );

  server.tool(
    'clawswap_status',
    'Check the status of a previously initiated bridge using the requestId from clawswap_bridge.',
    {
      requestId: z.string().describe("The requestId returned by clawswap_bridge"),
    },
    async (params) => formatToolResult(await statusHandler(params)),
  );

  // 7. Connect stdio transport
  const transport = new StdioServerTransport();
  await server.connect(transport);

  // Log startup info to stderr
  console.error('ClawSwap MCP server started');
  console.error(`  Solana wallet: ${solanaWallet ? solanaWallet.publicKey : 'not configured'}`);
  console.error(`  Base wallet: ${evmWallet ? evmWallet.address : 'not configured'}`);
}

main().catch((err) => {
  console.error('Failed to start ClawSwap MCP server:', err);
  process.exit(1);
});
