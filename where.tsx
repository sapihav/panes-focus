// The machine and the folder of an open conversation, as two labelled controls
// in the composer's footer. A move always names both, in that order.
import { fromHome, isChordError, type SessionId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { Files } from "@earendil-works/pi-roam/v1/files";
import type {
  ConversationKey,
  LocationInput,
} from "@earendil-works/pi-roam/v1/harness";
import {
  PageConnection,
  PickerShell,
  SheetFrame,
  useAction,
  useComponent,
  useHeld,
  useRegistry,
  useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { FolderPicker } from "@earendil-works/pi-roam/v1/web/files";
import {
  useConversationLocation,
  useSessionAgent,
} from "@earendil-works/pi-roam/v1/web/sessions";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { useFocusBack, useGate } from "./gate.tsx";
import {
  type Choice,
  choicesOf,
  type Label,
  labelsOf,
  textOf,
} from "./machines.ts";
import { busyAt, type Hold } from "./moves.ts";
import { useReplacesIcon } from "./place-row.ts";
import { isRefusal } from "./start.ts";
import { read, useMachineFacts } from "./use-machines.ts";
import {
  checkMove,
  type Chosen,
  folderText,
  type Move,
  type Where,
  type WhereFacts,
  whereOf,
} from "./where.ts";
import s from "./where.module.css";

const NOTHING = [] as const;
const HOME = ["home"] as const;
const FOLDER = "folder";

const NOTES = {
  disconnected: "Reconnecting. Machine and folder not confirmed.",
  loading: "Checking the machine and folder…",
  unavailable: "You can't see where this conversation works.",
  failed: "Couldn't check the machine and folder.",
} as const;

/** A new-session composer has no conversation to place yet. */
export function WhereControls({ where, focus }: ComposerButtonProps) {
  const { session, conversation } = where;
  if (session === undefined) return null;
  // Keyed, so nothing picked for one conversation can move another.
  return (
    <Controls
      key={`${session}/${conversation}`}
      session={session}
      conversation={conversation}
      focus={focus}
    />
  );
}

/** `machine` when it repeats Roam's words, which can name that one's paths. */
type Problem = {
  readonly text: string;
  readonly machine?: string;
  readonly busy?: true;
};
const BUSY: Problem = {
  text: "Pi is working here. Wait until it's done or stop it, then move it.",
  busy: true,
};

function Controls({
  session,
  conversation,
  focus,
}: {
  session: SessionId;
  conversation: ConversationKey | undefined;
  focus: () => void;
}) {
  const connected = useRegistry(PageConnection) === "connected";
  const location = useConversationLocation(session, conversation);
  const facts: WhereFacts = {
    connected,
    chosen: read(
      location,
      ({ chosen }: Extract<typeof location, { kind: "ready" }>): Chosen =>
        chosen,
    ),
    ...useMachineFacts(session),
  };
  const where = whereOf(facts);
  const agent = useSessionAgent(session, NOTHING);
  const configure =
    agent.kind === "ready" ? agent.held.can.configure : undefined;
  const Picker = useComponent(FolderPicker);
  const folder = useFolder(session, where);
  const gate = useGate(session, conversation);
  const { hold } = gate;

  const sheet = useSheet();
  const action = useAction(configure);
  const [move, setMove] = useState<Move>();
  const [problem, setProblem] = useState<Problem>();

  const root = useRef<HTMLSpanElement>(null);
  const settled = where.state !== "failed" && where.state !== "unavailable";
  // Roam's icon can move the conversation, so without a picker it stays.
  useReplacesIcon(root, settled && (!configure || !!Picker));

  const allowed =
    !!configure &&
    !!Picker &&
    facts.chosen.kind === "ready" &&
    (where.state === "target" ||
      where.state === "nowhere" ||
      where.state === "hidden");
  // A second move could overtake one the worker hasn't taken in yet.
  const underway =
    gate.waiting || hold?.phase === "moving" || hold?.phase === "settling";
  const movable = allowed && !underway && !action.pending;
  const busy =
    location.kind === "ready" &&
    gate.rows.kind === "ready" &&
    busyAt(gate.rows.value, location.key, gate.main);
  const open = sheet.isOpen(FOLDER);
  const target = move && targetOf(move.machine, facts);
  const oweFocus = useFocusBack(root, focus, { open, ready: !gate.blocked });
  // Another folder only where a move to it could happen now. Otherwise the
  // control shows the whole path. The machine can still be changed.
  const editable =
    movable &&
    gate.rows.kind === "ready" &&
    !busy &&
    where.state === "target" &&
    !!targetOf(where.machine, facts)?.usable;

  // What was opened or said under a right goes with it, and doesn't return.
  const reaches = allowed && !!target?.usable;
  const told =
    problem &&
    allowed &&
    (!problem.busy || busy) &&
    (problem.machine === undefined ||
      !!targetOf(problem.machine, facts)?.usable)
      ? problem.text
      : undefined;
  useEffect(() => {
    if (move && !reaches) {
      setMove(undefined);
      if (open) sheet.close();
    }
    if (problem && told === undefined) setProblem(undefined);
  }, [move, reaches, open, sheet, problem, told]);

  function begin(machine: string) {
    if (facts.chosen.kind !== "ready" || !movable) return;
    if (busy) return setProblem(BUSY);
    setMove({ machine, from: facts.chosen.value });
    setProblem(undefined);
    sheet.open(FOLDER);
  }
  async function send(folder: string) {
    if (!move || !configure || location.kind !== "ready") return;
    if (underway || action.pending)
      return setProblem({
        text: "Another move isn't finished. Nothing moved. Choose again in a moment.",
      });
    if (busy) return setProblem(BUSY);
    switch (checkMove(move, facts)) {
      case "wait":
      case "denied":
        // The sheet is about to close by itself.
        return;
      case "changed":
        // Show the new place, then ask again against that one.
        setMove({ ...move, from: location.chosen });
        setProblem({
          text: "This conversation was moved while you were choosing. Check where it is now, then choose again.",
        });
        return;
    }
    const { machine } = move;
    const to = { machine, folder } as LocationInput;
    let refused = false;
    setProblem(undefined);
    // Before the request, so nothing is sent in between. It ends the hold
    // itself, also after you left this conversation.
    const answer = gate.start(location.key, { machine, folder });
    oweFocus();
    const result = await action.run(async (context) => {
      try {
        const at = await configure.moveLocation(
          { conversation: location.key, location: to },
          context,
        );
        answer({ kind: "placed", at });
        return at;
      } catch (error) {
        refused = isChordError(error) && isRefusal(error);
        answer({ kind: refused ? "refused" : "lost" });
        throw error;
      }
    });
    if (result.kind === "busy") answer({ kind: "refused" });
    if (result.kind === "failed" && refused)
      setProblem({ text: `Nothing moved. ${result.error}`, machine });
    else sheet.close();
  }

  const attributes = {
    "data-panes-where": where.state,
    "data-session": session,
    "data-conversation": conversation,
    "data-panes-hold": hold?.phase,
    ...(where.state === "target" && {
      "data-machine": where.machine,
      "data-machine-role": where.server ? "server" : "remote",
    }),
  };
  return (
    <span className={s.where} ref={root} {...attributes}>
      {where.state in NOTES ? (
        <span className={s.note}>{NOTES[where.state as keyof typeof NOTES]}</span>
      ) : (
        <>
          <MachineControl
            where={where}
            choices={movable ? machineChoices(facts) : undefined}
            onPick={begin}
          />
          {where.state === "target" &&
            (editable ? (
              controlButton(
                "Folder",
                "folder",
                <bdi dir="ltr">{folder}</bdi>,
                { title: where.folder, onClick: () => begin(where.machine) },
              )
            ) : (
              <FolderDetails where={where} folder={folder} />
            ))}
        </>
      )}
      {connected && gate.blocked && hold && (
        <HoldNote
          hold={hold}
          waiting={gate.waiting}
          to={hold.to && targetOf(hold.to.machine, facts)?.text}
          onRelease={gate.release}
        />
      )}
      {told !== undefined && !open && (
        <span role="alert" className={s.problem} data-panes-problem="">
          {told}
        </span>
      )}
      {open && move && Picker && reaches && (
        <SheetFrame title={`Folder on ${target.text}`} onClose={sheet.close}>
          <div className={s.sheet} data-panes-move={move.machine}>
            <p data-panes-move-from="">
              Now: <Place where={where} />
            </p>
            <p>
              Pi's next step runs in the folder you choose. Files stay where
              they are.
            </p>
            {told !== undefined && <p role="alert">{told}</p>}
            {action.pending && <p role="status">Moving…</p>}
            <div inert={action.pending}>
              <Picker
                frame="inline"
                workspace={session}
                // Fixed when it was picked. An unreachable machine shows its
                // error here and is never swapped for another one.
                machine={move.machine as MachineId}
                start={
                  move.from?.machine === move.machine
                    ? move.from.folder
                    : undefined
                }
                onPick={(path) => void send(path)}
                onClose={sheet.close}
              />
            </div>
          </div>
        </SheetFrame>
      )}
    </span>
  );
}

/** Why nothing is sent now, and the way out when nobody confirms the move. */
function HoldNote({
  hold,
  waiting,
  to,
  onRelease,
}: {
  hold: Hold;
  waiting: boolean;
  /** The machine's name, while you may see it. */
  to: string | undefined;
  onRelease: () => void;
}) {
  if (hold.phase !== "unsure")
    return (
      <span role="status" className={s.note} data-panes-moving="">
        {hold.phase === "moving"
          ? `Moving${to === undefined ? "" : ` to ${to}`}… You can send once it's done.`
          : "Moved. You can send once Pi works there."}
      </span>
    );
  return (
    <span role="alert" className={s.problem} data-panes-unsure="">
      The move isn't confirmed, so nothing is sent.{" "}
      {waiting ? "It may still happen. " : ""}
      Your next message could run in the old or the new place.{" "}
      <button
        type="button"
        className={s.release}
        data-panes-release=""
        onClick={onRelease}
      >
        Allow sending
      </button>
    </span>
  );
}

/** The short folder, and on a press the machine and the whole path. */
function FolderDetails({
  where,
  folder,
}: {
  where: Extract<Where, { state: "target" }>;
  folder: string;
}) {
  return (
    <PickerShell
      title="Where Pi works"
      data={{ "data-panes-where-details": "" }}
      trigger={controlButton("Folder", "folder", <bdi dir="ltr">{folder}</bdi>, {
        title: where.folder,
      })}
    >
      {() => (
        <dl className={s.details}>
          <dt>Machine</dt>
          <dd>{textOf(where.label)}</dd>
          <dt>Folder</dt>
          <dd data-panes-where-path="">
            <bdi dir="ltr">{where.folder}</bdi>
          </dd>
        </dl>
      )}
    </PickerShell>
  );
}

/** The folder as shown. Only the Pi server's home is read: asking another machine for its home would connect to it. */
function useFolder(session: SessionId, where: Where): string {
  const server =
    where.state === "target" && where.server
      ? (where.machine as MachineId)
      : undefined;
  const files = useHeld(
    Files,
    server === undefined ? undefined : { workspace: session, machine: server },
    HOME,
  );
  if (where.state !== "target") return "";
  const home =
    server !== undefined && files.kind === "ready"
      ? files.held.data.home
      : undefined;
  if (home?.kind !== "found") return folderText(where.folder, undefined);
  if (where.folder.startsWith(home.scratch)) {
    // A session's own scratch folder is named by an ID, which says nothing
    // here. What lies inside it does.
    const inside = /^[\\/][^\\/]+[\\/]*(.*)$/.exec(
      where.folder.slice(home.scratch.length),
    )?.[1];
    if (inside === "") return "Scratch folder";
    if (inside) return `Scratch folder/${folderText(inside, undefined)}`;
  }
  return folderText(where.folder, fromHome(where.folder, home.home));
}

function machineChoices({ machines, server, sources, chosen }: WhereFacts) {
  if (
    machines.kind !== "ready" ||
    server.kind !== "ready" ||
    sources.kind !== "ready"
  )
    return undefined;
  const now = chosen.kind === "ready" ? chosen.value?.machine : undefined;
  return choicesOf(machines.value, server.value, sources.value, now);
}

function targetOf(
  machine: string,
  { machines, server, sources }: WhereFacts,
): { readonly text: string; readonly usable: boolean } | undefined {
  if (
    machines.kind !== "ready" ||
    server.kind !== "ready" ||
    sources.kind !== "ready"
  )
    return undefined;
  const label = labelsOf(machines.value, server.value, sources.value).get(
    machine,
  );
  const row = machines.value.find((each) => each.machine === machine);
  return label && { text: textOf(label), usable: row?.access === "use" && row.agentsWork };
}

function Place({ where }: { where: Where }) {
  if (where.state === "target")
    return (
      <>
        <code>{where.folder}</code> on {textOf(where.label)}
      </>
    );
  if (where.state === "nowhere") return "no machine";
  return where.state === "hidden" ? "a machine you can't see" : "not confirmed";
}

function MachineControl({
  where,
  choices,
  onPick,
}: {
  where: Where;
  choices: readonly Choice[] | undefined;
  onPick: (machine: string) => void;
}) {
  const shown =
    where.state === "target" ? (
      <>
        <LabelText label={where.label} />
        {where.offline && <em data-panes-offline="">last connection failed</em>}
      </>
    ) : where.state === "hidden" ? (
      "Not visible to you"
    ) : (
      "None"
    );
  if (!choices)
    return (
      <span className={s.control} data-panes-where-control="machine">
        <span className={s.name}>Machine</span> {shown}
      </span>
    );
  return (
    <PickerShell
      title="Machine"
      data={{ "data-panes-machine-list": "" }}
      trigger={controlButton("Machine", "machine", shown)}
    >
      {(close) => (
        <MachineList
          choices={choices}
          onPick={(choice) => {
            close();
            // The current one too: its folders are the way to try it again.
            onPick(choice.machine);
          }}
        />
      )}
    </PickerShell>
  );
}

/** `Machine laptop ▾`: the word, not an icon, says what it is. */
function controlButton(
  name: string,
  hook: string,
  children: ReactNode,
  props: { title?: string | undefined; onClick?: () => void } = {},
) {
  return (
    <button
      type="button"
      className={s.control}
      data-panes-where-control={hook}
      {...props}
    >
      <span className={s.name}>{name}</span> {children}
      <svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10">
        <path
          d="M2 3.5 5 6.5 8 3.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        />
      </svg>
    </button>
  );
}

export function LabelText({ label }: { label: Label }) {
  return (
    <span className={s.label}>
      <bdi>{label.name}</bdi>
      {label.source !== undefined && (
        <>
          {" "}
          <span aria-hidden="true">·</span> <small>{label.source}</small>
        </>
      )}
    </span>
  );
}

/** What a list says about a machine beside its label. */
export function noteOf(choice: Choice): string | undefined {
  if (choice.blocked) return choice.blocked;
  if (choice.offline) return "Last connection failed. Choose it to try again.";
  return choice.server ? "Runs Pi" : undefined;
}

function MachineList({
  choices,
  onPick,
}: {
  choices: readonly Choice[];
  onPick: (choice: Choice) => void;
}) {
  function step(event: KeyboardEvent<HTMLElement>) {
    const items = [...event.currentTarget.querySelectorAll("button")];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = {
      ArrowDown: at + 1,
      ArrowUp: at < 0 ? -1 : at - 1,
      Home: 0,
      End: -1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    items.at(next % items.length)?.focus();
  }
  return (
    <div role="group" aria-label="Machines" className={s.list} onKeyDown={step}>
      {choices.map((choice) => {
        const note = noteOf(choice);
        return (
          <button
            type="button"
            key={choice.machine}
            className={s.row}
            // Still reachable by keyboard, so its reason can be read.
            aria-disabled={choice.blocked ? true : undefined}
            aria-current={choice.chosen ? "true" : undefined}
            data-panes-machine={choice.machine}
            data-panes-machine-offline={choice.offline ? "" : undefined}
            onClick={() => {
              if (!choice.blocked) onPick(choice);
            }}
          >
            <LabelText label={choice.label} />
            {choice.chosen && <span className={s.mark}>Current</span>}
            {note && <span className={s.why}>{note}</span>}
          </button>
        );
      })}
    </div>
  );
}
