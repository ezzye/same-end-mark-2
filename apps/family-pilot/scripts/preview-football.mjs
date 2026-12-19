// An explicit local preview, without cloud configuration or credentials.
import {createControlServer} from '../server.mjs';
import {makeFootballGuide} from '../infra/football-guide.mjs';

const port = Number(process.env.PORT || 4180);
const service = createControlServer({
  testMode:true, iceServers:[], footballGuide:makeFootballGuide({scoreboard:true}),
});
service.server.listen(port, '127.0.0.1', () => {
  console.log('Same End football preview on http://127.0.0.1:' + service.server.address().port + '/?guide=football');
});
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => service.close().then(() => process.exit(0)));
}
