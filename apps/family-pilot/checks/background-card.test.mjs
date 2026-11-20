// "Worth knowing" cards (ADR-081): what may be looked up, what a card may say, and what leaves the gateway.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {backgroundCard,backgroundSource,heardTerm,pictureReference,pictureUrl,anyQuote} from '../background-card.mjs';
import {usableTake,isHotTake,HOT_TAKE_HEADLINE} from '../hot-take.mjs';
import {lookupBackground} from '../background-lookup.mjs';
import {validateEditorContext,validateEditorResult,validateEditorBackground,validateEditorTake} from '../editor-contract.mjs';
import {createDeepseekCommentary} from '../deepseek-commentary.mjs';
import {editorPrompt,EDITOR_LOOKUP,EDITOR_TAKE} from '../editor-prompts.mjs';

// Invented pages in the shape of Wikipedia's page summary; no real article is copied here.
const page=(title,description,extract,type='standard')=>({type,title,description,extract});
const winger=page('Ada Marlow','English footballer','Ada Marlow is an English professional footballer who plays as a winger for Northfield and the national team. She joined the club in 2021.');
const reply=content=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(content)}}]}),{status:200});

test('a card is the page\'s own opening words with its source, and only for the thing named',()=>{
 const card=backgroundCard(winger,'Ada Marlow',{profile:'football'});
 assert.equal(card.headline,'Ada Marlow');assert.match(card.text,/^Ada Marlow is an English professional footballer[^\n]*\n\nSource: Wikipedia, “Ada Marlow”\.$/);
 assert.deepEqual(backgroundSource(card.text),{title:'Ada Marlow',url:'https://en.wikipedia.org/wiki/Ada_Marlow',body:card.text.split('\n\n')[0]});
 assert.equal(backgroundSource('An ordinary post.'),undefined);
 // A page that merely contains the name is a different thing.
 assert.equal(backgroundCard(page('Second Siege of Harrow','battle of 1644','The Second Siege of Harrow was fought in 1644 during a long civil war in the north of the country.'),'Siege of Harrow'),undefined);
 assert.equal(backgroundCard(page('Marlow','town','Marlow is a town on the river with a long history of trade and a well known bridge across it.'),'Ada Marlow'),undefined);
 assert.equal(backgroundCard(page('Marlow','Topics referred to by the same term','Marlow may refer to several places and people and things of that name in several countries.','disambiguation'),'Marlow'),undefined);
 assert.equal(backgroundCard(winger,'Ada Marlow',{profile:'football',avoid:['ada marlow']}),undefined,'never the same page twice');
 // In a football room a name must be a football page: "Rice" the food is not the player.
 assert.equal(backgroundCard(page('Rice','cereal grain','Rice is a cereal grain and the staple food of more than half of the people of the world.'),'Rice',{profile:'football'}),undefined);
 // In a film, a page about a character or a screen work tells the plot, so there is no card.
 assert.equal(backgroundCard(page('Tom Varley','fictional detective','Tom Varley is a fictional detective created for a series of crime novels set in a northern city.'),'Tom Varley',{profile:'drama'}),undefined);
 assert.equal(backgroundCard(page('The Long Field','1998 film','The Long Field is a drama about two brothers who inherit a farm and fall out over what to do with it.'),'The Long Field',{profile:'drama'}),undefined);
 assert.ok(backgroundCard(page('The Long Field','novel by A. Writer','The Long Field is a novel first published in 1931 and often set for study in schools since then.'),'The Long Field',{profile:'drama'}));
 // A family room: nothing violent or sexual arrives unasked.
 assert.equal(backgroundCard(page('Harrow Lane murders','series of killings','The Harrow Lane murders were a series of killings in the nineteenth century that were never solved.'),'Harrow Lane murders'),undefined);
 // A long opening is cut at a word, within the room's post size.
 const long=backgroundCard(page('Northfield','town',('Northfield is a town of many mills, bridges, chapels and terraces, '.repeat(8)).trim()+'.'),'Northfield');
 assert(long.text.length<=400);assert.match(long.text,/…\n\nSource: Wikipedia, “Northfield”\.$/);
});

