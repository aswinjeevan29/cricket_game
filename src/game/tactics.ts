import { PITCH_CONSTANTS as P, type DeliveryType, type FielderConfig, type FootworkType } from './types';

// Right handed striker looking down the pitch. Coordinates are metres from centre.
const positions: [string, string, number, number][] = [
  ['slip','First slip',2.8,14.8], ['slip2','Second slip',4.2,14.7], ['slip3','Third slip',5.7,14.4],
  ['slip4','Fourth slip',7.3,14], ['flyslip','Fly slip',7.8,24], ['gully','Gully',11,14],
  ['deepgully','Deep gully',22,21], ['legslip','Leg slip',-3.2,14.5], ['leggully','Leg gully',-9,14],
  ['shortthird','Short third',14,23], ['third','Third man',27,52], ['finethird','Fine third man',13,58],
  ['widethird','Wide third man',40,42], ['backpoint','Backward point',22,13], ['point','Point',21.5,7.5],
  ['deeppoint','Deep point',59,8], ['deepbackpoint','Deep backward point',54,24],
  ['shortpoint','Short point',12,8], ['sillypoint','Silly point',3.8,7], ['sillyoff','Silly mid-off',3.2,3],
  ['coverpoint','Cover point',23,1], ['cover','Cover',23,-6], ['extra','Extra cover',24.5,-12],
  ['shortcover','Short cover',12,-2], ['deepextra','Deep extra cover',44,-40],
  ['deepcover','Deep cover',55,-22], ['sweeper','Cover sweeper',43,-6], ['midoff','Mid-off',11.5,-21],
  ['wideoff','Wide mid-off',17,-18], ['shortoff','Short mid-off',7,-6], ['longoff','Long-off',23,-49],
  ['straightoff','Straight long-off',8,-59], ['widelongoff','Wide long-off',31,-50],
  ['midon','Mid-on',-11.5,-21], ['wideon','Wide mid-on',-17,-18], ['shorton','Short mid-on',-7,-6],
  ['sillyon','Silly mid-on',-3,3], ['longon','Long-on',-22,-49], ['straighton','Straight long-on',-8,-59],
  ['widelongon','Wide long-on',-31,-50], ['cow','Cow corner',-42,-41],
  ['midwicket','Mid-wicket',-24.5,-10.5], ['shortmid','Short mid-wicket',-12,0],
  ['deepmid','Deep mid-wicket',-52,-27], ['squaremid','Square mid-wicket',-23,-1],
  ['shortleg','Short leg',-3.8,7.4], ['forwardleg','Forward square leg',-22,4],
  ['sqleg','Square leg',-23,8.5], ['backleg','Backward square leg',-22,15],
  ['deepsq','Deep square leg',-59,8], ['deepbackleg','Deep backward square',-54,25],
  ['deepforward','Deep forward square',-58,-7], ['shortfine','Short fine leg',-13,22],
  ['fine','Fine leg',-27,52], ['longleg','Long leg',-41,42], ['veryfine','Very fine leg',-12,58],
];
export const POSITIONS = positions.map(([id,name,baseX,baseZ]) => ({id,name,baseX,baseZ}));
const spots = new Map(POSITIONS.map(p => [p.id,p]));

// Manual field IDs travel through the existing delivery protocol. Quantise
// to ten centimetres so clients and the server resolve identical coordinates.
export function manualSpot(x:number,z:number):string {
  return '@'+Math.round(10*x)+','+Math.round(10*z);
}

export function fieldSpot(id:string):typeof POSITIONS[number]|undefined {
  const named = spots.get(id);
  if (named) return named;
  if (typeof id !== 'string' || !/^@-?\d{1,4},-?\d{1,4}$/.test(id)) return;
  const [x,z] = id.slice(1).split(',').map(Number);
  const baseX=x/10,baseZ=z/10;
  const distance=(p:typeof POSITIONS[number])=>(p.baseX-baseX)**2+(p.baseZ-baseZ)**2;
  const near=POSITIONS.reduce((a,b)=>distance(a)<distance(b)?a:b);
  return {id,baseX,baseZ,name:'Near '+near.name.toLowerCase()};
}

