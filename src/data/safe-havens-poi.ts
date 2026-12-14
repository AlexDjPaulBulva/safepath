export type SafeHavenType = 'pharmacy' | 'police' | 'fuel' | 'metro' | 'reception';

export interface SafeHavenPOI {
  id: string;
  name: string;
  type: SafeHavenType;
  address: string;
  coords: [number, number]; // [lat, lng]
  is247: boolean;
  phone?: string;
  description: string;
}

export const PRAGUE_SAFE_HAVENS: SafeHavenPOI[] = [
  // 1. NONSTOP POHOTOVOSTNÍ LÉKÁRNY (24/7)
  {
    id: 'haven-pharm-palackeho',
    name: 'Lékárna Palackého (24/7 Nonstop)',
    type: 'pharmacy',
    address: 'Palackého 5, Praha 1',
    coords: [50.0816, 14.4239],
    is247: true,
    phone: '+420 224 946 982',
    description: 'Centrální nonstop pohotovostní lékárna v centru Prahy, personál 24/7.'
  },
  {
    id: 'haven-pharm-fnkv',
    name: 'FNKV Pohotovostní lékárna (24/7)',
    type: 'pharmacy',
    address: 'Šrobárova 50 (pavilon I), Praha 10 - Vinohrady',
    coords: [50.0754, 14.4751],
    is247: true,
    phone: '+420 267 162 250',
    description: 'Nemocniční lékárna ve Fakultní nemocnici Královské Vinohrady, střežený areál.'
  },
  {
    id: 'haven-pharm-vfn',
    name: 'VFN Karlovo náměstí Lékárna (24/7)',
    type: 'pharmacy',
    address: 'Karlovo nám. 32, Praha 2',
    coords: [50.0753, 14.4208],
    is247: true,
    phone: '+420 224 966 666',
    description: 'Pohotovostní lékárna Všeobecné fakultní nemocnice na Karlově náměstí.'
  },
  {
    id: 'haven-pharm-motol',
    name: 'FN Motol Pohotovostní lékárna (24/7)',
    type: 'pharmacy',
    address: 'V Úvalu 84, Praha 5',
    coords: [50.0729, 14.3432],
    is247: true,
    phone: '+420 224 435 736',
    description: 'Dětská i dospělá pohotovost a nepřetržitá lékárna FN Motol.'
  },
  {
    id: 'haven-pharm-thomayer',
    name: 'FTN Krč Lékárna (24/7)',
    type: 'pharmacy',
    address: 'Vídeňská 800, Praha 4',
    coords: [50.0275, 14.4623],
    is247: true,
    phone: '+420 261 083 490',
    description: 'Nonstop pohotovostní lékárna Thomayerovy nemocnice.'
  },
  {
    id: 'haven-pharm-bulovka',
    name: 'Nemocnice Na Bulovce Lékárna (24/7)',
    type: 'pharmacy',
    address: 'Budínova 2, Praha 8',
    coords: [50.1158, 14.4645],
    is247: true,
    phone: '+420 266 082 017',
    description: 'Pohotovostní lékárna v areálu Nemocnice Na Bulovce.'
  },

  {
    id: 'haven-pharm-frantisek',
    name: 'Nonstop lékárna Na Františku (24/7)',
    type: 'pharmacy',
    address: 'Na Františku 847/8, Praha 1 - Staré Město',
    coords: [50.0928, 14.4214],
    is247: true,
    phone: '+420 222 801 300',
    description: 'Nonstop lékárna a urgentní příjem Nemocnice Na Františku (v noci zvonek).'
  },
  {
    id: 'haven-pharm-ludmila',
    name: 'Lékárna U Svaté Ludmily – Belgická (24/7)',
    type: 'pharmacy',
    address: 'Belgická 238/37, Praha 2 - Vinohrady',
    coords: [50.0743, 14.4354],
    is247: true,
    phone: '+420 222 513 396',
    description: 'Nepřetržitě otevřená lékárenská pohotovost u náměstí Míru.'
  },
  {
    id: 'haven-pharm-benu-letna',
    name: 'BENU Pohotovostní lékárna – Dukelských hrdinů (24/7)',
    type: 'pharmacy',
    address: 'Dukelských hrdinů 471/29, Praha 7 - Holešovice',
    coords: [50.0986, 14.4331],
    is247: true,
    phone: '+420 220 877 617',
    description: 'Nepřetržitá pohotovostní lékárna v Holešovicích u Strossmayerova náměstí.'
  },
  {
    id: 'haven-pharm-drmax-dejvice',
    name: 'Dr. Max Pohotovostní lékárna – Vítězné náměstí (24/7)',
    type: 'pharmacy',
    address: 'Vítězné náměstí 997/13, Praha 6 - Dejvice',
    coords: [50.1003, 14.3951],
    is247: true,
    phone: '+420 224 319 428',
    description: 'Nonstop lékárenská pohotovost na Vítězném náměstí.'
  },
  {
    id: 'haven-pharm-malesice',
    name: 'EUC Pohotovostní lékárna Malešice (24/7)',
    type: 'pharmacy',
    address: 'Plaňanská 573/1, Praha 10 - Malešice',
    coords: [50.0819, 14.5048],
    is247: true,
    phone: '+420 296 506 200',
    description: 'Pohotovostní lékárna Polikliniky Malešice.'
  },

  // 2. SLUŽEBNY PČR A MĚSTSKÉ POLICIE (24/7)
  {
    id: 'haven-police-bartolomejska',
    name: 'Policie ČR – Bartolomějská (24/7)',
    type: 'police',
    address: 'Bartolomějská 347/14, Praha 1 - Staré Město',
    coords: [50.0832, 14.4180],
    is247: true,
    phone: '158',
    description: 'Hlavní obvodní ředitelství a místní oddělení PČR Praha 1 v centru.'
  },
  {
    id: 'haven-police-benediktska',
    name: 'Policie ČR – Benediktská (24/7)',
    type: 'police',
    address: 'Benediktská 692/1, Praha 1 - Staré Město',
    coords: [50.0894, 14.4262],
    is247: true,
    phone: '158',
    description: 'Místní oddělení PČR Staré Město u Náměstí Republiky.'
  },
  {
    id: 'haven-police-opletalova',
    name: 'Městská policie Praha 1 – Opletalova (24/7)',
    type: 'police',
    address: 'Opletalova 1441/19, Praha 1 - Nové Město',
    coords: [50.0823, 14.4312],
    is247: true,
    phone: '156',
    description: 'Nonstop operační středisko Městské policie hl. m. Prahy pro Prahu 1.'
  },
  {
    id: 'haven-police-letenska',
    name: 'Městská policie Praha 1 – Letenská (24/7)',
    type: 'police',
    address: 'Letenská 118/1, Praha 1 - Malá Strana',
    coords: [50.0888, 14.4093],
    is247: true,
    phone: '156',
    description: 'Stanoviště MP u Klárova a Malostranské.'
  },
  {
    id: 'haven-police-safarikova',
    name: 'Policie ČR – Šafaříkova (24/7)',
    type: 'police',
    address: 'Šafaříkova 607/12, Praha 2 - Vinohrady',
    coords: [50.0717, 14.4284],
    is247: true,
    phone: '158',
    description: 'Místní oddělení PČR Vinohrady u Bruselské a Zvonařky.'
  },
  {
    id: 'haven-police-mp-korunni-or',
    name: 'Městská policie Praha 2 – Korunní 15 (24/7)',
    type: 'police',
    address: 'Korunní 734/15, Praha 2 - Vinohrady',
    coords: [50.0757, 14.4426],
    is247: true,
    phone: '156',
    description: 'Nonstop operační středisko Městské policie Praha 2 u Náměstí Míru.'
  },
  {
    id: 'haven-police-nabelidle',
    name: 'Policie ČR – Smíchov / Na Bělidle (24/7)',
    type: 'police',
    address: 'Na Bělidle 272/5, Praha 5 - Smíchov',
    coords: [50.0719, 14.4091],
    is247: true,
    phone: '158',
    description: 'Místní oddělení PČR Smíchov mezi Andělem a Palackého mostem.'
  },
  {
    id: 'haven-police-stefanikova',
    name: 'Městská policie Praha 5 – Štefánikova (24/7)',
    type: 'police',
    address: 'Štefánikova 15/33, Praha 5 - Smíchov',
    coords: [50.0754, 14.4039],
    is247: true,
    phone: '156',
    description: 'Sídlo Městské policie Praha 5 na Arbesově náměstí / Štefánikově.'
  },
  {
    id: 'haven-police-kobrova',
    name: 'Městská policie Praha 5 – Kobrova (24/7)',
    type: 'police',
    address: 'Kobrova 1366/8, Praha 5 - Smíchov',
    coords: [50.0739, 14.3981],
    is247: true,
    phone: '156',
    description: 'Nonstop operační středisko Městské policie Praha 5 u Kinského zahrady.'
  },
  {
    id: 'haven-police-bubenska',
    name: 'Městská policie Praha 7 – Bubenská (24/7)',
    type: 'police',
    address: 'Bubenská 1477/1, Praha 7 - Holešovice',
    coords: [50.0986, 14.4369],
    is247: true,
    phone: '156',
    description: 'Služebna Městské policie Praha 7 u stanice Vltavská.'
  },
  {
    id: 'haven-police-argentinska',
    name: 'Městská policie Praha 7 – Argentinská (24/7)',
    type: 'police',
    address: 'Argentinská 1098/17, Praha 7 - Holešovice',
    coords: [50.1052, 14.4422],
    is247: true,
    phone: '156',
    description: 'Nonstop operační středisko Městské policie Praha 7.'
  },
  {
    id: 'haven-police-vrsovice',
    name: 'Policie ČR – Vršovice (24/7)',
    type: 'police',
    address: 'Přípotoční 300/12, Praha 10 - Vršovice',
    coords: [50.0654, 14.4610],
    is247: true,
    phone: '158',
    description: 'Místní oddělení PČR Vršovice s nepřetržitou službou.'
  },
  {
    id: 'haven-police-krakovska',
    name: 'Policie ČR – Krakovská (24/7)',
    type: 'police',
    address: 'Krakovská 11, Praha 1 - Nové Město',
    coords: [50.0792, 14.4290],
    is247: true,
    phone: '158',
    description: 'Obvodní oddělení PČR Nové Město u Václavského náměstí.'
  },
  {
    id: 'haven-police-wilsonova',
    name: 'Policie ČR – Hlavní nádraží (24/7)',
    type: 'police',
    address: 'Wilsonova 8, Praha 1',
    coords: [50.0831, 14.4352],
    is247: true,
    phone: '158',
    description: 'Nonstop oddělení policie přímo ve vestibulu Hlavního nádraží.'
  },
  {
    id: 'haven-police-korunni',
    name: 'Policie ČR – Korunní (24/7)',
    type: 'police',
    address: 'Korunní 98, Praha 10 - Vinohrady',
    coords: [50.0756, 14.4533],
    is247: true,
    phone: '158',
    description: 'Místní oddělení Policie ČR Vinohrady s nepřetržitou službou.'
  },
  {
    id: 'haven-police-vysehradska',
    name: 'Policie ČR – Vyšehradská (24/7)',
    type: 'police',
    address: 'Vyšehradská 51, Praha 2',
    coords: [50.0708, 14.4187],
    is247: true,
    phone: '158',
    description: 'Obvodní oddělení PČR Praha 2 - Nové Město.'
  },
  {
    id: 'haven-police-janovskeho',
    name: 'Policie ČR – Janovského (24/7)',
    type: 'police',
    address: 'Janovského 50, Praha 7 - Holešovice',
    coords: [50.1012, 14.4347],
    is247: true,
    phone: '158',
    description: 'Obvodní oddělení PČR Holešovice.'
  },
  {
    id: 'haven-police-mp-p2',
    name: 'Městská policie Praha 2 (24/7)',
    type: 'police',
    address: 'Perucká 11, Praha 2 - Vinohrady',
    coords: [50.0679, 14.4419],
    is247: true,
    phone: '156',
    description: 'Okrskové stanoviště Městské policie Praha 2 s nepřetržitým dohledem.'
  },
  {
    id: 'haven-police-mp-p1',
    name: 'Městská policie Praha 1 (24/7)',
    type: 'police',
    address: 'Loretánská 19, Praha 1 - Hradčany',
    coords: [50.0890, 14.3923],
    is247: true,
    phone: '156',
    description: 'Okrskové stanoviště Městské policie Praha 1.'
  },
  {
    id: 'haven-police-mp-p3',
    name: 'Městská policie Praha 3 (24/7)',
    type: 'police',
    address: 'Lupáčova 14, Praha 3 - Žižkov',
    coords: [50.0841, 14.4538],
    is247: true,
    phone: '156',
    description: 'Okrskové stanoviště Městské policie Praha 3.'
  },

  // 3. ČERPACÍ STANICE 24/7
  {
    id: 'haven-fuel-shell-vinohrady',
    name: 'Shell Vinohradská (24/7)',
    type: 'fuel',
    address: 'Vinohradská 174, Praha 3',
    coords: [50.0772, 14.4678],
    is247: true,
    phone: '+420 272 733 111',
    description: 'Osvětlená čerpací stanice s nepřetržitou obsluhou a kamerovým systémem.'
  },
  {
    id: 'haven-fuel-mol-sokolska',
    name: 'MOL Sokolská / I.P. Pavlova (24/7)',
    type: 'fuel',
    address: 'Sokolská 35, Praha 2',
    coords: [50.0732, 14.4300],
    is247: true,
    phone: '+420 224 266 110',
    description: 'Frekventovaná nepřetržitě otevřená stanice na magistrále.'
  },
  {
    id: 'haven-fuel-mol-argentinska',
    name: 'MOL Argentinská (24/7)',
    type: 'fuel',
    address: 'Argentinská 1, Praha 7 - Holešovice',
    coords: [50.1065, 14.4426],
    is247: true,
    phone: '+420 220 878 120',
    description: 'Osvětlená nonstop čerpací stanice v Holešovicích.'
  },
  {
    id: 'haven-fuel-omv-nusle',
    name: 'OMV Nuselská (24/7)',
    type: 'fuel',
    address: 'Nuselská 84, Praha 4 - Nusle',
    coords: [50.0592, 14.4452],
    is247: true,
    phone: '+420 241 740 555',
    description: 'Nonstop čerpací stanice OMV s prodejnou a zázemím.'
  },
  {
    id: 'haven-fuel-shell-vrchlickeho',
    name: 'Shell Vrchlického (24/7)',
    type: 'fuel',
    address: 'Vrchlického, Praha 5 - Košíře',
    coords: [50.0718, 14.3821],
    is247: true,
    phone: '+420 257 320 011',
    description: 'Nonstop osvětlená čerpací stanice Shell.'
  },

  // 3b. NONSTOP RECEPCE NEMOCNIC, NÁDRAŽÍ A VELKÝCH HOTELŮ S OCHRANKOU (24/7)
  {
    id: 'haven-rec-vfn-apolinar',
    name: 'VFN U Apolináře – Nonstop recepce a ostraha (24/7)',
    type: 'reception',
    address: 'Apolinářská 441/18, Praha 2 - Nové Město',
    coords: [50.0713, 14.4266],
    is247: true,
    phone: '+420 224 967 111',
    description: 'Střežený areál a nepřetržitá vrátnice/pohotovost kliniky VFN v Apolinářské ulici.'
  },
  {
    id: 'haven-rec-vfn-unemocnice',
    name: 'VFN Hlavní areál – Nonstop vrátnice a příjem (24/7)',
    type: 'reception',
    address: 'U Nemocnice 499/2, Praha 2 - Nové Město',
    coords: [50.0697, 14.4291],
    is247: true,
    phone: '+420 224 961 111',
    description: 'Nepřetržitě střežená vrátnice a urgentní příjem VFN mezi Albertovem a Karlovem.'
  },
  {
    id: 'haven-rec-hermitage',
    name: 'Hotel Hermitage Prague – Nonstop recepce (24/7)',
    type: 'reception',
    address: 'Svobodova 1961/1, Praha 2 - Nové Město',
    coords: [50.0680, 14.4179],
    is247: true,
    phone: '+420 225 995 225',
    description: 'Osvětlený vstup a nepřetržitá hotelová recepce pod Vyšehradem / u Albertova.'
  },
  {
    id: 'haven-rec-citybell-belgicka',
    name: 'Hotel City Bell – Nonstop recepce (24/7)',
    type: 'reception',
    address: 'Belgická 190/10, Praha 2 - Vinohrady',
    coords: [50.0717, 14.4366],
    is247: true,
    phone: '+420 222 520 538',
    description: 'Nepřetržitá hotelová recepce mezi Náměstím Míru a Nuselskými schody.'
  },
  {
    id: 'haven-rec-petrin-hospital',
    name: 'Nemocnice pod Petřínem – Urgentní příjem (24/7)',
    type: 'reception',
    address: 'Vlašská 336/36, Praha 1 - Malá Strana',
    coords: [50.0870, 14.3962],
    is247: true,
    phone: '+420 257 197 111',
    description: 'Nepřetržitá nemocniční recepce a chirurgická/interní pohotovost na Malé Straně.'
  },
  {
    id: 'haven-rec-kampa-mandarin',
    name: 'Mandarin Oriental – Nonstop recepce Kampa (24/7)',
    type: 'reception',
    address: 'Nebovidská 459/1, Praha 1 - Malá Strana',
    coords: [50.0854, 14.4052],
    is247: true,
    phone: '+420 233 088 888',
    description: '24/7 střežená recepce a ostraha přímo u Kampy a Újezda.'
  },
  {
    id: 'haven-rec-masarykovo',
    name: 'Masarykovo nádraží – Hala a ostraha (24/7)',
    type: 'reception',
    address: 'Havlíčkova 1014/2, Praha 1 - Nové Město',
    coords: [50.0877, 14.4326],
    is247: true,
    phone: '158',
    description: 'Osvětlená nádražní hala s kamerami a bezpečnostní službou.'
  },
  {
    id: 'haven-rec-hilton-karlin',
    name: 'Hilton Prague – Nonstop recepce a ostraha (24/7)',
    type: 'reception',
    address: 'Pobřežní 311/1, Praha 8 - Karlín',
    coords: [50.0933, 14.4396],
    is247: true,
    phone: '+420 224 841 111',
    description: '24/7 osvětlený hotelový komplex s ostrahou u Florence a Štvanice.'
  },
  {
    id: 'haven-rec-sokolovska',
    name: 'Hotelové centrum Sokolovská – Nonstop recepce (24/7)',
    type: 'reception',
    address: 'Sokolovská 112/56, Praha 8 - Karlín',
    coords: [50.0920, 14.4426],
    is247: true,
    description: 'Nonstop hotelová recepce a zázemí v Karlíně u metra Křižíkova / Florenc.'
  },

  // 4. OSVĚTLENÉ VESTIBULY METRA (DPP DOHLED A KAMERY)
  {
    id: 'haven-metro-miru',
    name: 'Metro A – Náměstí Míru (Vestibul)',
    type: 'metro',
    address: 'Náměstí Míru, Praha 2',
    coords: [50.0752, 14.4377],
    is247: true,
    description: 'Osvětlený vestibul stanice metra s dozorčím DPP a kamerovým dohledem MKS.'
  },
  {
    id: 'haven-metro-ippavlova',
    name: 'Metro C – I. P. Pavlova (Vestibul)',
    type: 'metro',
    address: 'I. P. Pavlova, Praha 2',
    coords: [50.0754, 14.4299],
    is247: true,
    description: 'Velmi frekventovaný, silně osvětlený dopravní uzel s dozorčí službou.'
  },
  {
    id: 'haven-metro-muzeum',
    name: 'Metro A/C – Muzeum (Vestibul)',
    type: 'metro',
    address: 'Václavské náměstí, Praha 1',
    coords: [50.0797, 14.4307],
    is247: true,
    description: 'Centrální přestupní stanice s vysokou koncentrací bezpečnostních složek.'
  },
  {
    id: 'haven-metro-mustek',
    name: 'Metro A/B – Můstek (Vestibul)',
    type: 'metro',
    address: 'Jungmannovo náměstí / Můstek, Praha 1',
    coords: [50.0838, 14.4239],
    is247: true,
    description: 'Kamerově monitorovaný vestibul v pěší zóně pod stálým dohledem.'
  },
  {
    id: 'haven-metro-florenc',
    name: 'Metro B/C – Florenc (Vestibul)',
    type: 'metro',
    address: 'Florenc, Praha 8',
    coords: [50.0905, 14.4390],
    is247: true,
    description: 'Dopravní terminál s nepřetržitou ostrahou a stanicí policie.'
  },
  {
    id: 'haven-metro-andel',
    name: 'Metro B – Anděl (Vestibul)',
    type: 'metro',
    address: 'Plzeňská / Nádražní, Praha 5',
    coords: [50.0708, 14.4036],
    is247: true,
    description: 'Hlídaný a živý vestibul stanice Anděl.'
  },
  {
    id: 'haven-metro-karlovo',
    name: 'Metro B – Karlovo náměstí (Vestibul)',
    type: 'metro',
    address: 'Karlovo náměstí / Resslova, Praha 2',
    coords: [50.0762, 14.4194],
    is247: true,
    description: 'Osvětlený vestibul metra s dohledem a pohotovostí.'
  },
  {
    id: 'haven-metro-jiriho',
    name: 'Metro A – Jiřího z Poděbrad (Vestibul)',
    type: 'metro',
    address: 'Náměstí Jiřího z Poděbrad, Praha 3',
    coords: [50.0778, 14.4501],
    is247: true,
    description: 'Modernizovaný, bezpečný a bezbariérový vestibul s dozorčím.'
  },
  {
    id: 'haven-metro-flora',
    name: 'Metro A – Flora (Vestibul)',
    type: 'metro',
    address: 'Vinohradská / Jičínská, Praha 3',
    coords: [50.0774, 14.4612],
    is247: true,
    description: 'Vestibul propojený s nákupním centrem s ostrahou.'
  },
  {
    id: 'haven-metro-vysehrad',
    name: 'Metro C – Vyšehrad (Vestibul)',
    type: 'metro',
    address: 'Kongresové centrum, Praha 4',
    coords: [50.0629, 14.4306],
    is247: true,
    description: 'Klidný a přehledný vestibul u Kongresového centra.'
  },
  {
    id: 'haven-metro-narodni',
    name: 'Metro B – Národní třída (Vestibul)',
    type: 'metro',
    address: 'Spálená / Národní třída, Praha 1',
    coords: [50.0813, 14.4199],
    is247: true,
    description: 'Centrální vestibul s dozorčí službou, kamerami a přímým vstupem do OC Quadrio.'
  },
  {
    id: 'haven-metro-nam-republiky',
    name: 'Metro B – Náměstí Republiky (Vestibul)',
    type: 'metro',
    address: 'Náměstí Republiky, Praha 1',
    coords: [50.0880, 14.4282],
    is247: true,
    description: 'Osvětlený vestibul metra B u OC Palladium s ostrahou a MKS.'
  },
  {
    id: 'haven-metro-staromestska',
    name: 'Metro A – Staroměstská (Vestibul)',
    type: 'metro',
    address: 'Kaprova / Náměstí Jana Palacha, Praha 1',
    coords: [50.0882, 14.4175],
    is247: true,
    description: 'Hlídaný vestibul metra A na Starém Městě se stálým dohledem kamer.'
  },
  {
    id: 'haven-metro-malostranska',
    name: 'Metro A – Malostranská (Vestibul)',
    type: 'metro',
    address: 'Klárov, Praha 1 - Malá Strana',
    coords: [50.0910, 14.4092],
    is247: true,
    description: 'Osvětlený vestibul stanice metra A a tramvajového uzlu Klárov.'
  },
  {
    id: 'haven-metro-hradcanska',
    name: 'Metro A – Hradčanská (Vestibul)',
    type: 'metro',
    address: 'Milady Horákové, Praha 6',
    coords: [50.0972, 14.4041],
    is247: true,
    description: 'Přehledný přestupní vestibul pod dohledem MKS a dozorčího DPP.'
  },
  {
    id: 'haven-metro-hlavni-nadrazi',
    name: 'Metro C – Hlavní nádraží (Vestibul)',
    type: 'metro',
    address: 'Wilsonova 8, Praha 1',
    coords: [50.0830, 14.4352],
    is247: true,
    description: 'Vestibul se stálou přítomností PČR, MP a ostrahy nádraží.'
  },
  {
    id: 'haven-metro-smichov',
    name: 'Metro B – Smíchovské nádraží (Vestibul)',
    type: 'metro',
    address: 'Nádražní, Praha 5 - Smíchov',
    coords: [50.0616, 14.4086],
    is247: true,
    description: 'Hlídaný dopravní terminál s kamerami DPP a PČR.'
  },
  {
    id: 'haven-metro-krizikova',
    name: 'Metro B – Křižíkova (Vestibul)',
    type: 'metro',
    address: 'Thámova / Křižíkova, Praha 8 - Karlín',
    coords: [50.0929, 14.4517],
    is247: true,
    description: 'Osvětlený karlínský vestibul metra B pod kamerovým dohledem.'
  },
  {
    id: 'haven-metro-palmovka',
    name: 'Metro B – Palmovka (Vestibul)',
    type: 'metro',
    address: 'Na Žertvách, Praha 8 - Libeň',
    coords: [50.1038, 14.4749],
    is247: true,
    description: 'Dopravní terminál s městským kamerovým systémem a dozorčím.'
  },
  {
    id: 'haven-metro-vltavska',
    name: 'Metro C – Vltavská (Vestibul)',
    type: 'metro',
    address: 'Bubenská, Praha 7 - Holešovice',
    coords: [50.0994, 14.4384],
    is247: true,
    description: 'Osvětlený vestibul stanice metra C s provozem tramvají.'
  },
  {
    id: 'haven-metro-nadrazi-holesovice',
    name: 'Metro C – Nádraží Holešovice (Vestibul)',
    type: 'metro',
    address: 'Partyzánská, Praha 7 - Holešovice',
    coords: [50.1088, 14.4397],
    is247: true,
    description: 'Dopravní uzel s kamerovým systémem a stálým provozem.'
  },
  {
    id: 'haven-metro-zelivskeho',
    name: 'Metro A – Želivského (Vestibul)',
    type: 'metro',
    address: 'Vinohradská / Jana Želivského, Praha 3',
    coords: [50.0785, 14.4742],
    is247: true,
    description: 'Osvětlený vestibul dopravního uzlu pod dohledem kamer.'
  },
  {
    id: 'haven-metro-prazskeho-povstani',
    name: 'Metro C – Pražského povstání (Vestibul)',
    type: 'metro',
    address: 'Děkanská vinice I, Praha 4 - Pankrác',
    coords: [50.0563, 14.4343],
    is247: true,
    description: 'Osvětlený vestibul metra C s napojením na tramvajovou zastávku.'
  },
  {
    id: 'haven-metro-pankrac',
    name: 'Metro C – Pankrác (Vestibul)',
    type: 'metro',
    address: 'Na Pankráci / Hvězdova, Praha 4',
    coords: [50.0510, 14.4395],
    is247: true,
    description: 'Moderní vestibul propojený s obchodním centrem a ostrahou.'
  },
  {
    id: 'haven-metro-budejovicka',
    name: 'Metro C – Budějovická (Vestibul)',
    type: 'metro',
    address: 'Olbrachtova / Antala Staška, Praha 4',
    coords: [50.0444, 14.4488],
    is247: true,
    description: 'Osvětlený terminál s kamerami MKS a dozorem DPP.'
  },
  {
    id: 'haven-metro-dejvicka',
    name: 'Metro A – Dejvická (Vestibul)',
    type: 'metro',
    address: 'Vítězné náměstí, Praha 6',
    coords: [50.0999, 14.3934],
    is247: true,
    description: 'Frekventovaný uzel Dejvice s dozorčí stanicí DPP.'
  }
];

export function getSafeHavenTypeLabel(type: SafeHavenType): string {
  switch (type) {
    case 'pharmacy':
      return 'Pohotovostní lékárna (24/7)';
    case 'police':
      return 'Služebna Policie (24/7)';
    case 'fuel':
      return 'Čerpací stanice (24/7)';
    case 'metro':
      return 'Střežený vestibul metra';
    case 'reception':
      return 'Nonstop recepce / útočiště (24/7)';
    default:
      return 'Nouzový úkryt';
  }
}

export function getSafeHavenIcon(type: SafeHavenType): string {
  switch (type) {
    case 'pharmacy':
      return '💊';
    case 'police':
      return '👮';
    case 'fuel':
      return '⛽';
    case 'metro':
      return '🚇';
    case 'reception':
      return '🏨';
    default:
      return '🛡️';
  }
}
