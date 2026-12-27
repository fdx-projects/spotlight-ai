# Everyday features

[Back to the README](../README.md)

- [Instant results](#instant-results)
- [Finding files](#finding-files)
- [Searching inside documents](#searching-inside-documents)
- [Voice input](#voice-input)
- [Running tasks](#running-tasks)
- [Opening apps](#opening-apps)
- [Questions about the open document](#questions-about-the-open-document)
- [Questions about the screen](#questions-about-the-screen)
- [Attachments](#attachments)
- [Screen area selection](#screen-area-selection)
- [The answer window](#the-answer-window)
- [The settings window](#the-settings-window)
- [Past chats](#past-chats)
- [Notes, reminders and clipboard](#notes-reminders-and-clipboard)
- [Picture search](#picture-search)
- [Charts](#charts)

## Instant results

The bar finds apps, files, folders and web addresses, and works out sums, unit conversions and dates, while you type and
without the model. Enter opens the highlighted result.

With nothing typed, the bar offers Applications, Files (most recently changed first), Actions (the app's commands) and
Clipboard. Pick one with the arrow keys, the mouse or Ctrl+1 to Ctrl+4 and you search only there; Esc goes back.
Results have their Windows icons. If a search finds several kinds of things, buttons above the list let you show just one
kind.

<p align="center"><img src="images/instant-app.png" width="520" alt="Typing calc finds the Calculator app instantly"></p>

For a sum, Enter copies the result. You can use `+ - * / ^`, brackets and percentages (`15% of 80`, `100 - 20%`).

<p align="center"><img src="images/instant-sum.png" width="520" alt="A sum answered as you type"></p>

These work the same way, in English and in your other languages (see [Languages](reference.md#languages)):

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

## Finding files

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

## Searching inside documents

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

## Voice input

Press **Alt+V** (or type `/voice`) and the bar opens already listening. Say what you want. After about a second of
silence your speech is turned into text and sent, the same as if you had typed it.

<p align="center"><img src="images/voice.png" width="520" alt="The bar listening, with a microphone that glows as you speak"></p>

Your words appear as the request, with the answer below, and the bar starts listening again:

<p align="center"><img src="images/voice-result.png" width="620" alt="A spoken question shown as text with its answer, and the bar listening again"></p>

- Because it listens again after each answer, you only need the shortcut once per conversation. It stops after seven
  seconds of silence, on Esc or when the bar closes (`voiceKeepListening`).
- Enter or a click on the microphone sends what you've said so far. Esc cancels.
- A Whisper model on your PC does the speech recognition. The recording is not stored and never leaves the computer.
- The first use downloads the speech model from Hugging Face (Whisper large-v3-turbo, about 3.1 GB). After that it loads
  in a few seconds and is unloaded after ten minutes without use.
- It runs on the graphics card if there is one, otherwise on the processor (`voiceDevice`). Without a capable graphics
  card, set `voiceModel` to `onnx-community/whisper-small`, which is about 930 MB and fast on a processor, but clearly
  worse in languages other than English.
- The language is picked from `languages` in the settings file (see [Languages](reference.md#languages)). Any Whisper language code
  can be listed there.
- Set `voiceAutoSend` to `false` if you'd like to check the text in the bar before it is sent.

## Running tasks

Press **Alt+`** (the key left of 1), type a request and press Enter. The model picks the commands, runs them and answers
with the result. Each step is listed, and you can click one to see its raw output.

> What are the 5 biggest files in my Downloads folder?

<p align="center"><img src="images/task.png" width="620" alt="A request answered with a list of the largest files"></p>

Some other things to try:

- "How much free space is on each drive?"
- "Which programs are using the most memory?"
- "Find the PDF about the lease in my Documents and tell me the monthly rent"
- "Create a folder called Invoices 2026 on my Desktop"

## Opening apps

Apps are looked up in the Start menu, so the name is enough.

> Open Calculator

<p align="center"><img src="images/open-app.png" width="620" alt="Opening an app by name"></p>

## Questions about the open document

If you have a PDF, Word document, text file or web page open, you can ask about "this document" or "this page". The app
finds what is open in the window you were using and gives the model its full text. Long documents are read in parts.

> Summarize this document

<p align="center"><img src="images/document.png" width="620" alt="Summary of the document that was open"></p>

Follow-up questions stay in the same conversation, so you can continue with "what's still undecided?" or "who is
responsible for the app store listings?".

## Questions about the screen

For things that aren't documents, such as a settings page, an error message or an app you don't know, the model can take
a picture of the window you were in and answer from that. This needs a model with vision.

> What's the deadline in this window?

<p align="center"><img src="images/screen.png" width="620" alt="An answer based on a picture of the window in front"></p>

## Attachments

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

## Screen area selection

Press **Alt+A** (or type `/snip`). The screen freezes and dims, and you drag a rectangle around what you mean, such as a
product in a photo, a chart or an error message. Esc or a right-click cancels.

<p align="center"><img src="images/snip-select.png" width="720" alt="Dragging a rectangle around a product on a shop page"></p>

The bar opens with the picture attached. Type a question, or just press Enter to ask what it is. This needs a model with
vision.

<p align="center"><img src="images/snip-attached.png" width="520" alt="The bar with the selected area attached"></p>

> Where can I buy these?

<p align="center"><img src="images/snip-answer.png" width="620" alt="The model names the product, reads the price in the picture and offers search buttons"></p>

The model reads any brand, model name or text in the picture and tells you what it shows. Under the answer are buttons
that search for it in your browser: Google, shopping results, Amazon, eBay and video reviews. Nothing is sent until you
click one, and the picture never leaves your PC.

You get the same buttons whenever you ask where to buy something or to look something up, with or without a picture.

> Where can I buy a Sony WH-1000XM5?

<p align="center"><img src="images/search-links.png" width="620" alt="Search buttons under the answer"></p>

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
[Setup](../README.md#setup)) it searches the whole web, including shops and reviews. Set `keylessSearch` to `false` to turn off
searching without a key.

## The answer window

When you send your first request, the bar shrinks to a small pill showing what is happening ("Thinking", or the current
step), and the pill then opens into the answer. In this window the × at the top left closes the chat and brings back the
empty bar, the button at the top right shows your past chats, and at the bottom is the field for follow-up questions,
with + for attachments on one side and a microphone on the other. Answers with headings are laid out like a page, with a
title, small section labels, lists and tables (a table the model draws with characters is turned into a real one).

While you type, a line under your words says "— Ask Spotlight AI" if Enter will ask the model. If Enter will open an app
or file instead, the rest of its name appears after your words, with its icon on the right. While you type a sentence,
matches are tucked behind a small "Show results" button (Down arrow shows them).

The glass lets the screen behind show through, bends it at the edges like a lens, and gets darker over a bright screen so
you can still read the text.

## The settings window

`/settings`, `/mail` and `/watchers` open the settings window. You can also open it from the top of Actions, with
Ctrl+, from the tray menu or with the sliders button in the answer window. The pages are listed on the left: General,
Shortcuts, Languages, Voice, Model, Search and files, Look, Past chats, Mail, calendar and tasks, Accounts and
calendars, and Watchers. Save keeps your changes on all the settings pages at once. × or Esc closes the window and takes
you back to the bar or the chat you were in.

The answer window, past chats and settings stay open when you click into another program; only the empty bar closes when
you click elsewhere. You can drag a window by its top edge. Close it with ×, Esc or the shortcut, and the bar always comes
back in its usual place.

## Past chats

The speech bubble button on the bar or in the answer window (or Ctrl+H) widens the window and lists your earlier chats,
grouped into today, yesterday, this week and earlier. Click one to read it and type to carry on. The search field above
the list finds chats by words in them. The pencil starts a new chat and × removes one.

Only your requests and the answers are kept, encrypted for your Windows account. Whatever the model read along the way
(files, mail, web pages, the screen), pictures and attached documents are not kept, and if the model needs them again it
reads them again. A chat is kept for 30 days after you last used it, up to 100 chats (`chatDays`). Turning `chatHistory`
off deletes them.

A chat in which the model read your files, mail or the web stays marked when you reopen it, so saving a note or adding a
task from it still asks you first.

## Notes, reminders and clipboard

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

## Picture search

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

## Charts

> Draw my electricity use: January 310, February 290, March 240, April 180, May 150, June 120 kWh

<p align="center"><img src="images/chart-line.png" width="620" alt="A line chart of electricity use falling from January to June, drawn inside the answer"></p>

> Chart my gas bills for 2026

A single series is drawn as white bars:

<p align="center"><img src="images/chart-bar-single.png" width="620" alt="A bar chart of twelve monthly gas bills in white bars, highest in winter"></p>

> Now make it a bar chart comparing this year with last year

<p align="center"><img src="images/chart-bar.png" width="620" alt="A bar chart comparing this year's electricity use with last year's, month by month"></p>

> Show my spending this month as a pie chart: rent 750, food 320, transport 90, leisure 140, other 60 euro

<p align="center"><img src="images/chart-pie.png" width="620" alt="A pie chart of monthly spending with each part's amount and share"></p>

The app draws line, bar and pie charts itself, from numbers in your request, a document, your mail or a web page. Point at
a line chart to read the values at that spot. A chart holds up to six lines or bar groups, and a pie with many parts shows
the five largest and groups the rest.
