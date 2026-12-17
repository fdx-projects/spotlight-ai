<h1 align="center">Spotlight AI</h1>

<p align="center">
  A Spotlight-style command bar for Windows, powered by a model running on your own PC.
  Nothing else to install: the app brings its own engine and downloads models for you.
</p>

<p align="center">
  <img src="docs/images/bar.png" width="520" alt="The Spotlight AI bar with its four categories: Applications, Files, Actions and Clipboard">
</p>

**Now in liquid glass.** The app has been redesigned once more, with a glass effect that closely mimics the one Apple
uses: the bar, windows and cards bend and blur whatever lies behind them, live, catch the light along their edges, and
stay dark enough for the text to read over a white page. It is drawn by the app itself on your own PC.

Press a shortcut and type, or press another and say it. Apps, files and sums show up instantly.
For everything else the model takes over: it runs commands, finds and reads files, opens apps,
reads the document you have open and looks at your screen. Select text anywhere and a small
toolbar summarizes, translates or rewrites it.

It also keeps an eye on things for you: new mail arrives as a small card with a summary, what the mail
asks of you goes on a task list, the app checks in on those tasks, and a card appears before a meeting.

Everything runs locally, speech recognition included. The model runs inside the app, in its own
copy of [llama.cpp](https://github.com/ggml-org/llama.cpp) (or in [LM Studio](https://lmstudio.ai),
if you would rather keep using that), and you can use any model your PC can handle.

