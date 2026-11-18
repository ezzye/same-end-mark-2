import {roomStorageKey} from '../room-storage-key.mjs';
import {screenVisionJpegDimensions} from './screen-vision-provider.mjs';

export const SCREEN_READING_BODY_LIMIT = 132000;
const unavailable = {status:'unavailable'};
// The browser supplies one already-cropped JPEG; no full frame or metadata is accepted.
export function makeScreenReadingHandler(authorise, readScreen) {
 return async (body,signal) => {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).sort().join(',') !== 'hostToken,image,requestId,roomId'
   || !roomStorageKey(body.roomId) || typeof body.hostToken !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(body.hostToken)
   || typeof body.requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.requestId)
   || typeof body.image !== 'string' || body.image.length > 131072 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(body.image)) return {status:400,data:unavailable};
  let room;
  try { room = await authorise(body.roomId, body.hostToken); } catch { return {status:503,data:unavailable}; }
  if (!room) return {status:403,data:unavailable};
  const jpeg = Buffer.from(body.image,'base64');
  const dimensions = screenVisionJpegDimensions(jpeg);
  if (!jpeg.length || jpeg.length > 96*1024 || jpeg.toString('base64') !== body.image || !dimensions || dimensions.width>768 || dimensions.height>768) return {status:400,data:unavailable};
  if (signal?.aborted || typeof readScreen !== 'function') return {status:200,data:unavailable};
  try {
   const result=await readScreen({roomId:room.roomId,roomExpiresAtMs:room.expiresAtMs,requestId:body.requestId,jpeg,...(signal?{signal}:{}),...(room.roomAuthorizationCheck?{roomAuthorizationCheck:room.roomAuthorizationCheck}:{})});
   if (!result?.ok && result?.reason==='day_budget_exhausted') return {status:200,data:{status:'day-limited',retryAtMs:result.retryAtMs}};
   if (!result?.ok) return {status:200,data:{status:result?.reason==='budget_exhausted'||result?.reason==='duplicate'?'limited':result?.reason==='no_text'?'empty':'unavailable'}};
   const text=typeof result.text==='string'?result.text.trim():'';
   if (!text) return {status:200,data:{status:'empty'}};
   if (text.length>240 || Buffer.byteLength(text,'utf8')>720 || /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(text)) return {status:200,data:unavailable};
   return {status:200,data:{status:'read',text}};
  } catch { return {status:200,data:unavailable}; }
 };
}
