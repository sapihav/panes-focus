import { Popover } from "@earendil-works/elanor-react";
import {
  PageConnection,
  usePopup,
  useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { focusPlugin } from "./plugin.ts";
import { type Connection, connections, routeOf, routes } from "./route.ts";
import s from "./route-status.module.css";

/**
 * The indicator in Roam's title bar, on every page that draws one. Focus hides
 * that bar and places RouteStatus in its own header.
 */
export function RouteHold() {
  return (
    <TitleBarItem id={focusPlugin.id("route")}>
      <RouteStatus />
    </TitleBarItem>
  );
}

/**
 * The window's route and live state. `showState` adds the state as a word.
 * Roam's bar has its own word for it, and an item that grew as the connection
 * dropped could fold away just then, so there the mark alone changes.
 * Roam (or Focus's banner) announces changes, so this is no live region.
 */
export function RouteStatus({ showState = false }: { showState?: boolean }) {
  const popup = usePopup();
  const state: Connection = useRegistry(PageConnection) ?? "connecting";
  const route = routeOf(window.location);
  const { label, detail } = routes[route];
  const connection = connections[state];
  const name = `${label}, ${connection.label.toLowerCase()}`;
  return (
    <Popover.Root {...popup}>
      <Popover.Trigger
        className={s.status}
        aria-label={`${name}. Connection details`}
        title={name}
        data-panes-route={route}
        data-panes-connection={state}
      >
        <Mark state={state} />
        <span>{label}</span>
        {showState && <span className={s.state}>{connection.label}</span>}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner align="end" sideOffset={4}>
          <Popover.Popup className={s.details} data-panes-route-details="">
            <Popover.Title>
              {label} · {connection.label}
            </Popover.Title>
            {window.location.host && <code>{window.location.host}</code>}
            <Popover.Description>{detail}</Popover.Description>
            <p>{connection.detail}</p>
            <p>This doesn't check sign-in or model access.</p>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Full, half or crossed out, so the state never rests on color alone. */
function Mark({ state }: { state: Connection }) {
  return (
    <svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10">
      <circle
        cx="5"
        cy="5"
        r="4"
        fill={state === "connected" ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="1.5"
      />
      {state === "connecting" && (
        <path d="M5 1a4 4 0 0 1 0 8z" fill="currentColor" />
      )}
      {state === "waiting" && (
        <path d="M2.2 7.8l5.6-5.6" stroke="currentColor" strokeWidth="1.5" />
      )}
    </svg>
  );
}
