// Off-chain tests for the v6 pot (contract/tail-pot-v6.compact): its compiled circuits run in memory,
// no network and no proofs, with the block time set per call. Compile first:
//   compact compile --skip-zk ../contract/tail-pot-v6.compact contract/managed/tail-pot-v6
//   node test-v6.mjs [compiled contract dir]
// (Money in and out isn't simulated here: the Preview rehearsal checks the transfers.)
import { createHash, randomBytes } from 'node:crypto';
import { createConstructorContext, createCircuitContext, sampleContractAddress } from '@midnight-ntwrk/compact-runtime';

const dir = process.argv[2] ?? './contract/managed/tail-pot-v6';
const { Contract, ledger, pureCircuits } = await import(`${dir.startsWith('/') ? '' : './'}${dir}/contract/index.js`);

const b32 = () => new Uint8Array(randomBytes(32));
const zero = new Uint8Array(32);
const sha = (s) => new Uint8Array(createHash('sha256').update(s).digest());
const hex = (b) => Buffer.from(b).toString('hex');
const link = (s) => { const b = new Uint8Array(96); b.set(new TextEncoder().encode(s)); return b; };
const T0 = 1_800_000_000; // a block time, seconds
const START = T0 + 86_400; // the run starts a day later
const CLOSE = START - 3600; // its auction closes an hour before
const NIGHT = zero;
const RES = 100_000_000n; // a $5 reserve in tNIGHT atomic units (at $0.05)
const STEP = 20_000_000n; // a $1 minimum raise

const secret = { A: b32(), B: b32(), C: b32() };
const key = Object.fromEntries(Object.entries(secret).map(([k, v]) => [k, pureCircuits.judgeKey(v)]));
const wallet = { op: b32(), mig: b32(), s1: b32(), s2: b32(), s3: b32(), win: b32() };
const user = (b) => ({ bytes: b });
const slotOf = { A: 0n, B: 1n, C: 2n };
const J = (who) => [secret[who], slotOf[who]];

