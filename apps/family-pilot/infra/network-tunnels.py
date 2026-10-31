#!/usr/bin/env python3
"""Prepare test browser nodes and hold private reverse signaling tunnels."""
import json,os,pathlib,signal,subprocess,sys,time

state_path=pathlib.Path(sys.argv[1]); state=json.loads(state_path.read_text()); base=state_path.parent
common=['-i',state['key'],'-o','BatchMode=yes','-o','ConnectTimeout=8','-o','StrictHostKeyChecking=accept-new','-o','UserKnownHostsFile='+str(base/'known_hosts'),'-o','LogLevel=ERROR']
children=[]; stopping=False
def stop(*_):
    global stopping
    stopping=True
for sig in (signal.SIGINT,signal.SIGTERM): signal.signal(sig,stop)
try:
    for n in state['nodes']:
        host='ubuntu@'+n['public_ip']; deadline=time.monotonic()+600
        while time.monotonic()<deadline and not stopping:
            p=subprocess.run(['ssh',*common,host,'test -f /home/ubuntu/pilot/ready'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=15)
            if p.returncode==0: break
            time.sleep(10)
        else: raise RuntimeError('Browser setup did not finish before deadline.')
        p=subprocess.run(['scp',*common,'checks/network-participant.mjs',host+':/home/ubuntu/pilot/participant.mjs'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=30)
        if p.returncode: raise RuntimeError('Browser runner transfer failed.')
        if os.environ.get('PILOT_PUBLIC_CONTROL')!='1':
            child=subprocess.Popen(['ssh',*common,'-o','ExitOnForwardFailure=yes','-o','ServerAliveInterval=15','-N','-R','127.0.0.1:4180:127.0.0.1:4180',host],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
            time.sleep(2)
            if child.poll() is not None: raise RuntimeError('Private signaling tunnel failed.')
            children.append(child)
        print('BROWSER_READY '+n['region'],flush=True)
    while not stopping and all(c.poll() is None for c in children): time.sleep(2)
finally:
    for c in children: c.terminate()
    for c in children:
        try: c.wait(timeout=5)
        except subprocess.TimeoutExpired: c.kill()
    print('TUNNELS_CLOSED',flush=True)
