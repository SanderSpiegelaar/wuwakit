import { buttonVariants } from "@workspace/ui/components/button";
import { FileQuestion } from "lucide-react";
import Link from "next/link";
import { appRoutes } from "@/app/routes";
import { EmptyState } from "./empty-state";

export const metadata = { title: "Page not found | WuWaKit" };

export default function NotFound() {
  return (
    <main className="mx-auto max-w-3xl p-6" id="main" tabIndex={-1}>
      <EmptyState
        action={
          <Link className={buttonVariants()} href={appRoutes.builds}>
            Go to Builds
          </Link>
        }
        icon={FileQuestion}
        standalone
        title="Page not found"
      >
        This link may be out of date.
      </EmptyState>
    </main>
  );
}
