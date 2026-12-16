// Order miners by how their latest session ended: settled first, untried next, unresponsive last. Self-check: node rank.mjs
export function rankMiners(logText) {
  const rank = new Map();
  let endpoint;
  for (const l of logText.split('\n')) {
    const m = l.match(/spend: [\d.]+ FLOP -> (\S+)/);
    if (m) endpoint = m[1];
    else if (l.includes('spend: OK')) rank.set(endpoint, 0);
    // Only failures before the miner served count against it: close/settle errors often settle later.
    else if (/spend: FAIL (miner acknowledgement|turn \d+ timed out|named miner)/.test(l)) rank.set(endpoint, 2);
  }
  return (url) => rank.get(url) ?? 1;
}

if (process.argv[1]?.endsWith('rank.mjs')) {
  const r = rankMiners(`T spend: 3.5 FLOP -> a x
T spend: OK channel=1
T spend: 3.5 FLOP -> b x
T spend: FAIL miner acknowledgement timed out
T spend: 3.5 FLOP -> c x
T spend: FAIL open submission outcome unknown
T spend: 3.5 FLOP -> e x
T spend: FAIL direct session failed; on-chain recovery failed`);
  console.assert(r('a') === 0 && r('b') === 2 && r('c') === 1 && r('d') === 1 && r('e') === 1, 'rank self-check');
}
