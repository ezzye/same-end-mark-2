/**
 * Room names and the picture a room shows before it has one of its own (ADR-111).
 *
 * A room is named when it is made. Its card on Home starts with an emblem drawn
 * from that name until the owner publishes an opted-in programme photo.
 */
export const ROOM_NAME_MAX=80;

/** Names Same End gave rooms before owners were asked: "Room · Nov 26, 14:37", "My page", "Live room". */
export function isPlaceholderName(name:string|undefined){
 const n=(name??'').trim();
 return !n||/^Room · /i.test(n)||/^(My page|Live room|Room)$/i.test(n);
}

/** The trimmed name, or the reason it cannot be used. */
export function checkRoomName(value:string):{name:string}|{problem:string}{
 const name=value.replace(/\s+/g,' ').trim().slice(0,ROOM_NAME_MAX);
 if(!name)return {problem:'Give your room a name first, like “Spain v England” or “Friday film night”.'};
 if(isPlaceholderName(name)||/\p{Cc}/u.test(name)||!/[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(name))return {problem:'Choose a name that says what the room is for.'};
 return {name};
}

export function readRoomTitle(value:unknown){
 if(!value||typeof value!=='object')return;
 const title=value as {name?:unknown;revision?:unknown};
 if(typeof title.name!=='string'||typeof title.revision!=='number'||!Number.isSafeInteger(title.revision)||title.revision<0)return;
 const checked=checkRoomName(title.name);
 if('name' in checked)return {name:checked.name,revision:title.revision};
}

type Emblem={symbol:string;kind:'match'|'fight'|'race'|'film'|'tv'|'music'|'game'|'talk'|'name'};
const KINDS:[Emblem['kind'],string,RegExp][]=[
 ['fight','🥊',/\b(boxing|fight|ufc|mma|bout|vs?\.? .*(title|belt))\b/i],
 ['race','🏁',/\b(f1|formula ?1|grand prix|gp|motogp|nascar|race|marathon)\b/i],
 ['match','⚽',/\b(v|vs|versus|football|soccer|match|league|cup|derby|premier|champions|fa cup|world cup|euros?|rugby|cricket|test match|final|semi.?final|nba|nfl)\b/i],
 ['film','🎬',/\b(film|movie|cinema|premiere|director'?s cut)\b/i],
 ['tv','📺',/\b(series|season|episode|ep\.? ?\d|s\d+ ?e\d+|show|drama|soap|box ?set|documentary|doc)\b/i],
 ['music','🎵',/\b(music|gig|concert|album|playlist|radio|dj|set|festival|glastonbury|eurovision)\b/i],
 ['game','🎮',/\b(gaming|game night|playthrough|stream|twitch|esports?)\b/i],
 ['talk','💬',/\b(chat|catch.?up|hangout|talk|q ?& ?a|meeting|book club|study)\b/i],
];
/** A symbol for the card, from what the name says the room is for; otherwise its first letter. */
export function roomEmblem(title:string):Emblem{
 for(const [kind,symbol,test] of KINDS)if(test.test(title))return {kind,symbol};
 const letter=[...title.trim()].find(ch=>/\p{L}|\p{N}/u.test(ch));
 return {kind:'name',symbol:letter?letter.toLocaleUpperCase():'•'};
}
