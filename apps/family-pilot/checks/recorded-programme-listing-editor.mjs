// Local operator evaluation. Supply private recordings' ASR and read outputs outside Git.
import {execFile} from 'node:child_process';
import {createHash, randomBytes} from 'node:crypto';
import {appendFile, mkdir, readFile, realpath, rm, writeFile} from 'node:fs/promises';
import {dirname, isAbsolute, join, relative, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {createDeepseekCommentary} from '../deepseek-commentary.mjs';
import {EDITOR_LIMITS, validateEditorContext, validateEditorResult} from '../editor-contract.mjs';

const run = promisify(execFile);
const repo = fileURLToPath(new URL('../../../', import.meta.url));
const digest = value => createHash('sha256').update(value).digest('hex');
const digestJson = value => digest(JSON.stringify(value));
const opaqueId = () => randomBytes(12).toString('hex');
const safeCode = value => typeof value === 'string' && /^[A-Z_0-9]{1,60}$/.test(value) ? value : undefined;
const privateWrite = (path, value) => writeFile(path, JSON.stringify(value, null, 2) + '\n', {flag:'wx', mode:0o600});

async function outsideRepo(path) {
  if (!isAbsolute(path)) throw Error('Use absolute private evidence paths.');
  const rel = relative(await realpath(repo), await realpath(path));
  if (rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel)) throw Error('Keep the fixture and output outside the repository.');
}

function validateFixture(fixture) {
  const {context, listing, cases} = fixture ?? {};
  if (!listing || !context || Object.hasOwn(context, 'listing') || !Array.isArray(cases) || cases.length < 2 || cases.length > 5) throw Error('Supply one listing and two to five frozen cases.');
  validateEditorContext(context);
  validateEditorContext({...context, listing});
  const ids = new Set();
  for (const {id, segments} of cases) {
    if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{0,50}$/.test(id) || ids.has(id)) throw Error('Use distinct case IDs.');
    ids.add(id);
    if (!Array.isArray(segments) || segments.length < 1 || segments.length > EDITOR_LIMITS.excerpts) throw Error('Invalid excerpt count.');
    for (const segment of segments) {
      if (typeof segment.text !== 'string' || !segment.text.trim() || segment.text.length > 500 || !Number.isSafeInteger(segment.startMs) || !Number.isSafeInteger(segment.endMs) || segment.startMs < 0 || segment.startMs >= segment.endMs) throw Error('Invalid frozen excerpt.');
    }
    if (Math.max(...segments.map(e => e.endMs)) - Math.min(...segments.map(e => e.startMs)) > EDITOR_LIMITS.windowMs) throw Error('Excerpts exceed the Editor window.');
  }
  return fixture;
}

// A receipt of the messages actually sent, with only the treatment field removed for matching.
function auditDraft(request) {
  const [system, user] = request.messages;
  if (system?.role !== 'system' || user?.role !== 'user' || request.messages.length !== 2) throw Error('Expected two text messages.');
  const {listing, ...shared} = JSON.parse(user.content);
  if (!Array.isArray(shared.excerpts)) throw Error('Expected the Editor draft request first.');
  return {matchedDigest:digestJson({...request, messages:[system, {...user, content:JSON.stringify(shared)}]}), listingDigest:listing ? digestJson(listing) : null};
}

export async function runMatchedListing({fixturePath, outputDir, engine, createGenerate}) {
  await outsideRepo(fixturePath);
  await outsideRepo(dirname(outputDir));
  const fixtureBytes = await readFile(fixturePath);
  const fixture = validateFixture(JSON.parse(fixtureBytes));
  await mkdir(outputDir, {mode:0o700});
  const fixtureDigest = digest(fixtureBytes);
  const key = {fixtureDigest, engine, pairs:[]};
  const reader = {fixtureDigest, cases:[]};
  const journal = join(outputDir,'attempts.private.jsonl');
  for (const {id, segments} of fixture.cases) {
    const transcripts = segments.map(({text,startMs,endMs}) => ({text,startMs,endMs,id:digestJson({id,text,startMs,endMs}),revision:0}));
    const freshRefs = transcripts.map((_, index) => index + 1);
    const slots = [{arm:'baseline',label:opaqueId()},{arm:'listing',label:opaqueId()}];
    if (randomBytes(1)[0] % 2) slots.reverse();
    const pair = {id, slots};
    key.pairs.push(pair);
    const readCase = {id, segments, outputs:[]};
    reader.cases.push(readCase);
    for (const slot of slots) {
      const context = slot.arm === 'listing' ? {...fixture.context, listing:fixture.listing} : fixture.context;
      const trace = {id, label:slot.label, arm:slot.arm, transcriptDigest:digestJson(transcripts), started:new Date().toISOString(), requests:[]};
      const record = request => trace.requests.push(request);
      const generate = createGenerate(record, outputDir);
      let result, error;
      try {
        const generated = await generate({purpose:'editor', transcripts, freshRefs, context});
        const {usage, ...post} = generated;
        result = validateEditorResult(post, transcripts, freshRefs);
        trace.usage = usage;
      } catch (e) {
        error = {code:safeCode(e?.code) ?? 'CHECK_FAILED', detail:safeCode(e?.safeDetail)};
      }
      if (trace.requests.length) {
        slot.audit = auditDraft(trace.requests[0].body);
      }
      const status = result ? (result.text ? 'returned' : 'empty') : error.code === 'COMMENTARY_POLICY' ? 'declined' : 'failed';
      const supplied = {label:slot.label, status, post:result ? {kind:result.kind,headline:result.headline,text:result.text,significance:result.significance,evidence:result.evidence.map(e => ({excerpt:transcripts.findIndex(t => t.id === e.id) + 1,quote:e.quote})),...(result.explainer ? {explainer:result.explainer} : {})} : null};
      Object.assign(trace,{status,result,error,finished:new Date().toISOString()});
      readCase.outputs.push(supplied);
      await appendFile(journal, JSON.stringify(trace) + '\n', {mode:0o600});
      const expected = slot.arm === 'listing' ? digestJson(fixture.listing) : null;
      if (slot.audit && slot.audit.listingDigest !== expected) throw Error('Treatment shape differs from the frozen listing or baseline.');
    }
    const audited = slots.filter(slot => slot.audit);
    pair.matchedAtModel = audited.length === 2 ? audited[0].audit.matchedDigest === audited[1].audit.matchedDigest : null;
    if (pair.matchedAtModel === false) throw Error('The two Editor draft requests differ beyond the listing.');
  }
  await privateWrite(join(outputDir,'blind-reader.json'),reader);
  await privateWrite(join(outputDir,'arm-key.private.json'),key);
  return {fixtureDigest, pairs:key.pairs.length, matchedAtModel:key.pairs.filter(pair => pair.matchedAtModel).length};
}

