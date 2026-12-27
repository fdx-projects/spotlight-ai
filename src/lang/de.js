'use strict';
/** German. See en.js for what each part means. */
module.exports = {
  name: 'German',

  months: ['januar', 'februar', 'marz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember'],
  weekdays: ['sonntag', 'montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag'],

  filler: ['offne', 'oeffne', 'finde', 'zeige', 'zeig', 'bitte', 'der', 'die', 'das', 'den', 'dem', 'fur', 'von', 'vom', 'und', 'mit', 'datei', 'dateien', 'ordner', 'dokument', 'mein', 'meine', 'meinen'],
  fillerText: ['dokumente', 'welche', 'welcher', 'welches', 'welchem', 'uber', 'erwahnt', 'enthalt', 'steht', 'text'],

  endings: ['en', 'em', 'es', 'er'],
  letters: [],

  documents: {
    invoice: ['rechnung'],
    contract: ['vertrag', 'vertrage'],
    offer: ['angebot'],
    specification: ['spezifikation', 'lastenheft', 'pflichtenheft'],
    picture: ['bild', 'foto'],
    report: ['bericht'],
  },
  terms: {
    notice: ['kundigung'],
    cancel: ['kundig', 'stornier', 'storno'],
    terminate: ['kundig', 'beendig', 'auflos'],
    day: ['tag'],
    week: ['woche'],
    month: ['monat'],
    year: ['jahr'],
    deadline: ['frist', 'termin'],
    period: ['zeitraum', 'laufzeit', 'frist'],
    payment: ['zahlung', 'zahl'],
    price: ['preis'],
    amount: ['betrag'],
    total: ['gesamt', 'summe'],
    tax: ['steuer', 'mwst', 'ust'],
    warranty: ['garantie', 'gewahrleistung'],
    delivery: ['liefer'],
    customer: ['kunde', 'kundin', 'kaufer', 'auftraggeber'],
    supplier: ['lieferant', 'anbieter', 'auftragnehmer'],
    agreement: ['vertrag', 'vertrage', 'vereinbarung'],
    service: ['dienstleistung', 'leistung'],
    penalty: ['strafe', 'vertragsstrafe'],
    interest: ['zins'],
    increase: ['erhohung'],
    discount: ['rabatt', 'skonto', 'nachlass'],
    signature: ['unterschrift', 'unterzeichn'],
    address: ['adresse', 'anschrift'],
    employee: ['mitarbeiter', 'arbeitnehmer', 'angestellt'],
    salary: ['gehalt', 'lohn'],
  },

  units: {
    mm: 'millimeter', cm: 'zentimeter', in: 'zoll', ft: 'fuss', mi: 'meile meilen', nmi: 'seemeile seemeilen',
    mg: 'milligramm', g: 'gramm', kg: 'kilogramm', t: 'tonnen', oz: 'unze unzen',
    'm³': 'kubikmeter', gal: 'gallone gallonen', tsp: 'teeloffel', tbsp: 'essloffel', cup: 'tasse tassen',
    'm²': 'quadratmeter', 'km²': 'quadratkilometer',
    'km/h': 'km/std', kn: 'knoten',
    s: 'sekunde sekunden', min: 'minuten', h: 'std stunde stunden', d: 'tag tage tagen', wk: 'woche wochen', yr: 'jahr jahre jahren',
    hp: 'pferdestarke pferdestarken',
    cal: 'kalorie kalorien',
    '°C': 'grad',
  },
  convert: ['in', 'zu', 'nach'],

  dates: {
    today: ['heute', 'jetzt'],
    tomorrow: ['morgen'],
    yesterday: ['gestern'],
    holidays: [['weihnachten', 11, 25], ['silvester', 11, 31], ['neujahr', 0, 1]],
    weekAsk: ['woche', 'kalenderwoche', 'welche woche'],
    dateAsk: ['datum'],
    howMany: ['wie viele', 'wieviele'],
    days: ['tage'],
    until: ['bis', 'bis zu', 'bis zum'],
    untilWeak: [],
    since: ['seit', 'seit dem'],
    sinceWeak: [],
    spans: { day: ['tag(e|en)?'], week: ['wochen?'], month: ['monat(e|en)?'], year: ['jahr(e|en)?'] },
    inWord: ['in'],
    agoAfter: [],
    agoBefore: ['vor'],
    after: ['nach', 'nach dem'],
    before: ['vor', 'vor dem'],
  },

  // Words for the instant controls and timers ("volume 30", "wifi off", "timer 10 min"). Regular-expression text.

  calendars: {
    calendar: ['kalender'],
    work: ['arbeit', 'arbeitskalender', 'geschaftlich', 'geschaftlichen', 'beruflich', 'beruflichen', 'buro', 'firma', 'firmenkalender'],
    private: ['privat', 'privaten', 'privatkalender', 'personlich', 'personlichen'],
  },

  controls: {

    volume: ['lautstarke'],

    mute: ['stumm', 'stummschalten'],

    unmute: ['ton an'],

    brightness: ['helligkeit'],

    dark: ['dunkelmodus', 'dunkler modus'],

    light: ['heller modus', 'hellmodus'],

    wifi: ['wlan', 'wi-?fi'],

    bluetooth: ['bluetooth'],

    on: ['an', 'ein'],

    off: ['aus'],

    lock: ['sperren', 'pc sperren'],

    play: ['abspielen', 'wiedergabe', 'fortsetzen'],
    pause: ['pause', 'pausieren'],
    next: ['nachster titel', 'nachstes lied'],
    previous: ['vorheriger titel', 'vorheriges lied'],
    timer: ['timer'],

    hours: ['h', 'std', 'stunden?'],

    minutes: ['m', 'min', 'minuten?'],

    seconds: ['s', 'sek', 'sekunden?'],

  },


  // how an address list marks a range of only even or only odd house numbers ("4-10 even"); watchers check a number against it
  numbers: { even: ['gerade'], odd: ['ungerade'] },
  progress: { finished: ['fertig', 'erledigt', 'gesendet', 'geschickt', 'abgeschlossen', 'bezahlt'], small: ['es', 'ist', 'das', 'alles', 'schon', 'bereits', 'ja', 'ok', 'habe', 'ich'], ahead: ['werde', 'wird', 'werden', 'will', 'soll', 'sollte', 'kann', 'muss', 'bis', 'vor'], and: ['und', 'aber', 'dann'] },
  // a one-time code in a mail (src/codes.js): 'word' is the plain word for code, enough only in automatic mail; 'phrases'
  // announce a code in any mail; a line with a 'not' word is about some other code (a discount, a parcel). Whole words, and a code must stand near them. 'verify' words in
  // the subject of an automatic mail say that it is about confirming an address or a sign-in: there the only code on a line of its own is the code.
  codes: { word: ['code'], phrases: ['bestatigungscode', 'sicherheitscode', 'verifizierungscode', 'einmalcode', 'einmalpasswort', 'anmeldecode', 'zugangscode', 'otp', 'ihr code', 'dein code'], not: ['promo', 'rabatt', 'gutschein', 'rabattcode', 'gutscheincode', 'sendungsverfolgung', 'postleitzahl'], verify: ['bestatigen sie', 'bestatige', 'verifizierung', 'verifizieren', 'konto aktivieren'] },
  // how an answer says that something is not to be found (src/claims.js); pieces of patterns, matched from the start of a word
  missing: ['kann (ich )?(sie |es |die )?nicht finden', 'nicht (offentlich )?(verfugbar|zuganglich|veroffentlicht)', 'nicht gefunden', 'nicht finden'],
  silence: ['danke', 'vielen dank', 'danke schon', 'tschuss', 'untertitel\\b.*', 'vielen dank furs zuschauen'],
};
