// Curated, season-bounded pointers to official competition broadcaster lists.
// Providers are leads for checking a market, never match-level availability claims.
const listings = {
  'Betway Premiership': {
    source:'SuperSport PSL', url:'https://supersport.com/football/betway-premiership',
    expires:'2027-07-01', markets:{ZA:['SuperSport PSL']},
  },
  'Indian Super League': {
    source:'Indian Super League', url:'https://www.indiansuperleague.com/schedule-fixtures',
    expires:'2027-07-01', markets:{IN:['Sony Sports Network', 'MG ISL YouTube','SonyLIV']},
  },
  "Women's Super League": {
    source:'Sky Sports WSL fixtures', url:'https://www.skysports.com/watch/football-on-sky/competitions/womens-super-league',
    expires:'2027-07-01', markets:{GB:['Sky Sports','BBC Sport'],IE:['Sky Sports']},
  },
  'EFL Championship': {
    source:'EFL broadcast partners', url:'https://www.efl.com/how-to-watch/broadcast-partners/',
    expires:'2027-07-01', markets:{GB:['Sky Sports'],US:['Paramount+','CBS Sports','Golazo'],CA:['DAZN'],
      IN:['FanCode'],PK:['FanCode'],BD:['FanCode'],LK:['FanCode'],CN:['Douyin'],HK:['TVB'],JP:['DAZN'],
      KR:['Coupang'],TH:['Mono'],SG:['Singtel','Mediacorp'],VN:['SCTV'],HR:['Arena Sport'],RS:['Arena Sport'],
      TZ:['SuperSport','StarTimes','Azam TV'],ZW:['SuperSport','StarTimes'],UG:['SuperSport','StarTimes','Azam TV']},
  },
  'Scottish Premiership': {
    source:'SPFL broadcast announcements', url:'https://spfl.co.uk/news/premiership-tv-selections-and-fixture-changes',
    expires:'2027-07-01',markets:{GB:['Sky Sports','Premier Sports']},
  },
  'Primeira Liga': {
    source:'Liga Portugal TV schedule',url:'https://www.ligaportugal.pt/news/29180/schedules-confirmed-until-matchweek-18',
    expires:'2027-01-19',markets:{PT:['Sport TV','BTV']},
  },
  'Süper Lig': {
    source:'beIN Sports Türkiye schedule',url:'https://www.beinsports.com.tr/lig/super-lig/fikstur',
    expires:'2027-07-01',markets:{TR:['beIN Sports']},
  },
  '2. Bundesliga': {
    source:'Bundesliga TV guide',url:'https://www.bundesliga.com/de/bundesliga/info/tv-plan',
    expires:'2027-07-01',markets:{DE:['Sky Sport Bundesliga','WOW']},
  },
  'Frauen-Bundesliga': {
    source:'DFB TV guide',url:'https://www.dfb.de/news/faq-zur-google-pixel-frauen-bundesliga-alles-wichtige-zur-saison-2026/2027/',
    expires:'2027-07-01',markets:{DE:['MagentaSport','DAZN']},
  },
  'DFB-Pokal': {
    source:'DFB TV partners',url:'https://www.dfb.de/maenner/wettbewerbe/dfb-pokal/tv-partner',
    expires:'2027-07-01',markets:{DE:['Sky']},
  },
  "UEFA Women's Champions League": {
    source:'UEFA broadcast partners',expires:'2027-07-01',
    url:'https://www.uefa.com/womenschampionsleague/news/02a9-21a6a6e08706-8a5188c3c0b9-1000--where-to-watch-the-uefa-women-s-champions-league-tv-broadc/',
    markets:{GB:['Disney+','BBC'],IE:['Disney+','RTÉ'],IT:['Disney+'],FR:['Disney+',"L’Équipe"],
      DE:['Disney+','ARD','ZDF'],NL:['Disney+','NOS'],ES:['Disney+','RTVE','3Cat'],CA:['OneSoccer'],
      IN:['FanCode'],JP:['WOWOW'],AU:['ESPN','Disney+'],BR:['ESPN'],AR:['ESPN'],CN:['iQiyi']},
  },
  'Premier League': {
    source: 'Premier League broadcasters, 2025–28',
    url: 'https://www.premierleague.com/en/media/broadcasters',
    expires: '2028-07-01',
    markets: {
      GB: ['Sky Sports', 'TNT Sports'], IE: ['Sky Sports', 'TNT Sports', 'Premier Sports'], US: ['NBC Sports', 'Peacock', 'Telemundo'],
      CA: ['Fubo'], AU: ['Stan Sport'], NZ: ['Sky NZ'], IN: ['JioStar'], JP: ['U-NEXT'], KR: ['Coupang'],
      SG: ['StarHub', 'Premier League+'], MY: ['Astro'], ID: ['EMTEK'], HK: ['PCCW'], TH: ['Jasmine / Mono'], VN: ['FPT Play'],
      BR: ['ESPN'], MX: ['Fox', 'TNT Sports'], AR: ['ESPN'], ZA: ['SuperSport'], NG: ['SuperSport'], EG: ['beIN Sports'],
      FR: ['CANAL+'], DE: ['Sky Deutschland'], ES: ['DAZN'], IT: ['Sky Italia'], NL: ['Viaplay'], PT: ['DAZN'],
      SE: ['Viaplay'], NO: ['Viaplay'], DK: ['Viaplay'], FI: ['Viaplay'], PL: ['CANAL+'], TR: ['beIN Sports'],
      GR: ['Nova'], RO: ['Saran Media'], RS: ['Arena Sport'], HR: ['Arena Sport'], CZ: ['CANAL+'], UA: ['Setanta'],
      KE: ['SuperSport'], MA: ['beIN Sports'], FJ: ['Digicel']
    }
  },
  'UEFA Champions League': {
    source: 'UEFA where to watch, 2026/27',
    url: 'https://www.uefa.com/uefachampionsleague/news/0253-0d82037aaedd-f371c464f919-1000--where-to-watch-the-uefa-champions-league-final-tv-broadcast-partne/',
    expires: '2027-07-01',
    markets: {
      GB: ['TNT Sports', 'Amazon Prime'], IE: ['RTÉ', 'Premier Sports', 'Virgin Media'], US: ['Paramount+', 'TUDN', 'DAZN'],
      CA: ['DAZN', 'OneSoccer'], AU: ['Stan Sport'], NZ: ['DAZN'], IN: ['Sony'], PK: ['Sony', 'Tapmad'], BD: ['Sony', 'Tapmad'],
      JP: ['WOWOW'], KR: ['SPO TV'], SG: ['beIN'], MY: ['beIN'], ID: ['beIN', 'SCTV'], TH: ['beIN'], PH: ['beIN'],
      HK: ['beIN'], TW: ['ELTA'], VN: ['VTVCab', 'Viettel', 'MyTV'], CN: ['iQIYI'], ZA: ['SuperSport'], NG: ['SuperSport'],
      EG: ['beIN'], MA: ['beIN'], FR: ['Canal+'], DE: ['DAZN', 'Amazon Prime'], ES: ['Telefonica'], IT: ['Sky', 'Amazon Prime'],
      NL: ['Ziggo Sport'], PT: ['Sport TV', 'DAZN'], SE: ['Viaplay'], DK: ['Viaplay'], NO: ['TV2 Norway'], PL: ['Canal+'],
      TR: ['TRT'], GR: ['AlterEgo'], AT: ['Sky Austria', 'Canal+'], BE: ['DPG Media', 'RTL Belgium'], CH: ['blue', 'SRG'],
      BR: ['TNT Sports', 'SBT'], AR: ['ESPN', 'FOX Sports Argentina'], MX: ['Max', 'FOX'], JM: ['Flow Sports', 'Rush Sports'],
      CM: ['CRTV', 'SuperSport', 'Canal+'], KE: ['SuperSport', 'Canal+']
    }
  },
  'La Liga': {
    source: 'FC Barcelona 2026/27 rights-holder guide',
    url: 'https://www.fcbarcelona.com/en/news/4624896/when-and-where-to-watch-fc-barcelona-v-real-sociedad',
    expires: '2027-07-01',
    markets: { MX:['Sky','Canal 5','Izzi'], BR:['ESPN','Disney+','CazéTV'], US: ['ESPN'], CA: ['TSN', 'RDS'], GB: ['Premier Sports', 'Disney+'], IE: ['Premier Sports', 'Disney+'], SE: ['Disney+'], DK: ['Disney+'], FI: ['Disney+'], IS: ['Disney+'], NO: ['TV2'], JP: ['U-Next', 'DAZN'], VN: ['SCTV', 'VTVCab'], KR: ['Coupang'], IN: ['FanCode'], AU: ['beIN'], NZ: ['beIN'], SG: ['beIN'], TH: ['beIN'], ID: ['beIN'], PH: ['beIN', 'Setanta Sports'], ZA: ['DAZN', 'SuperSport'], NG: ['DAZN', 'SuperSport'], EG: ['beIN'], MA: ['beIN'], ES: ['Movistar', 'DAZN'], PT: ['DAZN'], FR: ['DAZN', 'Disney+'], DE: ['DAZN'], IT: ['DAZN'], NL: ['Ziggo Sport'], PL: ['Canal+'], TR: ['S Sport'], UA: ['MEGOGO'], AZ: ['Setanta'], GE: ['Silknet', 'Setanta Sports'], AM: ['Fast Media'], TJ: ['Setanta'], CN: ['MIGU', 'CCTV'], TW: ['DAZN'] }
  },
  'Bundesliga': {
    source: 'Bundesliga broadcast announcements, 2026/27',
    url: 'https://www.bundesliga.com/en/bundesliga/news/bundesliga-broadens-broadcast-accessibility-for-fans-in-us-with-new-deals-versants-usa-sports-nbcuniversals-telemundo-38268',
    expires: '2027-07-01',
    markets: { US: ['USA Network', 'Fandango', 'Telemundo', 'Universo'], GB: ['Sky Sports', 'Amazon Prime Video (pay-per-view)', 'BBC'], IE: ['Sky Sports', 'Amazon Prime Video (pay-per-view)', 'BBC'], DE: ['Sky Sport Bundesliga', 'WOW', 'DAZN'], AT: ['Sky Deutschland'], CH: ['Sky Deutschland'], CA: ['DAZN'], JP: ['DAZN'], AU: ['Stan Sport'] }
  },
  'Ligue 1': {
    source: 'Ligue 1 international broadcasters, 2026/27',
    url: 'https://ligue1.com/fr/international-broadcasters',
    expires: '2027-07-01',
    markets: { FR: ['Ligue 1+'], GB: ['Ligue 1+', 'Prime Video'], IE: ['Ligue 1+'], US: ['beIN Sports'], CA: ['beIN Sports'], IN: ['JioStar', 'Star Sports'], BR: ['CazéTV', 'Xsports'], MX: ['Fox'], AR: ['ESPN'], JP: ['DAZN'], KR: ['Coupang'], ID: ['Emtek', 'Vidio'], AU: ['beIN Sports'], ZA: ['Canal+', 'SuperSport'], NG: ['Canal+', 'SuperSport'], EG: ['beIN Sports'], ES: ['DAZN'], DE: ['DAZN'], IT: ['Ligue 1+'], NL: ['Ziggo Sport'], PT: ['Sport TV'], TR: ['beIN Sports'], TH: ['Mono'], VN: ['VTVcab'] }
  },
  'Serie A': {
    source: 'Lega Serie A U.S. rights announcement, 2026/27–2028/29',
    url: 'https://en.legaseriea.it/serie-a/news/telemundo-acquires-exclusive-u-s-spanish-language-rights-to-the-serie-a-championship-coppa-italia-and-supercoppa-italiana',
    expires: '2027-07-01',
    markets: { US: ['Telemundo', 'Universo', 'Peacock'], IT:['DAZN'] }
  },
  'MLS': {
    source: 'MLS How to Watch, 2026 season',
    url: 'https://www.mlssoccer.com/h2w',
    expires: '2027-01-01',
    markets: { US: ['Apple TV', 'FOX', 'FS1'], CA: ['Apple TV', 'TSN', 'RDS'] }
  },
  'Eredivisie': {
    source: 'Eredivisie official broadcasters, 2026/27',
    url: 'https://eredivisie.nl/competitie/live/',
    expires: '2027-07-01',
    markets: { NL: ['ESPN'], US: ['ESPN'], CA: ['Rogers'], IN: ['Discovery+'], JP: ['U-Next'], KR: ['Coupang'], ID: ['Vidio', 'Kompas TV'], TH: ['MONO'], DE: ['Sport Digital'], FR: ['DAZN'], ES: ['DAZN'], PT: ['DAZN'], PL: ['Polsat Sports'] }
  },
  'A-League Men': {
    source: 'A-Leagues international broadcasters, 2026/27',
    url: 'https://aleagues.com.au/more/where-to-watch-aleagues-overseas/',
    expires: '2027-07-01',
    markets: { AU: ['Paramount+', 'Network 10'], NZ: ['Sky Sport', 'Sky Sport Now'], US: ['ESPN'], BR: ['Canal Gol Brasil'] }
  },
  'A-League Women': {
    source: 'A-Leagues international broadcasters, 2026/27',
    url: 'https://aleagues.com.au/more/where-to-watch-aleagues-overseas/',
    expires: '2027-07-01',
    markets: { AU: ['Paramount+', '10 Streaming', '10 Drama'], NZ: ['Sky Sport', 'Sky Sport Now'], US: ['ESPN'], BR: ['Canal Gol Brasil'] }
  }
};

