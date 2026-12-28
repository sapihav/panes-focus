import {
  type FormEvent,
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  type Context,
  idOf,
  mayMake,
  type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import {
  SessionDefaultsKind,
  SessionWorkspace,
} from "@earendil-works/pi-roam/v1/sessions";
import {
  SheetFrame,
  useComponent,
  useManagedThings,
  useNames,
  useSheet,
  useThing,
  useWatch,
  useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { FolderPicker } from "@earendil-works/pi-roam/v1/web/files";
import {
  type Choice as MachineChoice,
  choicesOf,
  textOf,
} from "./machines.ts";
import {
  decide,
  type Facts,
  mayUse,
  nearestDefault,
  type Picked,
  type Plan,
  planDefault,
  planKey,
  planPicked,
  type ReadyPlan,
  type Refusal,
  refusalText,
  screenOf,
  sessionInput,
} from "./start.ts";
import { Button } from "./ui.tsx";
import { read, useMachineFacts } from "./use-machines.ts";
import { LabelText, noteOf } from "./where.tsx";
import s from "./new-session.module.css";

type Made = { readonly workspace: WorkspaceId };
export type Outcome =
  | { readonly kind: "made" }
  | { readonly kind: "refused"; readonly error: string }
  | { readonly kind: "unknown" };

type Choice = "global" | "project" | "folder";

type Ready<H> = Extract<H, { readonly kind: "ready" }>;

/** What Roam says now about starting a session in `workspace`. */
function useParent(workspace: WorkspaceId) {
  const hold = useWorkspace(workspace, ["info"]);
  const names = useNames();
  const can = hold.kind === "ready" ? hold.held.can : undefined;
  const makes = useWatch(can?.present?.makes);
  // Also lists defaults you manage but can't read, so they aren't taken for none.
  const defaults = useManagedThings(workspace, { kind: SessionDefaultsKind });
  const nearest =
    defaults.kind === "ready" ? nearestDefault(defaults.rows) : undefined;
  const value = useThing(
    SessionDefaultsKind,
    workspace,
    // Never the value of a default from above.
    nearest?.letIn && nearest.from === null
      ? idOf(SessionDefaultsKind, nearest)
      : undefined,
    ["defaults"],
  );
  const { server, machines, sources } = useMachineFacts(workspace);
  const facts: Facts = {
    parent: read(hold, ({ held }: Ready<typeof hold>) => {
      const { workspace, kind, name } = held.data.info;
      // The root's stored name isn't "Global", so ask Roam what to call it.
      return { workspace, name: names.place(kind, name) };
    }),
    may:
      hold.kind !== "ready"
        ? hold
        : !can?.make || !can.present
          ? { kind: "ready", value: false }
          : makes === undefined
            ? { kind: "loading" }
            : { kind: "ready", value: mayMake(makes, SessionWorkspace) },
    device: server,
    machines,
    sources,
    defaults: read(defaults, ({ rows }: Ready<typeof defaults>) => rows),
    location: read(
      value,
      ({ held }: Ready<typeof value>) => held.data.defaults.location,
    ),
  };
  return { facts, make: can?.make };
}

/**
 * Shows where a new session starts and creates it there once confirmed. The
 * choice lives here only, so each tab has its own and closing drops it.
 */
export function NewSession({
  global,
  project,
  offline,
  create,
  onClose,
}: {
  /** Global's real ID. */
  global: WorkspaceId;
  /** The open conversation's parent, when that isn't Global. */
  project: WorkspaceId | undefined;
  offline: boolean;
  create: (make: (context: Context) => Promise<Made>) => Promise<Outcome>;
  onClose: () => void;
}) {
  const root = useParent(global);
  // Hooks can't be skipped. Without a project this shares Global's holds.
  const above = useParent(project ?? global);
  const Picker = useComponent(FolderPicker);
  const sheet = useSheet();
  const [choice, setChoice] = useState<Choice>("global");
  const [chosen, setPicked] = useState<Picked>();
  // The machine chosen for the folder. Until then it is the Pi server, by name.
  const [asked, setAsked] = useState<string>();
  // The machine whose folders are open. Fixed while they are.
  const [browsing, setBrowsing] = useState<string>();
  // The place last shown for each choice. A press creates nothing else.
  const [seen, setSeen] = useState<Partial<Record<Choice, string>>>({});
  const [stage, setStage] = useState<"form" | "creating" | "unknown">("form");
  const [refusal, setRefusal] = useState<Refusal>();
  // Two presses in one turn see the same render, so state can't stop them.
  const lock = useRef(false);
  const folderRadio = useRef<HTMLInputElement>(null);
  const status = useRef<HTMLParagraphElement>(null);
  // The focused radio is gone. Stay in the dialog so Escape still works.
  useLayoutEffect(() => {
    if (stage === "creating") status.current?.focus();
  }, [stage]);

  // A folder's path goes with the right to use its machine, and stays gone.
  const { machines } = root.facts;
  const picked = chosen && mayUse(root.facts, chosen.machine) ? chosen : undefined;
  const revoked = !!chosen && !picked && machines.kind === "ready";
  useEffect(() => {
    if (revoked) setPicked(undefined);
  }, [revoked]);

  const plans: Record<Choice, Plan> = {
    global: planDefault(root.facts, "global"),
    project: project
      ? planDefault(above.facts, "project")
      : { kind: "blocked", why: "That conversation is no longer open." },
    folder: planPicked(root.facts, picked, asked),
  };
  const plan = plans[choice];
  const key = plan.kind === "ready" ? planKey(plan) : undefined;
  const shown = seen[choice];
  const changed = key !== undefined && shown !== undefined && shown !== key;
  // Before paint, so the first place shown is the one a press agrees to.
  useLayoutEffect(() => {
    if (key !== undefined)
      setSeen((before) =>
        before[choice] === undefined ? { ...before, [choice]: key } : before,
      );
  }, [choice, key, shown]);

  const screen = screenOf(stage, {
    plans,
    machines: machinesOf(root.facts, asked),
    folder: picked,
    global:
      root.facts.parent.kind === "ready"
        ? root.facts.parent.value.name
        : "Global",
    project:
      project && above.facts.parent.kind === "ready"
        ? above.facts.parent.value.name
        : "project",
  });

  const picking = sheet.isOpen("folder");
  // Also after a failed connection: opening its folders tries it again.
  const mayPick = planPicked(root.facts, undefined, asked).kind === "pick";
  useEffect(() => {
    if (picking && !mayPick) sheet.close();
  }, [picking, mayPick, sheet]);

  function choose(next: Choice) {
    if (lock.current) return;
    setChoice(next);
    setRefusal(undefined);
    // Choosing again looks at the place as it is now.
    setSeen((before) => ({ ...before, [next]: undefined }));
  }
  function pickFolder() {
    const machine =
      asked ??
      (root.facts.device.kind === "ready" ? root.facts.device.value : undefined);
    if (lock.current || offline || !mayPick || machine === undefined) return;
    choose("folder");
    setBrowsing(machine);
    // The picker gives focus back to the radio, where Enter creates.
    folderRadio.current?.focus();
    sheet.open("folder");
  }
  function chooseMachine(machine: string) {
    if (lock.current) return;
    choose("folder");
    setAsked(machine);
    // Gone for good, so coming back to its machine asks for a folder again.
    if (picked?.machine !== machine) setPicked(undefined);
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (lock.current || offline) return;
    if (plan.kind === "pick") return pickFolder();
    const decision = decide(shown, plan);
    if (decision === "changed") {
      setSeen((before) => ({ ...before, [choice]: key }));
      return;
    }
    const make = (choice === "project" ? above : root).make;
    if (decision !== "create" || plan.kind !== "ready" || !make) return;
    lock.current = true;
    setStage("creating");
    setRefusal(undefined);
    const outcome = await create((context) =>
      make.makeWorkspace(
        {
          kind: SessionWorkspace.name,
          name: "New session",
          input: sessionInput(plan),
        },
        context,
      ),
    );
    if (outcome.kind === "unknown") setStage("unknown");
    if (outcome.kind !== "refused") return;
    lock.current = false;
    // Back to the live choices. If the place moved on, `seen` makes the next
    // press only accept the new one.
    setStage("form");
    setRefusal({ error: outcome.error, key: planKey(plan) });
  }
  // A held Enter must not press what the dialog shows next.
  function ignoreRepeat(event: KeyboardEvent) {
    if (event.key === "Enter" && event.repeat) event.preventDefault();
  }

  if (screen.kind !== "form")
    return (
      <SheetFrame title="New session" onClose={onClose}>
        <div
          className={s.form}
          onKeyDown={ignoreRepeat}
          data-panes-start={screen.kind}
        >
          {screen.kind === "creating" ? (
            <p role="status" tabIndex={-1} ref={status} className={s.status}>
              {screen.text}
            </p>
          ) : (
            <>
              <p role="alert">{screen.text}</p>
              <div className={s.actions}>
                <Button autoFocus onClick={onClose}>
                  Close
                </Button>
              </div>
            </>
          )}
        </div>
      </SheetFrame>
    );
  const { form } = screen;
  const option = (value: Choice, title: string) => (
    <Option
      value={value}
      title={title}
      plan={form.plans[value]}
      global={form.global}
      checked={choice === value}
      onChoose={() => choose(value)}
      radio={value === "folder" ? folderRadio : undefined}
    />
  );
  return (
    <SheetFrame title="New session" onClose={onClose}>
      <form
        className={s.form}
        onSubmit={submit}
        onKeyDown={ignoreRepeat}
        data-panes-start={plan.kind}
      >
        <div
          role="radiogroup"
          aria-label="Where to start"
          className={s.options}
        >
          {option("global", form.global)}
          {(project || choice === "project") &&
            option("project", `New in ${form.project || "project"}`)}
          {Picker && option("folder", "Choose a machine and folder")}
        </div>
        {choice === "folder" && (
          <PickPlace
            machines={form.machines}
            folder={form.folder}
            canPick={mayPick && !offline}
            onMachine={chooseMachine}
            onFolder={pickFolder}
          />
        )}
        {changed && (
          <p role="alert" data-panes-start-changed="">
            This place changed. Check it before you create the session.
          </p>
        )}
        {refusal && <p role="alert">{refusalText(refusal, plan)}</p>}
        {offline && <p role="status">Reconnecting to Roam…</p>}
        <div className={s.actions}>
          <Button
            type="submit"
            disabled={
              offline || (plan.kind !== "ready" && plan.kind !== "pick")
            }
            data-panes-start-confirm=""
          >
            {plan.kind === "pick"
              ? "Choose folder…"
              : changed
                ? "Use new place"
                : "Create session"}
          </Button>
        </div>
      </form>
      {picking && mayPick && Picker && browsing !== undefined && (
        <SheetFrame
          title={`Folder on ${nameOf(form.machines, browsing)}`}
          onClose={sheet.close}
        >
          <Picker
            frame="inline"
            workspace={global}
            machine={browsing as MachineId}
            start={picked?.machine === browsing ? picked.folder : undefined}
            onPick={(folder) => {
              setPicked({ machine: browsing, folder });
              choose("folder");
              sheet.close();
            }}
            onClose={sheet.close}
          />
        </SheetFrame>
      )}
    </SheetFrame>
  );
}

/** The machines the dialog lists, once Roam has named them all. */
function machinesOf(
  { machines, device, sources }: Facts,
  asked: string | undefined,
): readonly MachineChoice[] | undefined {
  if (
    machines.kind !== "ready" ||
    device.kind !== "ready" ||
    sources.kind !== "ready"
  )
    return undefined;
  const chosen = asked ?? device.value;
  return choicesOf(machines.value, device.value, sources.value, chosen);
}

function nameOf(
  machines: readonly MachineChoice[] | undefined,
  machine: string,
): string {
  const row = machines?.find((each) => each.machine === machine);
  return row ? textOf(row.label) : "that machine";
}

/** The machine first, from a list of machines only. Then its folder. */
function PickPlace({
  machines,
  folder,
  canPick,
  onMachine,
  onFolder,
}: {
  machines: readonly MachineChoice[] | undefined;
  folder: Picked | undefined;
  canPick: boolean;
  onMachine: (machine: string) => void;
  onFolder: () => void;
}) {
  const chosen = machines?.find((each) => each.chosen);
  const own = folder && folder.machine === chosen?.machine ? folder : undefined;
  return (
    <div className={s.place}>
      <fieldset className={s.machines} data-panes-start-machines="">
        <legend>Machine</legend>
        {machines?.map((each) => (
          <label key={each.machine} className={s.option}>
            <input
              type="radio"
              name="panes-start-machine"
              value={each.machine}
              checked={each.chosen}
              disabled={each.blocked !== undefined}
              onChange={() => onMachine(each.machine)}
            />
            <span>
              <strong>
                <LabelText label={each.label} />
              </strong>
              {noteOf(each) && <span>{noteOf(each)}</span>}
            </span>
          </label>
        ))}
        {machines && !chosen && (
          <p role="status">The machine you chose isn't listed for you now.</p>
        )}
      </fieldset>
      <div className={s.folder}>
        <span>Folder</span>
        {own ? <code>{own.folder}</code> : <span>None chosen</span>}
        {/* The first pick is the dialog's main button. */}
        {own && (
          <Button
            variant="outline"
            onClick={onFolder}
            disabled={!canPick}
            data-panes-start-pick=""
          >
            Change folder…
          </Button>
        )}
      </div>
    </div>
  );
}

function Option({
  value,
  title,
  plan,
  global,
  checked,
  onChoose,
  radio,
}: {
  value: Choice;
  title: string;
  plan: Plan;
  global: string;
  checked: boolean;
  onChoose: () => void;
  radio: RefObject<HTMLInputElement | null> | undefined;
}) {
  return (
    <label
      className={s.option}
      data-panes-start-choice={value}
      data-panes-start-state={plan.kind}
    >
      <input
        type="radio"
        name="panes-start"
        value={value}
        checked={checked}
        onChange={onChoose}
        autoFocus={checked}
        ref={radio}
      />
      <span>
        <strong>{title}</strong>
        <Detail plan={plan} global={global} />
      </span>
    </label>
  );
}

function Detail({ plan, global }: { plan: Plan; global: string }) {
  switch (plan.kind) {
    case "wait":
      return <span>Checking…</span>;
    case "pick":
      return <span>Pick a machine, then a folder. The session starts in {global}.</span>;
    case "blocked":
      return <span>{plan.why}</span>;
    case "ready":
      return <Where plan={plan} />;
  }
}

function Where({ plan }: { plan: ReadyPlan }) {
  const { place, machine, origin, parent } = plan;
  if (place.kind === "scratch")
    return (
      <span data-panes-start-machine={place.machine}>
        New empty scratch folder on {machine}.
        {origin === "none" && " No default location is visible here."}
      </span>
    );
  return (
    <span
      data-panes-start-machine={place.location.machine}
      data-panes-start-folder={place.location.folder}
    >
      <code>{place.location.folder}</code> on {machine}
      {origin === "picked" && `, in ${parent}`}
    </span>
  );
}
