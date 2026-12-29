import assert from "node:assert/strict";
import { test } from "node:test";
import {
  choicesOf,
  labelsOf,
  type MachineFact,
  type Read,
  sourceOf,
  textOf,
} from "./machines.ts";
import { checkMove, folderText, type WhereFacts, whereOf } from "./where.ts";

const ok = <T>(value: T): Read<T> => ({ kind: "ready", value });
const machine = (
  id: string,
  name: string,
  more: Partial<MachineFact> = {},
): MachineFact => ({
  machine: id,
  name,
  access: "use",
  agentsWork: true,
  status: "ready",
  ...more,
});
const server = machine("server-aaaaa", "Workhorse");
const relay = machine("relay-bbbbb", "laptop");
const direct = machine("direct-ccccc", "laptop");
const sources = new Map([
  ["server-aaaaa", "This device"],
  ["relay-bbbbb", "Radius machine"],
  ["direct-ccccc", "Mac · Tailscale"],
]);
const facts: WhereFacts = {
  connected: true,
  chosen: ok({ machine: "direct-ccccc", folder: "/Users/ann/shop" }),
  machines: ok([relay, direct, server]),
  server: ok("server-aaaaa"),
  sources: ok(sources),
};
const texts = (machines: MachineFact[], types = sources) =>
  [...labelsOf(machines, "server-aaaaa", types).values()].map(textOf);

test("one computer reached in two ways has two different labels", () => {
  assert.deepEqual(texts([server, relay, direct]), [
    "Workhorse",
    "laptop · Radius machine",
    "laptop · Mac · Tailscale",
  ]);
});

test("known types go by their ID, whatever title Roam has", () => {
  for (const title of ["A thing", "Machine", "", "panes.tailnet.machine", "Mac"])
    assert.equal(sourceOf("panes.tailnet.machine", title), "Tailscale");
  assert.equal(sourceOf("pi.radius.machine", "Radius machine"), "Radius");
  assert.equal(sourceOf("acme.box", " Acme  box "), "Acme box");
  // Neither Roam's word for no title nor a raw ID says what it is.
  for (const title of ["A thing", "machine", " ", "acme.box"])
    assert.equal(sourceOf("acme.box", title), "Unknown type");
  assert.equal(sourceOf("constructor", "A thing"), "Unknown type");
});

test("a type stands behind the name exactly once", () => {
  const types = new Map([
    ["relay-bbbbb", sourceOf("pi.radius.machine", "Radius machine")],
    ["direct-ccccc", sourceOf("panes.tailnet.machine", "A thing")],
  ]);
  const both = (a: string, b: string) =>
    texts([{ ...relay, name: a }, { ...direct, name: b }], types);
  const want = ["Mac · Radius", "Mac · Tailscale"];
  assert.deepEqual(both("Mac", "Mac"), want);
  for (const end of [" · X", " X", " (X)", " - X", " — x", ": X", " [x]", " · X · X"])
    assert.deepEqual(
      both(
        `Mac${end.replaceAll(/x/gi, "Radius")}`,
        `Mac${end.replaceAll(/x/gi, "Tailscale")}`,
      ),
      want,
      end,
    );
  // Part of a word, or the whole name, is the name.
  assert.deepEqual(both("MyRadius", "Tailscale"), [
    "MyRadius · Radius",
    "Tailscale",
  ]);
  // A name that claims the other way doesn't hide the real one.
  assert.deepEqual(both("Mac", "Mac · Radius"), [
    "Mac · Radius",
    "Mac · Radius · Tailscale",
  ]);
});

test("the server is never named after the device in hand", () => {
  for (const name of ["This device", " this  DEVICE ", "", "This\u200b device"])
    assert.deepEqual(texts([{ ...server, name }]), ["Pi server"]);
  // Nor does another machine get to look like it.
  assert.deepEqual(texts([server, { ...relay, name: "This device" }]), [
    "Workhorse",
    "Unnamed · Radius machine",
  ]);
});

test("no two labels look alike", () => {
  const twin = machine("twin-ddddd", "Laptop");
  const types = new Map(sources).set("twin-ddddd", "Radius machine");
  const same = texts([relay, twin], types);
  assert.deepEqual(same, [
    "laptop · Radius machine · bbbbb",
    "Laptop · Radius machine · ddddd",
  ]);
  // A name that spells out another machine's label.
  const fake = machine("fake-eeeee", "laptop · Radius machine");
  const all = texts([server, relay, fake, twin], types);
  assert.equal(new Set(all.map((text) => text.toLowerCase())).size, 4);
});

