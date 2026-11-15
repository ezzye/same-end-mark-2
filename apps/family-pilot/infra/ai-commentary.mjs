import {AI_DAY_CEILING,makeCommentaryHandler} from './commentary-handler.mjs';
import {makeStateStore} from './state-store.mjs';
import {createDeepseekCommentary} from '../deepseek-commentary.mjs';
let cached;
async function production(){
 const {DynamoDBClient,GetItemCommand,TransactWriteItemsCommand}=await import('@aws-sdk/client-dynamodb');
 const db=new DynamoDBClient({maxAttempts:1}),store=makeStateStore({db,table:process.env.TABLE_NAME,GetItemCommand,TransactWriteItemsCommand});
 return makeCommentaryHandler({store,publicDayRequests:Number(process.env.PUBLIC_AI_DAY_LIMIT??AI_DAY_CEILING),reportError:value=>console.info(JSON.stringify({event:'commentary_error',...value})),origin:process.env.FRONTEND_ORIGIN,additionalFrontendOrigins:process.env.ADDITIONAL_FRONTEND_ORIGINS||'[]',generate:process.env.DEEPSEEK_API_KEY?createDeepseekCommentary({apiKey:process.env.DEEPSEEK_API_KEY}):undefined});
}
export async function handler(event){try{cached??=production();return await (await cached)(event)}catch{return {statusCode:503,headers:{'Cache-Control':'no-store','Content-Type':'application/json'},body:'{"code":"COMMENTARY_UNAVAILABLE"}'}}}
