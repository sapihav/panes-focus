import assert from "node:assert/strict";
import { test } from "node:test";
import { type Route, routeOf } from "./route.ts";

const cases: Record<Route, string[]> = {
  tailscale: [
    "https://pi.example.ts.net/",
    "https://PI.Example.TS.net:8443/?app=panes.focus.desk",
    "https://pi.example.ts.net./",
  ],
  radius: ["https://abc123.rdtun.com/", "https://abc123.rdtun.com/at/w/ws"],
  local: [
    "http://127.0.0.1:8799/",
    "http://localhost:8799/",
    "http://focus.localhost:8799/",
    "http://[::1]:8799/",
    "https://localhost/",
  ],
  custom: [
    // The route can't be claimed by a path, query, fragment or user name.
    "https://pi.example.com/abc.rdtun.com?route=radius&host=pi.example.ts.net#radius",
    "https://abc.rdtun.com@pi.example.com/",
    // Lookalikes and bare parent domains.
    "https://pi.example.ts.net.example.com/",
    "https://abc.rdtun.com.example.com/",
    "https://evilrdtun.com/",
    "https://pi.evilts.net/",
    "https://rdtun.com/",
    "https://a.b.rdtun.com/",
    "https://ts.net/",
    "https://example.ts.net/",
    "https://localhost.example.com/",
    "https://127.0.0.1.example.com/",
    // Radius's own site isn't a Pi's address.
    "https://radius.earendil.com/pi/org/server",
    // No TLS, or an address that only might belong to Tailscale.
    "http://pi.example.ts.net/",
    "http://abc.rdtun.com/",
    "http://100.64.0.1:8799/",
    "http://pi:8799/",
    "http://192.168.1.10:8799/",
  ],
  unknown: ["about:blank", "file:///tmp/index.html", "data:text/html,hi"],
};

for (const [route, urls] of Object.entries(cases))
  for (const url of urls)
    test(`${url} is ${route}`, () => {
      assert.equal(routeOf(new URL(url)), route);
    });
