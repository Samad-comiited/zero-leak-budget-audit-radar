const { CATEGORY_LIMITS } = require('./audit');

const FAMILY_ALIASES = {
  Travel: 'travel trips transport transportation transit commute commuting mobility car cars auto autos autorickshaw rickshaw rickshaws cab cabs taxi taxis rideshare ridesharing uber ola bus buses train trains railway metro flights airfare airfares airline parking toll tolls mileage fuel petrol diesel vehicle vehicles scooter scooters bikes hotel hotels lodging accommodation',
  Meals: 'meal meals food foods dining catering catered restaurant restaurants cafe cafes cafeteria canteen lunch lunches dinner dinners breakfast snack snacks refreshments beverages groceries grocery drinks water coffee tea',
  Supplies: 'supplies supply stationery stationary stationerys printing print photocopy photocopies copies office paper notebooks pens materials material consumables supplies equipment hardware',
  Software: 'software apps app application applications saas licenses licences licensing license licence subscriptions subscription hosting domain domains cloud compute tooling',
  Wellness: 'wellness wellbeing healthcare health medical pharmacy medicine medicine fitness gym therapy firstaid',
  Other: 'other others misc miscellaneous uncategorized uncategorised sundry',
};

const FAMILY_WORDS = Object.fromEntries(Object.entries(FAMILY_ALIASES)
  .map(([name, aliases]) => [name, new Set(aliases.split(' '))]));
const GENERAL_WORDS = new Set('and or for of a an the expenses expense spending spend costs cost fees fee charges charge rental rentals booking bookings reimbursement allowance services service purchases purchase parts maintenance aid fare fares'.split(' '));
const STRONG_ALIASES = {
  Travel: 'travel car cars auto autorickshaw rickshaw cab taxi rideshare airfare train metro fuel parking hotel transit',
  Meals: 'meals meal catering canteen cafeteria breakfast lunch dinner restaurant snacks',
  Supplies: 'stationery photocopy print printing',
  Software: 'software saas licence license',
  Wellness: 'wellness medical pharmacy gym therapy',
};
const STRONG_WORDS = Object.fromEntries(Object.entries(STRONG_ALIASES)
  .map(([name, words]) => [name, new Set(words.split(' '))]));

function categoryKey(name) {
  return String(name ?? '').normalize('NFKD').toLowerCase()
    .replace(/\p{M}/gu, '').replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function categoryWords(name) {
  return categoryKey(name).split(' ').filter((word) => word && !GENERAL_WORDS.has(word));
}

function builtInFamily(name) {
  const terms = categoryWords(name);
  if (!terms.length) return undefined;
  return Object.keys(FAMILY_WORDS).find((family) => terms.every((word) => FAMILY_WORDS[family].has(word)));
}

function categorySettings(overrides = {}) {
  const defaults = Object.fromEntries(Object.entries(CATEGORY_LIMITS)
    .map(([name, limitPaise]) => [name, { limitPaise, description: '' }]));
  return { ...defaults, ...overrides };
}

function categoryLimits(settings) {
  return Object.fromEntries(Object.entries(settings).map(([name, entry]) => [name, entry.limitPaise]));
}

function resolveCategory(settings, name) {
  const key = categoryKey(name);
  return Object.keys(settings).find((candidate) => categoryKey(candidate) === key) || builtInFamily(name);
}

function overlapWith(settings, proposed) {
  const exactOrAlias = resolveCategory(settings, proposed);
  if (exactOrAlias) return exactOrAlias;
  const terms = categoryWords(proposed);
  if (!terms.length) return undefined;
  const obviousFamily = Object.keys(STRONG_WORDS).find((family) => terms.some((word) => STRONG_WORDS[family].has(word)));
  if (obviousFamily) return obviousFamily;

  const comparable = (word) => word.length > 4 ? word.replace(/(?:ies|s)$/, (suffix) => suffix === 'ies' ? 'y' : '') : word;
  const proposedSet = new Set(terms.map(comparable));
  return Object.keys(settings).find((existing) => {
    const existingSet = new Set(categoryWords(existing).map(comparable));
    return existingSet.size > 0 &&
      ([...existingSet].every((word) => proposedSet.has(word)) || [...proposedSet].every((word) => existingSet.has(word)));
  });
}

module.exports = { categoryKey, categorySettings, categoryLimits, resolveCategory, overlapWith };