for (const [league, path] of [
  ['UEFA Europa League','uefaeuropaleague/news/028d-1ae6d62165d6-69b17b354deb-1000--where-to-watch-the-uefa-europa-league-final-tv-broadcast-p/'],
  ['UEFA Conference League','uefaconferenceleague/news/0285-18f79eae3aac-5c7eb199a66d-1000--where-to-watch-the-uefa-europa-conference-league-final-tv-b/'],
]) {
  listings[league] = {
    source:'UEFA broadcast partners',expires:'2027-07-01',url:'https://www.uefa.com/' + path,
    markets:{GB:['TNT Sports'],IE:['Premier Sports'],US:['Paramount+','TUDN'],CA:['DAZN'],BR:['CazéTV'],
      MX:['Claro','ESPN'],FR:['Canal+'],DE:['RTL','Sky'],ES:['Telefónica'],IT:['Sky'],NL:['Ziggo Sport'],
      IN:['Sony'],JP:['WOWOW'],AU:['Stan Sport'],NZ:['DAZN'],ZA:['SuperSport']},
  };
}

// Regional packages are a starting point. A local service or a particular match may still be excluded.
const add = (competition, codes, ...services) => {
  for (const code of codes.split(' ')) listings[competition].markets[code] ??= services;
};
const mena = 'AE BH DZ EG IQ JO KW LB LY MA OM QA SA SD SY TN YE';
const africa = 'AO BF BI BJ BW CD CF CG CI CM CV DJ ER ET GA GH GM GN GQ GW KE KM LR LS MG ML MR MU MW MZ NA NE NG RW SC SL SN SO SS ST SZ TD TG TZ UG ZA ZM ZW';
const southAmerica = 'AR BO CL CO EC PE PY UY VE';
const islands = 'FJ KI MH NR PG PW SB TO TV VU WS';
const caribbean = 'AG AI BB BM BS BZ DM GD JM KN KY LC MS TC TT VC VG';
for (const league of ['Premier League', 'UEFA Champions League', 'UEFA Europa League', 'UEFA Conference League', 'La Liga', 'Ligue 1']) {
  add(league, mena, 'beIN Sports');
  add(league, africa, league === 'La Liga' ? 'DAZN' : 'SuperSport');
  add(league, southAmerica, 'ESPN');
}
add('Premier League', 'BD BT LK MV NP PK', 'JioStar');
add('Premier League', 'AM AZ BY GE KZ KG MD TJ TM UZ', 'Saran Media');
add('Premier League', 'ME MK SI', 'Arena Sport');
add('Premier League', 'EE LT LV', 'TV3');
add('Premier League', 'AD LU SK MM', 'CANAL+');
add('Premier League', 'AT CH', 'Sky Deutschland');
add('Premier League', 'BE', 'Telenet');
add('Premier League', 'CN', 'Migu');
add('Premier League', 'CR GT HN NI PA SV', 'Fox', 'TNT Sports');
add('Premier League', 'KH LA', 'Jasmine / Mono');
add('Premier League', 'TW', 'ELTA');
add('Premier League', 'MN', 'Unitel');
add('Premier League', 'HU', 'TV2');
add('Premier League', caribbean, 'ESPN');
add('UEFA Champions League', caribbean, 'Flow Sports', 'Rush Sports');
add('UEFA Champions League', 'BN KH LA TL', 'beIN Sports');
add('UEFA Champions League', 'CR GT HN NI PA SV', 'ESPN');
add('Ligue 1', caribbean, 'ESPN');
add('Ligue 1', 'BD PK', 'Tapmad');
add('La Liga', 'PK LK BD', 'beIN Sports');
add('La Liga', 'BT NP', 'FanCode');
add('La Liga', 'BE AT CH', 'DAZN');
add('La Liga', 'CZ SK', 'Nova');
add('La Liga', 'KZ UZ', 'Setanta');
add('La Liga', 'GR', 'Nova', 'Cosmote');
add('La Liga', 'IL', 'One');
add('La Liga', 'JM BS TT', 'ESPN', 'Rush Sports');
add('La Liga', 'CR PA DO', 'Sky Sports Norte');
add('Eredivisie', 'BZ CR GT HN NI MX PA SV', 'ESPN');
add('Eredivisie', 'AT CH', 'Sport Digital');
add('Eredivisie', 'BE', 'Play Sports');
add('Eredivisie', 'IT', 'Mola TV');
for (const league of ['Premier League','UEFA Champions League','La Liga']) add(league,islands,'Digicel');

