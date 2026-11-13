import {createHmac} from 'node:crypto';
import {isIP} from 'node:net';

// Only the AWS request context is authoritative; forwarded headers are untrusted.
function canonicalAddress(value){
 if(typeof value!=='string'||!isIP(value))return null;
 if(isIP(value)===4)return value;
 const address=new URL(`http://[${value}]/`).hostname.slice(1,-1);
 const mapped=address.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
 if(mapped){const n=(parseInt(mapped[1],16)*65536)+parseInt(mapped[2],16);return [n>>>24,(n>>>16)&255,(n>>>8)&255,n&255].join('.')}
 return address;
}

export function makePublicAdmission({store,enabled=false,secret}){
 if(typeof enabled!=='boolean'||enabled&&(typeof secret!=='string'||secret.length<43))throw Error('Invalid public creation configuration');
 return {
  enabled,
  async reserve(address,now,roomOp){
   const ip=canonicalAddress(address);if(!ip)return 'identity';
   const day=new Date(now).toISOString().slice(0,10),dayEnd=Date.parse(day+'T00:00:00Z')+86400000;
   const digest=date=>createHmac('sha256',secret).update(date+'\0'+ip).digest('hex');
   const previousDay=new Date(Date.parse(day+'T00:00:00Z')-86400000).toISOString().slice(0,10);
   const keys=[`PUBLIC_IP_WINDOW#${day}#${digest(day)}`,`PUBLIC_IP_WINDOW#${previousDay}#${digest(previousDay)}`,`PUBLIC_IP_DAY#${day}#${digest(day)}`,`PUBLIC_DAY#${day}`];
   const [current,previous,ipDay,globalDay]=await Promise.all(keys.map(k=>store.get(k)));
   const validWindow=item=>!item||Array.isArray(item.data?.times)&&item.data.times.length<=3&&item.data.times.every(t=>Number.isSafeInteger(t)&&t>=0&&t<=now);
   const validCount=item=>!item||Number.isSafeInteger(item.data?.count)&&item.data.count>=0;
   if(!validWindow(current)||!validWindow(previous)||!validCount(ipDay)||!validCount(globalDay))return 'unavailable';
   const recent=item=>(item?.data.times||[]).filter(t=>t>now-600000);
   const currentTimes=recent(current),previousTimes=recent(previous);
   const times=[...currentTimes,...previousTimes].sort((a,b)=>a-b), limits=[];
   if(times.length>=3)limits.push({code:'address-window',retryAtMs:times[times.length-3]+600000});
   if((ipDay?.data.count||0)>=10)limits.push({code:'address-day',retryAtMs:dayEnd});
   if((globalDay?.data.count||0)>=100)limits.push({code:'global-day',retryAtMs:dayEnd});
   if(limits.length)return {reasons:limits.map(x=>x.code),retryAtMs:Math.max(...limits.map(x=>x.retryAtMs))};
   const ops=[
    {key:keys[0],expected:current?.version,data:{times:[...currentTimes,now]},expiresAtMs:dayEnd+600000},
    {key:keys[1],expected:previous?.version,check:true},
    {key:keys[2],expected:ipDay?.version,data:{count:(ipDay?.data.count||0)+1},expiresAtMs:dayEnd+86400000},
    {key:keys[3],expected:globalDay?.version,data:{count:(globalDay?.data.count||0)+1},expiresAtMs:dayEnd+86400000}
   ];
   return await store.transact([roomOp,...ops])?'created':'retry';
  }
 };
}
