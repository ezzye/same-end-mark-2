// Tells the site owner by email that a report is waiting (ADR-124).
// The email says only that, with the reason chosen. The report itself stays on the owner page.
import {REPORT_REASONS} from './site-safety.mjs';

const address=value=>typeof value==='string'&&value.length<=254&&/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(value);
const WORDS={child:'a child at risk or sexual content involving a child',threat:'threats, harassment or bullying',sexual:'sexual or violent content',
 hate:'hate',illegal:'something else illegal',other:'something else'};

/** The contact address shown on the About page: a plain email address, or nothing. */
export const siteContact=value=>address(value)?value:undefined;

export function reportEmail(reason,site){
 const about=WORDS[REPORT_REASONS.includes(reason)?reason:'other'];
 return {subject:reason==='child'?'Same End: urgent report waiting':'Same End: a report is waiting',
  text:`Someone has reported ${about} on Same End.\n\nTo read it and decide what to do, open ${site} then About, then Site owner.\n\n`+
   (reason==='child'?'Do not ask anyone to send you the content, and do not save it. Follow the steps in your Online Safety Act file.\n\n':'')+
   'Further reports in the next ten minutes will not send another email.\n'};
}

/**
 * `to` and `from` are addresses verified with Amazon SES. Returns nothing when either is missing: reports are then
 * kept for the owner page and no email is sent. `send` is given only by a check.
 */
export function makeReportAlert({to,from,site='https://www.sameend.com/',send}={}){
 if(!address(to)||!address(from))return;
 return async ({reason})=>{
  const {subject,text}=reportEmail(reason,site);
  if(send)return send({to,from,subject,text});
  const {SESv2Client,SendEmailCommand}=await import('@aws-sdk/client-sesv2');
  await new SESv2Client({}).send(new SendEmailCommand({FromEmailAddress:from,Destination:{ToAddresses:[to]},
   Content:{Simple:{Subject:{Data:subject},Body:{Text:{Data:text}}}}}));
 };
}
