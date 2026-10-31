#!/usr/bin/env python3
"""Disposable network-test browsers. Never run against an existing instance.

Starts two on-demand nodes and owns their cleanup for up to 100 minutes. The
nodes independently shut down after 90 minutes with terminate-on-shutdown.
The private state file is for the local test operator, not a test report.
"""
import json, os, pathlib, secrets, signal, subprocess, sys, tempfile, time, urllib.request

if os.environ.get('PILOT_ALLOW_CREATE') != 'two-disposable-test-nodes':
    raise SystemExit('Set PILOT_ALLOW_CREATE=two-disposable-test-nodes to authorize this isolated test.')
aws='/usr/local/bin/aws'; profile=os.environ.get('AWS_PROFILE','default')
root=pathlib.Path(tempfile.mkdtemp(prefix='same-end-pilot-network-')); os.chmod(root,0o700)
key=root/'key'; state=root/'state.json'; data=root/'user-data'; tag='family-pilot-'+secrets.token_hex(6)
nodes=[]; stopping=False
def run(args, timeout=90):
    p=subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=timeout)
    if p.returncode: raise RuntimeError('A provisioning operation failed; cleanup will run.')
    return p.stdout.strip()
def call(region,*args):
    return run([aws,'--profile',profile,'--region',region,'--no-cli-pager',*args,'--output','json'])
def save():
    state.write_text(json.dumps({'tag':tag,'key':str(key),'nodes':nodes})); os.chmod(state,0o600)
def terminate(signum=None, frame=None):
    global stopping
    stopping=True
for sig in (signal.SIGINT,signal.SIGTERM): signal.signal(sig,terminate)

user_data='''#!/bin/bash
set -eu
systemd-run --unit=family-pilot-expiry --on-active=90m /sbin/shutdown -h now
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq nodejs npm ca-certificates wget
wget -q -O /tmp/chrome.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb
apt-get install -y -qq /tmp/chrome.deb
mkdir -p /home/ubuntu/pilot
cd /home/ubuntu/pilot
npm install --no-audit --no-fund playwright-core@1.58.2
chown -R ubuntu:ubuntu /home/ubuntu/pilot
touch /home/ubuntu/pilot/ready
'''
try:
    run(['ssh-keygen','-q','-t','ed25519','-N','','-f',str(key)])
    source_ip=urllib.request.urlopen('https://checkip.amazonaws.com',timeout=10).read().decode().strip()
    import ipaddress
    ipaddress.IPv4Address(source_ip)
    data.write_text(user_data); os.chmod(data,0o600)
    for region in ('eu-west-1','eu-central-1'):
        vpcs=json.loads(call(region,'ec2','describe-vpcs','--filters','Name=is-default,Values=true'))['Vpcs']
        if len(vpcs)!=1: raise RuntimeError('Default network unavailable.')
        vpc=vpcs[0]['VpcId']
        subnets=json.loads(call(region,'ec2','describe-subnets','--filters','Name=vpc-id,Values='+vpc,'Name=default-for-az,Values=true'))['Subnets']
        if not subnets: raise RuntimeError('Default subnet unavailable.')
        image=json.loads(call(region,'ssm','get-parameter','--name','/aws/service/canonical/ubuntu/server/24.04/stable/current/amd64/hvm/ebs-gp3/ami-id'))['Parameter']['Value']
        call(region,'ec2','import-key-pair','--key-name',tag,'--public-key-material','fileb://'+str(key)+'.pub')
        node={'region':region,'key_name':tag}; nodes.append(node); save()
        sg=json.loads(call(region,'ec2','create-security-group','--group-name',tag,'--description','Temporary Same End browser network test','--vpc-id',vpc))['GroupId']; node['sg']=sg; save()
        call(region,'ec2','authorize-security-group-ingress','--group-id',sg,'--protocol','tcp','--port','22','--cidr',source_ip+'/32')
        call(region,'ec2','authorize-security-group-ingress','--group-id',sg,'--protocol','udp','--port','1024-65535','--cidr','0.0.0.0/0')
        result=json.loads(call(region,'ec2','run-instances','--image-id',image,'--instance-type','t3.small','--key-name',tag,'--subnet-id',subnets[0]['SubnetId'],'--security-group-ids',sg,'--associate-public-ip-address','--instance-initiated-shutdown-behavior','terminate','--block-device-mappings','[{"DeviceName":"/dev/sda1","Ebs":{"VolumeSize":16,"VolumeType":"gp3","DeleteOnTermination":true}}]','--user-data','file://'+str(data),'--tag-specifications','ResourceType=instance,Tags=[{Key=Name,Value='+tag+'},{Key=Purpose,Value=disposable-browser-test}]'))
        node['instance']=result['Instances'][0]['InstanceId']; save()
    for node in nodes:
        run([aws,'--profile',profile,'--region',node['region'],'ec2','wait','instance-running','--instance-ids',node['instance']],timeout=180)
        result=json.loads(call(node['region'],'ec2','describe-instances','--instance-ids',node['instance']))
        node['public_ip']=result['Reservations'][0]['Instances'][0]['PublicIpAddress']; save()
    print('NODES_CREATED state='+str(state),flush=True)
    deadline=time.monotonic()+100*60
    while not stopping and time.monotonic()<deadline: time.sleep(2)
finally:
    print('CLEANUP_STARTED',flush=True)
    cleanup_ok=True
    for n in nodes:
        if n.get('instance'):
            try: call(n['region'],'ec2','terminate-instances','--instance-ids',n['instance'])
            except Exception: cleanup_ok=False; print('WARNING: node termination requires manual verification',flush=True)
    for n in nodes:
        if n.get('instance'):
            try: run([aws,'--profile',profile,'--region',n['region'],'ec2','wait','instance-terminated','--instance-ids',n['instance']],timeout=180)
            except Exception: cleanup_ok=False; print('WARNING: termination wait failed; verify node',flush=True)
        if n.get('sg'):
            for attempt in range(6):
                try: call(n['region'],'ec2','delete-security-group','--group-id',n['sg']); break
                except Exception:
                    if attempt==5: cleanup_ok=False; print('WARNING: security group requires manual deletion',flush=True)
                    else: time.sleep(5)
        try: call(n['region'],'ec2','delete-key-pair','--key-name',n['key_name'])
        except Exception: cleanup_ok=False; print('WARNING: key pair requires manual deletion',flush=True)
    if cleanup_ok:
        for item in (key, pathlib.Path(str(key)+'.pub'), root/'known_hosts', data): item.unlink(missing_ok=True)
    print('CLEANUP_FINISHED private_state='+str(state),flush=True)
