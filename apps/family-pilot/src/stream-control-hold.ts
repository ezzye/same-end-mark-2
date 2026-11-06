/** Keep a focused control stable until the reader actually scrolls elsewhere. */
export function createStreamControlHold(){
 let released=false;
 return {arm(){released=false},readerScrolled(){released=true},holdsControl(isTimelineControl:boolean){return isTimelineControl&&!released}};
}
