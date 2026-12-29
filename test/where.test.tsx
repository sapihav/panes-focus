// The machine and folder controls on Roam's page stand-ins (jsdom, no Pi).
import assert from "node:assert/strict";
import { it } from "node:test";
import { ChordError } from "@earendil-works/pi-roam/v1";
import { ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import { waitFor } from "@testing-library/dom";
import { WhereControls } from "../where.tsx";
import {
  agent,
  all,
  child,
  control,
  count,
  direct,
  find,
  machine,
  noErrors,
  open,
  other,
  pi,
  pick,
  relay,
  server,
  session,
  shop,
  shows,
  site,
  state,
  works,
} from "./world.tsx";

const nothing = () => {};
const draw = (at?: typeof session, conversation = ROOT_CONVERSATION) => (
  <WhereControls
    where={
      at === undefined
        ? { workspace: pi }
        : { workspace: at, session: at, conversation }
    }
    insert={nothing}
    focus={nothing}
  />
);
type World = Awaited<ReturnType<typeof open>>;
const list = () =>
  [...document.querySelectorAll<HTMLElement>("[data-panes-machine]")];
async function choose({ page }: World, id: string) {
  await page.user.click(control("machine")!);
  await waitFor(() => assert.equal(list().length, 3));
  await page.user.click(find(`[data-panes-machine="${id}"]`)!);
}
const alert = (pattern: RegExp) =>
  waitFor(() =>
    assert.match(find('[role="alert"]')?.textContent ?? "", pattern),
  );

/** No sheet, notice, folder browser or ID of a move is left. */
const gone = () =>
  waitFor(() =>
    assert.equal(
      count(
        '[data-panes-move], [data-test-folders], [data-test-sheet], [role="alert"]',
      ),
      0,
    ),
  );

it("names the machine and the folder apart and follows a move", async () => {
  const { page, location, asked } = await open();
  page.render(draw(session));
  await shows("machine", "Machine Workhorse");
  await shows("folder", "Folder ~/src/shop");
  assert.equal(control("folder")?.title, shop);
  location.set({ machine: server, folder: "/home/ann/scratch/01a2be97" });
  await shows("folder", "Folder Scratch folder");
  location.set({ machine: server, folder: "/home/ann/scratch/01a2be97/src/web" });
  await shows("folder", "Folder Scratch folder/src/web");
  location.set({ machine: direct, folder: site });
  await shows("machine", "Machine laptop · Direct machine");
  await shows("folder", `Folder ${site}`);
  location.set({ machine: relay, folder: site });
  await shows("machine", "Machine laptop · Relay machine");
  // Another machine is never asked for its home. That would connect to it.
  assert.deepEqual([...asked], [server]);
  noErrors(page);
});

it("lists machines only, the server first", async () => {
  const world = await open({ at: { machine: direct, folder: site } });
  world.page.render(draw(session));
  await shows("machine", "Machine laptop · Direct machine");
  await world.page.user.click(control("machine")!);
  await waitFor(() => assert.equal(list().length, 3));
  assert.deepEqual(
    list().map((row) => row.textContent),
    [
      "WorkhorseRuns Pi",
      "laptop · Direct machineCurrent",
      "laptop · Relay machine",
    ],
  );
  assert.equal(find("[data-panes-machine-list]")?.textContent?.includes("/"), false);
  assert.equal(count("[data-test-folders]"), 0);
  noErrors(world.page);
});

it("moves only once a folder is chosen on the machine", async () => {
  const world = await open({
    answers: ({ args }) => (args as { location: object }).location,
  });
  world.page.render(draw(session));
  await shows("machine", "Machine Workhorse");
  await choose(world, direct);
  await waitFor(() => assert.equal(count("[data-panes-move]"), 1));
  assert.deepEqual(world.moves(), []);
  await shows("machine", "Machine Workhorse");
  await pick(direct, site);
  await waitFor(() => assert.equal(count("[data-panes-move]"), 0));
  assert.deepEqual(world.moves(), [
    {
      conversation: ROOT_CONVERSATION,
      location: { machine: direct, folder: site },
    },
  ]);
  noErrors(world.page);
});

it("a subagent moves alone", async () => {
  const world = await open({
    answers: ({ args }) => (args as { location: object }).location,
  });
  world.page.render(draw(session, child));
  await shows("machine", "Machine Workhorse");
  await world.page.user.click(control("folder")!);
  await pick(server, "/srv/x");
  await waitFor(() =>
    assert.deepEqual(world.moves(), [
      { conversation: child, location: { machine: server, folder: "/srv/x" } },
    ]),
  );
  noErrors(world.page);
});

it("doesn't undo a move made elsewhere meanwhile", async () => {
  const world = await open({
    answers: ({ args }) => (args as { location: object }).location,
  });
  world.page.render(draw(session));
  await shows("machine", "Machine Workhorse");
  await choose(world, direct);
  await waitFor(() => assert.equal(count("[data-panes-move]"), 1));
  world.location.set({ machine: relay, folder: "/tmp/new" });
  await waitFor(() =>
    assert.match(
      find("[data-panes-move-from]")?.textContent ?? "",
      /\/tmp\/new on laptop · Relay machine/,
    ),
  );
  await pick(direct, site);
  await alert(/was moved while you were choosing/);
  assert.deepEqual(world.moves(), []);
  // Now it was shown, so choosing again is an answer to it.
  await pick(direct, site);
  await waitFor(() => assert.equal(world.moves().length, 1));
  noErrors(world.page);
});

it("a machine that wasn't reached stays named and is tried again itself", async () => {
  const world = await open({
    at: { machine: direct, folder: site },
    answers: () => {
      throw new Error("no route");
    },
  });
  world.machines.set(all({ status: "unavailable" }));
  world.page.render(draw(session));
  await shows("machine", "Machine laptop · Direct machinelast connection failed");
  assert.equal(find("[data-panes-where]")?.dataset.machineRole, "remote");
  await choose(world, direct);
  // The very same machine, not the server.
  await pick(direct, site);
  await alert(/isn't confirmed/);
  assert.deepEqual(world.moves(), [
    { conversation: ROOT_CONVERSATION, location: { machine: direct, folder: site } },
  ]);
  await shows("machine", "Machine laptop · Direct machinelast connection failed");
  assert.doesNotMatch(document.body.textContent ?? "", /offline|online/i);
});

it("choosing the current machine opens its folders, whatever its status", async () => {
  const world = await open({ at: { machine: direct, folder: site } });
  world.page.render(draw(session));
  await shows("machine", "Machine laptop · Direct machine");
  await choose(world, direct);
  await waitFor(() =>
    assert.equal(find("[data-test-folders]")?.dataset.testFolders, direct),
  );
  assert.deepEqual(world.moves(), []);
  noErrors(world.page);
});

it("without the right to move the keyboard still opens the whole path", async () => {
  const path = "/home/ann/clients/north/orchard/shop/web";
  const { page } = await open({
    ticks: ["read", "send"],
    at: { machine: server, folder: path },
  });
  page.render(draw(session));
  await shows("machine", "Machine Workhorse");
  await shows("folder", "Folder …/shop/web");
  assert.equal(count("[data-panes-where-path]"), 0);
  await page.user.tab();
  assert.equal(document.activeElement === control("folder"), true);
  await page.user.keyboard("{Enter}");
  await waitFor(() =>
    assert.equal(find("[data-panes-where-path]")?.textContent, path),
  );
  assert.match(find("[data-panes-where-details]")?.textContent ?? "", /Workhorse/);
  assert.equal(count("[data-panes-machine], [data-test-folders]"), 0);
  noErrors(page);
});

it("hides a machine you may no longer see and stops its open move", async () => {
  const world = await open();
  world.page.render(draw(session));
  await shows("machine", "Machine Workhorse");
  await choose(world, direct);
  await waitFor(() => assert.equal(count("[data-test-folders]"), 1));
  world.machines.set([machine(relay, "laptop")]);
  await state("hidden");
  await gone();
  assert.doesNotMatch(document.body.textContent ?? "", /Workhorse|shop/);
  assert.deepEqual(world.moves(), []);
  noErrors(world.page);
});

it("claims nothing while the page is offline or a session is switched", async () => {
  const { page, link } = await open();
  page.render(draw(session));
  await shows("machine", "Machine Workhorse");
  link("connecting" as never);
  await state("disconnected");
  assert.equal(control("machine") === null, true);
  link("connected");
  await shows("machine", "Machine Workhorse");
  const seen: string[] = [];
  const watch = new MutationObserver(() => {
    const now = find(`[data-session="${other}"]`);
    if (now) seen.push(now.textContent ?? "");
  });
  watch.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });
  page.render(draw(other));
  await shows("machine", "Machine laptop · Relay machine");
  watch.disconnect();
  assert.equal(seen.some((text) => text.includes("Workhorse")), false);
  page.render(draw());
  await waitFor(() => assert.equal(count("[data-panes-where]"), 0));
  noErrors(page);
});

