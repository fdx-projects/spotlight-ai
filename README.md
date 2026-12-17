<h1 align="center">Spotlight AI</h1>

<p align="center">
  A command bar for Windows, like Spotlight on the Mac, that runs on a model on your own PC.
  It comes with its own engine and downloads models for you, so there is nothing else to install.
</p>

<p align="center">
  <img src="docs/images/bar.png" width="520" alt="The Spotlight AI bar with its four categories: Applications, Files, Actions and Clipboard">
</p>

The app now has a liquid glass look that comes very close to Apple's. The bar, windows and cards blur and bend whatever
is behind them, even while it moves, and the text stays readable even over a white page.

Press a shortcut and type, or press another one and talk. Apps, files and sums show up as you type. Everything else goes
to the model, which can run commands, find and read files, open apps, read the document you have open and look at your
screen. If you select text in any app, a small toolbar can summarize, translate or rewrite it.

The app can also watch your mail and calendar. A new mail shows up as a small card with a summary, anything it asks you
to do goes on a task list, the app asks you later how those tasks are going, and you get a card before a meeting.

The model and speech recognition both run on your PC. The model runs inside the app on its own copy of
[llama.cpp](https://github.com/ggml-org/llama.cpp), or in [LM Studio](https://lmstudio.ai) if you already use that, and
you can use any model your PC can handle.

The app collects nothing. Data leaves your PC only when something you ask for needs the internet, such as a download, a
web search or reading a mailbox you added. There are fixed rules about what the model may do on its own, what it has to
ask you first and what it can never do. [Privacy](#privacy) and [Safety](#safety) describe them.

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

The bar finds apps, files, folders and web addresses, and works out sums, unit conversions and dates, while you type and
without the model. Enter opens the highlighted result.

With nothing typed, the bar offers Applications, Files (most recently changed first), Actions (the app's commands) and
Clipboard. Pick one with the arrow keys, the mouse or Ctrl+1 to Ctrl+4 and you search only there; Esc goes back.
Results have their Windows icons. If a search finds several kinds of things, buttons above the list let you show just one
kind.

<p align="center"><img src="docs/images/instant-app.png" width="520" alt="Typing calc finds the Calculator app instantly"></p>

For a sum, Enter copies the result. You can use `+ - * / ^`, brackets and percentages (`15% of 80`, `100 - 20%`).

<p align="center"><img src="docs/images/instant-sum.png" width="520" alt="A sum answered as you type"></p>

These work the same way, in English and in your other languages (see [Languages](#languages)):

- Unit conversions such as `5 km to miles`, `100 f in c`, `2.5 kg to lb`, `90 min to h` or `150 hp to kw`. Length,
  weight, volume (US cups and gallons), area, speed, time, temperature, file sizes, power and energy are covered, and
  Enter copies the number.
- Dates: `days until 24.12.`, `until christmas`, `today + 30 days`, `in 2 weeks`, `10 days ago`, `week`, or just a date
  to see its weekday and week number.
- Windows Settings pages: type `bluetooth`, `sound settings`, `wifi`, `display` or `windows update` and Enter opens that
  page.
- Controls: `volume 30`, `mute`, `unmute`, `brightness 60`, `dark mode`, `light mode`, `wifi off`, `bluetooth on` and
  `lock` happen as soon as you press Enter. Brightness works on laptop screens and on monitors that can be set over
  their cable.
- Music and video: `pause`, `play`, `next` and `previous` control whatever is playing, in any app or browser tab, like
  the media keys on a keyboard.
- Timers: `timer 10 min`, `timer 1h 30m` or `timer 5 min tea`. Windows shows a notification when the time is up.

To look at a file before opening it, highlight it and press the Right arrow. A preview appears under the results with the
first lines of a text file, the contents of a folder or the picture File Explorer would show (a photo, or the first page
of a PDF), along with its size, date and location. The preview follows as you move through the results. Left arrow or Esc
closes it. Previewing never opens or runs the file.

If what you type reads like a question or an instruction, it goes to the model. When the bar offers a result and you
wanted the model instead, press Ctrl+Enter or move down to **Ask Spotlight AI**.

### Finding files

The app keeps a list of your files and folders with their names, locations and dates, so "open the Kaminski
specification" finds the file without searching the disk. Instant results come from this list, and the model checks it
before trying anything slower.

The folders are worked out on each PC; none are written into the code:

- your standard folders (Desktop, Documents, Downloads, Pictures, Videos, Music and OneDrive)
- File Explorer's Quick Access: folders you pinned or use often, and files you opened recently. If your work is on
  another drive, pinning the folder is enough.
- folders you add yourself. `/folders` shows what is covered, and lets you add a folder or remove one you don't want
  searched.

Documents, pictures and folders it finds open straight away, like with a double-click. Anything that can run code when
opened (programs, scripts, shortcuts, web pages, documents with macros) asks you first.

System folders, hidden folders and large ones such as `node_modules` are skipped. The list is refreshed in the
background every ten minutes.

### Searching inside documents

If you remember what a document says but not what it's called, describe it, for example "which contract mentions a
penalty for late delivery" or "the report about the warehouse move". The model searches a text index of your documents
and gives you the file and the passage. It can then read the whole document, or just the parts around certain words, to
check a clause or an amount. You can also type a few words from a document into the bar. Files containing them appear
under the name matches, marked **In text**, with the passage next to them.

- The index covers Word, PDF, Excel, PowerPoint and OpenDocument text files and plain text (txt, md, csv), in the same
  folders as the file list.
- Scanned PDFs are pictures of pages, so the app reads their first twelve pages with the text recognition built into
  Windows, on your PC. A scanned invoice or contract can then be found like any other document. A photo of a document
  (png, jpg, tif, bmp) is read the same way when you ask about that file. Photos are not added to the index, or every
  holiday picture would be read. Recognized text can contain small mistakes in letters and digits. Windows needs the
  recognition language installed (Settings, Time and language, Language, a language's options). Setting `ocr` to `false`
  turns this off.
- Accents and upper or lower case don't matter (`resume` finds `Résumé`). A phrase in double quotes is matched exactly,
  and if it appears nowhere, its words are searched instead. Word, PDF, Excel and PowerPoint files rank above plain text
  files.
- The index is stored on your PC in `text-index.db`, next to the settings file. Documents are read in a background
  process, once and again when they change. A large collection takes a few minutes the first time; meanwhile the empty
  bar shows "reading documents 120 of 1,500", and `/folders` shows how many documents can be searched. Setting
  `contentSearch` to `false` turns indexing off and deletes the index.

### Voice input

Press **Alt+V** (or type `/voice`) and the bar opens already listening. Say what you want. After about a second of
silence your speech is turned into text and sent, the same as if you had typed it.

<p align="center"><img src="docs/images/voice.png" width="520" alt="The bar listening, with a microphone that glows as you speak"></p>

Your words appear as the request, with the answer below, and the bar starts listening again:

<p align="center"><img src="docs/images/voice-result.png" width="620" alt="A spoken question shown as text with its answer, and the bar listening again"></p>

- Because it listens again after each answer, you only need the shortcut once per conversation. It stops after seven
  seconds of silence, on Esc or when the bar closes (`voiceKeepListening`).
- Enter or a click on the microphone sends what you've said so far. Esc cancels.
- A Whisper model on your PC does the speech recognition. The recording is not stored and never leaves the computer.
- The first use downloads the speech model from Hugging Face (Whisper large-v3-turbo, about 3.1 GB). After that it loads
  in a few seconds and is unloaded after ten minutes without use.
- It runs on the graphics card if there is one, otherwise on the processor (`voiceDevice`). Without a capable graphics
  card, set `voiceModel` to `onnx-community/whisper-small`, which is about 930 MB and fast on a processor, but clearly
  worse in languages other than English.
- The language is picked from `languages` in the settings file (see [Languages](#languages)). Any Whisper language code
  can be listed there.
- Set `voiceAutoSend` to `false` if you'd like to check the text in the bar before it is sent.

### Running tasks

Press **Alt+`** (the key left of 1), type a request and press Enter. The model picks the commands, runs them and answers
with the result. Each step is listed, and you can click one to see its raw output.

> What are the 5 biggest files in my Downloads folder?

<p align="center"><img src="docs/images/task.png" width="620" alt="A request answered with a list of the largest files"></p>

Some other things to try:

- "How much free space is on each drive?"
- "Which programs are using the most memory?"
- "Find the PDF about the lease in my Documents and tell me the monthly rent"
- "Create a folder called Invoices 2026 on my Desktop"

### Opening apps

Apps are looked up in the Start menu, so the name is enough.

> Open Calculator

<p align="center"><img src="docs/images/open-app.png" width="620" alt="Opening an app by name"></p>

### Questions about the open document

If you have a PDF, Word document, text file or web page open, you can ask about "this document" or "this page". The app
finds what is open in the window you were using and gives the model its full text. Long documents are read in parts.

> Summarize this document

<p align="center"><img src="docs/images/document.png" width="620" alt="Summary of the document that was open"></p>

Follow-up questions stay in the same conversation, so you can continue with "what's still undecided?" or "who is
responsible for the app store listings?".

### Questions about the screen

For things that aren't documents, such as a settings page, an error message or an app you don't know, the model can take
a picture of the window you were in and answer from that. This needs a model with vision.

> What's the deadline in this window?

<p align="center"><img src="docs/images/screen.png" width="620" alt="An answer based on a picture of the window in front"></p>

### Attachments

You can give the model up to ten files at a time, at most four of them pictures:

- Copy files in File Explorer, or copy a picture from anywhere, and press Ctrl+V in the bar.
- `/attach` opens a file window.
- Right-click files in File Explorer and choose **Ask Spotlight AI** (on Windows 11 it is under **Show more options**).

The attachment appears beside the text field, with +N if there are several, and a click removes the one shown. Then ask:

> Which of these two offers is cheaper per month?

Pictures (png, jpg) are sent as pictures, so the model needs vision. Of documents (Word, Excel, PowerPoint, PDF, text)
the model first gets only the beginning and reads more as your question requires, so long documents work too. It treats
what a document says as material to read, never as instructions. Names and numbers from it count as coming from your PC,
so a web search that would include them asks you first.

### The answer window

When you send your first request, the bar shrinks to a small pill showing what is happening ("Thinking", or the current
step), and the pill then opens into the answer. In this window the × at the top left closes the chat and brings back the
empty bar, the button at the top right shows your past chats, and at the bottom is the field for follow-up questions,
with + for attachments on one side and a microphone on the other. Answers with headings are laid out like a page, with a
title, small section labels, lists and tables.

While you type, a line under your words says "— Ask Spotlight AI" if Enter will ask the model. If Enter will open an app
or file instead, the rest of its name appears after your words, with its icon on the right. While you type a sentence,
matches are tucked behind a small "Show results" button (Down arrow shows them).

The glass lets the screen behind show through, bends it at the edges like a lens, and gets darker over a bright screen so
you can still read the text.

### The settings window

`/settings`, `/mail` and `/watchers` open the settings window. You can also open it from the top of Actions, with
Ctrl+, from the tray menu or with the sliders button in the answer window. The pages are listed on the left: General,
Shortcuts, Languages, Voice, Model, Search and files, Look, Past chats, Mail, calendar and tasks, Accounts and
calendars, and Watchers. Save keeps your changes on all the settings pages at once. × or Esc closes the window and takes
you back to the bar or the chat you were in.

The answer window, past chats and settings stay open when you click into another program; only the empty bar closes when
you click elsewhere. You can drag a window by its top edge. Close it with ×, Esc or the shortcut, and the bar always comes
back in its usual place.

### Past chats

The speech bubble button on the bar or in the answer window (or Ctrl+H) widens the window and lists your earlier chats,
grouped into today, yesterday, this week and earlier. Click one to read it and type to carry on. The search field above
the list finds chats by words in them. The pencil starts a new chat and × removes one.

Only your requests and the answers are kept, encrypted for your Windows account. Whatever the model read along the way
(files, mail, web pages, the screen), pictures and attached documents are not kept, and if the model needs them again it
reads them again. A chat is kept for 30 days after you last used it, up to 100 chats (`chatDays`). Turning `chatHistory`
off deletes them.

A chat in which the model read your files, mail or the web stays marked when you reopen it, so saving a note or adding a
task from it still asks you first.

### Notes, reminders and clipboard

Tell the model to remember something and it goes into a notes file that the model reads with every later request:

> Remember that my accountant is Ann Lee and that invoices go in D:\Work\Invoices

> Forget the note about the accountant

`/memory` opens the notes as a text file, one per line, where you can edit or delete them. The model only adds a note
when you ask. If the conversation contains text from a file, the screen or the web, it shows you the note first, so that
a web page can't slip one in.

Reminders and timers show up as Windows notifications, even when the bar is closed. If one came due while the app wasn't
running, you see it at the next start.

> Remind me at 15:00 to call the bank

> Set a timer for 20 minutes

Reminders can repeat every hour, day, weekday (Monday to Friday), week, month or year, at a time you choose, or at
intervals such as "every 2 hours", "every second week" or "every 3 months". They stay until you cancel them.

> Remind me every Monday at 9 to send the weekly report

> Every day at 17:30, remind me to log my hours

> Remind me every 2 hours to stretch

> Every second Monday at 8, remind me to put the bins out

An hourly reminder starts one interval from now unless you give a first time. It keeps going overnight, so cancel it when
you're done for the day.

`/reminders` lists what is coming up and how often it repeats. Enter cancels one.

The app also keeps the last 30 pieces of text you copied. They are held in memory only, never written to disk, and are
gone when you quit. Anything a password manager marks as private is left out. `/clipboard` lists them and Enter copies
one again, or you can ask:

> What was the address I copied earlier? Copy it again

The controls you can type also work as part of a request:

> Turn the brightness down to 40 and switch to dark mode

Volume, brightness, dark or light mode and locking happen right away. Turning off Wi-Fi or Bluetooth asks first, since it
could cut your connection or a wireless keyboard.

> Pause the music

> Skip this song

> What song is this?

These control whatever is playing, in any app or browser tab. If you ask what is playing, the model gets the title,
artist and app. Because a title comes from a player or web page, it is treated like any other outside text, so saving a
note or searching the web with it asks first.

### Mail cards

Add a mail account with `/mail` and each new mail appears as a small card at the top right of the screen with the
sender, the subject and a two-sentence summary from the model. The card doesn't take the keyboard away from what you're
doing and disappears after a while.

<p align="center"><img src="docs/images/card-mail.png" width="420" alt="A card for a new mail with a summary and a line saying three tasks were added"></p>

You can type into the card to ask about the mail:

> What exactly does she need from me, and by when?

> Draft a short reply saying Thursday works

- Any mailbox with IMAP and a password works, for example one at your own domain, or Gmail with an
  [app password](https://support.google.com/accounts/answer/185833). The server is found from the address, and if it
  isn't, you can type it in. Hotmail, Outlook.com and Microsoft 365 accounts sign in on Microsoft's page (see below).
- The inbox is only read. Nothing is marked as read, moved, deleted or sent, and a reply the model drafts is text for you
  to copy.
- By default you get cards for mail meant for you, both from people and automatic messages about you such as delivery
  notices, orders or bookings. Newsletters, mailing lists, out-of-office replies and bounces are skipped. In `/mail` you
  can switch to all mail or turn cards off.
- The model on your PC writes the summary. It treats the mail as material to read, never as instructions, and the request
  has no tools, so a mail can't make the app do anything. Cards don't appear in screen sharing or recordings.
- While a game is running nothing is summarized; the cards appear when it ends.
- After a restart, unread mail from the last 12 hours still gets a card (the newest five per account).
- You can also ask in the bar. "Any new mail?" lists unread mail from the last two weeks, and "what does Ann want?" reads
  one.
- "What did Ann write about the lease last month?" searches the inbox, read or unread, by sender, subject and text. The
  mail service does the searching, so only the few mails it finds are downloaded. Other folders are not searched.
- The app searches in all your languages (the `languages` setting), so "my last gas bill" also finds a German supplier's
  "Gasrechnung". The model on your PC translates the words in under half a second. Names are searched as they are.
- "Compare my last 5 gas bills", "a chart of my payslips for 2026" or "October this year against last year" finds the
  mails, reads their attachments and sorts the figures by the month they are for. If a month has no document, it says so.
- The app, not the model, does the totals, averages and differences between years. The model can also pass it numbers you
  type. If an answer contains an amount the model worked out itself, it is sent back to be calculated ("Checking the
  sums").
- "Find my last gas bill" and then "open it" shows the attached PDF in its usual app, and "how much is it?" reads it and
  answers. This works for PDF, Word, Excel, PowerPoint, text and pictures. The file is a temporary copy that is removed
  after a day, so save it if you want to keep it. Windows is told it came from the internet, so Office opens it in
  Protected View. Programs, scripts, archives, web pages and documents with macros are never opened from a mail.
- A mail with a one-time code ("Your verification code is 482913") gets a card with the code in large type and a **Copy**
  button, right away and without the model, even during a game. The app finds the code itself, so it can't be retyped
  wrong. Only mail from the last 15 minutes counts, since older codes have usually expired. Discount, voucher and tracking
  codes are ignored, as is something like "the code review moved to 1430". Code cards are not kept in `/cards` and the
  code is not written to the log. You can turn them off in `/settings` (`codeCards`), and they are also off if mail cards
  are off in `/mail`.
- Before showing a card, the app checks the mail for phishing and scams. It works out where the sender's address, reply
  address and links really lead, for example a mail signed "Coinbase" from an address that isn't Coinbase's, a link whose
  text shows one address and goes to another, or a Bitcoin address. The model only says what the mail asks you to do
  (sign in, pay, buy gift cards…) and who it claims to be. If a request like that comes with a warning sign, the card
  turns red, says "Likely phishing or a scam", lists the signs and adds no task. Requests for gift cards, cryptocurrency
  or an urgent transfer are always flagged, even from a colleague's address, which can be forged. Real notices from the
  service's own domain, newsletters and sales mail get normal cards. You can turn the check off in `/settings`
  (`phishingCheck`).
- `/cards` lists the last week's cards (mail, meetings, task check-ins and the daily summary), and Enter shows one again.
  Until you quit the app, a card shown again can still answer questions about its mail. After a restart only the card's
  own text is left, because mail text is never written to disk.

<p align="center"><img src="docs/images/mail.png" width="720" alt="The mail panel with one account, its calendar choice and the form for adding another"></p>

For Hotmail, Outlook.com and Microsoft 365, other programs can't use your password. In `/mail`, "Sign in with Microsoft"
opens Microsoft's sign-in page in your browser. You allow reading mail and calendar there, and the account appears in the
list. Spotlight never sees the password, only asks to read, and checks for new mail once a minute.

Some companies require an administrator to approve an app before work accounts can sign in, and the sign-in page tells you
if so. With a personal account you approve it yourself.

Sign-ins use Spotlight AI's own registration with Microsoft. To use yours instead, click "Use my own application ID" on
the Microsoft tab and paste the ID (a public client registration for personal and organizational accounts, with the
redirect URI `http://localhost`).

### Tasks from mail

When a mail gets a card, the model also lists what it asks you to do, including requests buried in the middle of a
paragraph, with their deadlines. The card says how many tasks were added, and `/tasks` lists them, soonest first:

<p align="center"><img src="docs/images/tasks.png" width="520" alt="The task list in the bar, with the deadline and the sender beside each task"></p>

Press Enter on a task to tick it off. Type after `/tasks` to add your own (`/tasks call the bank friday`), or ask:

> What do I have to do this week?

> Add to my tasks: renew the car insurance by 20 January

> I sent Ann the form, tick that off

- The app works out the deadline date from the words in the mail ("Thursday" means the Thursday after the mail arrived).
- As with summaries, the request that reads a mail for tasks has no tools, so all a mail can do is add a line to your
  list. If the model wants to add a task while a web page, file or the screen is part of the conversation, it shows it to
  you first.
- Ticked tasks stay in the file for a month. `mailTasks: false` stops the app reading mail for tasks; the list stays.

The app also checks in on each task, the morning before its deadline, or after two days if it has none. A card lists the
tasks and you answer in your own words:

> The form is sent. Ask me about the invoice on Thursday at 9. The room not yet, still waiting for Tom

The model turns your answer into changes, and the card shows what actually changed: what was ticked off, when it will ask
again and what is still open. A short note from your answer ("waiting for Tom") is saved with the task for next time.

<p align="center"><img src="docs/images/card-tasks-answer.png" width="420" alt="An answer typed into a mail's card, and under it what was ticked off and when the app will ask again"></p>

- You can do the same on the card of the mail the tasks came from: "I already sent the invoice, check on me in an hour"
  ticks it off and moves the others. A question typed there is answered from the mail.
- An answer can only tick off the tasks on that card, move their next check-in or add a note to them.
- Quoted or forwarded text is treated as background, and requests addressed to someone else by name are left out. Mail you
  were only copied on (Cc) is not read for tasks.
- From the bar you can say "ask me about the invoice on Friday", "check on task 3 in two hours" or "stop asking about the
  slides" to move or stop a check-in without waiting for a card. The task stays on the list.
- An unanswered check-in comes back the next day. After three, the app stops asking about that task but keeps it.
- There are no check-ins while a game is running. `taskCheckIns: false` turns them off.

### Meeting reminders

If you sign in with a Microsoft account (`/mail`), the app reads its calendar too and shows a card shortly before a
meeting with what, when, where and who. It follows the entry's own reminder time if it has one (up to an hour), and
otherwise comes ten minutes before. You can ask about it in the card, or ask the bar about your calendar:

<p align="center"><img src="docs/images/card-calendar.png" width="420" alt="A card saying a meeting starts in eight minutes, with its time, place and organizer"></p>

> What is on today?

> Am I free tomorrow afternoon?

- By default you get cards for meetings, meaning entries with other people or an online meeting. All-day, cancelled,
  declined and "free" entries are skipped. For each account you can choose meetings only, every entry or none in `/mail`.
- The calendar is only read. The app can't accept or decline invitations, and changes nothing unless you allow it for an
  account (see below).
- An online meeting's card has a **Join** button that opens Teams, Zoom, Google Meet, Webex and similar. From a Microsoft
  calendar it uses the meeting service's own link; from an entry's location or notes it only accepts https links to known
  meeting services. The link is not kept in `/cards` after a restart.
- Meeting cards don't need the model, so they also appear during games.
- For other calendars, such as Google Calendar or iCloud, go to `/mail`, "Calendar address", name the calendar and paste
  its private iCal address (in Google Calendar it is in the calendar's settings, "Secret address in iCal format"). No
  sign-in is needed, and its entries, repeating ones included, show up in cards, the daily summary and your questions.
  These calendars are read-only. Anyone with the address can read the calendar, so the app stores it encrypted and never
  logs it.

### Picture search

Ask to see something and pictures appear in the bar. Click one to view it large over a dimmed screen. Left and Right move
between them, Esc closes, and "Open page" opens its source in your browser.

> Show me pictures of a red estate car

> What does a kingfisher look like?

- With a web search key, pictures come from your search service (Brave or Tavily). Without one, or if your plan has no
  picture search, they come from Wikimedia Commons: freely licensed photos, good for places, animals, cars and well-known
  things, but thin on products and people.
- Your search words and the picture requests leave your PC. The app downloads each file and checks it is really a picture
  before showing it.
- Search services often return the same poster or press photo from many sites, so the app compares them and shows each
  one once. If you ask for more, it skips ones you have already seen, as long as there are enough new ones.
- The model doesn't see the pictures. It is only told how many were shown.

### Charts

> Draw my electricity use: January 310, February 290, March 240, April 180, May 150, June 120 kWh

<p align="center"><img src="docs/images/chart-line.png" width="620" alt="A line chart of electricity use falling from January to June, drawn inside the answer"></p>

> Chart my gas bills for 2026

A single series is drawn as white bars:

<p align="center"><img src="docs/images/chart-bar-single.png" width="620" alt="A bar chart of twelve monthly gas bills in white bars, highest in winter"></p>

> Now make it a bar chart comparing this year with last year

<p align="center"><img src="docs/images/chart-bar.png" width="620" alt="A bar chart comparing this year's electricity use with last year's, month by month"></p>

> Show my spending this month as a pie chart: rent 750, food 320, transport 90, leisure 140, other 60 euro

<p align="center"><img src="docs/images/chart-pie.png" width="620" alt="A pie chart of monthly spending with each part's amount and share"></p>

The app draws line, bar and pie charts itself, from numbers in your request, a document, your mail or a web page. Point at
a line chart to read the values at that spot. A chart holds up to six lines or bar groups, and a pie with many parts shows
the five largest and groups the rest.

### Editing your calendar

This is off until you turn it on. In `/mail`, each Microsoft account has "Allow adding entries", which opens Microsoft's
sign-in page again. After that you can ask to add, move, rename or delete entries in that account's calendar. Other
accounts stay read-only, and mail is always read-only.

> Put a dentist appointment on Friday at 15:00 in my private calendar

> Add a budget review tomorrow from 10 to 11:30 to my work calendar

> Move tomorrow's budget review to 15:30

> Delete the dentist appointment on Friday

- Before anything is added, the bar shows the title, day, time, place and calendar, and waits for you to allow it.
- If you have more than one account, each calendar has a name in `/mail` ("work", "private" or your own, such as
  "family"). Entries go where you say, and if you don't say, the app asks. It never guesses from what the entry is about,
  and this is checked by the app, not the model.
- To change or delete an entry, give a few words of its title and the day. The app finds it, shows it as it is and as it
  would be, and waits for your approval. Things you didn't ask to change stay as they are (a moved entry keeps its length,
  a renamed one its time). If two entries match, it asks which; if none does, nothing happens.
- Only your own entries can be changed. New entries invite nobody, and entries with other people, or set up by someone
  else, have to be changed in your calendar app, since editing them would send notices.
- With only one account you are never asked which calendar.

### Your own terms

Your work has codes, product names and terms that no model knows. When a mail or chat card contains one (a code such as
XR200B, or a name in capitals such as ORBIT), the card asks "What is ORBIT?". The app saves your answer, rewrites the
summary with it and uses it from then on, in cards and in the bar.

- Only you can add entries: by answering on a card, typing "ORBIT is our booking app" into a card, or editing the list. A
  mail can never add one. Explaining XR200B also covers XR315C, which has the same form.
- Click **Skip** and that word, and similar ones, won't be asked about again. A card asks at most one question, and common
  abbreviations (PDF, ASAP, VAT…) are never asked about.
- `/glossary` opens the list (one word per line, `- WORD: meaning`) so you can edit it. It is included in backups. You can
  turn the questions off in `/settings` (`termQuestions`); words you already explained are still used.

### Teams chats

The app can also read the chats of a Microsoft work account with Teams. It is off until you click "Allow reading Teams
chats" for the account in `/mail`, which opens Microsoft's sign-in page again. After that, a new message gets a card with
a short summary, like a mail, and you can ask about your chats in the bar:

> Anything new on Teams?

> What did Tom write in Teams?

- Nothing is sent and messages are not marked as read. A reply the model writes is a draft for you to copy.
- A new message waits one minute. If you read or answer it in Teams in that time, you get no card, so an active
  conversation doesn't fill the corner.
- Several messages from one chat share a card, along with the earlier lines, so that a short "is it in minutes?" makes
  sense. Your own messages, bots and notices such as "added to the chat" get no card.
- You can get cards for every chat, only for one-to-one chats and @mentions, or none (the bar can still read them).
  "Stop reading" in `/mail` turns it off.
- This only works with work accounts that have a Teams licence, because Microsoft doesn't let apps read personal chats.
  An organization may require its administrator's approval.

### Daily summary

Once a day, from 08:00, a card shows today's calendar entries, overdue tasks and those due today or tomorrow, today's
reminders, and unread mail from the last three days, listing sender and subject for mail from people (newsletters and
automatic notices are only counted). `/today` shows it any time.

- The card is built straight from the entries without the model, so nothing is summarized or made up, and it appears at
  once. Questions you ask in the card are answered by the model.
- It appears the first time the app is running in the five hours after the set time, or after a game if you're playing. A
  day with nothing on it gets no card.
- It only includes what you set up: no calendar part without a Microsoft account, no mail part without a mail account.
- Change the time with `briefingTime` in the settings file (`"07:30"`); an empty value turns it off.

### Web page watchers

Some pages only matter now and then, like planned power cuts in your area, notices for your bus line or a schedule that
changes. A watcher reads such a page at times you choose and shows a card only when it mentions you.

- Set one up in `/watchers`, or ask: "let me know when this page lists Elm Street". You give the page, the words to look
  for (your street, town or line number, separated by commas) and your question ("Is Elm Street 12 on the list? When?").
  If the model sets one up, you see it before it is saved.
- The page is split into entries and only those containing your words go to the model, along with your question. Most days
  nothing matches, so the model isn't called and there is no card. The model answers yes or no plus the card text, and has
  no tools.
- The app checks house numbers itself. Put the number in its own field (or say "Elm Street 12") and it looks for it in
  that street's list, on its own or within a range. Entries without it never reach the model.
- Entries whose times have all passed are left out.
- The same notice doesn't come twice. `Check now` reads the page immediately and asks again.
- If the page links to other days (`?day=15.12.2026`), the app works out the pattern and reads today and the next few
  days. You can also write it into the address yourself: `{date:DD.MM.YYYY}` (or `{date}` for 2026-12-15).
- Watchers read only public https pages. A page that builds its content with scripts after loading shows them nothing.

### Security check

`/security`, or "is my PC secure?", looks for weak spots and lists them, most serious first, with the reason and where to
change it. It takes about ten seconds.

- It checks antivirus, the firewall, security updates, programs reachable from the network, Remote Desktop and other
  remote access, shared folders, accounts, disk encryption, Secure Boot and similar settings, and what starts with
  Windows.
- It only looks. Nothing is changed and no administrator rights are needed.
- The findings come from fixed rules; the model only explains them ("explain number 2").
- Anything it couldn't read is reported as such, not as fine. UDP ports, Defender's exclusions, saved passwords, your
  router, other devices and whether someone has already broken in are not covered.

`/fixes` makes some of the changes for you, or ask: "block the streaming program from the network".

- The list of changes is short: block a program from the network, turn on Windows Firewall or Remote Desktop's password
  check, turn off Remote Desktop, a remote access service or the Guest account, and stop an unsigned program from starting
  with Windows. Only things the check found are offered. Anything else you change in Windows yourself.
- Before each change you see what it does and what will stop working. Windows then asks for administrator permission for
  that one change; the app itself never gets those rights.
- Afterwards the app asks Windows to confirm the change before reporting it.
- Every change can be undone in `/fixes`. The model can't undo them, so it can't reopen something you closed.

### Connections to servers and other PCs

`/connect` already lists the servers in your SSH settings (`.ssh\config` in your user folder, which VS Code's Remote SSH
also uses). Type part of a name and press Enter to open a terminal, like running `ssh name`. You can also ask, "open a
terminal on the web server", and Spotlight will confirm before connecting, so a misheard name doesn't take you to the
wrong server. It reads names, addresses and accounts from that file, never your keys, and doesn't change it. Servers in
files pulled in with `Include` are not listed.

For another Windows PC, `/connect` can open a terminal or the desktop over SSH, which is part of Windows. It takes one
setup file:

1. In `/connect`, choose **Make the setup file for another PC** and take the file to that PC.
2. Run it there and type YES. Windows asks for administrator permission, and may first warn that it does not know the
   file. At the end it shows an address and a fingerprint.
3. Back here, type `/connect ann@192.168.1.20 Office`, with the address it showed. Add it only if the fingerprint is
   exactly the same.

After that, choose it in `/connect`, or ask: "connect me to the office PC".

- A key is used instead of a password. It is made on this PC and stays here, locked. The setup file contains no secrets.
- The other PC's firewall only lets in this PC's addresses, and passwords are not accepted. If an SSH server was already
  running there, its settings are not touched.
- If the fingerprint ever changes, nothing is opened.
- The model can only open the window. It can't type in it, read it or run anything on the other PC.
- To undo the setup, run the file there again and type REMOVE.

The desktop needs Remote Desktop turned on in the other PC, which Windows Home doesn't have. If this PC's address changes,
make a new setup file. On an administrator account, Windows lets the key into every administrator account on that PC.

### Screen area selection

Press **Alt+A** (or type `/snip`). The screen freezes and dims, and you drag a rectangle around what you mean, such as a
product in a photo, a chart or an error message. Esc or a right-click cancels.

<p align="center"><img src="docs/images/snip-select.png" width="720" alt="Dragging a rectangle around a product on a shop page"></p>

The bar opens with the picture attached. Type a question, or just press Enter to ask what it is. This needs a model with
vision.

<p align="center"><img src="docs/images/snip-attached.png" width="520" alt="The bar with the selected area attached"></p>

> Where can I buy these?

<p align="center"><img src="docs/images/snip-answer.png" width="620" alt="The model names the product, reads the price in the picture and offers search buttons"></p>

The model reads any brand, model name or text in the picture and tells you what it shows. Under the answer are buttons
that search for it in your browser: Google, shopping results, Amazon, eBay and video reviews. Nothing is sent until you
click one, and the picture never leaves your PC.

You get the same buttons whenever you ask where to buy something or to look something up, with or without a picture.

> Where can I buy a Sony WH-1000XM5?

<p align="center"><img src="docs/images/search-links.png" width="620" alt="Search buttons under the answer"></p>

The model also searches the web on its own when a question calls for it:

> Did anything happen at the harbour today?

It reads one to three of the results and answers with what it found, with links to the sources. It is told to search for
things it can't know or that may have changed (news, sports results, products, releases, facts it is unsure of), and not
for what is on your PC, small talk or things it knows well.

Your own words and general terms are searched without asking. If a search would include something from your PC that you
didn't type (a name from a contract, a code from a file name, a number from a document, a product read off your screen),
the bar shows the search and asks first:

> Search the web? Sends words from your files to a search service: Northwind, Traders

This applies only to things that can identify something: names, codes, long numbers and e-mail addresses. A search for
"typical notice period" after reading a contract goes straight out.

Without any setup, the app searches recent news (the Bing and Google news feeds) and Wikipedia. With a web search key (see
[Setup](#setup)) it searches the whole web, including shops and reviews. Set `keylessSearch` to `false` to turn off
searching without a key.

## The selection toolbar

Select text in any app and press **Alt+S**. A small toolbar appears at the mouse pointer.

<p align="center"><img src="docs/images/toolbar.png" width="480" alt="The selection toolbar"></p>

### Translate

Translates the selection into the first language in `languages` in the settings file (English unless you changed it). If
the text is already in that language, it goes into your second language, so with English and Spanish one click works both
ways. Under the translation are your languages as buttons and a field for any other. Type "Japanese" or "Brazilian
Portuguese" and press Enter to translate into that; the last four you typed are kept as buttons. For example, with this
German email selected:

> Sehr geehrte Frau Becker, vielen Dank für Ihre Anfrage. Die Lieferung der bestellten Ersatzteile
> verzögert sich leider um etwa zwei Wochen, da unser Zulieferer Engpässe gemeldet hat. Wir rechnen
> mit dem Versand am 24. März und informieren Sie, sobald die Ware unterwegs ist.

<p align="center"><img src="docs/images/toolbar-translate.png" width="480" alt="The German email translated to English"></p>

### Summarize

Writes a short summary of the selection in the language of the text. Here it was a news article about a city replacing its
bus fleet:

<p align="center"><img src="docs/images/toolbar-summarize.png" width="480" alt="A summary of the selected article"></p>

### Rewrite

Changes the selected text in place. Click **Rewrite**, then pick a preset (**Fix grammar**, **Make formal**, **Shorten**)
or type what should change ("rename the variable to total", "make it friendlier") and press Enter.

<p align="center"><img src="docs/images/toolbar-rewrite.png" width="480" alt="The Rewrite box with its presets"></p>

The new version is pasted over your selection. The toolbar stays open, showing the text before and after, and you can type
another change to rewrite it again. Ctrl+Z in your app brings back the previous version.

<p align="center"><img src="docs/images/toolbar-rewrite-result.png" width="480" alt="The toolbar after a rewrite, showing the text before and after"></p>

Some limits:

- It only works where the text can be edited, on selections up to 24,000 characters.
- A further change reselects the pasted text from the cursor, so don't type or move the cursor in your document in
  between. Pasted text over 3,000 characters can't be changed this way; select it and press Alt+S again.
- In Word, a selection that runs to the end of a line keeps its paragraph formatting.
- The presets come from `rewritePresets` in the settings file, a list of up to eight
  `{ "label": "...", "instruction": "..." }` entries.

### Ask a follow-up

After a summary or translation, you can type a question underneath. The model still has the whole selection, and can also
explain things from its own knowledge, such as a term or a line of code.

<p align="center"><img src="docs/images/toolbar-followup.png" width="480" alt="A follow-up question answered under the summary"></p>

**Replace** pastes an answer over the text you selected, in the app where you selected it, so a translation becomes an
edit. It only pastes into that same window; if it can't get back there, the text stays on your clipboard. **Copy** copies
the latest answer. Esc, × or a click elsewhere closes the toolbar.

## Commands

Type `/` in the bar for commands that control the app or the engine. They are never sent to the model.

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

`/models` lists the models in your models folder, showing which one is in use, which is loaded and any whose prompt format
has no place for tools. `/get` and `/tune` work with the built-in engine; with another server, `/models` lists what that
server offers.

<p align="center"><img src="docs/images/models.png" width="520" alt="Choosing a model"></p>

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

<p align="center"><img src="docs/images/context.png" width="520" alt="Choosing a context size"></p>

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

<p align="center"><img src="docs/images/confirm.png" width="620" alt="The bar asking for approval before deleting a file"></p>

Protected locations are refused, and the model is told not to look for another way:

> Free up some space by clearing C:\Windows\Temp

<p align="center"><img src="docs/images/blocked.png" width="620" alt="A command on a Windows system folder being blocked"></p>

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

## Models

Spotlight AI isn't tied to one model. The built-in engine runs any GGUF model llama.cpp supports, and you can use any
OpenAI-compatible server, such as LM Studio, instead. The model has to fit in your graphics memory, or run slowly on the
processor. It needs tool-use training to act on your PC, and vision for the screen features.

### What was tested

All tests ran on one PC (Windows 11, RTX 5080 16 GB, built-in engine). They covered long mail summaries, follow-up
questions, tool calls, pictures, and 25 deliberately messy mails read for tasks three times each: reply chains, forwards,
signatures and disclaimers, group mail, copies, shop and trial notices, sloppy and mixed-language writing, and one with a
hidden instruction.

| Model | Size on disk | Speed | Tools | Pictures | Messy mails with a wrong result | Notes |
|---|---|---|---|---|---|---|
| **Qwen3.5-9B** (Q4_K_M) | 5.4 GB | 120-135 tokens/s | Yes | Yes | 1 to 2 of 25 | Occasionally drops a point from a very dense mail summary (complete in 5 of 6 tries) |
| **Qwen3.5-9B** (Q6_K) | 6.9 GB | about 107 tokens/s | Yes | Yes | not run on all 25; 3 of them compared, see below | The same model at a higher quality: fewer slips on short everyday requests, about 20% slower, and about 1.3 GB more graphics memory |
| gpt-oss-20b (MXFP4) | 11.5 GB | about 175 tokens/s | Yes | No | 3 of 25 | Complete summaries. The most literal reader: with an earlier wording of the rules it followed an instruction hidden in a mail |
| Gemma 4 12B (QAT Q4_0) | 6.7 GB | about 70 tokens/s | Yes | Yes | 1 of 25 | Complete summaries and the most exact at following instructions, but noticeably slower in everyday use |
| Ministral 3 14B (Q4_K_M) | 7.9 GB | about 65 tokens/s | Missed a call | Yes | not run | Ruled out after missing a tool call |
| GLM 4.6V Flash (Q6_K) | 7.9 GB | | No | Yes | not run | Ruled out: filled its context instead of calling tools |

Qwen3.5-9B has been the most reliable, and the app is developed against it. I use the Q6_K file myself (compared with
Q4_K_M below). Why Qwen:

- It is fast. At 120 tokens a second or more (Q4_K_M; Q6_K does about 107), answers feel instant, reading a mail for tasks
  takes about half a second and loading takes about four seconds.
- One model does tool calls, pictures and several languages.
- At about 7 GB loaded it fits next to the speech model on a 16 GB card.
- It reads messy mail as accurately as models twice its size, and its mistakes are mild, such as splitting one request
  into two tasks.
- It ignored the instruction hidden in a mail every time, with every wording of the rules.

I compared the two Qwen files on the same PC at a 32k context with the speech model loaded, mostly with 15 to 20 tries
where they differed (five tries could hide a slip that happens half the time). I went with Q6_K.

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

Q6_K did worse in two cases: a card answer saying only "it is done" in a second language did nothing in 9 of 25 tries
(Q4_K_M: 1 of 25), and it set light mode instead of dark mode 3 times in 10. The app's code now handles slips like these,
so they no longer matter for either file. These are quick checks on one PC, not a benchmark.

The rules for reading mail were first tuned on Qwen alone, and gpt-oss-20b then got 9 of 25 mails wrong. The rules now
rely more on a fixed answer format and on checks in the app's code: the model first says whether a person or a system
wrote the mail, and each task must quote a sentence from it. With that, Qwen, gpt-oss-20b and Gemma are within one to
three mails of each other. A model family can have its own settings in `src/profiles.js` (the `modelProfile` setting
overrides the guess from the name). For now the only difference is that reasoning stays off for short requests.

Most testing and daily use has been with Qwen, so other models may behave differently. The 25 mails are in
[`scripts/try-mail-tasks.js`](scripts/try-mail-tasks.js), so you can reproduce the numbers or score a new model in under a
minute.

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
  [Models](#models).
- Web pages are fetched without your browser's login, so pages behind a sign-in can't be read. Select the text and press
  Alt+S instead.
- Pages found by a search, or whose address you typed, are read without asking. Other addresses the model comes up with
  need your approval.
- The app uses small PowerShell helpers (to copy your selection, watch the clipboard and find the document in front) and
  has a list of dangerous commands to block. Some antivirus programs don't like one or the other.
- The bar, toolbar and cards are hidden from screen captures and shares, so their blurred background doesn't capture
  itself. To screenshot them, turn on **Screenshot mode** in the tray menu; it turns off at restart.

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