test('only a name the programme itself said can be looked up',()=>{
 assert.equal(heardTerm('Ada Marlow','And that is Ada Marlow again down the left. She has been superb.'),'And that is Ada Marlow again down the left.');
 assert.equal(heardTerm('Ada Marlow','And that is Marlow again down the left.'),undefined,'the Editor may not add a first name the words did not say');
 assert.equal(heardTerm('Ada Marlow','Nothing about her at all.'),undefined);
 assert.equal(heardTerm('Harry Kane','Harry looks up and plays the ball to Kane.'),undefined);
 assert.equal(heardTerm('Juan de la Cruz','Juan Cruz takes the shot.'),undefined);
 assert.equal(heardTerm('Penelope Cruz','That was Penélope Cruz at the door.'),'That was Penélope Cruz at the door.');
 assert.equal(heardTerm('the',' the the the'),undefined);assert.equal(heardTerm('x'.repeat(61),'x'.repeat(61)),undefined);
 const quote=heardTerm('Ada Marlow','Well '+'on and on and on '.repeat(10)+'it is Ada Marlow who '+'runs and runs '.repeat(10)+'today.');
 assert(quote&&quote.length<=120&&/Ada Marlow/.test(quote));
});

test('the contract: the room asks with lookedUp, and a card must carry its source line and one heard quotation',()=>{
 assert.ok(validateEditorContext({brief:'',story:[],lookedUp:[]}));assert.ok(validateEditorContext({brief:'',story:[],lookedUp:['Ada Marlow']}));
 for(const bad of [['a','a'],[''],['x'.repeat(61)],'Ada Marlow',Array.from({length:25},(_,i)=>'Page '+i)])assert.throws(()=>validateEditorContext({brief:'',story:[],lookedUp:bad}));
 const heard=[{id:'a',revision:0,startMs:0,endMs:4000,text:'And that is Ada Marlow again down the left.'}],card=backgroundCard(winger,'Ada Marlow');
 const background={...card,evidence:[{id:'a',revision:0,quote:heard[0].text}]};
 assert.ok(validateEditorBackground(background,heard));
 assert.throws(()=>validateEditorBackground({...background,text:'Ada Marlow is the best player in the world.'},heard),/background/);
 assert.throws(()=>validateEditorBackground({...background,headline:'Someone Else'},heard),/background/);
 assert.throws(()=>validateEditorBackground({...background,evidence:[{id:'a',revision:0,quote:'not said'}]},heard));
 assert.ok(validateEditorResult({kind:'update',headline:'Marlow again',text:'Ada Marlow is causing problems down the left again.',significance:1,evidence:[{id:'a',revision:0,quote:heard[0].text}],model:'deepseek-flash',background},heard));
});

test('the lookup sends Wikipedia the heard name and a one-word hint, and nothing else',async()=>{
 const urls=[];const fetchImpl=async url=>{urls.push(String(url));return new Response(JSON.stringify(urls.length===1?{query:{search:[{title:'Marlow'},{title:'Ada Marlow'}]}}:String(url).endsWith('/Marlow?redirect=true')?page('Marlow','town','Marlow is a town on the river with a long history of trade and a well known bridge across it.'):winger),{status:200})};
 const card=await lookupBackground({term:'Ada Marlow',profile:'football',fetchImpl});
 assert.equal(card.headline,'Ada Marlow');assert.equal(urls.length,2,'the page with exactly the heard name is tried first');
 const search=new URL(urls[0]);assert.equal(search.hostname,'en.wikipedia.org');assert.equal(search.searchParams.get('srsearch'),'Ada Marlow football');
 for(const url of urls)assert.equal(new URL(url).hostname,'en.wikipedia.org');
 assert.equal(await lookupBackground({term:'Ada Marlow',fetchImpl:async()=>{throw Error('down')}}),undefined,'a failed lookup is no card, never an error');
 assert.equal(await lookupBackground({term:'Ada Marlow',fetchImpl:async()=>new Response('{}',{status:503})}),undefined);
});

