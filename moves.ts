// When a composer may send around a move. No SDK, so Node can test the rules
// alone. Roam doesn't order a move and a message, and two parties answer: the
// server, which writes the new place, and the session's worker, which runs Pi
// and reads that place a moment later.
import type { Read } from "./machines.ts";
import { type Chosen, sameChosen } from "./where.ts";

export type Spot = { readonly machine: string; readonly folder: string };

/** Why a session's composers don't send now. One per session and browser. */
export type Hold = {
  readonly id: string;
  readonly conversation: string;
  /**
   * `moving`: asked, not answered. `settling`: written, not yet reported by the
   * worker. `unsure`: nobody confirmed it in time, so the person decides.
   * `accepted`: the person decided to send anyway.
   */
  readonly phase: "moving" | "settling" | "unsure" | "accepted";
  /** Where to. Only this page's memory has it, so a reload loses it. */
  readonly to?: Spot | undefined;
  readonly since: number;
};

/**
 * What browser storage keeps of a hold. Neither machine nor folder: storage
 * outlives the right to see them.
 */
export type Mark = Omit<Hold, "to">;
export const markOf = (hold: Hold | null): Mark | null =>
  hold && {
    id: hold.id,
    conversation: hold.conversation,
    phase: hold.phase,
    since: hold.since,
  };

/** One conversation as the page has it. A worker without a row is undefined. */
export type View = {
  readonly conversation: string | undefined;
  readonly connected: boolean;
  readonly chosen: Read<Chosen>;
  readonly worker: Read<Chosen | undefined>;
};

/** Longer than Roam needs to connect to a machine that is slow to answer. */
export const MOVING_MS = 60_000;
export const SETTLING_MS = 10_000;
/** After this no request of an earlier page is still on its way. */
export const STALE_MS = 600_000;
/** The ID of a hold for a move this page didn't ask for. */
export const ELSEWHERE = "elsewhere";

const LIMITS = { moving: MOVING_MS, settling: SETTLING_MS };

/** When `hold` becomes unsure by time alone. */
const deadlineOf = (hold: Hold | null): number | undefined =>
  hold?.phase === "moving" || hold?.phase === "settling"
    ? hold.since + LIMITS[hold.phase]
    : undefined;

/** When to look at `hold` again though nothing else happens. */
export const wakeOf = (hold: Hold | null): number | undefined =>
  deadlineOf(hold) ??
  (hold?.phase === "unsure" && !hold.to ? hold.since + STALE_MS : undefined);

/**
 * The hold as it should be now. The same object when nothing changed. `asking`
 * says that this page still waits for the answer to the hold's request.
 */
export function settle(
  hold: Hold | null,
  { conversation, connected, chosen, worker }: View,
  asking: boolean,
  now: number,
): Hold | null {
  // An old answer proves nothing, neither for a hold nor against it.
  if (!connected || chosen.kind !== "ready") return expire(hold, asking, now);
  const place = chosen.value;
  const works = worker.kind === "ready" ? worker.value : undefined;
  // Accepted for that place alone. After a reload nobody knows which one.
  if (
    hold?.phase === "accepted" &&
    !asking &&
    !(hold.to && sameChosen(place, hold.to))
  )
    hold = null;
  if (hold === null) {
    // Another tab, person or agent moved it and Pi doesn't work there yet.
    if (!conversation || !place || !works || sameChosen(place, works))
      return null;
    const { machine, folder } = place;
    const to = { machine, folder };
    return { id: ELSEWHERE, conversation, phase: "settling", to, since: now };
  }
  if (asking) return expire(hold, asking, now);
  if (works !== undefined && sameChosen(place, works)) {
    if (hold.to) {
      if (sameChosen(place, hold.to)) return null;
    } else if (hold.phase === "settling" || now >= hold.since + STALE_MS) {
      // Loaded after Roam wrote the move, so this is no older place. Without
      // an answer it could be, until the request must have ended.
      return null;
    }
    // Moved on elsewhere meanwhile. The page shows it, and Pi works there.
    if (hold.id === ELSEWHERE || hold.phase === "accepted") return null;
  }
  return expire(hold, asking, now);
}

/** Asking, but no longer than its time. A reload lost the answer for good. */
function expire(hold: Hold | null, asking: boolean, now: number): Hold | null {
  const until = deadlineOf(hold);
  if (!hold || until === undefined) return hold;
  const lost = hold.phase === "moving" && !asking;
  return lost || now >= until ? { ...hold, phase: "unsure" } : hold;
}

export const blocks = (hold: Hold | null): hold is Hold =>
  hold !== null && hold.phase !== "accepted";

/** The answer to request `id`. A newer hold isn't its business. */
export function answered(
  hold: Hold | null,
  id: string,
  answer:
    | { readonly kind: "placed"; readonly at: Chosen; readonly now: number }
    | { readonly kind: "refused" | "lost" },
): Hold | null {
  if (hold?.id !== id) return hold;
  if (answer.kind === "refused") return null;
  if (answer.kind !== "placed" || !answer.at)
    return hold.phase === "accepted" ? hold : { ...hold, phase: "unsure" };
  const { machine, folder } = answer.at;
  // The folder as the machine placed it, which can differ from the one asked.
  return {
    ...hold,
    phase: "settling",
    to: { machine, folder },
    since: answer.now,
  };
}

/** The person sends anyway, seeing the conversation at `chosen`. */
export function accept(hold: Hold | null, chosen: Chosen): Hold | null {
  if (hold === null) return null;
  const to = chosen
    ? { machine: chosen.machine, folder: chosen.folder }
    : hold.to;
  return { ...hold, phase: "accepted", to };
}

/** A conversation as the worker reports it. */
export type Row = {
  readonly conversation: string;
  readonly location: Chosen;
  readonly run: { readonly kind: string };
};

/**
 * Whether Pi works on something the move would carry off: the conversation, or
 * with the main one a subagent in the same place, which may be following it.
 */
export function busyAt(
  rows: readonly Row[],
  conversation: string,
  main: string | undefined,
): boolean {
  const own = rows.find((row) => row.conversation === conversation);
  return rows.some(
    (row) =>
      row.run.kind === "busy" &&
      (row === own ||
        (conversation === main &&
          (!own || sameChosen(row.location, own.location)))),
  );
}
