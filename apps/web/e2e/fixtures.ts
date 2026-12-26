import { test as base, expect } from "@playwright/test";

const hydration = /hydrat|server.rendered HTML|did not match/iu;

export const test = base.extend<{ browserErrors: undefined }>({
  browserErrors: [
    async ({ context }, use) => {
      const errors: string[] = [];
      context.on("console", (message) => {
        if (
          message.type() === "error" ||
          (message.type() === "warning" && hydration.test(message.text()))
        ) {
          errors.push(message.text());
        }
      });
      context.on("weberror", (event) => errors.push(event.error().message));
      await use(undefined);
      expect(errors, "Unexpected browser errors").toEqual([]);
    },
    { auto: true },
  ],
});
export { expect } from "@playwright/test";