const heard=[{id:'a',revision:0,startMs:0,endMs:4000,text:'And that is Ada Marlow again down the left.'},{id:'b',revision:0,startMs:5000,endMs:9000,text:'She cuts inside and wins a corner for Northfield.'}];
const post=lookup=>({kind:'update',headline:'Marlow wins a corner',text:'Ada Marlow cuts inside from the left and wins a corner for Northfield.',significance:1,evidence:[{ref:'1',quote:heard[0].text},{ref:'2',quote:heard[1].text}],notes:[],explain:'',revises:'',...(lookup===undefined?{}:{lookup})});
const run=async({lookup,context,backgroundLookup,take,takeCheck,text})=>{const sent=[],asked=[];
 const writer=createDeepseekCommentary({apiKey:'test',standard:'gist',entailmentCheck:async()=>({supported:true}),fetchImpl:async(_u,o)=>{sent.push(JSON.parse(o.body));return reply({...post(lookup),...(take===undefined?{}:{take}),...(text?{text}:{})})},...(takeCheck?{takeCheck}:{}),...(backgroundLookup===null?{}:{backgroundLookup:backgroundLookup??(async input=>{asked.push(input);return backgroundCard(winger,input.term,input)})})});
 const result=await writer({purpose:'editor',transcripts:heard,freshRefs:[1,2],context:{brief:'',story:[],profile:'football',...context}});return {result,sent,asked}};

test('the gateway adds a card only when the room asked, the Editor chose a heard name and the lookup found its page',async()=>{
 const yes=await run({lookup:'Ada Marlow',context:{lookedUp:[]}});
 assert.equal(yes.asked.length,1);assert.equal(yes.asked[0].term,'Ada Marlow');assert.equal(yes.asked[0].profile,'football');assert.deepEqual(Object.keys(yes.asked[0]).sort(),['avoid','profile','role','signal','term']);assert.equal(yes.asked[0].role,'name');
 assert.equal(yes.result.background.headline,'Ada Marlow');assert.deepEqual(yes.result.background.evidence,[{id:'a',revision:0,quote:heard[0].text}]);
 assert.equal(yes.result.text,post().text,'the post itself is unchanged');{const {usage,...wire}=yes.result;assert.ok(validateEditorResult(wire,heard,[1,2]))}
 assert.equal(yes.sent[0].messages[0].content,editorPrompt('football')+' '+EDITOR_LOOKUP);assert.deepEqual(JSON.parse(yes.sent[0].messages[1].content).lookedUp,[]);
 // Not asked: the instructions and the request are exactly as before, and nothing is looked up.
 const off=await run({lookup:'Ada Marlow',context:{}});
 assert.equal(off.asked.length,0);assert.equal(off.result.background,undefined);assert.equal(off.sent[0].messages[0].content,editorPrompt('football'));assert.equal(Object.hasOwn(JSON.parse(off.sent[0].messages[1].content),'lookedUp'),false);
 // A gateway without a lookup configured behaves as before even when asked.
 const none=await run({lookup:'Ada Marlow',context:{lookedUp:[]},backgroundLookup:null});assert.equal(none.result.background,undefined);assert.equal(none.sent[0].messages[0].content,editorPrompt('football'));
 // A name the words did not say is never sent anywhere.
 const invented=await run({lookup:'Greta Holloway',context:{lookedUp:[]}});assert.equal(invented.asked.length,0);assert.equal(invented.result.background,undefined);
 // Already shown, no choice, or a lookup that fails: the post still arrives, without a card.
 const seen=await run({lookup:'Ada Marlow',context:{lookedUp:['Ada Marlow']}});assert.equal(seen.result.background,undefined);assert.equal(seen.asked.length,0,'already shown pages do not make another lookup');
 for(const lookup of ['',undefined]){const quiet=await run({lookup,context:{lookedUp:[]}});assert.equal(quiet.asked.length,0);assert.equal(quiet.result.text,post().text)}
 const failed=await run({lookup:'Ada Marlow',context:{lookedUp:[]},backgroundLookup:async()=>{throw Error('down')}});assert.equal(failed.result.background,undefined);assert.equal(failed.result.text,post().text);
 const forged=await run({lookup:'Ada Marlow',context:{lookedUp:[]},backgroundLookup:async()=>({headline:'Ada Marlow',text:'Text with no source line.'})});assert.equal(forged.result.background,undefined);
});

