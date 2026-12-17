# Selection toolbar, watchers, security and remote access

[Back to the README](../README.md)

- [The selection toolbar](#the-selection-toolbar)
- [Web page watchers](#web-page-watchers)
- [Security check](#security-check)
- [Connections to servers and other PCs](#connections-to-servers-and-other-pcs)

## The selection toolbar

Select text in any app and press **Alt+S**. A small toolbar appears at the mouse pointer.

<p align="center"><img src="images/toolbar.png" width="480" alt="The selection toolbar"></p>

### Translate

Translates the selection into the first language in `languages` in the settings file (English unless you changed it). If
the text is already in that language, it goes into your second language, so with English and Spanish one click works both
ways. Under the translation are your languages as buttons and a field for any other. Type "Japanese" or "Brazilian
Portuguese" and press Enter to translate into that; the last four you typed are kept as buttons. For example, with this
German email selected:

> Sehr geehrte Frau Becker, vielen Dank für Ihre Anfrage. Die Lieferung der bestellten Ersatzteile
> verzögert sich leider um etwa zwei Wochen, da unser Zulieferer Engpässe gemeldet hat. Wir rechnen
> mit dem Versand am 24. März und informieren Sie, sobald die Ware unterwegs ist.

<p align="center"><img src="images/toolbar-translate.png" width="480" alt="The German email translated to English"></p>

### Summarize

Writes a short summary of the selection in the language of the text. Here it was a news article about a city replacing its
bus fleet:

<p align="center"><img src="images/toolbar-summarize.png" width="480" alt="A summary of the selected article"></p>

### Rewrite

Changes the selected text in place. Click **Rewrite**, then pick a preset (**Fix grammar**, **Make formal**, **Shorten**)
or type what should change ("rename the variable to total", "make it friendlier") and press Enter.

<p align="center"><img src="images/toolbar-rewrite.png" width="480" alt="The Rewrite box with its presets"></p>

The new version is pasted over your selection. The toolbar stays open, showing the text before and after, and you can type
another change to rewrite it again. Ctrl+Z in your app brings back the previous version.

<p align="center"><img src="images/toolbar-rewrite-result.png" width="480" alt="The toolbar after a rewrite, showing the text before and after"></p>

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

<p align="center"><img src="images/toolbar-followup.png" width="480" alt="A follow-up question answered under the summary"></p>

**Replace** pastes an answer over the text you selected, in the app where you selected it, so a translation becomes an
edit. It only pastes into that same window; if it can't get back there, the text stays on your clipboard. **Copy** copies
the latest answer. Esc, × or a click elsewhere closes the toolbar.

## Web page watchers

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

## Security check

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

## Connections to servers and other PCs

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
