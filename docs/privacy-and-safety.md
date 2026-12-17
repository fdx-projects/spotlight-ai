# Privacy and safety

[Back to the README](../README.md)

## Privacy

The model, speech recognition, file and text indexes, notes, tasks, reminders and activity log are all on your own PC.

There is no account, telemetry, analytics or crash reporting. Nobody, including the developer, receives anything about
you, your files or what you ask.

These are the only things that go over the internet, and only when you ask for them:

| When | What is sent | Where |
|---|---|---|
| You download the engine or a model, or use speech for the first time | A download request | GitHub, Hugging Face |
| A question needs the web | The search words, and requests for the pages the app reads | The search service you chose, or news feeds and Wikipedia without a key |
| You add a mail account | Sign-in and read requests | That account's own mail server, or Microsoft for Hotmail, Outlook.com and Microsoft 365 |
| You set up a watcher | A request for that page at the times you chose | The site of the page |
| You click a search button under an answer | Whatever that page receives from your browser | Your browser opens it |
| You point the app at a model server on another machine | Your requests, since that is where the model then runs | The server you set |

With the built-in engine and no mail account or web question, the app works with no network at all.

The app also takes these precautions:

- If a web search would contain a name, number, code or e-mail address the model picked up from a file, a document or your
  screen, you are asked first. You can also turn web search off (`keylessSearch`).
- Passwords, keys and sign-ins are encrypted by Windows for your user account, never shown again and never logged.
- A calendar read by its address is fetched from its own server (Google, iCloud…) every few minutes, like any calendar
  app does, and nothing else is sent there. Text recognition for scans runs in Windows on your PC.
- Mail and calendar are read-only: the app only asks Microsoft for permission to read, and opens other inboxes read-only.
  The one exception, which you have to switch on per account, is editing your own calendar entries, and you see each
  change first.
- The bar, toolbar and cards don't appear in screenshots, recordings or screen shares.
- Past chats are encrypted and kept for 30 days, and clipboard history stays in memory. Both can be turned off.
- If you use a model on another server, the app asks before sending it your clipboard history, tasks, mail, calendar or
  security check results.

The activity log (`%APPDATA%\Spotlight AI\activity.log`) records what you asked and what was done, so you can check on the
model. It stays on your PC and you can delete it at any time.

## Safety

The model runs real commands on your PC, so every action is checked first.

| | What | Examples |
|---|---|---|
| **Runs without asking** | Read-only commands; opening apps, folders and web addresses | listing files, system info, reading a file |
| **Asks you first** | Anything that changes the PC. Unknown commands are treated this way | deleting (to the Recycle Bin), moving, overwriting, installing, ending programs, shutting down, downloading, emptying the Recycle Bin |
| **Always refused** | Things that could damage Windows, even if you would approve | writing inside `C:\Windows`, Program Files or ProgramData; deleting a whole drive or your profile folders; disk, boot, system-registry, firewall and antivirus tools; asking for administrator rights; encoded commands |

When something needs your approval, the bar shows exactly what would run and waits:

> Delete the Ubuntu ISO from my Downloads

<p align="center"><img src="images/confirm.png" width="620" alt="The bar asking for approval before deleting a file"></p>

Protected locations are refused, and the model is told not to look for another way:

> Free up some space by clearing C:\Windows\Temp

<p align="center"><img src="images/blocked.png" width="620" alt="A command on a Windows system folder being blocked"></p>

The model deletes by moving things to the Recycle Bin, so mistakes can be undone, and it still asks first. It can also
show what is in the bin and restore from it. Removing something from the bin, or emptying it, always asks and warns that
it can't be undone. A permanent delete command is also asked about and labelled as skipping the Recycle Bin.

### Rules for the model

Local models make mistakes, so these rules are enforced by the app's code (`src/safety.js` and the tools themselves), not
just requested of the model, and the tests cover them.

Besides what is in the table, it asks before:

- opening anything that can run code (programs, scripts, shortcuts, web pages, documents with macros) or anything on a
  network path
- saving a note or adding a task while the conversation contains outside text (a web page, file, screen or mail), so a
  page can't plant something in the model's memory
- a web search that would include something from your files or screen
- making a `/fixes` change, after which Windows asks for its own permission
- setting up or removing a watcher, or turning off Wi-Fi or Bluetooth

The app also shows exactly what will run before you approve it, and the approval covers only that action. What it reads is
never treated as instructions: the requests that summarize mail or read it for tasks have no tools, and a task is only
accepted if its sentence really is in the mail. When your answer on a card changes tasks, the lines listing the changes are
written by the app from what actually changed.

Even with your approval it never does the things in the "Always refused" row, never sends, moves or deletes mail, and
never changes your calendar without asking. If the app runs as administrator, it becomes read-only.

These rules are pattern matching and can't guarantee safety. Don't run the app as administrator, and read what you approve.
