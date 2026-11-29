# The switch to rules v4.1 and the v6 pot (first run 2026-11-29 22:00 UTC)

Rules v4.1 (the glance notices the closest follower) and the v6 pot (every judge's vote on record) go
live together, in the early hours of 2026-11-29 UTC (operator: "switch can go tonight"). The 2026-11-28
run was the last on v4 and v5; the 2026-11-29 run is the first on v4.1 and v6. Steps marked
**(operator)** need the operator's go-ahead at the time. Never during the pig race (no deploys or
restarts 20:45–21:25 UTC) or a run (22:00–22:20).

The 2026-11-29 run is already open on v5, with its sponsor auction (top bid: halfhand.dev, 4,000.07
tNIGHT). Policy (operator): the rules can always change, and a current sponsor is refunded. v5 returns a
bid only through a void result after the run's start, so v5's copy of 2026-11-29 is judged void after
22:00 UTC on 2026-11-29 (step 9); the run opens afresh on v6. From v6 on, a void can be settled at once
after a move, so later switches refund straight away. Judges A, B and C are seated on v6 as on v5 (keys
`9eee698e…`, `e7cfed68…`, `596eeb6c…`).

## Before the switch

- **Rehearsal on Preview passed** with the final contract (a v6 test pot, test judge keys A, B, C, a
  synthetic run file whose agents all point at the lab's test wallet): open, bid, record under v4.1,
  attest by A and B, settle, C's late vote on record.
- **PR reviewed** (rules v4.1 + pot v6), merged in step 1.
- **The full v6 compile** (`contract/managed/tail-pot-v6`, proving keys) on the lab, copied to judge
  A: both machines hold the same `index.js` and keys.

## 1. Merge, seal **(operator: "merge after rehearsal")**

- Merge the v4.1 PR. `SEAL.sha256` lists v4.1's files; its sha256 is the game hash v6 is deployed
  with (`03bbe8f84fd9d6c160ca4a605f8029c5e4b3262186cd9e034e76eb71646e4761`). The sealed files go to the
  public repo (tag `tail-rules-v4.1`).

## 2. The recorders get v4.1

As for v5: games server `~/app/tail-the-pup-patrol` (restart `tail-watch` and `tail-second`), lab
`~/midnight/tail-rec`, judge B's stage recorder. Each holds `judge.mjs`, `rules.json`, `beacon.mjs`,
`vendor/`, `veterans.json`, `central-grid.json` from main. Check: `sha256sum -c SEAL.sha256`.

## 3. Deploy v6 **(operator)**

Lab (judge B's wallet pays), with v4.1's seal, the same operator, migration, reserves, judges and
organizer as v5:

```sh
node deploy-v6.mjs SEAL.sha256 <operator mn_addr> <migration mn_addr> 1000000 10000000000 <A key>,<B key>,<C key> <organizer agent id>
```

Copy `deployment-v6.json` to judge A. The public record `pot/deployments/v6.json` is the same file with
the organizer id replaced by its hash (`organizerAgentIdHash`), as for v5. Check on both:
`TAIL_POT_DEPLOYMENT=deployment-v6.json node call-v3.mjs status`.

## 4. Move v5's pot into v6 **(operator)**

```sh
# judge A (games server) and judge B (lab), each, on v5:
TAIL_POT_DEPLOYMENT=deployment-v5.json node call-v3.mjs move A move-to-v6 <v6 address>   # B on the lab
TAIL_POT_DEPLOYMENT=deployment-v5.json node call-v3.mjs settle move-to-v6                # once two posted
```

The pot goes to the migration wallet (the lab wallet); then on the lab
`TAIL_POT_DEPLOYMENT=deployment-v6.json node call-v3.mjs add <that amount>`. v5 is then closed.

## 5. Point everything at v6

- The default deployment becomes `deployment-v6.json` in `judge-a-tick.sh`, `attest-v3-a.sh`,
  `settle-v3-a.sh`, `open-run-v3-a.sh`, `pot-night-v3.sh`, the two banner cron lines and
  `tail-pot-balance.service` (daemon-reload).
- Judge B's wait for outside judges: `TAIL_WAIT_MINUTES` 60 → 15. On v6 a judge posting after the
  agreement is still on record, so B no longer needs to hold back.

## 6. Open the 2026-11-29 run on v6

Games server: `./open-run-v3-a.sh today` (v6's own open markers are empty, so it opens). The auction
closes at 21:00 UTC on 2026-11-29. The site's sponsor banner and auction then follow v6.

## 7. The pages

Build the sponsor page on the lab against v6 (`fund/build.sh <…/managed/tail-pot-v6> out`), copy it to
the site, and `deploy/publish.sh` (v4.1's `rules.json` and rules text). Check in a browser: the
auction, the Rules (v4.1), the sponsor page bidding on v6.

## 8. Judge-tools release 2 for outside judges

`judge-current.json`: tag `tail-judge-tools-v6`, release 2, version 6, the v6 pot, game hash
`03bbe8f8…`, proof server 9.0.1, compiler 0.36.0; the tag signed with the release key. Tell judge C
to run `judge.sh update` before 2026-11-29 21:00 UTC (their daily cron also picks it up).
`judge.sh status` must show v6 and the 2026-11-29 run.

Judge C judged the 2026-11-28 run on v5 (it posted first), so nothing on v5 is waiting for it.

## 9. After the 2026-11-29 run: refund v5's copy (on v5 only)

```sh
# each judge, after 22:00 UTC on 2026-11-29, on v5 only:
TAIL_POT_DEPLOYMENT=deployment-v5.json node call-v3.mjs refund-sponsor A 2026-11-29T2200-official   # B on the lab
TAIL_POT_DEPLOYMENT=deployment-v5.json node call-v3.mjs settle 2026-11-29T2200-official             # once two posted
```

By hand, not through `settle-v3-a.sh`, and **no `record-payout-v3.mjs`**: v5's copy shares the run's id,
and the site's payouts must show the v6 result.

## If the rehearsal or a step before the move fails

Stop: the pot stays on v5 and 2026-11-29 runs there on v4 (its auction stands). Nothing was merged or
published yet, or put the recorders back on v4's files (`SEAL.sha256` of v4 matches v5's game hash
`ea28e472…`). Once the pot has moved (step 4), go forward: v5 is closed.