test("a type its plugin no longer names is said to be unknown", () => {
  assert.deepEqual(texts([relay], new Map()), ["laptop · Unknown type"]);
});

test("the list has the server first and only machines you may see", () => {
  const list = choicesOf(
    [
      relay,
      { ...direct, status: "unavailable" },
      machine("secret", "vault", { access: "none" }),
      machine("odd", "vault", { access: "someday" }),
      machine("look", "archive", { access: "read" }),
      machine("still", "bench", { agentsWork: false }),
      server,
    ],
    "server-aaaaa",
    sources,
    "direct-ccccc",
  );
  assert.deepEqual(
    list.map((each) => [each.machine, each.offline, !!each.blocked]),
    [
      ["server-aaaaa", false, false],
      ["look", false, true],
      ["still", false, true],
      // Not reached, still current and still free to be tried again.
      ["direct-ccccc", true, false],
      ["relay-bbbbb", false, false],
    ],
  );
  assert.deepEqual(
    list.filter((each) => each.chosen).map((each) => each.machine),
    ["direct-ccccc"],
  );
});

test("a machine that wasn't reached stays the target and isn't the server", () => {
  const where = whereOf({
    ...facts,
    machines: ok([server, relay, { ...direct, status: "unavailable" }]),
  });
  assert.equal(where.state, "target");
  assert.ok(where.state === "target");
  assert.equal(where.machine, "direct-ccccc");
  assert.equal(where.offline, true);
  assert.equal(where.server, false);
  assert.equal(textOf(where.label), "laptop · Mac · Tailscale");
});

test("nothing old, denied or half known is shown as the target", () => {
  const failed = { kind: "failed", error: "x" } as const;
  const loading = { kind: "loading" } as const;
  const gone = [server, { ...direct, access: "none" }];
  const cases: [Partial<WhereFacts>, string][] = [
    [{ connected: false }, "disconnected"],
    [{ chosen: loading }, "loading"],
    [{ chosen: { kind: "unavailable" } }, "unavailable"],
    [{ machines: failed }, "failed"],
    [{ server: loading }, "loading"],
    [{ sources: loading }, "loading"],
    [{ chosen: ok(null) }, "nowhere"],
  ];
  for (const [change, state] of cases)
    assert.deepEqual(whereOf({ ...facts, ...change }), { state });
  for (const machines of [gone, [server]])
    assert.deepEqual(whereOf({ ...facts, machines: ok(machines) }), {
      state: "hidden",
    });
});

test("a move is sent only from the place it was chosen at", () => {
  const from = { machine: "direct-ccccc", folder: "/Users/ann/shop" };
  const move = { machine: "server-aaaaa", from };
  assert.equal(checkMove(move, facts), "move");
  for (const now of [
    { ...from, folder: "/Users/ann/other" },
    { ...from, machine: "relay-bbbbb" },
    null,
  ])
    assert.equal(checkMove(move, { ...facts, chosen: ok(now) }), "changed");
  assert.equal(checkMove({ ...move, from: null }, facts), "changed");
  assert.equal(checkMove(move, { ...facts, connected: false }), "wait");
  assert.equal(
    checkMove(move, { ...facts, machines: { kind: "loading" } }),
    "wait",
  );
});

test("a move needs Use, agents' Work and a machine still listed", () => {
  const move = { machine: "relay-bbbbb", from: { machine: "direct-ccccc", folder: "/Users/ann/shop" } };
  const as = (row: MachineFact | undefined) =>
    checkMove(move, { ...facts, machines: ok(row ? [server, row] : [server]) });
  assert.equal(as({ ...relay, access: "read" }), "denied");
  assert.equal(as({ ...relay, agentsWork: false }), "denied");
  assert.equal(as(undefined), "denied");
  // Roam connects to place the folder, and says so if it can't.
  assert.equal(as({ ...relay, status: "unavailable" }), "move");
});

test("a long folder keeps the end that tells projects apart", () => {
  assert.equal(folderText("/home/ann/shop", "~/shop"), "~/shop");
  assert.equal(folderText("/srv/shop", undefined), "/srv/shop");
  assert.equal(
    folderText("/home/ann/work/clients/north/shop/web", undefined),
    "…/shop/web",
  );
  assert.equal(
    folderText("C:\\Users\\ann\\work\\clients\\north\\web", undefined),
    "…\\north\\web",
  );
});
