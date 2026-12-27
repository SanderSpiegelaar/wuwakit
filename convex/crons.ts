import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();
crons.daily(
  "clear old sync receipts",
  { hourUTC: 3 },
  internal.sync.clearOldBatches
);

export default crons;
