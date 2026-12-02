import { ApiPromise, WsProvider } from '@polkadot/api';
const api = await ApiPromise.create({ provider: new WsProvider('wss://testnet.flop.network'), noInitWarn: true });
console.log('genesis', api.genesisHash.toHex(), 'block', (await api.rpc.chain.getHeader()).number.toNumber());
for (const a of process.argv.slice(2)) { const { data } = await api.query.system.account(a); console.log(a, Number(data.free.toBigInt())/1e18); }
await api.disconnect();
