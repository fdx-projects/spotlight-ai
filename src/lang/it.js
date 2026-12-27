'use strict';
/** Italian. See en.js for what each part means. */
module.exports = {
  name: 'Italian',

  months: ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'],
  weekdays: ['domenica', 'lunedi', 'martedi', 'mercoledi', 'giovedi', 'venerdi', 'sabato'],

  filler: ['apri', 'aprire', 'trova', 'trovare', 'cerca', 'mostra', 'per', 'favore', 'gli', 'del', 'della', 'dei', 'con', 'una', 'file', 'cartella', 'documento', 'questo', 'questa', 'quello', 'mio', 'mia', 'miei'],
  fillerText: ['documenti', 'quale', 'quali', 'dove', 'che', 'sul', 'sulla', 'menziona', 'dice', 'contiene', 'testo'],

  endings: [],
  letters: [],

  documents: {
    invoice: ['fattur'],
    contract: ['contratt'],
    offer: ['offert', 'preventiv'],
    specification: ['specific', 'capitolat'],
    picture: ['foto', 'immagin'],
    report: ['rapport', 'relazion', 'resocont'],
  },
  terms: {
    notice: ['preavvis', 'disdett'],
    cancel: ['annull', 'disdett', 'storn'],
    terminate: ['recess', 'risoluzion', 'rescission'],
    day: ['giorn'],
    week: ['settiman'],
    month: ['mes'],
    year: ['ann'],
    deadline: ['scadenz', 'termin'],
    period: ['period', 'durat', 'termin'],
    payment: ['pagament', 'pagar'],
    price: ['prezz'],
    amount: ['import'],
    total: ['total'],
    tax: ['impost', 'tass', 'iva'],
    warranty: ['garanzi'],
    delivery: ['consegn'],
    customer: ['client', 'acquirent', 'committent'],
    supplier: ['fornitor', 'appaltator'],
    agreement: ['contratt', 'accord'],
    service: ['servizi', 'prestazion'],
    penalty: ['penal', 'sanzion'],
    interest: ['interess'],
    increase: ['aument'],
    discount: ['scont', 'ribass'],
    signature: ['firm'],
    address: ['indirizz'],
    employee: ['dipendent', 'lavorator'],
    salary: ['stipendi', 'salari', 'retribuzion'],
  },

  units: {
    mm: 'millimetro millimetri', cm: 'centimetro centimetri', m: 'metro metri', km: 'chilometro chilometri', in: 'pollice pollici', ft: 'piede piedi', mi: 'miglio miglia',
    mg: 'milligrammo milligrammi', g: 'grammo grammi', kg: 'chilo chili chilogrammo chilogrammi', t: 'tonnellata tonnellate', oz: 'oncia once', lb: 'libbra libbre',
    ml: 'millilitro millilitri', l: 'litro litri', 'm³': 'metrocubo metricubi', gal: 'gallone galloni', tsp: 'cucchiaino cucchiaini', tbsp: 'cucchiaio cucchiai', cup: 'tazza tazze',
    'm²': 'metroquadro metriquadri', ha: 'ettaro ettari',
    kn: 'nodo nodi',
    s: 'secondo secondi', min: 'minuto minuti', h: 'ora ore', d: 'giorno giorni', wk: 'settimana settimane', yr: 'anno anni',
    hp: 'cavallo cavalli',
    cal: 'caloria calorie',
    '°C': 'grado gradi',
  },
  convert: ['in', 'a'],

  dates: {
    today: ['oggi', 'adesso'],
    tomorrow: ['domani'],
    yesterday: ['ieri'],
    holidays: [['natale', 11, 25], ['san silvestro', 11, 31], ['capodanno', 0, 1]],
    weekAsk: ['settimana', 'numero settimana', 'che settimana'],
    dateAsk: ['data'],
    howMany: ['quanti'],
    days: ['giorni'],
    until: ['fino a', 'fino al'],
    untilWeak: ['a', 'al'],
    since: [],
    sinceWeak: ['da', 'dal'],
    spans: { day: ['giorn[oi]'], week: ['settiman[ae]'], month: ['mes[ei]'], year: ['ann[oi]'] },
    inWord: ['tra', 'fra'],
    agoAfter: ['fa'],
    agoBefore: [],
    after: ['dopo', 'dopo il'],
    before: ['prima di', 'prima del'],
  },

  // Words for the instant controls and timers ("volume 30", "wifi off", "timer 10 min"). Regular-expression text.

  calendars: {
    calendar: ['calendario', 'agenda'],
    work: ['lavoro', 'lavorativo', 'ufficio', 'aziendale'],
    private: ['privato', 'personale'],
  },

  controls: {

    volume: ['volume', 'audio'],

    mute: ['muto', 'silenzia'],

    unmute: ['riattiva audio'],

    brightness: ['luminosita'],

    dark: ['modalita scura', 'tema scuro'],

    light: ['modalita chiara', 'tema chiaro'],

    wifi: ['wi-?fi'],

    bluetooth: ['bluetooth'],

    on: ['attiva', 'accendi'],

    off: ['disattiva', 'spegni'],

    lock: ['blocca', 'blocca pc'],

    play: ['riproduci', 'riprendi'],
    pause: ['pausa'],
    next: ['successivo', 'brano successivo', 'canzone successiva'],
    previous: ['precedente', 'brano precedente', 'canzone precedente'],
    timer: ['timer'],

    hours: ['h', 'or[ae]'],

    minutes: ['m', 'min', 'minut[oi]'],

    seconds: ['s', 'sec', 'second[oi]'],

  },


  // how an address list marks a range of only even or only odd house numbers ("4-10 even"); watchers check a number against it
  numbers: { even: ['pari'], odd: ['dispari'] },
  progress: { finished: ['fatto', 'fatta', 'finito', 'finita', 'inviato', 'inviata', 'completato', 'pagato'], small: ['e', 'gia', 'tutto', 'questo', 'si', 'ok', 'l', 'ho'], ahead: ['sara', 'saro', 'avro', 'faro', 'inviero', 'posso', 'devo', 'dovrebbe', 'spero', 'entro', 'prima'], and: ['e', 'ma', 'poi'] },
  // a one-time code in a mail (src/codes.js): 'word' is the plain word for code, enough only in automatic mail; 'phrases'
  // announce a code in any mail; a line with a 'not' word is about some other code (a discount, a parcel). Whole words, and a code must stand near them. 'verify' words in
  // the subject of an automatic mail say that it is about confirming an address or a sign-in: there the only code on a line of its own is the code.
  codes: { word: ['codice'], phrases: ['codice di verifica', 'codice di sicurezza', 'codice monouso', 'codice di accesso', 'codice di conferma', 'password monouso', 'otp', 'il tuo codice', 'il suo codice'], not: ['promo', 'sconto', 'coupon', 'buono', 'tracciamento', 'postale'], verify: ['verifica', 'verificare', 'conferma il tuo', 'conferma la tua', 'confermi il suo', 'attiva il tuo account'] },
  // how an answer says that something is not to be found (src/claims.js); pieces of patterns, matched from the start of a word
  missing: ['non riesco a trovare', 'non (e|sono) (pubblicamente )?disponibil', 'non (e|sono) pubblic', 'non ho trovato', 'non sono riuscito a trovare'],
  silence: ['grazie', 'grazie mille', 'grazie a tutti', 'grazie per la visione', 'sottotitoli\\b.*', 'ciao'],
};
