'use strict';
/*
 * A mail is in its sender's language, not in the language the user asks in: "gas bill" never finds "račun za plin".
 * Before a mail search the model is asked, in a small request of its own without tools, what the words are called in
 * each of the user's languages, and the search looks for those too. (As an argument of check_mail the model never
 * filled this in: 0 of about 70 searches with Qwen3.5-9B, 2026-12-15.)
 */
const { fold } = require('./lang');
const { isPaper } = require('./asked');

const MOST = 6; // wordings searched besides the user's own
const COMPOUNDS = new Set(['German']); // one word there can be a whole phrase elsewhere ("Mieterhöhung")

const prompt = (names) => `The user searches their mail, which is in ${names.join(' and ')}. Translate the search words into each of these languages, as a mail about exactly the same thing would say it: one wording, and a second one only when another everyday word means exactly the same (Croatian "zubar" and "stomatolog"). Two or three words at most, nouns in their basic form, with the language's proper letters. Never a wider, narrower or related topic. First say what was given: "name" when it is only the name of a person, company, product or address, otherwise "words"; and list in "names" the names of people and companies inside the words.`;

const format = (names) => ({
  type: 'json_schema',
  json_schema: {
    name: 'wordings',
    strict: true,
    schema: {
      type: 'object',
      properties: { given: { type: 'string', enum: ['name', 'words'] }, names: { type: 'array', items: { type: 'string' }, maxItems: 3 }, ...Object.fromEntries(names.map((n) => [n, { type: 'array', items: { type: 'string' }, maxItems: 2 }])) },
      required: ['given', 'names', ...names],
      additionalProperties: false,
    },
  },
});

/** The model's answer -> wordings to search for besides `words`; none for a name or an answer that makes no sense. */
function parse(answer, words, names) {
  let got = null;
  try { got = JSON.parse(String(answer).replace(/^[^{]*/, '').replace(/[^}]*$/, '')); } catch { return []; }
  if (!got || got.given !== 'words') return [];
  // every word has to stand in the mail, so the small ones that only join ("za", "for") are left out
  const bare = (text) => { const all = String(text || '').slice(0, 80).split(/\s+/).filter(Boolean); const long = all.filter((w) => w.length > 3); return (long.length ? long : all).join(' '); };
  const people = (Array.isArray(got.names) ? got.names : []).map((x) => String(x).trim()).filter((x) => x && fold(words).split(/\s+/).includes(fold(x)));
  const phrases = String(words).trim().split(/\s+/).length;
  // "gas bill" came back as "bill invoice" as well, which finds every shop's mail: a wording of document words only says nothing
  const onlyPaper = (text) => fold(text).split(/\s+/).every(isPaper);
  const special = !onlyPaper(words);
  const seen = new Set([fold(words), fold(bare(words))]);
  const out = [];
  for (const language of names) {
    let list = (Array.isArray(got[language]) ? got[language] : []).map(bare).filter(Boolean);
    // "order confirmation" sometimes comes back as "narudžba" and "potvrda": two halves, not two wordings
    if (phrases - people.length > 1 && list.length > 1 && !COMPOUNDS.has(language) && list.every((x) => !x.includes(' '))) list = [list.join(' ')];
    // a second wording of a phrase is mostly a neighbour: "gas bill" brought "energy bill" and "račun struju", and the power bills were compared
    if (phrases - people.length > 1 && !COMPOUNDS.has(language)) list = list.some((x) => fold(x) === fold(bare(words))) ? [] : list.filter((x) => !(special && onlyPaper(x))).slice(0, 1);
    for (const found of list) {
      // a name the model dropped goes back in, or "Ann lease" would find everybody's rent
      const text = [...people.filter((p) => !fold(found).includes(fold(p))), found].join(' ');
      if (text.split(' ').length > 5 || seen.has(fold(text)) || (special && onlyPaper(text))) continue;
      seen.add(fold(text));
      out.push(text);
    }
  }
  return out.slice(0, MOST);
}

/**
 * @param {(messages: object[], options: object) => Promise<string>} ask   one request to the model, without tools
 * @param {string[]} names   the user's languages ("English", "Croatian"); with only one there is nothing to translate
 * @returns {(words: string) => Promise<string[]>}   never fails: without an answer the search goes on with the user's own words
 */
function wordings({ ask, names, log = () => {} }) {
  const known = new Map(); // the same search again costs nothing
  return async (words) => {
    const list = names();
    if (list.length < 2 || !words || /@/.test(words)) return [];
    const key = `${list.join()}|${fold(words)}`;
    if (known.has(key)) return known.get(key);
    try {
      const answer = await ask([{ role: 'system', content: prompt(list) }, { role: 'user', content: words }], { maxTokens: 200, format: format(list), signal: AbortSignal.timeout(8000) });
      const found = parse(answer, words, list);
      if (known.size > 200) known.clear();
      known.set(key, found);
      return found;
    } catch (err) {
      log(`mail search: other wordings could not be had: ${err.message}`);
      return [];
    }
  };
}

module.exports = { wordings, parse, prompt, format };
