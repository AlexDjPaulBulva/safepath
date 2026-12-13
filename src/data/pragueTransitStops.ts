export type TransitStopType = 'metro' | 'tram' | 'bus';

export interface PragueTransitStop {
  id: string;
  name: string;
  lat: number;
  lng: number;
  type: TransitStopType;
  lines: string[];
  mksCamerasCount: number;
  isLit: boolean;
  safetyNote: string;
}

/**
 * Kurátorovaná databáze hlavních pražských stanic metra a zastávek tramvají/autobusů
 * s pokrytím kamerami MKS / DPP pro kombinovanou navigaci MHD + pěšky.
 */
export const PRAGUE_TRANSIT_STOPS: PragueTransitStop[] = [
  // === METRO A ===
  {
    id: 'stop-dejvicka',
    name: 'Dejvická',
    lat: 50.1003,
    lng: 14.3927,
    type: 'metro',
    lines: ['A', '18', '20', '26'],
    mksCamerasCount: 5,
    isLit: true,
    safetyNote: 'Hlídaný vestibul metra A s kamerami DPP a MKS.'
  },
  {
    id: 'stop-hradcanska',
    name: 'Hradčanská',
    lat: 50.0972,
    lng: 14.4041,
    type: 'metro',
    lines: ['A', '1', '8', '18', '20', '25', '26'],
    mksCamerasCount: 4,
    isLit: true,
    safetyNote: 'Přehledný přestupní uzel pod dohledem kamer.'
  },
  {
    id: 'stop-malostranska',
    name: 'Malostranská',
    lat: 50.0910,
    lng: 14.4092,
    type: 'metro',
    lines: ['A', '12', '15', '18', '20', '22', '23'],
    mksCamerasCount: 4,
    isLit: true,
    safetyNote: 'Osvětlená stanice metra A a tramvajové zastávky.'
  },
  {
    id: 'stop-staromestska',
    name: 'Staroměstská',
    lat: 50.0882,
    lng: 14.4175,
    type: 'metro',
    lines: ['A', '2', '17', '18'],
    mksCamerasCount: 5,
    isLit: true,
    safetyNote: 'Stálý dohled MKS kamer v centru.'
  },
  {
    id: 'stop-mustek',
    name: 'Můstek',
    lat: 50.0838,
    lng: 14.4239,
    type: 'metro',
    lines: ['A', 'B', '3', '5', '6', '9', '14', '24'],
    mksCamerasCount: 6,
    isLit: true,
    safetyNote: 'Hlavní přestupní uzel s nepřetržitým dohledem MKS.'
  },
  {
    id: 'stop-muzeum',
    name: 'Muzeum',
    lat: 50.0797,
    lng: 14.4307,
    type: 'metro',
    lines: ['A', 'C', '11', '13'],
    mksCamerasCount: 6,
    isLit: true,
    safetyNote: 'Vysoký dohled kamer MKS a bezpečnostních složek.'
  },
  {
    id: 'stop-namesti-miru',
    name: 'Náměstí Míru',
    lat: 50.0752,
    lng: 14.4377,
    type: 'metro',
    lines: ['A', '4', '10', '16', '22', '135'],
    mksCamerasCount: 5,
    isLit: true,
    safetyNote: 'Osvětlené náměstí a vestibul s dozorčím DPP.'
  },
  {
    id: 'stop-jiriho-z-podebrad',
    name: 'Jiřího z Poděbrad',
    lat: 50.0778,
    lng: 14.4501,
    type: 'metro',
    lines: ['A', '11', '13'],
    mksCamerasCount: 4,
    isLit: true,
    safetyNote: 'Modernizovaný bezbariérový vestibul pod kamerovým dohledem.'
  },
  {
    id: 'stop-flora',
    name: 'Flora',
    lat: 50.0774,
    lng: 14.4612,
    type: 'metro',
    lines: ['A', '5', '10', '11', '13', '15', '16'],
    mksCamerasCount: 5,
    isLit: true,
    safetyNote: 'Rušný přestupní bod s ostrahou obchodního centra.'
  },
  {
    id: 'stop-zelivskeho',
    name: 'Želivského',
    lat: 50.0785,
    lng: 14.4742,
    type: 'metro',
    lines: ['A', '5', '10', '11', '13', '16', '26'],
    mksCamerasCount: 4,
    isLit: true,
    safetyNote: 'Osvětlený dopravní uzel pod dohledem kamer.'
  },

  // === METRO B ===
  {
    id: 'stop-andel',
    name: 'Anděl',
    lat: 50.0708,
    lng: 14.4036,
    type: 'metro',
    lines: ['B', '4', '5', '7', '9', '10', '12', '15', '16', '20', '21'],
    mksCamerasCount: 6,
    isLit: true,
    safetyNote: 'Silně osvětlená křižovatka s rozsáhlým kamerovým systémem.'
  },
  {
    id: 'stop-smichovske-nadrazi',
    name: 'Smíchovské nádraží',
    lat: 50.0616,
    lng: 14.4086,
    type: 'metro',
    lines: ['B', '4', '5', '12', '20'],
    mksCamerasCount: 4,
    isLit: true,
    safetyNote: 'Terminál s kamerami PČR a DPP.'
  },
  {
    id: 'stop-karlovo-namesti',
    name: 'Karlovo náměstí',
    lat: 50.0762,
    lng: 14.4194,
    type: 'metro',
    lines: ['B', '2', '3', '4', '6', '10', '14', '16', '18', '22', '23', '24'],
    mksCamerasCount: 5,
    isLit: true,
    safetyNote: 'Osvětlený vestibul a hlavní tramvajový uzel.'
  },
  {
    id: 'stop-narodni-trida',
    name: 'Národní třída',
    lat: 50.0813,
    lng: 14.4199,
    type: 'metro',
    lines: ['B', '2', '9', '18', '22', '23'],
    mksCamerasCount: 5,
    isLit: true,
    safetyNote: 'Centrální zastávka s nepřetržitým dohledem.'
  },
  {
    id: 'stop-namesti-republiky',
    name: 'Náměstí Republiky',
    lat: 50.0880,
    lng: 14.4282,
    type: 'metro',
    lines: ['B', '6', '8', '15', '26'],
    mksCamerasCount: 5,
    isLit: true,
    safetyNote: 'Pěší zóna pod trvalým kamerovým dohledem.'
  },
  {
    id: 'stop-florenc',
    name: 'Florenc',
    lat: 50.0905,
    lng: 14.4390,
    type: 'metro',
    lines: ['B', 'C', '3', '8', '24'],
    mksCamerasCount: 5,
    isLit: true,
    safetyNote: 'Vestibul se stanicí policie a stálou ostrahou.'
  },
  {
    id: 'stop-krizikova',
    name: 'Křižíkova',
    lat: 50.0929,
    lng: 14.4517,
    type: 'metro',
    lines: ['B', '3', '8', '24'],
    mksCamerasCount: 3,
    isLit: true,
    safetyNote: 'Osvětlený karlínský koridor s kamerami.'
  },
  {
    id: 'stop-palmovka',
    name: 'Palmovka',
    lat: 50.1038,
    lng: 14.4749,
    type: 'metro',
    lines: ['B', '1', '3', '6', '8', '10', '16', '24', '25'],
    mksCamerasCount: 4,
    isLit: true,
    safetyNote: 'Dopravní terminál s městským kamerovým systémem.'
  },

  // === METRO C ===
  {
    id: 'stop-nadrazi-holesovice',
    name: 'Nádraží Holešovice',
    lat: 50.1088,
    lng: 14.4397,
    type: 'metro',
    lines: ['C', '6', '12', '17'],
    mksCamerasCount: 4,
    isLit: true,
    safetyNote: 'Terminál s kamerami DPP.'
  },
  {
    id: 'stop-vltavska',
    name: 'Vltavská',
    lat: 50.0994,
    lng: 14.4384,
    type: 'metro',
    lines: ['C', '1', '12', '14', '25'],
    mksCamerasCount: 3,
    isLit: true,
    safetyNote: 'Osvětlená stanice s provozem tramvají.'
  },
  {
    id: 'stop-hlavni-nadrazi',
    name: 'Hlavní nádraží',
    lat: 50.0830,
    lng: 14.4352,
    type: 'metro',
    lines: ['C', '5', '9', '15', '26'],
    mksCamerasCount: 6,
    isLit: true,
    safetyNote: 'Vestibul se stálou přítomností PČR a ostrahy.'
  },
  {
    id: 'stop-ip-pavlova',
    name: 'I. P. Pavlova',
    lat: 50.0754,
    lng: 14.4299,
    type: 'metro',
    lines: ['C', '4', '6', '10', '11', '13', '16', '22', '23'],
    mksCamerasCount: 6,
    isLit: true,
    safetyNote: 'Frekventovaný dopravní uzel pod trvalým dohledem MKS.'
  },
  {
    id: 'stop-vysehrad',
    name: 'Vyšehrad',
    lat: 50.0629,
    lng: 14.4306,
    type: 'metro',
    lines: ['C'],
    mksCamerasCount: 3,
    isLit: true,
    safetyNote: 'Přehledný vestibul u Kongresového centra.'
  },
  {
    id: 'stop-prazskeho-povstani',
    name: 'Pražského povstání',
    lat: 50.0563,
    lng: 14.4343,
    type: 'metro',
    lines: ['C', '18', '19'],
    mksCamerasCount: 3,
    isLit: true,
    safetyNote: 'Osvětlená stanice s přímým napojením na tramvaj.'
  },
  {
    id: 'stop-pankrac',
    name: 'Pankrác',
    lat: 50.0510,
    lng: 14.4395,
    type: 'metro',
    lines: ['C', '19', '188'],
    mksCamerasCount: 4,
    isLit: true,
    safetyNote: 'Moderní vestibul propojený s obchodním centrem a ostrahou.'
  },
  {
    id: 'stop-budejovicka',
    name: 'Budějovická',
    lat: 50.0444,
    lng: 14.4488,
    type: 'metro',
    lines: ['C', '118', '124', '170'],
    mksCamerasCount: 4,
    isLit: true,
    safetyNote: 'Osvětlené náměstí s kamerami MKS.'
  },

  // === TRAMVAJOVÉ & AUTOBUSOVÉ ZASTÁVKY (PRAHA 1–10) ===
  {
    id: 'stop-vaclavske-namesti',
    name: 'Václavské náměstí',
    lat: 50.0819,
    lng: 14.4267,
    type: 'tram',
    lines: ['3', '5', '6', '9', '14', '24'],
    mksCamerasCount: 5,
    isLit: true,
    safetyNote: 'Centrální osvětlený bulvár s MKS kamerami.'
  },
  {
    id: 'stop-lazarska',
    name: 'Lazarská',
    lat: 50.0785,
    lng: 14.4216,
    type: 'tram',
    lines: ['3', '5', '6', '9', '14', '24'],
    mksCamerasCount: 4,
    isLit: true,
    safetyNote: 'Centrální tramvajový uzel s nepřetržitým dohledem.'
  },
  {
    id: 'stop-myslikova',
    name: 'Myslíkova',
    lat: 50.0775,
    lng: 14.4167,
    type: 'tram',
    lines: ['5'],
    mksCamerasCount: 2,
    isLit: true,
    safetyNote: 'Osvětlená zastávka v širším centru.'
  },
  {
    id: 'stop-palackeho-namesti',
    name: 'Palackého náměstí',
    lat: 50.0725,
    lng: 14.4142,
    type: 'tram',
    lines: ['2', '3', '4', '7', '10', '16', '17', '21'],
    mksCamerasCount: 4,
    isLit: true,
    safetyNote: 'Významný nábřežní uzel s veřejným osvětlením a kamerami.'
  },
  {
    id: 'stop-vyton',
    name: 'Výtoň',
    lat: 50.0672,
    lng: 14.4152,
    type: 'tram',
    lines: ['2', '3', '7', '17', '21'],
    mksCamerasCount: 3,
    isLit: true,
    safetyNote: 'Osvětlená nábřežní zastávka s přechody se semafory.'
  },
  {
    id: 'stop-albertov',
    name: 'Albertov',
    lat: 50.0679,
    lng: 14.4209,
    type: 'tram',
    lines: ['7', '14', '18', '24'],
    mksCamerasCount: 2,
    isLit: true,
    safetyNote: 'Univerzitní čtvrť s řízeným přechodem.'
  },
  {
    id: 'stop-ostrcilovo-namesti',
    name: 'Ostrčilovo náměstí',
    lat: 50.0652,
    lng: 14.4241,
    type: 'tram',
    lines: ['7', '14', '18', '24'],
    mksCamerasCount: 2,
    isLit: true,
    safetyNote: 'Osvětlené náměstí v Nuslích.'
  },
  {
    id: 'stop-svatoplukova',
    name: 'Svatoplukova',
    lat: 50.0637,
    lng: 14.4283,
    type: 'tram',
    lines: ['7', '14', '18', '24'],
    mksCamerasCount: 1,
    isLit: true,
    safetyNote: 'Osvětlený chodník podél Sekaninovy.'
  },
  {
    id: 'stop-divadlo-na-fidlovacce',
    name: 'Divadlo Na Fidlovačce',
    lat: 50.0639,
    lng: 14.4355,
    type: 'tram',
    lines: ['7', '14', '18', '24'],
    mksCamerasCount: 2,
    isLit: true,
    safetyNote: 'Přehledná zastávka u parku Fidlovačka.'
  },
  {
    id: 'stop-namesti-bratri-synku',
    name: 'Náměstí Bratří Synků',
    lat: 50.0626,
    lng: 14.4414,
    type: 'tram',
    lines: ['11', '14', '18', '19'],
    mksCamerasCount: 3,
    isLit: true,
    safetyNote: 'Nuselský uzel pod dohledem městských kamer.'
  },
  {
    id: 'stop-otakarova',
    name: 'Otakarova',
    lat: 50.0644,
    lng: 14.4417,
    type: 'tram',
    lines: ['6', '7', '11', '14', '18', '19', '24'],
    mksCamerasCount: 3,
    isLit: true,
    safetyNote: 'Osvětlený přestupní bod s kamerovým pokrytím.'
  },
  {
    id: 'stop-nadrazi-vrsovice',
    name: 'Nádraží Vršovice',
    lat: 50.0667,
    lng: 14.4470,
    type: 'tram',
    lines: ['6', '7', '24'],
    mksCamerasCount: 3,
    isLit: true,
    safetyNote: 'Zastávka u vlakové stanice se stálým pohybem lidí.'
  },
  {
    id: 'stop-bohemians',
    name: 'Bohemians',
    lat: 50.0681,
    lng: 14.4557,
    type: 'tram',
    lines: ['6', '7', '24', '135'],
    mksCamerasCount: 3,
    isLit: true,
    safetyNote: 'Freventovaná zastávka ve Vršovicích s kamerami MKS.'
  },
  {
    id: 'stop-koh-i-noor',
    name: 'Koh-i-noor',
    lat: 50.0694,
    lng: 14.4628,
    type: 'tram',
    lines: ['6', '7', '22', '24', '135'],
    mksCamerasCount: 3,
    isLit: true,
    safetyNote: 'Hlavní křižovatka ve Vršovicích se světelnými přechody.'
  },
  {
    id: 'stop-kubanske-namesti',
    name: 'Kubánské náměstí',
    lat: 50.0706,
    lng: 14.4778,
    type: 'tram',
    lines: ['4', '6', '7', '22', '24'],
    mksCamerasCount: 3,
    isLit: true,
    safetyNote: 'Osvětlené náměstí s kamerami a provozem.'
  },
  {
    id: 'stop-bruselska',
    name: 'Bruselská',
    lat: 50.0725,
    lng: 14.4328,
    type: 'tram',
    lines: ['6', '11', '13'],
    mksCamerasCount: 2,
    isLit: true,
    safetyNote: 'Osvětlená ulice Bělehradská v blízkosti ZŠ.'
  },
  {
    id: 'stop-jana-masaryka',
    name: 'Jana Masaryka',
    lat: 50.0724,
    lng: 14.4426,
    type: 'tram',
    lines: ['4', '13', '22', '135'],
    mksCamerasCount: 2,
    isLit: true,
    safetyNote: 'Osvětlený koridor Francouzská s řízeným přechodem.'
  },
  {
    id: 'stop-krymska',
    name: 'Krymská',
    lat: 50.0715,
    lng: 14.4468,
    type: 'tram',
    lines: ['4', '13', '22', '135'],
    mksCamerasCount: 2,
    isLit: true,
    safetyNote: 'Živá ulice s aktivními provozy a dobrým osvětlením.'
  },
  {
    id: 'stop-ruska',
    name: 'Ruská',
    lat: 50.0701,
    lng: 14.4519,
    type: 'tram',
    lines: ['4', '13', '22'],
    mksCamerasCount: 2,
    isLit: true,
    safetyNote: 'Hlavní třída Moskevská s osvětlenými chodníky.'
  },
  {
    id: 'stop-orionka',
    name: 'Orionka',
    lat: 50.0757,
    lng: 14.4534,
    type: 'tram',
    lines: ['10', '16'],
    mksCamerasCount: 2,
    isLit: true,
    safetyNote: 'Osvětlená zastávka na Korunní.'
  },
  {
    id: 'stop-sumavska',
    name: 'Šumavská',
    lat: 50.0757,
    lng: 14.4442,
    type: 'tram',
    lines: ['10', '16'],
    mksCamerasCount: 2,
    isLit: true,
    safetyNote: 'Hlavní koridor Korunní s chodníkem a semafory.'
  },
  {
    id: 'stop-vinohradska-trznice',
    name: 'Vinohradská tržnice',
    lat: 50.0772,
    lng: 14.4414,
    type: 'tram',
    lines: ['11', '13'],
    mksCamerasCount: 2,
    isLit: true,
    safetyNote: 'Osvětlený bulvár Vinohradská.'
  },
  {
    id: 'stop-italska',
    name: 'Italská',
    lat: 50.0779,
    lng: 14.4368,
    type: 'tram',
    lines: ['11', '13'],
    mksCamerasCount: 2,
    isLit: true,
    safetyNote: 'Osvětlená zastávka nad náměstím Míru.'
  },
  {
    id: 'stop-olsanske-namesti',
    name: 'Olšanské náměstí',
    lat: 50.0825,
    lng: 14.4555,
    type: 'tram',
    lines: ['5', '9', '15', '26'],
    mksCamerasCount: 3,
    isLit: true,
    safetyNote: 'Žižkovský přestupní bod se světelným přechodem.'
  },
  {
    id: 'stop-lipanska',
    name: 'Lipanská',
    lat: 50.0836,
    lng: 14.4494,
    type: 'tram',
    lines: ['5', '9', '15', '26'],
    mksCamerasCount: 2,
    isLit: true,
    safetyNote: 'Osvětlená Seifertova třída u ZŠ.'
  },
  {
    id: 'stop-husinecka',
    name: 'Husinecká',
    lat: 50.0846,
    lng: 14.4437,
    type: 'tram',
    lines: ['5', '9', '15', '26'],
    mksCamerasCount: 2,
    isLit: true,
    safetyNote: 'Zastávka u VŠE s vysokou frekvencí chodců.'
  },
  {
    id: 'stop-ujezd',
    name: 'Újezd',
    lat: 50.0815,
    lng: 14.4046,
    type: 'tram',
    lines: ['9', '12', '15', '20', '22', '23'],
    mksCamerasCount: 4,
    isLit: true,
    safetyNote: 'Bezpečná křižovatka u Petřína se světelnými přechody.'
  },
  {
    id: 'stop-arbesovo-namesti',
    name: 'Arbesovo náměstí',
    lat: 50.0757,
    lng: 14.4043,
    type: 'tram',
    lines: ['9', '12', '15', '20'],
    mksCamerasCount: 3,
    isLit: true,
    safetyNote: 'Osvětlené náměstí na Smíchově s MKS dohledem.'
  },
  {
    id: 'stop-pohorelec',
    name: 'Pohořelec',
    lat: 50.0878,
    lng: 14.3894,
    type: 'tram',
    lines: ['22', '23'],
    mksCamerasCount: 3,
    isLit: true,
    safetyNote: 'Turisticky živá a osvětlená zastávka nad Petřínem.'
  },
  {
    id: 'stop-malovanka',
    name: 'Malovanka',
    lat: 50.0853,
    lng: 14.3802,
    type: 'tram',
    lines: ['22', '23', '25', '143', '149'],
    mksCamerasCount: 2,
    isLit: true,
    safetyNote: 'Přestupní uzel u Bělohorské s veřejným osvětlením.'
  },
  {
    id: 'stop-stadion-strahov',
    name: 'Stadion Strahov',
    lat: 50.0778,
    lng: 14.3859,
    type: 'bus',
    lines: ['143', '149', '176', '191'],
    mksCamerasCount: 2,
    isLit: true,
    safetyNote: 'Autobusový terminál u studentských kolejí Strahov.'
  },
  {
    id: 'stop-svandovo-divadlo',
    name: 'Švandovo divadlo',
    lat: 50.0785,
    lng: 14.4063,
    type: 'tram',
    lines: ['9', '12', '15', '20', '176'],
    mksCamerasCount: 2,
    isLit: true,
    safetyNote: 'Osvětlená třída Štefánikova s řízeným přechodem.'
  },
  {
    id: 'stop-stepanska',
    name: 'Štěpánská',
    lat: 50.0761,
    lng: 14.4256,
    type: 'tram',
    lines: ['4', '6', '10', '16', '22', '23'],
    mksCamerasCount: 3,
    isLit: true,
    safetyNote: 'Osvětlená Ječná ulice u školních budov.'
  },
  {
    id: 'stop-narodni-divadlo',
    name: 'Národní divadlo',
    lat: 50.0811,
    lng: 14.4143,
    type: 'tram',
    lines: ['2', '9', '17', '18', '22', '23'],
    mksCamerasCount: 5,
    isLit: true,
    safetyNote: 'Centrální lokalita se stálým kamerovým dohledem.'
  }
];

