// Exact serialized HTTPS origins only; bounded to avoid accidental broad trust.
export function parseFrontendOrigins(value='[]') {
 let origins; try { origins=typeof value==='string'?JSON.parse(value):value; } catch { throw Error('Invalid frontend origins'); }
 if(!Array.isArray(origins)||origins.length>8||origins.some(x=>typeof x!=='string'||x.length>253||!validOrigin(x)))throw Error('Invalid frontend origins');
 return [...new Set(origins)];
}
export function validOrigin(value) {
 try { const u=new URL(value);return u.protocol==='https:'&&u.origin===value&&!u.username&&!u.password&&!value.includes('*'); } catch { return false; }
}
