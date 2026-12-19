// Independently researched fixtures in southern Africa, India, Australia and Europe.
// Match broadcasts are blank unless a primary source tied a service to that fixture.
const rows = [
  // PSL Match Centre times are South African Standard Time (UTC+2).
  {id:'se26-psl-ama-kru', at:Date.parse('2026-12-19T16:00:00Z'), home:'AmaZulu FC', away:'Kruger United', league:'Betway Premiership', tv:{ZA:['SuperSport PSL']}, sources:['SuperSport', 'PSL Match Centre']},
  {id:'se26-psl-mar-kai', at:Date.parse('2026-12-19T13:30:00Z'), home:'Marumo Gallants', away:'Kaizer Chiefs', league:'Betway Premiership', tv:{ZA:['SuperSport PSL']}, sources:['SuperSport', 'PSL Match Centre','Kaizer Chiefs']},
  {id:'se26-psl-sek-gol', at:Date.parse('2026-12-19T13:30:00Z'), home:'Sekhukhune United', away:'Golden Arrows', league:'Betway Premiership', tv:{}, sources:['PSL Match Centre']},
  {id:'se26-psl-ste-sun', at:Date.parse('2026-12-20T13:30:00Z'), home:'Stellenbosch FC', away:'Mamelodi Sundowns', league:'Betway Premiership', tv:{}, sources:['PSL Match Centre']},
  {id:'se26-psl-ric-siw', at:Date.parse('2026-12-20T13:30:00Z'), home:'Richards Bay', away:'Siwelele', league:'Betway Premiership', tv:{}, sources:['PSL Match Centre']},
  {id:'se26-psl-tsg-mil', at:Date.parse('2026-12-20T13:30:00Z'), home:'TS Galaxy', away:'Milford FC', league:'Betway Premiership', tv:{}, sources:['PSL Match Centre']},
  // Use the explicit +05:30 in the match data. The schedule can already display UTC.
  {id:'se26-isl-scd-chu', at:Date.parse('2026-12-20T11:30:00Z'), home:'Sporting Club Delhi', away:'Churchill Brothers SC', league:'Indian Super League', tv:{}, sources:['Indian Super League']},
  {id:'se26-isl-odi-ker', at:Date.parse('2026-12-20T14:00:00Z'), home:'Odisha FC', away:'Kerala Blasters FC', league:'Indian Super League', tv:{}, sources:['Indian Super League']},
  {id:'se26-isl-mum-int', at:Date.parse('2026-12-21T14:00:00Z'), home:'Mumbai City FC', away:'Inter Kashi', league:'Indian Super League', tv:{}, sources:['Indian Super League']},
  {id:'se26-isl-ben-pun', at:Date.parse('2026-12-22T11:30:00Z'), home:'Bengaluru FC', away:'Punjab FC', league:'Indian Super League', tv:{}, sources:['Indian Super League']},
  {id:'se26-isl-fcg-moh', at:Date.parse('2026-12-22T14:00:00Z'), home:'FC Goa', away:'Mohun Bagan Super Giant', league:'Indian Super League', tv:{}, sources:['Indian Super League']},
  // Matchweek 9 local kickoffs in AEDT (UTC+11).
  {id:'se26-ale-wel-akl', at:Date.parse('2026-12-19T04:00:00Z'), home:'Wellington Phoenix', away:'Auckland FC', league:'A-League Men', tv:{AU:['Paramount+'],NZ:['Sky Sport','Sky Sport Now']}, sources:['A-Leagues','A-Leagues How to Watch']},
  {id:'se26-ale-bri-wsw', at:Date.parse('2026-12-19T06:00:00Z'), home:'Brisbane Roar', away:'Western Sydney Wanderers', league:'A-League Men', tv:{AU:['Paramount+'],NZ:['Sky Sport','Sky Sport Now']}, sources:['A-Leagues','A-Leagues How to Watch']},
  {id:'se26-ale-mcy-mel', at:Date.parse('2026-12-19T08:40:00Z'), home:'Melbourne City', away:'Melbourne Victory', league:'A-League Men', tv:{AU:['Paramount+'],NZ:['Sky Sport','Sky Sport Now']}, sources:['A-Leagues','A-Leagues How to Watch']},
  {id:'espn-401892118', at:Date.parse('2026-12-20T08:00:00Z'), home:'Adelaide United FC', away:'Newcastle Jets', league:'A-League Men', tv:{AU:['Paramount+'],NZ:['Sky Sport','Sky Sport Now']}, sources:['A-Leagues','A-Leagues How to Watch']},
  {id:'espn-401892117', at:Date.parse('2026-12-21T08:00:00Z'), home:'Macarthur FC', away:'Central Coast Mariners FC', league:'A-League Men', tv:{AU:['Paramount+'],NZ:['Sky Sport','Sky Sport Now']}, sources:['A-Leagues','A-Leagues How to Watch']}
].map(row => ({...row, state:'scheduled'}));

