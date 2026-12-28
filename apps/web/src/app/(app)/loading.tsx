import { Spinner } from "@workspace/ui/components/spinner";
import { EmptyState } from "@/app/empty-state";

export default function Loading() {
  return (
    <div role="status">
      <EmptyState standalone title="Loading…">
        <Spinner aria-hidden className="text-primary size-6" />
      </EmptyState>
    </div>
  );
}
