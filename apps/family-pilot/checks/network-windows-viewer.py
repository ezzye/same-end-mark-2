"""Device Farm Windows Chrome viewer; one private JSON input line on stdin."""
import json,sys,time
from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait

data=json.loads(sys.stdin.readline()); driver=None; phase='starting'
report={'joined':False,'framesFirst':None,'framesLast':None,'frameAdvanceSamples':0,'audioPositiveSamples':0,'audioSignalPeak':0,'audioToneDb':None,'receivedObjects':0,'objectsServed':0,'routePairs':[],'errorCount':0,'samples':0}
try:
    options=webdriver.ChromeOptions();options.set_capability('browserVersion','latest');options.set_capability('platformName','windows');options.set_capability('aws:maxDurationSecs',300);options.set_capability('aws:idleTimeoutSecs',120);options.add_argument('--autoplay-policy=no-user-gesture-required')
    driver=webdriver.Remote(command_executor=data['webdriverUrl'],options=options)
    caps=driver.capabilities;report['browser']=str(caps.get('browserName','unknown'))[:30];report['browserVersion']=str(caps.get('browserVersion','unknown'))[:30];report['platform']=str(caps.get('platformName','unknown'))[:30]
    phase='opening';driver.get(data['siteUrl']);WebDriverWait(driver,30).until(lambda d:d.find_element(By.ID,'join').is_enabled())
    if data.get('turn'):
        driver.execute_script("""const ice=arguments[0],Original=window.RTCPeerConnection;window.RTCPeerConnection=class extends Original{constructor(config){super({...config,iceServers:ice,iceTransportPolicy:'relay'})}};""",data['turn']);report['forcedRelay']=True
    phase='joining';field=driver.find_element(By.ID,'invite-input');field.send_keys(data['inviteUrl']);driver.find_element(By.ID,'join').click();WebDriverWait(driver,30).until(lambda d:d.find_element(By.ID,'viewer-panel').is_displayed());driver.find_element(By.ID,'play').click()
    driver.execute_script("""const p=document.querySelector('#player'),a=new AudioContext(),n=a.createAnalyser(),s=a.createMediaElementSource(p);s.connect(n);n.connect(a.destination);a.resume();window.__probe={a,n};""")
    phase='sampling';deadline=time.monotonic()+60
    while time.monotonic()<deadline:
        s=driver.execute_script("""const s=JSON.parse(document.querySelector('#diagnostics').textContent),p=document.querySelector('#player'),q=window.__probe,d=new Float32Array(q.n.fftSize);q.n.getFloatTimeDomainData(d);const f=new Float32Array(q.n.frequencyBinCount);q.n.getFloatFrequencyData(f);const allowed=['Signal from an unknown participant','The room connection closed','No peer currently has the required video. Rejoin live if the source is running.','The source session changed. Rejoin with a new invitation.','Live source metadata expired. Waiting for a fresh source.','Media Source Extensions are unavailable.','Source signature rejected','peer timeout','peer closed','invalid signal','invalid candidate'];return {joined:s.joined,frames:p.getVideoPlaybackQuality().totalVideoFrames,peak:Math.max(...d.map(Math.abs)),tone:f[Math.round(440*q.n.fftSize/q.a.sampleRate)],received:s.receivedObjects,served:s.peerStats?.objectsServed,routes:s.routes,errors:s.errors?.length||0,errorKinds:(s.errors||[]).map(e=>allowed.includes(e)?e:'other'),peers:s.peers,pcs:s.peerStats?.pcCreated,channels:s.peerStats?.channels};""")
        report['joined']|=bool(s.get('joined'));report['samples']+=1;frames=s.get('frames')
        if isinstance(frames,(int,float)):
            if report['framesFirst'] is None:report['framesFirst']=frames
            if report['framesLast'] is not None and frames>report['framesLast']:report['frameAdvanceSamples']+=1
            report['framesLast']=frames
        peak=s.get('peak') or 0;report['audioSignalPeak']=max(report['audioSignalPeak'],peak)
        if peak>0:report['audioPositiveSamples']+=1
        if isinstance(s.get('tone'),(int,float)):report['audioToneDb']=s['tone'] if report['audioToneDb'] is None else max(report['audioToneDb'],s['tone'])
        report['receivedObjects']=max(report['receivedObjects'],s.get('received') or 0);report['objectsServed']=max(report['objectsServed'],s.get('served') or 0);report['errorCount']=max(report['errorCount'],s.get('errors') or 0)
        report['errorKinds']=s.get('errorKinds') or [];report['peers']=s.get('peers');report['peerConnectionsCreated']=s.get('pcs');report['channels']=s.get('channels')
        for route in s.get('routes') or []:
            if isinstance(route,str) and len(route.split('/'))==2 and all(x in ('host','srflx','prflx','relay') for x in route.split('/')) and route not in report['routePairs']:report['routePairs'].append(route)
        time.sleep(2)
    phase='leaving';driver.find_element(By.ID,'leave').click()
    report['passed']=bool(report['joined'] and report['frameAdvanceSamples']>=3 and report['audioPositiveSamples']>=3 and report['receivedObjects']>0 and not report['errorCount'] and (not report.get('forcedRelay') or any(x.startswith('relay/') for x in report['routePairs'])))
except Exception as e:
    report.update({'failed':True,'phase':phase,'errorType':type(e).__name__})
finally:
    if driver:
        try:driver.quit()
        except Exception:pass
print(json.dumps(report));sys.exit(0 if report.get('passed') else 1)
