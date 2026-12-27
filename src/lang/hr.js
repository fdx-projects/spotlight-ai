'use strict';
/** Croatian. See en.js for what each part means. */
module.exports = {
  name: 'Croatian',

  // Names change with the case (lipanj, lipnja), so these are beginnings: a word matches when it starts with one.
  stems: true,
  months: ['sijec', 'veljac', 'ozuj', 'trav', 'svib', 'lip', 'srp', 'kolovoz', 'ruj', 'listopad', 'studen', 'prosin'],
  weekdays: [/^nedjelj/, /^ponedjelj/, /^utor/, /^srijed/, /^cetvrt/, /^pet(ak|ka|kom)$/, /^subot/],

  filler: [],
  fillerText: ['koji', 'koja', 'koje', 'gdje', 'spominje', 'sadrzi', 'dokument'],

  endings: ['ima', 'ama', 'og', 'eg', 'om', 'em', 'im', 'ih', 'oj'],
  letters: [['d', 'đ']],

  documents: {
    invoice: ['racun', 'faktur'],
    contract: ['ugovor'],
    offer: ['ponud'],
    specification: ['specifikacij'],
    picture: ['slik'],
    report: ['izvjesc', 'izvjestaj'],
  },
  terms: {
    notice: ['otkaz'],
    cancel: ['otkaz', 'storn'],
    terminate: ['rask'],
    day: ['dan'],
    week: ['tjed'],
    month: ['mjesec'],
    year: ['godin'],
    deadline: ['rok'],
    period: ['razdoblj', 'rok'],
    payment: ['placanj', 'uplat', 'isplat'],
    price: ['cijen'],
    amount: ['iznos'],
    total: ['ukup'],
    tax: ['porez', 'pdv'],
    warranty: ['jamstv', 'garancij'],
    delivery: ['isporuk', 'dostav'],
    customer: ['kupac', 'kupc', 'klijent', 'narucitelj'],
    supplier: ['dobavljac', 'izvodac', 'pruzatelj'],
    agreement: ['ugovor'],
    service: ['uslug'],
    penalty: ['kazn', 'penal'],
    interest: ['kamat'],
    increase: ['povecanj', 'uvecanj'],
    discount: ['popust', 'rabat'],
    signature: ['potpis'],
    address: ['adres'],
    employee: ['zaposlenik', 'radnik'],
    salary: ['plac', 'placa'],
  },

  units: {
    mm: 'milimetar', cm: 'centimetar', m: 'metar metara', km: 'kilometar kilometara', in: 'inc inca', ft: 'stopa stope', mi: 'milja milje',
    mg: 'miligram', g: 'grama', dag: 'deka', kg: 'kilograma kilo kila', t: 'tona', oz: 'unca', lb: 'funta funte',
    ml: 'mililitar', dl: 'deci', l: 'litra litara', 'm³': 'kubik', gal: 'galon',
    'm²': 'kvadrat kvadrata', ha: 'hektar',
    'km/h': 'km/sat', kn: 'cvor',
    ms: 'milisekunda', s: 'sekunda sekunde sekundi', min: 'minuta', h: 'sat sata sati', d: 'dan dana', wk: 'tjedan tjedna tjedana', yr: 'godina godine',
    B: 'bajt',
    KS: 'ks',
    '°C': 'celzij celzijus celzija', '°F': 'farenhajt',
  },
  convert: ['u'],

  dates: {
    today: ['danas', 'sada'],
    tomorrow: ['sutra'],
    yesterday: ['jucer'],
    holidays: [['bozica?', 11, 25], ['silvestrovo|stara godina', 11, 31], ['nova godina', 0, 1]],
    weekAsk: ['tjedan', 'broj tjedna', 'koji tjedan'],
    dateAsk: ['datum'],
    howMany: ['koliko'],
    days: ['dana'],
    until: [],
    untilWeak: ['do'],
    since: [],
    sinceWeak: ['od'],
    spans: { day: ['dana?'], week: ['tjed[a-z]*'], month: ['mjesec[a-z]*'], year: ['godin[a-z]*'] },
    inWord: ['za'],
    agoAfter: [],
    agoBefore: ['prije'],
    after: ['nakon', 'poslije'],
    before: ['prije'],
  },

  // Words for the instant controls and timers ("volume 30", "wifi off", "timer 10 min"). Regular-expression text.

  calendars: {
    calendar: ['kalendar'],
    work: ['posao', 'poslu', 'poslovni', 'poslovnom', 'poslovnog', 'firma', 'firme', 'firmin', 'ured'],
    private: ['privatni', 'privatnom', 'privatnog', 'privatno', 'osobni', 'osobnom', 'osobnog', 'kucni'],
  },

  controls: {

    volume: ['glasnoca', 'zvuk'],

    mute: ['utisaj', 'iskljuci zvuk'],

    unmute: ['ukljuci zvuk'],

    brightness: ['svjetlina'],

    dark: ['tamni nacin', 'tamna tema'],

    light: ['svijetli nacin', 'svijetla tema'],

    wifi: ['wi-?fi'],

    bluetooth: ['bluetooth'],

    on: ['ukljuci', 'upali'],

    off: ['iskljuci', 'ugasi'],

    lock: ['zakljucaj', 'zakljucaj racunalo'],

    play: ['pusti', 'nastavi', 'pusti glazbu'],
    pause: ['pauza', 'pauziraj'],
    next: ['sljedeca', 'sljedeca pjesma'],
    previous: ['prethodna', 'prethodna pjesma'],
    timer: ['timer', 'tajmer', 'odbrojavanje'],

    hours: ['h', 'sata?', 'sati'],

    minutes: ['m', 'min', 'minut[aeu]?'],

    seconds: ['s', 'sek', 'sekund[aei]?'],

  },


  // how an address list marks a range of only even or only odd house numbers ("4-10 even"); watchers check a number against it
  numbers: { even: ['par', 'parni', 'parne'], odd: ['nep', 'neparni', 'neparne'] },
  progress: { finished: ['gotovo', 'gotov', 'gotova', 'zavrseno', 'zavrsio', 'zavrsila', 'poslano', 'poslao', 'poslala', 'rijeseno', 'rijesio', 'rijesila', 'obavljeno', 'obavio', 'obavila', 'placeno', 'otkazano'], small: ['to', 'je', 'ovo', 'sve', 'vec', 'da', 'sam', 'ok', 'sad'], ahead: ['cu', 'ce', 'cemo', 'bit', 'bude', 'budem', 'trebam', 'moram', 'mogu', 'planiram', 'do', 'prije'], and: ['i', 'a', 'ali', 'pa'] },
  // a one-time code in a mail (src/codes.js): 'word' is the plain word for code, enough only in automatic mail; 'phrases'
  // announce a code in any mail; a line with a 'not' word is about some other code (a discount, a parcel). Whole words, and a code must stand near them. 'verify' words in
  // the subject of an automatic mail say that it is about confirming an address or a sign-in: there the only code on a line of its own is the code.
  codes: { word: ['kod', 'koda', 'kodom', 'kodu'], phrases: ['verifikacijskog koda', 'verifikacijskim kodom', 'verifikacijskom kodu', 'sigurnosnog koda', 'sigurnosnim kodom', 'jednokratnog koda', 'jednokratnim kodom', 'potvrdnog koda', 'aktivacijski kod', 'aktivacijskog koda', 'pristupnog koda', 'kod za verifikaciju', 'kod za aktivaciju', 'kod za pristup', 'unesi kod', 'unesite kod', 'upisi kod', 'upisite kod', 'kod za prijavu', 'verifikacijski kod', 'sigurnosni kod', 'jednokratni kod', 'jednokratna lozinka', 'kod za potvrdu', 'potvrdni kod', 'pristupni kod', 'otp', 'vas kod', 'tvoj kod', 'kod je'], not: ['promo', 'popust', 'kupon', 'vaucer', 'poklon bon', 'pracenje', 'postanski'], verify: ['verifikacija', 'verificiraj', 'verificirajte', 'potvrda adrese', 'potvrda email adrese', 'potvrda e mail adrese', 'potvrdi svoju', 'potvrdite svoju', 'potvrdi email', 'potvrdite email', 'aktivacija racuna', 'aktiviraj racun', 'aktivirajte racun'] },
  // how an answer says that something is not to be found (src/claims.js); pieces of patterns, matched from the start of a word
  missing: ['(ne mogu|nisam (mogao|mogla|uspio|uspjela)) (pronaci|naci|dobiti)', '(nije|nisu) (javno )?(dostup|objavljen)', 'nisam (pronas|nas(ao|la))', 'nema (javno )?dostupn', 'nedostup'],
  silence: ['hvala', 'hvala vam', 'hvala sto pratite', 'titlovi\\b.*'],
};
