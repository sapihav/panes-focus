// Where an open conversation works, and when a move may be sent. No SDK, so
// Node can test the rules alone.
import {
  type Label,
  labelsOf,
  type MachineFact,
  mayRead,
  type Read,
  type Sources,
} from "./machines.ts";

/** The conversation's machine and folder. Null is a real answer: nowhere. */
export type Chosen = {
  readonly machine: string;
  readonly folder: string;
} | null;

/** Everything one render reads. Nothing is kept between renders. */
export type WhereFacts = {
  readonly connected: boolean;
  readonly chosen: Read<Chosen>;
  readonly machines: Read<readonly MachineFact[]>;
  /** The Pi server's machine ID, undefined when you can't see it. */
  readonly server: Read<string | undefined>;
  readonly sources: Read<Sources>;
};

export type Where =
  | { readonly state: "disconnected" | "loading" | "unavailable" | "failed" }
  /** The conversation has no machine. */
  | { readonly state: "nowhere" }
  /** It has one you can't see. Carries no name, ID or folder. */
  | { readonly state: "hidden" }
  | {
      readonly state: "target";
      readonly machine: string;
      readonly label: Label;
      readonly server: boolean;
      readonly folder: string;
      readonly offline: boolean;
    };

export function whereOf(facts: WhereFacts): Where {
  // An old answer could name a machine the conversation has since left.
  if (!facts.connected) return { state: "disconnected" };
  const { chosen, machines, server, sources } = facts;
  if (chosen.kind !== "ready") return { state: chosen.kind };
  if (chosen.value === null) return { state: "nowhere" };
  if (machines.kind !== "ready") return { state: machines.kind };
  if (server.kind !== "ready") return { state: server.kind };
  if (sources.kind !== "ready") return { state: sources.kind };
  const { machine, folder } = chosen.value;
  const row = machines.value.find((each) => each.machine === machine);
  if (!row || !mayRead(row)) return { state: "hidden" };
  const labels = labelsOf(machines.value, server.value, sources.value);
  return {
    state: "target",
    machine,
    label: labels.get(machine)!,
    server: machine === server.value,
    folder,
    offline: row.status !== "ready",
  };
}

export const sameChosen = (a: Chosen, b: Chosen) =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.machine === b.machine &&
    a.folder === b.folder);

/** A machine picked, and where the conversation was when it was picked. */
export type Move = { readonly machine: string; readonly from: Chosen };

/**
 * Whether a move may be sent now. Roam's `moveLocation` takes no expected
 * value and the last write wins, so this is the only guard against undoing a
 * move made elsewhere meanwhile. It can't close the gap between this check and
 * Roam's write.
 */
export function checkMove(
  move: Move,
  { connected, chosen, machines }: WhereFacts,
): "move" | "wait" | "changed" | "denied" {
  if (!connected || chosen.kind !== "ready" || machines.kind !== "ready")
    return "wait";
  if (!sameChosen(move.from, chosen.value)) return "changed";
  const row = machines.value.find((each) => each.machine === move.machine);
  // Its last status doesn't count: Roam connects to place the folder.
  return row?.access === "use" && row.agentsWork ? "move" : "denied";
}

const LONGEST = 32;

/**
 * A folder for a small control. `short` is Roam's form below a known home.
 * Without one a long path keeps its last two names, since two projects often
 * end the same.
 */
export function folderText(folder: string, short: string | undefined): string {
  const text = short ?? folder;
  if (text.length <= LONGEST) return text;
  const mark = text.includes("/") ? "/" : "\\";
  const names = text.split(/[\\/]+/).filter(Boolean);
  return names.length <= 2 ? text : ["…", ...names.slice(-2)].join(mark);
}
