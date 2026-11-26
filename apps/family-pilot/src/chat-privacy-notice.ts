// Show the explanation at the first visible entry point. A returning visitor
// can open it again on Home. Store only that it has been shown in this tab.
export function bindChatPrivacyNotice(home:HTMLDetailsElement, composer:HTMLDetailsElement){
 const key='same-end-chat-notice-v3';
 let seen=false;
 try{seen=sessionStorage.getItem(key)==='1'}catch{}
 home.open=!seen;
 composer.hidden=seen;
 composer.open=!seen;
 function acknowledge(){
   seen=true;
   try{sessionStorage.setItem(key,'1')}catch{}
 }
 if(!seen&&typeof IntersectionObserver==='function'){
   const observer=new IntersectionObserver(entries=>{
     if(entries.some(entry=>entry.isIntersecting&&entry.intersectionRatio>=0.75)){
       acknowledge();composer.hidden=true;observer.disconnect();
     }
   },{threshold:0.75});
   observer.observe(home);
 }
 return {posted(){
   acknowledge();composer.hidden=true;
 }};
}
