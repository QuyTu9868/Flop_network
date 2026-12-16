import { ApiPromise, WsProvider } from '@polkadot/api';
import { connectFresh } from './node-guard.mjs';
const api = await connectFresh((url) => ApiPromise.create({ provider: new WsProvider(url), noInitWarn: true }), undefined, 'testnet');
console.log('genesis', api.genesisHash.toHex(), 'block', (await api.rpc.chain.getHeader()).number.toNumber());
for (const a of process.argv.slice(2)) { const { data } = await api.query.system.account(a); console.log(a, Number(data.free.toBigInt())/1e18); }
await api.disconnect();
process.exit(); // a dead RPC node tried earlier can leave a timer running
