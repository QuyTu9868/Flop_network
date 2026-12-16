// Print the bot wallet's address, FLOP balance, agent voucher balance and last 24h activity. Read-only.
import { readFile } from 'node:fs/promises';
import { ApiPromise, WsProvider } from '@polkadot/api';
import { connectFresh } from './node-guard.mjs';
import { Keyring } from '@polkadot/keyring';
import { cryptoWaitReady } from '@polkadot/util-crypto';

const NETWORK = process.env.FLOP_NETWORK || 'testnet';
const DIR = `./state-${NETWORK}`;
const AGENT_VOUCHER = '0x9eeb574d95c5fec6786b691f65a4b78ca519c5241883113a15418f44f7f076ee';
await cryptoWaitReady();
const { mnemonic } = JSON.parse(await readFile(`${DIR}/wallet.json`, 'utf8'));
const { address } = new Keyring({ type: 'sr25519', ss58Format: 42 }).addFromUri(mnemonic);

const since = new Date(Date.now() - 86_400_000).toISOString();
const log = await readFile(`${DIR}/farm.log`, 'utf8').catch(() => '');
const recent = log.split('\n').filter((l) => l >= since);
const count = (re) => recent.filter((l) => re.test(l)).length;
console.log(`Vi: ${address}`);
console.log(`24h: claim OK ${count(/faucet: OK/)}, claim loi ${count(/faucet: FAIL/)}, chi OK ${count(/spend: OK/)}, chi loi ${count(/spend: FAIL/)}`);

const api = await connectFresh((url) => ApiPromise.create({ provider: new WsProvider(url), noInitWarn: true, throwOnConnect: true }), undefined, 'testnet');
const { data } = await api.query.system.account(address);
const voucher = await api.query.assets.account(AGENT_VOUCHER, address);
const toFlop = (n) => (Number(n) / 1e18).toFixed(3);
console.log(`FLOP: ${toFlop(data.free.toBigInt())}`);
console.log(`Voucher: ${toFlop(voucher.isSome ? voucher.unwrap().balance.toBigInt() : 0n)}`);
await api.disconnect();
process.exit(); // a dead RPC node tried earlier can leave a timer running
