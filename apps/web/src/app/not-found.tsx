import { buttonVariants } from "@workspace/ui/components/button";
import { FileQuestion } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "./empty-state";

export default function NotFound() {
  return (
    <EmptyState
      action={
        <Link className={buttonVariants()} href="/builds">
          Go to Builds
        </Link>
      }
      icon={FileQuestion}
      standalone
      title="Page not found"
    >
      This link may be out of date.
    </EmptyState>
  );
}