const refusal = () => {
  throw new ChordError({
    code: "invalid",
    reason: "args",
    message: `No such folder: ${site}/secret`,
  });
};
const losses: [string, (world: World) => void, (world: World) => void][] = [
  [
    "Configure",
    ({ page }) => page.behavior.setTicks(agent, ["read", "send"]),
    ({ page }) => page.behavior.setTicks(agent, ["read", "send", "configure"]),
  ],
  [
    "the connection",
    ({ link }) => link("connecting" as never),
    ({ link }) => link("connected"),
  ],
  [
    "Use of the machine",
    ({ machines }) => machines.set(all({ access: "read" })),
    ({ machines }) => machines.set(all()),
  ],
];
for (const [what, lose, regain] of losses)
  it(`losing ${what} clears a refusal's words, the machine and its folders`, async () => {
    const world = await open({ answers: refusal });
    world.page.render(draw(session));
    await shows("machine", "Machine Workhorse");
    await choose(world, direct);
    await pick(direct, `${site}/secret`);
    await alert(/Nothing moved\..*secret/);
    // It was certain, so nothing keeps Send.
    assert.equal(find("[data-panes-where]")?.dataset.panesHold, undefined);
    assert.equal(count("[data-panes-move]"), 1);
    lose(world);
    await gone();
    assert.doesNotMatch(document.body.innerHTML, /secret|data-panes-move/);
    regain(world);
    await shows("machine", "Machine Workhorse");
    await waitFor(() => assert.equal(count("[data-panes-where] button"), 2));
    // It doesn't come back with the right either.
    assert.equal(count("[data-panes-move]"), 0);
    assert.doesNotMatch(document.body.innerHTML, /secret/);
  });

