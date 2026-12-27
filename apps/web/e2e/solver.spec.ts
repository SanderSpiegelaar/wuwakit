import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  initSync,
  parity_bundle,
} from "../../../crates/wuwa-wasm/pkg/wuwakit_wasm.js";
import account from "../../../crates/wuwa-wasm/tests/parity/account.json" with {
  type: "json",
};
import expected from "../../../crates/wuwa-wasm/tests/parity/expected.json" with {
  type: "json",
};
import requests from "../../../crates/wuwa-wasm/tests/parity/requests.json" with {
  type: "json",
};
import { setup } from "./account-backend";
import { expect, test } from "./fixtures";

const wasmAsset = /\.wasm(?:\?|$)/u;

test("the worker matches native squad DPS and stays interactive during search", async ({
  context,
  baseURL,
  page,
}) => {
  initSync({
    module: readFileSync(
      new URL(
        "../../../crates/wuwa-wasm/pkg/wuwakit_wasm_bg.wasm",
        import.meta.url
      )
    ),
  });
  const body = parity_bundle();
  const url = "https://assets.example/parity.json";
  const { user } = await setup(context, baseURL);
  await user.run((ctx) =>
    ctx.db.insert("gameVersions", {
      version: "4.0.0-1",
      isActive: true,
      releasedAt: 1,
      gameDataUrl: url,
      gameDataHash: createHash("sha256").update(body).digest("hex"),
    })
  );
  await page.route(url, (route) =>
    route.fulfill({
      body,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
    })
  );
  const wasm = page.waitForResponse(wasmAsset);
  await page.goto("/");
  const fixture = page.getByLabel("Solver fixture");
  const solution = page.getByTestId("solution");
  function run(request: unknown, bag = account.echoes) {
    return fixture.setInputFiles({
      name: "request.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({
          account: JSON.stringify({ ...account, echoes: bag }),
          requested: [1306, 1204, 1503],
          request,
        })
      ),
    });
  }
  await run(requests.team);
  expect((await wasm).status()).toBe(200);
  await expect(solution).toContainText("teamDps");
  const { result, gaps } = JSON.parse(await solution.innerText());
  expect(gaps).toEqual([]);
  expect(result.resonators).toHaveLength(3);
  for (const { resonatorId, dps } of expected.team.resonators) {
    const actual = result.resonators.find(
      (row: { resonatorId: number }) => row.resonatorId === resonatorId
    );
    expect(Math.abs(actual.dps / dps - 1)).toBeLessThanOrEqual(1e-4);
  }
  expect(
    Math.abs(result.teamDps / expected.team.teamDps - 1)
  ).toBeLessThanOrEqual(1e-4);

  const [echo] = account.echoes;
  if (!echo) {
    throw new Error("Missing Echo fixture");
  }
  const echoes = Array.from({ length: 200 }, () => ({
    ...echo,
    instanceId: randomUUID(),
  }));
  await run(requests.search, echoes);
  const cancel = page.getByRole("button", { name: "Cancel search" });
  // Include event-loop delay and the DOM update, excluding Playwright transport.
  const elapsed = await cancel.evaluate(
    (button) =>
      new Promise<number>((resolve) => {
        const output = document.querySelector('[data-testid="solution"]');
        if (!output) {
          throw new Error("Missing solver output");
        }
        const observer = new MutationObserver(() => {
          if (output.textContent === "Cancelled") {
            observer.disconnect();
            resolve(performance.now() - start);
          }
        });
        observer.observe(output, {
          subtree: true,
          childList: true,
          characterData: true,
        });
        const start = performance.now();
        setTimeout(() => (button as HTMLButtonElement).click(), 0);
      })
  );
  expect(elapsed).toBeLessThan(100);
  await run(requests.teams, echoes.slice(0, 40));
  await page
    .getByRole("button", { name: "Keep best team" })
    .click({ timeout: 5000 });
  await expect(solution).toContainText("outcome");
  expect(JSON.parse(await solution.innerText()).result).toMatchObject({
    searchLimits: { exhaustive: false },
  });
});
