// A made-up Pi for the page tests: two sessions and three machines, of which
// one computer is listed twice, once for each way to reach it.
import assert from "node:assert/strict";
import { afterEach } from "node:test";
import { inspect } from "node:util";
import {
  type AdmitSelf,
  allow,
  BACKGROUND_CONTEXT as context,
  type ConnectionState,
  contribute,
  defineFacet,
  obj,
  ordered,
  plugin,
  type Static,
  Translations,
} from "@earendil-works/pi-roam/v1";
import {
  Machine,
  MachineRow,
  Machines,
  ThisDevice,
} from "@earendil-works/pi-roam/v1/environments";
import { Files } from "@earendil-works/pi-roam/v1/files";
import {
  AgentKind,
  ConversationInfo,
  ConversationSetting,
  SessionWorkspace,
  SubagentRow,
} from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, ids, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import {
  type PageStandIns,
  type PageStandInsOptions,
  pageStandIns,
  type StandIn,
  standIn,
  standInRows,
  standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import {
  componentOf,
  ComputerIcon,
  PageConnection,
  PickerShell,
  SheetFrame,
  thingPage,
} from "@earendil-works/pi-roam/v1/web";
import { FolderPicker } from "@earendil-works/pi-roam/v1/web/files";
import { waitFor } from "@testing-library/dom";
import { cloneElement, type ComponentProps, useState } from "react";

type Row = Static<typeof MachineRow>;
type Place = { machine: string; folder: string } | null;

const tunnels = plugin("test.tunnels");
const tunnel = (name: string) =>
  tunnels.thing(name, {
    implements: Machine,
    version: 1,
    input: obj({}),
    ticks: {},
  });
const Relay = tunnel("relay");
const Direct = tunnel("direct");
const words = tunnels.messages({
  en: { relay: "Relay machine", direct: "Direct machine" },
});
/** Titles the two kinds as a machine plugin's page does. */
const titles = defineFacet((_, self) => {
  const look = { icon: ComputerIcon, views: [] };
  self.contribute(Translations, words.translations);
  thingPage(self, Relay, { ...look, title: words.message("relay") });
  thingPage(self, Direct, { ...look, title: words.message("direct") });
});

export const pi = ids.workspace("pi");
export const session = ids.session("s1");
export const other = ids.session("s2");
export const child = ids.conversation("7");
export const agent = ids.thing("agent1", AgentKind);
const otherAgent = ids.thing("agent2", AgentKind);
const id = (text: string) => ids.thing(text) as unknown as Row["machine"];
export const server = id("device-aaaaa");
export const relay = id("relay-bbbbb");
export const direct = id("direct-ccccc");
export const shop = "/home/ann/src/shop";
export const site = "/Users/ann/site";

export const machine = (
  id: Row["machine"],
  name: string,
  more: Partial<Row> = {},
): Row => ({
  machine: id,
  name,
  sortName: name.toLowerCase(),
  access: "use",
  agentsWork: true,
  status: "ready",
  ...more,
});
export const all = (more: Partial<Row> = {}) => [
  machine(server, "Workhorse"),
  machine(relay, "laptop"),
  machine(direct, "laptop", more),
];

type Shell = ComponentProps<typeof PickerShell>;
/** Roam's popover and sheet in short. Its own take most of a minute to build. */
function Shell({ trigger, data, children }: Shell) {
  const [on, setOn] = useState(false);
  return (
    <>
      {cloneElement(trigger, { onClick: () => setOn(!on) } as object)}
      {on && <div {...data}>{children(() => setOn(false))}</div>}
    </>
  );
}
/** Roam's sheet in short. */
function Sheet({ title, onClose, children }: ComponentProps<typeof SheetFrame>) {
  leave = onClose;
  return <section data-test-sheet={title}>{children}</section>;
}
let leave: (() => void) | undefined;
/** Closes the open sheet, as Escape and Back do. */
export const leaveSheet = () => leave?.();

const picks: ((folder: string) => void)[] = [];
/** Roam's folder picker in short. It says which machine it was given. */
function Folders({ machine, onPick }: ComponentProps<typeof FolderPicker>) {
  picks.push(onPick as (folder: string) => void);
  return <p data-test-folders={machine}>Folders</p>;
}

let page: PageStandIns | undefined;
async function close() {
  await page?.close(context);
  page = undefined;
  picks.length = 0;
}
afterEach(close);

type Seed = Readonly<{
  ticks?: readonly string[];
  picker?: boolean;
  at?: Place;
  /** The worker's rows. By default it reports nothing. */
  rows?: readonly ConversationInfo[];
  answers?: PageStandInsOptions["answers"];
  facets?: PageStandInsOptions["facets"];
  builtIns?: readonly string[];
  viewport?: PageStandInsOptions["viewport"];
  storage?: PageStandInsOptions["storage"];
}>;

export async function open(seed: Seed = {}) {
  const rows = <S extends object>(name: string, order: never, of: S[]) =>
    standInRows(name, order, of as never);
  const machines = standInRows(
    "machine-rows",
    ordered(MachineRow, { key: ["machine"], order: ["sortName", "machine"] }),
    all(),
  );
  const byConversation = {
    key: ["conversation"],
    order: ["conversation"],
  } as const;
  const settings = standInRows(
    "settings-rows",
    ordered(ConversationSetting, byConversation),
    [],
  );
  const infos = standInRows(
    "info-rows",
    ordered(ConversationInfo, byConversation),
    seed.rows ?? [],
  );
  const otherInfos = standInRows(
    "other-info-rows",
    ordered(ConversationInfo, byConversation),
    seed.rows ? [works({ machine: relay, folder: site })] : [],
  );
  const subagents = rows(
    "subagent-rows",
    ordered(SubagentRow, byConversation) as never,
    [],
  );
  const location = standInValue<Place>(
    seed.at === undefined ? { machine: server, folder: shop } : seed.at,
  );
  let link: ((state: ConnectionState) => void) | undefined;
  const connection = defineFacet((host) => {
    contribute(host, "aaa.link.state", (self) => {
      const state = self.writable<ConnectionState>("connected");
      link = (next) => state.set(next);
      self.contribute(PageConnection, state);
    });
  });
  const machineList: StandIn = {
    serve: (host) =>
      host.serve(
        Machines,
        (_params, _who, _admitted, self) => ({
          machines: machines.list(self, "machines").value,
        }),
        { admit: (_params, _who, self) => self.derive([], () => allow({})) },
      ),
  };
  /** The machines whose files were asked for. Asking connects to them. */
  const asked = new Set<string>();
  const refuse = async () => {
    throw new Error("the controls must not call Files");
  };
  const methods =
    "refresh folder makeFolder nearestFolder info search complete read download page upload attach entry";
  const files: StandIn = {
    serve: (host) =>
      host.serve(
        Files,
        ((params: { machine: string }, _w: never, _a: never, self: never) => {
          asked.add(params.machine);
          return {
            home: standInValue({
              kind: "found",
              home: "/home/ann",
              scratch: "/home/ann/scratch",
            }).watch(self),
            access: standInValue({ kind: "use" }).watch(self),
            ...Object.fromEntries(
              methods.split(" ").map((name) => [name, refuse]),
            ),
          };
        }) as never,
        {
          admit: (_p: unknown, _w: unknown, self: AdmitSelf) =>
            self.derive([], () => allow({ access: "use" })),
        } as never,
      ),
  };
  const machineThings = [
    { thing: server, kind: ThisDevice.name, name: "Workhorse" },
    { thing: relay, kind: Relay.name, name: "laptop" },
    { thing: direct, kind: Direct.name, name: "laptop" },
  ].map((each) => ({
    ...each,
    thing: each.thing as never,
    implements: Machine.name,
    ticks: ["read", "use"],
  }));
  const place = (at: typeof session, own: typeof agent, name: string) => ({
    workspace: at,
    kind: SessionWorkspace.name,
    name,
    things: [
      {
        thing: own,
        kind: AgentKind.name,
        name: "Agent",
        ticks: seed.ticks ?? ["read", "send", "configure"],
      },
      ...machineThings,
    ],
  });
  // Roam's own are there as well when a test asks for its plugins.
  const over = seed.builtIns ? ({ replaces: true } as const) : undefined;
  page = await pageStandIns(
    {
      tree: {
        workspace: pi,
        kind: ids.kind("pi.things.pi"),
        name: "Root",
        things: machineThings,
        makes: [SessionWorkspace.name],
        ticks: ["present", "make"],
        children: [place(session, agent, "One"), place(other, otherAgent, "Two")],
      } as never,
      kinds: [ThisDevice, Relay, Direct] as never,
      ...(seed.answers && { answers: seed.answers }),
      viewport: seed.viewport ?? DESKTOP,
      ...(seed.storage && { storage: seed.storage }),
      components: [
        componentOf(PickerShell, Shell, over),
        componentOf(SheetFrame, Sheet, over),
        ...(seed.picker === false ? [] : [componentOf(FolderPicker, Folders)]),
      ],
      serve: [
        machines,
        settings,
        infos,
        otherInfos,
        subagents,
        machineList,
        files,
        standIn(
          AgentKind,
          ({ self, thing, answer }) =>
            ({
              conversations: (thing === agent ? infos : otherInfos).list(
                self,
                "conversations",
              ).value,
              settings: settings.list(self, "settings").value,
              subagents: subagents.list(self, "subagents").value,
              archivedSubagents: subagents.list(self, "archivedSubagents").value,
              model: standInValue(null).watch(self),
              main: standInValue<string>(ROOT_CONVERSATION).watch(self),
              location:
                thing === agent
                  ? location.watch(self)
                  : standInValue({ machine: relay, folder: site }).watch(self),
              ...Object.fromEntries(
                "setModel moveLocation setCompaction setMain"
                  .split(" ")
                  .map((name) => [
                    name,
                    (args: never, ctx: never) =>
                      answer(name as never, args, ctx),
                  ]),
              ),
            }) as never,
        ),
      ],
      builtIns: seed.builtIns ?? [],
          facets: [
        // The first contribution by plugin name wins, so this sorts before Roam's.
        { name: "aaa.link", facet: connection },
        { name: "test.tunnels", facet: titles },
        ...(seed.facets ?? []),
      ],
    },
    context,
  );
  return {
    page,
    close,
    infos,
    machines,
    settings,
    location,
    asked,
    link: (state: ConnectionState) => link?.(state),
    moves: () =>
      page!.log.calls
        .filter((call) => call.method === "moveLocation")
        .map((call) => call.args),
  };
}

/** Picks in the folder picker that is open now, which must be `machine`'s. */
export async function pick(machine: string, folder: string) {
  await waitFor(() =>
    assert.equal(find("[data-test-folders]")?.dataset.testFolders, machine),
  );
  picks.at(-1)!(folder);
}

/** What the worker says of a conversation. */
export const works = (
  at: Place,
  run: "idle" | "busy" = "idle",
  conversation: string = ROOT_CONVERSATION,
) =>
  ({
    conversation,
    name: "Main",
    model: null,
    location: at,
    run: { kind: run },
    lastActivityAt: 0,
  }) as unknown as ConversationInfo;

/** Answers for `moveLocation` that arrive when the test says so. */
export function heldMoves() {
  const waiting: {
    args: { location: NonNullable<Place> };
    done: (at?: Place) => void;
    fail: (error: Error) => void;
  }[] = [];
  const answers = ({ method, args }: { method: string; args: unknown }) =>
    method !== "moveLocation"
      ? undefined
      : new Promise((resolve, reject) => {
          const asked = args as { location: NonNullable<Place> };
          waiting.push({
            args: asked,
            done: (at) => resolve(at === undefined ? asked.location : at),
            fail: reject,
          });
        });
  return { waiting, answers: answers as PageStandInsOptions["answers"] };
}

// Never pass an element, a page or a host to assert.equal and its kind. When
// they fail they print the whole page through React's fibers, which takes
// gigabytes. Compare text, counts or `=== null`.
export const noErrors = (page: PageStandIns) =>
  assert.equal(
    page.errors.map((error) => inspect(error, { depth: 3 })).join("\n"),
    "",
  );
export const find = (selector: string) =>
  document.querySelector<HTMLElement>(selector);
export const count = (selector: string) =>
  document.querySelectorAll(selector).length;
export const control = (name: "machine" | "folder") =>
  find(`[data-panes-where-control="${name}"]`);
export const shows = (
  name: "machine" | "folder",
  text: string,
  options?: { timeout: number },
) =>
  waitFor(
    () => assert.equal(control(name)?.textContent?.trim(), text),
    options,
  );
export const state = (wanted: string) =>
  waitFor(() =>
    assert.equal(find("[data-panes-where]")?.dataset.panesWhere, wanted),
  );
