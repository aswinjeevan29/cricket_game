import { IPL_SQUADS } from './ipl';

export type TeamCode = 'IND' | 'AUS' | 'ENG' | 'RSA' | 'NZ' | 'PAK' | 'SL' | 'WI' | keyof typeof IPL_SQUADS;
export const INTERNATIONAL_CODES:TeamCode[]=['IND','AUS','ENG','RSA','NZ','PAK','SL','WI'];
export const IPL_CODES:TeamCode[]=Object.keys(IPL_SQUADS) as TeamCode[];
export const TEAM_CODES:TeamCode[]=[...INTERNATIONAL_CODES,...IPL_CODES];
export const isIPL=(code:string)=>Object.hasOwn(IPL_SQUADS,code);
export const competitionTeams=(code:string):TeamCode[]=>isIPL(code)?IPL_CODES:INTERNATIONAL_CODES;

export type PlayerRole = 'BAT' | 'WK' | 'AR' | 'FAST' | 'SPIN';

export interface PlayerProfile {
  id: string;
  name: string;
  shortName: string; // e.g., "V. Kohli"
  backName: string;  // e.g., "KOHLI" (printed on jersey back)
  jerseyNumber: number;
  overseas?: boolean;
  role: PlayerRole;
  battingPower: number; // 0.85 - 1.15 multiplier
  timingBonus: number;  // 0.00 - 0.025s forgiveness
  bowlingSpeedKph: number; // baseline pace/flight
  skinTone: number; // hex
}

export interface TeamDefinition {
  code: TeamCode;
  name: string;
  nickname: string;
  primaryColor: number;     // Jersey base hex
  secondaryColor: number;   // Trim / stripes / helmet accent hex
  trouserColor: number;     // Trousers hex
  padColor: number;         // Batting pads hex
  primaryCss: string;       // CSS hex for HUD accents
  secondaryCss: string;
  flagColors: [string, string, string];
  players: PlayerProfile[];
  squad?: PlayerProfile[];
}

function franchises() {
  const teams = {} as Record<keyof typeof IPL_SQUADS,TeamDefinition>;
  for(const code of Object.keys(IPL_SQUADS) as (keyof typeof IPL_SQUADS)[]) {
    const {name,primary,secondary,players}=IPL_SQUADS[code];
    const primaryColor=parseInt(primary.slice(1),16), secondaryColor=parseInt(secondary.slice(1),16);
    const squad=players.map(([key,full,role,number,overseas],i):PlayerProfile=>{
      const last=full.includes(' de ')?full.slice(full.indexOf(' de ')+1):full.split(' ').at(-1)!;
      const bowling=role==='FAST'||role==='SPIN';
      return {
        id:'ipl-'+key, name:full, shortName:full[0]+'. '+last, backName:last.toUpperCase(),
        jerseyNumber:number??(i+1), role, overseas,
        battingPower:bowling?.9:role==='AR'?1.01:1.08,
        timingBonus:bowling?.005:.016,
        bowlingSpeedKph:role==='SPIN'?88:role==='FAST'?141:126,
        skinTone:[0xaa6c47,0xc98b64,0x894c31,0xba7952][i%4],
      };
    });
    teams[code]={code,name,nickname:code,primaryColor,secondaryColor,
      primaryCss:primary,secondaryCss:secondary,flagColors:[primary,secondary,primary],
      trouserColor:['SRH','RR','RCB'].includes(code)?secondaryColor:primaryColor,
      padColor:primaryColor,players:squad.slice(0,11),squad};
  }
  return teams;
}

