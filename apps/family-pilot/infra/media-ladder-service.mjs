import {createMediaLadderBroker} from './media-ladder-broker.mjs';
import {makeMediaLadderAuthority,answerMediaLadderRequest} from './media-ladder-authority.mjs';
/** Optional coordinator extension: only metadata and publisher upload tickets.
 * Viewers continue to fetch media exclusively from peer engines. */
export function createMediaLadderService({configuration,getRoom,store,clock=()=>Date.now()}={}){
 if(!configuration?.enabled)return undefined;
 const origin=new URL(configuration.storageOrigin);
 if(origin.protocol!=='https:'||origin.origin!==configuration.storageOrigin||origin.username||origin.password||!/^[-a-z0-9]+\.s3\.[a-z0-9-]+\.amazonaws\.com$/.test(origin.hostname))throw Error('Invalid media ladder storage origin');
 const authority=makeMediaLadderAuthority({getRoom,clock});
 const broker=createMediaLadderBroker({enabled:true,...authority,store:configuration.store??store,cloud:configuration.cloud,clock,limits:configuration.limits});
 return {config:{version:2,storageOrigin:origin.origin},receive:async(message,context)=>{const answer=await answerMediaLadderRequest(broker,message,context);if(answer.result&&!await authority.authorizePublisher({publisherContext:context,roomId:context.roomId,publisherId:context.sourceKey}))return {type:'media-ladder-result',requestId:message.requestId,error:'Smaller video unavailable'};return answer}};
}
