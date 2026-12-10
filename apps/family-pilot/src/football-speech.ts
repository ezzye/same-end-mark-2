// A host who never says what is on still gets football's goal clips: the commentary itself gives the game away.
// Only the profile is concluded here. Teams, players and the title still come from the host's chat.

// Words that are rare outside a football commentary.
const STRONG: readonly [string, RegExp][] = [
  ['goalkeeper', /\bgoal ?keepers?\b|\bkeeper\b/i], ['offside', /\boff ?side\b/i], ['free kick', /\bfree[- ]kicks?\b/i],
  ['throw-in', /\bthrow[- ]ins?\b/i], ['kick-off', /\bkick(?:s|ed)?[- ]off\b/i], ['half-time', /\bhalf[- ]time\b/i],
  ['full-time', /\bfull[- ]time\b/i], ['referee', /\breferee\b/i], ['midfield', /\bmidfield(?:er)?s?\b/i],
  ['striker', /\bstrikers?\b|\bcentre[- ]forward\b/i], ['centre-back', /\bcent(?:re|er)[- ](?:back|half)s?\b|\bfull[- ]backs?\b/i],
  ['winger', /\bwingers?\b/i], ['penalty area', /\bpenalty (?:area|spot|box)\b|\bsix[- ]yard\b|\bedge of the box\b/i],
  ['post', /\b(?:far|near|back) post\b|\bcrossbar\b|\bwoodwork\b/i], ['card', /\b(?:yellow|red) card\b|\bbooked\b/i],
  ['VAR', /\bVAR\b/], ['touchline', /\btouchline\b|\bby[- ]line\b|\bdugout\b/i],
  ['added time', /\b(?:stoppage|injury|added) time\b/i], ['league', /\b(?:Champions|Premier|Europa|Conference) League\b|\bFA Cup\b/i],
  ['clean sheet', /\bclean sheet\b|\bset[- ]piece\b|\bcounter[- ]attack\b/i], ['nil', /\b(?:one|two|three|four|five)[- ]nil\b|\bnil[- ]nil\b/i],
];
// Football words that ordinary speech also uses. They add weight but cannot decide it alone.
const WEAK: readonly [string, RegExp][] = [
  ['corner', /\bcorners?\b/i], ['penalty', /\bpenalt(?:y|ies)\b/i], ['cross', /\bcross(?:es|ed)?\b/i],
  ['header', /\bheader\b|\bheads? it\b/i], ['shot', /\bshots?\b/i], ['save', /\bsaves?\b|\bsaved\b/i],
  ['tackle', /\btackles?\b|\btackled\b/i], ['foul', /\bfouls?\b|\bfouled\b/i], ['defender', /\bdefenders?\b|\bdefending\b/i],
  ['goal', /\bgoals?\b/i], ['substitute', /\bsubstitut(?:e|es|ion)\b/i], ['pitch', /\bpitch\b/i], ['manager', /\bmanager\b/i],
  ['pass', /\bpass(?:es|ed)?\b/i], ['whistle', /\bwhistle\b/i], ['first half', /\b(?:first|second) half\b/i],
];

// Other sports share the referee, the penalty and half-time. Their own words rule football out.
// A penalty corner is a field-hockey restart. A single explicit hockey restart
// outweighs shared vocabulary such as "goalkeeper", "near post" and "midfielder".
const HOCKEY_RESTART = /\bpenalty corner\b/i;
const PERSONAL_MEMORY = /\b(?:I|we) (?:used to|remember when)|\b(?:my last match|when I was (?:young|a kid))\b/i;
const OTHER_SPORT = /\bscrum\b|\bline[- ]?outs?\b|\bruck\b|\bfly[- ]half\b|\bwickets?\b|\binnings\b|\bbowler\b|\btouchdown\b|\bquarterback\b|\bthree[- ]pointer\b|\brebound\b|\bbreak point\b|\bdeuce\b|\bpuck\b/i;

// Fitted on 92 halves of English commentary (SoccerNet-Echoes, Premier League 2016-17): every half concluded,
// half of them within 2 minutes 16 seconds and nine in ten within 4 minutes 47 seconds. 236 episodes of a sitcom: none.
export const FOOTBALL_SPEECH: {windowMs: number; pieces: number; strong: number; terms: number} =
  {windowMs: 5 * 60_000, pieces: 3, strong: 2, terms: 5};

export function footballSpeechTerms(text: string) {
  const found = (list: readonly [string, RegExp][]) => list.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
  return {strong: found(STRONG), weak: found(WEAK)};
}

/** Concludes football once, when recent speech holds enough distinct football terms across separate pieces. */
export function createFootballSpeech(rule = FOOTBALL_SPEECH) {
  let heard: {at: number; strong: string[]; weak: string[]; other: boolean; hockeyRestart:boolean}[] = [], concluded = false;
  return {
    /** True on the piece of speech that settles it, and never again until reset. */
    observe(text: string, atMs: number) {
      if (concluded || typeof text !== 'string' || !Number.isFinite(atMs)) return false;
      const piece = text.slice(0, 2000), terms = footballSpeechTerms(piece), other = OTHER_SPORT.test(piece);
      heard = heard.filter(piece => atMs - piece.at <= rule.windowMs && piece.at <= atMs);
      const hockeyRestart=HOCKEY_RESTART.test(piece);
      if (PERSONAL_MEMORY.test(piece) || (!terms.strong.length && !terms.weak.length && !other && !hockeyRestart)) return false;
      heard.push({at: atMs, ...terms, other, hockeyRestart});
      if (heard.length > 48) heard.shift();
      const strong = new Set(heard.flatMap(piece => piece.strong));
      const all = new Set([...strong, ...heard.flatMap(piece => piece.weak)]);
      const football = new Set(heard.filter(piece => piece.strong.length || piece.weak.length).map(piece => piece.at)).size;
      concluded = football >= rule.pieces && strong.size >= rule.strong && all.size >= rule.terms &&
        !heard.some(piece=>piece.hockeyRestart) && new Set(heard.filter(piece => piece.other).map(piece => piece.at)).size < 2;
      if (concluded) heard = [];
      return concluded;
    },
    concluded: () => concluded,
    reset() { heard = []; concluded = false; },
  };
}
