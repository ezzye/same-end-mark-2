import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {awsWebSource, runScheduledSweep, sweepKey} from '../infra/web-source-aws.mjs';
import {renderPagesIndex} from '../scripts/prepare-pages.mjs';

const bucket = 'sameend-test-london';
const pullBase = 'https://sameend-test-london.b-cdn.net';
const env = {WEB_SOURCE_BUCKET: bucket, WEB_SOURCE_SECRET_ARN: 'test-secret', WEB_SOURCE_PULL_BASE: pullBase};

test('a successful recent sweep of this zone is required for signing', async () => {
  let sweep, now = 1_000_000, reads = 0;
  const store = {get: async key => {
    assert.equal(key, sweepKey); reads++; return {data: sweep};
  }};
  assert.equal(awsWebSource({env:{}, store}), null);
  const source = awsWebSource({env, store, clock: () => now, readPassword: () => 'local-test-password'});
  assert.equal(await source.ready(), false);
  now += 5_000;
  sweep = {bucket: 'previous-zone', at: now};
  assert.equal(await source.ready(), false);
  now += 5_000;
  sweep = {bucket, at: now};
  assert.equal(await source.ready(), true);
  assert.equal(await source.ready(), true);
  assert.equal(reads, 3);
  now += 89_999;
  assert.equal(await source.ready(), true);
  now += 1;
  assert.equal(await source.ready(), false);
});

test('the AWS signer uses the configured London zone, bounded grant and hash-addressed path', async () => {
  const source = awsWebSource({env, store: {}, readPassword: async () => 'local-test-password'});
  const hash = 'aa'.repeat(32);
  const url = new URL(await source.sign(hash, 120000));
  assert.equal(url.origin, 'https://uk-s3.storage.bunnycdn.com');
  assert.equal(url.pathname, '/' + bucket + '/live/' + hash + '.m4s');
  assert.equal(url.searchParams.get('X-Amz-Expires'), '60');
  assert.ok(url.searchParams.get('X-Amz-Credential').endsWith('/uk/s3/aws4_request'));
  assert.ok(!url.href.includes('local-test-password'));
});

test('only fully successful sweeps renew the lease, including for an empty zone', async () => {
  const now = 1_000_000;
  const old = {key: 'ab'.repeat(32) + '.m4s', changedAtMs: now - 181_000};
  const fresh = {key: 'bc'.repeat(32) + '.m4s', changedAtMs: now - 90_000};
  const removed = [], successes = [];
  let items = [old, fresh], failDelete = false, failList = false;
  const result = () => runScheduledSweep({env, readPassword: async () => 'test-password',
    clock: () => now, saveSuccess: async x => successes.push(x), createStore: options => {
      assert.equal(options.prefix, 'live'); assert.equal(options.zone, bucket); assert.equal(options.host, 'uk.storage.bunnycdn.com');
      return {list: async () => { if (failList) throw Error('offline'); return items; },
        removeExpired: async batch => { if (failDelete) throw Error('offline'); removed.push(...batch.map(item => item.key)); return []; }};
    }});
  assert.deepEqual(await result(), {seen: 2, old: 1, removed: 1, oldestAgeSeconds: 181});
  assert.deepEqual(removed, [old.key]);
  assert.deepEqual(successes, [{bucket, at: now}]);
  failDelete = true;
  await assert.rejects(result);
  failList = true;
  await assert.rejects(result);
  assert.equal(successes.length, 1);
  failList = false; items = [];
  assert.deepEqual(await result(), {seen: 0, old: 0, removed: 0, oldestAgeSeconds: null});
  assert.equal(successes.length, 2);
});

test('Pages allows only the configured Bunny hosts and only in connect-src', async () => {
  const template = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const config = {template, controlOrigin:'https://control.example', aiOrigin:'https://ai.example',
    appPath: '/app-0123456789abcdef.js'};
  assert.doesNotMatch(renderPagesIndex(config), /b-cdn\.net|s3\.storage\.bunnycdn\.com/);
  const html = renderPagesIndex({...config, webSourcePullBase: pullBase});
  const policy = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  const allowed = policy.split(';').filter(x => /b-cdn\.net|storage\.bunnycdn\.com/.test(x));
  assert.equal(allowed.length, 1);
  assert.match(allowed[0], /^ connect-src /);
  assert.ok(allowed[0].includes(pullBase + ' https://uk-s3.storage.bunnycdn.com'));
  for (const invalid of ['https://*.b-cdn.net','https://user@zone.b-cdn.net','https://zone.b-cdn.net/other',
    'https://zone.b-cdn.net.evil.example', 'http://zone.b-cdn.net']) {
    assert.throws(() => renderPagesIndex({...config, webSourcePullBase: invalid}));
  }
});

