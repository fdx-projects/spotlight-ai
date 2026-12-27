'use strict';
/** French. See en.js for what each part means. */
module.exports = {
  name: 'French',

  months: ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'],
  weekdays: ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'],

  filler: ['ouvre', 'ouvrir', 'trouve', 'trouver', 'cherche', 'montre', 'affiche', 'les', 'des', 'une', 'pour', 'avec', 'fichier', 'fichiers', 'dossier', 'document', 'mon', 'mes', 'cette', 'ces'],
  fillerText: ['documents', 'quel', 'quelle', 'quels', 'quelles', 'qui', 'dans', 'sur', 'mentionne', 'dit', 'contient', 'texte'],

  endings: ['es', 'aux'],
  letters: [],

  documents: {
    invoice: ['facture'],
    contract: ['contrat'],
    offer: ['offre', 'devis'],
    specification: ['specification', 'cahier des charges'],
    picture: ['photo', 'image'],
    report: ['rapport'],
  },
  terms: {
    notice: ['preavis'],
    cancel: ['annul', 'resili'],
    terminate: ['resili', 'rupture'],
    day: ['jour'],
    week: ['semaine'],
    month: ['mois'],
    year: ['annee', 'ans'],
    deadline: ['delai', 'echeance'],
    period: ['periode', 'duree', 'delai'],
    payment: ['paiement', 'payer', 'reglement'],
    price: ['prix', 'tarif'],
    amount: ['montant'],
    total: ['total'],
    tax: ['taxe', 'tva', 'impot'],
    warranty: ['garantie'],
    delivery: ['livraison', 'livr'],
    customer: ['client', 'acheteur'],
    supplier: ['fournisseur', 'prestataire'],
    agreement: ['contrat', 'accord', 'convention'],
    service: ['service', 'prestation'],
    penalty: ['penalite', 'amende'],
    interest: ['interet'],
    increase: ['augmentation', 'hausse'],
    discount: ['remise', 'rabais', 'reduction'],
    signature: ['signature', 'signe'],
    address: ['adresse'],
    employee: ['employe', 'salarie'],
    salary: ['salaire', 'remuneration'],
  },

  units: {
    mm: 'millimetre', cm: 'centimetre', in: 'pouce', ft: 'pied', mi: 'mille',
    mg: 'milligramme', g: 'gramme', kg: 'kilogramme', oz: 'once', lb: 'livre',
    'm³': 'metrecube', tsp: 'cuillereacafe', tbsp: 'cuillereasoupe', cup: 'tasse',
    'm²': 'metrecarre',
    kn: 'noeud',
    s: 'seconde', h: 'heure', d: 'jour', wk: 'semaine', yr: 'annee an',
    hp: 'cheval chevaux',
    B: 'octet', KB: 'ko', MB: 'mo', GB: 'go', TB: 'to',
    '°C': 'degre',
  },
  convert: ['en', 'vers'],

  dates: {
    today: ["aujourd'?hui", 'maintenant'],
    tomorrow: ['demain'],
    yesterday: ['hier'],
    holidays: [['noel', 11, 25], ['saint[- ]sylvestre|reveillon', 11, 31], ["nouvel an|jour de l'?an", 0, 1]],
    weekAsk: ['semaine', 'numero de semaine', 'quelle semaine'],
    dateAsk: ['date'],
    howMany: ['combien de'],
    days: ['jours'],
    until: ["jusqu'?a", "jusqu'?au"],
    untilWeak: ['avant'],
    since: ['depuis', 'depuis le'],
    sinceWeak: [],
    spans: { day: ['jours?'], week: ['semaines?'], month: ['mois'], year: ['ans?', 'annees?'] },
    inWord: ['dans'],
    agoAfter: [],
    agoBefore: ['il y a'],
    after: ['apres', 'apres le'],
    before: ['avant', 'avant le'],
  },

  // Words for the instant controls and timers ("volume 30", "wifi off", "timer 10 min"). Regular-expression text.

  calendars: {
    calendar: ['calendrier', 'agenda'],
    work: ['travail', 'professionnel', 'pro', 'bureau', 'boulot'],
    private: ['prive', 'personnel', 'perso'],
  },

  controls: {

    volume: ['volume', 'son'],

    mute: ['muet', 'couper le son'],

    unmute: ['activer le son'],

    brightness: ['luminosite'],

    dark: ['mode sombre', 'theme sombre'],

    light: ['mode clair', 'theme clair'],

    wifi: ['wi-?fi'],

    bluetooth: ['bluetooth'],

    on: ['activer', 'allumer'],

    off: ['desactiver', 'eteindre'],

    lock: ['verrouiller', 'verrouiller le pc'],

    play: ['lecture', 'reprendre'],
    pause: ['pause'],
    next: ['suivant', 'piste suivante', 'chanson suivante'],
    previous: ['precedent', 'piste precedente', 'chanson precedente'],
    timer: ['minuteur', 'minuterie'],

    hours: ['h', 'heures?'],

    minutes: ['m', 'min', 'minutes?'],

    seconds: ['s', 'sec', 'secondes?'],

  },


  // how an address list marks a range of only even or only odd house numbers ("4-10 even"); watchers check a number against it
  numbers: { even: ['pairs', 'pair'], odd: ['impairs', 'impair'] },
  progress: { finished: ['fait', 'fini', 'finie', 'termine', 'terminee', 'envoye', 'envoyee', 'regle', 'paye'], small: ['c', 'est', 'cest', 'deja', 'tout', 'ca', 'oui', 'ok', 'je', 'l', 'ai'], ahead: ['vais', 'va', 'allons', 'sera', 'serai', 'aurai', 'ferai', 'enverrai', 'peux', 'dois', 'devrait', 'pour', 'avant', 'd', 'ici'], and: ['et', 'mais', 'puis'] },
  // a one-time code in a mail (src/codes.js): 'word' is the plain word for code, enough only in automatic mail; 'phrases'
  // announce a code in any mail; a line with a 'not' word is about some other code (a discount, a parcel). Whole words, and a code must stand near them. 'verify' words in
  // the subject of an automatic mail say that it is about confirming an address or a sign-in: there the only code on a line of its own is the code.
  codes: { word: ['code'], phrases: ['code de verification', 'code de securite', 'code a usage unique', 'code de connexion', 'code de confirmation', 'mot de passe a usage unique', 'otp', 'votre code', 'ton code'], not: ['promo', 'reduction', 'remise', 'coupon', 'bon d achat', 'suivi', 'postal'], verify: ['verifiez', 'verification', 'confirmez votre', 'confirme ton', 'activez votre compte'] },
  // how an answer says that something is not to be found (src/claims.js); pieces of patterns, matched from the start of a word
  missing: ['(peux|pu) pas trouver', 'pas (publiquement )?disponible', 'pas (ete )?publie', 'pas (pu trouver|trouve)'],
  silence: ['merci', 'merci beaucoup', "merci d'avoir regarde.*", 'sous-titres\\b.*', 'sous-titrage\\b.*', 'au revoir'],
};
