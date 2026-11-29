/**
 * The Android app shows Same End in a window of its own, which Android lets run with the screen off while it
 * shows a notification. The page tells the app two things only: a room is being kept, with its name, or it is not.
 */
type Port={postMessage(message:string):void};
type Scope={sameEndAndroid?:Port;navigator?:{userAgent?:string}};
const VERSION=/ SameEndAndroid\/((?:0|[1-9]\d{0,6})\.(?:0|[1-9]\d{0,6})\.(?:0|[1-9]\d{0,6}))(?: |$)/;

export function androidShell(scope:Scope=globalThis as Scope):Port|undefined {
  const port=scope.sameEndAndroid;
  return port&&typeof port.postMessage==='function'?port:undefined;
}
/** The installed app's version, from the name the app adds to the browser's own. */
export function androidShellVersion(scope:Scope=globalThis as Scope){
  return androidShell(scope)?VERSION.exec(scope.navigator?.userAgent??'')?.[1]:undefined;
}

/** True when a.b.c is older than x.y.z. Anything unreadable counts as not older. */
export function olderVersion(installed:string|undefined,published:string|undefined){
  const parts=(value?:string)=>/^\d+\.\d+\.\d+$/.test(value??'')?value!.split('.').map(Number):undefined;
  const a=parts(installed),b=parts(published);
  if(!a||!b)return false;
  for(let i=0;i<3;i++)if(a[i]!==b[i])return a[i]<b[i];
  return false;
}

export function createShellKeeping(shell:()=>Port|undefined=()=>androidShell()){
  let last='';
  return {
    /** Say what this phone is keeping. Repeats are not sent. */
    tell(keeping:boolean,title=''){
      const port=shell();if(!port)return;
      const message=keeping?'keep:'+title.replace(/\s+/g,' ').trim().slice(0,80):'stop';
      if(message===last)return;
      last=message;
      try{port.postMessage(message)}catch{last=''}
    },
  };
}
