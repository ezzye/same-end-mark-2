import {lookupProgrammeListing} from '../programme-listing-lookup.mjs';
import {roomStorageKey} from '../room-storage-key.mjs';

// Both coordinators authenticate before sending the host's public search term
// upstream. Credentials, room identifiers and commentary never enter the lookup.
export function makeProgrammeListingHandler(authorise, lookup = lookupProgrammeListing) {
  return async body => {
    if (!body || typeof body !== 'object' || Array.isArray(body)
      || Object.keys(body).length !== 3 || !roomStorageKey(body.roomId)
      || typeof body.hostToken !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(body.hostToken)
      || typeof body.query !== 'string' || !body.query.trim() || body.query.length > 500) {
      return {status: 400, data: {error: 'Enter a public listing of up to 500 characters.'}};
    }
    if (!await authorise(body.roomId, body.hostToken)) return {status: 403, data: {error: 'Host access required.'}};
    try {
      const data = await lookup({query: body.query.trim()});
      return {status: 200, data};
    } catch {
      return {status: 503, data: {error: 'Programme search is unavailable.'}};
    }
  };
}
