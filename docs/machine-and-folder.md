# Machine and folder

Since Focus 0.1.7, the row under a session's composer shows two labelled controls, **Machine** and **Folder**. They replace Roam's computer icon in every session composer, in Focus, Coding and any other app that uses Roam's.

## Names

- The Pi server shows the name you gave it in Roam. A blank name or This device shows as Pi server, because on a phone This device reads as the phone.
- Every other machine shows its name and its type, such as `Mac · Radius` or `Mac · Tailscale`. The type goes by its ID in `machines.ts` (`pi.radius.machine`, `panes.tailnet.machine`, `pi.ssh.host`), because Roam says "A thing" for a type without a title. Any other type shows the title its plugin gives it, or Unknown type.
- A name that already ends in its type, as in `Mac (Radius)`, isn't given it twice.
- Two rows never look alike. Where name and type are equal, the end of the machine's ID is added.
- A machine you may neither use nor read is never named.

## Moving

1. **Machine** opens a list of machines. It holds no folders. The Pi server is first.
2. Choosing one opens its folders in a sheet titled with that machine. Nothing has moved yet.
3. Choosing a folder calls `moveLocation` once, with that machine and folder.

**Folder** starts at step 2 on the current machine. Choosing the current machine in the list does the same, so you can always try it again.

Without Configure on the session's agent nothing can be moved. **Folder** then opens the machine and the whole path, by keyboard and touch too. It does the same while a move is under way, while Pi works here, and on a machine you may only see or where agents can't work. **Machine** then still offers the others.

A move of the main conversation also moves the session's default, as in Roam. A subagent moves alone.

A move isn't started while Pi works in the conversation, or in a subagent that works in the same place and may follow it. Wait or stop it first. This is checked when you choose the machine and again when you choose the folder.

## Sending during a move

Two parties have to take in a move: the server, which writes the place, and the session's worker, which runs Pi. A message sent in between would run in the old place. So every composer of that session stops sending from the moment you choose the folder, also after you close the sheet or switch sessions.

| State | Ends when |
| --- | --- |
| `moving` | Roam answers. A certain refusal frees Send at once |
| `settling` | The conversation's location and the one its worker reports (`ConversationInfo.location`) are both the place Roam answered with. After a reload it is enough that they are equal, because the page loaded after Roam wrote the move |
| `unsure` | Both show that place after all, or you press **Allow sending**. After a reload the page no longer knows the place, so you decide. Ten minutes after the move began it is enough that both are equal |
| `accepted` | You allowed it. A later change of place blocks again. So does a reload while the two still differ |

`moving` becomes `unsure` after 60 seconds, a lost answer or a reload, or in a second tab opened meanwhile. `settling` becomes `unsure` after 10 seconds, also when the worker reports nothing. A move made in another tab or by someone else starts at `settling`, as soon as the page sees that the worker isn't there yet.

While it blocks, the text field and Send are inert and marked `aria-disabled`, and Enter and the other send keys do nothing. The draft isn't touched. Stop, the pickers and the row below keep working. `moves.ts` has the rules and `gate.tsx` applies them. Roam has no way to wrap its composer's send, so this stops the presses on their way to the composer. Send's menu (Steer, Queue), which Roam draws outside the composer, is stopped too when it was already open. Escape still closes it, and another composer's menu keeps working. Once sending returns, the caret goes back to the text if the move took it and you went nowhere else. After a move from the sheet a touch screen doesn't get it, since that would raise the keyboard. All of this goes by attributes of Roam's own composer that its docs don't promise (`data-composer`, `data-message`, `data-composer-send`, `data-composer-send-menu`, `data-popup-open`). `test/composer.test.tsx` presses them in that composer, so run it against each new Roam.

The state is kept per person, session and browser in two page slots. Browser storage (`panes.focus.move-mark`) has a random ID, the conversation's key, the state and its start time. It has no machine and no folder, since storage outlives your right to see them. It is removed when the move is settled, and stays if you never open the session again. The machine and folder are only in the page's memory (`panes.focus.move`) and go with a reload.

## What it never does

