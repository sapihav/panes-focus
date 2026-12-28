import assert from "node:assert/strict";
import { test } from "node:test";
import {
  decide,
  type DefaultFact,
  type Facts,
  isRefusal,
  type MachineFact,
  mayUse,
  type Place,
  type Plan,
  planDefault,
  planKey,
  planPicked,
  projectOf,
  refusalText,
  screenOf,
  type Read,
  type ReadyPlan,
  serverName,
  serverOf,
  sessionInput,
} from "./start.ts";

const ok = <T>(value: T): Read<T> => ({ kind: "ready", value });
const folder = (path: string, machine = "device"): Place => ({
  kind: "folder",
  location: { machine, folder: path },
});
const device: MachineFact = {
  machine: "device",
  name: "This device",
  access: "use",
  agentsWork: true,
  status: "ready",
};
const own: DefaultFact = {
  thing: "defaults",
  from: null,
  hidden: false,
  available: true,
  letIn: true,
  blocked: null,
};
const base: Facts = {
  parent: ok({ workspace: "global", name: "Global" }),
  may: ok(true),
  device: ok("device"),
  machines: ok([{ ...device, machine: "remote", name: "Remote" }, device]),
  sources: ok(new Map([["remote", "SSH host"]])),
  defaults: ok([own]),
  location: ok(folder("/work")),
};
function assertReady(plan: Plan): asserts plan is ReadyPlan {
  assert.equal(plan.kind, "ready");
}
const blocks = (plan: Plan, why: RegExp) => {
  assert.equal(plan.kind, "blocked");
  assert.match((plan as { why: string }).why, why);
};
const scopes = ["global", "project"] as const;

test("a readable default on This device is sent as it is", () => {
  for (const scope of scopes) {
    const plan = planDefault(base, scope);
    assertReady(plan);
    assert.deepEqual(plan.place, folder("/work"));
    assert.equal(plan.workspace, "global");
    assert.equal(plan.origin, "default");
  }
});

test("a scratch default and a null default both name This device", () => {
  for (const location of [
    ok(null),
    ok<Place>({ kind: "scratch", machine: "device" }),
  ])
    for (const scope of scopes) {
      const plan = planDefault({ ...base, location }, scope);
      assertReady(plan);
      assert.deepEqual(plan.place, { kind: "scratch", machine: "device" });
    }
});

test("without a default only Global offers a scratch folder", () => {
  // With no defaults thing its value is never read, so it stays loading.
  const none: Facts = {
    ...base,
    defaults: ok([]),
    location: { kind: "loading" },
  };
  const plan = planDefault(none, "global");
  assertReady(plan);
  assert.deepEqual(plan.place, { kind: "scratch", machine: "device" });
  assert.equal(plan.origin, "none");
  blocks(planDefault(none, "project"), /of its own/);
});

test("hidden defaults don't count, as on Roam's server", () => {
  const hidden = ok([{ ...own, hidden: true }]);
  const plan = planDefault({ ...base, defaults: hidden }, "global");
  assertReady(plan);
  assert.equal(plan.origin, "none");
  blocks(
    planDefault(
      {
        ...base,
        defaults: ok([
          { ...own, from: "global" },
          { ...own, hidden: true },
        ]),
      },
      "project",
    ),
    /workspace above/,
  );
});

test("an inherited default is never used", () => {
  for (const scope of scopes)
    blocks(
      planDefault(
        { ...base, defaults: ok([{ ...own, from: "above" }]) },
        scope,
      ),
      /workspace above/,
    );
  // The nearest comes last, so an own default wins over an inherited one.
  assertReady(
    planDefault(
      { ...base, defaults: ok([{ ...own, from: "above" }, own]) },
      "project",
    ),
  );
});

test("an unreadable default blocks instead of falling back to scratch", () => {
  for (const change of [
    { letIn: false },
    { available: false },
    { blocked: { reason: "locked" } },
  ])
    blocks(
      planDefault({ ...base, defaults: ok([{ ...own, ...change }]) }, "global"),
      /can't be read/,
    );
  const unknown = ok({ kind: "future" } as unknown as Place);
  blocks(
    planDefault({ ...base, location: unknown }, "global"),
    /can't be read/,
  );
});

