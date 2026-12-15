// The coordinator signs short-lived browser uploads. Programme bytes travel directly between the browser and Bunny.
import { createHash, createHmac } from 'node:crypto';
import { DeleteObjectCommand, DeleteObjectsCommand, ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';

export const WEB_SOURCE_PATH = '/api/web-source';
export const WEB_SOURCE_REQUEST_BYTES = 1024;
export const WEB_SOURCE_CONTENT_TYPE = 'application/octet-stream';
const HASH = /^[0-9a-f]{64}$/;
const FRAGMENT = /^[0-9a-f]{64}\.m4s$/;
const PREFIX = /^[a-z0-9-]{1,32}$/;
const ZONE = /^[a-z0-9][a-z0-9-]{0,62}$/;
const ORIGIN = /^https:\/\/[a-z0-9][a-z0-9.-]*$/i;
const ROOM = /^[A-Za-z0-9_-]{16,64}$/;
const TOKEN = /^[A-Za-z0-9_-]{16,128}$/;
const MAX_BYTES = 2 * 1024 * 1024;
const SIGNED_HEADERS = 'content-length;content-type;host;x-amz-checksum-sha256';
const sha = value => createHash('sha256').update(value).digest('hex');
const hmac = (key, value) => createHmac('sha256', key).update(value).digest();
const checksum = hash => Buffer.from(hash, 'hex').toString('base64');

export const webSourceKey = (prefix, hash) => `${prefix}/${hash}.m4s`;

function checkLifetime(seconds) {
  if (!Number.isInteger(seconds) || seconds < 30 || seconds > 180) {
    throw Error('Web source lifetime must be 30 to 180 seconds');
  }
}

// Path-style SigV4 as used by the London browser test. A grant can be retried until expiry,
// but only for the same object, byte length, content type and SHA-256 checksum.
export function presignPut({ endpoint, bucket, region, accessKeyId, secretAccessKey, prefix, sha256, bytes, now = Date.now() }) {
  if (!ORIGIN.test(endpoint) || !ZONE.test(bucket) || !PREFIX.test(prefix) || !HASH.test(sha256) ||
      !Number.isSafeInteger(bytes) || bytes < 1 || bytes > MAX_BYTES) throw Error('Invalid web source upload');
  const host = new URL(endpoint).host;
  const stamp = new Date(now).toISOString().replace(/[-:]|\.\d{3}/g, '');
  const day = stamp.slice(0, 8);
  const scope = `${day}/${region}/s3/aws4_request`;
  const path = `/${bucket}/${webSourceKey(prefix, sha256)}`;
  const query = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', `${accessKeyId}/${scope}`],
    ['X-Amz-Date', stamp],
    ['X-Amz-Expires', '60'],
    ['X-Amz-SignedHeaders', SIGNED_HEADERS],
  ].map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join('&');
  const canonical = ['PUT', path, query, `content-length:${bytes}`, `content-type:${WEB_SOURCE_CONTENT_TYPE}`,
    `host:${host}`, `x-amz-checksum-sha256:${checksum(sha256)}`, '', SIGNED_HEADERS, 'UNSIGNED-PAYLOAD'].join('\n');
  const message = ['AWS4-HMAC-SHA256', stamp, scope, sha(canonical)].join('\n');
  const key = hmac(hmac(hmac(hmac('AWS4' + secretAccessKey, day), region), 's3'), 'aws4_request');
  return `${endpoint}${path}?${query}&X-Amz-Signature=${hmac(key, message).toString('hex')}`;
}

export function webSourceSettings(env = process.env) {
  const pullBase = env.WEB_SOURCE_PULL_BASE, endpoint = env.WEB_SOURCE_S3_ENDPOINT;
  const bucket = env.WEB_SOURCE_BUCKET, accessKeyId = env.WEB_SOURCE_ACCESS_KEY_ID, secretAccessKey = env.WEB_SOURCE_SECRET;
  if (!pullBase || !endpoint || !bucket || !accessKeyId || !secretAccessKey) return null;
  if (!ORIGIN.test(pullBase) || !ORIGIN.test(endpoint)) throw Error('Web source origins must be HTTPS hosts with no path');
  const region = env.WEB_SOURCE_REGION, prefix = env.WEB_SOURCE_PREFIX || 'live';
  if (!ZONE.test(bucket) || !PREFIX.test(prefix) || typeof region !== 'string' || !/^[a-z0-9-]{1,32}$/.test(region)) {
    throw Error('Invalid web source bucket, region or prefix');
  }
  const lifetimeSeconds = Number(env.WEB_SOURCE_LIFETIME_SECONDS || 180);
  checkLifetime(lifetimeSeconds);
  const maxBytes = Number(env.WEB_SOURCE_MAX_BYTES || MAX_BYTES);
  if (!Number.isInteger(maxBytes) || maxBytes < 1024 || maxBytes > MAX_BYTES) throw Error('Invalid web source byte limit');
  return {
    pullBase, uploadOrigin: endpoint, prefix, lifetimeSeconds, maxBytes,
    sign: (sha256, bytes, now) => presignPut({ endpoint, bucket, region, accessKeyId, secretAccessKey, prefix, sha256, bytes, now }),
  };
}

export const webSourceOrigins = settings => settings
  ? [...new Set([settings.pullBase, settings.uploadOrigin].filter(Boolean))].join(' ') : '';
