// Action summaries leave numerical results to the transcript and sharer's score.
// This conservative English grammar can miss other phrasings or decline an
// ambiguous count. It does not validate the meaning of the remaining prose.
const number = '(?:\\d{1,3}|nil|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[ -](?:one|two|three|four|five|six|seven|eight|nine))?)';
const numericScore = new RegExp([
  `${number}\\s*[-–—−:]\\s*${number}`,
  `${number}(?:\\s+goals?)?[ -]+to[ -]+${number}`,
  `(?:${number}|a)(?:\\s+goals?)?[ -]+(?:each|apiece|all)`,
  `${number}(?:\\s+goals?)?\\s+(?:up|down|ahead|behind)`,
  `(?:level|tied)\\s+(?:at|on)\\s+${number}`,
].map(pattern => `\\b(?:${pattern})\\b`).join('|'), 'iu');

export function containsNumericalScore(text) {
  return typeof text === 'string' && numericScore.test(text.normalize('NFKC'));
}
