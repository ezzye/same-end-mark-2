"""One bounded physical iPhone Safari run; invitation is read only from a private local socket.
Uses a new project; stops/deletes its session and project even on failure. No invite is printed.
"""
import boto3, json, os, socket, subprocess, sys, time, urllib.request
from botocore.config import Config

client=boto3.client('devicefarm',region_name='us-west-2',config=Config(connect_timeout=8,read_timeout=15,retries={'max_attempts':1}))
project=None; session=None; watchdog=None; driver=None; phase='read synthetic invite'

def api(method,url,payload=None):
    body=None if payload is None else json.dumps(payload).encode()
    request=urllib.request.Request(url,data=body,method=method,headers={'Content-Type':'application/json'})
    with urllib.request.urlopen(request,timeout=30) as response:
        value=json.load(response).get('value')
    if isinstance(value,dict) and value.get('error'): raise RuntimeError('WebDriver operation failed: '+str(value.get('error')))
    return value

def stop_and_delete():
    if session:
        try: client.stop_remote_access_session(arn=session)
        except Exception: pass
        for _ in range(24):
            try:
                status=client.get_remote_access_session(arn=session)['remoteAccessSession']['status']
                if status in ('COMPLETED','ERRORED','STOPPED'): break
            except Exception: break
            time.sleep(2)
        try: client.delete_remote_access_session(arn=session)
        except Exception: pass
    if project:
        try: client.delete_project(arn=project)
        except Exception: pass

