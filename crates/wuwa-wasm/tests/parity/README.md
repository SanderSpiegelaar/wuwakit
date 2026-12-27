# Native and browser solver parity

Run `just regenerate-parity` from the repository root after an intentional
change to the solver or inputs. Review the diff in `expected.json` before
committing it. Only the regeneration example writes that file.

- `just verify-rust` runs the native test through nextest. It uses the desktop
  parallel search, scenario evaluator and tuning solver.
- `just verify-web` builds the release WASM package with the `parity` feature
  and runs Vitest against its exported Session. For a focused run, use
  `just verify-wasm` followed by `bun run test crates/wuwa-wasm/tests/parity`.

Both tests use `account.json` and `requests.json`. The fixture combines the
committed kit patch with the golden bundle's enemy and two-tier odds for
each substat. These synthetic odds test agreement across targets.
The team scenario includes a hit from each of the three builds.

Floating-point results allow relative error up to 1e-4 (zero must match
exactly). IDs, counts, flags and array order must match exactly. Advice
returns aggregate statistics, so the tests also compare the SHA-256 digest
of all 10,000 ordered draws from the full tuning sampler. Each draw contributes
its JSON array of newly rolled stats, including values.

## Browser timing

One run on an Apple M5 Pro MacBook Pro, macOS 27.2.1, Chromium 152 in T3
Preview, using `wasm-pack build crates/wuwa-wasm --target web --release`
without test exports. The account held three Resonators, three weapons and
two +25 Echoes. With the bundle and account already loaded, the first search
took **7.6 ms** and the following sampled tuning request took **180.1 ms**.
Each interval ran from Session.start through Session.result with a step
budget of 4,096. Search selected both Echoes and tuning returned three
estimated fits. These small cases measure the parity fixture only.
