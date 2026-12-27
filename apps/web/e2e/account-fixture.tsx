import { useState } from "react";
import { saveLocalAccount } from "@/account/local";
import { runtime } from "@/lib/runtime";

export default function ImportFixture({ revision }: { revision?: string }) {
  const [message, setMessage] = useState("");
  return (
    <>
      <input
        aria-label="Import fixture"
        className="w-full"
        onChange={async (event) => {
          const file = event.target.files?.[0];
          if (file) {
            const document = JSON.parse(await file.text());
            runtime.runPromise(saveLocalAccount(document, revision)).then(
              () => setMessage("Saved"),
              () => setMessage("Changed")
            );
          }
        }}
        type="file"
      />
      <output>{message}</output>
    </>
  );
}