function localGenerator(executable, model, accelerator) {
  const deviceArgs = accelerator === 'metal' ? ['--fit','off','-ngl','99'] : ['--device','none','--fit','off','-ngl','0'];
  return (record, outputDir) => createDeepseekCommentary({apiKey:'offline-test-no-credential', timeoutMs:120000, standard:'gist', fetchImpl:async (_url, {body,signal}) => {
    const request = JSON.parse(body);
    const trace = {body:request, response:null};
    record(trace);
    const [system,user] = request.messages;
    const filePrefix = join(outputDir,opaqueId());
    const systemFile = filePrefix + '.system';
    const userFile = filePrefix + '.user';
    const args = ['--offline',...deviceArgs,'-m',model,'-c','8192','-t','5','-n',String(request.max_tokens),'--conversation','--single-turn','--simple-io','--color','off','--no-display-prompt','--no-warmup','--reasoning','off','--temp','0','--seed','9','--json-schema','{"type":"object"}','-sysf',systemFile,'-f',userFile];
    try {
      await writeFile(systemFile,system.content,{mode:0o600,flag:'wx'});
      await writeFile(userFile,user.content,{mode:0o600,flag:'wx'});
      const {stdout,stderr} = await run(executable,args,{signal,timeout:115000,maxBuffer:1024*1024,env:{PATH:'/usr/bin:/bin:/opt/homebrew/bin',LC_ALL:'C'}});
      const end = stdout.lastIndexOf('[end of text]');
      const content = (end === -1 ? stdout : stdout.slice(0,end)).trim();
      const promptTokens = Number(stderr.match(/prompt eval time =.*?\/\s*(\d+) tokens/)?.[1]);
      const completionTokens = Number(stderr.match(/\b(?:I | )eval time =.*?\/\s*(\d+) runs/)?.[1]);
      const usage = {...(Number.isSafeInteger(promptTokens) ? {prompt_tokens:promptTokens} : {}),...(Number.isSafeInteger(completionTokens) ? {completion_tokens:completionTokens} : {})};
      trace.response = {choices:[{finish_reason:end === -1 ? 'length' : 'stop',message:{role:'assistant',content}}],usage};
      return Response.json(trace.response);
    } catch (error) {
      trace.localError = error?.killed ? 'LOCAL_ENGINE_TIMEOUT' : safeCode(error?.code) ?? 'LOCAL_ENGINE_FAILED';
      throw Error('Local inference did not complete.');
    } finally {
      await Promise.all([rm(systemFile,{force:true}),rm(userFile,{force:true})]);
    }
  }});
}

async function main() {
  const [fixturePath, outputDir, executable, model] = process.argv.slice(2);
  if (process.argv.length !== 6 || ![fixturePath,outputDir,executable,model].every(isAbsolute)) throw Error('Usage: node checks/recorded-programme-listing-editor.mjs ABS_FIXTURE ABS_NEW_OUTPUT_DIR ABS_LLAMA_COMPLETION ABS_GGUF');
  const accelerator = process.env.PILOT_LLAMA_ACCELERATOR === 'metal' ? 'metal' : 'cpu';
  const result = await runMatchedListing({fixturePath,outputDir,engine:{kind:'llama-completion',modelFile:model,accelerator,temperature:0,seed:9},createGenerate:localGenerator(executable,model,accelerator)});
  console.log(JSON.stringify(result));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {console.error(error.message);process.exitCode=1;});
}