test('the installed cleanup schedule stays on during drain and has scoped permissions', async () => {
  const template = JSON.parse(await readFile(new URL('../infra/aws-control-template.json', import.meta.url)));
  const {Resources: r, Parameters: p} = template;
  assert.equal(p.WebSourceEnabled.Default, 'auto');
  assert.equal(p.WebSourceSecretArn.Default, '');
  for (const name of ['WebSourceSweepSchedule','WebSourceSweepPermission','WebSourceSweep','WebSourceSweepRole']) {
    assert.equal(r[name].Condition, 'HasWebSourceStorage');
  }
  assert.equal(r.WebSourceSweepSchedule.Properties.ScheduleExpression,'rate(1 minute)');
  assert.equal(r.WebSourceSweep.Properties.Handler,'web-source-aws.handler');
  const statement = r.WebSourceSweepRole.Properties.Policies[0].PolicyDocument.Statement;
  assert.deepEqual(statement.find(x => x.Action === 'secretsmanager:GetSecretValue').Resource, {Ref:'WebSourceSecretArn'});
  assert.deepEqual(statement.find(x => x.Action === 'dynamodb:PutItem').Condition['ForAllValues:StringEquals']['dynamodb:LeadingKeys'], [sweepKey]);
  assert.equal(r.Function.Properties.Environment.Variables.WEB_SOURCE_SECRET_ARN['Fn::If'][0], 'WebSourcePublishing');
});


// Exercise the condition expressions in the template against both new and existing stack settings.
test('a provisioned zone is offered by default and an explicit off keeps the cleaner running', async () => {
  const {Conditions, Parameters, Rules} = JSON.parse(await readFile(new URL('../infra/aws-control-template.json', import.meta.url)));
  const defaults = Object.fromEntries(Object.entries(Parameters).map(([name, param]) => [name, param.Default]));
  assert.deepEqual(new Set(Parameters.WebSourceEnabled.AllowedValues), new Set(['auto', 'true', 'false']));
  const storage = {WebSourceBucket: bucket, WebSourceSecretArn: env.WEB_SOURCE_SECRET_ARN};
  const complete = {...storage, WebSourcePullBase: pullBase};
  const scenarios = [
    ['unconfigured', {}, true, false, false],
    ['provisioned', complete, true, true, true],
    ['legacy or rollback off', {...complete, WebSourceEnabled: 'false'}, true, true, false],
    ['explicit on', {...complete, WebSourceEnabled: 'true'}, true, true, true],
    ['drain only', storage, true, true, false],
    ['forced on without pull origin', {...storage, WebSourceEnabled: 'true'}, false],
    ['forced on without storage', {WebSourceEnabled: 'true', WebSourcePullBase: pullBase}, false],
    ['zone without credential', {WebSourceBucket: bucket, WebSourcePullBase: pullBase}, false],
    ['credential without zone', {WebSourceSecretArn: env.WEB_SOURCE_SECRET_ARN}, false],
  ];
  for (const [label, overrides, valid, cleans, publishes] of scenarios) {
    const params = {...defaults, ...overrides};
    function resolve(value) {
      if (typeof value === 'string') return value;
      const [[operation, args]] = Object.entries(value);
      switch (operation) {
        case 'Ref': return params[args];
        case 'Condition': return resolve(Conditions[args]);
        case 'Fn::Equals': return resolve(args[0]) === resolve(args[1]);
        case 'Fn::Not': return !resolve(args[0]);
        case 'Fn::And': return args.every(resolve);
        case 'Fn::Or': return args.some(resolve);
        default: throw Error('Unexpected CloudFormation condition ' + operation);
      }
    }
    assert.equal(Rules.WebSourceConfiguration.Assertions.every(rule => resolve(rule.Assert)), valid, label);
    if (valid) {
      assert.equal(resolve(Conditions.HasWebSourceStorage), cleans, label);
      assert.equal(resolve(Conditions.WebSourcePublishing), publishes, label);
    }
  }
});
