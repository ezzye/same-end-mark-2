import {FOOTBALL_PATH, FOOTBALL_FEEDBACK_PATH} from '../football-fixture.mjs';

/** Empty config preserves same-origin room requests. */
export function readControlOrigin(value:string):string {
 if(value==='')return '';
 try { const u=new URL(value); if(u.protocol==='https:' && u.origin===value && !u.username && !u.password && !value.includes('*'))return value; } catch { /* invalid configuration */ }
 throw Error('Invalid Same End control origin configuration');
}
export function roomRequestUrl(path:string,origin:string):string {
 if(![FOOTBALL_PATH,FOOTBALL_FEEDBACK_PATH,'/api/config','/api/page','/api/rooms','/api/socket-ticket','/api/directory','/api/directory-cover','/api/directory?includeAway=1','/api/programme-listing','/api/web-source'].includes(path))throw Error('Invalid room request path');
 return origin ? origin+path : path;
}
