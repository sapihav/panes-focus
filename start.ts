// Where a new session starts. No SDK, so Node can test the rules alone.
import {
  labelsOf,
  type MachineFact,
  type Read,
  SERVER,
  serverName,
  type Sources,
  textOf,
} from "./machines.ts";

export { type MachineFact, type Read, serverName } from "./machines.ts";

/** Roam's `LocationChoice`. Never null: Roam would pick a place by itself. */
export type Place =
  | {
      readonly kind: "folder";
      readonly location: { readonly machine: string; readonly folder: string };
    }
  | { readonly kind: "scratch"; readonly machine: string };

/** A session defaults thing as the parent lists it, nearest last. */
export type DefaultFact = {
  readonly thing: string;
  /** The workspace above it comes from. Null when it lives in the parent. */
  readonly from: string | null;
  readonly hidden: boolean;
  readonly available: boolean;
  readonly letIn: boolean;
  readonly blocked: unknown;
};

/** What Roam says now about one parent workspace. */
export type Facts = {
  /** `name` is the one Roam shows. The root's stored name isn't "Global". */
  readonly parent: Read<{ readonly workspace: string; readonly name: string }>;
  /** Whether you may make a session there. */
  readonly may: Read<boolean>;
  /** The Pi server's ID, undefined when you can't see it. */
  readonly device: Read<string | undefined>;
  readonly machines: Read<readonly MachineFact[]>;
  /** The machines' types. Only a machine other than the server needs one. */
  readonly sources: Read<Sources>;
  readonly defaults: Read<readonly DefaultFact[]>;
  /** The parent's own default location. Null means scratch on This device. */
  readonly location: Read<Place | null>;
};

export type ReadyPlan = {
  readonly kind: "ready";
  readonly workspace: string;
  readonly parent: string;
  readonly place: Place;
  readonly machine: string;
  readonly origin: "default" | "none" | "picked";
};
export type Plan =
  | { readonly kind: "wait" }
  | { readonly kind: "pick" }
  | { readonly kind: "blocked"; readonly why: string }
  | ReadyPlan;

export type Picked = { readonly machine: string; readonly folder: string };

const WAIT = { kind: "wait" } as const;
const blocked = (why: string) => ({ kind: "blocked", why }) as const;
type Stop = typeof WAIT | ReturnType<typeof blocked>;

/** Why a read has no value yet, or undefined when it has one. */
function stopOf(read: Read<unknown>, what: string): Stop | undefined {
  switch (read.kind) {
    case "loading":
      return WAIT;
    case "failed":
      return blocked(read.error);
    case "unavailable":
      return blocked(read.why || `${what} isn't available to you.`);
    case "ready":
      return undefined;
  }
}

/**
 * The server's name, only when you may use or read it there. Any other access,
 * known or not, counts as denied and must not reveal what it is called.
 */
export function serverOf({ device, machines }: Facts): string {
  if (device.kind !== "ready" || machines.kind !== "ready") return SERVER;
  const row = machines.value.find((each) => each.machine === device.value);
  const mayRead = row?.access === "use" || row?.access === "read";
  return serverName(mayRead ? row.name : "");
}

type Ground = {
  readonly workspace: string;
  readonly parent: string;
  /** The machine the session would work on, and what it is called. */
  readonly machine: string;
  readonly name: string;
  /** Roam's last connection failed. Without that, nothing says it is up. */
  readonly failed: boolean;
};

/** Why you may not create a session in the parent, as far as known. */
function deniedBy({ parent, may }: Facts): Stop | undefined {
  const stop =
    stopOf(parent, "This workspace") ?? stopOf(may, "This workspace");
  if (stop) return stop;
  return may.kind === "ready" && may.value
    ? undefined
    : blocked("You can't create sessions here.");
}

/** The parent and a machine, once you may create there and agents may work. */
function groundOf(facts: Facts, asked?: string): Stop | Ground {
  const { parent, device, machines, sources } = facts;
  const denied = deniedBy(facts);
  if (denied || parent.kind !== "ready") return denied ?? WAIT;
  if (device.kind !== "ready") return stopOf(device, "The Pi server")!;
  if (machines.kind !== "ready") return stopOf(machines, "The machine list")!;
  const machine = asked ?? device.value;
  let name = serverOf(facts);
  if (machine !== device.value) {
    if (sources.kind !== "ready") return stopOf(sources, "The machine list")!;
    const labels = labelsOf(machines.value, device.value, sources.value);
    const label = machine === undefined ? undefined : labels.get(machine);
    name = label === undefined ? "that machine" : textOf(label);
  }
  // Never another machine in place of the one asked for.
  const row = machines.value.find((each) => each.machine === machine);
  if (!row || row.access !== "use")
    return blocked(`You can't use ${name} here.`);
  if (!row.agentsWork) return blocked(`Agents can't work on ${name} here.`);
  return {
    workspace: parent.value.workspace,
    parent: parent.value.name,
    machine: row.machine,
    name,
    failed: row.status !== "ready",
  };
}
const unreached = ({ name }: Ground) =>
  blocked(`Roam can't reach ${name}: last connection failed.`);

function ready(
  ground: Ground,
  place: Place,
  origin: ReadyPlan["origin"],
): ReadyPlan {
  const { workspace, parent, name } = ground;
  return { kind: "ready", workspace, parent, place, machine: name, origin };
}

/** Whether a folder picked on `machine` may still be shown and used. */
export function mayUse({ machines }: Facts, machine: string): boolean {
  if (machines.kind !== "ready") return false;
  const row = machines.value.find((each) => each.machine === machine);
  return row?.access === "use" && row.agentsWork;
}