// An explicit all-games offer is useful even when we have no match listing.
// Keep it in the directory, outside fixture.tv and the match-only filter.
const fullSeason = {
  'Premier League':{AU:'Stan Sport',CA:'Fubo',JP:'U-NEXT',NZ:'Sky Sport'},
  'La Liga':{US:'ESPN+'}, 'Ligue 1':{},
  'A-League Men':{AU:'Paramount+',NZ:'Sky Sport'},
  'A-League Women':{NZ:'Sky Sport'},
};
const regional = new Set(mena.split(' '));
for (const league of ['Premier League','La Liga','Ligue 1']) {
  for (const code of regional) fullSeason[league][code] = 'beIN Sports';
}
const holidayDates = new Set(['2026-12-26','2026-12-29','2027-01-01','2027-01-02']);
const holidayRound = {GB:'Sky Sports'};
function allGames(league, at) {
  if (Object.hasOwn(fullSeason,league) && at < Date.UTC(2027,6,1)) return fullSeason[league];
  if (league === 'EFL Championship' && holidayDates.has(new Date(at).toISOString().slice(0,10))) return holidayRound;
}

export function directoryFor(league, at) {
  if (!Object.hasOwn(listings,league)) return undefined;
  const item = listings[league];
  if (!item || !Number.isFinite(at) || at < Date.UTC(2026,6,1) || at >= Date.parse(`${item.expires}T00:00:00Z`)) return undefined;
  const all = allGames(league,at);
  return { source: item.source, url: item.url, markets: item.markets,
    ...(all ? {everyGame:all, scope:all === holidayRound ? 'round' : 'season'} : {}) };
}