export function worldEdition(day) {
  return [...rows, ...italy, ...portugal, ...spain, ...turkey].filter(row => new Date(row.at).toISOString().slice(0,10) === day);
}

// Dated kick-off changes from Lega Serie A supersede the untimed Sunday calendar.
const italy = [
  ['18 17:30', 'Frosinone', 'Lazio'],
  ['18 19:45', 'Lecce', 'Inter Milan'],
  ['19 14:00', 'Sassuolo', 'Parma'],
  ['19 17:00', 'AC Milan', 'Como', {IT:['DAZN'], ZA:['SuperSport Football']}, ['AC Milan','SuperSport']],
  ['19 19:45', 'Roma', 'Juventus'],
  ['20 11:30', 'Fiorentina', 'Bologna'],
  ['20 14:00', 'Torino', 'Cagliari'],
  ['20 14:00', 'Venezia', 'Monza'],
  ['20 17:00', 'Genoa', 'Udinese'],
  ['20 19:45', 'Atalanta', 'Napoli'],
].map(([when,home,away,tv = {},extra = []], index) => ({
  id:'se26-ita-16-' + index, at:Date.parse('2026-12-' + when.replace(' ', 'T') + ':00Z'),
  league:'Serie A', home, away, tv, sources:['Lega Serie A', ...extra], state:'scheduled',
}));

// Liga Portugal matchweek 15. Dates, local times (GMT) and the named Portuguese service.
const portugal = [
  ['19 18:00', 'FC Alverca','Gil Vicente FC'],
  ['19 20:30', 'FC Arouca','Casa Pia AC'],
  ['20 15:30', 'CD Nacional','Moreirense FC'],
  ['20 18:00', 'CF Estrela da Amadora','CS Marítimo'],
  ['20 20:30', 'CD Santa Clara','Vitória Guimarães'],
  ['21 18:45', 'Rio Ave FC','Sport Lisboa e Benfica'],
  ['21 20:45', 'FC Famalicão','FC Porto'],
  ['22 18:45', 'Sporting Clube de Braga','Académico de Viseu FC'],
  ['22 20:45', 'Sporting Clube de Portugal','GD Estoril Praia'],
].map(([when,home,away], index) => ({
  id:'se26-pt-15-' + index, at:Date.parse('2026-12-' + when.replace(' ', 'T') + ':00Z'),
  league:'Primeira Liga', home, away, tv:{PT:['Sport TV']}, sources:['Liga Portugal'], state:'scheduled',
}));

const spain = [{
  id:'se26-es-get-lev', at:Date.parse('2026-12-20T17:30:00Z'), home:'Getafe', away:'Levante UD',
  league:'La Liga', tv:{ES:['DAZN'],US:['ESPN+']}, sources:['LaLiga'], state:'scheduled',
}];

// TFF round 16, checked against beIN's schedule. Türkiye stays three hours ahead of UTC.
const turkey = [
  ['18 17:00','Kasımpaşa','Fenerbahçe'],
  ['18 17:00','Amed','Göztepe',2],
  ['19 10:30','Konyaspor','Eyüpspor'],
  ['19 13:00','İstanbul Başakşehir','Erzurumspor'],
  ['19 16:00','Galatasaray','Alanyaspor'],
  ['20 10:30','Gençlerbirliği','Çorum'],
  ['20 13:00','Samsunspor','Gaziantep FK'],
  ['20 16:00','Beşiktaş','Çaykur Rizespor'],
  ['21 17:00','Trabzonspor','Kocaelispor'],
].map(([when,home,away,channel = 1],index) => ({
  id:'se26-tr-16-' + index, at:Date.parse('2026-12-' + when.replace(' ', 'T') + ':00Z'),
  league:'Süper Lig', home, away, tv:{TR:['beIN Sports ' + channel]}, sources:['TFF','beIN Sports Türkiye'], state:'scheduled',
}));
