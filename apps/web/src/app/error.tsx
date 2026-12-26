"use client";

import { Button } from "@workspace/ui/components/button";

export default function ErrorPage({ retry }: { retry: () => void }) {
  return (
    <div role="alert">
      <h1 className="mb-4 text-xl font-medium">This page couldn’t load</h1>
      <Button onClick={retry}>Try again</Button>
    </div>
  );
}
