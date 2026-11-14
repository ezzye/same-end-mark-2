// Exact local metadata and static-asset allowlist for the recognition gate.
// The decision contains no query, host, request body or private identifiers.
export function recognitionNetworkDecision({url,method,body,origin,pagePaths=[],asrPaths=[],renditionAllowed=false,allowDirectCreate=false}){
 let u;try{u=new URL(url)}catch{return {allow:false,path:'[invalid]',category:'invalid',method:'OTHER'}}
 const m=['GET','POST'].includes(method)?method:'OTHER',local=u.origin===origin;
 const fixed=['/','/app.js','/api/config','/api/rooms','/api/socket-ticket','/api/directory','/api/commentary'];
 const staticPaths=[...pagePaths,...asrPaths];const safePath=local&&(fixed.includes(u.pathname)||staticPaths.includes(u.pathname))?u.pathname:'[redacted]';
 const result=(allow,category)=>({allow,path:safePath,category,method:m});
 if(!['http:','https:'].includes(u.protocol))return result(false,'non-http');
 if(!local)return result(false,'external');if(u.search||u.hash)return result(false,'query');
 if(u.pathname==='/api/commentary')return result(false,'provider');
 if(renditionAllowed)return result(true,'rendition-code');
 if(m==='GET'&&(['/', '/app.js','/api/config','/api/directory'].includes(u.pathname)||staticPaths.includes(u.pathname)))return result(true,u.pathname==='/api/directory'?'directory-read':'static');
 if(m==='POST'&&['/api/rooms','/api/socket-ticket'].includes(u.pathname))return result(true,'room-control');
 if(allowDirectCreate&&m==='POST'&&u.pathname==='/api/directory'&&typeof body==='string'&&body.length<=2048){try{const b=JSON.parse(body),keys=Object.keys(b).sort().join(',');if(b.action==='direct-create'&&['action,roomId,token','action,roomId,token,viewerSessionKey'].includes(keys)&&/^[A-Za-z0-9_-]{22}$/.test(b.roomId)&&typeof b.token==='string'&&/^[A-Za-z0-9_-]{43}$/.test(b.token)&&(b.viewerSessionKey===undefined||typeof b.viewerSessionKey==='string'&&/^[A-Za-z0-9_-]{43}$/.test(b.viewerSessionKey)))return result(true,'directory-direct-create')}catch{}}
 if(m==='POST'&&u.pathname==='/api/directory'&&typeof body==='string'&&body.length<=2048){try{const b=JSON.parse(body);if(b&&Object.keys(b).sort().join(',')==='action,hostToken,roomId'&&['review','direct-status'].includes(b.action)&&typeof b.hostToken==='string'&&/^[A-Za-z0-9_-]{43}$/.test(b.hostToken)&&typeof b.roomId==='string'&&/^[A-Za-z0-9_-]{22}$/.test(b.roomId))return result(true,b.action==='review'?'directory-review':'directory-direct-status')}catch{}}
 return result(false,'other');
}

/** Aggregate only sanitized policy decisions and response status; never save URLs or bodies. */
export function recordRecognitionNetwork(ledger,decision,status){
 if(!ledger||!Array.isArray(ledger.entries))throw Error('Invalid network ledger');
 const key=JSON.stringify([decision.path,decision.method,decision.category,status]);const old=ledger.entries.find(item=>item.key===key);
 if(old){old.count++;return}if(ledger.entries.length>=64){ledger.overflow=true;return}
 ledger.entries.push({key,path:decision.path,method:decision.method,category:decision.category,status,count:1});
}
