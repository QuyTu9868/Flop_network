// Daily: add miners that recently posted an endpoint in flop-labs/network#1884 and that the Flop gateway admitted.
// Never removes entries; whether a miner takes a session is checked at spend time (/session/offer). Self-check: node refresh-miners.mjs --test
import { readFile, writeFile } from 'node:fs/promises';

const ISSUE = 'https://api.github.com/repos/flop-labs/network/issues/1884';
const PROBES = 'https://gateway.testnet.flop.network/v1/miners/probes';

// One miner per line: ss58 account, https endpoint and model on the same line.
export function parseMiners(text) {
  const out = [];
  for (const line of text.split('\n')) {
    const ss = line.match(/\b5[1-9A-HJ-NP-Za-km-z]{47}\b/)?.[0];
    const ep = line.match(/https:\/\/[a-z0-9.-]+(?::\d+)?/i)?.[0];
    const model = line.match(/qwen\/qwen3-(?:4b|8b|14b|32b-fp8)\b/i)?.[0];
    if (ss && ep && model && !/github\.com|flop\.network|sslip\.io\/pick/.test(ep)) out.push([ss, ep.toLowerCase(), model.toLowerCase()]);
  }
  return out;
}

// Writes miners-auto.json, not miners.json, so `git pull` of the tracked list never conflicts.
export async function refreshMiners(file = './miners-auto.json') {
  const get = async (u) => {
    const r = await fetch(u, { headers: { 'user-agent': 'flop-farm-bot' }, signal: AbortSignal.timeout(30_000) });
    if (!r.ok) throw new Error(`${u}: ${r.status}`);
    return r.json();
  };
  const admitted = new Set((await get(PROBES)).probes.filter((p) => p.result === 'admitted').map((p) => p.miner));
  const pages = Math.ceil((await get(ISSUE)).comments / 100);
  const comments = [];
  for (let p = Math.max(1, pages - 1); p <= pages; p++) comments.push(...(await get(`${ISSUE}/comments?per_page=100&page=${p}`)));
  const groups = JSON.parse(await readFile(file, 'utf8').catch(() => '{}'));
  const base = JSON.parse(await readFile('./miners.json', 'utf8'));
  const known = new Set([...Object.values(groups), ...Object.values(base)].flat().map(([, ep]) => ep));
  let added = 0;
  for (const c of comments) {
    for (const [ss, ep, model] of parseMiners(c.body ?? '')) {
      if (!admitted.has(ss) || known.has(ep)) continue;
      const op = new URL(ep).hostname.split('.').slice(-2).join('.');
      (groups[op] ??= []).push([ss, ep, model]);
      known.add(ep);
      added++;
    }
  }
  if (added) await writeFile(file, JSON.stringify(groups, null, 1));
  return added;
}

if (process.argv[1]?.endsWith('refresh-miners.mjs')) {
  if (process.argv[2] === '--test') {
    const r = parseMiners('Miner 5HpoaTmjVq19r7bDob1xtW2a59446TxbQEfY52284gFARgHk https://Miner2.x.dev qwen/qwen3-14b\nno https://github.com/a 5HpoaTmjVq19r7bDob1xtW2a59446TxbQEfY52284gFARgHk qwen/qwen3-8b');
    console.assert(r.length === 1 && r[0][1] === 'https://miner2.x.dev' && r[0][2] === 'qwen/qwen3-14b', 'parse self-check');
  } else console.log('added', await refreshMiners());
}
