import assert from "node:assert/strict";
import { test } from "node:test";
import type { Read } from "./machines.ts";
import {
  accept,
  answered,
  blocks,
  busyAt,
  ELSEWHERE,
  type Hold,
  markOf,
  MOVING_MS,
  type Row,
  settle,
  SETTLING_MS,
  STALE_MS,
  type View,
  wakeOf,
} from "./moves.ts";

const ok = <T>(value: T): Read<T> => ({ kind: "ready", value });
const loading = { kind: "loading" } as const;
const here = { machine: "server", folder: "/home/ann/shop" };
const there = { machine: "laptop", folder: "/Users/ann/shop" };
const third = { machine: "server", folder: "/srv/x" };
const view = (chosen: View["chosen"], worker: View["worker"]): View => ({
  conversation: "1",
  connected: true,
  chosen,
  worker,
});
const before = view(ok(here), ok(here));
const written = view(ok(there), ok(here));
const works = view(ok(there), ok(there));
const moving: Hold = {
  id: "a",
  conversation: "1",
  phase: "moving",
  to: there,
  since: 0,
};
const settling: Hold = { ...moving, phase: "settling" };
const unsure: Hold = { ...moving, phase: "unsure" };

test("a move blocks until it is answered and the worker works there", () => {
  let hold: Hold | null = moving;
  for (const seen of [before, written, works]) {
    // The page may see the move before its answer. Only the answer ends it.
    hold = settle(hold, seen, true, 1);
    assert.equal(hold, moving);
    assert.equal(blocks(hold), true);
  }
  hold = answered(hold, "a", { kind: "placed", at: there, now: 5 });
  assert.equal(hold?.phase, "settling");
  hold = settle(hold, written, false, 6);
  assert.equal(blocks(hold), true);
  assert.equal(settle(hold, works, false, 7), null);
});

test("the machine's own spelling of the folder is what counts", () => {
  const real = { machine: "laptop", folder: "/private/shop" };
  const hold = answered(moving, "a", { kind: "placed", at: real, now: 1 });
  assert.equal(blocks(settle(hold, works, false, 2)), true);
  assert.equal(settle(hold, view(ok(real), ok(real)), false, 2), null);
});

test("a refusal ends the hold and a lost answer asks the person", () => {
  assert.equal(answered(moving, "a", { kind: "refused" }), null);
  const lost = answered(moving, "a", { kind: "lost" });
  assert.equal(lost?.phase, "unsure");
  // Nothing says the request won't land yet, though all agree on the old place.
  assert.equal(settle(lost, before, false, 1), lost);
  // It did happen after all.
  assert.equal(settle(lost, works, false, 1), null);
});

test("an old answer never ends a newer move", () => {
  for (const answer of [
    { kind: "placed", at: here, now: 1 },
    { kind: "refused" },
    { kind: "lost" },
  ] as const) {
    assert.equal(answered(moving, "older", answer), moving);
    assert.equal(answered(null, "a", answer), null);
  }
});

test("nothing blocks forever without a way out", () => {
  const phase = (hold: Hold, seen: View, asking: boolean, now: number) =>
    settle(hold, seen, asking, now)?.phase;
  assert.equal(phase(moving, before, true, MOVING_MS - 1), "moving");
  assert.equal(phase(moving, before, true, MOVING_MS), "unsure");
  // A worker that says nothing, no worker row at all, a read that hangs.
  for (const worker of [ok(here), ok(undefined), ok(null), loading]) {
    const seen = view(ok(there), worker);
    assert.equal(phase(settling, seen, false, SETTLING_MS - 1), "settling");
    assert.equal(phase(settling, seen, false, SETTLING_MS), "unsure");
  }
  assert.equal(phase(settling, view(loading, loading), false, SETTLING_MS), "unsure");
});

