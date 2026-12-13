'use strict';

/**
 * Model families. What suits one model can fail on another, so anything that is set for a particular model lives under
 * its family's name here, and every model nobody has tuned for gets the general profile.
 *
 * Today the families differ in one thing, the note on reasoning below. The wording of requests is shared: the task
 * rules were first tuned on Qwen3.5-9B alone, did badly on gpt-oss-20b, and the rewrite that fixed that (who wrote the
 * message as a field of the answer, checked in code) turned out better on Qwen as well. Rules that lean on the answer's
 * shape and on checks in code travel between models; rules that lean on one model's habits do not.
 *
 * A family is recognised from the model's name. The `modelProfile` setting overrides that: "auto", or a family's id.
 * To give a family wording of its own: an entry in RULES in src/tasks.js under its id, kept only if
 * scripts/try-mail-tasks.js scores it better with that model than the general rules.
 */
const PROFILES = [
  {
    id: 'qwen',
    label: 'Qwen',
    match: /qwen/i,
    // Left to reason, Qwen3.5-9B checks a mail against every rule, doubts and starts again: 9 of 13 test mails used up
    // 4,000 tokens and wrote nothing. Short requests (cards, tasks) therefore run with its reasoning switched off.
    think: false,
  },
  {
    id: 'general',
    label: 'General',
    match: null, // every other model
    think: false, // the request still says "low" for models that cannot switch reasoning off (see plainChat)
  },
];

const byId = (id) => PROFILES.find((p) => p.id === id) || null;

/**
 * The family of a model. @param {string} model the model's name or file name @param {string} [choice] the modelProfile setting
 * @returns {{id: string, label: string, think: boolean}}
 */
function profileFor(model, choice = 'auto') {
  const chosen = choice && choice !== 'auto' ? byId(String(choice).toLowerCase()) : null;
  if (chosen) return chosen;
  return PROFILES.find((p) => p.match && p.match.test(String(model || ''))) || byId('general');
}

module.exports = { PROFILES, profileFor };