/** The nearest default in effect, as Roam's server picks it. */
export function nearestDefault<T extends DefaultFact>(
  rows: readonly T[],
): T | undefined {
  return rows.findLast((row) => !row.hidden);
}

/**
 * The parent's own default, on whichever machine it names. Only Global may
 * start without one, in a scratch folder on the Pi server. A project without
 * its own must not take one from above.
 */
export function planDefault(facts: Facts, scope: "global" | "project"): Plan {
  const own = ownDefault(facts, scope);
  if ("kind" in own) return own;
  const { place, origin } = own;
  const machine =
    place?.kind === "folder" ? place.location.machine : place?.machine;
  // Without a place of its own that is the Pi server. A named machine that
  // can't be used stops the plan and is never swapped for the server.
  const ground = groundOf(facts, machine);
  if ("kind" in ground) return ground;
  if (ground.failed) return unreached(ground);
  const scratch: Place = { kind: "scratch", machine: ground.machine };
  return ready(ground, place ?? scratch, origin);
}

type Own = {
  /** Null is Roam's word for a scratch folder on the Pi server. */
  readonly place: Place | null;
  readonly origin: "default" | "none";
};
function ownDefault(facts: Facts, scope: "global" | "project"): Stop | Own {
  const denied = deniedBy(facts);
  if (denied) return denied;
  const { defaults, location } = facts;
  if (defaults.kind !== "ready")
    return stopOf(defaults, "The default location")!;
  const row = nearestDefault(defaults.value);
  if (!row)
    return scope === "global"
      ? { place: null, origin: "none" }
      : blocked("No default folder of its own is visible here.");
  if (row.from !== null)
    return blocked("Its default comes from a workspace above.");
  if (!row.letIn || !row.available || row.blocked)
    return blocked("Its default location can't be read.");
  if (location.kind !== "ready")
    return stopOf(location, "The default location")!;
  const place = location.value;
  if (place && place.kind !== "folder" && place.kind !== "scratch")
    return blocked("Its default location can't be read.");
  return { place, origin: "default" };
}

/**
 * The folder picked on `machine`, the Pi server unless another one was chosen.
 * A chosen machine that is gone or wasn't reached stops the plan. The server never
 * takes its place.
 */
export function planPicked(
  facts: Facts,
  picked: Picked | undefined,
  machine?: string,
): Plan {
  const ground = groundOf(facts, machine);
  if ("kind" in ground) return ground;
  // A folder means nothing on another machine, so ask again. Browsing one
  // that wasn't reached is allowed: only a new attempt finds it back.
  if (!picked || picked.machine !== ground.machine) return { kind: "pick" };
  if (ground.failed) return unreached(ground);
  const { folder } = picked;
  return ready(
    ground,
    { kind: "folder", location: { machine: ground.machine, folder } },
    "picked",
  );
}

export const CREATING = "Creating session…";
export const REFUSED = "Roam didn't create the session.";
export const UNKNOWN =
  "Roam's answer didn't arrive. The session may have been created. Check your sessions before you create another.";

/**
 * What the dialog shows. A request under way or lost shows no place at all:
 * access may have ended since it was sent, and nothing kept from then can be
 * checked again.
 */
export function screenOf<F>(
  stage: "form" | "creating" | "unknown",
  form: F,
):
  | { readonly kind: "form"; readonly form: F }
  | { readonly kind: "creating" | "unknown"; readonly text: string } {
  if (stage === "form") return { kind: stage, form };
  return { kind: stage, text: stage === "creating" ? CREATING : UNKNOWN };
}

/** A refusal and the key of the place it was about. */
export type Refusal = { readonly error: string; readonly key: string };

/**
 * Roam's error can name the folder or server, so it shows only while the live
 * plan is still that very place.
 */
export function refusalText(refusal: Refusal, plan: Plan): string {
  return plan.kind === "ready" && planKey(plan) === refusal.key
    ? `${REFUSED} ${refusal.error}`
    : REFUSED;
}

/** What the person agrees to: the parent and the exact place. */
export function planKey({ workspace, place }: ReadyPlan): string {
  return JSON.stringify(
    place.kind === "folder"
      ? [workspace, "folder", place.location.machine, place.location.folder]
      : [workspace, "scratch", place.machine],
  );
}

/** Whether a press creates. `seen` is the key of the plan shown before it. */
export function decide(
  seen: string | undefined,
  plan: Plan,
): "create" | "changed" | "stop" {
  if (plan.kind !== "ready") return "stop";
  return planKey(plan) === seen ? "create" : "changed";
}

/** The session kind's input. The place is always named. */
export function sessionInput({ place }: ReadyPlan) {
  return { shared: false, nameFromFirstMessage: true, location: place };
}

/**
 * The parent an open session offers besides Global. A path runs from Pi down
 * to the session itself.
 */
export function projectOf<W extends string>(
  row:
    | {
        readonly workspace: W;
        readonly path: readonly { readonly workspace: W }[];
      }
    | undefined,
  global: W,
): W | undefined {
  if (!row || row.path.at(-1)?.workspace !== row.workspace) return undefined;
  const parent = row.path.at(-2)?.workspace;
  return parent === global ? undefined : parent;
}

/**
 * Whether an error proves that no session was made. Roam answers these before
 * its commit. After any other error the session may exist.
 */
export function isRefusal(error: {
  readonly code: string;
  readonly reason?: string | undefined;
}): boolean {
  return (
    error.code === "invalid" ||
    (error.code === "forbidden" && error.reason !== "revoked")
  );
}
