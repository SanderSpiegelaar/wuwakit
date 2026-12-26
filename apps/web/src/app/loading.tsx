import { Spinner } from "@workspace/ui/components/spinner";

export default function Loading() {
  return (
    <div className="flex items-center gap-2 text-sm">
      <Spinner />
      Loading…
    </div>
  );
}