test("a default on another machine is used there, or not at all", () => {
  const far = { ...device, machine: "remote", name: "Remote" };
  for (const place of [
    folder("/work", "remote"),
    { kind: "scratch", machine: "remote" } as const,
  ])
    for (const scope of scopes) {
      const facts = { ...base, location: ok(place) };
      const plan = planDefault(facts, scope);
      assertReady(plan);
      assert.deepEqual(plan.place, place);
      assert.equal(plan.machine, "Remote · SSH host");
      const cases: [MachineFact[], RegExp][] = [
        [[device], /can't use that machine/],
        [[device, { ...far, access: "none" }], /can't use that machine/],
        [[device, { ...far, access: "read" }], /can't use Remote/],
        [[device, { ...far, agentsWork: false }], /Agents can't work/],
        [[device, { ...far, status: "unavailable" }], /last connection failed/],
      ];
      for (const [machines, why] of cases)
        blocks(planDefault({ ...facts, machines: ok(machines) }, scope), why);
      const unnamed: Facts = { ...facts, sources: { kind: "loading" } };
      assert.deepEqual(planDefault(unnamed, scope), { kind: "wait" });
      // The server's own state is no reason against another machine.
      const down = ok([{ ...device, status: "unavailable" }, far]);
      assertReady(planDefault({ ...facts, machines: down }, scope));
    }
});

test("without a default the Pi server stays the place", () => {
  for (const facts of [
    { ...base, defaults: ok([]) },
    { ...base, location: ok(null) },
  ]) {
    const plan = planDefault(facts, "global");
    assertReady(plan);
    assert.deepEqual(plan.place, { kind: "scratch", machine: "device" });
  }
});

test("a picked folder is kept only with the right to use its machine", () => {
  const as = (change: Partial<MachineFact>) =>
    mayUse({ ...base, machines: ok([{ ...device, ...change }]) }, "device");
  assert.equal(as({}), true);
  // Its connection may come back.
  assert.equal(as({ status: "unavailable" }), true);
  assert.equal(as({ access: "read" }), false);
  assert.equal(as({ agentsWork: false }), false);
  assert.equal(mayUse(base, "gone"), false);
  assert.equal(mayUse({ ...base, machines: { kind: "loading" } }, "device"), false);
});

test("every part that isn't known stops the plan", () => {
  for (const part of [
    "parent",
    "may",
    "device",
    "machines",
    "defaults",
    "location",
  ] as const) {
    const after = (read: Read<never>) =>
      planDefault({ ...base, [part]: read }, "global");
    assert.equal(after({ kind: "loading" }).kind, "wait", part);
    blocks(after({ kind: "failed", error: "Broken" }), /^Broken$/);
    blocks(after({ kind: "unavailable" }), /isn't available/);
    blocks(after({ kind: "unavailable", why: "No access" }), /^No access$/);
  }
});

test("creating needs the right to make, Use, agents' Work and a live device", () => {
  const row = (change: Partial<MachineFact>): Facts => ({
    ...base,
    machines: ok([{ ...device, ...change }]),
  });
  const cases: [Facts, RegExp][] = [
    [{ ...base, may: ok(false) }, /can't create/],
    [{ ...base, device: ok(undefined), location: ok(null) }, /can't use/],
    [{ ...base, machines: ok([]) }, /can't use/],
    [row({ access: "read" }), /can't use/],
    [row({ access: "none" }), /can't use/],
    [row({ agentsWork: false }), /Agents can't work/],
    [row({ status: "unavailable" }), /last connection failed/],
  ];
  for (const [facts, why] of cases) {
    blocks(planDefault(facts, "global"), why);
    blocks(planPicked(facts, { machine: "device", folder: "/x" }), why);
  }
});

test("a picked folder stays on the device it was picked on", () => {
  assert.equal(planPicked(base, undefined).kind, "pick");
  assert.equal(
    planPicked(base, { machine: "old-device", folder: "/x" }).kind,
    "pick",
  );
  const plan = planPicked(base, { machine: "device", folder: "/x" });
  assertReady(plan);
  assert.deepEqual(plan.place, folder("/x"));
});

test("a press creates only the place already shown", () => {
  const plan = planDefault(base, "global");
  assertReady(plan);
  const seen = planKey(plan);
  assert.equal(decide(seen, plan), "create");
  assert.equal(decide(undefined, plan), "changed");
  for (const other of [
    { ...plan, workspace: "project" },
    { ...plan, place: folder("/other") },
    { ...plan, place: folder("/work", "remote") },
    { ...plan, place: { kind: "scratch", machine: "device" } as const },
  ])
    assert.equal(decide(seen, other), "changed");
  for (const stopped of [
    { kind: "wait" },
    { kind: "pick" },
    { kind: "blocked", why: "" },
  ] as const)
    assert.equal(decide(seen, stopped), "stop");
  // A new name for the same place is still the same place.
  assert.equal(decide(seen, { ...plan, parent: "Renamed" }), "create");
});

test("the input always names the place and stays private", () => {
  const plan = planDefault({ ...base, defaults: ok([]) }, "global");
  assertReady(plan);
  assert.deepEqual(sessionInput(plan), {
    shared: false,
    nameFromFirstMessage: true,
    location: { kind: "scratch", machine: "device" },
  });
});

test("a session offers its direct parent unless that is Global", () => {
  const row = (...path: string[]) => ({
    workspace: "session",
    path: path.map((workspace) => ({ workspace })),
  });
  assert.equal(projectOf(undefined, "global"), undefined);
  assert.equal(projectOf(row("global", "session"), "global"), undefined);
  assert.equal(projectOf(row("session"), "global"), undefined);
  assert.equal(projectOf(row(), "global"), undefined);
  assert.equal(projectOf(row("global", "team", "app"), "global"), undefined);
  assert.equal(
    projectOf(row("global", "team", "app", "session"), "global"),
    "app",
  );
});

test("only an answer from before the commit proves nothing was made", () => {
  assert.equal(isRefusal({ code: "invalid", reason: "args" }), true);
  assert.equal(isRefusal({ code: "forbidden" }), true);
  for (const code of [
    "unavailable",
    "released",
    "aborted",
    "gone",
    "not_ready",
  ])
    assert.equal(isRefusal({ code }), false, code);
  assert.equal(isRefusal({ code: "forbidden", reason: "revoked" }), false);
});

test("a generic server name reads the Pi server, a chosen one stays", () => {
  for (const name of [
    "",
    " \n",
    "\u200b",
    "This device",
    "  this   DEVICE ",
    "This\u00a0device",
    "Pi Server",
  ])
    assert.equal(serverName(name), "the Pi server", JSON.stringify(name));
  assert.equal(serverName(" Build  box "), "Build box");
  assert.equal(serverName("This device 2"), "This device 2");
  assert.equal(serverOf({ ...base, machines: ok([]) }), "the Pi server");
  assert.equal(
    serverOf({ ...base, machines: { kind: "loading" } }),
    "the Pi server",
  );
});

test("no plan or reason calls the server This device", () => {
  const variants = (name: string): Plan[] => {
    const row = (change: Partial<MachineFact>): Facts => ({
      ...base,
      machines: ok([{ ...device, name, ...change }]),
    });
    return [
      planDefault(row({}), "global"),
      planPicked(row({}), { machine: "device", folder: "/x" }),
      planDefault({ ...row({}), device: { kind: "unavailable" } }, "global"),
      planDefault({ ...row({}), location: ok(folder("/x", "far")) }, "global"),
      planDefault(row({ access: "none" }), "global"),
      planDefault(row({ agentsWork: false }), "global"),
      planDefault(row({ status: "unavailable" }), "global"),
    ];
  };
  for (const name of ["", "This device", " THIS  device "])
    for (const plan of variants(name)) {
      const text = JSON.stringify(plan);
      assert.doesNotMatch(text, /this\s+device/i);
      assert.match(text, /the Pi server|that machine/i);
      assert.doesNotMatch(text, /far|offline/i);
    }
  const [named] = variants("Build box");
  assertReady(named!);
  assert.equal(named.machine, "Build box");
});

test("nothing about any choice shows while a request is out or lost", () => {
  const form = { plans: [planDefault(base, "project")], project: "Secret" };
  for (const stage of ["creating", "unknown"] as const) {
    const screen = screenOf(stage, form);
    // Exactly these keys: no plan, name or path travels along.
    assert.deepEqual(Object.keys(screen).sort(), ["kind", "text"]);
    assert.doesNotMatch(JSON.stringify(screen), /Secret|\/work|server/);
  }
  assert.match(JSON.stringify(screenOf("unknown", form)), /may have been/);
  const shown = screenOf("form", form);
  assert.ok(shown.kind === "form");
  assert.equal(shown.form, form);
});

test("a refusal's reason shows only while its place does", () => {
  const plan = planDefault(base, "global");
  assertReady(plan);
  const refusal = { error: "/work isn't on Secret box.", key: planKey(plan) };
  assert.match(refusalText(refusal, plan), /\/work isn't on Secret box/);
  const denied = ok([{ ...device, access: "none" }]);
  for (const now of [
    // Access ended, the place moved on, or it is being read again.
    planDefault({ ...base, machines: denied }, "global"),
    planDefault({ ...base, may: ok(false) }, "global"),
    planDefault({ ...base, parent: { kind: "unavailable" } }, "global"),
    planDefault({ ...base, location: ok(folder("/other")) }, "global"),
    planDefault({ ...base, defaults: { kind: "loading" } }, "global"),
  ])
    assert.equal(refusalText(refusal, now), "Roam didn't create the session.");
  // After a refusal, a place that changed meanwhile needs its own press.
  const moved = planDefault(
    { ...base, location: ok(folder("/other")) },
    "global",
  );
  assert.equal(decide(refusal.key, moved), "changed");
});

test("a denied server's name shows in no title, plan or reason", () => {
  const at = (access: string): Facts => ({
    ...base,
    machines: ok([{ ...device, name: "Secret box", access }]),
  });
  for (const access of ["none", "", "USE", "future"]) {
    const facts = at(access);
    // The folder choice's title is made from this.
    assert.equal(serverOf(facts), "the Pi server", access);
    for (const plan of [
      planDefault(facts, "global"),
      planDefault(facts, "project"),
      planPicked(facts, undefined),
      planPicked(facts, { machine: "device", folder: "/x" }),
    ])
      // The whole plan, so nothing else on a blocked card can carry the name.
      assert.deepEqual(plan, {
        kind: "blocked",
        why: "You can't use the Pi server here.",
      });
  }
  // Read may see the name but still not create there.
  assert.equal(serverOf(at("read")), "Secret box");
  blocks(planDefault(at("read"), "global"), /can't use Secret box/);
  assert.equal(serverOf(at("use")), "Secret box");
  // Another machine's name never stands in for a denied server's.
  const other = { ...device, machine: "remote", name: "Remote" };
  assert.equal(serverOf({ ...base, machines: ok([other]) }), "the Pi server");
});

const remote: MachineFact = { ...device, machine: "remote", name: "Remote" };
const at = (machine: string) => ({ machine, folder: "/srv/shop" });

test("a folder on a chosen machine is sent with that machine", () => {
  const plan = planPicked(base, at("remote"), "remote");
  assertReady(plan);
  assert.deepEqual(plan.place, folder("/srv/shop", "remote"));
  assert.equal(plan.machine, "Remote · SSH host");
});

test("the server never stands in for a chosen machine", () => {
  const offline = { ...remote, status: "unavailable" };
  const lists: [MachineFact[], RegExp][] = [
    [[device], /can't use that machine/],
    [[device, { ...remote, access: "none" }], /can't use that machine/],
    [[device, { ...remote, access: "read" }], /can't use Remote/],
    [[device, { ...remote, agentsWork: false }], /Agents can't work/],
    [[device, offline], /can't reach Remote · SSH host.*last connection failed/],
  ];
  for (const [machines, why] of lists)
    blocks(
      planPicked({ ...base, machines: ok(machines) }, at("remote"), "remote"),
      why,
    );
  // Its folders may be opened, because only a new attempt finds it back.
  const machines = ok([device, offline]);
  assert.deepEqual(planPicked({ ...base, machines }, undefined, "remote"), {
    kind: "pick",
  });
});

test("a folder doesn't carry over to another machine", () => {
  assert.deepEqual(planPicked(base, at("remote")), { kind: "pick" });
  assert.deepEqual(planPicked(base, at("device"), "remote"), { kind: "pick" });
});

test("a machine whose type isn't known yet waits, the server doesn't", () => {
  const facts: Facts = { ...base, sources: { kind: "loading" } };
  assert.deepEqual(planPicked(facts, undefined, "remote"), { kind: "wait" });
  assertReady(planPicked(facts, at("device")));
});
