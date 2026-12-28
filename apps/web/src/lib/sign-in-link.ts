import { appRoutes } from "../app/routes";
export function signInHref(path: string, search = "") {
  if (path === appRoutes.signIn) {
    return path;
  }
  const target = search ? `${path}?${search}` : path;
  return `${appRoutes.signIn}?returnTo=${encodeURIComponent(target)}`;
}