test('the Editor is told to choose, not to write, and never the programme or a character',()=>{
 for(const words of [/You never write the background yourself/,/must not use what you know about the name in your post/,/using only words the excerpt says/,/Never choose a fictional character/,/at most one/,/Wikipedia/])assert.match(EDITOR_LOOKUP,words);
 for(const profile of ['football','boxing','drama','general']){assert.doesNotMatch(editorPrompt(profile),/"lookup"/,'off unless the room asks: '+profile);assert.doesNotMatch(editorPrompt(profile),/"take"/,'off unless the room asks: '+profile)}
});

test('a card can carry Wikipedia\'s own picture as a short reference to one fixed address',()=>{
 const thumb='https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Northfield_Ground.jpg/330px-Northfield_Ground.jpg?utm_source=en.wikipedia.org';
 assert.equal(pictureReference(thumb),'commons/a/ab/Northfield_Ground.jpg');assert.equal(pictureUrl('commons/a/ab/Northfield_Ground.jpg'),thumb.split('?')[0]);
 assert.equal(pictureUrl(pictureReference('https://thumb.wikimedia.org/wikipedia/en/thumb/8/80/Northfield_Cup.svg/330px-Northfield_Cup.svg.png')),'https://thumb.wikimedia.org/wikipedia/en/thumb/8/80/Northfield_Cup.svg/330px-Northfield_Cup.svg.png');
 for(const bad of ['https://evil.example/wikipedia/commons/thumb/a/ab/X.jpg/330px-X.jpg','http://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/X.jpg/330px-X.jpg','https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/X.jpg/330px-Y.jpg','https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/X.webm/330px-X.webm.jpg','https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/X.jpg/9999px-X.jpg',undefined])assert.equal(pictureReference(bad),undefined);
 const ground=page('Northfield Ground','football stadium','Northfield Ground is a football stadium in the north of the town and the home of the club since 1904.');
 const card=backgroundCard({...ground,thumbnail:{source:thumb}},'Northfield Ground',{profile:'football'});
 assert.match(card.text,/\n\nSource: Wikipedia, “Northfield Ground”\.\n\nPicture: commons\/a\/ab\/Northfield_Ground\.jpg$/);
 const source=backgroundSource(card.text);assert.equal(source.picture,thumb.split('?')[0]);assert.doesNotMatch(source.body,/Picture|Source/);
 assert.equal(backgroundSource(card.text.replace('commons/a/ab/','https://evil.example/')),undefined,'a card cannot point a viewer\'s browser anywhere else');
 assert.equal(backgroundSource(backgroundCard(ground,'Northfield Ground',{profile:'football'}).text).picture,undefined);
 assert(card.text.length<=400);
});

test('the sharer\'s own listing can ask for the programme and its cast, with rules of their own',()=>{
 const film=page('The Long Field (1998 film)','1998 film by A. Director','The Long Field is a 1998 drama film directed by A. Director and starring B. Player. It tells of two brothers who fall out over a farm and what each does next.');
 const own=backgroundCard(film,'The Long Field (1998 film)',{profile:'drama',role:'film'});
 assert.match(own.text,/^The Long Field is a 1998 drama film directed by A\. Director and starring B\. Player\.\n\nSource/,'one sentence, and initials do not end it: the plot stays untold');
 assert.equal(backgroundCard(film,'The Long Field',{profile:'drama',role:'name'}),undefined,'the same page is refused when it is only a heard name');
 assert.equal(backgroundCard(page('The Long Field','novel','The Long Field is a novel first published in 1931 and often set for study in schools since then.'),'The Long Field',{role:'film'}),undefined);
 const actor=page('Bea Player','English actress','Bea Player is an English actress known for her work on stage and in several television dramas.');
 assert.ok(backgroundCard(actor,'Bea Player',{profile:'drama',role:'cast'}));
 assert.equal(backgroundCard(page('Bea Player','Canadian ice hockey player','Bea Player is a Canadian ice hockey player who has represented her country at three tournaments.'),'Bea Player',{profile:'drama',role:'cast'}),undefined,'a namesake is not the cast member');
 assert.equal(anyQuote('Come in. Sit down, both of you.'),'Come in.');assert(anyQuote('word '.repeat(60)).length<=120);
 assert.ok(validateEditorContext({brief:'',story:[],lookedUp:[],suggest:{term:'Bea Player',role:'cast'}}));
 for(const bad of [{term:'Bea Player',role:'director'},{term:'',role:'cast'},{term:'Bea Player'},'Bea Player'])assert.throws(()=>validateEditorContext({brief:'',story:[],lookedUp:[],suggest:bad}));
 assert.throws(()=>validateEditorContext({brief:'',story:[],suggest:{term:'Bea Player',role:'cast'}}),'only when background is asked for');
});

