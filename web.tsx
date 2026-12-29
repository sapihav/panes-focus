import { useLayoutEffect, useEffect, useRef, useState } from "react";
import {
  defineFacet,
  type Context,
  isChordError,
  Translations,
  RolePlaces,
  PI_WORKSPACE,
  sessionOf,
  type SessionId,
  Workspace,
  type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
  AgentConversation,
  SessionWorkspace,
} from "@earendil-works/pi-roam/v1/sessions";
import {
  PageConnection,
  pageHold,
  useRegistry,
  useHeld,
  usePreHold,
  Components,
  componentOf,
  useWorkspace,
  useAction,
  useSheet,
  appView,
  AppsIcon,
  ErrorLine,
  NotAvailable,
} from "@earendil-works/pi-roam/v1/web";
import { useChrome } from "@earendil-works/pi-roam/v1/web/chrome";
import { useMainConversation } from "@earendil-works/pi-roam/v1/web/sessions";
import {
  ComposerFooterView,
  composerPart,
  preHoldSessionComposer,
  SessionComposer,
  Transcript,
  useMarkRead,
  type SessionComposerHandle,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { BesideSend, ComposerFooter, FocusComposer } from "./composer.tsx";
import { NewSession, type Outcome } from "./new-session.tsx";
import { focusPlugin } from "./plugin.ts";
import { RouteHold, RouteStatus } from "./route-status.tsx";
import { CREATING, isRefusal, projectOf, REFUSED, UNKNOWN } from "./start.ts";
import {
  Button,
  Empty,
  Skeleton,
  PanelsTopLeft,
  SquarePen,
  ChevronLeft,
  ChevronRight,
  ArrowUpRight,
  RefreshCw,
  Unplug,
  MessagesSquare,
} from "./ui.tsx";
import { WhereControls } from "./where.tsx";
import s from "./focus.module.css";
const messages = focusPlugin.messages({ en: { title: "Panes — Focus" } });
export default defineFacet((_, self) => {
  self.contribute(Translations, messages.translations);
  appView(self, {
    id: focusPlugin.app("desk"),
    title: messages.message("title"),
    icon: AppsIcon,
    chrome: "app",
    component: Focus,
  });
  pageHold(self, RouteHold);
  // In every session's composer, Coding's too. Roam's computer icon goes only
  // where these stand in its place.
  composerPart(self, {
    slot: "footer",
    part: focusPlugin.id("where"),
    component: WhereControls,
  });
  composerPart(self, {
    slot: "controls",
    part: focusPlugin.id("send"),
    component: BesideSend,
  });
  self.contribute(Components, [
    componentOf(ComposerFooterView, ComposerFooter, { replaces: true }),
  ]);
});
const places = {
  under: PI_WORKSPACE,
  kind: SessionWorkspace.name,
  containers: false,
  makes: "",
  activity: true,
};
const key = "panes.focus.selected";
function Focus() {
  useChrome(false);
  // Roam resolves its transcript and popup color tokens on the document root.
  // Restore the host preference when leaving Focus, without changing settings.
  useLayoutEffect(() => {
    const { dataset } = document.documentElement;
    let previous = dataset.colorScheme;
    // The host can finish loading the user's preference after this view mounts.
    const observer = new MutationObserver(() => {
      if (dataset.colorScheme === "dark") return;
      previous = dataset.colorScheme;
      dataset.colorScheme = "dark";
    });
    observer.observe(document.documentElement, {
      attributeFilter: ["data-color-scheme"],
    });
    dataset.colorScheme = "dark";
    return () => {
      observer.disconnect();
      if (dataset.colorScheme !== "dark") return;
      if (previous === undefined) delete dataset.colorScheme;
      else dataset.colorScheme = previous;
    };
  }, []);
  const connection = useRegistry(PageConnection);
  const offline = connection === "waiting" || connection === "connecting";
  const list = useHeld(RolePlaces, places, ["list"]);
  const root = useWorkspace(PI_WORKSPACE, ["info"]);
  const make = root.kind === "ready" ? root.held.can.make : undefined;
  // Global's real ID. Sessions name their parents by it.
  const global =
    root.kind === "ready" ? root.held.data.info.workspace : undefined;
  const action = useAction();
  const sheet = useSheet();
  const [failure, setFailure] = useState<string>();
  const rows =
    list.kind === "ready"
      ? [...list.held.data.list.rows].sort(
          (a, b) =>
            (a.activity?.madeAt ?? 0) - (b.activity?.madeAt ?? 0) ||
            a.workspace.localeCompare(b.workspace),
        )
      : [];
  const [selected, select] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem(key);
    } catch {
      return null;
    }
  });
  // Warm the remembered workspace while the list loads. Only mount a chat
  // once the live list confirms membership, and always use its live main.
  const preHold = usePreHold();
  useEffect(() => {
    if (selected && list.kind === "loading")
      preHold(Workspace, { workspace: selected as WorkspaceId }, ["activity"]);
  }, [selected, list.kind, preHold]);
  const active = selected ?? rows.at(-1)?.workspace;
  const index = rows.findIndex((r) => r.workspace === active);
  const current = rows[index];
  function label(row: (typeof rows)[number]) {
    const title = row.name || "Untitled";
    return rows.some((other) => other !== row && other.name === row.name)
      ? title + " · " + row.workspace.slice(-5)
      : title;
  }
  const nav = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!active) return;
    select(active);
    try {
      sessionStorage.setItem(key, active);
    } catch {}
  }, [active]);
  // A narrower window or a renamed neighbor can move the selection out of view.
  useEffect(() => {
    const strip = nav.current;
    if (!strip) return;
    const reveal = () =>
      strip
        .querySelector("[aria-pressed=true]")
        ?.scrollIntoView({ inline: "center", block: "nearest" });
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(strip);
    for (const item of strip.children) observer.observe(item);
    return () => observer.disconnect();
  }, [active, index, rows.length]);
  const canCreate = make && global && !action.pending && !offline;
  // The dialog focuses its first choice while mounting, too early for it to
  // note what had focus before. Give focus back here.
  const opener = useRef<Element | null>(null);
  const dialogOpen = sheet.isOpen("new");
  useEffect(() => {
    if (dialogOpen || !opener.current) return;
    if (opener.current instanceof HTMLElement) opener.current.focus();
    opener.current = null;
  }, [dialogOpen]);
  function open() {
    if (!canCreate) return;
    setFailure(undefined);
    opener.current = document.activeElement;
    sheet.open("new");
  }
  async function create(
    make: (context: Context) => Promise<{ workspace: WorkspaceId }>,
  ): Promise<Outcome> {
    let refused = false;
    const result = await action.run(async (context) => {
      try {
        return await make(context);
      } catch (error) {
        refused = isChordError(error) && isRefusal(error);
        throw error;
      }
    });
    if (result.kind === "done") {
      select(result.value.workspace);
      sheet.close();
      return { kind: "made" };
    }
    if (result.kind === "failed" && refused) {
      // Roam's reason can name the place, and only the dialog can tell whether
      // you may still see that. A closed one leaves the bare fact.
      if (!sheet.isOpen("new")) setFailure(REFUSED);
      return { kind: "refused", error: result.error };
    }
    setFailure(UNKNOWN);
    return { kind: "unknown" };
  }
  function move(step: number) {
    if (rows.length && !action.pending)
      select(
        rows[(index < 0 ? 0 : index + step + rows.length) % rows.length]
          .workspace,
      );
  }
  useEffect(() => {
    function handle(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey ||
        document.querySelector("[role=dialog],[role=menu],[role=listbox]")
      )
        return;
      const target = e.target as HTMLElement;
      if (
        target.closest(
          "input,textarea,[contenteditable=true],[role=textbox]",
        ) &&
        !e.altKey
      )
        return;
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        move(e.key === "ArrowLeft" ? -1 : 1);
      }
    }
    window.addEventListener("keydown", handle, true);
    return () => window.removeEventListener("keydown", handle, true);
  });
  return (
    <main className={s.scene}>
      <div className={s.hostRow} aria-hidden="true" />
      <div className={s.frame}>
        <header className={s.header}>
          <a href="/?app=pi.home.app" aria-label="Roam" title="Open Pi Roam">
            <PanelsTopLeft /> Roam <ArrowUpRight />
          </a>
          <span className={s.divider}>/</span>
          <strong>{current ? label(current) : "Focus"}</strong>
          <RouteStatus showState />
          <Button
            variant="outline"
            disabled={!canCreate}
            onClick={open}
            aria-haspopup="dialog"
            aria-label="Create session"
            title="New session"
          >
            <SquarePen />
            <span>New session</span>
          </Button>
        </header>
        {failure && !dialogOpen && <div role="alert">{failure}</div>}
        {offline && current && (
          <div className={s.banner} role="status">
            Reconnecting to Roam… <Retry />
          </div>
        )}
        {action.pending && !dialogOpen ? (
          <Empty>{CREATING}</Empty>
        ) : current ? (
          <Chat key={current.workspace} id={sessionOf(current.workspace)} />
        ) : list.kind !== "ready" ? (
          <Pending offline={offline} failed={list.kind !== "loading"} />
        ) : rows.length ? (
          <Empty>
            <MessagesSquare />
            <strong>Select a conversation</strong>
            <span>Choose a session below to continue.</span>
          </Empty>
        ) : (
          <Empty>
            <MessagesSquare />
            <strong>Start a conversation</strong>
            <Button onClick={open} disabled={!canCreate} aria-haspopup="dialog">
              <SquarePen />
              New session
            </Button>
          </Empty>
        )}
        {(rows.length > 1 || (!current && rows.length === 1)) && (
          <nav aria-label="Sessions" className={s.rail}>
            <Button
              variant="ghost"
              onClick={() => move(-1)}
              disabled={rows.length < 2}
              aria-label="Previous session"
            >
              <ChevronLeft />
            </Button>
            <div ref={nav} className={s.items}>
              {rows.map((r, i) => (
                <Button
                  variant="ghost"
                  disabled={action.pending}
                  key={r.workspace}
                  aria-pressed={i === index}
                  title={r.name + " · " + r.workspace.slice(-6)}
                  onClick={() => select(r.workspace)}
                >
                  <span>{label(r)}</span>
                  {r.activity && r.activity.attention !== "none" && (
                    <i
                      data-state={r.activity.attention}
                      aria-label={r.activity.attention}
                      title={r.activity.attention}
                    />
                  )}
                </Button>
              ))}
            </div>
            <Button
              variant="ghost"
              onClick={() => move(1)}
              disabled={rows.length < 2}
              aria-label="Next session"
            >
              <ChevronRight />
            </Button>
          </nav>
        )}
      </div>
      {global && dialogOpen && (
        <NewSession
          global={global}
          project={projectOf(current, global)}
          offline={offline}
          create={create}
          onClose={sheet.close}
        />
      )}
    </main>
  );
}
function Chat({ id }: { id: SessionId }) {
  const hold = useMainConversation(id);
  const main = hold.kind === "ready" ? hold.main : undefined;
  const feed = useHeld(
    AgentConversation,
    main === undefined ? undefined : { session: id, conversation: main },
    [],
  );
  // Match Roam's session screen. Load model choices while waiting for Send.
  const preHold = usePreHold();
  useEffect(() => {
    if (main !== undefined) preHoldSessionComposer(preHold, id, main);
  }, [preHold, id, main]);
  const composer = useRef<SessionComposerHandle>(null);
  const { onShown, error } = useMarkRead(id);
  const failure = [hold, feed].find((state) => state.kind === "failed");
  if (failure?.kind === "failed")
    return (
      <div className={s.empty}>
        <ErrorLine text={failure.error} />
        <Retry />
      </div>
    );
  if (hold.kind === "unavailable" || feed.kind === "unavailable")
    return (
      <div className={s.empty}>
        <NotAvailable />
      </div>
    );
  if (main === undefined || feed.kind !== "ready")
    return <Pending conversation />;
  return (
    <section className={s.chat}>
      {error && <div role="alert">{error}</div>}
      <Transcript
        session={id}
        conversation={main}
        onShown={onShown}
        onPickModel={() => composer.current?.pickModel()}
        onQuote={(q) => composer.current?.quote(q)}
      />
      {feed.held.can.send ? (
        <FocusComposer key={main}>
          <SessionComposer ref={composer} session={id} conversation={main} />
        </FocusComposer>
      ) : (
        <p>Read only</p>
      )}
    </section>
  );
}

function Retry() {
  return (
    <Button variant="outline" onClick={() => window.location.reload()}>
      <RefreshCw />
      Retry
    </Button>
  );
}
function Pending({
  offline = false,
  failed,
  conversation = false,
}: {
  offline?: boolean;
  failed?: boolean;
  conversation?: boolean;
}) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 8000);
    return () => clearTimeout(timer);
  }, []);
  if (conversation)
    return (
      <div role="status" className={s.empty}>
        {slow
          ? "Still waiting for Roam. This conversation will open automatically."
          : "Opening conversation…"}
        {slow && <Retry />}
      </div>
    );
  if (!failed && !slow && !offline)
    return (
      <div
        className={s.loading}
        role="status"
        aria-label="Loading conversations"
      >
        <Skeleton />
        <Skeleton />
        <Skeleton />
      </div>
    );
  return (
    <Empty role="status">
      <Unplug />
      <strong>{offline ? "Connection lost" : "Sessions unavailable"}</strong>
      <span>
        {location.hostname === "focus.localhost"
          ? "Reopen Pi Focus.command on your Desktop, then retry."
          : "Check the Pi Roam connection and try again."}
      </span>
      <Retry />
    </Empty>
  );
}
