/**
 * The words a reader sees in a room's feed. A room reads as someone's tab told by a person, so nothing here may
 * sound like a system reporting on itself. Where there is nothing natural to say, say nothing: return ''.
 */
export const feedCopy = {
  sendVideo: 'Send video',
  sendVideoHint: 'Save this video or send it to people you choose. No room link goes with it.',
  more: 'More',
  delivery: 'Delivery',
  whatWasSaid: 'What was said',
  notShown: 'Not shown to the room',
  outOfDate: 'Out of date',
  videoNotHereYet: 'No video copy is available here yet.',
  highlight: 'Highlight',
  earlierHighlight: 'Earlier highlight',
  firstShared: (time: string) => `First shared ${time}`,
  clipShared: (time: string) => `Clip shared at ${time}`,
  titleCard: (title: string) => `The title comes up: “${title}”.`,

  scoreChanged: 'The score on screen changed.',
  scoreChange(home: string, away: string, homeGoals: number, awayGoals: number): string {
    return `The scoreboard showed ${home} ${homeGoals}–${awayGoals} ${away}.`;
  },
} as const;