test('the gateway uses the listing\'s suggestion when the Editor chooses nothing, and the Editor\'s heard name first',async()=>{
 const lookup=async input=>input.role==='cast'?backgroundCard(page('Bea Player','English actress','Bea Player is an English actress known for her work on stage and in several television dramas.'),input.term,input):backgroundCard(winger,input.term,input);
 const suggested=await run({lookup:'',context:{lookedUp:[],suggest:{term:'Bea Player',role:'cast'}},backgroundLookup:lookup});
 assert.equal(suggested.result.background.headline,'Bea Player');assert.deepEqual(suggested.result.background.evidence,[{id:'b',revision:0,quote:heard[1].text}],'posted beside the latest heard line');
 const both=await run({lookup:'Ada Marlow',context:{lookedUp:[],suggest:{term:'Bea Player',role:'cast'}},backgroundLookup:lookup});assert.equal(both.result.background.headline,'Ada Marlow');
 const fallback=await run({lookup:'Ada Marlow',context:{lookedUp:['Ada Marlow'],suggest:{term:'Bea Player',role:'cast'}},backgroundLookup:lookup});assert.equal(fallback.result.background.headline,'Bea Player','when the heard name gives no card the suggestion is tried');
});

test('a legacy listing suggestion labelled name still needs an exact fresh heard citation',async()=>{
 const unrelated=await run({context:{lookedUp:[],suggest:{term:'Northern Cup',role:'name'}}});
 assert.equal(unrelated.asked.length,0);
 assert.equal(unrelated.result.background,undefined);
 assert.equal(unrelated.result.text,post().text);
 const heardName=await run({context:{lookedUp:[],suggest:{term:'Ada Marlow',role:'name'}}});
 assert.equal(heardName.asked.length,1);
 assert.equal(heardName.result.background.evidence[0].quote,heard[0].text);
 assert.equal(backgroundSource(heardName.result.background.text).context,undefined);
});

const scene={post:'Penalty to the home side. Rossi goes down under a challenge from Bianchi and the referee points to the spot.',sources:['Rossi goes down in the area under the challenge from Bianchi.','The referee points to the spot.'],profile:'football'};
test('a Hot take must read as a view and bring no name, number or history of its own',()=>{
 for(const good of ['That looks soft to me. Rossi went down very easily.','For me that is a clear penalty, and Bianchi should have stayed on his feet.','What a way to win it. I think that was coming.'])assert.equal(usableTake(good,scene),true,good);
 for(const bad of ['The referee is an idiot.','I think Moretti would have stayed up there.','That is his third penalty this season, lucky man.','Rossi wins a penalty.','I think that is 2-1 now.','For me he will score this.','I think that looks soft','That looks soft to me. '+'Very soft indeed. '.repeat(12),'I think he was drunk out there.'])assert.equal(usableTake(bad,scene),false,bad);
 assert.equal(usableTake('That looks a harsh decision to me.',{...scene,post:'A player is carried off on a stretcher after a clash of heads.'}),false,'no opinions on an injury');
 assert.equal(usableTake('What a harsh decision, to me.',{...scene,sources:['The officials stop play because of an injury.']}),false,'sensitive source words count too');
 assert.equal(usableTake('Moretti looks a little too eager there, to me.',scene),false,'a new name may not open a sentence');
 assert.equal(usableTake('I think that is harsh. That looks soft. What a decision.',scene),false,'the opinion fits one or two sentences');
 assert.equal(isHotTake({kind:'atmosphere',headline:HOT_TAKE_HEADLINE}),true);assert.equal(isHotTake({kind:'atmosphere',headline:'The crowd rises'}),false);assert.equal(isHotTake({kind:'update',headline:HOT_TAKE_HEADLINE}),false);
 assert.ok(validateEditorContext({brief:'',story:[],take:true}));assert.throws(()=>validateEditorContext({brief:'',story:[],take:false}));
 const t=[{id:'a',revision:0,startMs:0,endMs:1,text:'The referee points to the spot.'}];
 assert.ok(validateEditorTake({text:'That looks soft to me, I have to say.',evidence:[{id:'a',revision:0,quote:'The referee points to the spot.'}]},t));assert.throws(()=>validateEditorTake({text:'Soft.',evidence:[{id:'a',revision:0,quote:'The referee points to the spot.'}]},t));
});

