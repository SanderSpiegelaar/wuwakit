# Resonator audit, resource 4.0.8

`rows.json` contains decoded rows from the pinned Arikatsu tables. The sample keeps the level 20 cap on both sides of ascension and level 90. It omits unrelated skills and tree nodes and empties cost, chain parameter, AddProp and weakness arrays unused by this test. The adjacent backend examples use a synthetic release timestamp and hash, with Augusta's Warrior's Blade as the payload excerpt.

## Action comparisons

The test's expected percentages are hand sums of the **level 1** skill detail rows on [Augusta](https://nod.wiki/en/wuthering-waves/wiki/characters/1306?section=skills), [Mortefi](https://wuthering.gg/characters/mortefi) and [Verina](https://nod.wiki/en/wuthering-waves/wiki/characters/1503?section=skills). Each row measures one use, tick or coordinated proc. Repeated IDs in tests express the displayed hit count. The bundle stores a record once. Equal rates cannot establish which identical instance repeats (e.g. Augusta's third Spinslash contact). These tests make no timing claim.

- Augusta's base pages exclude the 25% stronger variants for Backstep, Spinslash, Uppercut, Plunge, Sunborne and Everbright. Chain 3 lists those actions. The three Sunborne records each match one use. The zero-rate Plunge record adds nothing. The extra 70% heavy record 1306740003 has no separate base page line, so the air counter comparison uses its two skill records only. The table gives 91 × 122222 / 10000 = 1112.2202 DEF, displayed to tenths as 1112.2.
- Mortefi's page totals match, including four small hits and a finisher on basic 4. Marcato is per proc.
- Verina's initial heal 1503031014 has RateLv 1134 (11.34%) where the page shows 11.33%. The owner saw 11.33% in game on 2026-12-26 too. The cause is unknown, so the test keeps the raw value. Record 1503031006 (252 + 5.72%) is consistent with the chain 3 enhanced heal, separate from 1503031004 (225 + 5.10%). No conditional effects are activated.

English MultiText for Encore's skills 1000701/2/3/6/7 identifies basic (0), heavy (1), Liberation (2), intro (3) and skill (4). In particular Cosmos Rave contains types 0, 1 and 4 while her circuit deals Liberation damage. Phrolova's Hecate attacks (1608301111 onward) are explicitly Echo skill damage (5). Augusta's Sunward Conquest explicitly counts as heavy.

## Incomplete references

Each owning skill below has a playable skill-tree node and skill levels. Treat all 23 references as potentially reachable. The cache cannot prove whether the game executes a missing ID. The two Electro Rovers share three IDs. DATA-12 should surface `diagnostics` before publication.

| Role       | Skill / node | Missing damage IDs                                 |
| ---------- | ------------ | -------------------------------------------------- |
| 1206       | 1002901 / 1  | 1206505011, 1206505111                             |
| 1607       | 1003104 / 4  | 1607530000                                         |
| 1607       | 1003105 / 5  | 1607540000                                         |
| 1407       | 1003401 / 1  | 1407021030                                         |
| 1208       | 1004007 / 7  | 120800800101, 120800800301                         |
| 1508       | 1004207 / 7  | 15084030110, 15084030111, 15084030113, 15084030114 |
| 1509       | 1004501 / 1  | 1509001002, 1509039002                             |
| 1309, 1310 | 1005507 / 7  | 13091110211, 13091110221, 13091110231              |
| 1512       | 1006307 / 7  | 151270013, 151270051, 151270052, 151270053         |

All 46 CalculateType 2 records have zero RateLv and FormulaType 3 or 7. Only Buling 1307015001 appears in playable skill lists. Ghost Gate Omen (1004301) consumes 20% current HP with a 1% threshold per SkillDetailNum and MultiText, matching FormulaParam3 = 2000 and FormulaParam5 = 100. It is reported as an HP cost. No shield mapping is supported by this evidence. Any other type 2 fails.

42 more references have Element 0, zero rate and zero flat points. Some carry other data (4000000006 has ToughLv 500). They are reported separately because the damage contract requires an element. Their utility and conditional formulas are outside the base multiplier test.

## Custom formulas

Playable skill lists hold 118 damage records with FormulaType 1. Their RateLv is the base hit, and FormulaParam5 adds rate per unit of the kit resource in FormulaParam1, for example Phrolova's Aftersound. The base hit is emitted and reported as `resourceScaling`, because the added part is a conditional effect (DATA-08). Six records of Cartethyia, Luuk Herssen and Jingran have FormulaType 3 and no RateLv. They are reported as `customFormula` and emit no hit. Any other formula type fails.
