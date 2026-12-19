// Same private refresh and public day reader as the hosted version. Only loopback can reach this preview.
// With --ollama, use an installed model for the shortlist. This preview never needs a paid API key.
import {createControlServer} from '../server.mjs';
import {localPageStore} from '../infra/local-page-store.mjs';
import {runTicket} from '../infra/football-collection.mjs';
import {configuredFootball} from '../infra/football-guide.mjs';
import {readGuideJson} from '../football-fixture.mjs';
import {mkdir} from 'node:fs/promises';

const useLocal = process.argv.includes('--ollama');
const dest = '.local/football-public-data';
await mkdir(dest,{recursive:true,mode:0o700});
// Calendar data only. No app secrets, owner credentials, viewer input or room data in this cache.
const store = localPageStore(dest + (useLocal ? '/local-model' : '/open'), 'Same End public calendar preview');
const desk = useLocal ? {
  ready:async () => true,
  search:async () => ({results:[]}),
  async ask(messages, limit) {
    const reply = await fetch('http://127.0.0.1:11434/api/chat', {
      method:'POST',headers:{'content-type':'application/json'},redirect:'error',signal:AbortSignal.timeout(100_000),
      body:JSON.stringify({model:'deepseek-r1:8b', messages, stream:false, format:'json', think:false, keep_alive:0,
        options:{temperature:0,num_predict:limit,num_ctx:8192}}),
    });
    return JSON.parse((await readGuideJson(reply,64_000)).message.content);
  },
} : undefined;
const dispatch = async ticket => {
  void runTicket({ticket,store,desk}).then(result => {
    console.log('Football guide refresh',result);
  }).catch(() => console.warn('Could not update football fixtures.'));
};
const ownerKey = process.env.SITE_OWNER_KEY;
const footballGuide = configuredFootball({},Date.now,{store,dispatch,hasFeedback:/^[\w-]{43,128}$/.test(ownerKey ?? '')});
const app = createControlServer({testMode:true,iceServers:[],footballGuide,ownerKey,stateFile:''});
app.server.listen(Number(process.env.PORT || 4180),'127.0.0.1', () => {
  console.log('Same End world guide on http://127.0.0.1:' + app.server.address().port + '/?guide=football');
});
for (const signal of ['SIGTERM','SIGINT']) process.on(signal,() => app.close().then(() => process.exit(0)));
