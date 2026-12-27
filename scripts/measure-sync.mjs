import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";

const deployment = "hearty-robin-567";
const target = "scripts/back09.target";
const userId = "!BACK-09-SYNTHETIC-ONLY!";
const sizes = [100, 250, 500];
const columns = [
  "databaseQueries",
  "documentsRead",
  "documentsWritten",
  "bytesRead",
  "bytesWritten",
];
let bytes = 0;

function account(samples) {
  for (const { metrics, guardBytes = 0 } of samples) {
    bytes += guardBytes + metrics.bytesRead.used + metrics.bytesWritten.used;
  }
  console.error(
    `Database I/O so far: ${bytes} B (${(bytes / 1e7).toFixed(3)}% of 1 GB)`
  );
}

function cli(name, args, watch = false) {
  return spawn(
    "node_modules/.bin/convex",
    [
      "run",
      `measure:${name}`,
      JSON.stringify({ userId, ...args }),
      "--env-file",
      target,
      "--deployment",
      deployment,
      ...(watch ? ["--watch"] : []),
    ],
    {
      env: { HOME: process.env.HOME, PATH: process.env.PATH },
      stdio: ["ignore", "pipe", "inherit"],
    }
  );
}

async function run(phase) {
  const child = cli("run", { phase });
  let output = "";
  child.stdout.on("data", (chunk) => {
    output += chunk;
  });
  const [code] = await once(child, "close");
  if (code !== 0) {
    throw new Error(`${phase} failed`);
  }
  const result = JSON.parse(output);
  account(result.samples);
  return result;
}

async function subscriptions() {
  const children = [];
  const { promise: failed, reject: fail } = Promise.withResolvers();
  let started;
  let closed = false;
  const updates = new Map(sizes.map((size) => [size, []]));
  const refreshed = new Map(
    sizes.map((size) => [size, Promise.withResolvers()])
  );
  function watchPage(cursor, numItems) {
    if (closed) {
      throw new Error("Subscriptions closed");
    }
    const first = Promise.withResolvers();
    const child = cli("page", { cursor, numItems }, true);
    children.push(child);
    child.on("error", fail);
    child.on("close", () => fail(new Error("Page subscription ended early")));
    let ready = false;
    createInterface({ input: child.stdout }).on("line", (line) => {
      try {
        const row = JSON.parse(JSON.parse(line));
        account([row]);
        if (ready) {
          updates
            .get(numItems)
            .push({ ...row, ms: performance.now() - started });
          if (row.locked === false && cursor === null) {
            refreshed.get(numItems).resolve();
          }
        } else {
          ready = true;
          first.resolve(row);
        }
      } catch (error) {
        fail(error);
      }
    });

    return first.promise;
  }
  async function subscribe(numItems) {
    let cursor = null;
    let count = 0;
    do {
      const firstPage = cursor === null;
      // biome-ignore lint/performance/noAwaitInLoops: each live page supplies the next cursor.
      const row = await watchPage(cursor, numItems);
      if (firstPage && row.locked !== true) {
        throw new Error("Missing marked Echo");
      }
      count += row.count;
      ({ cursor } = row);
    } while (cursor !== null);
    if (count !== 3000) {
      throw new Error(`Subscribed to ${count} Echoes`);
    }
  }
  const timer = setTimeout(
    () => fail(new Error("Page subscription timed out")),
    180_000
  );
  try {
    await Promise.race([failed, Promise.all(sizes.map(subscribe))]);
    started = performance.now();
    const edit = await run("edit");
    await Promise.race([
      failed,
      Promise.all([...refreshed.values()].map((item) => item.promise)),
    ]);
    return { edit, updates };
  } finally {
    closed = true;
    clearTimeout(timer);
    for (const child of children) {
      child.kill();
    }
  }
}

function printRow(label, samples, total = false) {
  const cells = columns.map((key) => {
    const values = samples.map((s) => s.metrics[key]);
    const used = values.reduce((sum, m) => sum + m.used, 0);
    if (total) {
      return used;
    }
    const limit = values[0].remaining + values[0].used;
    const peak = Math.max(...values.map((m) => m.used));
    const pct = (100 * peak) / limit;
    return `${peak}/${limit} (${pct.toFixed(2)}%)${pct > 50 ? " **OVER HALF**" : ""}`;
  });
  const times = samples.map((s) => s.ms);
  const ms = total ? times.reduce((a, b) => a + b, 0) : Math.max(...times);
  console.log(`| ${label} | ${cells.join(" | ")} | ${ms.toFixed(1)} |`);
}

export async function main(args) {
  if (
    args.length !== 1 ||
    args[0] !== deployment ||
    readFileSync(target, "utf8").trim() !==
      `CONVEX_DEPLOYMENT=dev:${deployment}`
  ) {
    throw new Error("Only hearty-robin-567 is allowed");
  }
  console.error(
    "Estimated I/O including crash recovery: <120 MB (12% of 1 GB)"
  );
  bytes = 0;
  await run("cleanup");
  let cleared;
  let upload;
  let pages;
  let imported;
  try {
    upload = await run("upload");
    pages = await subscriptions();
    imported = await run("import");
  } finally {
    cleared = await run("cleanup");
  }
  const initial = upload.samples.filter((s) =>
    ["diff", "pulls"].includes(s.operation)
  );
  const [insert] = initial;
  const replace = upload.samples.at(-1);
  const clear = cleared.samples.find((s) => s.count === 500);
  console.log(
    `Deployment class ${upload.deploymentClass}. Observed I/O ${bytes} B (${(bytes / 1e7).toFixed(3)}% of 1 GB).`
  );
  console.log(
    "| Operation | Ranges | Docs read | Docs written | Bytes read | Bytes written | Wall ms |"
  );
  console.log("| --- | --- | --- | --- | --- | --- | --- |");
  printRow("First 250 Echoes", [insert]);
  printRow("Replace 250 Echoes", [replace]);
  printRow("First upload, peak", initial);
  printRow("First upload, total", initial, true);
  printRow("Clear 500 Echoes", [clear]);
  printRow("Edit one Echo", pages.edit.samples);
  const batch = imported.samples.find((s) => s.operation === "import");
  printRow(`Import ${batch.count} Echoes`, [batch]);
  for (const size of sizes) {
    const updates = pages.updates.get(size);
    printRow(
      `Refresh ${size} (${(updates.reduce((n, s) => n + s.metrics.bytesRead.used, 0) / 1e7).toFixed(5)}% of 1 GB)`,
      updates
    );
  }
  console.log(
    `\nExtra ranges per replace: ${(replace.metrics.databaseQueries.used - insert.metrics.databaseQueries.used) / 250}. Per delete: ${(clear.metrics.databaseQueries.used - 2) / 500}.`
  );
}

if (import.meta.main) {
  await main(process.argv.slice(2));
}
