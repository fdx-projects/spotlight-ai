# Mail, calendar and tasks

[Back to the README](../README.md)

- [Mail cards](#mail-cards)
- [Tasks from mail](#tasks-from-mail)
- [Meeting reminders](#meeting-reminders)
- [Editing your calendar](#editing-your-calendar)
- [Daily summary](#daily-summary)
- [Teams chats](#teams-chats)
- [Your own terms](#your-own-terms)

## Mail cards

Add a mail account with `/mail` and each new mail appears as a small card at the top right of the screen with the
sender, the subject and a two-sentence summary from the model. The card doesn't take the keyboard away from what you're
doing and disappears after a while.

<p align="center"><img src="images/card-mail.png" width="420" alt="A card for a new mail with a summary and a line saying three tasks were added"></p>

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
- A guest invitation Microsoft sends for another company gets a normal card when all its links go to Microsoft's own
  invitation pages. The card names who invites you and says to accept only if you expect it, because anyone with a
  Microsoft business account can send one.
- `/cards` lists the last week's cards (mail, meetings, task check-ins and the daily summary), and Enter shows one again.
  Until you quit the app, a card shown again can still answer questions about its mail. After a restart only the card's
  own text is left, because mail text is never written to disk.

<p align="center"><img src="images/mail.png" width="720" alt="The mail panel with one account, its calendar choice and the form for adding another"></p>

For Hotmail, Outlook.com and Microsoft 365, other programs can't use your password. In `/mail`, "Sign in with Microsoft"
opens Microsoft's sign-in page in your browser. You allow reading mail and calendar there, and the account appears in the
list. Spotlight never sees the password, only asks to read, and checks for new mail once a minute.

Some companies require an administrator to approve an app before work accounts can sign in, and the sign-in page tells you
if so. With a personal account you approve it yourself.

Sign-ins use Spotlight AI's own registration with Microsoft. To use yours instead, click "Use my own application ID" on
the Microsoft tab and paste the ID (a public client registration for personal and organizational accounts, with the
redirect URI `http://localhost`).

## Tasks from mail

When a mail gets a card, the model also lists what it asks you to do, including requests buried in the middle of a
paragraph, with their deadlines. The card says how many tasks were added, and `/tasks` lists them, soonest first:

<p align="center"><img src="images/tasks.png" width="520" alt="The task list in the bar, with the deadline and the sender beside each task"></p>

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

<p align="center"><img src="images/card-tasks-answer.png" width="420" alt="An answer typed into a mail's card, and under it what was ticked off and when the app will ask again"></p>

- You can do the same on the card of the mail the tasks came from: "I already sent the invoice, check on me in an hour"
  ticks it off and moves the others. A question typed there is answered from the mail.
- An answer can only tick off the tasks on that card, move their next check-in or add a note to them.
- Quoted or forwarded text is treated as background, and requests addressed to someone else by name are left out. Mail you
  were only copied on (Cc) is not read for tasks.
- From the bar you can say "ask me about the invoice on Friday", "check on task 3 in two hours" or "stop asking about the
  slides" to move or stop a check-in without waiting for a card. The task stays on the list.
- An unanswered check-in comes back the next day. After three, the app stops asking about that task but keeps it.
- There are no check-ins while a game is running. `taskCheckIns: false` turns them off.

## Meeting reminders

If you sign in with a Microsoft account (`/mail`), the app reads its calendar too and shows a card shortly before a
meeting with what, when, where and who. It follows the entry's own reminder time if it has one (up to an hour), and
otherwise comes ten minutes before. You can ask about it in the card, or ask the bar about your calendar:

<p align="center"><img src="images/card-calendar.png" width="420" alt="A card saying a meeting starts in eight minutes, with its time, place and organizer"></p>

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
- A calendar on a CalDAV server, such as Spacemail (`https://caldav.spacemail.com/`), Fastmail or Nextcloud: go to
  `/mail`, "CalDAV", give it a name, the server address, your login (usually your full mail address) and the password.
  The app asks the server which calendars you have and adds them. It is read like the others, and adding entries is a
  separate switch (see below). The password is checked against the server, stored encrypted and never logged, and it is
  only ever sent to the server you named: a redirect to another host is refused.

## Editing your calendar

This is off until you turn it on. In `/mail`, each Microsoft account has "Allow adding entries", which opens Microsoft's
sign-in page again. After that you can ask to add, move, rename or delete entries in that account's calendar. A CalDAV
calendar has its own "Allow adding entries" in its row in `/mail`: it takes new entries only (nothing existing is changed
or deleted, and nobody is invited). Calendars by address stay read-only, and mail is always read-only. Each calendar's
name (the one you say when you ask for an entry to go there) can be changed in its row, and no two calendars can share a
name. Asking for "a reminder 10 minutes before" right after adding a CalDAV entry sets nothing extra, since its card
already comes then; another time ("30 minutes before") still sets a reminder.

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

## Daily summary

Once a day, from 08:00, a card shows today's calendar entries, overdue tasks and those due today or tomorrow, today's
reminders, and unread mail from the last three days, listing sender and subject for mail from people (newsletters and
automatic notices are only counted). `/today` shows it any time.

- The card is built straight from the entries without the model, so nothing is summarized or made up, and it appears at
  once. Questions you ask in the card are answered by the model.
- It appears the first time the app is running in the five hours after the set time, or after a game if you're playing. A
  day with nothing on it gets no card.
- It only includes what you set up: no calendar part without a Microsoft account, no mail part without a mail account.
- Change the time with `briefingTime` in the settings file (`"07:30"`); an empty value turns it off.

## Teams chats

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

## Your own terms

Your work has codes, product names and terms that no model knows. When a mail or chat card contains one (a code such as
XR200B, or a name in capitals such as ORBIT), the card asks "What is ORBIT?". The app saves your answer, rewrites the
summary with it and uses it from then on, in cards and in the bar.

- Only you can add entries: by answering on a card, typing "ORBIT is our booking app" into a card, or editing the list. A
  mail can never add one. Explaining XR200B also covers XR315C, which has the same form.
- Click **Skip** and that word, and similar ones, won't be asked about again. A card asks at most one question, and common
  abbreviations (PDF, ASAP, VAT…) are never asked about.
- `/glossary` opens the list (one word per line, `- WORD: meaning`) so you can edit it. It is included in backups. You can
  turn the questions off in `/settings` (`termQuestions`); words you already explained are still used.