/**
 * Uspořádané sekvence zastávek pro jednotlivé linky pražské MHD (metro, tramvaje, autobusy),
 * aby trasa MHD vedla plynule přímo po reálném kolejovém/linkovém koridoru bez automobilových objížděk v jednosměrkách.
 */
export const LINE_STOP_SEQUENCES: Record<string, string[]> = {
  A: ['stop-dejvicka', 'stop-hradcanska', 'stop-malostranska', 'stop-staromestska', 'stop-mustek', 'stop-muzeum', 'stop-namesti-miru', 'stop-jiriho-z-podebrad', 'stop-flora', 'stop-zelivskeho'],
  B: ['stop-smichovske-nadrazi', 'stop-andel', 'stop-karlovo-namesti', 'stop-narodni-trida', 'stop-mustek', 'stop-namesti-republiky', 'stop-florenc', 'stop-krizikova', 'stop-palmovka'],
  C: ['stop-nadrazi-holesovice', 'stop-vltavska', 'stop-florenc', 'stop-hlavni-nadrazi', 'stop-muzeum', 'stop-ip-pavlova', 'stop-vysehrad', 'stop-prazskeho-povstani', 'stop-pankrac', 'stop-budejovicka'],
  '1': ['stop-hradcanska', 'stop-vltavska', 'stop-palmovka'],
  '2': ['stop-vyton', 'stop-palackeho-namesti', 'stop-karlovo-namesti', 'stop-narodni-trida', 'stop-narodni-divadlo', 'stop-staromestska', 'stop-malostranska'],
  '3': ['stop-vyton', 'stop-palackeho-namesti', 'stop-karlovo-namesti', 'stop-lazarska', 'stop-vaclavske-namesti', 'stop-mustek', 'stop-florenc', 'stop-krizikova', 'stop-palmovka'],
  '4': ['stop-smichovske-nadrazi', 'stop-andel', 'stop-palackeho-namesti', 'stop-karlovo-namesti', 'stop-stepanska', 'stop-ip-pavlova', 'stop-namesti-miru', 'stop-jana-masaryka', 'stop-krymska', 'stop-ruska', 'stop-kubanske-namesti'],
  '5': ['stop-smichovske-nadrazi', 'stop-andel', 'stop-myslikova', 'stop-lazarska', 'stop-vaclavske-namesti', 'stop-mustek', 'stop-hlavni-nadrazi', 'stop-husinecka', 'stop-lipanska', 'stop-olsanske-namesti', 'stop-flora', 'stop-zelivskeho'],
  '6': ['stop-kubanske-namesti', 'stop-koh-i-noor', 'stop-bohemians', 'stop-nadrazi-vrsovice', 'stop-otakarova', 'stop-bruselska', 'stop-ip-pavlova', 'stop-stepanska', 'stop-karlovo-namesti', 'stop-lazarska', 'stop-vaclavske-namesti', 'stop-mustek', 'stop-namesti-republiky', 'stop-nadrazi-holesovice', 'stop-palmovka'],
  '7': ['stop-andel', 'stop-palackeho-namesti', 'stop-vyton', 'stop-albertov', 'stop-ostrcilovo-namesti', 'stop-svatoplukova', 'stop-divadlo-na-fidlovacce', 'stop-otakarova', 'stop-nadrazi-vrsovice', 'stop-bohemians', 'stop-koh-i-noor', 'stop-kubanske-namesti'],
  '8': ['stop-hradcanska', 'stop-namesti-republiky', 'stop-florenc', 'stop-krizikova', 'stop-palmovka'],
  '9': ['stop-andel', 'stop-arbesovo-namesti', 'stop-svandovo-divadlo', 'stop-ujezd', 'stop-narodni-divadlo', 'stop-narodni-trida', 'stop-lazarska', 'stop-vaclavske-namesti', 'stop-mustek', 'stop-hlavni-nadrazi', 'stop-husinecka', 'stop-lipanska', 'stop-olsanske-namesti'],
  '10': ['stop-andel', 'stop-palackeho-namesti', 'stop-karlovo-namesti', 'stop-stepanska', 'stop-ip-pavlova', 'stop-namesti-miru', 'stop-sumavska', 'stop-orionka', 'stop-flora', 'stop-zelivskeho', 'stop-palmovka'],
  '11': ['stop-namesti-bratri-synku', 'stop-otakarova', 'stop-bruselska', 'stop-ip-pavlova', 'stop-muzeum', 'stop-italska', 'stop-vinohradska-trznice', 'stop-jiriho-z-podebrad', 'stop-flora', 'stop-zelivskeho'],
  '12': ['stop-smichovske-nadrazi', 'stop-andel', 'stop-arbesovo-namesti', 'stop-svandovo-divadlo', 'stop-ujezd', 'stop-malostranska', 'stop-vltavska', 'stop-nadrazi-holesovice'],
  '13': ['stop-ruska', 'stop-krymska', 'stop-jana-masaryka', 'stop-bruselska', 'stop-ip-pavlova', 'stop-muzeum', 'stop-italska', 'stop-vinohradska-trznice', 'stop-jiriho-z-podebrad', 'stop-flora', 'stop-zelivskeho'],
  '14': ['stop-namesti-bratri-synku', 'stop-otakarova', 'stop-divadlo-na-fidlovacce', 'stop-svatoplukova', 'stop-ostrcilovo-namesti', 'stop-albertov', 'stop-karlovo-namesti', 'stop-lazarska', 'stop-vaclavske-namesti', 'stop-mustek', 'stop-vltavska'],
  '15': ['stop-andel', 'stop-arbesovo-namesti', 'stop-svandovo-divadlo', 'stop-ujezd', 'stop-malostranska', 'stop-namesti-republiky', 'stop-hlavni-nadrazi', 'stop-husinecka', 'stop-lipanska', 'stop-olsanske-namesti', 'stop-flora'],
  '16': ['stop-andel', 'stop-palackeho-namesti', 'stop-karlovo-namesti', 'stop-stepanska', 'stop-ip-pavlova', 'stop-namesti-miru', 'stop-sumavska', 'stop-orionka', 'stop-flora', 'stop-zelivskeho', 'stop-palmovka'],
  '17': ['stop-vyton', 'stop-palackeho-namesti', 'stop-narodni-divadlo', 'stop-staromestska', 'stop-nadrazi-holesovice'],
  '18': ['stop-prazskeho-povstani', 'stop-namesti-bratri-synku', 'stop-otakarova', 'stop-divadlo-na-fidlovacce', 'stop-svatoplukova', 'stop-ostrcilovo-namesti', 'stop-albertov', 'stop-karlovo-namesti', 'stop-narodni-trida', 'stop-narodni-divadlo', 'stop-staromestska', 'stop-malostranska', 'stop-hradcanska', 'stop-dejvicka'],
  '19': ['stop-pankrac', 'stop-prazskeho-povstani', 'stop-namesti-bratri-synku', 'stop-otakarova'],
  '20': ['stop-smichovske-nadrazi', 'stop-andel', 'stop-arbesovo-namesti', 'stop-svandovo-divadlo', 'stop-ujezd', 'stop-malostranska', 'stop-hradcanska', 'stop-dejvicka'],
  '21': ['stop-andel', 'stop-palackeho-namesti', 'stop-vyton'],
  '22': ['stop-malovanka', 'stop-pohorelec', 'stop-malostranska', 'stop-ujezd', 'stop-narodni-divadlo', 'stop-narodni-trida', 'stop-karlovo-namesti', 'stop-stepanska', 'stop-ip-pavlova', 'stop-namesti-miru', 'stop-jana-masaryka', 'stop-krymska', 'stop-ruska', 'stop-koh-i-noor', 'stop-kubanske-namesti'],
  '23': ['stop-malovanka', 'stop-pohorelec', 'stop-ujezd', 'stop-narodni-divadlo', 'stop-narodni-trida', 'stop-karlovo-namesti', 'stop-stepanska', 'stop-ip-pavlova'],
  '24': ['stop-kubanske-namesti', 'stop-koh-i-noor', 'stop-bohemians', 'stop-nadrazi-vrsovice', 'stop-otakarova', 'stop-divadlo-na-fidlovacce', 'stop-svatoplukova', 'stop-ostrcilovo-namesti', 'stop-albertov', 'stop-karlovo-namesti', 'stop-lazarska', 'stop-vaclavske-namesti', 'stop-mustek', 'stop-florenc', 'stop-krizikova', 'stop-palmovka'],
  '25': ['stop-malovanka', 'stop-hradcanska', 'stop-vltavska', 'stop-palmovka'],
  '26': ['stop-dejvicka', 'stop-hradcanska', 'stop-namesti-republiky', 'stop-hlavni-nadrazi', 'stop-husinecka', 'stop-lipanska', 'stop-olsanske-namesti', 'stop-zelivskeho'],
  '135': ['stop-koh-i-noor', 'stop-bohemians', 'stop-krymska', 'stop-jana-masaryka', 'stop-namesti-miru'],
  '143': ['stop-malovanka', 'stop-stadion-strahov'],
  '149': ['stop-malovanka', 'stop-stadion-strahov'],
  '176': ['stop-svandovo-divadlo', 'stop-stadion-strahov']
};
