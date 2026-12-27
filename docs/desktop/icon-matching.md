# Echo Bag icon calibration

Use the right portion of the panel art. Against the 1,015 published Echo hashes in 4.0.8-3, whole-image DCT v1 gave a unique correct match on 9/19 stills for each crop. The tile won on unobstructed art but missed **all ten equipped Echoes** with portraits or badges. The panel has a region clear of text and buttons even when equipped. Three overlapping DCT hashes there plus color hashes resolved 19/19, including the Kernel Puppet recolors. Weighting each Echo DCT bit three times separates Scavenging Miner from its Fractured variant when the latter is removed.

## DATA-16

Run VIS-09 as usual. Also run the following command against the same directory containing `report.json`, `game-data.json` and `icons/`.

```sh
cargo run -p wuwakit-vision --release --example panel_hashes -- dist/4.0.8-3 > panel-hashes.json
```

Publish the output bytes unchanged as the manifest's `templateBundle` with their SHA-256. The JSON contains 64-bit integers that JavaScript numbers cannot preserve. The scanner checks each template against the manifest's kind, base ID and whole-icon DCT hash. All 360 entries agreed with VIS-09 locally. A manifest loads only when each Echo, Sonata and Resonator in it has a template, and each Phantom its own. Without templates, only button and empty-slot detection work. No icon files belong in Git.

The generator uses Echo `IconBig` (including Phantom owners), Sonata `FetterElementPath` and Resonator `RoleHeadIcon`. The three DCT strips cover the left half, center half and right half of the normalized crop. Eight 64-bit masks capture two brightness levels and six signed channel differences. Distances sum differing bits. The runner-up must have a different base ID.

## Acceptance margins

Reject above the maximum distance or below the minimum lead over the next ID. The last two columns give room to the inclusive boundaries across all three sizes. A tie always fails.

| Field | Max distance | Worst observed | Room | Min lead | Smallest observed | Room |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Echo | 113 | 101 | 12 | 10 | 17 | 7 |
| Sonata | 118 | 111 | 7 | 22 | 27 | 5 |
| Portrait | 85 | 81 | 4 | 18 | 26 | 8 |
| Rover attribute | 120 | 101 | 19 | 35 | 70 | 35 |

Removing each labelled ID and its templates produced 144 unknowns in 144 trials, with every other field unchanged. That covers only the icons in these stills. Of all 209 Echoes and 39 Sonatas, 24 Echoes and 7 Sonatas pass as a similar one when their own template is absent, such as Nightmare: Crownless as Crownless. This matters when the game updates before the manifest. VIS-11 checks the Echo against its name and the Sonata against the Echo's own list. For example, without Worry the next Puppet led by at most 4. The closest wrong Echo clearing the lead requirement scored 126. Without the correct Sonata, candidates within the distance limit led by at most 17. Without the correct Rover portrait, the nearest other portrait led by at most 9.

The Rover tile's upper badge matched Electro (ID 3) at 44/176, 101/171 and 60/186. Other tiles scored at least 149. Only the badge below the portrait disambiguates the four IDs sharing that portrait. Covering it gave unknown. The bottom tile emblem and the panel emblem indicate Sonata. The owner crop ends before the text.

The shackle gap's peak green was 17–39 unlocked and 255 locked, with body green at least 201. The heart sample was RGB (231,75,75) discarded and (249,255,255) clear. An empty portrait square had a green range of 8–9 versus at least 214 equipped.

## Still distances

Each pair is best/second. Raw columns use 2160p and VIS-09 DCT over the panel with UI masked or the inset square tile art. × marks a tie or wrong winner. Final columns show **2160p · 1440p · 1080p**. A dash means a confirmed empty slot. Reproduce final readings with `cargo test -p wuwakit-vision --test golden replay -- --nocapture`.

