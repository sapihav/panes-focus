// Which route this window uses, read only from the address it was loaded from.
// Roam opens its socket on location.origin, so the page and its connection
// share one route. Paths, queries and names never take part.
export type Route = "tailscale" | "radius" | "local" | "custom" | "unknown";
export type Connection = "connected" | "connecting" | "waiting";

const TAILSCALE = /^(?:[a-z0-9-]+\.){2,}ts\.net$/;
// Radius serves each Pi at https://<label>.rdtun.com.
const RADIUS = /^[a-z0-9-]+\.rdtun\.com$/;
const LOOPBACK =
  /^(?:(?:[a-z0-9-]+\.)*localhost|127(?:\.\d{1,3}){3}|\[::1\])$/;

export function routeOf({
  protocol,
  hostname,
}: {
  protocol: string;
  hostname: string;
}): Route {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if ((protocol !== "https:" && protocol !== "http:") || !host)
    return "unknown";
  if (LOOPBACK.test(host)) return "local";
  // Without TLS nothing confirms who answers for the name.
  if (protocol === "https:") {
    if (TAILSCALE.test(host)) return "tailscale";
    if (RADIUS.test(host)) return "radius";
  }
  return "custom";
}

export const routes: Record<Route, { label: string; detail: string }> = {
  tailscale: {
    label: "Tailscale",
    detail:
      "This window uses a Tailscale address (ts.net). The page can't tell whether traffic goes directly between devices, through a Tailscale relay or through a public Funnel.",
  },
  radius: {
    label: "Radius",
    detail:
      "This window uses a Radius address (rdtun.com). Traffic goes through Radius.",
  },
  local: {
    label: "Local",
    detail:
      "This window uses a loopback address on this device. Pi may be running here or behind a tunnel. The page can't tell which.",
  },
  custom: {
    label: "Custom",
    detail:
      "This isn't a recognized Tailscale or Radius address, so the route can't be confirmed.",
  },
  unknown: {
    label: "Unknown",
    detail: "The page has no web address to identify a route from.",
  },
};

export const connections: Record<
  Connection,
  { label: string; detail: string }
> = {
  connected: {
    label: "Connected",
    detail:
      "The page has an open connection to Pi. A network drop can take a moment to show here.",
  },
  connecting: {
    label: "Connecting",
    detail:
      "The page isn't connected yet. It is trying this address and won't switch routes.",
  },
  waiting: {
    label: "Offline",
    detail:
      "The page isn't connected. It will retry this address and won't switch routes.",
  },
};
