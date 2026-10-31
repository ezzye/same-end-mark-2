"""Retry cleanup of this pilot's isolated Device Farm project; never touches other projects."""
import boto3,time
c=boto3.client('devicefarm',region_name='us-west-2')
for _ in range(120):
    ps=[p for p in c.list_projects()['projects'] if p['name']=='semk2-iphone20261031-retry']
    if not ps:
        print('Temporary iPhone project absent',flush=True);break
    for p in ps:
        for s in c.list_remote_access_sessions(arn=p['arn'])['remoteAccessSessions']:
            if s['status'] in ('PENDING','PENDING_CONCURRENCY','PENDING_DEVICE','PROCESSING','SCHEDULING','PREPARING','RUNNING'):
                try:c.stop_remote_access_session(arn=s['arn'])
                except Exception:pass
            if s['status'] in ('COMPLETED','ERRORED','STOPPED'):
                details=c.get_remote_access_session(arn=s['arn'])['remoteAccessSession'];print('Final reported device minutes:',details.get('deviceMinutes',{}).get('total'),flush=True)
                try:c.delete_remote_access_session(arn=s['arn'])
                except Exception:pass
        try:c.delete_project(arn=p['arn'])
        except Exception:pass
    time.sleep(15)
else: print('Temporary iPhone project still exists after cleanup retries',flush=True)
