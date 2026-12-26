# Phase 1 scenario: Augusta, Mortefi, Verina

**Proposal of 2026-12-26. The owner has not approved the rotation, floors or weights.** The floors and weights are in `../defaults.json`, each with its reason. `src/scenarios.ts` turns both files into the bundle types and refuses unknown references.

## Duration

Frame data from WuwaLAB via Wuthering Tools, commit `3f0ba84`, 60 frames per second. All numbers are game frames of a repeating loop, not of the opening loop.

| Resonator | Actions and frames                                                                                                                                                                              | Sum | Starts at |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | --------- |
| Verina    | Intro 98, Skill 65, Liberation 150 − 106, Echo 0, Heavy Starflower 48, Mid-air Starflower 21                                                                                                    | 276 | 0         |
| Mortefi   | Intro 90, Passionate Variation 46, Fury Fugue 67, Liberation 120 − 120, Basic 1 to 4 21 + 35 + 40 + 91, Hecate 0, Fury Fugue 67                                                                 | 457 | 276       |
| Augusta   | Intro 73, Backstep 34, Spinslash 67, Warrior’s Blade 43, Steelclash 45, Uppercut 46, Sword of Eternal Oath 106, Strike 48, Leap 66, Plunge 80, Sublime is the Sun 503 − 503, False Sovereign 55 | 663 | 733       |
| Waiting   | The Liberations of Verina and Augusta have a 25s cooldown                                                                                                                                       | 104 | 1396      |

276 + 457 + 663 + 104 = 1,500 frames = **25.0s**.

- **Cancels:** none. Every action plays its full length.
- **Swaps:** they add no time, and the outgoing Resonator finishes the last action first.
- **Time stops:** they do not count, because cooldowns, buffs and the challenge timer stop too. Real time is 729 frames (12.2s) longer.
- Faster play does not shorten the loop, because the cooldowns set it. It only frees time for extra attacks, which are not counted.

## Resources per loop

Concerto and Energy come from the damage table and the skill pages. WuwaLAB lists 2.5 Energy and 8 Concerto for Verina’s Intro hit, but the damage table gives 10 and 0, so the table is used.

|         | Concerto (100 needed)                  | Energy at 100% ER                                   | Liberation cost | ER needed |
| ------- | -------------------------------------- | --------------------------------------------------- | --------------- | --------- |
| Verina  | 109, of which 16 from Variation rank 5 | 32.4 own + 56.0 shared                              | 175             | 198%      |
| Mortefi | 110                                    | 53.7 own + 45.3 shared, and 7 from Relativistic Jet | 125             | 119%      |
| Augusta | 110                                    | 58.3 own + 43.0 shared                              | 125             | 123%      |

Shared Energy assumes that teammates off the field get half. The build database says the same, and its ranges are 200% to 230%, 113% to 130% and 116% to 125%.

- **Majesty:** one from Verina’s Outro and one from Plunge.
- **Prowess:** Intro fills it. Warrior’s Blade 66 and Steelclash 34.2 fill it again for Uppercut.
- **Ascendancy:** Intro 20, Backstep 5, Spinslash 74.4 and Warrior’s Blade 10.
- **Annoyance:** Intro 60 and Passionate Variation 40. Basic 1 to 4 then give 50 and 7 more per hit within 5s, so the second Fury Fugue is ready.

## Cautious readings

- **Marcato from Augusta’s Liberation:** unknown, so not counted. If a recording shows that they trigger, set `heavyDamageTriggersMarcato` to `true`. At S0 that adds 4 Marcato to 17. A rough estimate, not the solver, gives 1% to 2% more team damage and 8% more for Mortefi. From S4, Sublime is the Sun could trigger more. That is not in the switch, because the time stop makes the count unknown.
- **Plunge** counts as Heavy Attack damage but is a Resonance Skill, so it triggers no Marcato before S4.
- **Empyrean Anthem’s ATK** needs a critical Marcato. It starts after four Marcato have landed, and it does not reach Plunge or Sublime is the Sun.
- **Shields:** a renewed shield counts as a new one, at most every 0.5s.
- **Hecate** hits nine times in WuwaLAB’s data. The game text gives no number.
- **Chain nodes:** their effects are listed where their condition is met. The solver skips nodes that are not unlocked, also for a teammate, and those of a teammate without a build.
- **Inherent Skills:** both are assumed unlocked. Glory’s Favor sets four of Augusta’s five shield stacks.
- **Main Echo:** each Echo action belongs to the owner’s Echo. Another main Echo keeps its passive effects but gets no damage from its active skill, and the result lists the entry. The optimizer therefore undervalues it until its casts are added.
- **Other gear:** only the conditional effects of the owner’s builds have windows. Other conditional gear effects count as inactive.

## Recording list

`augusta-mortefi-verina.recordings.json` lists the single hits for VIS-02. Two extra clips settle open points: Augusta’s Sword of Eternal Oath right after Violent Finale, with no other attack (does it trigger Marcato?), and one Hecate cast (how many hits?).
