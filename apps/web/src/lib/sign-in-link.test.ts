import { expect, test } from "vitest";
import { signInHref } from "./sign-in-link";

test("sign-in keeps the shareable query in returnTo", () => {
  expect(signInHref("/builds", "resonator=123&er=130")).toBe(
    `/sign-in?returnTo=${encodeURIComponent("/builds?resonator=123&er=130")}`
  );
  expect(signInHref("/devices")).toBe("/sign-in?returnTo=%2Fdevices");
  expect(signInHref("/sign-in", "error=x")).toBe("/sign-in");
});
