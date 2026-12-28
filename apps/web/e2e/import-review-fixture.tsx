import type { ImportSource } from "../../../packages/shared-types/src/generated/ImportSource";

export default function ImportReviewFixture({
  onSource,
}: {
  onSource: (source: ImportSource) => void;
}) {
  return (
    <input
      aria-label="Review fixture"
      className="sr-only"
      onChange={(event) => onSource(JSON.parse(event.target.value))}
      tabIndex={-1}
    />
  );
}
