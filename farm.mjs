// Flop farm: claim faucet -> spend balance on inference. Safe to run repeatedly.
// Usage: node farm.mjs            (uses .env-style vars below)
// Env: FLOP_NETWORK=devnet|testnet, RESERVE_FLOP=0.2, PROMPT="...", FLOP_RPC=wss://a,wss://b. Miners: miners.json + miners-auto.json
import { readFile, writeFile, mkdir, appendFile, unlink } from 'node:fs/promises';
import { u8aToHex, stringToU8a } from '@polkadot/util';
import { existsSync } from 'node:fs';
import { Keyring } from '@polkadot/keyring';
import { cryptoWaitReady, mnemonicGenerate } from '@polkadot/util-crypto';
import { FlopClient, requestFaucetFunding, runDirectSession } from '@flop-labs/sdk';
import { connectFresh } from './node-guard.mjs';
import { rankMiners } from './rank.mjs';

const NETWORK = process.env.FLOP_NETWORK || 'devnet';
const RESERVE = Number(process.env.RESERVE_FLOP || 0.2); // keep for tx fees
const MIN_SPEND = 0.9; // most miners refuse less
const MIN_FEE = 0.04; // one open costs about 0.02
const MAX_ATTEMPTS = 3;
const MAX_FEE_MULT = Number(process.env.MAX_FEE_MULT || 100); // spend even when fees are high, up to 100x
const REST_MS = 60 * 60_000;
const PROMPT = process.env.PROMPT || 'Summarize in 3 bullet points why verifiable AI inference matters.';
const IDX = Number(process.env.WALLET_INDEX || 0);
const DIR = IDX ? `./state-${NETWORK}-${IDX}` : `./state-${NETWORK}`; // wallet 0 keeps old folder
const today = new Date().toISOString().slice(0, 10);

const log = async (msg) => {
  const line = `${new Date().toISOString()} ${msg}`;
  console.log(line);
  await appendFile(`${DIR}/farm.log`, line + '\n');
};

async function loadWallet() {
  const file = `${DIR}/wallet.json`;
  if (!existsSync(file)) {
    await writeFile(file, JSON.stringify({ mnemonic: mnemonicGenerate() }), { flag: 'wx', mode: 0o600 });
    console.log(`Created new wallet at ${file}. BACK UP the mnemonic offline now.`);
  }
  const { mnemonic } = JSON.parse(await readFile(file, 'utf8'));
  return new Keyring({ type: 'sr25519', ss58Format: 42 }).addFromUri(mnemonic);
}

// Testnet agent claim, same format as faucet.flop.network web page.
const FAUCET = 'https://faucet.flop.network';
async function claimTestnet(pair) {
  // The faucet refills 2x settled spend (max 1000 FLOP per rolling 24h): claim again once a spend settled since the last claim.
  const mark = `${DIR}/last-claim.txt`;
  if (existsSync(mark)) {
    const last = Number(await readFile(mark, 'utf8'));
    const logText = await readFile(`${DIR}/farm.log`, 'utf8').catch(() => '');
    const spent = logText.split('\n').some((l) => l.includes(' spend: OK') && Date.parse(l.slice(0, 24)) > last);
    if (!spent) return log('faucet: nothing settled since last claim, skip');
  }
  const { genesisHash } = await (await fetch(`${FAUCET}/chain`)).json();
  const nonceFile = `${DIR}/claim-nonce-${today}.txt`;
  const nonce = existsSync(nonceFile) ? (await readFile(nonceFile, 'utf8')).trim() : Date.now().toString();
  await writeFile(nonceFile, nonce);
  const payload = ['flop-faucet-agent/v1', genesisHash, pair.address, nonce].join('|');
  const signature = u8aToHex(pair.sign(stringToU8a(`<Bytes>${payload}</Bytes>`)));
  const res = await fetch(`${FAUCET}/v1/testnet/agent-claims`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ address: pair.address, nonce, signature }),
  });
  const r = await res.json();
  const ok = res.ok && r.success;
  if (!ok && ['transfer_failed', 'nonce_reused'].includes(r.reason)) await unlink(nonceFile);
  if (ok && r.status === 'finalized') await unlink(nonceFile);
  if (ok) await writeFile(mark, String(Date.now()));
  await log(`faucet: ${ok ? 'OK' : 'FAIL'} status=${r.status ?? '-'} tx=${r.txHash ?? '-'} reason=${r.reason ?? '-'} ${r.error ?? ''}`);
}

async function claimFaucet(pair) {
  if (NETWORK === 'testnet') return claimTestnet(pair);
  const address = pair.address;
  const mark = `${DIR}/faucet-${today}.json`;
  if (existsSync(mark)) return log('faucet: already attempted today, skip');
  const r = await requestFaucetFunding(address, { network: NETWORK, client: 'daily-farm' });
  await writeFile(mark, JSON.stringify(r, null, 1)); // never re-POST same day (outcome may be unknown)
  await log(`faucet: outcome=${r.outcome} amount=${r.amount ?? '-'} tx=${r.txHash ?? '-'} reason=${r.reason ?? r.error ?? '-'} retryAfter=${r.retryAfterSeconds ?? '-'}`);
}