export const TEAMS: Record<TeamCode, TeamDefinition> = {
  ...franchises(),
  IND: {
    code: 'IND',
    name: 'India',
    nickname: 'Men in Blue',
    primaryColor: 0x0b4ea2,
    secondaryColor: 0xf47a20,
    trouserColor: 0x083878,
    padColor: 0x0c428a,
    primaryCss: '#0b4ea2',
    secondaryCss: '#f47a20',
    flagColors: ['#FF9933', '#FFFFFF', '#138808'],
    players: [
      { id: 'ind_rohit', name: 'Rohit Sharma', shortName: 'R. Sharma', backName: 'ROHIT', jerseyNumber: 45, role: 'BAT', battingPower: 1.12, timingBonus: 0.02, bowlingSpeedKph: 105, skinTone: 0xb9825c },
      { id: 'ind_jaiswal', name: 'Yashasvi Jaiswal', shortName: 'Y. Jaiswal', backName: 'JAISWAL', jerseyNumber: 64, role: 'BAT', battingPower: 1.08, timingBonus: 0.015, bowlingSpeedKph: 98, skinTone: 0xc28a62 },
      { id: 'ind_kohli', name: 'Virat Kohli', shortName: 'V. Kohli', backName: 'KOHLI', jerseyNumber: 18, role: 'BAT', battingPower: 1.13, timingBonus: 0.024, bowlingSpeedKph: 112, skinTone: 0xbc8660 },
      { id: 'ind_shreyas', name: 'Shreyas Iyer', shortName: 'S. Iyer', backName: 'SHREYAS', jerseyNumber: 96, role: 'BAT', battingPower: 1.07, timingBonus: 0.015, bowlingSpeedKph: 102, skinTone: 0xb37b56 },
      { id: 'ind_sky', name: 'Suryakumar Yadav', shortName: 'S. Yadav', backName: 'SURYA', jerseyNumber: 63, role: 'BAT', battingPower: 1.11, timingBonus: 0.018, bowlingSpeedKph: 100, skinTone: 0xad744e },
      { id: 'ind_pant', name: 'Rishabh Pant', shortName: 'R. Pant', backName: 'RISHABH', jerseyNumber: 17, role: 'WK', battingPower: 1.10, timingBonus: 0.014, bowlingSpeedKph: 95, skinTone: 0xc18a65 },
      { id: 'ind_hardik', name: 'Hardik Pandya', shortName: 'H. Pandya', backName: 'HARDIK', jerseyNumber: 33, role: 'AR', battingPower: 1.12, timingBonus: 0.012, bowlingSpeedKph: 138, skinTone: 0xa46d49 },
      { id: 'ind_axar', name: 'Axar Patel', shortName: 'A. Patel', backName: 'AXAR', jerseyNumber: 20, role: 'AR', battingPower: 0.99, timingBonus: 0.01, bowlingSpeedKph: 90, skinTone: 0xb57c55 },
      { id: 'ind_kuldeep', name: 'Kuldeep Yadav', shortName: 'K. Yadav', backName: 'KULDEEP', jerseyNumber: 23, role: 'SPIN', battingPower: 0.88, timingBonus: 0.005, bowlingSpeedKph: 84, skinTone: 0xb9825a },
      { id: 'ind_bumrah', name: 'Jasprit Bumrah', shortName: 'J. Bumrah', backName: 'BUMRAH', jerseyNumber: 93, role: 'FAST', battingPower: 0.90, timingBonus: 0.006, bowlingSpeedKph: 147, skinTone: 0xb78159 },
      { id: 'ind_arshdeep', name: 'Arshdeep Singh', shortName: 'A. Singh', backName: 'ARSHDEEP', jerseyNumber: 2, role: 'FAST', battingPower: 0.86, timingBonus: 0.004, bowlingSpeedKph: 139, skinTone: 0xbf8a62 },
    ],
  },
  AUS: {
    code: 'AUS',
    name: 'Australia',
    nickname: 'Aussies',
    primaryColor: 0xf4c40e,
    secondaryColor: 0x0b5d3b,
    trouserColor: 0x0b5d3b,
    padColor: 0x0b5d3b,
    primaryCss: '#d9a900',
    secondaryCss: '#0b5d3b',
    flagColors: ['#00008B', '#FF0000', '#FFD700'],
    players: [
      { id: 'aus_head', name: 'Travis Head', shortName: 'T. Head', backName: 'HEAD', jerseyNumber: 62, role: 'BAT', battingPower: 1.13, timingBonus: 0.018, bowlingSpeedKph: 92, skinTone: 0xe3b896 },
      { id: 'aus_marsh', name: 'Mitchell Marsh', shortName: 'M. Marsh', backName: 'MARSH', jerseyNumber: 8, role: 'AR', battingPower: 1.10, timingBonus: 0.015, bowlingSpeedKph: 133, skinTone: 0xe0b594 },
      { id: 'aus_smith', name: 'Steve Smith', shortName: 'S. Smith', backName: 'SMITH', jerseyNumber: 49, role: 'BAT', battingPower: 1.09, timingBonus: 0.022, bowlingSpeedKph: 88, skinTone: 0xe6be9e },
      { id: 'aus_marnus', name: 'Marnus Labuschagne', shortName: 'M. Labuschagne', backName: 'LABUSCHAGNE', jerseyNumber: 33, role: 'BAT', battingPower: 1.05, timingBonus: 0.018, bowlingSpeedKph: 120, skinTone: 0xe5bc9b },
      { id: 'aus_inglis', name: 'Josh Inglis', shortName: 'J. Inglis', backName: 'INGLIS', jerseyNumber: 48, role: 'WK', battingPower: 1.06, timingBonus: 0.014, bowlingSpeedKph: 95, skinTone: 0xe0b491 },
      { id: 'aus_david', name: 'Tim David', shortName: 'T. David', backName: 'DAVID', jerseyNumber: 85, role: 'BAT', battingPower: 1.14, timingBonus: 0.012, bowlingSpeedKph: 100, skinTone: 0xd9ae8b },
      { id: 'aus_green', name: 'Cameron Green', shortName: 'C. Green', backName: 'GREEN', jerseyNumber: 42, role: 'AR', battingPower: 1.07, timingBonus: 0.012, bowlingSpeedKph: 141, skinTone: 0xe4ba99 },
      { id: 'aus_cummins', name: 'Pat Cummins', shortName: 'P. Cummins', backName: 'CUMMINS', jerseyNumber: 30, role: 'FAST', battingPower: 0.96, timingBonus: 0.01, bowlingSpeedKph: 145, skinTone: 0xdfb28f },
      { id: 'aus_starc', name: 'Mitchell Starc', shortName: 'M. Starc', backName: 'STARC', jerseyNumber: 56, role: 'FAST', battingPower: 0.94, timingBonus: 0.008, bowlingSpeedKph: 149, skinTone: 0xe2b693 },
      { id: 'aus_hazlewood', name: 'Josh Hazlewood', shortName: 'J. Hazlewood', backName: 'HAZLEWOOD', jerseyNumber: 38, role: 'FAST', battingPower: 0.86, timingBonus: 0.004, bowlingSpeedKph: 140, skinTone: 0xe3b998 },
      { id: 'aus_zampa', name: 'Adam Zampa', shortName: 'A. Zampa', backName: 'ZAMPA', jerseyNumber: 88, role: 'SPIN', battingPower: 0.86, timingBonus: 0.004, bowlingSpeedKph: 87, skinTone: 0xdcb18e },
    ],
  },
  ENG: {
    code: 'ENG',
    name: 'England',
    nickname: 'Three Lions',
    primaryColor: 0xc21e33,
    secondaryColor: 0x10294e,
    trouserColor: 0x10294e,
    padColor: 0x10294e,
    primaryCss: '#c21e33',
    secondaryCss: '#10294e',
    flagColors: ['#FFFFFF', '#CE1126', '#10294E'],
    players: [
      { id: 'eng_salt', name: 'Phil Salt', shortName: 'P. Salt', backName: 'SALT', jerseyNumber: 61, role: 'WK', battingPower: 1.11, timingBonus: 0.016, bowlingSpeedKph: 95, skinTone: 0xe4ba99 },
      { id: 'eng_duckett', name: 'Ben Duckett', shortName: 'B. Duckett', backName: 'DUCKETT', jerseyNumber: 17, role: 'BAT', battingPower: 1.07, timingBonus: 0.018, bowlingSpeedKph: 90, skinTone: 0xe6bf9f },
      { id: 'eng_buttler', name: 'Jos Buttler', shortName: 'J. Buttler', backName: 'BUTTLER', jerseyNumber: 63, role: 'BAT', battingPower: 1.13, timingBonus: 0.02, bowlingSpeedKph: 92, skinTone: 0xe2b693 },
      { id: 'eng_root', name: 'Joe Root', shortName: 'J. Root', backName: 'ROOT', jerseyNumber: 66, role: 'BAT', battingPower: 1.08, timingBonus: 0.024, bowlingSpeedKph: 89, skinTone: 0xe5be9e },
      { id: 'eng_brook', name: 'Harry Brook', shortName: 'H. Brook', backName: 'BROOK', jerseyNumber: 88, role: 'BAT', battingPower: 1.12, timingBonus: 0.018, bowlingSpeedKph: 118, skinTone: 0xe5bc9a },
      { id: 'eng_livingstone', name: 'Liam Livingstone', shortName: 'L. Livingstone', backName: 'LIVINGSTONE', jerseyNumber: 23, role: 'AR', battingPower: 1.12, timingBonus: 0.012, bowlingSpeedKph: 90, skinTone: 0xdfb28f },
      { id: 'eng_jacks', name: 'Will Jacks', shortName: 'W. Jacks', backName: 'JACKS', jerseyNumber: 22, role: 'AR', battingPower: 1.07, timingBonus: 0.013, bowlingSpeedKph: 91, skinTone: 0xe3b997 },
      { id: 'eng_carse', name: 'Brydon Carse', shortName: 'B. Carse', backName: 'CARSE', jerseyNumber: 92, role: 'FAST', battingPower: 0.94, timingBonus: 0.008, bowlingSpeedKph: 144, skinTone: 0xe2b694 },
      { id: 'eng_archer', name: 'Jofra Archer', shortName: 'J. Archer', backName: 'ARCHER', jerseyNumber: 22, role: 'FAST', battingPower: 0.93, timingBonus: 0.007, bowlingSpeedKph: 150, skinTone: 0x6b442b },
      { id: 'eng_wood', name: 'Mark Wood', shortName: 'M. Wood', backName: 'WOOD', jerseyNumber: 33, role: 'FAST', battingPower: 0.89, timingBonus: 0.005, bowlingSpeedKph: 152, skinTone: 0xe5be9c },
      { id: 'eng_rashid', name: 'Adil Rashid', shortName: 'A. Rashid', backName: 'RASHID', jerseyNumber: 95, role: 'SPIN', battingPower: 0.88, timingBonus: 0.006, bowlingSpeedKph: 85, skinTone: 0xb9825c },
    ],
  },
  RSA: {
    code: 'RSA',
    name: 'South Africa',
    nickname: 'Proteas',
    primaryColor: 0x0a6b3d,
    secondaryColor: 0xf4c40e,
    trouserColor: 0x084f2d,
    padColor: 0x0a6b3d,
    primaryCss: '#0a6b3d',
    secondaryCss: '#f4c40e',
    flagColors: ['#007A4D', '#FFB612', '#DE3831'],
    players: [
      { id: 'sa_rickelton', name: 'Ryan Rickelton', shortName: 'R. Rickelton', backName: 'RICKELTON', jerseyNumber: 44, role: 'WK', battingPower: 1.07, timingBonus: 0.015, bowlingSpeedKph: 95, skinTone: 0xe3b997 },
      { id: 'sa_bavuma', name: 'Temba Bavuma', shortName: 'T. Bavuma', backName: 'BAVUMA', jerseyNumber: 11, role: 'BAT', battingPower: 1.03, timingBonus: 0.018, bowlingSpeedKph: 92, skinTone: 0x6a432b },
      { id: 'sa_markram', name: 'Aiden Markram', shortName: 'A. Markram', backName: 'MARKRAM', jerseyNumber: 4, role: 'BAT', battingPower: 1.09, timingBonus: 0.02, bowlingSpeedKph: 90, skinTone: 0xe2b694 },
      { id: 'sa_stubbs', name: 'Tristan Stubbs', shortName: 'T. Stubbs', backName: 'STUBBS', jerseyNumber: 30, role: 'BAT', battingPower: 1.11, timingBonus: 0.016, bowlingSpeedKph: 88, skinTone: 0xe5be9e },
      { id: 'sa_miller', name: 'David Miller', shortName: 'D. Miller', backName: 'MILLER', jerseyNumber: 10, role: 'BAT', battingPower: 1.13, timingBonus: 0.017, bowlingSpeedKph: 95, skinTone: 0xe0b491 },
      { id: 'sa_brevis', name: 'Dewald Brevis', shortName: 'D. Brevis', backName: 'BREVIS', jerseyNumber: 17, role: 'AR', battingPower: 1.08, timingBonus: 0.014, bowlingSpeedKph: 87, skinTone: 0xe3b896 },
      { id: 'sa_jansen', name: 'Marco Jansen', shortName: 'M. Jansen', backName: 'JANSEN', jerseyNumber: 70, role: 'AR', battingPower: 1.03, timingBonus: 0.01, bowlingSpeedKph: 144, skinTone: 0xe4bb99 },
      { id: 'sa_maharaj', name: 'Keshav Maharaj', shortName: 'K. Maharaj', backName: 'MAHARAJ', jerseyNumber: 16, role: 'SPIN', battingPower: 0.91, timingBonus: 0.008, bowlingSpeedKph: 86, skinTone: 0xb78159 },
      { id: 'sa_rabada', name: 'Kagiso Rabada', shortName: 'K. Rabada', backName: 'RABADA', jerseyNumber: 25, role: 'FAST', battingPower: 0.92, timingBonus: 0.006, bowlingSpeedKph: 148, skinTone: 0x5f3c26 },
      { id: 'sa_nortje', name: 'Anrich Nortje', shortName: 'A. Nortje', backName: 'NORTJE', jerseyNumber: 20, role: 'FAST', battingPower: 0.87, timingBonus: 0.004, bowlingSpeedKph: 151, skinTone: 0xe2b796 },
      { id: 'sa_ngidi', name: 'Lungi Ngidi', shortName: 'L. Ngidi', backName: 'NGIDI', jerseyNumber: 22, role: 'FAST', battingPower: 0.86, timingBonus: 0.004, bowlingSpeedKph: 141, skinTone: 0x623e27 },
    ],
  },
  NZ: {
    code: 'NZ',
    name: 'New Zealand',
    nickname: 'Black Caps',
    primaryColor: 0x161a1f,
    secondaryColor: 0x9aa4b2,
    trouserColor: 0x11151a,
    padColor: 0x1c2128,
    primaryCss: '#1e242c',
    secondaryCss: '#9aa4b2',
    flagColors: ['#00247D', '#FFFFFF', '#CC142B'],
    players: [
      { id: 'nz_conway', name: 'Devon Conway', shortName: 'D. Conway', backName: 'CONWAY', jerseyNumber: 88, role: 'WK', battingPower: 1.07, timingBonus: 0.02, bowlingSpeedKph: 95, skinTone: 0xe4bb99 },
      { id: 'nz_allen', name: 'Finn Allen', shortName: 'F. Allen', backName: 'ALLEN', jerseyNumber: 16, role: 'BAT', battingPower: 1.11, timingBonus: 0.013, bowlingSpeedKph: 92, skinTone: 0xe3b896 },
      { id: 'nz_williamson', name: 'Kane Williamson', shortName: 'K. Williamson', backName: 'WILLIAMSON', jerseyNumber: 22, role: 'BAT', battingPower: 1.09, timingBonus: 0.025, bowlingSpeedKph: 90, skinTone: 0xe5be9e },
      { id: 'nz_ravindra', name: 'Rachin Ravindra', shortName: 'R. Ravindra', backName: 'RAVINDRA', jerseyNumber: 8, role: 'AR', battingPower: 1.08, timingBonus: 0.018, bowlingSpeedKph: 89, skinTone: 0xb78159 },
      { id: 'nz_mitchell', name: 'Daryl Mitchell', shortName: 'D. Mitchell', backName: 'MITCHELL', jerseyNumber: 75, role: 'AR', battingPower: 1.08, timingBonus: 0.016, bowlingSpeedKph: 126, skinTone: 0xe2b694 },
      { id: 'nz_chapman', name: 'Mark Chapman', shortName: 'M. Chapman', backName: 'CHAPMAN', jerseyNumber: 80, role: 'BAT', battingPower: 1.05, timingBonus: 0.014, bowlingSpeedKph: 88, skinTone: 0xd0a27e },
      { id: 'nz_bracewell', name: 'Michael Bracewell', shortName: 'M. Bracewell', backName: 'BRACEWELL', jerseyNumber: 4, role: 'AR', battingPower: 1.05, timingBonus: 0.012, bowlingSpeedKph: 90, skinTone: 0xe4ba99 },
      { id: 'nz_santner', name: 'Mitchell Santner', shortName: 'M. Santner', backName: 'SANTNER', jerseyNumber: 74, role: 'SPIN', battingPower: 0.99, timingBonus: 0.012, bowlingSpeedKph: 88, skinTone: 0xe3b997 },
      { id: 'nz_henry', name: 'Matt Henry', shortName: 'M. Henry', backName: 'HENRY', jerseyNumber: 21, role: 'FAST', battingPower: 0.92, timingBonus: 0.008, bowlingSpeedKph: 141, skinTone: 0xe2b693 },
      { id: 'nz_ferguson', name: 'Lockie Ferguson', shortName: 'L. Ferguson', backName: 'FERGUSON', jerseyNumber: 69, role: 'FAST', battingPower: 0.88, timingBonus: 0.005, bowlingSpeedKph: 150, skinTone: 0xe3b896 },
      { id: 'nz_duffy', name: 'Jacob Duffy', shortName: 'J. Duffy', backName: 'DUFFY', jerseyNumber: 27, role: 'FAST', battingPower: 0.86, timingBonus: 0.004, bowlingSpeedKph: 138, skinTone: 0xe4ba98 },
    ],
  },
  PAK: {
    code: 'PAK',
    name: 'Pakistan',
    nickname: 'Shaheens',
    primaryColor: 0x0b5a2f,
    secondaryColor: 0xa4d65e,
    trouserColor: 0x084323,
    padColor: 0x0b5a2f,
    primaryCss: '#0b5a2f',
    secondaryCss: '#a4d65e',
    flagColors: ['#FFFFFF', '#01411C', '#A4D65E'],
    players: [
      { id: 'pak_fakhar', name: 'Fakhar Zaman', shortName: 'F. Zaman', backName: 'FAKHAR', jerseyNumber: 39, role: 'BAT', battingPower: 1.11, timingBonus: 0.016, bowlingSpeedKph: 95, skinTone: 0xc28f68 },
      { id: 'pak_ayub', name: 'Saim Ayub', shortName: 'S. Ayub', backName: 'SAIM', jerseyNumber: 63, role: 'BAT', battingPower: 1.07, timingBonus: 0.015, bowlingSpeedKph: 90, skinTone: 0xc4916a },
      { id: 'pak_babar', name: 'Babar Azam', shortName: 'B. Azam', backName: 'BABAR', jerseyNumber: 56, role: 'BAT', battingPower: 1.10, timingBonus: 0.024, bowlingSpeedKph: 94, skinTone: 0xc08c65 },
      { id: 'pak_salman', name: 'Salman Ali Agha', shortName: 'S. Agha', backName: 'SALMAN', jerseyNumber: 67, role: 'AR', battingPower: 1.05, timingBonus: 0.016, bowlingSpeedKph: 89, skinTone: 0xbc8860 },
      { id: 'pak_farhan', name: 'Sahibzada Farhan', shortName: 'S. Farhan', backName: 'FARHAN', jerseyNumber: 46, role: 'WK', battingPower: 1.06, timingBonus: 0.014, bowlingSpeedKph: 95, skinTone: 0xc4926c },
      { id: 'pak_shadab', name: 'Shadab Khan', shortName: 'S. Khan', backName: 'SHADAB', jerseyNumber: 7, role: 'AR', battingPower: 1.04, timingBonus: 0.012, bowlingSpeedKph: 87, skinTone: 0xbc8861 },
      { id: 'pak_faheem', name: 'Faheem Ashraf', shortName: 'F. Ashraf', backName: 'FAHEEM', jerseyNumber: 41, role: 'AR', battingPower: 1.00, timingBonus: 0.01, bowlingSpeedKph: 135, skinTone: 0xc28e66 },
      { id: 'pak_shaheen', name: 'Shaheen Afridi', shortName: 'S. Afridi', backName: 'SHAHEEN', jerseyNumber: 10, role: 'FAST', battingPower: 0.94, timingBonus: 0.008, bowlingSpeedKph: 147, skinTone: 0xd0a078 },
      { id: 'pak_naseem', name: 'Naseem Shah', shortName: 'N. Shah', backName: 'NASEEM', jerseyNumber: 71, role: 'FAST', battingPower: 0.90, timingBonus: 0.006, bowlingSpeedKph: 146, skinTone: 0xcb9b74 },
      { id: 'pak_rauf', name: 'Haris Rauf', shortName: 'H. Rauf', backName: 'RAUF', jerseyNumber: 97, role: 'FAST', battingPower: 0.87, timingBonus: 0.004, bowlingSpeedKph: 150, skinTone: 0xb9855e },
      { id: 'pak_abrar', name: 'Abrar Ahmed', shortName: 'A. Ahmed', backName: 'ABRAR', jerseyNumber: 40, role: 'SPIN', battingPower: 0.85, timingBonus: 0.004, bowlingSpeedKph: 85, skinTone: 0xc39068 },
    ],
  },
  SL: {
    code: 'SL',
    name: 'Sri Lanka',
    nickname: 'Lions',
    primaryColor: 0x102f7a,
    secondaryColor: 0xf4c40e,
    trouserColor: 0x0c245d,
    padColor: 0x102f7a,
    primaryCss: '#102f7a',
    secondaryCss: '#f4c40e',
    flagColors: ['#FFBE29', '#8D153A', '#00534E'],
    players: [
      { id: 'sl_nissanka', name: 'Pathum Nissanka', shortName: 'P. Nissanka', backName: 'NISSANKA', jerseyNumber: 18, role: 'BAT', battingPower: 1.08, timingBonus: 0.019, bowlingSpeedKph: 95, skinTone: 0x9f6b48 },
      { id: 'sl_mendis', name: 'Kusal Mendis', shortName: 'K. Mendis', backName: 'MENDIS', jerseyNumber: 13, role: 'WK', battingPower: 1.08, timingBonus: 0.016, bowlingSpeedKph: 95, skinTone: 0x9c6845 },
      { id: 'sl_kamindu', name: 'Kamindu Mendis', shortName: 'Km. Mendis', backName: 'KAMINDU', jerseyNumber: 21, role: 'AR', battingPower: 1.06, timingBonus: 0.017, bowlingSpeedKph: 88, skinTone: 0x9a6643 },
      { id: 'sl_asalanka', name: 'Charith Asalanka', shortName: 'C. Asalanka', backName: 'ASALANKA', jerseyNumber: 72, role: 'BAT', battingPower: 1.07, timingBonus: 0.016, bowlingSpeedKph: 89, skinTone: 0xa26d49 },
      { id: 'sl_shanaka', name: 'Dasun Shanaka', shortName: 'D. Shanaka', backName: 'SHANAKA', jerseyNumber: 7, role: 'AR', battingPower: 1.10, timingBonus: 0.014, bowlingSpeedKph: 132, skinTone: 0x9e6a47 },
      { id: 'sl_hasaranga', name: 'Wanindu Hasaranga', shortName: 'W. Hasaranga', backName: 'HASARANGA', jerseyNumber: 49, role: 'SPIN', battingPower: 1.02, timingBonus: 0.012, bowlingSpeedKph: 86, skinTone: 0x9b6644 },
      { id: 'sl_wellalage', name: 'Dunith Wellalage', shortName: 'D. Wellalage', backName: 'WELLALAGE', jerseyNumber: 9, role: 'AR', battingPower: 0.96, timingBonus: 0.01, bowlingSpeedKph: 89, skinTone: 0x9e6946 },
      { id: 'sl_theekshana', name: 'Maheesh Theekshana', shortName: 'M. Theekshana', backName: 'THEEKSHANA', jerseyNumber: 61, role: 'SPIN', battingPower: 0.87, timingBonus: 0.005, bowlingSpeedKph: 91, skinTone: 0x996542 },
      { id: 'sl_pathirana', name: 'Matheesha Pathirana', shortName: 'M. Pathirana', backName: 'PATHIRANA', jerseyNumber: 81, role: 'FAST', battingPower: 0.85, timingBonus: 0.004, bowlingSpeedKph: 149, skinTone: 0xa16c49 },
      { id: 'sl_chameera', name: 'Dushmantha Chameera', shortName: 'D. Chameera', backName: 'CHAMEERA', jerseyNumber: 5, role: 'FAST', battingPower: 0.88, timingBonus: 0.005, bowlingSpeedKph: 144, skinTone: 0x9c6844 },
      { id: 'sl_madushanka', name: 'Dilshan Madushanka', shortName: 'D. Madushanka', backName: 'MADUSHANKA', jerseyNumber: 98, role: 'FAST', battingPower: 0.86, timingBonus: 0.004, bowlingSpeedKph: 140, skinTone: 0x996542 },
    ],
  },
  WI: {
    code: 'WI',
    name: 'West Indies',
    nickname: 'Windies',
    primaryColor: 0x6f1a28,
    secondaryColor: 0xf0c24b,
    trouserColor: 0x51121c,
    padColor: 0x6f1a28,
    primaryCss: '#7d1e2e',
    secondaryCss: '#f0c24b',
    flagColors: ['#6F1A28', '#F0C24B', '#FFFFFF'],
    players: [
      { id: 'wi_king', name: 'Brandon King', shortName: 'B. King', backName: 'KING', jerseyNumber: 53, role: 'BAT', battingPower: 1.08, timingBonus: 0.015, bowlingSpeedKph: 95, skinTone: 0x633f28 },
      { id: 'wi_hope', name: 'Shai Hope', shortName: 'S. Hope', backName: 'HOPE', jerseyNumber: 4, role: 'WK', battingPower: 1.07, timingBonus: 0.02, bowlingSpeedKph: 95, skinTone: 0x6b452d },
      { id: 'wi_pooran', name: 'Nicholas Pooran', shortName: 'N. Pooran', backName: 'POORAN', jerseyNumber: 29, role: 'BAT', battingPower: 1.14, timingBonus: 0.018, bowlingSpeedKph: 95, skinTone: 0x8b5b3c },
      { id: 'wi_hetmyer', name: 'Shimron Hetmyer', shortName: 'S. Hetmyer', backName: 'HETMYER', jerseyNumber: 189, role: 'BAT', battingPower: 1.10, timingBonus: 0.014, bowlingSpeedKph: 92, skinTone: 0x734930 },
      { id: 'wi_powell', name: 'Rovman Powell', shortName: 'R. Powell', backName: 'POWELL', jerseyNumber: 52, role: 'BAT', battingPower: 1.13, timingBonus: 0.014, bowlingSpeedKph: 130, skinTone: 0x583622 },
      { id: 'wi_shepherd', name: 'Romario Shepherd', shortName: 'R. Shepherd', backName: 'SHEPHERD', jerseyNumber: 16, role: 'AR', battingPower: 1.09, timingBonus: 0.012, bowlingSpeedKph: 137, skinTone: 0x654029 },
      { id: 'wi_holder', name: 'Jason Holder', shortName: 'J. Holder', backName: 'HOLDER', jerseyNumber: 98, role: 'AR', battingPower: 1.03, timingBonus: 0.012, bowlingSpeedKph: 138, skinTone: 0x5d3b25 },
      { id: 'wi_hosein', name: 'Akeal Hosein', shortName: 'A. Hosein', backName: 'HOSEIN', jerseyNumber: 21, role: 'SPIN', battingPower: 0.94, timingBonus: 0.008, bowlingSpeedKph: 89, skinTone: 0x8e5d3e },
      { id: 'wi_motie', name: 'Gudakesh Motie', shortName: 'G. Motie', backName: 'MOTIE', jerseyNumber: 64, role: 'SPIN', battingPower: 0.90, timingBonus: 0.006, bowlingSpeedKph: 87, skinTone: 0x865638 },
      { id: 'wi_alzarri', name: 'Alzarri Joseph', shortName: 'A. Joseph', backName: 'JOSEPH', jerseyNumber: 8, role: 'FAST', battingPower: 0.90, timingBonus: 0.005, bowlingSpeedKph: 147, skinTone: 0x553420 },
      { id: 'wi_shamar', name: 'Shamar Joseph', shortName: 'Sh. Joseph', backName: 'S.JOSEPH', jerseyNumber: 70, role: 'FAST', battingPower: 0.87, timingBonus: 0.004, bowlingSpeedKph: 148, skinTone: 0x5e3b25 },
    ],
  },
};

export function getTeam(code: TeamCode | string | undefined): TeamDefinition {
  if (code && Object.hasOwn(TEAMS,code)) {
    return TEAMS[code as TeamCode];
  }
  return TEAMS.IND;
}

export function getTeamBowlers(code: TeamCode): PlayerProfile[] {
  const team = getTeam(code);
  const bowlers = team.players.filter((p) => p.role === 'FAST' || p.role === 'SPIN' || p.role === 'AR');
  if(isIPL(code)) {
    const pace=bowlers.find(p=>p.role==='FAST');
    if(pace) return [pace,...bowlers.filter(p=>p!==pace)];
  }
  return bowlers.length > 0 ? bowlers : team.players.slice(-4);
}
