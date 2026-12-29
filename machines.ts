// What a machine is called and which ones a list offers. No SDK, so Node can
// test the rules alone.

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
  /** Roam's last connection result, not proof that the machine is up. */
  readonly status: string;
};

/** Each machine's type in words, by machine ID. */
export type Sources = ReadonlyMap<string, string>;

/**
 * Types known by their ID. Roam has no title for a machine type whose plugin
 * gives none: it says "A thing", which would make two ways to one computer
 * look alike.
 */
const TYPES: Readonly<Record<string, string>> = {
  "pi.environments.this-device": "Pi server",
  "pi.radius.machine": "Radius",
  "pi.ssh.host": "SSH",
  "panes.tailnet.machine": "Tailscale",
};
const UNTITLED = new Set(["", "a thing", "thing", "machine", "a machine"]);

/** What a machine type is called: its known name, or its plugin's title. */
export function sourceOf(kind: string, title: string): string {
  const known = Object.hasOwn(TYPES, kind) ? TYPES[kind] : undefined;
  if (known !== undefined) return known;
  const untitled = UNTITLED.has(lookOf(title)) || title === kind;
  return untitled ? "Unknown type" : tidy(title);
}

/** `source` says how Pi reaches the machine. The Pi server needs none. */
export type Label = {
  readonly name: string;
  readonly source: string | undefined;
};

/** Text as compared: spelling that looks the same on the page is the same. */
export const lookOf = (text: string) =>
  text
    .normalize("NFKC")
    .replace(/\p{Default_Ignorable_Code_Point}/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
const tidy = (text: string) => text.replace(/\s+/g, " ").trim();

export const SERVER = "the Pi server";
const GENERIC = new Set(["", "this device", "pi server", SERVER.toLowerCase()]);

/**
 * What the server is called in a sentence. Roam names it "This device", which
 * on a phone reads as the phone. A name its owner chose is kept.
 */
export function serverName(name: string): string {
  return GENERIC.has(lookOf(name)) ? SERVER : tidy(name);
}

/** Any other access, known or not, is denied and must not reveal a name. */
export const mayRead = ({ access }: MachineFact) =>
  access === "use" || access === "read";

export const textOf = ({ name, source }: Label) =>
  source === undefined ? name : `${name} · ${source}`;

/** `name` without `type` at its end, as in "Mac · Radius" or "Mac (Radius)". */
function withoutType(name: string, type: string): string {
  const literal = type.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");
  const end = new RegExp(
    `(?:\\s*[·•|/,:–—-]\\s*|\\s+|\\s*(?=[([]))[([]?\\s*${literal}\\s*[)\\]]?$`,
    "iu",
  );
  for (let rest = name; ; ) {
    const next = rest.replace(end, "").trim();
    if (next === rest || next === "") return rest;
    rest = next;
  }
}

const SHORTEST_ID = 5;

/**
 * A label for every machine you may see, no two alike. The same computer can be
 * listed twice, once per way to reach it, so a name alone never tells them
 * apart. The machine's type does, and the end of its ID where that is equal.
 */
export function labelsOf(
  machines: readonly MachineFact[],
  server: string | undefined,
  sources: Sources,
): ReadonlyMap<string, Label> {
  const rows = machines.filter(mayRead).map((row) => {
    if (row.machine === server) {
      const name = serverName(row.name);
      const label = { name: name === SERVER ? "Pi server" : name };
      return { id: row.machine, label: { ...label, source: undefined } };
    }
    const type = tidy(sources.get(row.machine) ?? "") || "Unknown type";
    // Another machine must not pass for the server or for the device in hand.
    // A name that already ends in its type doesn't get it twice.
    const name = GENERIC.has(lookOf(row.name))
      ? "Unnamed"
      : withoutType(tidy(row.name), type);
    const source = lookOf(name) === lookOf(type) ? undefined : type;
    return { id: row.machine, label: { name, source } };
  });
  const count = new Map<string, number>();
  for (const { label } of rows) {
    const look = lookOf(textOf(label));
    count.set(look, (count.get(look) ?? 0) + 1);
  }
  const withId = ({ name, source }: Label, id: string): Label => ({
    name,
    source: source === undefined ? id : `${source} · ${id}`,
  });
  const longest = Math.max(SHORTEST_ID, ...rows.map(({ id }) => id.length));
  for (let length = SHORTEST_ID; length <= longest; length += 1) {
    const labels = rows.map(({ id, label }) =>
      count.get(lookOf(textOf(label))) === 1
        ? label
        : withId(label, id.slice(-length)),
    );
    const looks = new Set(labels.map((label) => lookOf(textOf(label))));
    if (looks.size === rows.length)
      return new Map(rows.map(({ id }, at) => [id, labels[at]!]));
  }
  // A name spells out another machine's whole label. IDs are unique and have
  // no spaces, so a full one in front can't be imitated.
  return new Map(
    rows.map(({ id, label }) => [id, { name: `${id} · ${label.name}`, source: label.source }]),
  );
}

/** One row of a machine list. */
export type Choice = {
  readonly machine: string;
  readonly label: Label;
  readonly server: boolean;
  readonly chosen: boolean;
  /**
   * Roam's last connection failed. It can still be chosen: only a new attempt
   * clears this, and choosing never moves you to another machine.
   */
  readonly offline: boolean;
  /** Why it can't be chosen. */
  readonly blocked: string | undefined;
};

/** Machines only, the Pi server first, then by label. */
export function choicesOf(
  machines: readonly MachineFact[],
  server: string | undefined,
  sources: Sources,
  chosen: string | undefined,
): readonly Choice[] {
  const labels = labelsOf(machines, server, sources);
  return machines
    .filter(mayRead)
    .map((row): Choice => ({
      machine: row.machine,
      label: labels.get(row.machine)!,
      server: row.machine === server,
      chosen: row.machine === chosen,
      offline: row.status !== "ready",
      blocked:
        row.access !== "use"
          ? "You can see it but not use it."
          : row.agentsWork
            ? undefined
            : "Agents can't work on it here.",
    }))
    .sort(
      (a, b) =>
        Number(b.server) - Number(a.server) ||
        textOf(a.label).localeCompare(textOf(b.label)),
    );
}
