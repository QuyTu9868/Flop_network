// Guards against public RPC nodes that lag or fork (flop-labs/network#3563).
// polkadot-js signs against a non-final block when finality trails by more than 5; on a fork that reads as "bad signature".
import { from, switchMap } from 'rxjs';
import { WsProvider } from '@polkadot/rpc-provider';
import { genesisOk, rpcsFor, withTimeout } from './rpc.mjs';

const MAX_AGE_MS = 120_000;

// Sign every transaction of this api at the finalized head, with an era long enough to survive a finality lag.
export function signAtFinalized(api) {
  const rx = api._rx;
  const original = rx.derive.tx.signingInfo;
  const signingInfo = (address, nonce, era) =>
    original(address, nonce, era).pipe(switchMap((info) => from((async () => {
      if (!info.header) return info;
      const header = await api.rpc.chain.getHeader(await api.rpc.chain.getFinalizedHead());
      return { ...info, header, mortalLength: 256 };
    })())));
  // derive's own properties are read-only, so shadow them.
  const tx = Object.create(rx.derive.tx, { signingInfo: { value: signingInfo } });
  rx.derive = Object.create(rx.derive, { tx: { value: tx } });
  return api;
}

// Probe a node with a provider we can always close: a client built on a dead host keeps reconnecting and never exits.
async function reachable(url, net) {
  const rpc = new WsProvider(url);
  try {
    await withTimeout(rpc.isReady, 15_000, url);
    if (genesisOk(await rpc.send('chain_getBlockHash', [0]), net)) return true;
    console.log(`rpc: ${url} is another chain, skip`);
  } catch (e) {
    console.log(`rpc: ${e.message}`);
  } finally {
    await rpc.disconnect().catch(() => {});
  }
  return false;
}

// connect(url) opens a new connection, which the load balancer may route to another node; keep the first fresh one.
// Nodes are tried in list order: the official RPC first, fallbacks only when it is down or behind.
export async function connectFresh(connect, getApi = (c) => c, net = process.env.FLOP_NETWORK || 'testnet', tries = 5) {
  for (const url of rpcsFor(net)) {
    if (!(await reachable(url, net))) continue;
    for (let i = 0; i < tries; i++) {
      const conn = await connect(url);
      const api = getApi(conn);
      const at = await api.at(await api.rpc.chain.getFinalizedHead());
      const age = Date.now() - (await at.query.timestamp.now()).toNumber();
      if (age < MAX_AGE_MS) {
        if (url !== rpcsFor(net)[0]) console.log(`rpc: using fallback ${url}`);
        signAtFinalized(api);
        return conn;
      }
      console.log(`rpc: ${url} is ${Math.round(age / 1000)}s behind, reconnecting`);
      await conn.disconnect();
    }
  }
  throw new Error('every RPC node tried is down or behind, retry later');
}
