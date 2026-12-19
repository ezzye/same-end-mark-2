#!/bin/bash
# Prepare by default; --deploy requires an explicitly selected private artifact bucket.
set -euo pipefail
cd "$(dirname "$0")/.."
mode="${1:---prepare}"
# Validate before building or making any cloud changes.
if [[ -n "${ADDITIONAL_FRONTEND_ORIGINS+x}" ]]; then
  node --input-type=module -e "import {parseFrontendOrigins} from './infra/frontend-origins.mjs'; parseFrontendOrigins(process.env.ADDITIONAL_FRONTEND_ORIGINS);"
fi
work="$(mktemp -d "${TMPDIR:-/tmp}/semk2-package.XXXXXX")"
trap 'rm -rf "$work"' EXIT
npm run build >/dev/null
./node_modules/.bin/esbuild infra/aws-control.mjs --bundle --platform=node --format=esm --target=node22 --external:@aws-sdk/client-dynamodb --external:@aws-sdk/client-lambda --external:@aws-sdk/client-apigatewaymanagementapi --external:@aws-sdk/client-secrets-manager --banner:js="import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" --metafile="$work/control-meta.json" --outfile="$work/aws-control.mjs" >/dev/null
./node_modules/.bin/esbuild infra/web-source-aws.mjs --bundle --platform=node --format=esm --target=node22 --external:@aws-sdk/client-dynamodb --external:@aws-sdk/client-secrets-manager --banner:js="import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" --outfile="$work/web-source-aws.mjs" >/dev/null
./node_modules/.bin/esbuild infra/ai-commentary.mjs --bundle --platform=node --format=esm --target=node22 --external:@aws-sdk/* --banner:js="import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" --metafile="$work/commentary-meta.json" --outfile="$work/ai-commentary.mjs" >/dev/null
./node_modules/.bin/esbuild infra/football-collection.mjs --bundle --platform=node --format=esm --target=node22 --external:@aws-sdk/* --banner:js="import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" --metafile="$work/football-meta.json" --outfile="$work/football-collection.mjs" >/dev/null
cp index.html "$work/index.html"
cp dist/app.js "$work/app.js"
cp assets/favicon.ico "$work/favicon.ico"
# Every model part stays below the bounded Function URL response size. The
# application serves public model/code assets; room audio never enters this ZIP.
node --input-type=module - "$work" <<'JS'
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {dirname} from 'node:path';
import {ASR_HTTP_ASSETS} from './asr-assets.mjs';
import {COORDINATOR_ASSETS as PAGE_ASSETS} from './photo-assets.mjs';
import {readRenditionAssets,readPreviousRenditionAsset} from './scripts/read-rendition-assets.mjs';
const output=process.argv[2];await mkdir(output+'/asr',{recursive:true});await mkdir(output+'/fonts',{recursive:true});await mkdir(output+'/photos',{recursive:true});
const rendition=await readRenditionAssets(new URL('./dist/',import.meta.url));
await mkdir(output+'/rendition',{recursive:true});await writeFile(output+rendition.asset.path,rendition.bytes);await writeFile(output+'/rendition/manifest.json',rendition.manifestBytes);
const previous=await readPreviousRenditionAsset(new URL('./assets/',import.meta.url),{compressed:true});
if(previous.asset.path!==rendition.asset.path)await writeFile(output+previous.asset.path,previous.bytes);
for(const [path,asset] of Object.entries(PAGE_ASSETS)){
 const bytes=await readFile('dist'+path);
 if(bytes.length!==asset.bytes||createHash('sha256').update(bytes).digest('hex')!==asset.sha256)throw Error('Changed page asset: '+path);
 await mkdir(dirname(output+path),{recursive:true});
 await writeFile(output+path,bytes);
}
for(const [path,asset] of Object.entries(ASR_HTTP_ASSETS)){
 const bytes=await readFile('dist'+path);
 if(bytes.length>4*1024*1024||asset.bytes!==undefined&&bytes.length!==asset.bytes||asset.sha256&&createHash('sha256').update(bytes).digest('hex')!==asset.sha256)throw Error('Incomplete or changed local transcription asset: '+path);
 await writeFile(output+path,bytes);
}
JS
# Guard the real deployment bundle: these modules and their relative dependencies
# must be included in the bundle, not resolved from the developer's checkout.
node --input-type=module - "$work/control-meta.json" "$work/commentary-meta.json" <<'JS'
import {readFile} from 'node:fs/promises';
const meta=JSON.parse(await readFile(process.argv[3],'utf8'));
for(const required of ['clip-caption-evidence.mjs','editor-caption-policy.mjs','background-card.mjs','background-lookup.mjs','hot-take.mjs','report-writer.mjs','report-contract.mjs','infra/programme-transcription.mjs']){
 if(!Object.hasOwn(meta.inputs,required))throw Error(`Missing commentary bundle input: ${required}`);
}
const control=JSON.parse(await readFile(process.argv[2],'utf8'));
if(!Object.keys(control.inputs).some(input=>input.startsWith('node_modules/@aws-sdk/client-sesv2/'))){
 throw Error('Missing pinned SESv2 client in the control bundle');
}
for(const [file,entry] of [...Object.entries(meta.outputs),...Object.entries(control.outputs)])for(const dependency of entry.imports||[]){
 if(dependency.external && (dependency.path.startsWith('.')||dependency.path.startsWith('/')))throw Error(`External local dependency in ${file}: ${dependency.path}`);
 if(dependency.external && dependency.path==='@aws-sdk/client-sesv2')throw Error('SESv2 client resolved outside the control bundle');
}
JS
(cd "$work" && zip -qr control.zip aws-control.mjs web-source-aws.mjs ai-commentary.mjs football-collection.mjs index.html app.js favicon.ico asr fonts photos rendition app.webmanifest icons notify)
# Load the actual ZIP member in a fresh directory outside the checkout. No
# provider call or network access is made by this import-only smoke check.
mkdir "$work/extracted-smoke"
unzip -q "$work/control.zip" aws-control.mjs web-source-aws.mjs ai-commentary.mjs football-collection.mjs -d "$work/extracted-smoke"
node --input-type=module - "$work/extracted-smoke/aws-control.mjs" "$work/extracted-smoke/web-source-aws.mjs" "$work/extracted-smoke/ai-commentary.mjs" "$work/extracted-smoke/football-collection.mjs" <<'JS'
import {pathToFileURL} from 'node:url';
for(const path of process.argv.slice(2)){
 const gateway=await import(pathToFileURL(path).href);
 if(typeof gateway.handler!=='function')throw Error('Packaged gateway handler is not exported');
}
JS
if [[ "$mode" == "--prepare" ]]; then
  out="${2:-$PWD/infra/aws-control-package.zip}"
  cp "$work/control.zip" "$out"
  echo "Prepared $out. No AWS resources were changed."
  exit 0
fi
if [[ "$mode" != "--deploy" || "$#" != 5 ]]; then
  echo "Usage: $0 --prepare [package.zip] | --deploy REGION STACK PRIVATE_BUCKET SECRET_FILE" >&2; exit 2
fi
region="$2"; stack="$3"; bucket="$4"; secretfile="$5"
[[ -f "$secretfile" ]] || { echo 'A private secret file is required.' >&2; exit 2; }
block="$(aws s3api get-public-access-block --bucket "$bucket" --region "$region" --query 'PublicAccessBlockConfiguration.[BlockPublicAcls,IgnorePublicAcls,BlockPublicPolicy,RestrictPublicBuckets]' --output text)"
[[ "$block" == $'True\tTrue\tTrue\tTrue' ]] || { echo 'The artifact bucket must block all public access.' >&2; exit 2; }
key="semk2-control/$(openssl rand -hex 16).zip"
aws s3api put-object --region "$region" --bucket "$bucket" --key "$key" --body "$work/control.zip" --server-side-encryption AES256 >/dev/null
# Secret is passed through a mode-600 temporary file, not CLI arguments or command output.
aws cloudformation describe-stacks --region "$region" --stack-name "$stack" --output json > "$work/existing.json"
chmod 600 "$work/existing.json"
python3 - "$bucket" "$key" "$secretfile" "$work/params.json" "$work/existing.json" <<'PY'
import json,sys,os
bucket,key,secretfile,out,existing=sys.argv[1:]
secret=open(secretfile).read().strip()
assert len(secret)>=43 and all(c.isalnum() or c in '_-' for c in secret), 'Invalid host access key'
stack=json.load(open(existing))['Stacks'][0]; previous={p['ParameterKey'] for p in stack['Parameters']}; outputs={v['OutputKey']:v['OutputValue'] for v in stack['Outputs']}; origin=outputs['FrontendUrl'].rstrip('/'); params=[{'ParameterKey':'ArtifactBucket','ParameterValue':bucket},{'ParameterKey':'ArtifactKey','ParameterValue':key},{'ParameterKey':'CreateSecret','ParameterValue':secret},{'ParameterKey':'AiFrontendOrigin','ParameterValue':origin}]
additional=os.environ.get('ADDITIONAL_FRONTEND_ORIGINS')
if additional is not None:
 origins=json.loads(additional)
 from urllib.parse import urlsplit
 assert isinstance(origins,list) and len(origins)<=8 and all(isinstance(v,str) and len(v)<=253 and urlsplit(v).scheme=='https' and urlsplit(v).netloc and not urlsplit(v).username and not urlsplit(v).password and not urlsplit(v).path and not urlsplit(v).query and not urlsplit(v).fragment and '*' not in v for v in origins), 'Invalid additional frontend origins'
 params.append({'ParameterKey':'AdditionalFrontendOrigins','ParameterValue':json.dumps(origins,separators=(',',':'))})
elif 'AdditionalFrontendOrigins' in previous: params.append({'ParameterKey':'AdditionalFrontendOrigins','UsePreviousValue':True})
# Preserve launch settings unless explicitly supplied. The identity secret is
# read into the mode-600 CloudFormation parameter file, never an argument.
public_creation=os.environ.get('PUBLIC_CREATION_ENABLED')
if public_creation is not None:
 assert public_creation in ('true','false'), 'Invalid public creation setting'
 params.append({'ParameterKey':'PublicCreationEnabled','ParameterValue':public_creation})
elif 'PublicCreationEnabled' in previous:
 params.append({'ParameterKey':'PublicCreationEnabled','UsePreviousValue':True})
identity_file=os.environ.get('PUBLIC_IDENTITY_SECRET_FILE')
if identity_file:
 identity=open(identity_file).read().strip()
 assert 43<=len(identity)<=128 and all(c.isascii() and (c.isalnum() or c in '_-') for c in identity) and identity!=secret, 'Invalid public identity secret'
 params.append({'ParameterKey':'PublicIdentitySecret','ParameterValue':identity})
elif 'PublicIdentitySecret' in previous: params.append({'ParameterKey':'PublicIdentitySecret','UsePreviousValue':True})
elif os.environ.get('PUBLIC_CREATION_ENABLED')=='true': raise ValueError('A public identity secret file is required')
# Reports and the site owner's switch (ADR-124). The owner's key is read from a private file; the addresses from the environment.
owner_file=os.environ.get('SITE_OWNER_KEY_FILE')
if owner_file:
 import stat
 with os.fdopen(os.open(owner_file,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)) as f:
  info=os.fstat(f.fileno())
  assert stat.S_ISREG(info.st_mode) and info.st_uid==os.getuid() and stat.S_IMODE(info.st_mode)==0o600, 'A mode-600 site owner key file is required'
  owner_key=f.read(132).strip()
 assert 43<=len(owner_key)<=128 and all(c.isascii() and (c.isalnum() or c in '_-') for c in owner_key) and owner_key!=secret, 'Invalid site owner key'
 params.append({'ParameterKey':'SiteOwnerKey','ParameterValue':owner_key})
elif 'SiteOwnerKey' in previous: params.append({'ParameterKey':'SiteOwnerKey','UsePreviousValue':True})
for env_name,key in (('SITE_CONTACT','SiteContact'),('REPORT_EMAIL_TO','ReportEmailTo'),('REPORT_EMAIL_FROM','ReportEmailFrom'),
  ('SITE_COMPANY_NUMBER','SiteCompanyNumber'),('SITE_COMPANY_PLACE','SiteCompanyPlace'),('SITE_COMPANY_OFFICE','SiteCompanyOffice')):
 value=os.environ.get(env_name)
 if value is not None:
  if env_name.startswith('REPORT_EMAIL_'):
   assert value in ('','blackyt@streamit2.me'), 'Report email must use the approved mailbox'
  assert value=='' or env_name.startswith('SITE_COMPANY_') or ('@' in value and ' ' not in value and len(value)<=254), 'Invalid '+env_name
  params.append({'ParameterKey':key,'ParameterValue':value})
 elif key in previous: params.append({'ParameterKey':key,'UsePreviousValue':True})
# Notifications (ADR-123): the signing secret is read from a private file and its contact from the environment.
push_file=os.environ.get('PUSH_VAPID_PRIVATE_KEY_FILE')
if push_file:
 push_key=open(push_file).read().strip();push_contact=os.environ.get('PUSH_CONTACT','')
 assert len(push_key)==43 and all(c.isascii() and (c.isalnum() or c in '_-') for c in push_key), 'Invalid notification signing key'
 assert push_contact.startswith(('mailto:','https://')) and ' ' not in push_contact, 'Set PUSH_CONTACT to a mailto: or https: contact'
 params.append({'ParameterKey':'PushVapidPrivateKey','ParameterValue':push_key})
 params.append({'ParameterKey':'PushContact','ParameterValue':push_contact})
else:
 for key in ('PushVapidPrivateKey','PushContact'):
  if key in previous: params.append({'ParameterKey':key,'UsePreviousValue':True})
turn_arn=os.environ.get('PILOT_TURN_CHANNEL_ARN')
if turn_arn is not None:
 import re
 assert not turn_arn or re.fullmatch(r'arn:[a-z0-9-]+:kinesisvideo:[a-z0-9-]+:[0-9]{12}:channel/[a-zA-Z0-9_.-]+/[0-9]+',turn_arn), 'Invalid TURN channel ARN'
 params.append({'ParameterKey':'PilotTurnChannelArn','ParameterValue':turn_arn})
elif 'PilotTurnChannelArn' in previous: params.append({'ParameterKey':'PilotTurnChannelArn','UsePreviousValue':True})
holder_lookup=os.environ.get('PILOT_HOLDER_LOOKUP')
if holder_lookup is not None:
 assert holder_lookup in ('0','1'), 'Invalid holder lookup setting'
 params.append({'ParameterKey':'HolderLookupEnabled','ParameterValue':holder_lookup})
elif 'HolderLookupEnabled' in previous: params.append({'ParameterKey':'HolderLookupEnabled','UsePreviousValue':True})
# No live provider or new account is enabled implicitly. An empty value removes a previous source.
for name,env in [('FootballCollection','PILOT_FOOTBALL_COLLECTION'),('FootballFeed','PILOT_FOOTBALL_FEED'),('FootballWorldKey','PILOT_FOOTBALL_WORLD_KEY'),
                 ('FootballScoreboard','PILOT_FOOTBALL_ESPN')]:
 value=os.environ.get(env)
 if value is not None: params.append({'ParameterKey':name,'ParameterValue':value})
 elif name in previous: params.append({'ParameterKey':name,'UsePreviousValue':True})
policy=os.environ.get('PILOT_DELIVERY_POLICY_JSON')
if policy is not None:
 assert len(policy)<=2048, 'Delivery policy exceeds size limit'
 params.append({'ParameterKey':'DeliveryPolicyJson','ParameterValue':policy})
elif 'DeliveryPolicyJson' in previous: params.append({'ParameterKey':'DeliveryPolicyJson','UsePreviousValue':True})
audio_policy=os.environ.get('PILOT_AUDIO_DELIVERY_POLICY_JSON')
if audio_policy is not None:
 if len(audio_policy)>2048: raise SystemExit('Audio delivery policy exceeds the configuration limit')
 params.append({'ParameterKey':'AudioDeliveryPolicyJson','ParameterValue':audio_policy})
elif 'AudioDeliveryPolicyJson' in previous: params.append({'ParameterKey':'AudioDeliveryPolicyJson','UsePreviousValue':True})
if 'IceServers' in previous: params.append({'ParameterKey':'IceServers','UsePreviousValue':True})
provider=os.environ.get('DEEPSEEK_API_KEY','')
if provider: params.append({'ParameterKey':'DeepseekKey','ParameterValue':provider})
elif 'DeepseekKey' in previous: params.append({'ParameterKey':'DeepseekKey','UsePreviousValue':True})
else: params.append({'ParameterKey':'DeepseekKey','ParameterValue':''})
# Preserve explicit grant configuration; never manufacture a fresh monthly allowance.
for name,env in [('OpenaiKey','OPENAI_API_KEY'),('OpenaiCreditGrantJson','OPENAI_CREDIT_GRANT_JSON'),('OpenaiFreeCreditsOnly','OPENAI_FREE_CREDITS_ONLY')]:
 value=os.environ.get(env)
 if value is not None: params.append({'ParameterKey':name,'ParameterValue':value})
 elif name in previous: params.append({'ParameterKey':name,'UsePreviousValue':True})
for name,env in [('ProgrammeTranscriptionMode','PROGRAMME_TRANSCRIPTION_MODE'),('ProgrammeTranscriptionModel','PROGRAMME_TRANSCRIPTION_MODEL'),('ProgrammeTranscriptionRoomMinutes','PROGRAMME_TRANSCRIPTION_ROOM_MINUTES')]:
 value=os.environ.get(env)
 if value is not None: params.append({'ParameterKey':name,'ParameterValue':value})
 elif name in previous: params.append({'ParameterKey':name,'UsePreviousValue':True})
# Only identifiers enter CloudFormation. The two Lambdas read the zone password directly.
for name,env in [('WebSourceSecretArn','WEB_SOURCE_SECRET_ARN'),('WebSourceBucket','WEB_SOURCE_BUCKET'),
                 ('WebSourcePullBase','WEB_SOURCE_PULL_BASE'),('WebSourceEnabled','WEB_SOURCE_ENABLED')]:
 value=os.environ.get(env)
 if value is not None: params.append({'ParameterKey':name,'ParameterValue':value})
 elif name in previous: params.append({'ParameterKey':name,'UsePreviousValue':True})
for name in ['MediaLadderEnabled','MediaLadderRegion','MediaLadderBucket','MediaLadderQueueUrl','MediaLadderResultTable','MediaLadderStateTable','MediaLadderPolicyArn']:
 if name in previous: params.append({'ParameterKey':name,'UsePreviousValue':True})
fd=os.open(out,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
with os.fdopen(fd,'w') as f: json.dump(params,f)
PY
chmod 600 "$work/params.json"
args=(--region "$region" --stack-name "$stack" --template-body "file://$PWD/infra/aws-control-template.json" --parameters "file://$work/params.json" --capabilities CAPABILITY_IAM)
if aws cloudformation describe-stacks --region "$region" --stack-name "$stack" >/dev/null 2>&1; then
  aws cloudformation update-stack "${args[@]}" >/dev/null
  aws cloudformation wait stack-update-complete --region "$region" --stack-name "$stack"
else
  aws cloudformation create-stack "${args[@]}" >/dev/null
  aws cloudformation wait stack-create-complete --region "$region" --stack-name "$stack"
fi
aws cloudformation describe-stacks --region "$region" --stack-name "$stack" --query 'Stacks[0].Outputs' --output json
