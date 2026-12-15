// Only the scheduled Lambda writes this record. Signing stops if cleanup cannot be verified.
import {bunnyStorage, sweepWebSource, webSourceSettings} from './web-source.mjs';
import {checkBunnyPullOrigin, londonUploadOrigin} from './frontend-origins.mjs';

export const sweepKey = 'WEB_SOURCE#SWEEP';
const storageHost = 'uk.storage.bunnycdn.com';
const lifetimeSeconds = 180;
const maximumSweepAge = 90_000;

function zoneName(env) {
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(env.WEB_SOURCE_BUCKET ?? '')) {
    throw Error('Expected a Bunny storage zone name');
  }
  return env.WEB_SOURCE_BUCKET;
}

function secretReader(arn) {
  let client, cachedPassword, refreshAt = 0;
  return async () => {
    if (Date.now() < refreshAt) return cachedPassword;
    const {SecretsManagerClient, GetSecretValueCommand} = await import('@aws-sdk/client-secrets-manager');
    client ??= new SecretsManagerClient({});
    const {SecretString} = await client.send(new GetSecretValueCommand({SecretId: arn}));
    if (typeof SecretString !== 'string' || !SecretString || /\s/.test(SecretString)) {
      throw Error('Expected the storage zone password in Secrets Manager');
    }
    cachedPassword = SecretString;
    refreshAt = Date.now() + 300_000;
    return cachedPassword;
  };
}

export function awsWebSource({env = process.env, store, clock = Date.now, readPassword}) {
  if (!env.WEB_SOURCE_SECRET_ARN) return null;
  const bucket = zoneName(env), pullBase = checkBunnyPullOrigin(env.WEB_SOURCE_PULL_BASE);
  const password = readPassword ?? secretReader(env.WEB_SOURCE_SECRET_ARN);
  let sweepTime = 0, nextCheck = 0;
  return {
    prefix: 'live', pullBase, lifetimeSeconds, uploadOrigin: londonUploadOrigin, maxBytes: 2 * 1024 * 1024,
    async ready() {
      const now = clock();
      if (now >= nextCheck) {
        const sweep = (await store.get(sweepKey))?.data;
        sweepTime = sweep?.bucket === bucket ? sweep.at : 0;
        nextCheck = now + 5_000;
      }
      return Number.isSafeInteger(sweepTime) && sweepTime > 0 && sweepTime <= now && now - sweepTime < maximumSweepAge;
    },
    async sign(hash, bytes) {
      const settings = webSourceSettings({
        WEB_SOURCE_PULL_BASE: pullBase, WEB_SOURCE_S3_ENDPOINT: londonUploadOrigin,
        WEB_SOURCE_BUCKET: bucket, WEB_SOURCE_REGION: 'uk', WEB_SOURCE_ACCESS_KEY_ID: bucket,
        WEB_SOURCE_SECRET: await password()
      });
      return settings.sign(hash, bytes);
    }
  };
}

export async function runScheduledSweep({env, readPassword, createStore = bunnyStorage, saveSuccess, clock = Date.now}) {
  const bucket = zoneName(env);
  const storage = createStore({host: storageHost, zone: bucket, password: await readPassword(), prefix: 'live'});
  const started = clock();
  const result = await sweepWebSource({...storage, lifetimeSeconds, now: started});
  if (result.failed.length) throw Error('Bunny fragment cleanup incomplete');
  // Time the lease from the beginning of the listing. A slow or stalled sweep cannot grant extra time.
  await saveSuccess({bucket, at: started});
  return {seen: result.seen, old: result.old, removed: result.removed, oldestAgeSeconds: result.oldestAgeSeconds};
}

let cleaner;
async function productionCleaner() {
  const env = process.env;
  const {DynamoDBClient, PutItemCommand} = await import('@aws-sdk/client-dynamodb');
  const db = new DynamoDBClient({});
  const readPassword = secretReader(env.WEB_SOURCE_SECRET_ARN);
  const saveSuccess = data => db.send(new PutItemCommand({
    TableName: env.TABLE_NAME,
    Item: {pk: {S: sweepKey}, version: {N: '1'}, data: {S: JSON.stringify(data)},
      ttl: {N: String(Math.ceil((data.at + 600_000) / 1000))}}
  }));
  return () => runScheduledSweep({env, readPassword, saveSuccess});
}

export async function handler() {
  cleaner ??= productionCleaner();
  const result = await (await cleaner)();
  console.log(JSON.stringify({action: 'bunny-fragment-sweep', ...result}));
  return result;
}
