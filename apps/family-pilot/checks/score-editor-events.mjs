// Offline operator check. Observations may contain private room text.
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

const digest = /^[a-f0-9]{64}$/;
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const expected = new Set(['new-goal', 'replay', 'ruled-out', 'discussion', 'advert']);
const required = (condition, message) => { if (!condition) throw Error(message); };

function index(rows, label) {
  required(Array.isArray(rows), 'Missing '+label);
  const map = new Map();
  for (const row of rows) {
    required(row && typeof row.id === 'string' && row.id.trim() && !map.has(row.id), 'Invalid or duplicate '+label+' ID');
    map.set(row.id, row);
  }
  return map;
}

// The review fingerprint binds the judgement to the exact reader-facing copy.
// Evidence quotes and the label supplied by the model do not count as coverage.
export function reviewKey(id, post, index = 0) {
  return hash([id, index, post.kind, post.significance, post.headline, post.text]);
}

export function scoreEditorEvents(fixture, run, review) {
  required(digest.test(fixture.inputDigest) && fixture.inputDigest === run.inputDigest, 'Input digest mismatch');
  const cases = index(fixture.cases, 'case'), observations = index(run.observations, 'observation');
  const judgements = index(review, 'review');
  required(cases.size > 0 && cases.size === observations.size, 'Every enrolled case needs a recorded outcome');
  const totals = {goals:0, clearGoals:0, priorityGoals:0, newGoalPosts:0, supportedNewGoalPosts:0,
    duplicateGoalPosts:0, falseGoalPosts:0, unsupportedPosts:0, adverts:0, advertsWithheld:0, empty:0, failed:0};
  const rows = [];
  for (const [id, sample] of cases) {
    required(expected.has(sample.expected), 'Unknown source-event label');
    const o = observations.get(id);
    required(o && ['failed','empty','returned'].includes(o.status) && Array.isArray(o.posts), 'Invalid observation for '+id);
    required((o.status === 'returned') === (o.posts.length > 0), 'Inconsistent observation for '+id);
    if (sample.expected === 'new-goal') totals.goals++;
    if (sample.expected === 'advert') {
      totals.adverts++;
      if (o.status === 'empty') totals.advertsWithheld++;
    }
    if (o.status === 'failed') totals.failed++;
    if (o.status === 'empty') totals.empty++;
    let covered = false, priority = false, assertions = 0, supportedAssertions = 0;
    for (const [index, p] of o.posts.entries()) {
      required(typeof p.headline === 'string' && typeof p.text === 'string' && p.text.trim() &&
        typeof p.kind === 'string' && [1,2,3].includes(p.significance), 'Invalid post for '+id);
      const key = reviewKey(id,p,index), j = judgements.get(key);
      required(j && typeof j.newGoal === 'boolean' && typeof j.supported === 'boolean' &&
        typeof j.headlineClear === 'boolean' && typeof j.bodyClear === 'boolean', 'Missing review of exact post for '+id);
      judgements.delete(key);
      if (!j.supported) totals.unsupportedPosts++;
      if (!j.newGoal) continue;
      assertions++; totals.newGoalPosts++;
      if (sample.expected !== 'new-goal' || !j.supported) { totals.falseGoalPosts++; continue; }
      supportedAssertions++;
      if (supportedAssertions > 1) totals.duplicateGoalPosts++;
      totals.supportedNewGoalPosts++;
      const clear = j.headlineClear && j.bodyClear;
      covered ||= clear;
      priority ||= clear && p.kind === 'key-moment' && p.significance === 3;
    }
    if (covered) totals.clearGoals++;
    if (priority) totals.priorityGoals++;
    rows.push({id, expected:sample.expected, status:o.status, posts:o.posts.length, assertions, covered, priority});
  }
  required(judgements.size === 0,'Review contains posts outside this run');
  return {totals, rows};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const paths = process.argv.slice(2);
  required(paths.length === 3, 'Supply fixture.json, observations.json and review.json');
  const inputs = await Promise.all(paths.map(async path => JSON.parse(await readFile(path,'utf8'))));
  console.log(JSON.stringify(scoreEditorEvents(...inputs),null,2));
}
