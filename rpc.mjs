// RPC endpoints, tried in order: the official one first, community nodes as fallback when it is down or behind.
// Env FLOP_RPC=wss://a,wss://b replaces the list. Every node must answer the official genesis hash (checked on connect).
// Fallbacks from flop-labs/network#2642 (user reports, not an official listing).
const LISTS = {
  testnet: ['wss://testnet.flop.network', 'wss://flop-testnet-rpc.publicnode.com', 'wss://flop-testnet-rpc.rubynodes.io'],
  devnet: ['wss://rpc.devnet.flop.network'],
};
// From flop.finance/testnet. A node on any other chain is skipped.
const GENESIS = { testnet: '0x918abd58fb16306b30ef3886514cfaebffecb4de43e82b6f8ec4795c43cfd800' };

// farm.mjs defaults to devnet; the read-only scripts (status, recover) always meant testnet.
export const rpcsFor = (net) =>
  process.env.FLOP_RPC ? process.env.FLOP_RPC.split(',').map((s) => s.trim()).filter(Boolean) : LISTS[net];
export const genesisOk = (hash, net) => !GENESIS[net] || String(hash).toLowerCase() === GENESIS[net];

// A dead host never resolves isReady (the provider keeps reconnecting): give up after ms.
export const withTimeout = (p, ms, what) => {
  let t;
  return Promise.race([p, new Promise((_, rej) => (t = setTimeout(() => rej(new Error(`${what}: no answer in ${ms / 1000}s`)), ms)))])
    .finally(() => clearTimeout(t));
};
