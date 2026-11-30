# The switch to rules v4.2 (a new v6 pot)

Rules v4.2 removes every newcomer rule (glance immunity, slower suspicion, the quick-exit count) and with
them the rookie prize: the recorders write no newcomers, so the judges never name a rookie and pot v6
keeps that tenth in the pot for the next run. The pot contract's code doesn't change, but each pot is
deployed with the game hash of its rules, so v4.2 gets a fresh pot of the same v6 contract. Steps marked
**(operator)** need the operator's go-ahead at the time. Never during the pig race (no deploys or restarts
20:45–21:25 UTC) or a run (22:00–22:20). SWITCH-V6.md has the commands in full; only what differs is here.

The run after the switch is open on the old pot with its auction. Policy (operator): a current sponsor is
refunded at once. On a v6 pot that's immediate: after the move, its copy of that run is judged void and
settled before the start (pot v6 allows a void before the start once the pot has moved).

## 0. Before

- PR reviewed; a rehearsal isn't needed for the contract (unchanged), but replay the latest nights under
  v4.2 (the same winners as v4.1 on 2026-11-25..29: the newcomer rules never decided a result).
- Game hash (the new `SEAL.sha256`): `bf6858978095c4a849eb79c923597ea9da6b65a3458f50495e558323273da967`.

## 1. Merge **(operator)**, after the last v4.1 run is settled and recorded

## 2. The recorders get v4.2

As in SWITCH-V6.md step 2 (games server: restart `tail-watch` and `tail-second`; lab `~/midnight/tail-rec`).
`sha256sum -c SEAL.sha256` on each.

## 3. Deploy the new pot **(operator)**

On the lab, in `~/midnight/tail-pot-kit`: copy the merged `SEAL.sha256` in as `SEAL-v4.2.sha256` (its sha256 is
the game hash above; check it), keep the old record as `deployment-v6-r41.json` (the v4.1 pot), then deploy
with the new seal, the same operator, migration, reserves, judges A, B, C and organizer:

```sh
mv deployment-v6.json deployment-v6-r41.json
TAIL_POT_DEPLOYMENT=$PWD/deployment-v6.json node deploy-v6.mjs SEAL-v4.2.sha256 <operator> <migration> 1000000 10000000000 <A>,<B>,<C> "$ORG"
```

On judge A (games server) the same: old file to `deployment-v6-r41.json`, the new one as
`deployment-v6.json`. The scripts and services already use `deployment-v6.json`.

## 4. Move the v4.1 pot into the new one **(operator)**

On the old pot (`TAIL_POT_DEPLOYMENT=deployment-v6-r41.json`): `move A move-to-v4-2 <new address>`, B the
same, `settle move-to-v4-2`; then on the lab `TAIL_POT_DEPLOYMENT=deployment-v6.json node call-v3.mjs add
<that amount>`.

## 5. Refund the open run's sponsor at once (old pot)

The next run is open on the old pot. Judges A and B: `refund-sponsor <slot> <run id>` on
`deployment-v6-r41.json`, then `settle <run id>`: allowed before the start because the pot has moved. By
hand, **no `record-payout-v3.mjs`**.

## 6. Open the run on the new pot

Games server: `./open-run-v3-a.sh upcoming`.

## 7. Pages

Publish the site (v4.2 rules, the changelog). The sponsor page needs no rebuild: the same contract, and it
reads the pot's address from `data/pot.json` (restart `tail-pot-balance` first).

## 8. Judge tools release 3

`pot/deployments/v6.json` becomes the new pot's public record (the v4.1 pot's moves to
`deployments/v6-r41.json`); `judge-current.json`: tag `tail-judge-tools-v6-r42`, release 3, `rules` 4.2,
version 6, the new pot and game hash. Signed tag on the public repo's merge commit; judge C runs
`judge.sh update` (the version stays 6, the release number rises, so `update` moves forward).

## If anything fails before the move

Stop: the v4.1 pot stays, put the recorders back on v4.1's files, don't publish. After the move, go forward.