const layouts = [
  ['Balanced','slip point extra midoff midon midwicket sqleg longoff longon'],
  ['New ball','slip slip2 slip3 gully point cover midoff midon fine'],
  ['Powerplay','slip shortthird point cover extra midon midwicket fine longoff'],
  ['Close catchers','slip slip2 gully sillypoint sillyoff shortleg legslip midon cover'],
  ['Spin attack','slip shortleg sillypoint coverpoint extra shortmid midon longoff backleg'],
  ['Leg spin','slip leggully shortleg point cover midoff deepmid longon deepbackleg'],
  ['Off spin','slip shortleg legslip coverpoint shortcover midwicket longoff longon deepsq'],
  ['Save the single','shortthird backpoint cover extra midoff midon midwicket forwardleg shortfine'],
  ['Short ball','slip gully deeppoint cover midon deepmid backleg deepbackleg longoff'],
  ['Off-side ring','slip shortthird point coverpoint cover extra midoff midon fine'],
  ['Protect leg side','shortthird point extra midon midwicket deepmid deepbackleg fine longon'],
  ['Defend straight','point cover midwicket sqleg straightoff widelongoff straighton widelongon fine'],
  ['Death overs','shortthird point extra shortfine longoff longon deepmid deepsq deepcover'],
  ['Boundary riders','point shortcover shortmid sqleg third deepcover longoff longon deepbackleg'],
];
export const FIELDS = layouts.map(([name,list]) => ({name,ids:list.split(' ')}));
export function validField(ids: string[]) {
  if (!Array.isArray(ids) || ids.length !== 9 || new Set(ids).size !== 9) return false;
  let behindLeg = 0, outside = 0;
  const occupied = [{baseX:.25,baseZ:14.5,id:'wk'},{baseX:0,baseZ:-11,id:'bowler'}];
  for (const id of ids) {
    const p = fieldSpot(id);
    if (!p || Math.hypot(p.baseX,p.baseZ)>63 ||
      (Math.abs(p.baseX)<1.8 && Math.abs(p.baseZ)<11.8) ||
      occupied.some(q=>Math.hypot(p.baseX-q.baseX,p.baseZ-q.baseZ) <
        (id.startsWith('@') || q.id.startsWith('@') ? 1.8 : 1.25))) return false;
    occupied.push(p);
    if (p.baseX < 0 && p.baseZ > P.BATTER_STANCE_Z) behindLeg++;
    if (Math.hypot(p.baseX,p.baseZ) > P.INNER_CIRCLE_RADIUS) outside++;
  }
  return behindLeg <= 2 && outside <= 5;
}

export function fieldFromIds(ids?: string[]): FielderConfig[] {
  const placement = ids && validField(ids) ? ids : FIELDS[0].ids;
  return [
    { id:'wk', name:'Keeper', baseX:0.25, baseZ:14.5, speed:6.2 },
    ...placement.map(id => {
      const spot = fieldSpot(id)!;
      const radius = Math.hypot(spot.baseX,spot.baseZ);
      return {...spot,speed: radius > 30 ? 7.8 : radius < 18 ? 6.4 : 7.2};
    }),
  ];
}

export const DELIVERIES: {type:DeliveryType;name:string}[] = [
  {type:'fast',name:'Fast'}, {type:'outswing',name:'Outswing'}, {type:'inswing',name:'Inswing'},
  {type:'spin',name:'Off break'}, {type:'bouncer',name:'Bouncer'}, {type:'yorker',name:'Yorker'},
  {type:'slower',name:'Slower ball'}, {type:'offcutter',name:'Off cutter'}, {type:'legcutter',name:'Leg cutter'},
  {type:'legbreak',name:'Leg break'}, {type:'googly',name:'Googly'}, {type:'topspin',name:'Top spinner'},
  {type:'armball',name:'Arm ball'}, {type:'flipper',name:'Flipper'}, {type:'slider',name:'Slider'},
  {type:'doosra',name:'Doosra'},
];