test("a reload in the middle of a move doesn't free Send", () => {
  const reloaded = markOf(moving);
  // Both show one place, but which side of the move is it? The person says.
  for (const seen of [before, works]) {
    const hold = settle(reloaded, seen, false, 1);
    assert.equal(hold?.phase, "unsure");
    assert.equal(settle(hold, seen, false, STALE_MS - 1), hold);
    assert.equal(wakeOf(hold), STALE_MS);
    assert.equal(settle(hold, seen, false, STALE_MS), null);
    assert.equal(blocks(settle(hold, written, false, STALE_MS)), true);
  }
  // Written before the reload, so only the worker is still missing.
  const placed = markOf(settling);
  assert.equal(settle(placed, written, false, 1), placed);
  assert.equal(settle(placed, works, false, 1), null);
  // What was accepted is forgotten, so an open mismatch blocks once more.
  const accepted = markOf(accept(unsure, there));
  assert.equal(settle(accepted, works, false, 1), null);
  assert.equal(settle(accepted, written, false, 1)?.phase, "settling");
});

test("storage gets neither machine nor folder", () => {
  const foreign = settle(null, written, false, 3);
  for (const hold of [moving, settling, unsure, accept(unsure, here), foreign]) {
    const mark = markOf(hold);
    assert.deepEqual(Object.keys(mark!).sort(), [
      "conversation",
      "id",
      "phase",
      "since",
    ]);
    assert.doesNotMatch(JSON.stringify(mark), /laptop|server|ann|shop/);
  }
  assert.equal(markOf(null), null);
});

test("while the page is offline nothing counts as confirmed", () => {
  const offline = { ...works, connected: false };
  assert.equal(settle(settling, offline, false, 1), settling);
  assert.equal(settle(unsure, offline, false, 1), unsure);
  assert.equal(settle(null, { ...written, connected: false }, false, 1), null);
});

test("sending anyway holds until the place changes or is confirmed", () => {
  const hold = accept(unsure, here)!;
  assert.equal(blocks(hold), false);
  assert.equal(settle(hold, view(ok(here), ok(undefined)), false, 9e9), hold);
  assert.equal(settle(hold, before, false, 9), null);
  // The late move lands after all, so it blocks again.
  const late = settle(hold, written, false, 9);
  assert.equal(late?.phase, "settling");
  assert.equal(blocks(late), true);
  // Its answer does the same. A lost one tells nothing new.
  const done = answered(hold, "a", { kind: "placed", at: there, now: 9 });
  assert.equal(blocks(done), true);
  assert.equal(answered(hold, "a", { kind: "lost" }), hold);
});

test("a move from another tab or person blocks too", () => {
  const seen = settle(null, written, false, 3);
  assert.deepEqual(seen, { ...settling, id: ELSEWHERE, since: 3 });
  assert.equal(settle(seen, written, false, 4), seen);
  assert.equal(settle(seen, works, false, 4), null);
  // Moved on once more before the worker followed.
  assert.equal(settle(seen, view(ok(third), ok(third)), false, 4), null);
  // Nothing to compare is no reason to block.
  for (const worker of [ok(undefined), ok(null), loading])
    assert.equal(settle(null, view(ok(there), worker), false, 3), null);
  assert.equal(settle(null, view(ok(null), ok(here)), false, 3), null);
});

test("a move waits for the work it would carry off", () => {
  const row = (
    conversation: string,
    kind: string,
    location: Row["location"] = here,
  ): Row => ({ conversation, location, run: { kind } });
  assert.equal(busyAt([row("1", "busy")], "1", "1"), true);
  assert.equal(busyAt([row("1", "idle")], "1", "1"), false);
  assert.equal(busyAt([], "1", "1"), false);
  // A subagent in the same place may follow the main conversation.
  const with7 = [row("1", "idle"), row("7", "busy")];
  assert.equal(busyAt(with7, "1", "1"), true);
  assert.equal(busyAt([row("1", "idle"), row("7", "busy", there)], "1", "1"), false);
  // The other way round it moves alone.
  assert.equal(busyAt([row("1", "busy"), row("7", "idle")], "7", "1"), false);
});
