# New session: where it starts

Since Focus 0.1.6, **New session** opens a dialog that shows the parent workspace and folder. Nothing is made until you confirm. Enter confirms and Escape closes.

The Pi server is the machine that runs Roam. Roam calls it This device, which on a phone reads as the phone. Focus says "the Pi server" when the name is blank or still This device, and otherwise uses the name you gave it. Without Use or Read on it you see only "the Pi server", also in the reason.

Workspaces go by the name Roam's page gives them (`useNames().place`). The top one reads Global, never its stored name.

## Choices

| Choice                  | Parent                                                            | Location sent                                                                                                         |
| ----------------------- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Global (selected first) | Global                                                            | Global's own default, on the machine it names. With no visible default, or a scratch default that names no machine, a new empty scratch folder on the Pi server. A scratch default that names a machine makes the folder there |
| New in _name_           | The direct parent of the open conversation, unless that is Global | That workspace's own default only, on the machine it names                                                            |
| Choose a machine and folder | Global | The folder picked on the machine you chose |

The third choice lists machines by name, the Pi server first and selected, and then asks for a folder on the one you chose. Other machines carry their type as well, as in [Machine and folder](machine-and-folder.md). A machine whose last connection failed can be chosen, because opening its folders is what connects to it again. Changing the machine drops the folder for good. So does losing Use of it or agents' Work there.

Focus never selects **New in** by itself. Opening or restoring a conversation doesn't change the first choice.

## Types

`start.ts` holds the rules and imports nothing, so Node can test it alone.

- `Place`: `{ kind: "folder", location: { machine, folder } }` or `{ kind: "scratch", machine }`. The shape of Roam's `LocationChoice`, never null.
- `Facts`: what Roam says now about one parent. Each part is loading, failed, unavailable or ready.
- `Plan`: `wait`, `pick` (no folder chosen yet), `blocked` with a reason, or `ready` with the parent and the exact `Place`.
- `decide(seen, plan)`: `create` only when the plan is the one already shown.
- `sessionInput(plan)`: `{ shared: false, nameFromFirstMessage: true, location }`.

## What it reads

All reads are live and start when the dialog opens. They end when it closes.

| Data                                                 | API                                                                          |
| ---------------------------------------------------- | ---------------------------------------------------------------------------- |
| Global's real ID and name                            | `useWorkspace(PI_WORKSPACE, ["info"])`, held by Focus                        |
| Parent, right to make a session                      | `useWorkspace(id, ["info"])`, `can.make`, `can.present.makes` with `mayMake` |
| Defaults, including ones you can manage but not read | `useManagedThings(id, { kind: SessionDefaultsKind })`                        |
| The default's value                                  | `useThing(SessionDefaultsKind, id, thing, ["defaults"])`                     |
| The Pi server's ID                                   | `useThings(id, { kind: ThisDevice })`                                        |
| Use, agents' Work, last known status | `useMachines(id)` |
| Each machine's type | `useThings(id, { kind: Machine })`, `useNames().kind` |
| Folders | `FolderPicker`, mounted only after you ask, with the ID of the machine you chose |

`useMachines` lists machine rows the server already has. Focus asks no other machine for its home or files until you open its folders.

## What it writes

One call, `makeWorkspace`, on the parent shown. Focus writes no defaults, moves no session and stores no draft of this dialog. The choice lives in the open dialog, so tabs don't share it and closing discards it.

## When it refuses

- Anything still loading, failed or unavailable.
- A default you can't read, one held back by policy or one whose plugin is missing.
- A **New in** parent with no default of its own. An inherited default is not used.
- No Use for you, no Work for agents, a machine that is gone or whose last connection failed, or no right to make a session there. This goes for a default's machine as for a chosen one. Focus never puts the Pi server in its place.

If the place changes while the dialog is open, the next press accepts the new place and creates nothing. A second press creates the session. A folder belongs to the machine it was picked on and is never used on another.

While a session is being created the dialog shows only "Creating session…". Access can end meanwhile, so no parent, folder or server name is kept from before. If the answer is lost the message names no place either. After a refusal the live choices return. Roam's reason shows only while the same place is still the live one, and never on the page after the dialog was closed.

## Limits

- The checks and `makeWorkspace` are separate steps. Roam checks the folder and your Use again when it makes the session. It doesn't recheck agents' Work, so that can change in between.
- `makeWorkspace` takes no request key. If the answer is lost, Focus says the session may exist and never retries. Open the dialog again to make another.
- A default you can neither read nor manage isn't listed for you at all. Focus then sees no default and offers the scratch folder, which it shows before creating.
- A missing default folder shows up as Roam's refusal after you confirm.
- Roam's own error texts and folder picker are shown as they are and may still say This device.
- Coding's own New screen isn't changed. Its defaults and fallback are Roam's, and it can choose a place by itself.
- A session can be moved after it is made. See [Machine and folder](machine-and-folder.md).

## Hooks for tests

| Selector                                                  | Meaning                                                                                          |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `[aria-label="Create session"]`                           | The header button that opens the dialog                                                          |
| `[data-panes-start]`                                      | The open dialog's form. Its value is `wait`, `pick`, `blocked`, `ready`, `creating` or `unknown` |
| `[data-panes-start-choice]`                               | A choice: `global`, `project` or `folder`                                                        |
| `[data-panes-start-state]`                                | On each choice: `wait`, `pick`, `blocked` or `ready`                                             |
| `[data-panes-start-machine]`, `[data-panes-start-folder]` | The machine ID and full folder path of a ready choice. A scratch folder has no path yet          |
| `[data-panes-start-machines]` | The machine radios. Each value is a machine ID |
| `[data-panes-start-pick]` | Change the picked folder. The first pick is the submit button |
| `[data-panes-start-confirm]`                              | The submit button                                                                                |
| `[data-panes-start-changed]`                              | The notice that the place changed                                                                |

## Verification

1. `npm test` covers the rules in `start.ts`: every refusal, no fallback, change detection, the exact input and which errors are certain.
2. Type check with the SDK and React types of the tested build.
3. In a disposable Pi with a test provider:
   - Open the dialog and press Escape. No session is made.
   - Press Enter twice quickly. One session is made in the place shown.
   - Repeat with no default, a local default, a default on another machine (usable, unlisted and with a failed connection) and a hidden or unreadable default.
   - Reload on a project session. Global is still selected. Create with **New in** and check the folder. Remove the project's default and check that the choice is blocked.
   - Pick a folder. Check that no `Files` hold exists before the picker opens and that only the chosen machine is asked.
   - Choose another machine, break its connection and remove it. The dialog must block and never select the Pi server.
   - Change the default while the dialog is open. The first press must create nothing.
   - Hold a creation open. The dialog must show no place, also for choices you didn't pick. Revoke the project meanwhile, then test a refusal and a lost answer. Neither may name the project or its folder.
   - Drop the connection during creation. Check the wording and that nothing is sent again.
   - Repeat with the light OS preference, at a narrow width and by keyboard alone.