// The bat speed is the intended speed at the centre of percussion (m/s).
// Elevation is in degrees. Contact heights define the useful band of each stroke.
type Form = 'drive'|'punch'|'cut'|'pull'|'sweep'|'reverse'|'block'|'glance'|'scoop'|'leave';
type Row = [string,string,Form,number,FootworkType,number,number,number,number];
const strokes: Row[] = [
  ['Straight drive','Drives','drive',0,'front',21,4,0,0.74],
  ['Off drive','Drives','drive',16,'front',21,5,0,0.71],
  ['On drive','Drives','drive',-19,'front',20,4,0,0.72],
  ['Cover drive','Drives','drive',39,'front',22,4,0.08,0.68],
  ['Extra cover drive','Drives','drive',27,'front',21,6,0.1,0.7],
  ['Square drive','Drives','drive',64,'front',20,3,0.08,0.65],
  ['Back-foot drive','Back foot','punch',20,'back',19,5,0.4,1.12],
  ['Straight punch','Back foot','punch',0,'back',18,3,0.4,1.24],
  ['Cover punch','Back foot','punch',43,'back',18,4,0.38,1.05],
  ['Square cut','Back foot','cut',87,'back',22,4,0.48,1.4],
  ['Late cut','Back foot','cut',123,'back',12,7,0.32,0.96],
  ['Upper cut','Back foot','cut',113,'back',21,27,0.92,1.8],
  ['Pull','Leg side','pull',-78,'back',24,8,0.61,1.42],
  ['Hook','Leg side','pull',-112,'back',23,28,1,1.88],
  ['Flick','Leg side','glance',-51,'front',20,5,0.05,0.83],
  ['Leg glance','Leg side','glance',-142,'front',12,3,0.15,0.94],
  ['Back-foot glance','Leg side','glance',-124,'back',14,4,0.54,1.32],
  ['Sweep','Sweeps','sweep',-91,'front',19,5,0.04,0.64],
  ['Paddle sweep','Sweeps','sweep',-137,'front',11,9,0.04,0.49],
  ['Slog sweep','Sweeps','sweep',-58,'front',27,31,0.06,0.75],
  ['Reverse sweep','Sweeps','reverse',106,'front',17,7,0.04,0.64],
  ['Reverse slog sweep','Sweeps','reverse',71,'front',24,30,0.08,0.7],
  ['Lofted straight drive','Aerial','drive',0,'front',26,33,0,0.68],
  ['Lofted on drive','Aerial','drive',-22,'front',25,32,0.04,0.77],
  ['Inside-out drive','Aerial','drive',37,'front',25,31,0.1,0.84],
  ['Lofted pull','Aerial','pull',-70,'back',26,29,0.59,1.36],
  ['Chip over mid-off','Aerial','drive',17,'front',15,21,0.09,0.8],
  ['Chip over mid-on','Aerial','drive',-17,'front',15,22,0.08,0.81],
  ['Scoop','Unorthodox','scoop',-155,'front',13,36,0.02,0.52],
  ['Reverse scoop','Unorthodox','scoop',149,'front',14,33,0.04,0.62],
  ['Ramp','Unorthodox','scoop',126,'back',12,29,0.62,1.45],
  ['Switch hit','Unorthodox','reverse',74,'front',24,23,0.19,1.1],
  ['Front-foot defence','Defence','block',0,'front',2,-7,0,0.86],
  ['Back-foot defence','Defence','block',4,'back',1,-11,0.5,1.43],
  ['Leave','Defence','leave',0,'back',0,0,0,2],
];
export const SHOTS = strokes.map(([name,group,form,angle,footwork,speed,elevation,low,high]) =>
  ({id:name.toLowerCase().replaceAll(' ','-'),name,group,form,angle,footwork,speed,elevation,low,high,loft:elevation>=15}));
const strokesById = new Map(SHOTS.map(s=>[s.id,s]));
export function lookupShot(id?: string | null) { return id ? strokesById.get(id) : undefined; }
