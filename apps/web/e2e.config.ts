import { web } from "@e2e-dev/web";
import type { E2EConfig } from "e2e";
import { chatgpt } from "e2e/oauth/chatgpt";

export default {
  agents: { default: { model: chatgpt("gpt-6-luna") } },
  targets: [
    {
      engine: web(),
      app: {
        url: "http://127.0.0.1:14732",
        command: {
          executable: "bun",
          args: ["run", "dev", "--hostname", "127.0.0.1", "--port", "14732"],
          env: {
            NEXT_PUBLIC_CONVEX_URL: "http://127.0.0.1:3210",
            NEXT_PUBLIC_CONVEX_SITE_URL: "",
          },
        },
      },
    },
  ],
} satisfies E2EConfig;