try:
    sock=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM);sock.settimeout(5);sock.connect(sys.argv[1]);invite=sock.recv(8192).decode().strip();sock.close()
    if not invite.startswith('https://') or '#room=' not in invite: raise RuntimeError('Synthetic viewer invitation unavailable')
    phase='select device'; devices=client.list_devices()['devices']; matches=[d for d in devices if d.get('name')=='Apple iPhone 16 Plus' and d.get('os','').startswith('18.') and d.get('remoteAccessEnabled') and d.get('availability')=='HIGHLY_AVAILABLE']
    if not matches: raise RuntimeError('Selected iPhone is unavailable')
    device=matches[0]; print('Selected physical device:',device['name'],'iOS',device['os'],flush=True)
    phase='create temporary project'; project=client.create_project(name='semk2-iphone20261031-retry')['project']['arn']
    phase='start remote session'; session=client.create_remote_access_session(projectArn=project,deviceArn=device['arn'],name='semk2-iphone20261031-retry',configuration={'billingMethod':'METERED'})['remoteAccessSession']['arn']
    # Independent watchdog, so the metered session is stopped even if this process dies.
    watchdog_code='''import boto3,time,sys\nc=boto3.client("devicefarm",region_name="us-west-2");time.sleep(240)\ntry:c.stop_remote_access_session(arn=sys.argv[1])\nexcept Exception:pass\ntime.sleep(25)\ntry:c.delete_remote_access_session(arn=sys.argv[1])\nexcept Exception:pass\ntry:c.delete_project(arn=sys.argv[2])\nexcept Exception:pass'''
    watchdog=subprocess.Popen([sys.executable,'-c',watchdog_code,session,project],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,start_new_session=True)
    phase='wait for physical device'; end=time.monotonic()+150; endpoint=None
    while time.monotonic()<end:
        info=client.get_remote_access_session(arn=session)['remoteAccessSession'];status=info['status']
        if status in ('ERRORED','STOPPED','COMPLETED'): raise RuntimeError('Device session ended: '+status)
        endpoint=info.get('endpoints',{}).get('remoteDriverEndpoint')
        if status=='RUNNING' and endpoint: break
        time.sleep(3)
    if not endpoint: raise RuntimeError('Appium endpoint unavailable before deadline')
    phase='start Safari'; value=api('POST',endpoint+'/session',{'capabilities':{'alwaysMatch':{'platformName':'iOS','browserName':'Safari','appium:automationName':'XCUITest','appium:newCommandTimeout':150}}}); driver=value['sessionId']; base=endpoint+'/session/'+driver
    def command(path,payload=None): return api('POST',base+path,payload or {})
    def evaluate(script): return command('/execute/sync',{'script':script,'args':[]})
    def click(css):
        el=command('/element',{'using':'css selector','value':css});command('/element/'+el['element-6066-11e4-a52e-4f735466cecf']+'/click')
    phase='capability probe'; command('/url',{'url':invite.split('#')[0]});
    capability=command('/execute/async',{'script':"""const done=arguments[arguments.length-1];(async()=>{let ed=false;try{await crypto.subtle.generateKey({name:'Ed25519'},true,['sign','verify']);ed=true}catch(e){};let mime='video/mp4; codecs=\"avc1.64001f, mp4a.40.2\"';done({ed25519:ed,managed:!!window.ManagedMediaSource,managedMime:!!window.ManagedMediaSource&&ManagedMediaSource.isTypeSupported(mime),standard:!!window.MediaSource,standardMime:!!window.MediaSource&&MediaSource.isTypeSupported(mime),userAgent:navigator.userAgent})})()""",'args':[]});
    print('Capabilities:',json.dumps(capability),flush=True)
    if not capability['ed25519']: raise RuntimeError('Native Ed25519 WebCrypto is unavailable')
    phase='join synthetic room'; command('/url',{'url':invite});
    evaluate("""window.iphoneHeadSeen=false;window.iphoneHeadMime='';const W=window.WebSocket;
      window.WebSocket=new Proxy(W,{construct(target,args){const socket=Reflect.construct(target,args);socket.addEventListener('message',e=>{try{const m=JSON.parse(e.data);const h=m.type==='head'?m.head:m.type==='welcome'?m.head:null;if(h){window.iphoneHeadSeen=true;const o=(h.objects||[]).find(x=>x.kind==='init');if(o)window.iphoneHeadMime=o.mime}}catch(e){}});return socket}});return true;""");
    click('#join');
    for _ in range(30):
        time.sleep(2)
        if evaluate("return document.querySelector('#room-status').textContent.includes('Joined')"): break
    else:
        result=evaluate("return {room:document.querySelector('#room-status').textContent,notice:document.querySelector('#message')?.textContent||'',headSeen:window.iphoneHeadSeen}")
        raise RuntimeError('Viewer did not join room: '+json.dumps(result))
    phase='wait for video';
    def diagnostics():
        return evaluate("""let d={};try{d=JSON.parse(document.querySelector('#diagnostics').textContent)}catch(e){};const m=window.iphoneHeadMime;return {peerEvents:d.peerEvents||[],routes:d.routes||[],receivedObjects:d.receivedObjects||0,lastControlError:d.lastControlError||'',errors:d.errors||[],headSeen:window.iphoneHeadSeen,initMimeKnown:!!m,managedSupportsInit:!!m&&!!window.ManagedMediaSource&&ManagedMediaSource.isTypeSupported(m),standardSupportsInit:!!m&&!!window.MediaSource&&MediaSource.isTypeSupported(m)};""")
    # Wait for verified media to be buffered, then make the real user gesture.
    for _ in range(35):
        time.sleep(2)
        state=evaluate("try{return JSON.parse(document.querySelector('#diagnostics').textContent)}catch(e){return {}}")
        if state.get('bufferedSeconds',0)>=1: break
        if state.get('errors'): raise RuntimeError('Viewer diagnostics: '+json.dumps(diagnostics()))
    else: raise RuntimeError('No peer media buffered: '+json.dumps(diagnostics()))
    click('#play')
    evaluate("""window.iphoneFrames=0;window.iphoneLast=0;const v=document.querySelector('#player');
      if(v.requestVideoFrameCallback){const f=(n,m)=>{window.iphoneFrames++;window.iphoneLast=m.mediaTime;v.requestVideoFrameCallback(f)};v.requestVideoFrameCallback(f)}
      try {window.iphoneAudio=new AudioContext();window.iphoneAnalyser=window.iphoneAudio.createAnalyser();window.iphoneAudio.createMediaElementSource(v).connect(window.iphoneAnalyser);window.iphoneAnalyser.connect(window.iphoneAudio.destination);window.iphoneAudio.resume()}catch(e){} return true;""")
    def sample(): return evaluate("""const v=document.querySelector('#player');let tone=null,signal=null;
      if(window.iphoneAnalyser&&window.iphoneAudio){let a=window.iphoneAnalyser;let f=new Float32Array(a.frequencyBinCount);a.getFloatFrequencyData(f);tone=f[Math.round(440*a.fftSize/window.iphoneAudio.sampleRate)];let t=new Float32Array(a.fftSize);a.getFloatTimeDomainData(t);signal=Math.max(...Array.from(t,Math.abs));}
      let d={};try{d=JSON.parse(document.querySelector('#diagnostics').textContent)}catch(e){};
      return {frames:window.iphoneFrames,lastFrame:window.iphoneLast,currentTime:v.currentTime,paused:v.paused,readyState:v.readyState,playback:document.querySelector('#playback-state').textContent,connection:document.querySelector('#connection-state').textContent,buffer:document.querySelector('#buffer-state').textContent,receivedObjects:d.receivedObjects||0,peerEvents:d.peerEvents||[],routes:d.routes||[],lastControlError:d.lastControlError||'',errors:d.errors||[],tone,signal,managed:!!window.ManagedMediaSource,standard:!!window.MediaSource};""")
    first=None; last=None
    for _ in range(40):
        time.sleep(3);last=sample()
        if last['frames']>10 and last['currentTime']>0:
            first=last;break
        if last['errors']: break
    if not first: raise RuntimeError('No advancing video: '+json.dumps(last))
    time.sleep(15);last=sample();print('Observed:',json.dumps({'first':first,'last':last,'diagnostics':diagnostics()}),flush=True)
    if last['frames']<=first['frames']+10 or last['currentTime']<=first['currentTime']+3: raise RuntimeError('Video did not continue to advance')
    if last['receivedObjects']<=first['receivedObjects']: raise RuntimeError('No continuing media objects observed')
    if last['tone'] is None or last['tone'] < -60: raise RuntimeError('Decoded synthetic tone was not demonstrated')
    print('PASS: physical iPhone Safari synthetic peer viewer',flush=True)
except Exception as exc:
    # Avoid printing URLs, invitation, Appium endpoint or AWS details.
    print('FAILED at '+phase+': '+type(exc).__name__+': '+str(exc).split('https://')[0],flush=True)
    raise SystemExit(1)
finally:
    if driver:
        try: api('DELETE',base,None)
        except Exception: pass
    stop_and_delete()
    # Keep the independent watchdog alive if AWS has not yet confirmed cleanup.
    remaining=[p for p in client.list_projects()['projects'] if p['arn']==project] if project else []
    if watchdog and not remaining: watchdog.terminate()
    print('Temporary device session/project cleanup requested.',flush=True)
