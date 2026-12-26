import { AudioLines } from "lucide-react";
import { EmptyState } from "../empty-state";

export default function EchoBag() {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Echo bag</h1>
      <EmptyState icon={AudioLines} title="No Echoes to show">
        Echoes from desktop scans will appear here when sync is available.
      </EmptyState>
    </>
  );
}
