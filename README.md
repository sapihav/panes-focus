# Panes — Focus

A dark, keyboard-first carousel for Pi Roam sessions. Keep one conversation in view, switch without a sidebar and pick up the draft you left in each conversation.

## Install from a local folder

Tested with Pi Roam 1.10.0 build 202612211633. Install [Pi Roam](https://pi.dev/roam) and run `pi-roam` to start the default instance and sign in privately. Run these commands on the server from a directory where you want to keep the plugin.

```sh
git clone https://github.com/sapihav/panes-focus.git
cd panes-focus
pi-roam plugin check .
pi-roam plugin install "$PWD" --yes
pi-roam apply
```

Open **Panes — Focus** in the launcher or visit [Focus](http://127.0.0.1:8799/?app=panes.focus.desk) on the default port. Other devices need access to the same server. No client-side plugin install, npm install or build step is required. The server loads the local folder. After editing it run `pi-roam apply`. To uninstall from this folder, run `pi-roam plugin remove "$PWD"` and `pi-roam apply`. Your conversations belong to Roam.

## First conversation

In Roam, open Global settings and choose **+ New → Model provider**. Sign in with an existing provider. In Focus use **New session** and select a model under the input before sending. **New session** first shows where the session starts. Enter creates it and Escape closes the dialog. The session is private and takes its name from the first message.

- **Global** is selected first. It uses Global's default location, also when that is on another machine, or a new empty scratch folder on the Pi server when no default is visible.
- **New in** a project appears when the open conversation belongs to one. It uses only the project's own default.
- **Choose a machine and folder** lists your machines by name and then opens the folders of the one you chose. The session starts in Global.

Coding's own New screen is Roam's and isn't changed. It has its own defaults and can choose a place by itself.

The Pi server is the machine that runs Roam. Roam calls it This device until you rename it. Focus shows your name for it once you do. Focus names the exact place, so Roam never falls back to another machine or folder. If the place can't be read or used, Focus says why and creates nothing. [New session](docs/new-session.md) has the rules and limits.

- Click a title or a chevron. Left and Right wrap around the list. Inside the composer use Alt/Option with an arrow so ordinary arrows still move the caret.
- Enter sends and Shift+Enter inserts a line. Use Roam's model picker, attachments and stop button in the composer.
- The newest session opens first in a new tab. Older sessions stay on the left. Activity never reorders the carousel. Duplicate titles get a short ID. Teal marks work in progress and orange marks a failed run.
- Focus remembers selection per tab. Roam stores text drafts per conversation, user and browser. Wait for sends to appear before reloading. Uploads and unacknowledged sends can be lost on reload. Drafts do not travel between machines.
- Click **Roam** for the standard launcher, settings and other apps. This version shows main conversations only. It has no side pane for files or tools.

## Machine and folder

Under the input, **Machine** and **Folder** say where the conversation works, before you send. They replace Roam's computer icon in every session, also in Coding. The rest of Coding keeps its look.

- **Machine** lists machines only. The Pi server comes first. Every other machine shows its type too, so one computer you reach in two ways appears as two different rows.
- Choosing a machine moves nothing yet. You then choose a folder on it, and that moves the conversation.
- During a move the composer doesn't send, in Focus and in Coding. Your draft stays and Stop works. Sending returns once Pi reports that it works in the new place. If nobody confirms the move, the row says so and **Allow sending** leaves it to you.
- A machine whose last connection failed stays selected and is marked. Choosing it tries it again. Focus never switches to the Pi server by itself.

[Machine and folder](docs/machine-and-folder.md) has the rules and limits.

## Connection route

Each window shows the route it uses and whether it is connected. Focus shows it in the header. Other Roam pages show it in the title bar, so Home and the Mac app get it too. Select it for the address and an explanation.

| Label | Address the window was opened with |
| --- | --- |
| Tailscale | `https://` name under `ts.net` |
| Radius | `https://<label>.rdtun.com` |
| Local | `localhost`, `127.x.x.x` or `[::1]` |
| Custom | Any other web address |

A filled dot means connected, a half-filled dot connecting and a crossed-out ring offline. The route stays visible while a loaded page is offline. Neither Focus nor this label switches routes for you.

- The label comes from the address alone. Tailscale traffic may be direct, relayed or public through Funnel, and a local address may lead to a tunnel. A tailnet IP, a short machine name or plain HTTP shows as Custom. So does a self-hosted Radius gateway.
- The dot follows Roam's page connection. A network drop can take a moment to show. It says nothing about sign-in or model access.
- A page that never loaded can't show the label. The Mac app's waiting screen and the browser's error page belong to them, not to this plugin.
- On other Roam pages the label is a title bar item. If the bar runs out of room, Roam moves it into the ⋯ menu. Views that fill the whole page and apps that hide the title bar don't show it. Keeping it out of ⋯ would mean replacing the title bar for every plugin, so Focus doesn't.

## Check a build

Run `npm test` for the address, starting place and machine rules. It needs Node 24 or newer and no install. The page tests in `test/` run on Roam's page stand-ins. [Machine and folder](docs/machine-and-folder.md#verification) says how.

Use a disposable named Pi with a test provider. Make two sessions and send distinct messages. Check both replies, switch with Alt+Left during a draft, then use the next button and reload. Check the draft and transcript in each session. Try a session without a model and verify its failure marker and model picker. Repeat at a narrow viewport.

The plugin uses Roam's web API and declares the matching SDK version for development. For strict checking, use the SDK and React types shipped with the tested build and run TypeScript against tsconfig.json. The matching SDK release was unavailable on npm during testing.

## Interface and recovery

Focus adapts [shadcn/ui](https://ui.shadcn.com/) New York buttons, loading placeholders and empty states to Roam's CSS modules, with [Lucide](https://lucide.dev/) icons. License notices are in THIRD_PARTY.md. The session strip appears when there is another conversation to switch to.

Since 0.1.7, the input is one round field that grows with the text. Roam still supplies the field, drafts, attachments, model picker, Stop and Send. On a narrow screen the model stays below the field.

Since 0.1.6, **New session** shows the parent and folder before it creates anything. Earlier versions created the session at once and let Roam pick the folder.

In 0.1.3, a reload starts loading the remembered workspace alongside the session list. Focus checks membership before opening it and uses the current main conversation from Roam. Model choices load alongside the conversation permissions. A failed request shows Roam’s error. A slow request stays open.

If the connection drops, Roam attempts to reconnect. If the list or conversation still hasn't loaded after eight seconds, Focus offers Retry. Retry reloads the page. Wait for in-flight messages to settle when possible and check the transcript before resending.

If the composer opens but a reply fails, read the provider error before retrying. A model in the picker confirms that it is listed. It can still require account authorization. For a Radius 403 mentioning updated terms, an organization owner or admin must review the terms at the link in the error.

## License

[MIT](LICENSE). See [third-party notices](THIRD_PARTY.md) for the UI components and icons.
