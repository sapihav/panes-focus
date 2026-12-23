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

In Roam, open Global settings and choose **+ New → Model provider**. Sign in with an existing provider. In Focus use **New session** and select a model under the input before sending. A new private session starts in Global and takes its name from the first message. Use Roam's Coding app to create project-specific sessions, then open them in Focus.

- Click a title or a chevron. Left and Right wrap around the list. Inside the composer use Alt/Option with an arrow so ordinary arrows still move the caret.
- Enter sends and Shift+Enter inserts a line. Use Roam's model picker, attachments and stop button in the composer.
- The newest session opens first in a new tab. Older sessions stay on the left. Activity never reorders the carousel. Duplicate titles get a short ID. Teal marks work in progress and orange marks a failed run.
- Focus remembers selection per tab. Roam stores text drafts per conversation, user and browser. Wait for sends to appear before reloading. Uploads and unacknowledged sends can be lost on reload. Drafts do not travel between machines.
- Click **Roam** for the standard launcher, settings and other apps. This version shows main conversations only. It has no side pane for files or tools.

## Check a build

Use a disposable named Pi with a test provider. Make two sessions and send distinct messages. Check both replies, switch with Alt+Left during a draft, then use the next button and reload. Check the draft and transcript in each session. Try a session without a model and verify its failure marker and model picker. Repeat at a narrow viewport.

The plugin uses Roam's web API and declares the matching SDK version for development. For strict checking, use the SDK and React types shipped with the tested build and run TypeScript against tsconfig.json. The matching SDK release was unavailable on npm during testing.

## Interface and recovery

Focus adapts [shadcn/ui](https://ui.shadcn.com/) New York buttons, loading placeholders and empty states to Roam's CSS modules, with [Lucide](https://lucide.dev/) icons. License notices are in THIRD_PARTY.md. The session strip appears when there is another conversation to switch to.

In 0.1.3, a reload starts loading the remembered workspace alongside the session list. Focus checks membership before opening it and uses the current main conversation from Roam. Model choices load alongside the conversation permissions. A failed request shows Roam’s error. A slow request stays open.

If the connection drops, Roam attempts to reconnect. If the list or conversation still hasn't loaded after eight seconds, Focus offers Retry. Retry reloads the page. Wait for in-flight messages to settle when possible and check the transcript before resending.

If the composer opens but a reply fails, read the provider error before retrying. A model in the picker confirms that it is listed. It can still require account authorization. For a Radius 403 mentioning updated terms, an organization owner or admin must review the terms at the link in the error.

## License

[MIT](LICENSE). See [third-party notices](THIRD_PARTY.md) for the UI components and icons.
