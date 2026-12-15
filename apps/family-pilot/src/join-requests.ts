import {followQuestionCopy} from './follow-question';
import {inviteSend} from './invite-send';
import type {InvitationHandoff} from './room-invitations';

export type JoinDecision='approved'|'declined';
export type FollowDecision=JoinDecision|'blocked';
/** `sealed` and `sealKey` come with a request from a browser that has a person key: who is asking, readable only by the owner (ADR-119). */
export type JoinRequest={id:string;name:string;message?:string;question?:string;/** The coordinator saw this browser come in on one of the sharer's invitations. */invited?:true;invitationHash?:string;status:'pending'|JoinDecision;sealed?:string;sealKey?:string;tokenHash?:string;forFollowers?:true};

export const joinRequestCopy={
  none:'Nobody is asking to join.',
  noNote:'No note',
  letIn:'Let them in here',decline:'Decline',
  letInDone:'They can join from their page now.',declined:'Request declined.',
  failed:'Could not update this request. Try again.',
  status:{pending:'Waiting for you',approved:'Let in',declined:'Declined'},
  asking:(people:number)=>people===1?'1 person is asking to join':`${people} people are asking to join`,
} as const;

export const followRequestCopy={
  wants:'Wants to follow you',
  accept:'Accept',ignore:'Ignore',block:'Block',
  accepted:(name:string)=>`${name} follows you now and can request entry to rooms you host without another approval.`,
  ignored:'Request ignored.',
  blocked:(name:string)=>`${name} is blocked. Verified requests from that browser are turned away.`,
} as const;

/** What the owner's browser does when a request comes from a person it has checked. */
export type FollowAnswers={
  /** True once this browser has opened the request and checked the asker's signature. */
  proved:(request:JoinRequest)=>boolean;
  decide:(id:string,decision:FollowDecision)=>Promise<void>;
};

/** How many people are still waiting for the owner's answer. */
export const waitingRequests=(requests:readonly JoinRequest[])=>requests.filter(request=>request.status==='pending').length;

/**
 * One card for each person who asked to join. A waiting card lets the owner let them in on their page, decline, or
 * send them the room link privately. A request that proves who sent it is a request to follow: Accept lets them in
 * and remembers them, Ignore declines, Block declines and turns that person away from now on.
 * `decide` reaches the coordinator; `say` reports the outcome beside the list.
 */
export function joinRequestCards(requests:readonly JoinRequest[],o:{
  decide:(id:string,decision:JoinDecision)=>Promise<void>;sendInvitation:InvitationHandoff;say:(words:string)=>void;busy?:(id:string)=>boolean;
  follow?:FollowAnswers;
}):HTMLElement[] {
  const el=(tag:string,words='')=>{const node=document.createElement(tag);node.textContent=words;return node;};
  return requests.map(request=>{
    const follows=request.status==='pending'&&!!o.follow?.proved(request);
    const card=el('article'),state=el('p',follows?followRequestCopy.wants:joinRequestCopy.status[request.status]);
    card.className='directory-card join-request';
    card.dataset.joinRequest=request.status;
    if(follows)card.dataset.followRequest='';
    state.className='join-request-state';
    card.append(el('h3',request.name),...(request.question?[el('p',followQuestionCopy.asked(request.question))]:[]),el('p',request.message||joinRequestCopy.noNote),state);
    if(request.status!=='pending')return card;
    let answering=o.busy?.(request.id)??false,answered=false;
    const actions:HTMLButtonElement[]=[];
    const answer=(label:string,decision:FollowDecision,done:string)=>{
      const button=el('button',label) as HTMLButtonElement;
      button.type='button';button.dataset.joinDecision=decision==='blocked'?'declined':decision;button.disabled=answering;
      button.onclick=async()=>{
        if(answering||answered)return;
        answering=true;
        for(const action of actions)action.disabled=true;
        try{
          if (follows&&o.follow) await o.follow.decide(request.id,decision);
          else if (decision!=='blocked') await o.decide(request.id,decision);
          answered=true;o.say(done);
        }
        catch{o.say(joinRequestCopy.failed);}
        finally{answering=false;if(!answered)for(const action of actions)action.disabled=false;}
      };
      actions.push(button);
      return button;
    };
    if(follows){
      const block=answer(followRequestCopy.block,'blocked',followRequestCopy.blocked(request.name));
      block.dataset.followBlock='';block.className='secondary';
      card.append(answer(followRequestCopy.accept,'approved',followRequestCopy.accepted(request.name)),
        answer(followRequestCopy.ignore,'declined',followRequestCopy.ignored),block,inviteSend(o.sendInvitation,o.say));
    }else card.append(answer(joinRequestCopy.letIn,'approved',joinRequestCopy.letInDone),answer(joinRequestCopy.decline,'declined',joinRequestCopy.declined),
      inviteSend(o.sendInvitation,o.say));
    return card;
  });
}
