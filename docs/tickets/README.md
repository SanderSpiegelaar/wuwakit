# Tickets and build order

[Project guide](../README.md) · 169 tickets, planned on December 26, 2026

The guides say what to build. The tickets split that work and never override a guide. "Needs" lists the tickets that must be finished first. A size is S, M, or L.

| Area | File | Phase 0 | 1 | 2 | 3 | 4 | Total |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Records, validation, converters | [CORE](core.md) | | 8 | 3 | 5 | | 16 |
| Patch data and publishing | [DATA](data.md) | | 13 | 4 | 3 | 4 | 24 |
| Formulas, search, tuning, WASM | [SOLV](solver.md) | | 14 | 1 | 9 | 2 | 26 |
| Capture and recognition | [VIS](vision.md) | | 2 | 19 | 4 | | 25 |
| Desktop app, sync client, HUD | [DESK](desktop.md) | | | 15 | 5 | | 20 |
| Convex | [BACK](backend.md) | | 4 | 5 | | 3 | 12 |
| Dashboard, imports, planner | [WEB](web.md) | | | 4 | | 25 | 29 |
| CI, exit checks, releases | [PLAT](platform.md) | 4 | 1 | 3 | 6 | 3 | 17 |

DESK-12 was merged into DESK-11. SOLV-26 is blocked until a source for Tacet Field drop rates exists.

## Ready now

These need no other ticket. Start with the first two.

1. **PLAT-01**, then **PLAT-02**: can the HUD sit over the real game on Windows? This is the largest unknown.
2. **CORE-01**: 136 other tickets depend on it.
3. **DATA-01** and **DESK-01**: both wait for answers from people outside the project.
4. **DATA-02**, **SOLV-01**, and **BACK-01**: the other starting points of Phase 1.
5. **VIS-01** and **DESK-02**: small preparation work.

## Longest chain per phase

A delay in one of these delays the phase. Other tickets can run beside them.

| Phase | Chain | Ends with |
| --- | --- | --- |
| 0 | PLAT-01 → 02, and beside it PLAT-03 → 04 | Overlay, worker, and CI proven |
| 1 | CORE-01 → 03 → 07 → 08 → SOLV-03 → 04 → 05 → 07 → 09 → 10 → 12 → 13 → 14 | PLAT-05 |
| 1, data | DATA-02 → 05 → 09 → 10 → 12 → 13. SOLV-05 waits for DATA-08 and 09, and SOLV-07 for DATA-10. | PLAT-05 |
| 2 | DATA-15 → VIS-10 → 11 → 12 → 13 → 14 → 15 → DESK-06 → 07 → 11 → 16 | PLAT-08 |
| 3 | DESK-17 → 18 → PLAT-10 → 11 → 12, and beside it CORE-13 → SOLV-17 → 18 → 24 → PLAT-13 | PLAT-14, first release |
| 4 | WEB-06 → 07 → 08 → 13 → 15 → 27 → 28 → 29 | PLAT-15 |

Four Phase 4 tickets hold unknowns and need little else: WEB-05, WEB-22, WEB-23, and WEB-24. Take them earlier if there is room.

## What the owner has to do

Each row blocks the tickets named in it. The tickets describe the steps.

### Before or during Phase 1

- [ ] Run the overlay check on a Windows PC with the game, about 30 minutes (PLAT-02).
- [ ] Create a Convex dev deployment and its deploy key (BACK-01), and the Discord, Google, and GitHub sign-in apps (BACK-02).
- [ ] List the weapon, Sonata, and main-slot Echo of the Augusta, Mortefi, and Verina builds (DATA-09).
- [ ] Approve the rotation, floors, and weights (DATA-10). Then record the listed single hits with the enemy's name and Defense Level (VIS-02).
- [ ] Create the R2 bucket and connect `cdn.wuwakit.com` (DATA-13).

### Permissions, start early

- [ ] Save the wording and date of the WuwaLAB permission, and check that it covers publishing the numbers in a public GPL repository (DATA-01).
- [ ] Approve and send the requests to Kuro Games and the data and guide sources. Kuro's fan-work rules exclude software, and Tethys forbids copying without permission (DATA-01).
- [ ] Accept Kuro's terms for reading Convene history, and run one real query (DESK-01).

### Phase 2

- [ ] Copy the three clips to a second place. They exist only on one computer and are not in Git (VIS-01).
- [ ] Choose where new screenshots are stored. Recommended: Git LFS (VIS-01).
- [ ] Record the missing stills, and record the three clips again without quality loss (VIS-04).
- [ ] Test capture on Windows, Linux, and macOS (VIS-06, VIS-20, VIS-21), and pairing on Windows (DESK-11).
- [ ] Say whether the Windows publisher is a person or an organization, and in which country. Azure signs for organizations in the EU, but for individuals [only in the United States and Canada](https://learn.microsoft.com/azure/artifact-signing/quickstart) (PLAT-07).

### Phase 3

- [ ] Name the second team, approve its scenario, and record its hits (DATA-19, SOLV-16).
- [ ] Record the aspect ratios and HDR pairs (VIS-23).
- [ ] Label about 60 Echoes as keep, roll, or trash without seeing the calculated values (SOLV-23).
- [ ] Set up the Cloudflare production Worker, Access, the DNS, production sign-in apps, and the signing certificate (PLAT-09, PLAT-10).
- [ ] Give the final go for the first public release (PLAT-14).

### Phase 4

- [ ] Create at least ten original Abby cards (WEB-05).
- [ ] Enter the Doubled Pawns Matrix dates per cycle, and confirm the banner rows per patch (DATA-21, DATA-23).
- [ ] Approve the paid provider calls (WEB-24).
- [ ] Get an Apple Developer membership and a Linux device with the game (PLAT-16, PLAT-17).

## Proposals waiting for the owner

The tickets use the proposal. None of these blocks Phase 0 or 1.

| Proposal | Where |
| --- | --- |
| Pay for Cloudflare Workers if server rendering exceeds the free 10 ms of CPU time | PLAT-09 |
| Refuse history from a second game account and explain why | DESK-15 |
| Let players delete their login and synced data. No ticket exists yet. Add one before the first release. | [Pairing and isolation](../backend/sync.md#pairing-and-isolation) |
| Without permission, publish numbers, names, and icon hashes, but no game text or artwork | DATA-01 |
