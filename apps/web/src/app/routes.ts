export const appRoutes = {
  builds: "/builds",
  echoes: "/echoes",
  squads: "/app/squads",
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

export const pages: readonly SitePage[] = [{ path: "/", label: "Home" }];
