// The New session dialog's machine and folder on Roam's page stand-ins.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT } from "@earendil-works/pi-roam/v1";
import { waitFor } from "@testing-library/dom";
import { NewSession, type Outcome } from "../new-session.tsx";
import {
  all,
  count,
  direct,
  find,
  machine,
  noErrors,
  open,
  pi,
  pick,
  relay,
  server,
  site,
} from "./world.tsx";

type World = Awaited<ReturnType<typeof open>>;
async function start(seed: Parameters<typeof open>[0] = {}) {
  const made: unknown[] = [];
  const world = await open({
    ...seed,
    answers: ({ method, args }) => {
      if (method === "makeWorkspace") made.push(args);
      return undefined;
    },
  });
  const create = async (make: (context: never) => Promise<unknown>) => {
    await make(BACKGROUND_CONTEXT as never).catch(() => {});
    return { kind: "refused", error: "no" } as Outcome;
  };
  world.page.render(
    <NewSession
      global={pi}
      project={undefined}
      offline={false}
      create={create as never}
      onClose={() => {}}
    />,
  );
  await waitFor(() =>
    assert.equal(count('[data-panes-start-choice="folder"]'), 1),
  );
  await world.page.user.click(find('[data-panes-start-choice="folder"] input')!);
  await waitFor(() => assert.equal(count("[data-panes-start-machines] input"), 3));
  return { ...world, made };
}
const machines = () =>
  [
    ...document.querySelectorAll<HTMLInputElement>(
      "[data-panes-start-machines] input",
    ),
  ].map((input) => ({
    machine: input.value,
    text: input.closest("label")?.textContent,
    checked: input.checked,
    disabled: input.disabled,
  }));
const choose = ({ page }: World, id: string) =>
  page.user.click(find(`[data-panes-start-machines] input[value="${id}"]`)!);
const state = () => find("[data-panes-start]")?.dataset.panesStart;
const folders = async ({ page }: World) => {
  await waitFor(() => assert.equal(state(), "pick"));
  await page.user.click(find("[data-panes-start-confirm]")!);
};

it("asks for a machine by name, then for its folder", async () => {
  const world = await start();
  assert.deepEqual(
    machines().map(({ text, checked }) => [text, checked]),
    [
      ["WorkhorseRuns Pi", true],
      ["laptop · Direct machine", false],
      ["laptop · Relay machine", false],
    ],
  );
  await choose(world, direct);
  await waitFor(() => assert.equal(machines()[1]?.checked, true));
  assert.equal(count("[data-panes-start-pick]"), 0);
  assert.equal(count("[data-test-folders]"), 0);
  await folders(world);
  await pick(direct, site);
  await waitFor(() => assert.equal(state(), "ready"));
  const place = find("[data-panes-start-folder]")!;
  assert.equal(place.dataset.panesStartMachine, direct);
  assert.equal(place.dataset.panesStartFolder, site);
  assert.match(place.textContent ?? "", /on laptop · Direct machine/);
  await world.page.user.click(find("[data-panes-start-confirm]")!);
  await waitFor(() => assert.equal(world.made.length, 1));
  assert.deepEqual((world.made[0] as { input: { location: unknown } }).input.location, {
    kind: "folder",
    location: { machine: direct, folder: site },
  });
});

it("drops the folder with its machine", async () => {
  const world = await start();
  await choose(world, direct);
  await folders(world);
  await pick(direct, site);
  await waitFor(() => assert.equal(state(), "ready"));
  await choose(world, relay);
  await waitFor(() => assert.equal(state(), "pick"));
  assert.equal(count("[data-panes-start-folder]"), 0);
  assert.equal(document.body.textContent?.includes(site), false);
  noErrors(world.page);
});

it("doesn't bring a folder back with its machine", async () => {
  const world = await start();
  await choose(world, direct);
  await folders(world);
  await pick(direct, site);
  await waitFor(() => assert.equal(state(), "ready"));
  await choose(world, relay);
  await waitFor(() => assert.equal(state(), "pick"));
  await choose(world, direct);
  await waitFor(() => assert.equal(machines()[1]?.checked, true));
  assert.equal(state(), "pick");
  assert.equal(document.body.textContent?.includes(site), false);
  noErrors(world.page);
});

it("hides a picked folder once you may only see its machine", async () => {
  const world = await start();
  await choose(world, direct);
  await folders(world);
  await pick(direct, site);
  await waitFor(() => assert.equal(state(), "ready"));
  world.machines.set(all({ access: "read" }));
  await waitFor(() => assert.equal(state(), "blocked"));
  assert.equal(document.body.innerHTML.includes(site), false);
  assert.equal(count("[data-panes-start-pick]"), 0);
  world.machines.set(all());
  await waitFor(() => assert.equal(state(), "pick"));
  assert.equal(document.body.innerHTML.includes(site), false);
  assert.deepEqual(world.made, []);
  noErrors(world.page);
});

it("a machine that failed or is gone stops the start and never becomes the server", async () => {
  const world = await start();
  await choose(world, direct);
  await folders(world);
  await pick(direct, site);
  await waitFor(() => assert.equal(state(), "ready"));
  world.machines.set(all({ status: "unavailable" }));
  await waitFor(() => assert.equal(state(), "blocked"));
  assert.equal(machines().find((each) => each.checked)?.machine, direct);
  world.machines.set([machine(server, "Workhorse")]);
  await waitFor(() => assert.equal(machines().length, 1));
  assert.equal(machines()[0]?.checked, false);
  assert.equal(state(), "blocked");
  assert.equal(
    (find("[data-panes-start-confirm]") as HTMLButtonElement).disabled,
    true,
  );
  assert.equal(document.body.textContent?.includes(site), false);
  assert.deepEqual(world.made, []);
  noErrors(world.page);
});
