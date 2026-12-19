import type {Fixture} from '../football-fixture.mjs';
import type {Mode} from './football-guide-model';

const weekday = new Intl.DateTimeFormat('en-GB', {timeZone:'UTC', weekday:'short'});
const fullDate = new Intl.DateTimeFormat('en-GB', {timeZone:'UTC', weekday:'long', day:'numeric', month:'long'});
const phases = {
  live:'Live', break:'Half-time', delayed:'Delayed', finished:'FT', cancelled:'Cancelled',
  postponed:'Postponed', unknown:'No update', scheduled:'Upcoming',
};

export const guideCopy = {
  groups:['Live now', 'Coming up', 'Other fixtures', 'Full time', 'Provisional dates · Time to be confirmed'],
  markets:'All TV countries',
  competitions:'All competitions',
  channels:'All channels',
  device:(city:string) => 'My device · ' + city,
  date:(day:string, zone:string) => fullDate.format(Date.parse(day)) + ' · ' + zone + ' time',
  day:(day:string, offset:number) => offset === 0 ? 'Today' : weekday.format(Date.parse(day)),
  fullDate:(day:string) => fullDate.format(Date.parse(day)),
  progress:'Checking listings…',
  updated:(time:string) => 'Updated ' + time,
  collecting:'Checking more sources…',
  noPicks:'No upcoming picks in this selection. Try All fixtures.',
  selection:'Selected listings',
  partial:'Some listings are unavailable.',
  outage:'Couldn’t load the guide. Check the TV schedules below.',
  old:'The guide couldn’t refresh. Showing the last listings without live scores.',
  noFixtures:'No fixtures in this feed for that date.',
  noLive:'No matches confirmed live for this selection.',
  noResults:'No matches fit these filters.',
  noTV:(country:string) => 'No TV listings' + (country ? ' for ' + country : '') + '. Try All fixtures.',
  summary:(count:number, mode:Mode) => count + (mode === 'live' ? ' live' : '') +
    (count === 1 ? ' match' : ' matches'),
  more:(count:number) => 'Show ' + count + ' more ' + (count === 1 ? 'match' : 'matches'),
  state:(match:Fixture, now:number) => {
    if (match.dateOnly) return 'Time TBC';
    if (match.state === 'scheduled' && match.at <= now) return 'No update';
    if (match.state === 'live' && match.minute) return 'Live ' + match.minute + '′';
    return phases[match.state];
  },
  versus:' v ',
  score:(score:[number,number]) => ' ' + score[0] + '–' + score[1] + ' ',
  unavailable:'Score unavailable',
  absent:(country:string) => country ? 'No listing for ' + country : 'No TV listing yet',
  otherMarkets:'Listed in other countries',
  source:(names:string[]) => 'Source' + (names.length > 1 ? 's' : '') + ' · ' + names.join(', '),
  room:'Use as room name',
  showResults:'View matches',
  elsewhere:(codes:string[]) => 'Also in ' + codes.slice(0, 4).join(', ') +
    (codes.length > 4 ? ' and ' + (codes.length - 4) + ' more' : ''),
  otherChannels:(count:number) => '+' + count + ' more',
  draft:'Your existing room name is still in the form.',
};