test('the gateway publishes an opinion only when asked, only apart from the report, and only after both checks',async()=>{
 const view='That looks a lovely bit of play to me.';const checks=[];const takeCheck=async input=>{checks.push(input);return {ok:true}};
 const yes=await run({take:view,context:{take:true},takeCheck});
 assert.deepEqual(yes.result.take,{text:view,evidence:[{id:'a',revision:0,quote:heard[0].text},{id:'b',revision:0,quote:heard[1].text}]});assert.equal(yes.result.text,post().text,'the report is unchanged');
 assert.equal(checks.length,1);assert.deepEqual(Object.keys(checks[0]).sort(),['report','sources','take']);
 assert.equal(yes.sent[0].messages[0].content,editorPrompt('football')+' '+EDITOR_TAKE);{const {usage,...wire}=yes.result;assert.ok(validateEditorResult(wire,heard,[1,2]))}
 const off=await run({take:view,context:{},takeCheck});assert.equal(off.result.take,undefined);assert.equal(off.sent[0].messages[0].content,editorPrompt('football'));
 const refused=await run({take:view,context:{take:true},takeCheck:async()=>({ok:false})});assert.equal(refused.result.take,undefined);assert.equal(refused.result.text,post().text);
 const broken=await run({take:view,context:{take:true},takeCheck:async()=>{throw Error('down')}});assert.equal(broken.result.take,undefined);assert.equal(broken.result.text,post().text,'a failed check loses the opinion, never the report');
 const invented=await run({take:'I think Greta Holloway would have scored that.',context:{take:true},takeCheck});assert.equal(invented.result.take,undefined);assert.equal(checks.length,1,'a take that fails the rules is never sent for the second check');
 // Without an injected check the second look is a small call to the same provider.
 const sent=[];const writer=createDeepseekCommentary({apiKey:'test',standard:'gist',entailmentCheck:async()=>({supported:true}),fetchImpl:async(_u,o)=>{sent.push(JSON.parse(o.body));return sent.length===1?reply({...post(),take:view}):reply({ok:true})}});
 const live=await writer({purpose:'editor',transcripts:heard,freshRefs:[1,2],context:{brief:'',story:[],profile:'football',take:true}});
 assert.equal(sent.length,2);assert.match(sent[1].messages[0].content,/one or two sentence opinion/);assert.deepEqual(Object.keys(JSON.parse(sent[1].messages[1].content)).sort(),['report','sources','take']);assert.equal(live.take.text,view);
 for(const words of [/must add no fact/,/never a real person/,/death, an injury, a crime, sex, politics or religion/,/Keep every opinion out of "headline" and "text"/,/marked as opinion/])assert.match(EDITOR_TAKE,words);
});