export function directoryCountries(at) {
  return [...new Set(Object.keys(listings).flatMap(name => Object.keys(directoryFor(name,at)?.markets || {})))];
}

// A broadcast window can rule a lead out. It cannot establish that a game is listed.
const ukTime = new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export function possibleServices(league, at, dateOnly, code, names, specific = false) {
  if (!names.length) return [];
  if (league === 'EFL Championship' && code === 'GB' && allGames(league,at)) return ['Sky Sports'];
  if (league === 'Premier League' && !specific && ['GB','IE'].includes(code) && !dateOnly) {
    const slot = ukTime.format(at);
    if (code === 'IE' && /^Sat.*15:00$/.test(slot)) {
      // Only one Irish selection at 3pm. Once identified, it is in tv.IE.
      if (at === Date.UTC(2026,11,19,15) || at === Date.UTC(2026,11,26,15)) return [];
      return names.filter(n=>n === 'Premier Sports');
    }
    if (/^Sat.*12:30$/.test(slot)) return names.filter(n=>n === 'TNT Sports');
    if (/^(?:Sat.*17:30|Sun.*(?:14:00|16:30)|(?:Fri|Mon).*20:00)$/.test(slot)) {
      return names.filter(n=>n === 'Sky Sports');
    }
    if (code === 'IE') return names.filter(n=>n !== 'Premier Sports');
  }
  if (league === 'Bundesliga' && ['GB','IE','DE'].includes(code)) {
    if (dateOnly) return [];
    const slot = ukTime.format(at);
    if (code === 'DE') {
      if (slot.startsWith('Sun')) return ['DAZN'];
      if (/^(Fri|Sat)/.test(slot)) return names.filter(name=>name !== 'DAZN');
      return names;
    }
    if (/^Sat.*17:30/.test(slot)) return ['Sky Sports'];
    if (/^Fri.*19:30/.test(slot)) return ['BBC'];
    if (slot.startsWith('Sun')) return ['Amazon Prime Video (pay-per-view)'];
    return [];
  }
  if (code === 'GB' && (dateOnly || /^Sat.*(?:14:4[5-9]|14:5\d|1[56]:\d\d|17:0\d|17:1[0-4])/.test(ukTime.format(at)))) return [];
  if (league === 'La Liga' && ['GB','IE'].includes(code)) {
    if (dateOnly) return [];
    return /^Sat.*2[01]:/.test(ukTime.format(at)) ? ['Disney+'] : ['Premier Sports'];
  }
  if (league === 'La Liga' && code === 'US') return ['ESPN+'];
  return names;
}

