import { useState } from "react";
import { ImportReview } from "@/importers/review";
import type { ImportSource } from "../../../packages/shared-types/src/generated/ImportSource";

export default function ImportReviewFixture() {
  const [source, setSource] = useState<ImportSource>();
  if (source) {
    return <ImportReview source={source} />;
  }
  return (
    <input
      aria-label="Review fixture"
      onChange={(event) => setSource(JSON.parse(event.target.value))}
    />
  );
}
