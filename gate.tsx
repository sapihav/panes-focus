// Keeps a session's composers from sending while a move is unconfirmed. Roam
// has no public way to wrap its composer or its send, and Enter doesn't ask
// whether Send is disabled. So this stops the presses on their way, by the
// data attributes Roam's composer has. They are no documented API, so
// test/composer.test.tsx presses all of them in Roam's own composer.
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { lit, nullable, num, obj, str, union } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
  PageConnection,
  plugin,
  slotOf,
  useHost,
  usePageSlot,
  useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import {
  useConversationLocation,
  useSessionAgent,
} from "@earendil-works/pi-roam/v1/web/sessions";
import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { Read } from "./machines.ts";
import {
  accept,
  answered,
  blocks,
  type Hold,
  type Mark,
  markOf,
  type Row,
  settle,
  type Spot,
  type View,
  wakeOf,
} from "./moves.ts";
import { read } from "./use-machines.ts";
import type { Chosen } from "./where.ts";
import "./gate.module.css";

const focus = plugin("panes.focus");
/** This page's holds, whole. Undefined until the page has one of its own. */
const Holds = focus.pageSlot<Hold | null | undefined>("move", {
  initial: undefined,
});
/** Stored, so a reload in the middle of a move doesn't free Send. */
const Marks = focus.pageSlot<Mark | null>("move-mark", {
  initial: null,
  stored: {
    version: 1,
    schema: nullable(
      obj({
        id: str(),
        conversation: str(),
        phase: union([
          lit("moving"),
          lit("settling"),
          lit("unsure"),
          lit("accepted"),
        ]),
        since: num(),
      }),
    ),
  },
});

/** The hold of `session`, and how to change it, in memory and in storage. */
function useHold(session: SessionId) {
  const [held] = usePageSlot(Holds, session);
  const [mark] = usePageSlot(Marks, session);
  const host = useHost();
  const set = useCallback(
    (change: (before: Hold | null) => Hold | null) => {
      const holds = slotOf(host, Holds, session);
      const marks = slotOf(host, Marks, session);
      const held = holds.read();
      const before = held === undefined ? marks.read() : held;
      const next = change(before);
      if (next === before) return;
      holds.set(next);
      if (next) marks.set(markOf(next));
      else marks.remove();
    },
    [host, session],
  );
  return [held === undefined ? mark : held, set] as const;
}

/** Requests this page waits for. After a reload there are none. */
const asking = new Set<string>();
const WORKER = ["conversations", "main"] as const;

/** Whether `session` may send, and how to say that a move is under way. */
export function useGate(
  session: SessionId,
  conversation: ConversationKey | undefined,
) {
  const [stored, set] = useHold(session);
  const connected = useRegistry(PageConnection) === "connected";
  const own = useConversationLocation(session, conversation);
  const key = own.kind === "ready" ? own.key : conversation;
  // A hold is judged by the conversation it moves, also in another one's
  // composer: subagents can follow the main one.
  const about = (stored?.conversation as ConversationKey | undefined) ?? key;
  const location = useConversationLocation(session, about);
  const agent = useSessionAgent(session, WORKER);
  const rows: Read<readonly Row[]> = read(
    agent,
    ({ held }: Extract<typeof agent, { kind: "ready" }>) =>
      held.data.conversations.rows,
  );
  const main = agent.kind === "ready" ? agent.held.data.main : undefined;
  const chosen = read(
    location,
    ({ chosen }: Extract<typeof location, { kind: "ready" }>): Chosen => chosen,
  );
  const view: View = {
    conversation: about,
    connected,
    chosen,
    worker: read(
      rows,
      ({ value }: Extract<typeof rows, { kind: "ready" }>) =>
        value.find((row) => row.conversation === about)?.location,
    ),
  };
  const next = (before: Hold | null) =>
    // Another composer may have put its own there since this one rendered.
    before && before.conversation !== about
      ? before
      : settle(before, view, !!before && asking.has(before.id), Date.now());
  // Judged while rendering, so no frame shows the new place with Send free.
  const hold = next(stored);
  useLayoutEffect(() => {
    if (hold !== stored) set(next);
  });
  const [, tick] = useState(0);
  const until = wakeOf(hold);
  useEffect(() => {
    if (until === undefined) return;
    const wait = Math.max(0, until - Date.now()) + 1;
    const timer = setTimeout(() => tick((n) => n + 1), wait);
    return () => clearTimeout(timer);
  }, [until]);
  return {
    hold,
    blocked: blocks(hold),
    /** Two requests at once could land in either order. */
    waiting: !!hold && asking.has(hold.id),
    rows,
    main: main ?? undefined,
    release: () => set((before) => accept(next(before), readyOf(chosen))),
    /**
     * Blocks at once, before the request goes out. What it returns takes the
     * answer, also when the composer is long gone.
     */
    start(of: ConversationKey, to: Spot) {
      // Not randomUUID, which a page over plain HTTP doesn't have.
      const id = `${Date.now()}-${Math.random()}`;
      asking.add(id);
      const { machine, folder } = to;
      set(() => ({
        id,
        conversation: of,
        phase: "moving",
        to: { machine, folder },
        since: Date.now(),
      }));
      return (
        answer:
          | { readonly kind: "placed"; readonly at: Chosen }
          | { readonly kind: "refused" | "lost" },
      ) => {
        asking.delete(id);
        const now = Date.now();
        set((before) =>
          answered(
            before,
            id,
            answer.kind === "placed" ? { ...answer, now } : answer,
          ),
        );
      };
    },
  };
}
const readyOf = (chosen: Read<Chosen>): Chosen =>
  chosen.kind === "ready" ? chosen.value : null;