it("doesn't move a conversation Pi is working in", async () => {
  const at = { machine: server, folder: shop };
  const world = await open({
    rows: [works(at, "busy")],
    answers: ({ args }) => (args as { location: object }).location,
  });
  world.page.render(draw(session));
  await shows("machine", "Machine Workhorse");
  await choose(world, direct);
  await alert(/Pi is working here/);
  assert.equal(count("[data-panes-move]"), 0);
  world.infos.set([works(at)]);
  await gone();
  // A turn that starts while you choose stops it too.
  await choose(world, direct);
  await waitFor(() => assert.equal(count("[data-panes-move]"), 1));
  world.infos.set([works(at, "busy")]);
  await waitFor(async () => {
    await pick(direct, site);
    assert.match(find('[role="alert"]')?.textContent ?? "", /Pi is working/);
  });
  assert.deepEqual(world.moves(), []);
  noErrors(world.page);
});

const path = "/home/ann/clients/north/orchard/shop/web";
const readOnly: [string, Parameters<typeof machine>[2], "idle" | "busy"][] =
  [
    ["you may only see", { access: "read" }, "idle"],
    ["agents can't work on", { agentsWork: false }, "idle"],
    ["Pi is working on", {}, "busy"],
  ];
for (const [what, more, run] of readOnly)
  it(`Folder shows the whole path on a machine ${what}`, async () => {
    const at = { machine: server, folder: path };
    const world = await open({ at, rows: [works(at, run)] });
    const rows = all();
    world.machines.set([{ ...rows[0]!, ...more }, ...rows.slice(1)]);
    world.page.render(draw(session));
    await shows("folder", "Folder …/shop/web");
    // Both reads are there once the machine can be changed.
    await waitFor(() => assert.equal(count("button[data-panes-where-control]"), 2));
    control("folder")!.focus();
    await world.page.user.keyboard("{Enter}");
    await waitFor(() =>
      assert.equal(find("[data-panes-where-path]")?.textContent, path),
    );
    assert.equal(count('[data-panes-move], [data-test-folders], [role="alert"]'), 0);
    await world.page.user.click(control("folder")!);
    // Moving elsewhere is still offered, from where Pi isn't at work.
    await choose(world, direct);
    if (run === "busy") await alert(/Pi is working here/);
    else
      await waitFor(() =>
        assert.equal(find("[data-test-folders]")?.dataset.testFolders, direct),
      );
    noErrors(world.page);
  });

it("Folder changes the folder again once Pi is done", async () => {
  const at = { machine: server, folder: shop };
  const world = await open({ at, rows: [works(at, "busy")] });
  world.page.render(draw(session));
  await shows("folder", "Folder ~/src/shop");
  world.infos.set([works(at)]);
  await waitFor(async () => {
    await world.page.user.click(control("folder")!);
    assert.equal(find("[data-test-folders]")?.dataset.testFolders, server);
  });
  noErrors(world.page);
});