- It never replaces a machine. One whose last connection failed stays named and marked, and choosing it tries that same machine again. Roam clears that mark only after a new connection works, so blocking it would lock you out.
- It never overwrites a move it hasn't shown. The place is read when you choose a machine and compared when you choose a folder. If another tab, person or agent moved the conversation meanwhile, nothing is sent. The sheet shows the new place and you choose again.
- It shows no old place. While Roam is disconnected or still loading, both names are gone.
- It shows nothing you lost access to, and stores no machine or folder in the browser. Without the connection, Configure or Use of the machine, the sheet closes and its machine, folders and any refusal are gone. They don't come back with the access.
- It asks no machine but the Pi server for its home folder, since that would connect to it. Paths elsewhere are shown in full or by their last two names. A session's scratch folder shows as `Scratch folder`, and a folder inside it as `Scratch folder/src`. The whole path is in the sheet or in what **Folder** opens.

## When Roam's icon stays

The icon goes only while these controls stand in the same footer row. It stays when the place can't be read, when there is no folder picker, when Roam folds the controls into its More menu, and in composers without a session.

## Limits

- `moveLocation` takes no expected value and the last write wins. Another move between the check and Roam's write can still be overwritten.
- Another tab learns of a move only when Roam has written it. Until then it can still send to the old place.
- A message that waits for its uploads was sent before the move. Roam sends it when they are done, also during the move. The same goes for messages queued behind a run.
- A run that starts between the last check and Roam's write moves with its next step.
- **Allow sending** after a lost answer can't call the move back. It may still happen.
- On a phone Roam shows two parts of a row and folds the others into More. If other plugins push these out, the block or its notice is missing until you open More.
- "Last connection failed" is Roam's last result, not a live test. Without that mark a machine can still be down.
- Roam's own **Change location…** command is unchanged. It has its own picker, starts during a run and blocks nothing until Roam has written the move.
- Coding's New screen is Roam's own. Its picker, defaults and fallback are separate from Focus's **New session** and can choose a place by themselves.
- Roam's folder picker shows its own texts.

## The round field

In Focus only, `composer.module.css` puts Roam's text field, attach button, model and Send in one row. It uses Roam's `data-composer-*` attributes and applies the row only to the structure Roam 1.10 draws. With another structure Roam's own layout stands. The model picker is Roam's, drawn through a portal beside Send. On a narrow screen it stays in the footer.

## Hooks for tests

| Selector | Meaning |
| --- | --- |
| `[data-panes-where]` | The two controls. The value is `target`, `nowhere`, `hidden`, `loading`, `disconnected`, `unavailable` or `failed` |
| `[data-machine]`, `[data-machine-role]` | On it, only for `target`: the machine ID, and `server` or `remote` |
| `[data-panes-where-control]` | `machine` or `folder` |
| `[data-panes-offline]` | The mark that the last connection failed |
| `[data-panes-machine-list]`, `[data-panes-machine]` | The open list and each row, with its machine ID |
| `[data-panes-move]`, `[data-panes-move-from]` | The folder sheet with the machine ID it is for, and the current place in it |
| `[data-panes-moving]` | The notice while a move is unanswered or not taken in yet |
| `[data-panes-hold]` | On `[data-panes-where]` while there is one: `moving`, `settling`, `unsure` or `accepted` |
| `[data-panes-held]` | On Roam's `[data-composer]` while it doesn't send |
| `[data-panes-unsure]`, `[data-panes-release]` | The notice of an unconfirmed move, and its Allow sending button |
| `[data-panes-problem]` | Why nothing moved, once the sheet is closed |
| `[data-panes-where-details]`, `[data-panes-where-path]` | What **Folder** opens when nothing can be moved, and the whole path in it |
| `[data-panes-composer]`, `[data-panes-model]` | Focus's round composer, and the model's place in it |

## Verification

1. `npm test` covers names, the list, when a move may be sent, when a composer may send and the new session rules.
2. The page tests in `test/` need the tested build's packages plus `typescript`, `jsdom`, `@testing-library/dom` and `@testing-library/user-event` in one `node_modules` folder beside or above the plugin. Set `ESBUILD_BINARY_PATH` to an esbuild program that matches the build. Type check them with `tsc -p test`, then run each file:

   ```sh
   node --import=@earendil-works/pi-roam/v1/testing/page --test --test-force-exit test/where.test.tsx
   ```

   `composer.test.tsx` builds Roam's own plugins first, which can take over a minute.
3. In a disposable Pi, check Focus and Coding with a dark and a light OS preference, at desktop width and at 390 px: an empty, a one-line and a long draft, the machine list by keyboard and touch, a move, a reload, and which folder the next message runs in. Slow a move down, leave its sheet and try Enter and Send.
