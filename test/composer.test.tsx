// The plugin's facet in Roam's own composer. Slow: it builds Roam plugins.
import assert from "node:assert/strict";
import { before, beforeEach, it } from "node:test";
import { ChordError } from "@earendil-works/pi-roam/v1";
import { PHONE, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import {
  Composer,
  ComposerFooterView,
  type ComposerFooterViewProps,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useComponent } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import type { ReactNode } from "react";
import { FocusComposer } from "../composer.tsx";
import web from "../web.tsx";
import {
  control,
  count,
  direct,
  find,
  heldMoves,
  leaveSheet,
  machine,
  noErrors,
  open,
  other,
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

const builtIns = ["things", "transcript", "mentions", "preferences"];
const facets = [{ name: "panes.focus", facet: web }];
const QUICK = { timeout: 45_000 };
/** Builds Roam's plugins once, whichever cases run. */
before(async () => {
  const { page, close } = await open({ builtIns, facets });
  page.render(composer);
  await shows("machine", "Machine Workhorse", { timeout: 250_000 });
  await close();
}, { timeout: 280_000 });

const Row = ({ pickers, location }: ComposerFooterViewProps) => (
  <>
    {pickers}
    {location}
  </>
);
/** Roam's footer row with stand-ins for the picker and the computer icon. */
function Footer() {
  const View = useComponent(ComposerFooterView)!;
  return (
    <View
      BuiltIn={Row}
      pickers={<b data-test-model="">Model</b>}
      location={<b data-test-icon="">Icon</b>}
      figures={null}
    />
  );
}
type Sent = { readonly from: string; readonly text: string };
let sent: Sent[] = [];
let stopped = 0;
beforeEach(() => {
  sent = [];
  stopped = 0;
});
/** Roam's composer with a send that takes what it is given, as a session's. */
const composerOf = (at: typeof session, busy = false) => (
  <Composer
    key={at}
    draft={at}
    where={{ workspace: at, session: at, conversation: ROOT_CONVERSATION }}
    send={async (parts) => {
      sent.push({ from: at, text: JSON.stringify(parts) });
    }}
    {...(busy && {
      stop: async () => {
        stopped += 1;
      },
    })}
    footer={<Footer />}
  />
);
const composer = composerOf(session);
const wrapped = (node: ReactNode) => <FocusComposer>{node}</FocusComposer>;

it("replaces Roam's icon by the two controls in any session", QUICK, async () => {
  const { page } = await open({ builtIns, facets });
  page.render(composer);
  await shows("machine", "Machine Workhorse");
  await waitFor(() => assert.equal(count("[data-test-icon]"), 0));
  assert.equal(count("[data-composer-footer] [data-panes-where-control]"), 2);
  // Outside Focus the model stays where Roam has it.
  assert.equal(count("[data-composer-footer] [data-test-model]"), 1);
  assert.equal(count("[data-composer-field] [data-test-model]"), 0);
  noErrors(page);
});

it("keeps the icon when the controls can't do its job", QUICK, async () => {
  const { page } = await open({ builtIns, facets, picker: false });
  page.render(composer);
  await shows("machine", "Machine Workhorse");
  assert.equal(count("[data-test-icon]"), 1);
  noErrors(page);
});

it("stands in for the icon while the machine is hidden", QUICK, async () => {
  const { page, machines } = await open({ builtIns, facets });
  page.render(composer);
  await shows("machine", "Machine Workhorse");
  machines.set([machine(relay, "laptop")]);
  await state("hidden");
  assert.equal(count("[data-test-icon]"), 0);
  noErrors(page);
});

it("puts the model beside Send in Focus and once only", QUICK, async () => {
  const { page } = await open({ builtIns, facets });
  page.render(wrapped(composer));
  await shows("machine", "Machine Workhorse");
  await waitFor(() =>
    assert.equal(count("[data-composer-field] [data-test-model]"), 1),
  );
  assert.equal(count("[data-test-model]"), 1);
  // The structure composer.module.css needs. Without it the round layout is off.
  const [text, value, buttons, ...more] = find("[data-composer-field]")!
    .children;
  assert.equal(text?.querySelectorAll("[data-message]").length, 1);
  assert.equal(value?.querySelectorAll("button, [data-message]").length, 0);
  assert.equal(buttons?.querySelectorAll("[data-composer-send]").length, 1);
  assert.equal(buttons?.querySelectorAll("[data-panes-model]").length, 1);
  assert.equal(more.length, 0);
  noErrors(page);
});

it("leaves the model below the field on a phone", QUICK, async () => {
  const { page } = await open({ builtIns, facets, viewport: PHONE });
  page.render(wrapped(composer));
  await shows("machine", "Machine Workhorse");
  assert.equal(count("[data-composer-footer] [data-test-model]"), 1);
  assert.equal(count("[data-panes-model]"), 0);
  noErrors(page);
});

const here = { machine: server, folder: shop };
const there = { machine: direct, folder: site };
type World = Awaited<ReturnType<typeof open>>;
const field = () => find("[data-message]")!;
const hold = () => find("[data-panes-where]")?.dataset.panesHold;
const holds = (phase: string | undefined) =>
  waitFor(() => assert.equal(hold(), phase));
const nothingSent = () => assert.equal(sent.length, 0);
const isSent = (count: number) =>
  waitFor(() => assert.equal(sent.length, count));
async function write({ page }: World, text: string) {
  await page.user.click(field());
  await page.user.keyboard(text);
  await waitFor(() => assert.match(field().textContent ?? "", new RegExp(text)));
}
/** Every way to send: Enter, Roam's other send keys, a click, Send's menu. */
async function trySending({ page }: World) {
  // A browser stops at these already. jsdom doesn't, so the presses go through
  // to what stops them as well.
  for (const part of [field(), find("[data-composer-send]")!]) {
    assert.equal(part.inert, true);
    assert.equal(part.ariaDisabled ?? part.getAttribute("aria-disabled"), "true");
  }
  field().focus();
  await page.user.keyboard("{Enter}");
  await page.user.keyboard("{Alt>}{Enter}{/Alt}");
  await page.user.keyboard("{Control>}{Enter}{/Control}");
  const send = find("[data-composer-send]")!;
  await page.user.click(send);
  send.focus();
  await page.user.keyboard("{Enter}");
  await page.user.pointer({ keys: "[MouseRight]", target: send });
  await new Promise((done) => setTimeout(done, 50));
  assert.equal(count("[data-composer-send-as]"), 0);
}
/** Starts a move to the other machine and leaves its sheet, as Escape does. */
async function moveAndLeave({ page }: World) {
  await page.user.click(control("machine")!);
  await waitFor(() => assert.equal(count("[data-panes-machine]"), 3));
  await page.user.click(find(`[data-panes-machine="${direct}"]`)!);
  await pick(direct, site);
  await holds("moving");
  leaveSheet();
  await waitFor(() => assert.equal(count("[data-panes-move]"), 0));
}

for (const [app, around] of [
  ["Coding", (node: ReactNode) => node],
  ["Focus", wrapped],
] as const)
  it(`${app}: nothing is sent until Pi works in the new place`, QUICK, async () => {
    const { waiting, answers } = heldMoves();
    const world = await open({ builtIns, facets, answers, rows: [works(here)] });
    world.page.render(around(composer));
    await shows("machine", "Machine Workhorse");
    await write(world, "pears");
    await moveAndLeave(world);
    await trySending(world);
    nothingSent();
    assert.match(field().textContent ?? "", /pears/);
    // Written on the server. The worker still has the old place.
    world.location.set(there);
    waiting[0]!.done();
    await holds("settling");
    await shows("machine", "Machine laptop · Direct machine");
    await trySending(world);
    nothingSent();
    world.infos.set([works(there)]);
    await holds(undefined);
    assert.equal(field().inert, false);
    assert.equal(count("[data-panes-held], [data-composer] [aria-disabled=true]"), 0);
    assert.match(field().textContent ?? "", /pears/);
    field().focus();
    await world.page.user.keyboard("{Enter}");
    await isSent(1);
    assert.match(sent[0]!.text, /pears/);
    noErrors(world.page);
  });

it("a click sends once the move is confirmed or refused", QUICK, async () => {
  const { waiting, answers } = heldMoves();
  const world = await open({ builtIns, facets, answers, rows: [works(here)] });
  world.page.render(composer);
  await shows("machine", "Machine Workhorse");
  await write(world, "plums");
  await moveAndLeave(world);
  await trySending(world);
  nothingSent();
  waiting[0]!.fail(new ChordError({
    code: "invalid",
    reason: "args",
    message: "No folder",
  }));
  await holds(undefined);
  await shows("machine", "Machine Workhorse");
  await world.page.user.click(find("[data-composer-send]")!);
  await isSent(1);
  assert.match(sent[0]!.text, /plums/);
});

it("a lost answer blocks until the person allows sending", QUICK, async () => {
  const { waiting, answers } = heldMoves();
  const world = await open({ builtIns, facets, answers, rows: [works(here)] });
  world.page.render(composer);
  await shows("machine", "Machine Workhorse");
  await write(world, "figs");
  await moveAndLeave(world);
  waiting[0]!.fail(new Error("gone"));
  await holds("unsure");
  await trySending(world);
  nothingSent();
  await world.page.user.click(find("[data-panes-release]")!);
  await holds(undefined);
  await world.page.user.click(find("[data-composer-send]")!);
  await isSent(1);
});

it("the block stays with its session, also when you leave it", QUICK, async () => {
  const { waiting, answers } = heldMoves();
  const world = await open({ builtIns, facets, answers, rows: [works(here)] });
  world.page.render(composer);
  await shows("machine", "Machine Workhorse");
  await write(world, "kiwis");
  await moveAndLeave(world);
  world.page.render(composerOf(other));
  await shows("machine", "Machine laptop · Relay machine");
  assert.equal(hold(), undefined);
  await write(world, "limes");
  await world.page.user.keyboard("{Enter}");
  await isSent(1);
  assert.equal(sent[0]!.from, other);
  // The first session is still moving, and its draft is still there.
  world.page.render(composer);
  await holds("moving");
  await waitFor(() => assert.match(field().textContent ?? "", /kiwis/));
  await trySending(world);
  assert.equal(sent.length, 1);
  // The answer arrives while the other one is open.
  world.page.render(composerOf(other));
  await shows("machine", "Machine laptop · Relay machine");
  world.location.set(there);
  world.infos.set([works(there)]);
  waiting[0]!.done();
  world.page.render(composer);
  await shows("machine", "Machine laptop · Direct machine");
  await holds(undefined);
  await world.page.user.click(field());
  await world.page.user.keyboard("{Enter}");
  await isSent(2);
  assert.match(sent[1]!.text, /kiwis/);
  noErrors(world.page);
});

it("a move from elsewhere blocks until the worker has it", QUICK, async () => {
  const world = await open({ builtIns, facets, rows: [works(here)] });
  world.page.render(composer);
  await shows("machine", "Machine Workhorse");
  await write(world, "dates");
  world.location.set(there);
  await holds("settling");
  await trySending(world);
  nothingSent();
  world.infos.set([works(there)]);
  await holds(undefined);
  await world.page.user.click(find("[data-composer-send]")!);
  await isSent(1);
  noErrors(world.page);
});

it("Stop works while a move is pending", QUICK, async () => {
  const { waiting, answers } = heldMoves();
  const world = await open({ builtIns, facets, answers, rows: [works(here)] });
  world.page.render(composer);
  await shows("machine", "Machine Workhorse");
  await moveAndLeave(world);
  // A turn begins from another tab.
  world.page.render(composerOf(session, true));
  await waitFor(() => assert.equal(count("[data-composer-stop]"), 1));
  assert.equal(hold(), "moving");
  assert.equal(find("[data-composer-stop]")!.closest("[inert]") === null, true);
  await world.page.user.click(find("[data-composer-stop]")!);
  await waitFor(() => assert.equal(stopped, 1));
  // Send comes back as a new button, and that one waits as well.
  world.page.render(composer);
  await waitFor(() =>
    assert.equal(find("[data-composer-send]")?.inert, true),
  );
  waiting[0]!.done();
});

it("a worker that says nothing leaves a way out in time", { timeout: 40_000 }, async () => {
  const { waiting, answers } = heldMoves();
  const world = await open({ builtIns, facets, answers });
  world.page.render(composer);
  await shows("machine", "Machine Workhorse");
  await write(world, "nuts");
  await moveAndLeave(world);
  world.location.set(there);
  waiting[0]!.done();
  await holds("settling");
  await trySending(world);
  await waitFor(() => assert.equal(count("[data-panes-release]"), 1), {
    timeout: 12_000,
  });
  nothingSent();
  await world.page.user.click(find("[data-panes-release]")!);
  await holds("accepted");
  await world.page.user.click(find("[data-composer-send]")!);
  await isSent(1);
});

const items = () =>
  [...document.querySelectorAll<HTMLElement>("[data-composer-send-as]")];
async function openMenu({ page }: World, send: Element) {
  await page.user.pointer({ keys: "[MouseRight]", target: send });
  await waitFor(() => assert.equal(items().length, 2));
}

it("Send's open menu sends nothing during a move seen from elsewhere", QUICK, async () => {
  const world = await open({ builtIns, facets, rows: [works(here)] });
  world.page.render(composer);
  await shows("machine", "Machine Workhorse");
  await write(world, "melons");
  await openMenu(world, find("[data-composer-send]")!);
  world.location.set(there);
  await holds("settling");
  const menu = find("[data-composer-send-menu]")!;
  await waitFor(() => assert.equal(menu.inert, true));
  // Roam draws it outside the composer.
  assert.equal(menu.closest("[data-composer]") === null, true);
  for (const item of items()) {
    await world.page.user.click(item);
    await world.page.user.pointer({ keys: "[MouseRight]", target: item });
    for (const keys of ["{Enter}", " "]) {
      item.focus();
      await world.page.user.keyboard(keys);
    }
    item.click();
  }
  nothingSent();
  assert.equal(items().length, 2);
  // Once Pi is there, the same menu works.
  world.infos.set([works(there)]);
  await holds(undefined);
  assert.equal(menu.inert, false);
  assert.equal(menu.getAttribute("aria-disabled"), null);
  await world.page.user.click(items()[1]!);
  await isSent(1);
  assert.match(sent[0]!.text, /melons/);
  noErrors(world.page);
});

it("Escape closes a menu that waits, and other composers keep theirs", QUICK, async () => {
  const world = await open({ builtIns, facets, rows: [works(here)] });
  const both = (
    <>
      {composer}
      {composerOf(other)}
    </>
  );
  world.page.render(both);
  const fields = () => [
    ...document.querySelectorAll<HTMLElement>("[data-message]"),
  ];
  const sends = () => [
    ...document.querySelectorAll<HTMLElement>("[data-composer-send]"),
  ];
  await waitFor(() => assert.equal(count("[data-panes-where=target]"), 2));
  for (const [at, text] of ["mine", "theirs"].entries()) {
    await world.page.user.click(fields()[at]!);
    await world.page.user.keyboard(text);
    await waitFor(() => assert.equal(fields()[at]!.textContent, text));
  }
  await openMenu(world, sends()[0]!);
  world.location.set(there);
  await holds("settling");
  await world.page.user.keyboard("{Escape}");
  await waitFor(() => assert.equal(items().length, 0));
  assert.equal(count("[data-panes-held]"), 1);
  // The other session isn't moving, so its menu isn't either's business.
  await openMenu(world, sends()[1]!);
  assert.equal(!!find("[data-composer-send-menu]")!.inert, false);
  await world.page.user.click(items()[0]!);
  await isSent(1);
  assert.equal(sent[0]!.from, other);
  noErrors(world.page);
});

/** Everything this browser keeps, but the drafts, which hold what was typed. */
const kept = () =>
  Object.entries({ ...localStorage })
    .filter(([key]) => key.includes("panes.focus"))
    .map((entry) => entry.join(" "))
    .join("\n");
const secret = new RegExp([direct, server, "Users", "home", "shop"].join("|"));

it("a reload keeps the block, and storage no machine or folder", QUICK, async () => {
  const { waiting, answers } = heldMoves();
  const seed = { builtIns, facets, rows: [works(here)] };
  const world = await open({ ...seed, answers });
  world.page.render(composer);
  await shows("machine", "Machine Workhorse");
  await write(world, "guavas");
  await moveAndLeave(world);
  assert.match(kept(), /moving/);
  assert.doesNotMatch(kept(), secret);
  world.location.set(there);
  waiting[0]!.done();
  await holds("settling");
  assert.match(kept(), /settling/);
  assert.doesNotMatch(kept(), secret);
  // Another page on the same browser storage, as after a reload.
  const storage = { ...localStorage } as Record<string, string>;
  await world.close();
  const again = await open({ ...seed, at: there, storage });
  again.page.render(composer);
  await shows("machine", "Machine laptop · Direct machine");
  await holds("settling");
  await waitFor(() => assert.match(field().textContent ?? "", /guavas/));
  await trySending(again);
  nothingSent();
  again.infos.set([works(there)]);
  await holds(undefined);
  await waitFor(() => assert.doesNotMatch(kept(), /settling/));
  noErrors(again.page);
});

it("losing sight of the machine leaves nothing of it in storage", QUICK, async () => {
  const world = await open({ builtIns, facets, rows: [works(here)] });
  // Moved elsewhere to a machine you were never let in on.
  world.machines.set([machine(server, "Workhorse")]);
  world.page.render(composer);
  await shows("machine", "Machine Workhorse");
  world.location.set(there);
  await state("hidden");
  await holds("settling");
  assert.match(kept(), /settling/);
  assert.doesNotMatch(kept(), secret);
  assert.doesNotMatch(document.body.textContent ?? "", /laptop|Users/);
  noErrors(world.page);
});

/** What a browser does with the focus of an element that is gone or inert. */
const loseFocus = () => (document.activeElement as HTMLElement | null)?.blur();
async function settleMove({ location, infos }: World, done: () => void) {
  location.set(there);
  done();
  await holds("settling");
  infos.set([works(there)]);
  await holds(undefined);
}
const pause = () => new Promise((done) => setTimeout(done, 1200));

for (const [where, lose] of [
  ["the page", loseFocus],
  ["Coding's main area", () => find("main")!.focus()],
] as const)
  it(`the caret comes back from ${where} after a move`, QUICK, async () => {
    const { waiting, answers } = heldMoves();
    const world = await open({ builtIns, facets, answers, rows: [works(here)] });
    world.page.render(<main tabIndex={-1}>{composer}</main>);
    await shows("machine", "Machine Workhorse");
    await write(world, "limes");
    await moveAndLeave(world);
    lose();
    await settleMove(world, waiting[0]!.done);
    await waitFor(() =>
      assert.equal(field().contains(document.activeElement), true),
    );
    await world.page.user.keyboard("{Enter}");
    await isSent(1);
    noErrors(world.page);
  });

it("the caret stays away from a person who went elsewhere", QUICK, async () => {
  const beside = (
    <>
      <button type="button" id="beside">
        Beside
      </button>
      <p id="words">Words</p>
      {composer}
    </>
  );
  for (const [leave, stays] of [
    [
      async ({ page }: World) => {
        loseFocus();
        await page.user.tab();
        assert.equal(document.activeElement?.id, "beside");
      },
      "beside",
    ],
    // To read or select something, which has no focus of its own.
    [({ page }: World) => page.user.click(find("#words")!), ""],
  ] as const) {
    const { waiting, answers } = heldMoves();
    const world = await open({ builtIns, facets, answers, rows: [works(here)] });
    world.page.render(beside);
    await shows("machine", "Machine Workhorse");
    await moveAndLeave(world);
    await leave(world);
    await settleMove(world, waiting[0]!.done);
    await pause();
    assert.equal(document.activeElement?.id, stays);
    noErrors(world.page);
    await world.close();
  }
});

it("a move from elsewhere takes no focus and gives none", QUICK, async () => {
  const world = await open({ builtIns, facets, rows: [works(here)] });
  world.page.render(composer);
  await shows("machine", "Machine Workhorse");
  loseFocus();
  await settleMove(world, () => {});
  await pause();
  assert.equal(document.activeElement === document.body, true);
  noErrors(world.page);
});

for (const [then, returns] of [
  ["stays", true],
  ["clicks elsewhere", false],
] as const)
  it(`a move from elsewhere, and the person ${then}`, QUICK, async () => {
    const world = await open({ builtIns, facets, rows: [works(here)] });
    world.page.render(
      <>
        <p id="words">Words</p>
        {composer}
      </>,
    );
    await shows("machine", "Machine Workhorse");
    await write(world, "plums");
    world.location.set(there);
    await holds("settling");
    // A browser takes the focus from what becomes inert. The stand-in doesn't.
    loseFocus();
    if (!returns) await world.page.user.click(find("#words")!);
    world.infos.set([works(there)]);
    await holds(undefined);
    await pause();
    assert.equal(field().contains(document.activeElement), returns);
    noErrors(world.page);
  });