const premierServices = {
  AU:{source:'Stan Sport · Premier League',url:'https://www.stan.com.au/watch/sport/football/premier-league'},
  CA:{source:'Fubo · Premier League',url:'https://www.fubo.tv/news/canada/how-to-watch-premier-league-canada/'},
  JP:{source:'U-NEXT · Premier League',url:'https://www.unext.co.jp/en/press-room/premier-league-2024-07-23'},
  NZ:{source:'Sky Sport · Premier League',url:'https://www.sky.co.nz/sports/football'},
};
export function marketReference(league, code, at) {
  if (Number.isFinite(at) && directoryFor(league,at)?.everyGame?.[code]) {
    if (league === 'EFL Championship') return {source:'Sky Sports · Festive rounds',url:'https://www.skygroup.sky/en-gb/article/all-108-efl-matches-from-three-festive-rounds-exclusively-live-on-sky-sports'};
    if (regional.has(code)) return {source:'beIN Sports · 2026/27',url:'https://www.beinsports.com/en-mena/football/articles-video/european-football-returns-to-bein-sports-for-the-2026-27-season-2026-08-11'};
    if (league === 'Premier League') return premierServices[code];
    if (league === 'La Liga' && code === 'US') return {source:'ESPN · La Liga',url:'https://espnpressroom.com/press-release/espn-presents-the-2026-27-laliga-season-beginning-aug-15/'};
    if (code === 'NZ') return {source:'Sky Sport · Football',url:'https://www.sky.co.nz/sports/football'};
    if (league === 'A-League Men') return {source:'A-League Men · How to watch',url:'https://aleagues.com.au/more/where-to-watch-aleagues-mens/'};
  }
  if (league === 'Premier League' && Number.isFinite(at) && ['GB','IE'].includes(code)) {
    const slot = ukTime.format(at);
    if (code === 'IE' && /^Sat.*15:00$/.test(slot)) return {source:'Premier Sports Ireland',url:'https://premiersportsireland.com/'};
    if (/^Sat.*12:30$/.test(slot)) return {source:'TNT Sports · Premier League',url:'https://www.tntsports.co.uk/football/premier-league/'};
    if (/^(?:Sat.*17:30|Sun.*(?:14:00|16:30)|(?:Fri|Mon).*20:00)$/.test(slot)) {
      return {source:'Sky Sports TV schedule',url:'https://www.skysports.com/watch/football-on-sky'};
    }
  }
  if (league === 'Bundesliga') {
    if (code === 'DE') return {source:'Bundesliga TV guide',url:'https://www.bundesliga.com/de/bundesliga/info/tv-plan'};
    if (['GB','IE'].includes(code)) return {source:'Bundesliga UK and Ireland coverage',
      url:'https://www.bundesliga.com/en/bundesliga/news/bundesliga-media-expands-pioneering-uk-and-ireland-youtube-watch-along-coverage-with-jamie-vardy-partnership-goldbridge-2026-27-38838'};
    if (code !== 'US') return {source:'Bundesliga broadcasters',url:'https://www.bundesliga.com/en/bundesliga/info/broadcasters'};
  }
  if (league === 'Serie A' && code === 'IT') return {source:'Lega Serie A',url:'https://www.legaseriea.it/'};
  if (league === 'La Liga' && ['GB','IE'].includes(code)) return {source:'LaLiga UK and Ireland coverage',
    url:'https://www.laliga.com/en-GB/news/laliga-announces-landmark-broadcast-deals-with-premier-sports-and-disney-in-the-uk-and-ireland'};
  if (league === 'La Liga' && code === 'US') return {source:'LaLiga on ESPN+',
    url:'https://www.laliga.com/en-CA/news/laliga-returns-to-espn-on-august-15-for-the-2026-27-season-after-leading-all-leagues-with-24-players-represented-in-the-world-cup-final'};
}