test('programme lookups distinguish remakes, media, and clauses that expose a plot',async()=>{
 const makeFilm=year=>page('The Last Guest ('+year+' film)',year+' British mystery film',
  'The Last Guest is a '+year+' British mystery film starring Jo Lane as the detective who staged the disappearance.');
 const series=page('The Last Guest (TV series)','2022 television series',
  'The Last Guest is a 2022 British mystery television series that follows the detective who staged the disappearance.');
 assert.equal(backgroundCard(series,'The Last Guest',{role:'film'}),undefined);
 assert.equal(backgroundCard(makeFilm(2021),'The Last Guest',{role:'film',year:2022}),undefined);
 for(const card of [backgroundCard(makeFilm(2021),'The Last Guest',{role:'film',year:2021}),backgroundCard(series,'The Last Guest',{role:'series'})]){
  const background=backgroundSource(card.text);
  assert.equal(background.context,'programme');
  assert.doesNotMatch(background.body,/staged the disappearance/);
 }
 const other=page('Another Guest','2021 British mystery film',
  'Another Guest is a British mystery film starring Jo Lane as Detective Bell, who discovers she arranged the disappearance.');
 assert.doesNotMatch(backgroundSource(backgroundCard(other,'Another Guest',{role:'film'}).text).body,/Detective Bell|discovers|arranged/);
 const title='The Last Guest',book=page(title,'1904 mystery novel','The Last Guest is a 1904 mystery novel. It ends when the narrator reveals the culprit.');
 assert.doesNotMatch(backgroundSource(backgroundCard(book,title,{profile:'drama'}).text).body,/reveals the culprit/);
 const seriesTitles=[makeFilm(2021),makeFilm(2023),series];
 const fetchImpl=async url=>{
  const parsed=new URL(url);
  return new Response(JSON.stringify(parsed.searchParams.has('action')
   ?{query:{search:seriesTitles.map(({title})=>({title}))}}
   :seriesTitles.find(({title})=>title===decodeURIComponent(parsed.pathname.split('/').at(-1)).replaceAll('_',' '))));
 };
 assert.equal(await lookupBackground({term:title,role:'film',fetchImpl}),undefined);
 assert.equal((await lookupBackground({term:title,role:'film',year:2021,fetchImpl})).headline,'The Last Guest (2021 film)');
 assert.ok(validateEditorContext({brief:'',story:[],lookedUp:[],suggest:{term:title,role:'film',year:2021}}));
 assert.throws(()=>validateEditorContext({brief:'',story:[],lookedUp:[],suggest:{term:title,role:'cast',year:2021}}));
});

test('listing competition and small film posters keep their distinct provenance',()=>{
 const cup=page('Northern Cup','English football cup competition','The Northern Cup is an annual football competition for clubs in the north of the country.');
 const competition=backgroundCard(cup,'Northern Cup',{profile:'football',role:'competition'});
 assert.equal(backgroundSource(competition.text).context,'competition');
 assert.equal(backgroundCard(page('Northern Cup','basketball competition','The Northern Cup is an annual basketball competition for clubs in the north of the country.'),'Northern Cup',{role:'competition'}),undefined);
 const address='https://upload.wikimedia.org/wikipedia/en/a/a4/The_Last_Guest.png';
 assert.equal(pictureReference(address,{width:220,height:330}),'upload/en/a/a4/The_Last_Guest.png');
 assert.equal(pictureReference(address,{width:2200,height:3300}),undefined);
 assert.equal(pictureReference('https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/X%2fy.jpg/330px-X%2fy.jpg'),undefined);
 const film=page('The Last Guest','1999 film','The Last Guest is a 1999 British film directed by Jo Lane and released by Northfield Studios.');
 const poster=backgroundCard({...film,thumbnail:{source:address,width:220,height:330}},'The Last Guest',{role:'film',pictureReuse:'CC0'});
 const source=backgroundSource(poster.text);
 assert.equal(source.picture,address);
 assert.equal(source.pictureCredit,'https://en.wikipedia.org/wiki/File:The_Last_Guest.png');
 assert.equal(source.pictureReusable,undefined,'local hosted poster is display-only');
});

