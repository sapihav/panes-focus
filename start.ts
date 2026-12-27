// Where a new session starts. No imports, so Node can test the rules alone.

/** Roam's `LocationChoice`. Never null: Roam would pick a place by itself. */
export type Place =
  | {
      readonly kind: "folder";
      readonly location: { readonly machine: string; readonly folder: string };
    }
  | { readonly kind: "scratch"; readonly machine: string };

/** A live read, in the words of Roam's holds. */
export type Read<T> =
  | { readonly kind: "loading" }
  | { readonly kind: "unavailable"; readonly why?: string | undefined }
  | { readonly kind: "failed"; readonly error: string }
  | { readonly kind: "ready"; readonly value: T };

export type MachineFact = {
  readonly machine: string;
  readonly name: string;
  readonly access: string;
  readonly agentsWork: boolean;
  readonly status: string;
};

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
  /** This device's ID, undefined when you can't see it. */
  readonly device: Read<string | undefined>;
  readonly machines: Read<readonly MachineFact[]>;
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

/** Text as compared: spelling that looks the same on the page is the same. */
const lookOf = (text: string) =>
  text
    .normalize("NFKC")
    .replace(/\p{Default_Ignorable_Code_Point}/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
const SERVER = "the Pi server";
const GENERIC = new Set(["", "this device", "pi server", SERVER.toLowerCase()]);

/**
 * What the server is called in a sentence. Roam names it "This device", which
 * on a phone reads as the phone. A name its owner chose is kept.
 */
export function serverName(name: string): string {
  return GENERIC.has(lookOf(name)) ? SERVER : name.replace(/\s+/g, " ").trim();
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
  readonly device: MachineFact;
  readonly server: string;
};

/** The parent and This device, once you may create there and agents may work. */
function groundOf(facts: Facts): Stop | Ground {
  const { parent, may, device, machines } = facts;
  if (parent.kind !== "ready") return stopOf(parent, "This workspace")!;
  if (may.kind !== "ready") return stopOf(may, "This workspace")!;
  if (!may.value) return blocked("You can't create sessions here.");
  if (device.kind !== "ready") return stopOf(device, "The Pi server")!;
  if (machines.kind !== "ready") return stopOf(machines, "The Pi server")!;
  const server = serverOf(facts);
  const row = machines.value.find((each) => each.machine === device.value);
  if (!row || row.access !== "use")
    return blocked(`You can't use ${server} here.`);
  if (!row.agentsWork) return blocked(`Agents can't work on ${server} here.`);
  if (row.status !== "ready")
    return blocked(`Roam can't reach ${server}. It's offline.`);
  const { workspace, name } = parent.value;
  return { workspace, parent: name, device: row, server };
}

function ready(
  ground: Ground,
  place: Place,
  origin: ReadyPlan["origin"],
): ReadyPlan {
  const { workspace, parent, server } = ground;
  return {
    kind: "ready",
    workspace,
    parent,
    place,
    machine: server,
    origin,
  };
}

/** The nearest default in effect, as Roam's server picks it. */
export function nearestDefault<T extends DefaultFact>(
  rows: readonly T[],
): T | undefined {
  return rows.findLast((row) => !row.hidden);
}

/**
 * The parent's own default. Only Global may start without one, in a scratch
 * folder. A project without its own must not take one from above.
 */
export function planDefault(facts: Facts, scope: "global" | "project"): Plan {
  const ground = groundOf(facts);
  if ("kind" in ground) return ground;
  const { defaults, location } = facts;
  if (defaults.kind !== "ready")
    return stopOf(defaults, "The default location")!;
  const scratch: Place = { kind: "scratch", machine: ground.device.machine };
  const row = nearestDefault(defaults.value);
  if (!row)
    return scope === "global"
      ? ready(ground, scratch, "none")
      : blocked("No default folder of its own is visible here.");
  if (row.from !== null)
    return blocked("Its default comes from a workspace above.");
  if (!row.letIn || !row.available || row.blocked)
    return blocked("Its default location can't be read.");
  if (location.kind !== "ready")
    return stopOf(location, "The default location")!;
  const place = location.value;
  if (place === null) return ready(ground, scratch, "default");
  if (place.kind !== "folder" && place.kind !== "scratch")
    return blocked("Its default location can't be read.");
  const machine =
    place.kind === "folder" ? place.location.machine : place.machine;
  if (machine !== ground.device.machine)
    return blocked(
      `Its default is on another machine. Focus only uses ${ground.server}.`,
    );
  return ready(ground, place, "default");
}

/** The folder picked on the server. */
export function planPicked(facts: Facts, picked: Picked | undefined): Plan {
  const ground = groundOf(facts);
  if ("kind" in ground) return ground;
  // A folder means nothing on another machine, so ask again.
  if (!picked || picked.machine !== ground.device.machine)
    return { kind: "pick" };
  const { machine, folder } = picked;
  return ready(
    ground,
    { kind: "folder", location: { machine, folder } },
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
