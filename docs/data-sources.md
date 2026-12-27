# Data sources

Publish only sources with a credit in [sources.json](../scripts/ingest/sources.json). Show the credit where players see the material, including WuwaLAB for timing. Credit both Prydwen and the database for derived guides. Keep repository paths internal.

The [owner confirmed permission](backend/game-data.md#verification-references) on December 26, 2026 for game data, text and artwork. Check patch coverage before use. The guide also lists comparison tools. Use WaveScan and Tacet Lab only to compare behavior.

| Source | What we use | Licence or permission | Credit |
| --- | --- | --- | --- |
| Arikatsu/WutheringWaves_Data | Game tables and localized text | owner's permission, December 26, 2026 | Game data compiled by Arikatsu |
| Encore v2 | Localized names, stages, buffs and enemies | owner's permission, December 26, 2026 | Cycle data from Encore (encore.moe) |
| alt3ri/WW_Asset_Webp | Display and recognition icons | owner's permission, December 26, 2026 | Icons provided by alt3ri |
| ryanbenson/wuthering-waves-assets | Fallback icons | owner's permission, December 26, 2026 | Icons provided by Wuthering Tools |
| TheInternetUse7/wuwa-character-build-db | Builds derived from Prydwen | [MIT](#mit-notice) | Build database © 2026 TheInternetUser (MIT), based on Prydwen |
| Prydwen | Builds, rotations and ratings | owner's permission, December 26, 2026 | Guide data from Prydwen |
| Tethys | Builds, team advice and ratings | owner's permission, December 26, 2026 | Guide data from Tethys (tethys.gg) |
| FahriAdison/wuwa_api | Alternative schema reference | owner's permission, December 26, 2026 | Schema reference by FahriAdison |
| Dimbreath/WutheringData | Historical reference only | owner's permission, December 26, 2026 | Game data compiled by Dimbreath |
| ryanbenson/wuthering-waves-optimizer | Roll tables, scanner metadata, formulas and fixtures | owner's permission, December 26, 2026 for data, GPL-3.0 for code and fixtures | Wuthering Tools by Ryan Benson and contributors |
| WuwaLAB | Ability timing from pinned Wuthering Tools files | owner's permission, December 26, 2026 | Frame data from WuwaLAB via Wuthering Tools |
| Kuro Games | Game content, artwork, confirmed banner notices and [substat odds](#substat-tiers-and-odds) | owner's permission, December 26, 2026 | Wuthering Waves © Kuro Games |
| Wuthering Waves Wiki (wiki.gg) | Echo stats and Forgery Challenge text | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | Wuthering Waves Wiki contributors (wiki.gg), CC BY-SA 4.0 |
| Data Gathering community | All drop samples and yields in its [spreadsheet](https://docs.google.com/spreadsheets/d/1DTM0dzTnKdeGyvkgJdPyyp19K_GmOFdovfB1mwN69Es) | owner's permission, December 26, 2026. The owner confirmed on December 27 that it covers the whole sheet | Drop samples from the Data Gathering community |

Read Prydwen and wiki.gg by hand or use files they provide. Both block scripts. Use pinned `src/characters/*/frames.ts` from Wuthering Tools for WuwaLAB. Its API serves only its own site.

For wiki text, link the original page and licence, describe changes and distribute adaptations under CC BY-SA 4.0. Follow [the GPL reuse rules](backend/game-data.md#reusing-gpl-code) for Wuthering Tools code and fixtures.

## Substat tiers and odds

Kuro publishes both for 5-star Echoes in its [Korean product notice](https://wutheringwaves.kurogames.com/p/language_ko/product_info.html), section 2, read on December 26, 2026. The page shows a [PDF](https://sdk-prod-cdn-aws.kurogame-service.com/pro/agreement/common/language_ko/product_info.pdf) that was last changed on July 13, 2026 (SHA-256 `d5b77d47…945bf1`). `scripts/ingest/samples/substats/kuro-ko.json` holds its tables, and a test compares `src/substats.ts` with them.

| Rarity | Legal values | Odds |
| --- | --- | --- |
| 5 | **Confirmed.** Section 2 (5) lists all 96. They equal Wuthering Tools at `3f0ba84`, and all substats on the owner's labelled stills are among them. | **Confirmed.** Section 2 (5) gives them per value to four decimals. The two-decimal weights in Wuthering Tools are the same numbers. |
| 4 and 3 | **Not confirmed.** The bundle uses the 5-star values. The game's only substat table has no rarity, and [one guide](https://wutheringwaves.gg/echo-stats/) says the range is the same for every rarity, but that guide has wrong flat ATK and DEF ranges. | **Unknown.** Left out of the bundle. |
| 2 | None. It has no substat slots. | None. |

- The notice names only the Premium Tuner (특급 튜너), which the game describes as the tuner for 5-star Echoes. Do not apply its odds to other rarities.
- Each of the 13 types has the same chance among those not yet rolled: 1/13 for the first slot and 1/9 for the fifth. The game table lists six types twice, which does not change this.
- The table's base values do not give the tiers. No published multiplier links them. A shared one for the percentages other than Crit fits only if the game rounds instead of cutting. Ingestion therefore stops when a base value changes, because the tiers may then be out of date.
- The published percentages are rounded. The bundle stores them divided by their sum.

Searched on December 26, 2026 in Korean (명조 에코 조율 확률, 확률 정보 공개, 4성 에코 부옵션 수치), Chinese (四星声骸 副词条 数值) and English. A [post on Inven](https://www.inven.co.kr/board/party/6196/2859) from July 8, 2026 led to the notice. No source for the odds of rarity 3 or 4 was found. The wiki.gg and Fandom tables were not compared, because both block scripts.

## Tacet Field drop rates

**Keep [SOLV-26](tickets/solver.md#solv-26--rank-tacet-fields) blocked.** As of December 27, 2026, no usable source gives expected Echoes per ordinary claim by field, rarity, cost, Sonata and main stat together. The [pinned patch](../scripts/ingest/patch.json) is 4.0. Its [SOL3 Phase 8](https://github.com/Arikatsu/WutheringWaves_Data/blob/fb2fb23e26d5b6ccbae1c5a871e5262ce4704344/BinData/worldlevel/worldlevel.json) and [Data Bank level 30](https://github.com/Arikatsu/WutheringWaves_Data/blob/fb2fb23e26d5b6ccbae1c5a871e5262ce4704344/BinData/calabash/calabashlevel.json) caps are game configuration, with no run sample.

The permitted Data Gathering sheet has two separate samples. Both are historical or undated.

| Measurement | Evidence | Missing for ranking |
| --- | --- | --- |
| Echoes per run | [TACET FIELDS](https://docs.google.com/spreadsheets/d/1DTM0dzTnKdeGyvkgJdPyyp19K_GmOFdovfB1mwN69Es/edit#gid=665205266), filter column E to Phase 8. Columns G and K total 7,291 Echoes in 1,697 claims, **4.296 per claim**. Patches 2.0–2.5 account for 1,367 claims, 330 have no patch. Data Bank unrecorded. | No field identifier or way to isolate max-bank claims. |
| Rarity | In those same claims, all 7,291 recorded Echoes were 5-star. | The level 30 Data Bank table also weights only 5-star Echoes, but we could not verify that field rewards use that table. |
| Cost | No cost breakdown in the claim log. | The cost mix for each field. |
| Sonata | No set recorded per drop in the claim log. | Each set's share by cost and rarity. Do not assume equal shares. |
| Main stat | [ECHO MAIN](https://docs.google.com/spreadsheets/d/1DTM0dzTnKdeGyvkgJdPyyp19K_GmOFdovfB1mwN69Es/edit#gid=1363538790) records cost, set and main stat for 4,106 observations across patches 2.0–2.4 and unversioned rows. SOL3 Phase and Data Bank unrecorded. | No field or claim link. Multiplying these pooled frequencies by the run average assumes the same distribution at every field. |

Kuro's [historical patch 1.1 notes](https://wutheringwaves.kurogames.com/m/en/main/news/detail/996) say Elite Echo drops increased, without odds, phase, bank level or sample. The [Korean odds notice](#substat-tiers-and-odds) covers tuning and rerolls. Searches of Kuro's English, Korean and Chinese notices found no field probability table.

**Proposed minimum for measured rates.** Collect **385 independent, non-event claims per field** on patch 4.0 at Phase 8 and Data Bank 30. For the chance of at least one target drop per claim, a worst-case approximate 95% margin of ±5 percentage points needs `ceil(1.96² × 0.25 / 0.05²) = 385`. This is a starting sample. Rare combinations and [squad gain](core/optimizer.md#waveplate-ranking) need their own error estimates.

Keep every claim, including misses, and record each Echo's base ID, rarity, cost, Sonata and variable main stat together. Divide each combination's total by all claims for that field. Estimate uncertainty across whole claims and report tuning error separately. A permitted current sample with that detail or equivalent official joint yields would unblock ranking.

## MIT notice

Include this [notice](https://github.com/TheInternetUse7/wuwa-character-build-db/blob/HEAD/LICENSE) with copies or substantial portions of the build database.

MIT License

Copyright (c) 2026 TheInternetUser

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