const FIELD = "[data-message]";
const SEND = "[data-composer-send]";
/** Send's menu, which Roam draws at the end of the page, not in the composer. */
const MENU = "[data-composer-send-menu]";
/** The Send whose menu is open. Such a menu is modal, so there is only one. */
const OPENER = `[data-popup-open] ${SEND}`;
/** Tab leaves the field. Escape closes a popup, or stops Pi. */
const PASS = new Set(["Tab", "Escape"]);
const KEYS = ["keydown", "keyup"] as const;
/** A menu's item also answers the release of the press that opened it. */
const PRESSES = [
  "pointerdown",
  "pointerup",
  "mousedown",
  "mouseup",
  "touchend",
  "click",
  "contextmenu",
] as const;

/**
 * Whether nothing the person chose has the focus: the page, or what holds the
 * whole composer, where a browser and Roam leave it once its element is gone.
 */
function focusLost(panel: Element): boolean {
  const active = document.activeElement;
  return !active || (active !== panel && active.contains(panel));
}

/**
 * Puts the caret back into the composer around `ref` after a move that started
 * there, once `ready`. Its sheet took the focus, and the control that opened it
 * is redrawn meanwhile, so nothing gets it back. Never when the person went
 * elsewhere, nor on a touch screen, where it would raise the keyboard. Answers
 * how to say that a move starts.
 */
export function useFocusBack(
  ref: RefObject<Element | null>,
  focus: () => void,
  { open, ready }: { readonly open: boolean; readonly ready: boolean },
): () => void {
  const [owed, setOwed] = useState(false);
  const back = useRef(focus);
  useEffect(() => {
    back.current = focus;
  });
  useEffect(() => {
    if (!owed || open) return;
    const elsewhere = ({ target }: Event) => {
      const panel = ref.current?.closest("[data-composer]");
      if (!(target instanceof Node && panel?.contains(target))) setOwed(false);
    };
    window.addEventListener("pointerdown", elsewhere, true);
    return () => window.removeEventListener("pointerdown", elsewhere, true);
  }, [ref, owed, open]);
  useEffect(() => {
    if (!owed || open || !ready) return;
    const until = Date.now() + 1000;
    const look = () => {
      const panel = ref.current?.closest("[data-composer]");
      const touch = matchMedia("(pointer: coarse)").matches;
      const lost = !!panel && !touch && focusLost(panel);
      if (lost) back.current();
      // A sheet that is closing keeps the focus a moment longer.
      if (lost || Date.now() >= until) setOwed(false);
    };
    look();
    const timer = setInterval(look, 50);
    return () => clearInterval(timer);
  }, [ref, owed, open, ready]);
  return useCallback(() => setOwed(true), []);
}

/**
 * Blocks text, Enter, Send and Send's menu for the composer around `ref` while
 * `on`. The draft stays as it is, and so do Stop, the pickers and these
 * controls. `focus` puts the caret back into the text.
 */
export function useBlockedSend(
  ref: RefObject<Element | null>,
  on: boolean,
  focus: () => void,
) {
  const back = useRef(focus);
  useEffect(() => {
    back.current = focus;
  });
  useLayoutEffect(() => {
    const panel = ref.current?.closest("[data-composer]");
    if (!on || !panel) return;
    let focused = panel.querySelector(FIELD)?.contains(document.activeElement);
    // Another composer's menu keeps working. One that nobody can be found for
    // is stopped, since it could be this one's.
    const ownsMenu = () => {
      const opener = document.querySelector(OPENER);
      return !opener || panel.contains(opener);
    };
    const sends = ({ target }: Event, inPanel: string) => {
      if (!(target instanceof Element)) return false;
      if (target.closest(MENU)) return ownsMenu();
      const part = target.closest(inPanel);
      return !!part && panel.contains(part);
    };
    const stop = (event: Event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const key = (event: Event) => {
      if (PASS.has((event as KeyboardEvent).key)) return;
      if (sends(event, `${FIELD}, ${SEND}`)) stop(event);
    };
    const press = (event: Event) => {
      const { target, type } = event;
      const inside = target instanceof Node && panel.contains(target);
      if (type === "pointerdown" && !inside) focused = false;
      if (sends(event, SEND)) stop(event);
    };
    // At the window, so before Roam's own handlers wherever they are.
    for (const type of KEYS) window.addEventListener(type, key, true);
    for (const type of PRESSES) window.addEventListener(type, press, true);
    // Out of reach for a pointer, the keyboard and a screen reader too, so no
    // press looks accepted. A press on the menu then closes it, as one beside
    // it does. Roam swaps Send and Stop, hence the observer.
    const held = new Map<HTMLElement, string | null>();
    const take = () => {
      const parts = [
        ...panel.querySelectorAll<HTMLElement>(`${FIELD}, ${SEND}`),
        ...(ownsMenu() ? document.querySelectorAll<HTMLElement>(MENU) : []),
      ];
      for (const each of parts) {
        if (held.has(each)) continue;
        held.set(each, each.getAttribute("aria-disabled"));
        each.inert = true;
        each.setAttribute("aria-disabled", "true");
      }
    };
    take();
    const observer = new MutationObserver(take);
    observer.observe(panel, { subtree: true, childList: true });
    panel.setAttribute("data-panes-held", "");
    return () => {
      observer.disconnect();
      for (const type of KEYS) window.removeEventListener(type, key, true);
      for (const type of PRESSES) window.removeEventListener(type, press, true);
      panel.removeAttribute("data-panes-held");
      for (const [each, before] of held) {
        each.inert = false;
        if (before === null) each.removeAttribute("aria-disabled");
        else each.setAttribute("aria-disabled", before);
      }
      // The browser took the caret away. Give it back unless the person went on.
      if (focused && panel.isConnected && focusLost(panel)) back.current();
    };
  }, [ref, on]);
}