const results = [];
function check(name, ok, detail = '') { results.push([ok, name, detail]); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`); }

async function deploy(args) {
  const c = new Contract({});
  const { currentContractState, currentZswapLocalState, currentPrivateState } = await c.initialState(
    createConstructorContext({}, hex(b32())), ...args);
  return { c, state: currentContractState, zswap: currentZswapLocalState, ps: currentPrivateState, address: sampleContractAddress() };
}
const ctorArgs = (over = {}) => {
  const a = { game: sha('seal'), token: NIGHT, op: wallet.op, mig: wallet.mig, min: 1_000_000n, max: 10_000_000_000n, j: [key.A, key.B, zero, zero, zero], ...over };
  return [a.game, a.token, a.op, a.mig, a.min, a.max, ...a.j];
};
async function call(pot, circuit, args, time = T0) {
  try {
    const ctx = createCircuitContext({ circuitId: circuit, contractAddress: pot.address, coinPublicKeyOrZswapState: pot.zswap,
      contractState: pot.state, privateState: pot.ps, time });
    const r = await pot.c.circuits[circuit](ctx, ...args);
    pot.state = r.context.queryContexts[pot.address].state;
    pot.zswap = r.context.zswapLocalStates[pot.address] ?? pot.zswap;
    pot.ps = r.context.callContext?.currentPrivateState ?? pot.ps;
    return null;
  } catch (e) { return String(e?.message ?? e); }
}
const L = (pot) => ledger(pot.state.data ?? pot.state);
const ok = (name, err) => check(name, err === null, err ?? '');
const fails = (name, err, want) => check(name, err !== null && err.includes(want), err ?? 'went through');
// v4: up to 5 winners (their wallets first, then empty).
const outcomeN = (race, kind, ws = [], successor = zero, result = 'r', rookie = null) => ({ race, result: sha(result), kind: BigInt(kind), winners: BigInt(ws.length), winner: [...ws, ...Array(5 - ws.length).fill(zero)], hasRookie: !!rookie, rookie: rookie ?? zero, successor });
const outcome = (race, kind, hasWinner = false, winner = zero, successor = zero, result = 'r') => outcomeN(race, kind, hasWinner ? [winner] : [], successor, result);
// v5: the pot after this run's bid joins; a tenth of it (the rookie's, set aside either way); each
// winner's share of the rest, rounded down.
const potAfter = (pot, o, share) => { const l = L(pot), b = l.topBid.member(o.race) ? l.topBid.lookup(o.race) : 0n; return l.pot + b - share; };
const tenthFor = (pot, o, share) => (o.kind !== 0n ? 0n : potAfter(pot, o, share) / 10n);
const eachFor = (pot, o, share) => (o.kind !== 0n || o.winners === 0n ? 0n : (potAfter(pot, o, share) - tenthFor(pot, o, share)) / o.winners);
const settleArgs = (pot, o, share, each = eachFor(pot, o, share), tenth = tenthFor(pot, o, share)) => [o, share, tenth, each];
const bid = (pot, race, w, amount, time = T0) => call(pot, 'bid', [race, user(w), amount, sha(`img-${amount}`), link('https://example.com/banner.png')], time);
const tenth = (n) => n / 10n;

// ---- constructor -------------------------------------------------------------------------------
const ctorFails = async (name, over, want) => { try { await deploy(ctorArgs(over)); check(name, false, 'went through'); } catch (e) { check(name, String(e.message).includes(want), e.message); } };
await ctorFails('ctor: empty operator', { op: zero }, "operator address can't be empty");
await ctorFails('ctor: empty migration', { mig: zero }, "migration address can't be empty");
await ctorFails('ctor: reserve min 0', { min: 0n }, 'reserve bounds');
await ctorFails('ctor: reserve min > max', { min: 10n, max: 5n }, 'reserve bounds');
await ctorFails('ctor: reserve max too large', { max: 10n ** 18n }, 'reserve max too large');
await ctorFails('ctor: one judge', { j: [key.A, zero, zero, zero, zero] }, 'at least two judges');
await ctorFails('ctor: the same judge twice', { j: [key.A, key.A, zero, zero, zero] }, 'judges must differ');
await ctorFails('ctor: slot 2 repeats slot 0', { j: [key.A, key.B, key.A, zero, zero] }, 'judges must differ');

let pot = await deploy(ctorArgs());
check('deploy: two judges, open, empty pot', L(pot).open && L(pot).judges.size() === 2n && L(pot).pot === 0n);

// ---- opening runs ------------------------------------------------------------------------------
const run1 = sha('2026-11-20T2200-official');
fails('open: not a judge', await call(pot, 'openRun', [b32(), 0n, run1, BigInt(START), RES, STEP]), 'not a judge');
fails('open: wrong slot', await call(pot, 'openRun', [secret.A, 1n, run1, BigInt(START), RES, STEP]), 'not a judge');
fails('open: reserve below the bounds', await call(pot, 'openRun', [...J('A'), run1, BigInt(START), 1n, 1n]), 'reserve out of bounds');
fails('open: reserve above the bounds', await call(pot, 'openRun', [...J('A'), run1, BigInt(START), 10n ** 11n, STEP]), 'reserve out of bounds');
fails('open: no minimum raise', await call(pot, 'openRun', [...J('A'), run1, BigInt(START), RES, 0n]), 'minimum raise');
fails('open: raise above the reserve', await call(pot, 'openRun', [...J('A'), run1, BigInt(START), RES, RES + 1n]), 'minimum raise');
fails('open: auction would already be closed', await call(pot, 'openRun', [...J('A'), run1, BigInt(START), RES, STEP], CLOSE), 'too late');
ok('open: judge A opens run 1', await call(pot, 'openRun', [...J('A'), run1, BigInt(START), RES, STEP]));
check('open: closes an hour before the start', L(pot).closeAt.lookup(run1) === BigInt(CLOSE));
fails('open: twice', await call(pot, 'openRun', [...J('B'), run1, BigInt(START), RES, STEP]), 'run already open');

// ---- the auction -------------------------------------------------------------------------------
fails('bid: no such run', await bid(pot, sha('nope'), wallet.s1, RES), 'no such run');
fails('bid: naming no wallet', await bid(pot, run1, zero, RES), 'names a wallet');
fails('bid: below the reserve', await bid(pot, run1, wallet.s1, RES - 1n), 'at least the reserve');
ok('bid: s1 at the reserve', await bid(pot, run1, wallet.s1, RES));
check('bid: s1 on top, one bid', L(pot).topBid.lookup(run1) === RES && hex(L(pot).topWallet.lookup(run1)) === hex(wallet.s1) && L(pot).bids.lookup(run1) === 1n);
check('bid: banner hash and link recorded', hex(L(pot).banner.lookup(run1)) === hex(sha(`img-${RES}`)) && new TextDecoder().decode(L(pot).bannerLink.lookup(run1)).startsWith('https://example.com/banner.png'));
// Top 100: the step (+20) is more than 10% (+10): 119 fails, 120 passes.
fails('bid: raise below the minimum raise', await bid(pot, run1, wallet.s2, RES + STEP - 1n), 'minimum raise');
ok('bid: s2 raises by the minimum raise', await bid(pot, run1, wallet.s2, RES + STEP));
check('bid: s2 on top', hex(L(pot).topWallet.lookup(run1)) === hex(wallet.s2) && L(pot).topBid.lookup(run1) === RES + STEP);
// Top 120, step 20: 10% is 12, so the step decides again: 139 fails. Raise the top far above the step:
ok('bid: s3 jumps to 1,000', await bid(pot, run1, wallet.s3, 1_000_000_000n));
// Top 1,000: 10% (100) is more than the step (20): 1,020 passes the step but not 10%.
fails('bid: raise below 10%', await bid(pot, run1, wallet.s1, 1_000_000_000n + STEP), 'at least 10%');
ok('bid: s1 raises by 10%', await bid(pot, run1, wallet.s1, 1_100_000_000n));
check('bid: four bids, s1 on top at 1,100', L(pot).bids.lookup(run1) === 4n && L(pot).topBid.lookup(run1) === 1_100_000_000n);
fails('bid: too large', await bid(pot, run1, wallet.s2, 10n ** 16n), 'bid too large');
check('bid: the close hasn\'t moved (early bids)', L(pot).closeAt.lookup(run1) === BigInt(CLOSE));

// The soft close: a bid in the last 5 minutes moves the close 5 minutes later, up to start - 30 min.
ok('soft close: bid 4 min before the close', await bid(pot, run1, wallet.s2, 1_210_000_000n, CLOSE - 240));
check('soft close: close moved 5 min later', L(pot).closeAt.lookup(run1) === BigInt(CLOSE + 300));
ok('soft close: bid in the extension', await bid(pot, run1, wallet.s3, 1_331_000_000n, CLOSE + 200));
check('soft close: moved again', L(pot).closeAt.lookup(run1) === BigInt(CLOSE + 600));
// Keep extending to the cap (start - 30 min = CLOSE + 1800).
let top = 1_331_000_000n, t = CLOSE + 500, who = [wallet.s1, wallet.s2];
for (let i = 0; i < 8; i++) {
  top = top * 11n / 10n + 1n;
  await bid(pot, run1, who[i % 2], top, t);
  t = Number(L(pot).closeAt.lookup(run1)) - 100;
}
check('soft close: capped at 30 min before the start', L(pot).closeAt.lookup(run1) === BigInt(START - 1800), `closeAt ${L(pot).closeAt.lookup(run1) - BigInt(CLOSE)} s after the first close`);
fails('bid: after the close', await bid(pot, run1, wallet.s1, top * 2n, START - 1800), 'the auction is closed');
const won = L(pot).topBid.lookup(run1);
const sponsor1 = L(pot).topWallet.lookup(run1);

// ---- adding to the pot -------------------------------------------------------------------------
fails('add: nothing', await call(pot, 'addToPot', [0n]), 'nothing to add');
ok('add: 20 tNIGHT, no banner', await call(pot, 'addToPot', [20_000_000n]));
check('add: in the pot', L(pot).pot === 20_000_000n);

// ---- judging a valid run -----------------------------------------------------------------------
const o1 = outcome(run1, 0, true, wallet.win);
fails('attest: before the run starts', await call(pot, 'attest', [...J('A'), o1], START - 60), "hasn't started");
fails('attest: a winner with no wallet', await call(pot, 'attest', [...J('A'), outcome(run1, 0, true, zero)], START + 3600), 'pot winners');
fails('attest: the operator as pot winner', await call(pot, 'attest', [...J('A'), outcome(run1, 0, true, wallet.op)], START + 3600), 'pot winners');
// A judge can replace its vote until two agree: A first names another winner, then changes it.
const o1x = outcome(run1, 0, true, wallet.s3);
ok('attest: A, a different winner first', await call(pot, 'attest', [...J('A'), o1x], START + 3600));
ok('attest: B, the winner', await call(pot, 'attest', [...J('B'), o1], START + 3600));
check('attest: A and B differ: not agreed', !L(pot).agreed.member(pureCircuits.runKey(run1)));
fails('attest: A repeats its vote', await call(pot, 'attest', [...J('A'), o1x], START + 3600), 'already attested this outcome');
ok('attest: A replaces its vote', await call(pot, 'attest', [...J('A'), o1], START + 3600));
check('attest: now agreed', L(pot).agreed.member(pureCircuits.runKey(run1)));
fails('attest: no change once agreed (A is on record)', await call(pot, 'attest', [...J('A'), o1x], START + 3600), 'already on record');
fails('bid: once judged', await bid(pot, run1, wallet.s1, won * 2n, START + 3600), 'this run is judged');
fails('settle: share too small', await call(pot, 'settle', settleArgs(pot, o1, tenth(won) - 1n), START + 3600), 'a tenth of the winning bid');
fails('settle: share too big', await call(pot, 'settle', settleArgs(pot, o1, tenth(won) + 1n), START + 3600), 'a tenth of the winning bid');
const p1 = potAfter(pot, o1, tenth(won)); // the pot as settle sees it: what was there, plus 90% of the bid
ok('settle: pays the winner', await call(pot, 'settle', settleArgs(pot, o1, tenth(won)), START + 3600));
const kept1 = p1 / 10n; // v5: no rookie, so the rookie's tenth of the pot stays (one winner takes the rest)
check('settle: pot paid out but the rookie tenth, operator due a tenth, the bid kept on record', L(pot).pot === kept1 && L(pot).operatorDue === tenth(won) && L(pot).topBid.lookup(run1) === won && L(pot).payouts === 1n, `pot ${L(pot).pot}`);
fails('settle: twice', await call(pot, 'settle', settleArgs(pot, o1, tenth(won)), START + 3600), 'already settled');
check('sponsor recorded for the run', hex(sponsor1).length === 64);

// ---- a winner, but nothing in the pot (no bid, nothing rolled over): settles, pays nobody -------
const run0 = sha('2026-11-20T2300-official');
const pot0 = await deploy(ctorArgs());
ok('empty pot: open', await call(pot0, 'openRun', [...J('A'), run0, BigInt(START), RES, STEP]));
const oz = outcome(run0, 0, true, wallet.win);
await call(pot0, 'attest', [...J('A'), oz], START + 3600);
await call(pot0, 'attest', [...J('B'), oz], START + 3600);
ok('empty pot: settles', await call(pot0, 'settle', settleArgs(pot0, oz, 0n), START + 3600));
check('empty pot: no payout, a rollover', L(pot0).payouts === 0n && L(pot0).rollovers === 1n);

// ---- a run with a bid and no winner: rolls over --------------------------------------------------
const run2 = sha('2026-11-21T2200-official');
ok('open: run 2', await call(pot, 'openRun', [...J('B'), run2, BigInt(START + 86_400), RES, STEP], T0 + 100));
ok('bid: run 2 at the reserve', await bid(pot, run2, wallet.s1, RES, T0 + 200));
const o2 = outcome(run2, 0, false);
await call(pot, 'attest', [...J('A'), o2], START + 90_000);
await call(pot, 'attest', [...J('B'), o2], START + 90_000);
ok('settle: no winner', await call(pot, 'settle', settleArgs(pot, o2, tenth(RES)), START + 90_000));
check('rollover: 90% of the bid stays in the pot', L(pot).pot === kept1 + RES - tenth(RES) && L(pot).rollovers === 1n, `pot ${L(pot).pot}`);

// ---- a run with no bid and no winner -------------------------------------------------------------
const run3 = sha('2026-11-22T2200-official');
ok('open: run 3', await call(pot, 'openRun', [...J('A'), run3, BigInt(START + 172_800), RES, STEP], T0 + 300));
const o3 = outcome(run3, 0, false);
await call(pot, 'attest', [...J('A'), o3], START + 180_000);
await call(pot, 'attest', [...J('B'), o3], START + 180_000);
fails('settle: no bid, share must be 0', await call(pot, 'settle', settleArgs(pot, o3, 1n), START + 180_000), 'a tenth');
ok('settle: no bid, rolls over', await call(pot, 'settle', settleArgs(pot, o3, 0n), START + 180_000));
check('rollover: pot unchanged', L(pot).pot === kept1 + RES - tenth(RES) && L(pot).rollovers === 2n);

// ---- a void run: the sponsor gets the winning bid back -------------------------------------------
const run4 = sha('2026-11-23T2200-official');
ok('open: run 4', await call(pot, 'openRun', [...J('A'), run4, BigInt(START + 259_200), RES, STEP], T0 + 400));
ok('bid: run 4', await bid(pot, run4, wallet.s2, RES * 3n, T0 + 500));
const o4 = outcome(run4, 1);
await call(pot, 'attest', [...J('A'), o4], START + 270_000);
await call(pot, 'attest', [...J('B'), o4], START + 270_000);
const due4 = L(pot).operatorDue, pot4 = L(pot).pot;
ok('settle: void', await call(pot, 'settle', settleArgs(pot, o4, 0n), START + 270_000));
check('void: settled, the bid on record, pot and operator due unchanged', L(pot).settled.member(pureCircuits.runKey(run4)) && L(pot).topBid.lookup(run4) === RES * 3n && L(pot).pot === pot4 && L(pot).operatorDue === due4 && L(pot).voids === 1n);

// ---- sweep -------------------------------------------------------------------------------------
ok('sweep: the operator\'s share', await call(pot, 'sweep', []));
check('sweep: nothing due after', L(pot).operatorDue === 0n);
fails('sweep: twice', await call(pot, 'sweep', []), 'nothing due');

// ---- rotation ----------------------------------------------------------------------------------
const rot = { slot: 2n, key: key.C, nonce: b32() };
ok('rotate: A backs adding C', await call(pot, 'rotate', [...J('A'), rot]));
check('rotate: one backer is not enough', L(pot).judges.size() === 2n);
ok('rotate: B backs it', await call(pot, 'rotate', [...J('B'), rot]));
check('rotate: C is a judge', L(pot).judges.size() === 3n);
fails('rotate: carried out once', await call(pot, 'rotate', [...J('C'), rot]), 'already carried out');

// ---- the move ----------------------------------------------------------------------------------
const run5 = sha('2026-11-24T2200-official');
ok('open: run 5 (still open at the move)', await call(pot, 'openRun', [...J('A'), run5, BigInt(START + 345_600), RES, STEP], T0 + 600));
ok('bid: run 5', await bid(pot, run5, wallet.s1, RES, T0 + 700));
const mv = outcome(sha('move-season-3'), 2, false, zero, b32(), 'move');
fails('move: a run\'s id', await call(pot, 'attest', [...J('A'), outcome(run5, 2, false, zero, b32(), 'move')], START + 400_000), "a move can't use a run's id");
await call(pot, 'attest', [...J('A'), mv]);
await call(pot, 'attest', [...J('C'), mv]);
ok('settle: the move', await call(pot, 'settle', settleArgs(pot, mv, 0n)));
check('move: pot sent, closed', L(pot).pot === 0n && !L(pot).open);
fails('bid: after the move', await bid(pot, run5, wallet.s2, RES * 2n, T0 + 800), 'this pot has moved');
fails('add: after the move', await call(pot, 'addToPot', [1n]), 'this pot has moved');
// The open run's sponsor isn't stranded: judged void, the bid goes back.
const o5 = outcome(run5, 1);
await call(pot, 'attest', [...J('A'), o5], START + 360_000);
await call(pot, 'attest', [...J('B'), o5], START + 360_000);
ok('settle: a run open at the move, void: its bid back', await call(pot, 'settle', settleArgs(pot, o5, 0n), START + 360_000));
check('move: run 5 settled as void after the move', L(pot).settled.member(pureCircuits.runKey(run5)) && L(pot).voids === 2n);
// A run open at the move, judged valid with no winner: its share can't roll over (the pot can't move
// again): it follows the pot to the migration address.
const pm = await deploy(ctorArgs());
const r6 = sha('2026-11-25T2200-official');
ok('post-move: open a run', await call(pm, 'openRun', [...J('A'), r6, BigInt(START), RES, STEP]));
ok('post-move: a bid', await bid(pm, r6, wallet.s1, RES));
const mv2 = outcome(sha('move-x'), 2, false, zero, b32(), 'move');
await call(pm, 'attest', [...J('A'), mv2]); await call(pm, 'attest', [...J('B'), mv2]);
ok('post-move: the move', await call(pm, 'settle', settleArgs(pm, mv2, 0n)));
const o6 = outcome(r6, 0, false);
await call(pm, 'attest', [...J('A'), o6], START + 3600); await call(pm, 'attest', [...J('B'), o6], START + 3600);
ok('post-move: the run settles, no winner', await call(pm, 'settle', settleArgs(pm, o6, tenth(RES)), START + 3600));
check('post-move: nothing left in the pot (sent on), the operator\'s tenth due', L(pm).pot === 0n && L(pm).operatorDue === tenth(RES));

// v4: a run open at a move, judged with two winners: the indivisible remainder goes on too (nothing stranded).
const pm2 = await deploy(ctorArgs());
const r7 = sha('2026-11-30T2200-official');
ok('post-move tie: open', await call(pm2, 'openRun', [...J('A'), r7, BigInt(START), RES, STEP]));
ok('post-move tie: an odd bid', await bid(pm2, r7, wallet.s1, RES + 1n));
const mv3 = outcome(sha('move-y'), 2, false, zero, b32(), 'move');
await call(pm2, 'attest', [...J('A'), mv3]); await call(pm2, 'attest', [...J('B'), mv3]);
ok('post-move tie: the move', await call(pm2, 'settle', settleArgs(pm2, mv3, 0n)));
const o7 = outcomeN(r7, 0, [wallet.s2, wallet.s3]);
await call(pm2, 'attest', [...J('A'), o7], START + 3600); await call(pm2, 'attest', [...J('B'), o7], START + 3600);
ok('post-move tie: settles', await call(pm2, 'settle', settleArgs(pm2, o7, tenth(RES + 1n)), START + 3600));
check('post-move tie: nothing left in the closed pot', L(pm2).pot === 0n, `pot ${L(pm2).pot}`);

// ---- v4: a true tie splits the pot --------------------------------------------------------------
const tp = await deploy(ctorArgs());
const rt = sha('2026-12-01T2200-official');
ok('tie: open', await call(tp, 'openRun', [...J('A'), rt, BigInt(START), RES, STEP]));
ok('tie: a bid', await bid(tp, rt, wallet.s3, 1_000_000_001n));
const two = outcomeN(rt, 0, [wallet.s1, wallet.s2]);
fails('tie: the same wallet twice', await call(tp, 'attest', [...J('A'), outcomeN(rt, 0, [wallet.s1, wallet.s1])], START + 3600), 'pot winners');
fails('tie: an empty winner', await call(tp, 'attest', [...J('A'), outcomeN(rt, 0, [wallet.s1, zero])], START + 3600), 'pot winners');
fails('tie: the operator among them', await call(tp, 'attest', [...J('A'), outcomeN(rt, 0, [wallet.s1, wallet.op])], START + 3600), 'pot winners');
fails('tie: six winners', await call(tp, 'attest', [...J('A'), { ...outcomeN(rt, 0, [wallet.s1, wallet.s2]), winners: 6n }], START + 3600), 'pot winners');
fails('tie: a wallet past the count', await call(tp, 'attest', [...J('A'), { ...outcomeN(rt, 0, [wallet.s1]), winner: [wallet.s1, wallet.s2, zero, zero, zero] }], START + 3600), 'pot winners');
ok('tie: A names two winners', await call(tp, 'attest', [...J('A'), two], START + 3600));
ok('tie: B agrees', await call(tp, 'attest', [...J('B'), two], START + 3600));
const share = tenth(1_000_000_001n), potT = 1_000_000_001n - share, each = (potT - potT / 10n) / 2n; // v5: winners share 9/10
fails('tie: each too small', await call(tp, 'settle', settleArgs(tp, two, share, each - 1n), START + 3600), 'over the winners');
fails('tie: each too big', await call(tp, 'settle', settleArgs(tp, two, share, each + 1n), START + 3600), 'over the winners');
fails('tie: each 0 with winners and a pot', await call(tp, 'settle', settleArgs(tp, two, share, 0n), START + 3600), 'over the winners');
ok('tie: settles, two equal shares', await call(tp, 'settle', settleArgs(tp, two, share, each), START + 3600));
check('tie: no rookie, so its tenth stays, with what doesn\'t divide', L(tp).pot === potT - each * 2n && L(tp).payouts === 1n, `pot ${L(tp).pot}`);
check('tie: the operator\'s tenth due', L(tp).operatorDue === share);
// Five winners, the most there can be.
const r5 = sha('2026-12-02T2200-official');
ok('five: open', await call(tp, 'openRun', [...J('A'), r5, BigInt(START + 86_400), RES, STEP], T0 + 10));
ok('five: a bid', await bid(tp, r5, wallet.s3, RES, T0 + 20));
const five = outcomeN(r5, 0, [wallet.s1, wallet.s2, wallet.win, b32(), b32()]);
ok('five: A', await call(tp, 'attest', [...J('A'), five], START + 90_000));
ok('five: B', await call(tp, 'attest', [...J('B'), five], START + 90_000));
const before5 = L(tp).pot;
ok('five: settles', await call(tp, 'settle', settleArgs(tp, five, tenth(RES)), START + 90_000));
const p5 = before5 + RES - tenth(RES);
check('five: each a fifth of nine tenths, the rest stays', L(tp).pot === p5 - 5n * ((p5 - p5 / 10n) / 5n));
// Winners named but the pot under one atomic unit each: a rollover (no zero transfers).
const tiny = await deploy(ctorArgs());
const rz = sha('2026-12-03T2200-official');
ok('tiny: open', await call(tiny, 'openRun', [...J('A'), rz, BigInt(START), RES, STEP]));
const tz = outcomeN(rz, 0, [wallet.s1, wallet.s2]);
await call(tiny, 'attest', [...J('A'), tz], START + 3600); await call(tiny, 'attest', [...J('B'), tz], START + 3600);
ok('tiny: an empty pot with two winners settles as a rollover', await call(tiny, 'settle', settleArgs(tiny, tz, 0n, 0n), START + 3600));
check('tiny: counted as a rollover', L(tiny).rollovers === 1n && L(tiny).payouts === 0n);

// ---- v5: the rookie's tenth -----------------------------------------------------------------------
const rp = await deploy(ctorArgs());
const rr = sha('2026-12-04T2200-official');
ok('rookie: open', await call(rp, 'openRun', [...J('A'), rr, BigInt(START), RES, STEP]));
ok('rookie: a bid', await bid(rp, rr, wallet.s3, 1_000_000_003n));
fails('rookie: also a winner', await call(rp, 'attest', [...J('A'), outcomeN(rr, 0, [wallet.s1], zero, 'r', wallet.s1)], START + 3600), 'the rookie');
fails('rookie: the operator', await call(rp, 'attest', [...J('A'), outcomeN(rr, 0, [wallet.s1], zero, 'r', wallet.op)], START + 3600), 'the rookie');
fails('rookie: with no winner', await call(rp, 'attest', [...J('A'), outcomeN(rr, 0, [], zero, 'r', wallet.s2)], START + 3600), 'the rookie');
fails('rookie: flag without a wallet', await call(rp, 'attest', [...J('A'), { ...outcomeN(rr, 0, [wallet.s1]), hasRookie: true }], START + 3600), 'the rookie');
fails('rookie: a wallet without the flag', await call(rp, 'attest', [...J('A'), { ...outcomeN(rr, 0, [wallet.s1]), rookie: wallet.s2 }], START + 3600), 'the rookie');
fails('rookie: on a void run', await call(rp, 'attest', [...J('A'), outcomeN(rr, 1, [], zero, 'r', wallet.s2)], START + 3600), 'only a valid run');
const ro = outcomeN(rr, 0, [wallet.s1], zero, 'r', wallet.s2);
ok('rookie: A', await call(rp, 'attest', [...J('A'), ro], START + 3600));
ok('rookie: B', await call(rp, 'attest', [...J('B'), ro], START + 3600));
const rs = tenth(1_000_000_003n), rpot = 1_000_000_003n - rs, rkT = rpot / 10n, re = rpot - rkT;
fails('rookie: tenth too small', await call(rp, 'settle', settleArgs(rp, ro, rs, re, rkT - 1n), START + 3600), 'a tenth of the pot');
fails('rookie: tenth too big', await call(rp, 'settle', settleArgs(rp, ro, rs, re, rkT + 1n), START + 3600), 'a tenth of the pot');
fails('rookie: the winner given the whole pot', await call(rp, 'settle', settleArgs(rp, ro, rs, rpot, rkT), START + 3600), 'the rest over the winners');
ok('rookie: settles: a tenth to the rookie, nine tenths to the winner', await call(rp, 'settle', settleArgs(rp, ro, rs, re, rkT), START + 3600));
check('rookie: the pot is empty after (one winner takes all the rest)', L(rp).pot === 0n && L(rp).payouts === 1n, `pot ${L(rp).pot}`);
// No rookie, one winner: the tenth stays for the next run.
const rr2 = sha('2026-12-05T2200-official');
ok('no rookie: open', await call(rp, 'openRun', [...J('A'), rr2, BigInt(START + 86_400), RES, STEP], T0 + 10));
ok('no rookie: a bid', await bid(rp, rr2, wallet.s3, RES, T0 + 20));
const nr = outcomeN(rr2, 0, [wallet.s1]);
await call(rp, 'attest', [...J('A'), nr], START + 90_000); await call(rp, 'attest', [...J('B'), nr], START + 90_000);
const p2 = RES - tenth(RES);
ok('no rookie: settles', await call(rp, 'settle', settleArgs(rp, nr, tenth(RES)), START + 90_000));
check('no rookie: its tenth stays in the pot', L(rp).pot === p2 / 10n, `pot ${L(rp).pot}`);

// ---- v6: every judge on record, even after two agree --------------------------------------------
const lp = await deploy(ctorArgs({ j: [key.A, key.B, key.C, zero, zero] }));
const lr = sha('2026-12-06T2200-official'), lr2 = sha('2026-12-07T2200-official');
ok('late: open', await call(lp, 'openRun', [...J('A'), lr, BigInt(START), RES, STEP]));
ok('late: open another', await call(lp, 'openRun', [...J('A'), lr2, BigInt(START + 86_400), RES, STEP], T0 + 10));
const lo = outcomeN(lr, 0, [wallet.s1]), lx = outcomeN(lr, 0, [wallet.s2]);
const rk = pureCircuits.runKey(lr), voteOf = (pot, who, r) => (L(pot).votes.member(pureCircuits.pairKey(r, key[who])) ? hex(L(pot).votes.lookup(pureCircuits.pairKey(r, key[who]))) : null);
ok('late: A', await call(lp, 'attest', [...J('A'), lo], START + 3600));
ok('late: B (agreed)', await call(lp, 'attest', [...J('B'), lo], START + 3600));
const agreedHash = hex(L(lp).agreed.lookup(rk));
ok('late: C posts after the agreement: recorded', await call(lp, 'attest', [...J('C'), lo], START + 3600));
check('late: C on record, the same as the agreed outcome', voteOf(lp, 'C', rk) === agreedHash);
check('late: the agreed outcome unchanged', hex(L(lp).agreed.lookup(rk)) === agreedHash);
fails('late: C again', await call(lp, 'attest', [...J('C'), lo], START + 3600), 'already on record');
fails('late: C changing its vote', await call(lp, 'attest', [...J('C'), lx], START + 3600), 'already on record');
// A late vote that disagrees is recorded too (and changes nothing): visible beside the result.
const lo2 = outcomeN(lr2, 0, [wallet.s1]), lx2 = outcomeN(lr2, 0, [wallet.s2]), rk2 = pureCircuits.runKey(lr2);
ok('late: A on the second run', await call(lp, 'attest', [...J('A'), lo2], START + 90_000));
ok('late: B on the second run (agreed)', await call(lp, 'attest', [...J('B'), lo2], START + 90_000));
ok('late: settle the second run', await call(lp, 'settle', settleArgs(lp, lo2, 0n), START + 90_000));
ok('late: C posts a different outcome after the settle: recorded', await call(lp, 'attest', [...J('C'), lx2], START + 90_000));
check('late: C on record, and it differs from the agreed one', voteOf(lp, 'C', rk2) !== null && voteOf(lp, 'C', rk2) !== hex(L(lp).agreed.lookup(rk2)));
check('late: still settled once, the agreed outcome unchanged', L(lp).settled.member(rk2) && hex(L(lp).agreed.lookup(rk2)) !== voteOf(lp, 'C', rk2));
// A judge rotated in later: no late votes on runs opened before it was seated; late votes on later runs.
const dSecret = b32(), dKey = pureCircuits.judgeKey(dSecret);
const rotD = { slot: 2n, key: dKey, nonce: b32() };
ok('late: A backs D in C\'s slot', await call(lp, 'rotate', [...J('A'), rotD], START + 90_000));
ok('late: B backs it (D seated)', await call(lp, 'rotate', [...J('B'), rotD], START + 90_000));
const lr3 = sha('2026-12-08T2200-official');
ok('late: open a run after D was seated', await call(lp, 'openRun', [...J('A'), lr3, BigInt(START + 172_800), RES, STEP], START + 90_000));
fails('late: D on a run opened before it was seated', await call(lp, 'attest', [dSecret, 2n, lo], START + 90_000), 'seated after the run opened');
const lo3 = outcomeN(lr3, 0, [wallet.s1]);
await call(lp, 'attest', [...J('A'), lo3], START + 180_000); await call(lp, 'attest', [...J('B'), lo3], START + 180_000);
ok('late: D on a run opened after it was seated: recorded', await call(lp, 'attest', [dSecret, 2n, lo3], START + 180_000));
check('late: D on record', L(lp).votes.member(pureCircuits.pairKey(pureCircuits.runKey(lr3), dKey)));
// A move takes no late votes.
const lmv = outcome(sha('move-v6-late'), 2, false, zero, b32(), 'move');
await call(lp, 'attest', [...J('A'), lmv], START + 180_000); await call(lp, 'attest', [...J('B'), lmv], START + 180_000);
fails('late: no late vote on a move', await call(lp, 'attest', [dSecret, 2n, lmv], START + 180_000), 'a move takes no late votes');
check('late: runs opened counted', L(lp).opened === 3n, `opened ${L(lp).opened}`);
// A switch: after the pot moves, a run that hasn't started is judged void at once and its bid goes back;
// before the move, it can't be.
const sp = await deploy(ctorArgs());
const sr = sha('2026-12-09T2200-official');
ok('switch: open a run', await call(sp, 'openRun', [...J('A'), sr, BigInt(START), RES, STEP]));
ok('switch: a bid', await bid(sp, sr, wallet.s1, RES, T0 + 10));
const sv = outcome(sr, 1);
fails('switch: void before the start, pot not moved', await call(sp, 'attest', [...J('A'), sv], T0 + 20), "the run hasn't started");
const smv = outcome(sha('move-v6-switch'), 2, false, zero, b32(), 'move');
await call(sp, 'attest', [...J('A'), smv], T0 + 30); await call(sp, 'attest', [...J('B'), smv], T0 + 30);
ok('switch: the move', await call(sp, 'settle', settleArgs(sp, smv, 0n), T0 + 30));
fails('switch: still no valid result before the start', await call(sp, 'attest', [...J('A'), outcome(sr, 0, false)], T0 + 40), "the run hasn't started");
ok('switch: A, void at once after the move', await call(sp, 'attest', [...J('A'), sv], T0 + 40));
ok('switch: B agrees', await call(sp, 'attest', [...J('B'), sv], T0 + 40));
ok('switch: settled before the start: the bid back', await call(sp, 'settle', settleArgs(sp, sv, 0n), T0 + 50));
check('switch: settled as void', L(sp).settled.member(pureCircuits.runKey(sr)) && L(sp).voids === 1n);

const failed = results.filter(([ok]) => !ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