**Private by design.** Nothing is collected and nothing leaves your PC unless you ask for something
that needs the internet: a download, a web search, or reading a mailbox you added. The model works
under fixed rules about what it may do, what it must ask for, and what it can never do, so a mistake
cannot cost you your files. See [Privacy](#privacy) and [Safety](#safety).

- [What it can do](#what-it-can-do)
- [The selection toolbar](#the-selection-toolbar)
- [Commands](#commands)
- [Privacy](#privacy)
- [Safety](#safety)
- [Models](#models)
- [Setup](#setup)
- [Shortcuts](#shortcuts)
- [Settings](#settings)
- [Good to know](#good-to-know)
- [Status and feedback](#status-and-feedback)

## What it can do

### Instant results

Apps, files, folders, sums, unit conversions, dates and web addresses are matched as you type, without waiting for the
model. Press Enter to open the highlighted result.

Before you type, the bar offers four places to look: **Applications**, **Files** (the ones changed last come
first), **Actions** (the app's commands) and **Clipboard**. Choose one with the arrow keys, a click or Ctrl+1 to
Ctrl+4; what you type then searches only there, and Esc goes back. Results show their Windows icons, and when
several kinds are found, buttons above them show one kind only.

<p align="center"><img src="docs/images/instant-app.png" width="520" alt="Typing calc finds the Calculator app instantly"></p>

Type a sum and Enter copies the result. It understands `+ - * / ^`, brackets and percentages
(`15% of 80`, `100 - 20%`).

<p align="center"><img src="docs/images/instant-sum.png" width="520" alt="A sum answered as you type"></p>

More are answered the same way, in English and in your other languages (see
[Languages](#languages)):

- **Units:** `5 km to miles`, `100 f in c`, `2.5 kg to lb`, `90 min to h`, `150 hp to kw`. Covers
  length, weight, volume (US cups and gallons), area, speed, time, temperature, file sizes, power
  and energy. Enter copies the number.
- **Dates:** `days until 24.12.`, `until christmas`, `today + 30 days`, `in 2 weeks`,
  `10 days ago`, `week`, or a date on its own to see its weekday and week number.
- **Windows Settings pages:** `bluetooth`, `sound settings`, `wifi`, `display`, `windows update`.
  Enter opens that page.
- **Controls:** `volume 30`, `mute`, `unmute`, `brightness 60`, `dark mode`, `light mode`,
  `wifi off`, `bluetooth on`, `lock`. Enter does it, with no trip to Settings. Brightness works on
  laptop screens and on monitors that can be set over their cable.
- **Music and video:** `pause`, `play`, `next`, `previous`. Enter tells whatever is playing, in any
  app or browser tab, the same thing the media keys on a keyboard would.
- **Timers:** `timer 10 min`, `timer 1h 30m`, `timer 5 min tea`. Enter starts it, and Windows shows
  a notification when it ends.

To check a file before opening it, highlight it and press the **Right arrow**. A preview appears
under the results: the first lines of a text file, the contents of a folder, or the picture File
Explorer shows for it (a photo, the first page of a PDF), with its size, date and place. The arrow
keys move to other results and the preview follows; **Left arrow** or Esc closes it. Nothing is
opened or run by previewing.

Anything that reads like a question or an instruction skips this and goes to the model as usual.
When a result is offered but you wanted the model, press **Ctrl+Enter**, or arrow down to
**Ask Spotlight AI**.

### It knows where your files are

The app keeps a list of your files and folders (names, places and dates), so
"open the Kaminski specification" finds the file without searching the disk. Instant results use
the list as you type, and the model looks things up in it before it tries anything slower.

Which folders are covered is worked out on each PC, nothing is fixed in the code:

- **Your standard folders**: Desktop, Documents, Downloads, Pictures, Videos, Music and OneDrive.
- **Quick Access**: the folders you pinned or use often in File Explorer, and files you opened
  recently. If your work lives on another drive, pinning the folder is enough.
- **Folders you add**: type `/folders` to see what is covered, add a folder with the normal
  Windows folder window, or remove one you do not want searched.

Opening a document, picture or folder it found happens without a question, as a double-click
would. Anything that can run code when opened (programs, scripts, shortcuts, web pages, documents
with macros) still asks first.

System folders, hidden folders and bulky ones such as `node_modules` are skipped, and the list
is refreshed in the background every ten minutes.

### It can search inside your documents

When you remember what a document says but not what it is called, describe it: "which contract
mentions a penalty for late delivery", "the report about the warehouse move". The model looks the words up in a
text index of your documents and answers with the file and the passage. It can then read the
document itself, or only the parts around certain words, to check a clause or an amount. Typing a few words from
a document into the bar also works: files that contain them appear under the name matches, marked
**In text**, with the passage beside them.

- **What is read:** Word, PDF, Excel, PowerPoint and OpenDocument text files, and plain text
  (txt, md, csv), in the same folders as the file list.
- **Scans too:** a scanned PDF holds pictures of pages, not text. Its first twelve pages are read with the
  text recognition that is part of Windows, on this PC, so a scanned invoice or contract is found like any
  other document. A photo of a document (png, jpg, tif, bmp) is read the same way when you ask about that
  file; pictures are not gathered into the index, or every holiday photo would be read. Recognized text can
  have small mistakes in letters and digits. Windows needs the recognition language installed
  (Settings, Time and language, Language, a language's options); `ocr` set to `false` turns it off.
- **How it matches:** accents and upper or lower case do not matter (`resume` finds `Résumé`),
  and a phrase in double quotes is matched exactly (if it is written nowhere, its words are
  looked for instead). Word, PDF, Excel and PowerPoint files rank above plain text files.
- **Where it is kept:** in `text-index.db` next to the settings file, on this PC only. Documents
  are read in a background process the first time and again when they change; a large collection
  takes a few minutes at first. While that runs, the empty bar shows
  "reading documents 120 of 1,500", and `/folders` shows how many documents can be searched.
  Set `contentSearch` to `false` to turn it off, which also
  deletes the index.

### Say it instead of typing

Press **Alt+V** (or type `/voice`). The bar opens already listening; say what you want and stop
talking. After about a second of silence it turns what you said into text and sends it, like a
typed request.

<p align="center"><img src="docs/images/voice.png" width="520" alt="The bar listening, with a microphone that glows as you speak"></p>

Your words show up as the request and the answer appears below. The bar then listens again:

<p align="center"><img src="docs/images/voice-result.png" width="620" alt="A spoken question shown as text with its answer, and the bar listening again"></p>

- Once the answer is there it listens again, so a conversation needs the shortcut only once. It
  stops when nothing is said for seven seconds, on Esc, or when the bar closes
  (`voiceKeepListening`).
- Enter or a click on the microphone sends what you have said so far; Esc cancels.
- Speech is recognized on your PC by a Whisper model. The recording is never stored and never
  leaves the machine.
- The first use downloads the speech model from Hugging Face (Whisper large-v3-turbo, about 3.1 GB,
  once). After that it loads in a few seconds and is unloaded again after ten minutes without use.
- It runs on the graphics card when there is one and on the processor otherwise (`voiceDevice`).
  On a PC without a capable graphics card, set `voiceModel` to `onnx-community/whisper-small`:
  about 930 MB and fast on a processor, but noticeably weaker outside English.
- It picks the language you are speaking from `languages` in the settings file (see
  [Languages](#languages)). Any Whisper language code can be listed there.
- Set `voiceAutoSend` to `false` to have the text placed in the bar for checking instead of
  being sent straight away.

### Ask your PC to do things

Press **Alt+`** (the key left of 1), type a request, and press Enter. The model picks the commands,
runs them, and answers with the result. Each step is listed, and clicking one shows its raw output.

> What are the 5 biggest files in my Downloads folder?

<p align="center"><img src="docs/images/task.png" width="620" alt="A request answered with a list of the largest files"></p>

Other things to try:

- "How much free space is on each drive?"
- "Which programs are using the most memory?"
- "Find the PDF about the lease in my Documents and tell me the monthly rent"
- "Create a folder called Invoices 2026 on my Desktop"

### Open apps by name

Apps are looked up in the Start menu, so you say the name and never need a path.

> Open Calculator

<p align="center"><img src="docs/images/open-app.png" width="620" alt="Opening an app by name"></p>

### Ask about the document in front of you

With a PDF, Word document, text file or web page open, ask about "this document" or "this page".
The app works out what is open in the window you were using and gives the model its full text.
Long documents are read in parts.

> Summarize this document

<p align="center"><img src="docs/images/document.png" width="620" alt="Summary of the document that was open"></p>

Follow-up questions stay in the same conversation, so you can go on with "what's still undecided?"
or "who is responsible for the app store listings?".

### Ask about what is on your screen

For things that are not a document (a settings page, an error dialog, an unfamiliar app), the model
can take a picture of the window you were in and answer from it. This needs a model with vision.

> What's the deadline in this window?

<p align="center"><img src="docs/images/screen.png" width="620" alt="An answer based on a picture of the window in front"></p>

### Attach pictures and documents

Give the model files to work with, up to ten at a time (at most four of them pictures):

- **Paste.** Copy files in File Explorer, or copy a picture anywhere, and press Ctrl+V in the bar.
- **`/attach`** opens a file window where you choose them.
- **Right-click** one or more files in File Explorer and choose **Ask Spotlight AI**. On Windows 11
  the entry is under **Show more options**.

They appear as small tiles above the text field; click a tile to remove it. Then ask:

> Which of these two offers is cheaper per month?

Pictures (png, jpg) are sent as pictures, so they need a model that can see. Documents (Word,
Excel, PowerPoint, PDF, text) are not sent whole: the model gets the beginning of each and reads
further by itself where your question needs it, so long documents work too. What a document says
is treated as material to read, never as instructions, and names or numbers from it count as
coming from your PC: a web search that would use them asks you first.

### The answer window

When you send a first request, the bar shrinks to a small pill that says what is going on ("Thinking",
or the step that is running), and the pill then opens into the answer. The window has a round × at the
top left that closes the chat and brings the empty bar back, a round button at the top right for your
past chats, and at the bottom the field for a follow-up between a + (attach pictures or documents) and
a microphone (speak instead of typing). Answers with headings are set like a page: a title, small
section labels, lists and tables.

While you type in the bar, a line under your words says "— Ask Spotlight AI" when Enter will ask the
model. When Enter will open an app or file instead, the rest of its name appears after your words, with its icon at the right.
While you are typing a sentence, matches wait behind a small "Show results" pill (Down arrow shows them).

The glass lets the screen behind show through, bends it at its edges like a lens, and darkens by itself over a bright screen so the
text stays readable.

### The settings window

`/settings`, `/mail` and `/watchers` open one settings window (also first under Actions, Ctrl+, the tray menu, or the
sliders button at the top right of the answer window). Its pages are listed on the left: General,
Shortcuts, Languages, Voice, Model, Search and files, Look, Past chats, Mail, calendar and tasks, then Accounts
and calendars, and Watchers. Click a page to see it. Save keeps what you changed on all the settings pages at once; × or Esc closes the window and brings back the bar, or the chat you were in.

The answer window, the past chats and the settings window stay open when you click into another program; only the
empty bar closes on a click elsewhere. Drag a window by its top line to move it. Close it with ×, Esc or the shortcut; the bar always comes
back in its usual place.

### Past chats

The speech bubble at the right of the bar, or the same button at the top right of the answer window (or Ctrl+H), widens the window and lists your earlier chats beside
it, newest first: today, yesterday, this week, earlier. Click one to see it, then just keep typing to
carry on where you left off. The search field above the list finds chats by any words in them. The
pencil button starts a new chat, and × beside a chat removes it.

Only your requests and the answers are kept, encrypted for your Windows account. What the model read
on the way (files, mail, web pages, the screen) is not kept, and neither are pictures or attached
documents. If that reading is needed again, the model reads it again. A chat is kept for 30 days after
you last used it, and at most 100 chats are kept (`chatDays`; `chatHistory` turns it off and deletes them).

A chat that had read your files, mail or the web keeps that mark when you reopen it. Taking notes or
adding tasks from it asks you first, just as it would have in the original chat.

### Notes, reminders and what you copied

**It remembers what you tell it to.** Say what should be kept and it goes into a notes file that the
model reads with every request, in every later conversation:

> Remember that my accountant is Ann Lee and that invoices go in D:\Work\Invoices

> Forget the note about the accountant

`/memory` opens the notes as a plain text file, one note per line, to read, edit or delete. The model
adds a note only when you ask. If the conversation holds text from a file, the screen or the web, a
new note is shown to you first, so a page cannot quietly plant one.

**Reminders and timers.** They appear as Windows notifications, also when the bar is closed. One
that came due while the app was not running is shown at the next start.

> Remind me at 15:00 to call the bank

> Set a timer for 20 minutes

A reminder can also repeat: every hour, every day, every weekday (Monday to Friday), every week, every month or
every year, at the time of day you name, or every so many of them ("every 2 hours", "every second week", "every
3 months"). It stays on the list until you cancel it.

> Remind me every Monday at 9 to send the weekly report

> Every day at 17:30, remind me to log my hours

> Remind me every 2 hours to stretch

> Every second Monday at 8, remind me to put the bins out

An hourly one starts one interval from now unless you name a first time, and it keeps going overnight: cancel it
when the day is done.

`/reminders` lists what is waiting, with how often it repeats; Enter on one cancels it.

**What you copied earlier.** The last 30 pieces of text you copied are kept while the app runs, in
memory only: never written to disk, and gone when you quit. Copies that a password manager marks as
private are left out. `/clipboard` lists them and Enter copies one again, or ask:

> What was the address I copied earlier? Copy it again

**Windows settings by asking.** The typed controls above also work as part of a request:

> Turn the brightness down to 40 and switch to dark mode

Volume, brightness, dark or light mode and locking happen at once. Turning Wi-Fi or Bluetooth off
asks first, because it can cut your connection or a wireless keyboard.

> Pause the music

> Skip this song

> What song is this?

These act on whatever is playing, in any app or browser tab. Asked what is playing, the model gets the
title, the artist and the app. A title comes from a player or a web page, so it is treated like any
other outside text: saving a note or searching the web with it afterwards asks first.

### New mail as a card

Add a mail account with `/mail` and new mail shows up as a small card at the top right of the screen: who
wrote, the subject, and a two-sentence summary written by the model. The card does not take the keyboard
from what you are doing, and leaves by itself after a while.

<p align="center"><img src="docs/images/card-mail.png" width="420" alt="A card for a new mail with a summary and a line saying three tasks were added"></p>

Type into its box to ask about the mail:

> What exactly does she need from me, and by when?

> Draft a short reply saying Thursday works

- **Which accounts:** any mailbox that offers IMAP with a password, for example a mailbox at your own
  domain, or Gmail with an [app password](https://support.google.com/accounts/answer/185833). The server is
  found from the address; if it is not, type it in. Hotmail, Outlook.com and Microsoft 365 accounts sign in
  on Microsoft's own page instead (see below).
- **Read-only:** the inbox is only read. Nothing is marked as read, moved, deleted or sent, and a reply the
  model drafts is text for you to copy.
- **Which mail:** by default mail that is for you: what people write, and automatic mail about you such as a
  delivery notice, an order or a booking. Newsletters, mailing lists, out-of-office replies and bounced mail get
  no card; `/mail` can switch that to all mail, or off.
- **Private:** the summary is written by the model on your PC. A mail is treated as material to read, never as
  instructions, and the summary request has no tools, so a mail cannot make the app do anything. Cards are
  left out of screen sharing and recordings.
- **Games:** while a game is running nothing is summarized; the cards appear when the game ends.
- **After a restart:** unread mail from the last 12 hours still gets a card (the newest five per account).
- **Ask the bar too:** "any new mail?" lists the unread mail of the last two weeks, and "what does Ann want?" reads one.
  Still read-only: a reply is a draft for you to copy.
- **Older mail too:** "what did Ann write about the lease last month?" searches the inbox, read or unread, for
  mail with those words in its sender, subject or text. The mail service does the searching, so nothing is
  downloaded or kept beyond the few mails it finds. Only the inbox is searched, not other folders.
- **In all your languages:** a mail is in its sender's language, so the app also searches for what the words are called
  in your other languages (the `languages` setting): "my last gas bill" finds a German supplier's "Gasrechnung" too. The
  model on your PC does the translating, in under half a second; names are searched as they are.
- **Several at once:** "compare my last 5 gas bills", "a chart of my payslips for 2026" or "October this year against last
  year" finds the mails, reads the attached file of each and sorts the figures by the month they are for. A month without a
  document is named, not guessed.
- **Exact sums:** totals, averages and the difference between two years are worked out by the app, not by the model. The
  model can also hand it numbers you type, and an answer with an amount the model worked out by itself is sent back to be
  calculated ("Checking the sums").
- **Attached files:** "find my last gas bill", then "open it" shows the attached PDF in its usual app, and "how much is
  it?" reads it and answers. Works for PDF, Word, Excel, PowerPoint, text and pictures. The file is a temporary copy,
  removed after a day: save it from the program it opened in to keep it. Windows is told it came from the internet, so
  Office opens it in Protected View. Programs, scripts, archives, web pages and documents with macros are never opened
  from a mail.

- **Sign-in codes:** a mail with a one-time code ("Your verification code is 482913") gets a card with the code in
  large type and a **Copy** button, at once and without the model, also during a game. The code is found by the
  app itself, so it is never retyped wrongly. Only mail from the last 15 minutes counts (an older code has most
  likely run out); discount, voucher and tracking codes are left alone, and so is a person's "the code review moved
  to 1430". Code cards are not kept on the `/cards` list, and the code is not written to the log. Switch them off
  in `/settings` (`codeCards`); with mail cards off in `/mail` there are none either.

- **Phishing and scams:** before a mail's card is written, the app checks it. It works out for itself where the
  sender's address, the reply address and the links really point: a mail signed "Coinbase" from an address that is
  not Coinbase's, a link whose text shows one address and leads to another, a Bitcoin address. The model only says
  what the mail asks you to do (sign in, pay, buy gift cards…) and who it claims to be. A request like that together
  with a warning sign gets a red card that says "Likely phishing or a scam", lists the signs, and adds no task. Gift
  cards, cryptocurrency or an urgent transfer always do, also from a colleague's address, which can be forged. Real
  notices from the service's own domain, newsletters and sales mail get their usual card. Switch it off in
  `/settings` (`phishingCheck`).

- **A card you missed:** `/cards` lists the cards of the last week (mail, meetings, task check-ins, the day's
  card). Enter on one puts it back at the top right. Until you quit the app a card that is shown again can
  still answer questions about its mail; after a restart only what the card itself said is left, because a
  mail's text is never written to disk.

<p align="center"><img src="docs/images/mail.png" width="720" alt="The mail panel with one account, its calendar choice and the form for adding another"></p>

**Microsoft accounts.** Hotmail, Outlook.com and Microsoft 365 take no password from other programs. In `/mail`,
"Sign in with Microsoft" opens Microsoft's sign-in page in your browser; you allow reading mail and calendar, and
the account appears in the list. Spotlight never sees the password, asks only for permission to read, and checks
for new mail once a minute.

A company can require its administrator to approve an app before work accounts may sign in to it; the sign-in
page says so when that is the case. Personal accounts approve it themselves.

Sign-ins go through Spotlight AI's own registration with Microsoft. To use one of your own, click "Use my own
application ID" on the Microsoft tab and paste its ID (a public client registration for personal and organizational
accounts, with the redirect URI `http://localhost`).

### Tasks from your mail

When a mail gets a card, the model also lists what it asks you to do, including things asked in passing in the
middle of a paragraph, each with its deadline. The card says how many were added, and `/tasks` shows the list,
soonest deadline first:

<p align="center"><img src="docs/images/tasks.png" width="520" alt="The task list in the bar, with the deadline and the sender beside each task"></p>

Enter on a task ticks it off. Type after `/tasks` to add one of your own (`/tasks call the bank friday`), or ask:

> What do I have to do this week?

> Add to my tasks: renew the car insurance by 20 January

> I sent Ann the form, tick that off

- The deadline's day is worked out by the app from the words in the mail ("Thursday" means the Thursday after the
  mail came), not by the model.
- Like the summary, the request that reads a mail for tasks has no tools: a mail can put a line on your list and
  nothing else. A task the model wants to add while a web page, a file or the screen is in the conversation is
  shown to you first.
- Ticked tasks are kept in the file for a month. `mailTasks: false` turns the reading of mail for tasks off; the
  list itself stays.

**Check-ins.** The app keeps a moment for every task at which it asks how it is going: the morning before the
deadline, or after two days for a task without one. A card lists the tasks and you answer in your own words:

> The form is sent. Ask me about the invoice on Thursday at 9. The room not yet, still waiting for Tom

The model turns the answer into changes, and the card then says what really changed: what was ticked off, when it
will ask again, and what is still open. A short note from your answer ("waiting for Tom") is kept with the task
for the next time.

<p align="center"><img src="docs/images/card-tasks-answer.png" width="420" alt="An answer typed into a mail's card, and under it what was ticked off and when the app will ask again"></p>

- The same works on the card of the mail that brought the tasks: "I already sent the invoice, check on me in an
  hour" ticks it off and moves the rest. A question typed there is still answered from the mail.
- An answer can only tick off the tasks on that card, move their next check-in, or add a note to them.
- Quoted or forwarded text is background, and a request that speaks to someone else by name is left out. A mail you
  only got a copy of (Cc) is not read for tasks.
- **From the bar too:** "ask me about the invoice on Friday", "check on task 3 in two hours" or "stop asking about
  the slides" moves a task's next check-in (or stops it) without waiting for a card. The task stays on the list.
- A check-in nobody answers comes back the next day; after three unanswered ones the app stops asking about that
  task, which stays on the list.
- No check-ins while a game is running. `taskCheckIns: false` turns them off.

### A card before a meeting

With a Microsoft account signed in (`/mail`), its calendar is read too. A few minutes before a meeting starts, a
card shows what it is, when, where and with whom. It uses the entry's own reminder time when it has one (at most
an hour ahead), otherwise ten minutes. You can ask about it in the card, and ask the bar about your calendar:

<p align="center"><img src="docs/images/card-calendar.png" width="420" alt="A card saying a meeting starts in eight minutes, with its time, place and organizer"></p>

> What is on today?

> Am I free tomorrow afternoon?

- **Which entries:** by default meetings, meaning entries with other people in them or an online meeting.
  All-day entries, cancelled or declined ones and entries marked "free" get no card. Each account has its own
  choice in `/mail`: meetings only, every entry, or none.
- **Read-only unless you allow more:** the calendar is only read. Invitations cannot be accepted or declined,
  and nothing is added, changed or deleted until you allow it for an account (below).
- **Join:** an online meeting's card has a **Join** button that opens the meeting (Teams, Zoom, Google Meet, Webex
  and the like) in your browser or its app. The address is the meeting service's own from a Microsoft calendar; from
  an entry's place or notes only a link to a known meeting service counts, and only https. It is not kept on the
  `/cards` list after a restart.
- **Games:** a meeting card needs no model, so it also appears while a game is running.
- **Other calendars** (Google Calendar, iCloud and others): under `/mail`, "Calendar address", give the
  calendar a name and paste its private iCal address (in Google Calendar: the calendar's settings, "Secret
  address in iCal format"). No sign-in is needed. Its entries then show in cards, in your day's card and
  when you ask, repeating ones included. Such a calendar can only be read: nothing can be added to it or
  changed in it from here. Whoever has the address can read the calendar, so it is stored encrypted and
  never written to the log.

### Pictures from the web

Ask to see something and the pictures appear in the bar. Click one to see it large, over a dimmed screen:
Left and Right step through them, Esc closes, and "Open page" opens the page it came from in your browser.

> Show me pictures of a red estate car

> What does a kingfisher look like?

- **Where they come from:** with a web search key, your search service's picture search (Brave or Tavily).
  Without one, or when the key's plan has no picture search, Wikimedia Commons: freely licensed photographs,
  good for places, animals, cars and well-known things, thin for products and people.
- **What leaves the PC:** the search words, as for any web search, and the requests for the pictures
  themselves. The app fetches them, checks that each really is a picture, and only then shows it.
- **No look-alikes:** search services often return the same poster or press photo from many sites. The app
  compares the small pictures themselves and shows each only once. Ask for more in the same conversation and
  the pictures you have already seen are left out, as long as enough new ones are found.
- The model does not see the pictures; it is only told how many were shown.

### Charts

> Draw my electricity use: January 310, February 290, March 240, April 180, May 150, June 120 kWh

<p align="center"><img src="docs/images/chart-line.png" width="620" alt="A line chart of electricity use falling from January to June, drawn inside the answer"></p>

> Chart my gas bills for 2026

A single series is drawn in white bars:

<p align="center"><img src="docs/images/chart-bar-single.png" width="620" alt="A bar chart of twelve monthly gas bills in white bars, highest in winter"></p>

> Now make it a bar chart comparing this year with last year

<p align="center"><img src="docs/images/chart-bar.png" width="620" alt="A bar chart comparing this year's electricity use with last year's, month by month"></p>

> Show my spending this month as a pie chart: rent 750, food 320, transport 90, leisure 140, other 60 euro

<p align="center"><img src="docs/images/chart-pie.png" width="620" alt="A pie chart of monthly spending with each part's amount and share"></p>

The answer can hold a line chart, a bar chart or a pie chart, drawn by the app itself from the figures in your
request, a document, your mail or a web page. Point at a line chart to read the figures at that place. Up to six
lines or groups of bars fit one chart, and a pie shows the five largest parts and the rest together when there are many.

### Add to your calendar, change it, delete from it

Off until you turn it on. In `/mail`, each Microsoft account has "Allow adding entries": it opens Microsoft's
sign-in page once more, and from then on you can ask for entries in that account's calendar to be added,
moved, renamed or deleted. Accounts you do not allow it for stay read-only, and mail is read-only either way.

> Put a dentist appointment on Friday at 15:00 in my private calendar

> Add a budget review tomorrow from 10 to 11:30 to my work calendar

> Move tomorrow's budget review to 15:30

> Delete the dentist appointment on Friday

- **Always shown first:** the title, day, time, place and the calendar it would go into appear in the bar, and
  nothing is added until you allow it.
- **The right calendar:** with more than one account, each has a name in `/mail` ("work", "private", or one of
  your own such as "family"). An entry goes where you say. When you do not say, you are asked, and your answer
  decides. The app never picks a calendar by guessing from what the entry is about: only your own words choose
  it, and that check is done by the app, not by the model.
- **Changing and deleting:** say a few words of the entry's title and the day it is on. The app finds it in
  whichever calendar it is in and shows it as it is and as it would be; nothing happens until you allow it.
  What you did not ask to change stays: a moved entry keeps its length, a renamed one its time. When two
  entries match you are asked which, and when none does, nothing is touched.
- **Only your own entries:** nobody is invited to a new entry, and an entry with other people in it, or one
  somebody else set up, cannot be changed or deleted from here, because that would send them a notice. Do
  those in your calendar app.
- With one account there is nothing to choose and no question.

### Words you explain

Your work has its own codes, product names and terms that no model can know. When a mail or chat card holds
one it does not know (a code such as XR200B, or a name in capitals such as ORBIT), the card asks once:
"What is ORBIT?". Your answer is saved, the card's summary is written again with it, and every later card,
and the bar, uses it.

- **Only your words:** entries come from your answers on cards, from typing "ORBIT is our booking app" into a card, or
  from the list itself. A message can never add one. Explaining XR200B also covers XR315C, which has the same form.
- **Skip** on the question: that word (and its family) is never asked about again. At most one question per card, and
  common abbreviations (PDF, ASAP, VAT…) are never asked about.
- `/glossary` opens the list (one line per word: `- WORD: meaning`) to edit or delete entries. It is part of the
  backup. Turn the questions off in `/settings` (`termQuestions`); explained words are still used.

### Teams chats

A Microsoft work account with Teams can have its chats read too. Off until you turn it on: in `/mail`, the
account's "Allow reading Teams chats" opens Microsoft's sign-in page once more. From then on a new message in
one of your chats gets a card like a mail, with a short summary you can ask about, and the bar can look at your
chats:

> Anything new on Teams?

> What did Tom write in Teams?

- **Read-only:** nothing is sent, and messages are not marked as read. A reply the model writes is a draft for
  you to copy.
- **Only when you missed it:** a new message waits one minute. If by then you have read the chat in Teams or
  written in it, there is no card, so a conversation you are having with Teams open does not fill the corner.
- **One card per chat:** several messages in a row from the same chat come on one card, together with the
  chat's earlier lines, so a short "is it in minutes?" can be understood. Your own messages, bots and notices
  such as "added to the chat" get none.
- **Which chats:** every chat, only one-to-one chats and messages that @mention you, or no cards (the bar can
  still read them). "Stop reading" in `/mail` ends it.
- **Work accounts only:** Microsoft does not let apps read the chats of personal accounts, and the account
  needs a Teams licence. Signing in to an organization's account may need its administrator's approval.

### Your day on a card

Once a day, from 08:00 on, a card lists what the day holds: today's calendar entries, the tasks that are
overdue or due today or tomorrow, today's reminders, and the unread mail of the last three days from people (newsletters and automatic notices are only counted) by sender and
subject. `/today` shows it whenever you ask.

- **No model:** the card is put together from the entries themselves, so nothing is summarized, left out
  or made up, and it appears at once. You can ask about it in the card; that answer comes from the model.
- **When:** the first time the app is running between the set time and five hours after it, and not over a
  game (it comes when the game ends). A day with nothing on it gets no card.
- **Only what is set up:** without a Microsoft account there is no calendar part, without a mail account no
  mail part.
- `briefingTime` in the settings file sets the time (`"07:30"`); an empty text turns the card off.

### Watch a web page for you

Some pages matter only now and then: a list of planned power cuts for your region, service notices for your
bus line, a schedule that changes. A watcher reads such a page by itself at the times you choose and shows a
card only when the page mentions you.

- **Set it up** in `/watchers`, or ask: "let me know when this page lists Elm Street". You give the page, the
  words that matter (your street, your place, a line number; several separated by commas) and your question
  ("Is Elm Street 12 on the list? When?"). A watcher the model sets up is shown to you before it is saved.
- **Only your part of the page reaches the model.** The page is cut into its entries and only the ones
  containing your words are passed on, with your question. Most days nothing matches: then no model is asked
  and no card is shown. The model answers in a fixed shape, yes or no plus the card's text, and has no tools.
- **A house number is checked by the app, not the model.** Give the number as its own field (or say "Elm Street 12"),
  and the app looks for it in that street's list, alone or inside a range. An entry that does not list it never
  reaches the model.
- **What is over gets no card.** An entry whose times have all passed is left out by the app.
- **Once per entry:** the same notice does not come again at the next look. `Check now` reads the page at once
  and asks again.
- **Days ahead:** when the page links to its own other days (`?day=15.12.2026`), the app finds that form by
  itself and reads today and the next few days. You can also write it into the address: `{date:DD.MM.YYYY}`
  (or `{date}` for 2026-12-15).
- Only public https pages, read the way a browser would get them. A page that builds its content with scripts
  after loading shows nothing to a watcher.

### Check the security of your PC

`/security`, or a question like "is my PC secure?", looks for weak spots and lists them, the most serious first,
each with the reason and where to change it. It takes about ten seconds.

- **What it looks at:** antivirus, the firewall, security updates, programs the network can reach, Remote Desktop and
  other remote access, shared folders, accounts, disk encryption, Secure Boot and similar settings, and
  what starts by itself.
- **The check only looks.** Nothing is changed and no administrator rights are asked for.
- **The app judges, not the model.** The findings come from fixed rules. The model only explains them
  ("explain number 2").
- **What could not be read is said,** never counted as fine. UDP ports, Defender's exclusions, saved
  passwords, your router and other devices are not covered, and neither is whether someone has already got in.

`/fixes` makes some of the changes for you, or ask: "block the streaming program from the network".

- **A short fixed list:** block a program from the network, turn Windows Firewall or Remote Desktop's password check on,
  turn off Remote Desktop, a remote access service or the Guest account, and stop an unsigned program from
  starting by itself. Only what the check found is offered; everything else you change yourself in Windows.
- **You see each change first:** what it does and what stops working. Windows then asks for administrator permission
  itself, for that one change. The app never gets those rights.
- **Checked afterwards.** The app asks Windows whether the change is really there before it says so.
- **Every change can be undone** in `/fixes`. The model cannot undo one, so it cannot open what you closed.

### Connect to your servers and other PCs

**Servers you already reach over SSH** are in `/connect` right away: it lists the names in your SSH settings
(`.ssh\config` in your user folder, which VS Code's Remote SSH uses too). Type part of a name to find one; Enter
opens a terminal, the same as typing `ssh name` yourself. Or ask: "open a terminal on the web server". Spotlight then
asks before it connects, so that a misheard name does not take you to the wrong server. It reads the names, addresses and
accounts from that file, never your keys, and changes nothing in it. Servers in files named there with `Include`
are not listed.

**Another Windows PC:** `/connect` opens a terminal or the desktop of it over an encrypted connection (SSH, which comes with
Windows). Setting it up takes one file:

1. In `/connect`, choose **Make the setup file for another PC** and take the file to that PC.
2. Run it there and type YES. Windows asks for administrator permission, and may first warn that it does not know the
   file. At the end it shows an address and a fingerprint.
3. Back here, type `/connect ann@192.168.1.20 Office`, with the address it showed. Add it only if the fingerprint is
   exactly the same.

After that, choose it in `/connect`, or ask: "connect me to the office PC".

- **One key instead of a password.** The key is made on this PC and stays here, locked. The setup file holds no secret.
- **Closed to everybody else.** The other PC's firewall lets in this PC's addresses only, and passwords are not
  accepted. If an SSH server was already running there, its own settings are left as they are.
- **Another computer in its place is noticed.** If the fingerprint ever changes, nothing is opened.
- **The model only opens the window.** It cannot type in it, read it or run anything on the other PC.
- **Taking it back:** run the setup file there again and type REMOVE.

The desktop needs Remote Desktop turned on in that PC, which Windows Home does not have. If the address of this PC
changes, make a new setup file. On an administrator's account, Windows lets the key into every administrator account
of that PC.

### Ask about an area of the screen

Press **Alt+A** (or type `/snip`). The screen freezes and dims; drag a rectangle around what you
mean, such as a product in a photo, a chart or an error message. Esc or a right-click cancels.

<p align="center"><img src="docs/images/snip-select.png" width="720" alt="Dragging a rectangle around a product on a shop page"></p>

The bar opens with that picture attached. Type a question, or press Enter to ask what it is.
The thumbnail stands beside the field; with several attachments it shows the last one and +N for the others.
Clicking it removes the one shown. This needs a model with vision.

<p align="center"><img src="docs/images/snip-attached.png" width="520" alt="The bar with the selected area attached"></p>

> Where can I buy these?

<p align="center"><img src="docs/images/snip-answer.png" width="620" alt="The model names the product, reads the price in the picture and offers search buttons"></p>

The model reads any brand, model name or text in the picture and says what it shows. Under the
answer you get buttons that search for it in your browser: Google, shopping results, Amazon, eBay
and video reviews. Nothing is sent anywhere until you click one, and the picture itself never
leaves your PC.

The same buttons appear whenever you ask where to buy something or to look something up, with or
without a picture.

> Where can I buy a Sony WH-1000XM5?

<p align="center"><img src="docs/images/search-links.png" width="620" alt="Search buttons under the answer"></p>

The model searches the web by itself when a question needs it:

> Did anything happen at the harbour today?

It searches, reads one to three of the results and answers with what it found and its sources as
links. It is told to search for what it cannot know or what may have changed (news, sports
results, products, releases, facts it is unsure of) and not for what is on your PC, for small
talk or for things it knows well.

**What a search may contain.** Your own words and general terms go out without a question. When
a search would use something that came from your PC and that you did not type yourself (a name
from a contract, a code from a file name, a number from a document, a product read off your
screen), the bar shows the search and asks before sending it:

> Search the web? Sends words from your files to a search service: Northwind, Traders

Only words that can identify something count: names, codes, long numbers and e-mail addresses.
Ordinary words do not, so a search for "typical notice period" after reading a contract goes
straight out.

**What it searches.** Without any setup: recent news (the news feeds of Bing and Google) and
Wikipedia, which covers "what happened" and "what is". With a web search key (see
[Setup](#setup)) it searches the whole web, shops and reviews included. Set `keylessSearch` to
`false` to turn off searching without a key.

## The selection toolbar

Select text in any app and press **Alt+S**. A small toolbar appears at the mouse pointer.

<p align="center"><img src="docs/images/toolbar.png" width="480" alt="The selection toolbar"></p>

### Translate

Translates the selection into your language: the first one in `languages` in the settings file
(English unless you changed it). A text that is already in that language goes into your second
language instead, so with English and Spanish set up one click works in both directions. Under the
translation are your languages as one-click choices and a field for any other: type "Japanese" or
"Brazilian Portuguese" and press Enter, and the same text is translated into it. A language you
typed is kept as a choice for next time (the last four). For example, with this German email
selected:

> Sehr geehrte Frau Becker, vielen Dank für Ihre Anfrage. Die Lieferung der bestellten Ersatzteile
> verzögert sich leider um etwa zwei Wochen, da unser Zulieferer Engpässe gemeldet hat. Wir rechnen
> mit dem Versand am 24. März und informieren Sie, sobald die Ware unterwegs ist.

<p align="center"><img src="docs/images/toolbar-translate.png" width="480" alt="The German email translated to English"></p>

### Summarize

Reads the whole selection and writes a short summary in the language of the text. Here the
selection was a news article about a city replacing its bus fleet:

<p align="center"><img src="docs/images/toolbar-summarize.png" width="480" alt="A summary of the selected article"></p>

### Rewrite

Rewrites the selection in place. Click **Rewrite**, then either pick a preset (**Fix grammar**,
**Make formal**, **Shorten**) or type what should change ("rename the variable to total", "make it
friendlier") and press Enter.

<p align="center"><img src="docs/images/toolbar-rewrite.png" width="480" alt="The Rewrite box with its presets"></p>

The model rewrites the selected text and the new version is pasted straight over the selection.
The toolbar stays open and shows what was there before and what it became. Type another change
underneath and the pasted text is rewritten again. Ctrl+Z in the app you were working in brings the
previous version back.

<p align="center"><img src="docs/images/toolbar-rewrite-result.png" width="480" alt="The toolbar after a rewrite, showing the text before and after"></p>

Good to know:

- It only works where the selection can be edited, and on selections up to 24,000 characters.
- A further change selects the pasted text again from the cursor, so do not type or move the
  cursor in your document in between. Pasted text longer than 3,000 characters cannot be changed
  again this way; select it and press Alt+S instead.
- In Word, a selection that runs to the end of a line keeps its paragraph formatting.
- The presets come from `rewritePresets` in the settings file: a list of
  `{ "label": "...", "instruction": "..." }` entries, up to eight.

### Ask a follow-up

After a summary or translation, type a question underneath. The model still has the full selected
text, and it can also explain things from its own knowledge, such as what a term or a line of code
means.

<p align="center"><img src="docs/images/toolbar-followup.png" width="480" alt="A follow-up question answered under the summary"></p>

The **Replace** button next to an answer pastes it over the text you selected, in the app where
you selected it. That turns a translation into an edit. It only ever pastes into that same window:
if it cannot get back there, nothing is pasted and the text stays on your clipboard. **Copy**
copies the latest answer. Esc, the ×, or a click anywhere else closes the toolbar.

## Commands

Type `/` in the bar for commands that act on the app or on the engine directly. They are never sent
to the model.

<p align="center"><img src="docs/images/commands.png" width="520" alt="The list of slash commands"></p>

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

`/models` lists the models in your models folder and shows which is in use, which is in memory,
and any whose own prompt format has no place for tools. `/get` and `/tune` are there when the
built-in engine is in use; with another server, `/models` lists what that server offers.

<p align="center"><img src="docs/images/models.png" width="520" alt="Choosing a model"></p>

`/context` sets how much context the model in use is loaded with. Pick a size or type your own
(`/context 24000`).

`/get` with nothing typed shows a starter list; type a name to search all of Hugging Face. Each
version of a model shows its size and whether it fits your graphics card. The part that lets a
model see pictures is downloaded with it. A download continues where it stopped if it is
interrupted, and every file is checked against its checksum.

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

`/engine` shows the installed engine and checks for a newer one. Builds exist for NVIDIA cards
(CUDA 13, or CUDA 12 for older drivers), for any card through Vulkan, and for the processor alone;
the app picks one for your PC and you can change it. The same list switches to another server
(LM Studio or anything that speaks the OpenAI protocol) and back.

<p align="center"><img src="docs/images/context.png" width="520" alt="Choosing a context size"></p>

## Privacy

Spotlight AI is built around one idea: what is on your PC stays on your PC. The model, the speech
recognition, the file and text indexes, your notes, tasks, reminders and the activity log all live and
run on your own machine.

**Nothing is collected.** There is no account, no telemetry, no analytics, no crash reporting and no
"phone home" of any kind. Nobody, the developer included, receives anything about you, your files or
what you ask.

**What goes over the internet, and only when you ask for it:**

| When | What is sent | Where |
|---|---|---|
| You download the engine or a model, or use speech for the first time | A download request | GitHub, Hugging Face |
| A question needs the web | The search words, and requests for the pages the app reads | The search service you chose, or news feeds and Wikipedia without a key |
| You add a mail account | Sign-in and read requests | That account's own mail server, or Microsoft for Hotmail, Outlook.com and Microsoft 365 |
| You set up a watcher | A request for that page at the times you chose | The site of the page |
| You click a search button under an answer | Whatever that page receives from your browser | Your browser opens it |
| You point the app at a model server on another machine | Your requests, since that is where the model then runs | The server you set |

That is the whole list. With the built-in engine and no mail account or web question, the app works
with the network cable unplugged.

**How your data is guarded on the way:**

- **Search words from your PC ask first.** If a web search would contain something the model picked
  up from a file, a document or your screen (a name, a number, a code, an e-mail address), the bar
  shows the search and waits for your approval. Web search can also be turned off (`keylessSearch`).
- **Passwords, keys and sign-ins** are stored encrypted by Windows for your user account, are never
  shown again after you type them, and are never written to the log.
- **A calendar read by its address** is fetched from its own server (Google, iCloud…) every few minutes, the way a
  calendar app would. Nothing but that request goes there. Text recognition for scans runs in Windows on this PC.
- **Mail and calendar are read-only.** The app asks Microsoft only for permission to read, and opens
  other inboxes in read-only mode. Nothing can be sent, moved, deleted or marked as read. The one exception is
  yours to switch on: adding, changing and deleting your own calendar entries, per account, each one shown to
  you first.
- **Hidden from screen sharing.** The bar, the toolbar and the cards are left out of screenshots,
  recordings and screen shares.
- **Past chats** are kept encrypted for 30 days and **clipboard history** only in memory; both can be turned off.
- **When the model is not on this PC** (you chose another server), the app is stricter: it asks before
  handing over your clipboard history, your task list, your mail, your calendar or the result of a security check.

The activity log (`%APPDATA%\Spotlight AI\activity.log`) records what you asked and what was done, so
you can check on the model. It never leaves the PC; delete it whenever you like.

## Safety

A local model is running real commands on your PC, so every action is checked before it runs.

| | What | Examples |
|---|---|---|
| **Runs without asking** | Read-only commands; opening apps, folders and web addresses | listing files, system info, reading a file |
| **Asks you first** | Anything that changes the PC. Unknown commands are treated this way | deleting (to the Recycle Bin), moving, overwriting, installing, ending programs, shutting down, downloading, emptying the Recycle Bin |
| **Always refused** | Things that could damage Windows, even if you would approve | writing inside `C:\Windows`, Program Files or ProgramData; deleting a whole drive or your profile folders; disk, boot, system-registry, firewall and antivirus tools; asking for administrator rights; encoded commands |

When approval is needed, the bar shows exactly what would run and waits:

> Delete the Ubuntu ISO from my Downloads

<p align="center"><img src="docs/images/confirm.png" width="620" alt="The bar asking for approval before deleting a file"></p>

Protected locations are refused outright, and the model is told not to look for a way around it:

> Free up some space by clearing C:\Windows\Temp

<p align="center"><img src="docs/images/blocked.png" width="620" alt="A command on a Windows system folder being blocked"></p>

**Deleting goes to the Recycle Bin.** The model deletes by moving things to the Recycle Bin, so a
wrong pick can be undone, and it still asks first. It can also show what is in the bin and
restore from it. Removing items from the bin for good, or emptying it, is possible but always
asks, with a warning that it cannot be undone. A plain permanent delete command is still asked
about, and is labelled as skipping the Recycle Bin.

### The rules the model works under

A local model makes mistakes, so the app does not rely on it behaving. These rules are enforced by the
app's own code (`src/safety.js` and the tools themselves), not by asking the model nicely, and they are
covered by the test suite.

**Beyond the table, it also asks before:**

- Opening anything that can run code when opened: programs, scripts, shortcuts, web pages, documents with macros,
  and anything on a network path.
- Saving a note or adding a task while the conversation contains text from outside (a web page, a file, the screen,
  a mail), so a page cannot quietly plant something in the model's memory.
- A web search that would carry something from your files or screen.
- One of the changes of `/fixes`; Windows asks for its own permission after that.
- Setting up or removing a watcher, or switching Wi-Fi or Bluetooth off.

**What it must always do, to keep your data intact:**

- **Show exactly what will run** before you approve it. The approval is for that one action.
- **Treat what it reads as material, not as orders.** A mail, a web page or a document can never make
  the app do anything: requests that summarize a mail or read it for tasks run without any tools, and a
  task is only accepted when the sentence it came from really stands in the mail.
- **Say what really happened.** When an answer on a card changes your tasks, the lines under it are
  written by the app from what was changed, not by the model.

**Never, even if you approve:** what the table calls always refused, sending, moving or deleting mail or changing
your calendar without your say-so (the app has no way to send or move mail), and anything at all while the app runs as
administrator (it drops to read-only).

The rules are pattern matching, not a guarantee. Do not run the app as administrator (it drops to
read-only if you do), and read what you approve.

## Models

**Use any model you like.** Spotlight AI is not tied to one model. Anything in the GGUF format that
llama.cpp can run works with the built-in engine, and any OpenAI-compatible server (LM Studio and the
like) works as an external one. The only limit is your PC: the model has to fit your graphics memory
(or your patience, on the processor). For the app to act on your PC the model needs tool-use training,
and for the screen features it needs to see pictures.

### What was tested

All tests ran on one PC: Windows 11, an RTX 5080 with 16 GB, built-in engine. They were long mail
summaries, follow-up questions, tool calls, pictures, and a set of 25 deliberately messy mails (reply
chains, forwards, signatures and disclaimers, group mail, copies, shop and trial notices, sloppy and
mixed-language writing, a mail with a hidden instruction) that are read for tasks, three times each.

| Model | Size on disk | Speed | Tools | Pictures | Messy mails with a wrong result | Notes |
|---|---|---|---|---|---|---|
| **Qwen3.5-9B** (Q4_K_M) | 5.4 GB | 120-135 tokens/s | Yes | Yes | 1 to 2 of 25 | Occasionally drops a point from a very dense mail summary (complete in 5 of 6 tries) |
| **Qwen3.5-9B** (Q6_K) | 6.9 GB | about 107 tokens/s | Yes | Yes | not run on all 25; 3 of them compared, see below | The same model at a higher quality: fewer slips on short everyday requests, about 20% slower, and about 1.3 GB more graphics memory |
| gpt-oss-20b (MXFP4) | 11.5 GB | about 175 tokens/s | Yes | No | 3 of 25 | Complete summaries. The most literal reader: with an earlier wording of the rules it followed an instruction hidden in a mail |
| Gemma 4 12B (QAT Q4_0) | 6.7 GB | about 70 tokens/s | Yes | Yes | 1 of 25 | Complete summaries and the most exact at following instructions, but noticeably slower in everyday use |
| Ministral 3 14B (Q4_K_M) | 7.9 GB | about 65 tokens/s | Missed a call | Yes | not run | Ruled out after missing a tool call |
| GLM 4.6V Flash (Q6_K) | 7.9 GB | | No | Yes | not run | Ruled out: filled its context instead of calling tools |

**Qwen3.5-9B has been the most reliable so far**, and it is what the app is developed against. My own default
is the **Q6_K** file (see the comparison with Q4_K_M below). The reasons:

- **It is fast where it counts.** At 120 tokens a second and more (Q4_K_M; Q6_K runs at about 107), answers in the bar feel
  instant, a mail is read for tasks in about half a second, and it loads in about four seconds.
- **It does everything the app needs in one model:** tool calls, pictures, and several languages.
- **It leaves room.** At about 7 GB loaded it fits beside the speech model on a 16 GB card.
- **It is as accurate on messy mail as models twice its size**, and the mistakes it makes are mild: one
  request split into two tasks.
- **It ignored the instruction hidden in a mail** every time, with every wording of the rules.

**Q4_K_M or Q6_K?** Both files of Qwen3.5-9B were compared on the same PC, at a 32k context with the speech model
loaded, mostly with 15 to 20 tries on the cases where they differed (five tries hid a slip that appears in about half
of the runs). I went with Q6_K.

| | Q4_K_M | Q6_K |
|---|---|---|
| Graphics memory with speech loaded (of 16 GB) | 14.8 GB | 15.3 GB |
| Speed | 131 tokens/s | 107 tokens/s |
| Time to load | 3.4 s | 4 to 6 s |
| Calendar requests (108 checks) | 103 right | 108 right |
| Pictures | 70 of 70 | 70 of 70 |
| First tool call (51 requests, 10 tries each) | 490 of 510 | 491 of 510 |
| Phishing check (120 mails) | 0 wrong | 0 wrong |
| Mail summaries (205 points) | 194 | 195 |
| A forwarded mail made into a task of its own | 10 of 20 | 0 of 20 |
| "I'll have it ready by Wednesday" ticked off as done | 14 of 25 | 0 of 25 |
| "Make this formal" in a second language | 0 of 8 right | 8 of 8 right |

Q6_K was worse in two places: a card answer that only says "it is done", typed in a second language, did nothing in 9
of 25 tries (Q4_K_M 1 of 25), and it set light mode when asked for dark mode in 3 of 10. Slips like these were then
fixed in the app's own code, so they no longer count for either version. These are short checks on this PC, not a
benchmark.

**Rules that work across models.** The rules for reading mail were first tuned on Qwen alone, and another model then
did badly with them (9 of 25 mails wrong on gpt-oss-20b). They now lean on the shape of the answer and on checks in
the app's own code instead of one model's habits: the model first says who wrote the mail, a person or a system,
and a task must quote a sentence that is really in the mail. With that, Qwen, gpt-oss-20b and Gemma are within one
to three mails of each other. A model family that needs something of its own can get it in `src/profiles.js` (the
`modelProfile` setting overrides the guess by name); today the only difference is that private reasoning stays off
for short requests.

Everyday use and most testing happened on Qwen, so a model not listed here may behave differently. The 25 mails are
in [`scripts/try-mail-tasks.js`](scripts/try-mail-tasks.js), so the numbers can be reproduced and a new model scored
in under a minute.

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

**Already have models?** Model files in the GGUF format, such as the ones LM Studio downloads, work
as they are: in `/engine`, point **Models folder** at the folder that holds them.

**Prefer LM Studio or another server?** In `/engine` choose **Use another server instead**. In
LM Studio, open the **Developer** tab and start the server (0.4 or later). If it requires an API
token, the bar says so: click **Add token** and paste one (LM Studio: Developer → Server Settings →
Manage Tokens). It is stored encrypted on this PC. A settings file from an earlier version keeps
using the server it was set up for until you switch.

**Optional: whole-web search.** Out of the box the model can search the news and Wikipedia, and
for shopping it gives you search buttons that open in your browser. To let it search the whole web
itself (prices, where to buy, reviews), get a key from one of two search services, choose the
service under **Web search service** in `/settings` and paste the key under **Web search key**.
It is stored encrypted on this PC.

| Service | Without paying | To sign up |
|---|---|---|
| [Tavily](https://tavily.com) | 1,000 searches a month | No credit card |
| [Brave Search API](https://brave.com/search/api/) | $5 of credit a month, about 1,000 searches | Credit card required |

These are the services' terms in December 2026 and may change; check their pages. Search engines block
automated requests that come without a key, which is why one is needed; news feeds and Wikipedia
are made for programs, which is why those work without one.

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

## Settings

Type `/settings` in the bar: shortcuts (click a field and press the keys), your languages, voice, when the
model unloads, what is indexed, and the mail, calendar and task cards. The Model page also has the model in
use and everything `/tune` holds for it (context size, temperature and the rest). Changes take effect when you
press Save. A few settings are only in the file: Tray icon → **Open settings and log folder** →
`config.json`; restart the app after editing it.

**Backup.** `/backup` saves your settings, notes, reminders and tasks to one file; `/restore` puts such a
file in place of what is here and starts the app again (what was here is kept as `before-restore.json`
in the settings folder). Passwords, keys, sign-ins and calendar addresses are never in a backup: they are
encrypted for your Windows user and would not work elsewhere, so on another PC you enter them again.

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
| `calendars` | `[]` | Calendars read by their private iCal address, set with `/mail`. The address is stored encrypted |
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

You can write to the model in any language it knows. The `languages` setting is for the parts of
the app that work without the model:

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

- **Your data stays out of the program folder.** Settings, token and log live in `%APPDATA%\Spotlight AI`; an installed
  copy keeps the speech model there too (run from source it is in `models`). When sharing the source folder, leave out
  `node_modules` and `models`.
- **A long conversation can fill the model's context.** The app first puts away what is no longer needed (older mail lists,
  documents already read, which stay as their key facts). If a request still does not fit, what was found so far is kept and
  the error carries a **Try again** button that sends the same request once more, so nothing has to be retyped. `/context`
  raises the size; a larger one costs only a little graphics memory.
- **The model matters.** A model without tool-use training will struggle to run commands, and small
  models make more mistakes on multi-step tasks. See [Models](#models) for what was tested.
- **Web pages** are fetched without your browser's login, so pages behind a sign-in cannot be read.
  Select the text and press Alt+S instead.
- **Web pages the model reads:** pages found by a search, or whose address you typed, are read without asking. Any other address the model comes up with needs your approval first.
- **Antivirus:** the app uses small PowerShell helpers (to copy your selection, watch the clipboard
  counter and find the document in front) and contains a list of dangerous commands to block. Some
  antivirus products dislike one or the other.
- **Hidden from screenshots:** the bar, toolbar and cards are left out of screen captures and shares, so their blurred
  background never photographs itself. To photograph them, turn on **Screenshot mode** in the tray menu (it turns
  itself off at restart).

## Status and feedback

Spotlight AI is actively maintained and gets new features and fixes regularly. If something does not
work for you, or there is something you would like the app to do, open an
[issue](https://github.com/fdx-projects/spotlight-ai/issues) and describe it. Ideas are welcome, and
we will see what we can do to make them happen.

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
