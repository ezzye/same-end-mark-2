// Controlled requester's bounded control-wire evidence; stores no info payloads.
export function createMobileWireObserver() {
  const records = [], unexpected = []; let active = null, generation = 0;
  const issue = detail => { if (unexpected.length < 64) unexpected.push(detail); else throw Error('wire observation overflow'); };
  return {
    begin(peer, track, hash, v2) {
      if (active || !peer || !['audio','muxed'].includes(track) || !/^[0-9a-f]{40}$/.test(hash) || records.length >= 64) throw Error('invalid wire observation start');
      active = {requestGeneration:++generation,peer,track,hash,channel:v2?`v2-${track}-control`:'control',request:null,response:null,slot:null,transportGeneration:null,openAcknowledged:false};
      records.push(active); return generation;
    },
    request(channel, message) {
      if (!active || message?.op !== 'META_REQ') return;
      if (channel !== active.channel || message.hash !== active.hash || typeof message.req !== 'string' || !message.req || active.request !== null) {issue('request identity mismatch');return;}
      active.request=message.req;
    },
    open(channel,message) {
      if (!active || message?.op !== 'OPEN') return;
      if (channel !== active.channel || message.hash !== active.hash || active.response !== 'present' || active.slot !== null || !Number.isInteger(message.slot) || !Number.isInteger(message.g)) {issue('open identity mismatch');return;}
      active.slot=message.slot;active.transportGeneration=message.g;
    },
    response(channel,message) {
      if (!active) return;
      if (message?.op === 'OPEN_ACK') {
        if (channel !== active.channel || message.hash !== active.hash || message.slot !== active.slot || message.g !== active.transportGeneration || active.slot === null || active.openAcknowledged) issue('open acknowledgement mismatch');
        else active.openAcknowledged=true;
        return;
      }
      if (message?.op !== 'META') return;
      if (channel !== active.channel || message.hash !== active.hash || message.req !== active.request || active.request === null || active.response !== null || !(message.info === null || typeof message.info === 'string')) {issue('response identity mismatch');return;}
      active.response=message.info === null ? 'absent' : 'present';
    },
    end() {if (!active) throw Error('no active wire observation');active=null;},
    snapshot() {return {records:records.map(x=>({...x})),unexpected:[...unexpected]};},
  };
}
