import { MonitorSmartphone } from "lucide-react";
import { EmptyState } from "../empty-state";

export default function Devices() {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Devices</h1>
      <EmptyState
        icon={MonitorSmartphone}
        title="Desktop pairing isn’t available yet"
      >
        Pairing will let you sync Echoes from the WuWaKit desktop app.
      </EmptyState>
    </>
  );
}
