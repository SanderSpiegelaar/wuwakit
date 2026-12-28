"use client";

import { Button } from "@workspace/ui/components/button";
import { FileWarning, RotateCcw } from "lucide-react";
import { EmptyState } from "@/app/empty-state";

export default function ErrorPage({ retry }: { retry: () => void }) {
  return (
    <div role="alert">
      <EmptyState
        action={
          <Button onClick={retry}>
            Try again <RotateCcw aria-hidden size={20} />
          </Button>
        }
        icon={FileWarning}
        standalone
        title="This page couldn’t load"
      />
    </div>
  );
}
