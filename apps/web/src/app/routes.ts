export const appRoutes = {
  builds: "/builds",
  echoes: "/echoes",
  squads: "/app/squads",
  planner: "/app/planner",
  farming: "/app/farming",
  convene: "/app/convene",
  importGear: "/app/import",
  account: "/account",
  signIn: "/sign-in",
  deleteAccount: "/delete-account",
  devices: "/devices",
  provider: "/provider",
};

export const origin = "https://wuwakit.com";

interface SitePage {
  header?: boolean;
  label: string;
  path: `/${string}`;
}

export const tools = { path: "/tools", label: "Tools", header: true } as const;
export const calculator = {
  path: "/tools/echo-tuning-calculator",
  label: "Echo tuning calculator",
} as const;
export const guides = {
  path: "/guides",
  label: "Guides",
  header: true,
} as const;
export const odds = {
  path: "/guides/echo-substat-odds",
  label: "Echo substat odds and values",
} as const;
export const cost = {
  path: "/guides/echo-tuning-cost",
  label: "Echo tuning cost to +25",
} as const;
export const imports = {
  path: "/guides/import-echoes",
  label: "Import your Echoes",
} as const;
export const pages: readonly SitePage[] = [
  { path: "/", label: "Home" },
  { path: "/echo-optimizer", label: "Optimizer", header: true },
  { path: "/echo-scanner", label: "Scanner", header: true },
  tools,
  guides,
  calculator,
  odds,
  cost,
  imports,
  { path: "/how-it-works", label: "How it works" },
];

export const repository = "https://github.com/SanderSpiegelaar/wuwakit";
