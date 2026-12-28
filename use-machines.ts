// The machines of a workspace and what kind each one is, live from Roam.
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
  Machine,
  type MachineId,
  ThisDevice,
} from "@earendil-works/pi-roam/v1/environments";
import { useNames, useThings } from "@earendil-works/pi-roam/v1/web";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { useMemo } from "react";
import {
  type MachineFact,
  type Read,
  sourceOf,
  type Sources,
} from "./machines.ts";

type Ready<H> = Extract<H, { readonly kind: "ready" }>;
type Waiting = Exclude<Read<never>, { readonly kind: "ready" }>;

/** A hold's value through `value`, and its other states as they are. */
export function read<H extends { readonly kind: "ready" }, T>(
  hold: H | Waiting,
  value: (hold: H) => T,
): Read<T> {
  return hold.kind === "ready"
    ? { kind: "ready", value: value(hold as H) }
    : (hold as Waiting);
}

/** These are rows the server already has. No machine is contacted. */
export function useMachineFacts(workspace: WorkspaceId): {
  readonly machines: Read<readonly MachineFact[]>;
  readonly server: Read<MachineId | undefined>;
  readonly sources: Read<Sources>;
} {
  const machines = useMachines(workspace);
  const devices = useThings(workspace, { kind: ThisDevice });
  const things = useThings(workspace, { kind: Machine });
  const names = useNames();
  return useMemo(
    () => ({
      machines: read(machines, ({ rows }: Ready<typeof machines>) => rows),
      server: read(
        devices,
        ({ rows }: Ready<typeof devices>) =>
          // This device implements Machine, so its thing's ID is a machine's.
          rows.find((row) => row.available && !row.hidden)?.thing as
            | MachineId
            | undefined,
      ),
      sources: read(
        things,
        ({ rows }: Ready<typeof things>) =>
          new Map(
            rows.map((row) => [
              row.thing,
              sourceOf(row.kind, names.kind(row.kind)),
            ]),
          ),
      ),
    }),
    [machines, devices, things, names],
  );
}
