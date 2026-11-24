import {inviteSend} from './invite-send';

export type JoinDecision='approved'|'declined';
export type JoinRequest={id:string;name:string;message?:string;status:'pending'|JoinDecision};

export const joinRequestCopy={
  none:'Nobody is asking to join.',
  noNote:'No note',
  letIn:'Let them in here',decline:'Decline',
  letInDone:'They can join from their page now.',declined:'Request declined.',
  failed:'Could not update this request. Try again.',
  status:{pending:'Waiting for you',approved:'Let in',declined:'Declined'},
  asking:(people:number)=>people===1?'1 person is asking to join':`${people} people are asking to join`,
} as const;

/** How many people are still waiting for the owner's answer. */
export const waitingRequests=(requests:readonly JoinRequest[])=>requests.filter(request=>request.status==='pending').length;

/**
 * One card for each person who asked to join. A waiting card lets the owner let them in on their page, decline, or
 * send them the room link privately. `decide` reaches the coordinator; `say` reports the outcome beside the list.
 */
export function joinRequestCards(requests:readonly JoinRequest[],o:{
  decide:(id:string,decision:JoinDecision)=>Promise<void>;invitation:()=>string;say:(words:string)=>void;busy?:(id:string)=>boolean;
}):HTMLElement[] {
  const el=(tag:string,words='')=>{const node=document.createElement(tag);node.textContent=words;return node;};
  return requests.map(request=>{
    const card=el('article'),state=el('p',joinRequestCopy.status[request.status]);
    card.className='directory-card join-request';
    card.dataset.joinRequest=request.status;
    state.className='join-request-state';
    card.append(el('h3',request.name),el('p',request.message||joinRequestCopy.noNote),state);
    if(request.status!=='pending')return card;
    let answering=o.busy?.(request.id)??false,answered=false;
    const actions:HTMLButtonElement[]=[];
    const answer=(label:string,decision:JoinDecision,done:string)=>{
      const button=el('button',label) as HTMLButtonElement;
      button.type='button';button.dataset.joinDecision=decision;button.disabled=answering;
      button.onclick=async()=>{
        if(answering||answered)return;
        answering=true;
        for(const action of actions)action.disabled=true;
        try{await o.decide(request.id,decision);answered=true;o.say(done);}
        catch{o.say(joinRequestCopy.failed);}
        finally{answering=false;if(!answered)for(const action of actions)action.disabled=false;}
      };
      actions.push(button);
      return button;
    };
    card.append(answer(joinRequestCopy.letIn,'approved',joinRequestCopy.letInDone),answer(joinRequestCopy.decline,'declined',joinRequestCopy.declined),
      inviteSend(o.invitation,o.say));
    return card;
  });
}
