export function signInHref(path: string, search = "") {
  if (path === "/sign-in") {
    return path;
  }
  const target = search ? `${path}?${search}` : path;
  return `/sign-in?returnTo=${encodeURIComponent(target)}`;
}