export const publicWebSource = settings => settings
  ? { webSource: { pullBase: settings.pullBase, prefix: settings.prefix, lifetimeSeconds: settings.lifetimeSeconds } } : {};

export function makeWebSourceHandler(authorised, settings) {
  return async body => {
    if (!settings) return { status: 404, data: { error: 'Web source is not set up' } };
    const { roomId, hostToken, sha256, bytes } = body ?? {};
    if (typeof roomId !== 'string' || !ROOM.test(roomId) || typeof hostToken !== 'string' || !TOKEN.test(hostToken) ||
        typeof sha256 !== 'string' || !HASH.test(sha256) || !Number.isSafeInteger(bytes) || bytes < 1) {
      return { status: 400, data: { error: 'Invalid request' } };
    }
    if (bytes > settings.maxBytes) return { status: 413, data: { error: 'Fragment too large' } };
    if (!await authorised(roomId, hostToken)) return { status: 403, data: { error: 'Not the host of an open room' } };
    try {
      if (!settings.ready || await settings.ready()) {
        const url = await settings.sign(sha256, bytes);
        return { status: 200, data: { url, contentType: WEB_SOURCE_CONTENT_TYPE, checksumSha256: checksum(sha256) } };
      }
    } catch {
      // Underlying errors may contain endpoint or credential details.
    }
    return { status: 503, data: { error: 'Web source unavailable' } };
  };
}

function utcMilliseconds(value) {
  if (value instanceof Date) return value.getTime();
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)?$/i.test(value)) return NaN;
  return Date.parse(/Z$|[+-]\d\d:\d\d$/i.test(value) ? value : value + 'Z');
}

// The S3 API supports continuation tokens and LastModifiedTime-conditional batch deletion.
// A fresh upload of the same init fragment between listing and deletion must survive the old sweep.
export function bunnyStorage({ host, zone, password, prefix, client }) {
  const region = host === 'storage.bunnycdn.com' ? 'de' : /^([a-z]{2,3})\.storage\.bunnycdn\.com$/.exec(host)?.[1];
  if (!region || typeof zone !== 'string' || !ZONE.test(zone) || typeof prefix !== 'string' || !PREFIX.test(prefix) || !password) throw Error('Invalid Bunny storage configuration');
  const s3 = client ?? new S3Client({
    region, endpoint: `https://${region}-s3.storage.bunnycdn.com`, forcePathStyle: true,
    credentials: { accessKeyId: zone, secretAccessKey: password }, maxAttempts: 2,
  });
  const folder = prefix + '/';
  function keyPath(key) {
    if (typeof key !== 'string' || !FRAGMENT.test(key)) throw Error('Refusing to delete an unexpected name');
    return folder + key;
  }
  return {
    async list() {
      const items = [], tokens = new Set();
      let token;
      do {
        const page = await s3.send(new ListObjectsV2Command({
          Bucket: zone, Prefix: folder, Delimiter: '/', MaxKeys: 1000, ContinuationToken: token,
        }));
        if (typeof page.IsTruncated !== 'boolean') throw Error('Invalid Bunny listing');
        for (const item of page.Contents ?? []) {
          if (typeof item.Key !== 'string' || !item.Key.startsWith(folder)) continue;
          const key = item.Key.slice(folder.length);
          if (FRAGMENT.test(key)) items.push({ key, changedAtMs: utcMilliseconds(item.LastModified) });
        }
        if (!page.IsTruncated) break;
        token = page.NextContinuationToken;
        if (!token || tokens.has(token)) throw Error('Incomplete Bunny listing');
        tokens.add(token);
      } while (token);
      return items;
    },
    // Used by the operator's synthetic-object probe. The periodic sweep always deletes conditionally.
    async remove(key) {
      await s3.send(new DeleteObjectCommand({ Bucket: zone, Key: keyPath(key) }));
    },
    async removeExpired(items) {
      const objects = items.map(({ key, changedAtMs }) => ({ Key: keyPath(key), LastModifiedTime: new Date(changedAtMs) }));
      const reply = await s3.send(new DeleteObjectsCommand({
        Bucket: zone, ChecksumAlgorithm: 'SHA256', Delete: { Objects: objects, Quiet: false },
      }));
      const deleted = new Set((reply.Deleted ?? []).map(item => item.Key));
      for (const error of reply.Errors ?? []) deleted.delete(error.Key);
      return items.filter(item => !deleted.has(keyPath(item.key))).map(item => item.key);
    },
  };
}

export async function sweepWebSource({ list, removeExpired, lifetimeSeconds, now = Date.now() }) {
  checkLifetime(lifetimeSeconds);
  const items = await list(), old = [], failed = [];
  let oldestAgeSeconds = null;
  for (const item of items) {
    if (!Number.isFinite(item.changedAtMs) || item.changedAtMs > now + 60_000) {
      failed.push(item.key);
      continue;
    }
    const ageMs = Math.max(0, now - item.changedAtMs);
    oldestAgeSeconds = Math.max(oldestAgeSeconds ?? 0, Math.floor(ageMs / 1000));
    if (ageMs > lifetimeSeconds * 1000) old.push(item);
  }
  let removed = 0;
  for (let index = 0; index < old.length; index += 1000) {
    const batch = old.slice(index, index + 1000);
    try {
      const failures = await removeExpired(batch);
      failed.push(...failures);
      removed += batch.length - failures.length;
    } catch {
      failed.push(...batch.map(item => item.key));
    }
  }
  return { seen: items.length, old: old.length, removed, failed, oldestAgeSeconds };
}