test('Commons must confirm unrestricted reuse for the exact pictured file',async()=>{
 const title='Northfield Ground',address='https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Northfield_Ground.jpg/330px-Northfield_Ground.jpg';
 const summary={...page(title,'football stadium','Northfield Ground is a football stadium and the home of the town club since 1904.'),thumbnail:{source:address}};
 const run=async (license,file='File:Northfield Ground.jpg')=>{
  const urls=[];
  const card=await lookupBackground({term:title,profile:'football',fetchImpl:async input=>{
   const url=new URL(input); urls.push(url);
   const data=urls.length===1 ? {query:{search:[{title}]}} : urls.length===2 ? summary
    : {query:{pages:[{title:file,imageinfo:[{extmetadata:{LicenseUrl:{value:license}}}]}]}};
   return new Response(JSON.stringify(data));
  }});
  assert.equal(urls.at(-1).origin,'https://commons.wikimedia.org');
  assert.equal(urls.at(-1).searchParams.get('titles'),'File:Northfield_Ground.jpg');
  return backgroundSource(card.text);
 };
 const licensed=await run('https://creativecommons.org/publicdomain/zero/1.0/');
 assert.equal(licensed.pictureCredit,'https://commons.wikimedia.org/wiki/File:Northfield_Ground.jpg');
 assert.equal(licensed.pictureReusable,true);
 assert.equal((await run('https://creativecommons.org/publicdomain/mark/1.0/')).pictureReusable,true);
 assert.equal((await run('https://creativecommons.org/licenses/by-sa/4.0/')).pictureReusable,undefined);
 assert.equal((await run('https://creativecommons.org/publicdomain/zero/1.0/','File:Wrong image.jpg')).pictureReusable,undefined);
});

test('background can follow compact dialogue without spending a second provider call',async()=>{
 let calls=0;
 const writer=createDeepseekCommentary({apiKey:'test',standard:'gist',
  fetchImpl:async()=>{calls++;return reply({...post(),kind:'quote',text:'FULL_DIALOGUE',evidence:[{ref:'1',quote:''}],lookup:'Ada Marlow',take:'That looks a lovely bit of play to me.'});},
  backgroundLookup:async input=>backgroundCard(winger,input.term,input)});
 const result=await writer({purpose:'editor',transcripts:heard,freshRefs:[1,2],context:{brief:'',story:[],profile:'drama',dialogue:2,take:true,lookedUp:[]}});
 const {usage,...wire}=result;
 assert.equal(wire.text,'FULL_DIALOGUE');
 assert.equal(wire.background.headline,'Ada Marlow');
 assert.equal(wire.take,undefined);
 assert.equal(calls,1);
 assert.doesNotThrow(()=>validateEditorResult(wire,heard,[1,2]));
});

test('stalled or refused optional work cannot consume a verified factual report',async()=>{
 const view='That looks a lovely bit of play to me.';
 const context={brief:'',story:[],profile:'football',lookedUp:[],take:true};
 const input={purpose:'editor',transcripts:heard,freshRefs:[1,2],context};
 const calls=[], checks=[];
 const writer=createDeepseekCommentary({apiKey:'test',standard:'gist',timeoutMs:300,entailmentCheck:async()=>({supported:true}),
  beforeRequest:async body=>{
   checks.push(body.max_tokens);
   if(body.max_tokens===32)throw Object.assign(Error('unavailable'),{code:'COMMENTARY_UNAVAILABLE'});
  },
  fetchImpl:async(_url,options)=>{
   calls.push(JSON.parse(options.body));
   return reply({...post('Ada Marlow'),take:view});
  },
  backgroundLookup:()=>new Promise(()=>{}),
 });
 const result=await writer(input);
 assert.equal(result.text,post().text);
 assert.equal(result.background,undefined);
 assert.equal(result.take,undefined);
 assert.equal(calls.length,1);
 assert.deepEqual(checks,[1400,32]);

 const timely=createDeepseekCommentary({apiKey:'test',standard:'gist',timeoutMs:300,entailmentCheck:async()=>({supported:true}),
  fetchImpl:async()=>reply({...post('Ada Marlow'),take:view}),
  backgroundLookup:()=>new Promise(()=>{}),
  takeCheck:async()=>({ok:true}),
 });
 const partial=await timely(input);
 assert.equal(partial.text,post().text);
 assert.equal(partial.background,undefined);
 assert.equal(partial.take.text,view);
});