// Pay a miner directly (no gateway key). The escrow is the full price and is not refunded once settled.
async function spend(api, pair) {
  if (NETWORK !== 'testnet') return log('spend: testnet only, skip');
  // Every failed open costs a fee, so rest after a bad run instead of retrying on the next timer tick.
  const restFile = `${DIR}/spend-failed.txt`;
  const lastFail = Number(await readFile(restFile, 'utf8').catch(() => 0));
  if (Date.now() - lastFail < REST_MS) return log('spend: resting after a failed run, skip');
  // Spend even when fees are high, as long as the multiplier is at most MAX_FEE_MULT.
  const mult = Number((await api.query.transactionPayment.nextFeeMultiplier()).toBigInt()) / 1e18;
  if (mult > MAX_FEE_MULT) return log(`spend: fee multiplier ${mult.toFixed(1)}x > ${MAX_FEE_MULT}x, skip`);
  // Miners that settled last time go first, untried next, unresponsive last; ties are random,
  // so no single operator gets most of the spend. One miner per operator per run.
  const rank = rankMiners(await readFile(`${DIR}/farm.log`, 'utf8').catch(() => ''));
  const byRank = (a, b) => rank(a[1]) - rank(b[1]) || Math.random() - 0.5;
  const merged = {};
  for (const f of ['./miners.json', './miners-auto.json']) {
    for (const [op, g] of Object.entries(JSON.parse(await readFile(f, 'utf8').catch(() => '{}')))) (merged[op] ??= []).push(...g);
  }
  const picks = Object.values(merged).map((group) => [...group].sort(byRank)[0]).sort(byRank);
  let attempts = 0;
  for (const [miner, endpoint, model] of picks) {
    // Re-read every attempt: funds of a stuck channel have left the free balance, so they are not spent twice.
    const { data } = await api.query.system.account(pair.address);
    const free = Number(data.free.toBigInt()) / 1e18;
    let amount = Math.floor((free - RESERVE) * 100) / 100;
    // A first grant is only 1 FLOP: keep a smaller fee reserve, or the wallet can never spend and never claim again.
    if (amount < MIN_SPEND && free >= MIN_SPEND + MIN_FEE) amount = MIN_SPEND;
    if (amount < MIN_SPEND) return log(`spend: balance ${free} too low, skip`);
    // 200 = takes a session now (skip if its minimum escrow is above our amount); 401 = no public offer:
    // only tried when it did not fail before; anything else (503 full or retired, timeout) is skipped.
    const offer = await fetch(`${endpoint}/session/offer`, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
    if (offer?.status === 200) {
      const min = Number((await offer.json().catch(() => ({}))).offer?.minEscrow ?? 0) / 1e18;
      if (min > amount) continue;
    } else if (!(offer?.status === 401 && rank(endpoint) < 2)) continue;
    await log(`spend: ${amount} FLOP -> ${endpoint} ${model}`);
    try {
      const r = await runDirectSession({
        api, signer: pair, miner, endpoint, model, prompt: PROMPT, via: 'force',
        maxFlop: BigInt(Math.round(amount * 100)) * 10n ** 16n,
        maxFeeMultiplierRaw: BigInt(Math.round(MAX_FEE_MULT)) * 10n ** 18n, // the SDK's own ceiling is 50x
        onPrepared: (i) => writeFile(`${DIR}/session-${i.channelId}.json`, JSON.stringify(i), { mode: 0o600 }),
      });
      return log(`spend: OK channel=${r.channelId} tx=${r.settleTx}`);
    } catch (e) {
      await log(`spend: FAIL ${e.message}`);
      if (++attempts === MAX_ATTEMPTS) break; // each failed open still costs a fee
    }
  }
  await writeFile(restFile, String(Date.now()));
  await log('spend: no miner completed this run');
  process.exitCode = 1;
}

await mkdir(DIR, { recursive: true });
await cryptoWaitReady();
const pair = await loadWallet();
await log(`=== ${NETWORK} run, address ${pair.address}`);

// A faucet outage must not stop spending what the wallet already holds.
await claimFaucet(pair).catch((e) => log(`faucet: FAIL ${e.message}`));
// Official RPC first, community nodes when it is down or behind (rpc.mjs).
const client = await connectFresh((url) => FlopClient.createWithKeypair(url, pair), (c) => c.api, NETWORK);
try {
  await spend(client.api, pair);
} catch (e) {
  await log(`error: ${e.code ?? ''} ${e.message}`);
  process.exitCode = 1;
} finally {
  await client.disconnect();
}
// A socket to a dead RPC node can leave a polkadot timer running: exit instead of hanging.
process.exit();
