// Usage: node mk-keystore.mjs <stateDir>  -> writes keystore.json + keystore.pass (0600)
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { Keyring } from '@polkadot/keyring';
import { cryptoWaitReady } from '@polkadot/util-crypto';
const dir = process.argv[2] || './state-testnet';
if (existsSync(`${dir}/keystore.json`)) { console.log('keystore exists'); process.exit(0); }
await cryptoWaitReady();
const { mnemonic } = JSON.parse(await readFile(`${dir}/wallet.json`, 'utf8'));
const pair = new Keyring({ type: 'sr25519', ss58Format: 42 }).addFromUri(mnemonic);
const pass = randomBytes(24).toString('hex');
await writeFile(`${dir}/keystore.pass`, pass, { mode: 0o600 });
await writeFile(`${dir}/keystore.json`, JSON.stringify(pair.toJson(pass)), { mode: 0o600 });
console.log('keystore for', pair.address);
