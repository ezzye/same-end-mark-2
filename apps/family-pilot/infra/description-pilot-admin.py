#!/usr/bin/env python3
"""Register a private pilot room from a mode-0600 JSON response; never print room IDs.
Requires operator AWS credentials. `disable` immediately removes the gate.
"""
import boto3,json,os,sys,time,stat
region='eu-west-1'; stack='same-end-mark2-family-pilot-20261031'
cf=boto3.client('cloudformation',region_name=region); db=boto3.client('dynamodb',region_name=region)
tables=[r['PhysicalResourceId'] for r in cf.describe_stack_resources(StackName=stack)['StackResources'] if r['ResourceType']=='AWS::DynamoDB::Table']
if len(tables)!=1: raise SystemExit('Expected one coordinator table')
table=tables[0]; k={'pk':{'S':'DESCRIPTION-PILOT'}}
if sys.argv[1:] == ['disable']:
 db.delete_item(TableName=table,Key=k);print('Pilot gate disabled');raise SystemExit
if len(sys.argv)!=3 or sys.argv[1]!='register':raise SystemExit('Usage: description-pilot-admin.py register PRIVATE_JSON | disable')
p=sys.argv[2]
if os.stat(p).st_mode & 0o077:raise SystemExit('Private room file must have mode 0600')
r=json.load(open(p)); room=r['roomId']; now=int(time.time()*1000)
if not isinstance(room,str) or room.split('-')[0] not in ('32','33','34'):raise SystemExit('Only isolated pilot slots accepted')
slot=room.split('-')[0]; actual=db.get_item(TableName=table,Key={'pk':{'S':'ROOM#'+slot}},ConsistentRead=True).get('Item')
if not actual:raise SystemExit('Room absent')
a=json.loads(actual['data']['S'])
if a.get('roomId')!=room or a.get('profile')!='semk2-room/1' or a.get('expiresAtMs',0)<=now:raise SystemExit('Room binding unavailable')
for _ in range(5):
 old=db.get_item(TableName=table,Key=k,ConsistentRead=True).get('Item'); data=json.loads(old['data']['S']) if old else {}; active=data.get('expiresAtMs',0)>now; rooms=data.get('rooms',[]) if active else []; deadline=data['expiresAtMs'] if active else now+2*3600000
 if room not in rooms:rooms.append(room)
 if len(rooms)>3:raise SystemExit('Pilot cohort full')
 version=int(old['version']['N']) if old else 0
 condition=('#v = :v' if old else 'attribute_not_exists(pk)'); kwargs={'ExpressionAttributeNames':{'#v':'version'},'ExpressionAttributeValues':{':v':{'N':str(version)}}} if old else {}
 try:
  db.put_item(TableName=table,Item={**k,'version':{'N':str(version+1)},'data':{'S':json.dumps({'rooms':rooms,'expiresAtMs':deadline},separators=(',',':'))},'ttl':{'N':str((deadline+999)//1000)}},ConditionExpression=condition,**kwargs)
  print(json.dumps({'registeredCount':len(rooms),'enabledUntilUtc':time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime(deadline/1000))}));break
 except db.exceptions.ConditionalCheckFailedException:continue
else:raise SystemExit('Concurrent registration; retry')
