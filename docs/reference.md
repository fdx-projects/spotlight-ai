# Commands, shortcuts and settings

[Back to the README](../README.md)

- [Commands](#commands)
- [Shortcuts](#shortcuts)
- [Settings](#settings)
- [Languages](#languages)
- [Good to know](#good-to-know)

## Commands

Type `/` in the bar for commands that control the app or the engine. They are never sent to the model.

<p align="center"><img src="images/commands.png" width="520" alt="The list of slash commands"></p>

| Command | What it does |
|---|---|
| `/models` | Choose which model answers |
| `/get` | Download a model: search Hugging Face, pick a version, and it is fetched in the background |
| `/tune` | How the model in use loads: context size, graphics card, memory, thinking |
| `/context` | Context size for the model in use, saved per model |
| `/load` | Load the model in use into memory now, instead of with your next request |
| `/eject` | Unload the model from memory |
| `/snip` | Select an area of the screen to ask about |
| `/attach` | Attach pictures or documents to your next request |
| `/voice` | Speak your request instead of typing it |
| `/folders` | See, add or remove the folders that are searched for files |
| `/memory` | Open the notes Spotlight remembers about you |
| `/glossary` | Open the words you explained to Spotlight (codes, names, terms) |
| `/reminders` | Reminders and timers that are waiting; Enter cancels one |
| `/tasks` | What your mail asked you to do, soonest deadline first; Enter ticks one off, typed text adds one |
| `/clipboard` | Text you copied recently; Enter copies it again |
| `/mail` | Mail accounts to watch and calendars to read: add or remove one, and choose what gets a card |
| `/card` | Preview of the corner card with a made-up mail |
| `/watchers` | Web pages read by themselves: add, change, check now, turn off or remove one |
| `/cards` | The cards of the last week; Enter shows one again |
| `/today` | Your day on a card: calendar, tasks due, reminders, unread mail |
| `/security` | Look for weak spots of this PC: firewall, updates, programs the network can reach, accounts |
| `/fixes` | What Spotlight can change after a security check, and undo what it changed |
| `/connect` | Open a terminal on the servers in your SSH settings, or connect to another PC of yours |
| `/clear` | Start a new conversation |
| `/engine` | What runs the model: install or update the built-in engine, choose its build, the models folder, or another server |
| `/settings` | Shortcuts, languages, voice, model, search, cards; the web search key; another server's address and token |
| `/backup` | Save your settings, notes, reminders and tasks to a file |
| `/restore` | Put a backup file in place of what is here; the app starts again |

`/models` lists the models in your models folder, showing which one is in use, which is loaded and any whose prompt format
has no place for tools. `/get` and `/tune` work with the built-in engine; with another server, `/models` lists what that
server offers.

<p align="center"><img src="images/models.png" width="520" alt="Choosing a model"></p>

`/context` sets the context size of the model in use. Pick a size or type your own (`/context 24000`).

`/get` on its own shows a starter list; type a name to search all of Hugging Face. Each version shows its size and whether
it fits your graphics card, and the part that lets a model see pictures is downloaded with it. An interrupted download
resumes, and every file is checked against its checksum.

`/tune` holds what you would otherwise set in a model program's load panel, per model:

| Setting | What it does |
|---|---|
| Context size | How much conversation, documents and tool results fit. Until you choose one, the app picks 16,384, 24,576 or 32,768 tokens from what your graphics card has left after the model, Windows and the speech model |
| Graphics card | Automatic puts as much of the model on the card as fits; or a number of layers; or processor only |
| Conversation memory | Exact, or stored smaller (8-bit, 4-bit) to save graphics memory |
| Flash attention | A faster way to compute; automatic suits most cards |
| Processor threads | Matters when part of the model runs on the processor |
| Temperature | How freely the model words its answers. 0.2 is the usual: steady, and best for running tools |
| Keep in memory | Stops Windows moving the model to disk |
| Thinking before answering | For models that reason first; off answers sooner |
| Extra engine options | Any other `llama-server` option, written as on a command line |

`/engine` shows the installed engine and checks for a newer one. There are builds for NVIDIA cards (CUDA 13, or CUDA 12
for older drivers), for any card through Vulkan, and for the processor. The app picks one for your PC, and you can change
it. You can also switch here to another server (LM Studio or anything that speaks the OpenAI protocol) and back.

<p align="center"><img src="images/context.png" width="520" alt="Choosing a context size"></p>

## Shortcuts

| Shortcut | What it does |
|---|---|
| Alt+` | Open or close the bar |
| Enter | Open the highlighted instant result, or send to the model |
| Ctrl+Enter | Always send to the model |
| Ctrl+1 … Ctrl+4 | Applications, Files, Actions, Clipboard (in the empty bar) |
| → / ← | Show or close a preview of the highlighted file or folder |
| Esc | Stop a running task, close the past chats, or close the bar |
| Ctrl+N | New conversation |
| Ctrl+H | Show or hide past chats beside the bar |
| Up / Down | Recall earlier requests |
| Alt+S | Toolbar for the selected text |
| Alt+A | Select an area of the screen to ask about |
| Alt+V | Open the bar listening and speak your request |
| Ctrl+, | Open the settings window |

The bar opens empty unless you reopen it within 20 seconds of closing it.

## Settings

`/settings` covers shortcuts (click a field and press the keys), languages, voice, when the model unloads, what is indexed,
and the mail, calendar and task cards. The Model page has the model in use and everything from `/tune`. Press Save to apply.
A few settings are only in the file: right-click the tray icon, **Open settings and log folder**, edit `config.json` and
restart the app.

`/backup` saves your settings, notes, reminders and tasks to a file. `/restore` loads such a file and restarts the app,
keeping what was there as `before-restore.json` in the settings folder. Passwords, keys, sign-ins and calendar addresses
are never included, because they are encrypted for your Windows user, so on another PC you enter them again.

| Setting | Default | Meaning |
|---|---|---|
| `engine` | `builtin` | Where the model runs: `builtin` (the app's own engine) or `external` (another server at `baseUrl`). Set in `/engine` |
| `engineVariant` | empty | Engine build: `cuda13`, `cuda12`, `vulkan` or `cpu`; empty picks one for your graphics card |
| `modelsFolder` | empty | Folder with model files (`.gguf`), also where downloads go; empty means `llm-models` in the data folder |
| `modelSettings` | `{}` | How each model loads in the built-in engine; set with `/tune` |
| `baseUrl` | `http://localhost:1234/v1` | Address of the other server, when `engine` is `external` |
| `hotkey` | ``Alt+` `` | Shortcut for the bar |
| `toolbarHotkey` | `Alt+S` | Shortcut for the selection toolbar |
| `searchLinks` | `[]` | Your own search buttons, as `{ "name", "url" }` with `{query}` in the address; empty uses the built-in set |
| `snipHotkey` | `Alt+A` | Shortcut for selecting an area of the screen |
| `voiceHotkey` | `Alt+V` | Shortcut for voice input |
| `languages` | English plus your Windows languages | The languages you work in, as two-letter codes, for example `["en", "de"]`. Used for speech, file and document search and instant answers; see [Languages](#languages) |
| `voiceAutoSend` | `true` | Send the request as soon as you stop talking |
| `voiceKeepListening` | `true` | Listen again after each answer until nothing more is said |
| `workFolders` | `[]` | Extra folders for the file list, normally set with `/folders` |
| `excludedFolders` | `[]` | Folders left out of the file list, normally set with `/folders` |
| `indexQuickAccess` | `true` | Include the folders from File Explorer's Quick Access |
| `ocr` | `true` | Read scanned PDFs and pictures of documents with Windows' own text recognition, on this PC |
| `calendars` | `[]` | Calendars read by their private iCal address, or from a CalDAV server (`kind: "caldav"`, with the server, the login and `write` once adding entries is allowed), set with `/mail`. The address or the password is stored encrypted |
| `contentSearch` | `true` | Index the text inside documents so they can be found by what they say; `false` deletes the index |
| `voiceModel` | `onnx-community/whisper-large-v3-turbo` | Speech model, downloaded from Hugging Face on first use |
| `voiceDevice` | `auto` | Where the speech model runs: `auto` (graphics card, else processor), `gpu` or `cpu` |
| `toolbarTrigger` | `hotkey` | `hotkey`, `copy` (whenever you copy text) or `off` |
| `autostart` | `true` | Start with Windows |
| `modelIdleSeconds` | `3600` | Unload the model after this long unused; `0` keeps it loaded (with another server, `0` leaves it to that server) |
| `searchService` | `brave` | Which service the web search key is for: `brave` or `tavily` (set in `/settings`) |
| `explorerMenu` | `true` | "Ask Spotlight AI" in File Explorer's right-click menu (also in the tray menu). Written under your own user account only; removed when the app is uninstalled |
| `ejectForGames` | `true` | When a game starts, unload the model and the speech model so the game has the whole graphics card. They load again on your next request. Games are the programs Windows itself has marked as games; built-in engine only |
| `showSpeed` | `false` | Show how fast each answer was written (tokens per second) under it. Also a checkbox in `/settings`. Built-in engine only |
| `instantGlass` | `true` | Keep a slow video of the screen while the bar is hidden (in memory only, nothing is stored or sent), so the glass is there the moment the bar opens. It pauses in games, on battery and while the PC is locked. `false`: the video starts with the bar and the glass follows about 0.2 seconds later. Also in `/settings` under Look |
| `clipboardHistory` | `true` | Keep the last 30 pieces of copied text in memory (never on disk) for `/clipboard` and questions about what you copied. `false` turns it off |
| `mailAccounts` | `[]` | The inboxes watched for new mail, set with `/mail`. Passwords are stored encrypted |
| `modelProfile` | `auto` | Which model family's settings a model gets: `auto` goes by the model's name, or name a family from `src/profiles.js` (`qwen`, `general`) |
| `mailTasks` | `true` | List what each mail that gets a card asks of you (`/tasks`) |
| `taskCheckIns` | `true` | Ask how the tasks are going with a card; the answer updates the list |
| `briefingTime` | `08:00` | When the card with your day comes (calendar, tasks due, reminders, unread mail), once a day. Empty for none; `/today` shows it at any time |
| `watchers` | `[]` | The pages read by themselves (`/watchers`): name, address, words, house number, question, times and days ahead |
| `calendarCards` | `meetings` | What a newly added Microsoft account starts with for cards before calendar entries: `meetings` (with other people, or online), `all`, or `off`. Each account's own choice is in `/mail` |
| `calendarLeadMinutes` | `10` | How long before the start the card comes, for entries without a reminder of their own |
| `mailCards` | `people` | Which new mail gets a card: `people` (mail for you: no newsletters, lists, automatic replies or bounces), `all`, or `off` |
| `termQuestions` | `true` | A card may ask what one unknown code or capital-letter name in the message is, and remembers the answer |
| `phishingCheck` | `true` | Every new mail is checked for phishing and scams before its card; one that is gets a warning card and no tasks |
| `codeCards` | `true` | A mail with a one-time sign-in code gets a card with the code and a Copy button, also from automatic senders |
| `microsoftClientId` | (empty) | An application ID of your own for Microsoft sign-ins, in place of the app's built-in one. Set in `/mail` |
| `keylessSearch` | `true` | Web search without a key (news and Wikipedia). The search words go to Bing News, Google News and Wikipedia; `false` turns it off |
| `modelContext` | `{}` | Context size per model on another server; set with `/context` |
| `preloadModel` | `false` | Load the model when the app starts |
| `keepModelLoaded` | `false` | Load the model when the app starts and never unload it when idle, so every request answers at once. A game still gets the whole graphics card (`ejectForGames`), and the model loads again when the game ends. Also a checkbox in `/settings` |
| `keepConversationSeconds` | `20` | Reopening the bar sooner than this continues the conversation |
| `chatHistory` | `true` | Keep past chats (requests and answers only, encrypted) beside the bar. `false` deletes them |
| `chatDays` | `30` | How many days a past chat is kept after it was last used (at most 100 chats) |
| `maxSteps` | `20` | Most tool steps per request |
| `rewritePresets` | Fix grammar, Make formal, Shorten | One-click choices under the toolbar's Rewrite button |
| `translateLanguages` | none | Languages you typed under a translation in the toolbar, newest first, offered there as one-click choices (the last four) |

`activity.log` in the same folder records each request, the tools that ran and the answers. It
stays on your PC.

## Languages

You can write to the model in any language it knows. The `languages` setting is for the parts of the app that work without
the model:

- **Speech:** the language being spoken is picked from your list.
- **File search:** month names ("the invoice from March") and everyday names of documents, so
  `invoice` also finds a folder called `Rechnungen` when German is in your list.
- **Document search:** other forms of a word, small words to ignore, and everyday contract and
  business words across your languages, so `notice period` finds a contract written in German.
- **Instant answers:** unit and date words, such as `3 stunden in minuten` or `in 2 wochen`.

The first time the app starts, the list is English plus the languages set up in Windows that the
app has words for: English (`en`), Croatian (`hr`), German (`de`), Spanish (`es`), French (`fr`)
and Italian (`it`). Change it in the settings file, for example `"languages": ["en", "fr"]`, and
restart the app. German, Spanish, French and Italian were written without a native speaker
checking them, so corrections are welcome.

Other codes can be listed too: speech then recognizes that language, and the rest falls back to
what works in any language (exact words, accents ignored). The bar's own text is in English.

**Adding a language** takes one file: copy `src/lang/en.js` to `src/lang/<code>.js`, translate
the words in it (lower case, accents left out), and add the file to the list at the top of
`src/lang/index.js`. `npm test` checks that the file is complete.

## Good to know

- Settings, the token and the log are in `%APPDATA%\Spotlight AI`, not the program folder. An installed copy keeps the
  speech model there too; run from source, it is in `models`. If you share the source folder, leave out `node_modules` and
  `models`.
- A long conversation can fill the model's context. The app first drops what it no longer needs (old mail lists, and
  documents already read, keeping their key facts). If a request still doesn't fit, what was found is kept and the error
  has a **Try again** button. `/context` gives more room and costs only a little graphics memory.
- Models without tool-use training struggle to run commands, and small models make more mistakes on multi-step tasks. See
  [Models](models.md#models).
- Web pages are fetched without your browser's login, so pages behind a sign-in can't be read. Select the text and press
  Alt+S instead.
- Pages found by a search, or whose address you typed, are read without asking. Other addresses the model comes up with
  need your approval.
- The app uses small PowerShell helpers (to copy your selection, watch the clipboard and find the document in front) and
  has a list of dangerous commands to block. Some antivirus programs don't like one or the other.
- The bar, toolbar and cards are hidden from screen captures and shares, so their blurred background doesn't capture
  itself. To screenshot them, turn on **Screenshot mode** in the tray menu; it turns off at restart.
