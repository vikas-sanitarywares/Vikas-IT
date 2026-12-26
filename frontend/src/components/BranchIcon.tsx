import { MapPin, Store, Warehouse } from "lucide-react";
import type { BranchPlace } from "@/lib/api";

/** Warehouse, store, or a plain pin while the type is not set. */
export function BranchIcon({ kind, className }: { kind: BranchPlace["kind"]; className?: string }) {
  const Icon = kind === "warehouse" ? Warehouse : kind === "store" ? Store : MapPin;
  return <Icon className={className} />;
}
