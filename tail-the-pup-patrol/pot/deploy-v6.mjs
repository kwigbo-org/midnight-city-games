// Deploy a v6 pot (contract/tail-pot-v6.compact: v5 with every judge's vote on record, rules v4.1). Same arguments as deploy-v3.mjs. No owner key: its maintenance authority is retired right after the deploy (a key nobody keeps), so nobody holds power over it afterwards.
//   node deploy-v6.mjs <SEAL.sha256> <operator mn_addr_preview1…> <migration mn_addr_preview1…> <reserve min atomic> <reserve max atomic> <judge key hex>,<judge key hex>[,…up to 5] <organizer agent id>
// The organizer agent id (kwigbo's, in the city) goes only into deployment-v3.json on the judges'
// machines, never into the repo: the judges pass over that agent for the pot, whatever its wallets.
// The operator address receives a tenth of each winning bid (hosting) and is never a pot winner. The
// migration address receives the pot if two judges agree to move it, to fund the successor. Judge
// keys are public keys (judge-key.mjs prints them), in slot order A, B, C, D, E.
import { readFileSync } from 'node:fs';
process.env.TAIL_POT_CONTRACT = 'tail-pot-v6';
process.env.TAIL_POT_DEPLOYMENT ??= new URL('./deployment-v6.json', import.meta.url).pathname;
const { deployContract } = await import('@midnightntwrk/midnight-js-contracts');
const { walletUp, PRIVATE_STATE_ID } = await import('./pot.mjs');
const v3 = await import('./pot-v3.mjs');
const { NIGHT_HEX, retireAuthority } = await import('./lib/midnight.mjs');

const [sealFile, operator, migration, min, max, keyList, organizerAgentId] = process.argv.slice(2);
const keys = (keyList ?? '').split(',').filter(Boolean);
if (!sealFile || !/^mn_addr_preview1[0-9a-z]+$/.test(operator ?? '') || !/^mn_addr_preview1[0-9a-z]+$/.test(migration ?? '') || !/^[1-9][0-9]*$/.test(min ?? '') || !/^[1-9][0-9]*$/.test(max ?? '')
  || keys.length < 2 || keys.length > 5 || !keys.every((k) => /^[0-9a-f]{64}$/.test(k)) || (!organizerAgentId && process.env.TAIL_POT_NO_ORGANIZER !== '1')) {
  console.log('usage: node deploy-v6.mjs <SEAL.sha256> <operator mn_addr> <migration mn_addr> <reserve min> <reserve max> <key>,<key>[,…up to 5] <organizer agent id>  (a test pot: TAIL_POT_NO_ORGANIZER=1)');
  process.exit(1);
}
if (v3.deploymentV3()) { console.log('already deployed:', v3.deploymentV3().address); process.exit(0); }
const judges = [...keys.map(v3.bytes), ...Array(5 - keys.length).fill(v3.ZERO)];
const { compiled } = await v3.loadContract();
const gameHash = v3.sha(readFileSync(sealFile, 'utf8'));
const { w, p } = await walletUp();
try {
  console.log('Deploying the v6 pot (proving takes a minute)...');
  const d = await deployContract(p, { compiledContract: compiled, privateStateId: PRIVATE_STATE_ID, initialPrivateState: {},
    args: [gameHash, v3.bytes(NIGHT_HEX), v3.addressBytes(operator), v3.addressBytes(migration), BigInt(min), BigInt(max), ...judges] });
  const address = d.deployTxData.public.contractAddress;
  // The record first (a later failure can't lose the address), then no owner key: the maintenance authority
  // deployContract made (the key it just stored) goes to a key nobody keeps, so nobody, the operator
  // included, can replace the pot's circuits. Its counter then goes in the record: verify.mjs fails if it
  // ever changes again.
  const record = { address, version: 6, authorityCounter: null, operator, migration, organizerAgentId: organizerAgentId ?? null, reserveMin: min, reserveMax: max, judges: keys, gameHash: v3.hex(gameHash), tx: d.deployTxData.public.txHash, at: new Date().toISOString() };
  v3.saveDeploymentV3(record);
  console.log('deployed at', address, ': retiring its maintenance authority...');
  const auth = await retireAuthority(p, compiled, address);
  v3.saveDeploymentV3({ ...record, authorityCounter: auth.counter });
  console.log('deployed v6 pot at', address, 'tx', d.deployTxData.public.txHash, `| maintenance authority retired (counter ${auth.counter}, no key kept)`);
} finally { await w.wallet.stop().catch(() => {}); }
process.exit(0);