| Still | Raw panel | Raw tile | Echo | Sonata | Portrait |
| --- | --- | --- | --- | --- | --- |
| `echo_1c_lv0` | 14/16 | 10/20 | 50/201 · 50/201 · 49/200 | 37/146 · 45/142 · 53/150 | — |
| `echo_3c_lv11` | 16/18 × | 10/20 | 57/239 · 57/233 · 69/239 | 59/163 · 67/161 · 76/158 | — |
| `echo_3c_lv5` | 14/16 | 14/22 | 72/201 · 72/201 · 70/203 | 73/145 · 101/145 · 94/144 | — |
| `echo_4c_lv15` | 10/16 | 18/22 × | 94/282 · 94/276 · 101/283 | 66/142 · 88/142 · 87/141 | 45/115 · 45/117 · 31/119 |
| `echo_4c_lv20` | 12/16 | 18/22 × | 82/276 · 88/276 · 95/277 | 66/142 · 88/142 · 87/141 | 45/115 · 45/117 · 31/119 |
| `echo_4c_lv25` | 14/14 × | 18/18 × | 42/274 · 40/272 · 47/273 | 74/143 · 74/135 · 83/142 | 62/153 · 66/155 · 64/155 |
| `echo_4star_lv0` | 14/16 | 12/20 | 49/254 · 49/254 · 67/248 | 67/140 · 111/139 · 100/150 | — |
| `echo_discarded` | 16/18 × | 14/20 | 43/239 · 43/239 · 48/250 | 81/114 · 80/115 · 97/124 | — |
| `echo_equipped_augusta` | 14/14 × | 18/20 × | 70/227 · 70/227 · 100/241 | 73/151 · 72/148 · 82/150 | 56/138 · 59/133 · 55/137 |
| `echo_equipped_verina` | 12/16 | 18/20 × | 95/289 · 94/282 · 90/278 | 66/142 · 88/142 · 87/141 | 63/129 · 66/130 · 63/125 |
| `echo_locked` | 10/12 | 14/14 × | 66/126 · 66/126 · 67/127 | 47/148 · 62/157 · 68/165 | 58/138 · 59/133 · 53/135 |
| `echo_ocr_digits_01` | 14/18 × | 22/22 × | 60/231 · 59/232 · 53/238 | 81/114 · 80/115 · 97/124 | 76/129 · 81/132 · 74/125 |
| `echo_ocr_flat_vs_pct` | 14/14 × | 16/18 × | 46/75 · 47/76 · 52/69 | 43/134 · 66/141 · 65/138 | 52/84 · 52/84 · 55/81 |
| `echo_ocr_flat_vs_pct_2` | 14/16 × | 20/20 × | 79/249 · 79/249 · 78/256 | 35/102 · 48/109 · 56/107 | 52/105 · 54/109 · 49/112 |
| `echo_ocr_long_names` | 8/16 | 20/20 × | 56/251 · 56/251 · 62/257 | 54/131 · 52/125 · 61/134 | 65/137 · 70/146 · 81/149 |
| `echo_sonata_40_thorns_1` | 14/16 | 14/22 | 68/203 · 74/203 · 72/209 | 73/145 · 101/145 · 93/143 | — |
| `echo_sonata_40_thorns_2` | 14/14 × | 10/14 | 44/158 · 46/156 · 46/156 | 73/145 · 101/145 · 93/143 | — |
| `echo_sonata_40_thorns_3` | 14/16 × | 14/20 | 49/255 · 50/260 · 44/254 | 73/145 · 101/145 · 94/144 | — |
| `echo_sonata_40_thorns_4` | 14/16 × | 14/16 | 53/142 · 53/142 · 59/142 | 73/145 · 101/145 · 93/143 | — |

This checkout lacks a labelled dual-Sonata pair and Phantom stills. Swapping the emblem between two level crops kept Echo 390070051 while Sonata changed from 9 to 39. In a separate local probe, compositing published Gulpuff and phantom-0 art into the panel returned 390070076 at each size. Real Phantom and paired captures, other Rover attributes, HDR and other aspect ratios still need owner verification.
