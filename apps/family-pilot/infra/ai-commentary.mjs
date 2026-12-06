import {makeCommentaryHandler} from './commentary-handler.mjs';
import {makeStateStore} from './state-store.mjs';
import {createAiProviderRouter,openaiGrantFromEnv} from './ai-provider-router.mjs';
import {makeProgrammeTranscriptionHandler,PROGRAMME_TRANSCRIPTION_PATH} from './programme-transcription.mjs';
let cached;
async function production(){
 const {DynamoDBClient,GetItemCommand,TransactWriteItemsCommand}=await import('@aws-sdk/client-dynamodb');
 const db=new DynamoDBClient({maxAttempts:1}),store=makeStateStore({db,table:process.env.TABLE_NAME,GetItemCommand,TransactWriteItemsCommand});
 const origin=process.env.FRONTEND_ORIGIN,additionalFrontendOrigins=process.env.ADDITIONAL_FRONTEND_ORIGINS||'[]';
 const apiKey=process.env.OPENAI_API_KEY,grant=openaiGrantFromEnv();
 const commentary=makeCommentaryHandler({store,origin,additionalFrontendOrigins,
  reportError:value=>console.info(JSON.stringify({event:'commentary_error',...value})),
  generate:createAiProviderRouter({store,openaiApiKey:apiKey,deepseekApiKey:process.env.DEEPSEEK_API_KEY,grant,standard:process.env.EDITOR_STANDARD==='strict'?'strict':'gist'})});
 const transcription=makeProgrammeTranscriptionHandler({store,origin,additionalFrontendOrigins,apiKey,grant,
  mode:process.env.PROGRAMME_TRANSCRIPTION_MODE,model:process.env.PROGRAMME_TRANSCRIPTION_MODEL,
  roomMinutes:Number(process.env.PROGRAMME_TRANSCRIPTION_ROOM_MINUTES??120)});
 return event=>event.rawPath===PROGRAMME_TRANSCRIPTION_PATH?transcription(event):commentary(event);
}
export async function handler(event){try{cached??=production();return await (await cached)(event)}catch{return {statusCode:503,headers:{'Cache-Control':'no-store','Content-Type':'application/json'},body:'{"code":"COMMENTARY_UNAVAILABLE"}'}}}
