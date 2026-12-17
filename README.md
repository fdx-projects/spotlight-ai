<h1 align="center">Spotlight AI</h1>

<p align="center">
  A command bar for Windows, like Spotlight on the Mac, that runs on a model on your own PC.
  It comes with its own engine and downloads models for you, so there is nothing else to install.
</p>

<p align="center">
  <img src="docs/images/bar.png" width="520" alt="The Spotlight AI bar with its four categories: Applications, Files, Actions and Clipboard">
</p>

The app now has a liquid glass look that comes very close to Apple's. The bar, windows and cards blur and bend whatever
is behind them, even while it moves, and the text stays readable over a white page.

Press a shortcut and type, or press another one and talk. Apps, files and sums show up as you type. Everything else goes
to the model, which can run commands on your PC. The model and speech recognition both run locally, and the app collects
nothing.

- [What it can do](#what-it-can-do)
- [Privacy and safety](#privacy-and-safety)
- [Models](#models)
- [Setup](#setup)
- [Shortcuts](#shortcuts)
- [Documentation](#documentation)

## What it can do

### Ask and it does it

Press **Alt+`**, type a request and press Enter. The model picks the commands, runs them and answers with the result.
Anything that changes your PC asks you first.

> What are the 5 biggest files in my Downloads folder?

<p align="center"><img src="docs/images/task.png" width="620" alt="A request answered with a list of the largest files"></p>

### Everyday things

- **As you type:** apps, files, folders, sums, unit conversions, dates, Windows settings, volume, music and timers,
  without the model.
- **Your files:** finds them by name, or by what a document says, scanned pages included.
- **Voice:** press **Alt+V** and talk. It listens again after each answer.
- **What you're looking at:** ask about the open document, the window on screen or an area you select with **Alt+A**.
  You can also attach pictures and documents.
- **The web:** searches and reads pages when a question needs it, shows pictures, and asks before sending anything from
  your files.
- **Keeping track:** notes it should remember, reminders, things you copied, past chats, and charts from your numbers.

More in [Everyday features](docs/features.md).

### Mail, calendar and tasks

New mail appears as a small card with a summary, and possible phishing is marked. What a mail asks you to do goes on a
task list, and the app asks you later how it's going. You get a card before meetings and a summary of your day, and can
let it add entries to your calendar. Teams chats work the same way as mail.

<p align="center"><img src="docs/images/card-mail.png" width="420" alt="A card for a new mail with a summary and a line saying three tasks were added"></p>

More in [Mail, calendar and tasks](docs/mail-and-calendar.md).

### Selected text

Select text in any app and press **Alt+S** to translate, summarize or rewrite it in place.

<p align="center"><img src="docs/images/toolbar-translate.png" width="480" alt="The German email translated to English"></p>

### Watchers, security and remote access

The app can watch a web page and tell you only when it mentions you, check your PC for weak spots and fix a few of them,
and open a terminal or desktop on your servers and other PCs.

More in [Selection toolbar, watchers, security and remote access](docs/tools.md).

## Privacy and safety

There is no account, telemetry or analytics. Data leaves your PC only when something you ask for needs the internet,
such as a download, a web search or reading a mailbox you added. Mail and calendar are read-only unless you allow
calendar changes.

Every action is checked by the app's own code before it runs:

- reading and opening things runs without asking
- anything that changes your PC asks first and shows exactly what will run
- things that could damage Windows are always refused

<p align="center"><img src="docs/images/confirm.png" width="620" alt="The bar asking for approval before deleting a file"></p>

These rules are pattern matching and can't guarantee safety, so don't run the app as administrator and read what you
approve. The full list is in [Privacy and safety](docs/privacy-and-safety.md).

## Models

Any GGUF model that llama.cpp supports works with the built-in engine, and you can use LM Studio or another
OpenAI-compatible server instead. **Qwen3.5-9B** has been the most reliable, and the app is developed against it. It
takes about 7 GB of graphics memory when loaded. The test results for it and other models are in
[Models](docs/models.md).

## Setup

**You need**

- Windows 10 (version 2004 or later) or Windows 11
- About 1 GB of disk space for the engine and 3 to 20 GB for a model, depending on the one you pick
- A graphics card with 6 GB of memory or more is strongly recommended. Without one the model runs
  on the processor, which works but is slow

**Steps**

1. Install Spotlight AI, one of two ways:
   - **Installer:** download `Spotlight-AI-Setup-x.y.z.exe` from the
     [Releases](https://github.com/fdx-projects/spotlight-ai/releases) page and run it. It installs for
     your user only, asks for no administrator rights and needs nothing else. The installer is not
     signed, so Windows shows "Windows protected your PC" the first time: choose **More info**,
     then **Run anyway**.
   - **From the source folder:** install [Node.js](https://nodejs.org) (LTS), run `Setup.cmd` once
     (it downloads the app's components, about 1.1 GB), then start it with `Start Spotlight.cmd`.
2. The bar opens and a tray icon appears. Alt+` opens it from then on.
3. The bar says the engine is not installed yet: click **Set up** and choose **Download the
   engine** (25 MB to 630 MB, depending on your graphics card).
4. Click **Get a model**, or type `/get`, and pick one. Choose a version marked as fitting your
   graphics card; a model that can see pictures is needed for the screen features. When the download
   finishes the model is in use.

If you already have GGUF models, for example from LM Studio, point **Models folder** in `/engine` at them.

To use LM Studio or another server, choose **Use another server instead** in `/engine`. In LM Studio, open the
**Developer** tab and start the server (0.4 or later). If it requires an API token, click **Add token** in the bar and paste
one (LM Studio: Developer → Server Settings → Manage Tokens). It is stored encrypted. A settings file from an earlier
version keeps using its server until you switch.

Web search is optional. By default the model can search the news and Wikipedia, and gives you search buttons for shopping.
To let it search the whole web (prices, shops, reviews), get a key from one of these services, choose it under **Web search
service** in `/settings` and paste the key under **Web search key**. The key is stored encrypted.

| Service | Without paying | To sign up |
|---|---|---|
| [Tavily](https://tavily.com) | 1,000 searches a month | No credit card |
| [Brave Search API](https://brave.com/search/api/) | $5 of credit a month, about 1,000 searches | Credit card required |

These are the terms as of December 2026 and may change. Search engines block automated requests without a key; news feeds
and Wikipedia are meant for programs, so they work without one.

The app picks a model by itself the first time: the one already in memory, otherwise the first one
trained for tool use. Change it with `/models`.

By default the app starts with Windows (hidden, in the tray). Turn that off in the tray menu.

**Building the installer yourself:** `npm run dist` in the source folder writes
`release/Spotlight-AI-Setup-x.y.z.exe` (about 170 MB). To remove an installed copy, use
**Installed apps** in Windows Settings; your settings in `%APPDATA%\Spotlight AI` are kept.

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

## Documentation

- [Everyday features](docs/features.md): instant results, files, voice, documents and screen, pictures, charts, reminders
- [Mail, calendar and tasks](docs/mail-and-calendar.md)
- [Selection toolbar, watchers, security and remote access](docs/tools.md)
- [Commands, shortcuts and settings](docs/reference.md), with languages and troubleshooting notes
- [Privacy and safety](docs/privacy-and-safety.md)
- [Models](docs/models.md)

## Status and feedback

Spotlight AI is actively maintained. If something doesn't work, or you'd like it to do something new, open an
[issue](https://github.com/fdx-projects/spotlight-ai/issues) and describe it, and we'll see what we can do.

## How it works

The bar is an [Electron](https://www.electronjs.org) app. The model runs in
[llama.cpp](https://github.com/ggml-org/llama.cpp)'s server, which the app downloads from that
project's releases, starts on a local port with a key only the app knows, puts to sleep when unused
and stops when the app closes. Requests go to it (or to another OpenAI-compatible server) with a set
of tools; file and command tools are provided by
[Desktop Commander](https://github.com/wonderwhy-er/DesktopCommanderMCP), which the app runs as a
child process. Before any tool call is carried out it passes through `src/safety.js`.

The screenshots above were staged with invented examples so they could be reproduced; what you see depends on the
model you run.

```
npm test
```

runs the tests: the safety rules, and the parts that read mail, calendars, tasks, documents and dates.
