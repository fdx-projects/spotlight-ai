'use strict';
/**
 * English. The pattern for every language file: all words in lower case with accents left out.
 * See index.js for how the parts are used.
 */
module.exports = {
  name: 'English',

  // January first; Sunday first. With `stems` unset, a word matches when it is the start of the name ("sept", "fri").
  months: ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'],
  weekdays: ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'],

  // Words of a request rather than of a file name ("open the invoice"): ignored when searching names.
  filler: ['open', 'find', 'show', 'get', 'please', 'the', 'for', 'from', 'and', 'with', 'file', 'files', 'folder', 'document', 'that', 'this', 'mine'],
  // Ignored as well when searching inside documents ("which contract mentions ...").
  fillerText: ['documents', 'which', 'where', 'about', 'mentions', 'mentioning', 'says', 'contains', 'containing', 'has', 'text'],

  // Word endings cut in document search so other forms of a word are found. A final vowel is always cut.
  endings: [],
  // Letters the search index does not fold by itself, as [plain, special].
  letters: [],

  // Kinds of document, as beginnings of words. The keys are the same in every language file, which is how
  // "invoice" finds a folder called "Računi" or "Rechnungen".
  documents: {
    invoice: ['invoice', 'invoices'],
    contract: ['contract', 'contracts'],
    offer: ['offer', 'quote'],
    specification: ['specification', 'spec'],
    picture: ['picture', 'pictures', 'photo', 'photos'],
    report: ['report'],
  },
  // Everyday contract and business words, used only when searching inside documents.
  terms: {
    notice: ['notice'],
    cancel: ['cancel'],
    terminate: ['terminat'],
    day: ['day'],
    week: ['week'],
    month: ['month'],
    year: ['year'],
    deadline: ['deadline'],
    period: ['period'],
    payment: ['pay'],
    price: ['price'],
    amount: ['amount'],
    total: ['total'],
    tax: ['tax', 'vat'],
    warranty: ['warranty', 'guarantee'],
    delivery: ['deliver'],
    customer: ['customer', 'client', 'buyer'],
    supplier: ['supplier', 'vendor', 'provider'],
    agreement: ['agreement', 'contract'],
    service: ['service'],
    penalty: ['penalt'],
    interest: ['interest'],
    increase: ['increase'],
    discount: ['discount'],
    signature: ['signature', 'signed'],
    address: ['address'],
    employee: ['employee', 'worker'],
    salary: ['salary', 'wage'],
  },

  // Other spellings of units, by the symbol in src/quick.js. The English names are in that table already.
  units: {},
  // The word between the two units: "5 km to miles".
  convert: ['to', 'in', 'into', 'as'],

  // Date words for the instant answers. Entries are regular-expression text, so "days?" covers day and days.
  dates: {
    today: ['today', 'now'],
    tomorrow: ['tomorrow', 'tmrw', 'tmr'],
    yesterday: ['yesterday'],
    holidays: [['christmas|xmas', 11, 25], ["new year'?s? eve", 11, 31], ["new year'?s?( day)?", 0, 1]], // [words, month 0-11, day]
    weekAsk: ['week', 'week number', 'which week'],
    dateAsk: ['date', "today'?s date"],
    howMany: ['how many'],
    days: ['days?'],
    until: ['until', 'till'], // enough on their own: "until christmas"
    untilWeak: ['to'], // only after "days": "days to christmas"
    since: ['since'],
    sinceWeak: ['from'],
    spans: { day: ['days?'], week: ['weeks?'], month: ['months?'], year: ['years?'] },
    inWord: ['in'], // "in 2 weeks"
    agoAfter: ['ago'], // "10 days ago"
    agoBefore: [], // for languages that say it first: "prije 10 dana"
    after: ['from', 'after'], // "3 days after 1.5."
    before: ['before'],
  },

  // What the speech model writes when it hears only noise.
  // Words for the instant controls and timers ("volume 30", "wifi off", "timer 10 min"). Regular-expression text.
  // Words that say which calendar is meant ("my work calendar"); the key is what an account can be called in /mail.
  calendars: {
    calendar: ['calendar'],
    work: ['work', 'job', 'office', 'business', 'company'],
    private: ['private', 'personal', 'home'],
  },

  controls: {
    volume: ['volume', 'sound'],
    mute: ['mute'],
    unmute: ['unmute'],
    brightness: ['brightness'],
    dark: ['dark mode', 'dark theme'],
    light: ['light mode', 'light theme'],
    wifi: ['wi-?fi', 'wi fi'],
    bluetooth: ['bluetooth'],
    on: ['on'],
    off: ['off'],
    lock: ['lock', 'lock pc', 'lock screen', 'lock the pc'],
    play: ['play', 'resume', 'play music'],
    pause: ['pause', 'pause music'],
    next: ['next', 'next track', 'next song', 'skip'],
    previous: ['previous', 'previous track', 'previous song'],
    timer: ['timer'],
    hours: ['h', 'hrs?', 'hours?'],
    minutes: ['m', 'mins?', 'minutes?'],
    seconds: ['s', 'secs?', 'seconds?'],
  },

  // how an address list marks a range of only even or only odd house numbers ("4-10 even"); watchers check a number against it
  numbers: { even: ['even', 'even numbers'], odd: ['odd', 'odd numbers'] },
  // how people say a task is finished (src/tasks.js): 'finished' says it is; 'small' may stand around it in an answer that says
  // nothing else ("it is done"); 'ahead' says it is still to come ("will be done", "done by Friday"); 'and' starts a new statement.
  progress: { finished: ['done', 'finished', 'completed', 'sorted', 'sent', 'handled', 'paid', 'cancelled', 'needed'], small: ['it', 'its', 'is', 'this', 'that', 'thats', 'all', 'already', 'now', 'just', 'yes', 'ok', 'i', 'ive', 'have'], ahead: ['ill', 'will', 'itll', 'well', 'going', 'gonna', 'should', 'can', 'hope', 'plan', 'need', 'by', 'until', 'till', 'before'], and: ['and', 'but', 'then'] },
  // a one-time code in a mail (src/codes.js): 'word' is the plain word for code, enough only in automatic mail; 'phrases'
  // announce a code in any mail; a line with a 'not' word is about some other code (a discount, a parcel). Whole words, and a code must stand near them. 'verify' words in
  // the subject of an automatic mail say that it is about confirming an address or a sign-in: there the only code on a line of its own is the code.
  codes: { word: ['code'], phrases: ['verification code', 'security code', 'sign in code', 'login code', 'log in code', 'one time code', 'one time password', 'one time passcode', 'confirmation code', 'authentication code', 'access code', 'passcode', 'otp', '2fa', 'verify code', 'your code', 'code is'], not: ['promo', 'promo code', 'discount', 'coupon', 'voucher', 'gift card', 'referral', 'tracking', 'postal', 'zip'], verify: ['verify', 'verification', 'confirm your email', 'confirm your account', 'confirm your address', 'activate your account', 'sign in attempt', 'login attempt'] },
  // how an answer says that something is not to be found (src/claims.js); pieces of patterns, matched from the start of a word
  missing: ['(cannot|cant|can not) find', 'not publicly available', 'not available', 'isnt available', 'arent available', 'not public', 'not published', 'not disclosed', 'could not find', 'couldnt find', 'did not find', 'didnt find', 'unable to find', 'no public'],
  silence: ['you', 'thank you', 'thanks', 'thanks for watching', 'bye'],
};
