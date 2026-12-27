"use client";

import dynamic from "next/dynamic";

const Fixture =
  process.env.NEXT_PUBLIC_SOLVER_E2E === "1"
    ? dynamic(() => import("../../../../e2e/import-review-fixture"))
    : undefined;

export default function ImportPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Import</h1>
      <p>
        Imports stay in this browser, even when signed in. Your synced account
        stays separate.
      </p>
      {Fixture ? <Fixture /> : <p>No import to review.</p>}
    </div>
  );
}
