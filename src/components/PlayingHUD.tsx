import { useRef, useState } from 'react';
import { Volume2, VolumeX, Camera, Pause, RotateCcw, ChevronDown, ChevronUp } from 'lucide-react';
import { classifyCricketShotName, getDeliveryLengthLabel, type DeliveryLengthLabel } from '../game/physics';
import { calculateRequiredRate, calculateRunRate, formatOvers } from '../game/rules';
import { DELIVERIES, lookupShot } from '../game/tactics';
import { FieldDiagram } from './FieldDiagram';
import { fieldName, type TacticsMenu } from './Tactics';
import { TeamFlag } from './TeamFlag';
import { getTeam } from '../game/teams';
import type { DeliveryOutcome, DeliveryType, FootworkType, MatchState } from '../game/types';
import type { CameraPreset } from '../scene/CricketScene';

interface PlayingHUDProps {
  match: MatchState;
  playerRole: 'batting' | 'bowling';
  phase: 'aiming' | 'runup' | 'in_flight' | 'shot_flight' | 'outcome';
  isMultiplayer: boolean;
  waitingForOpponent: boolean;
  lastOutcome: DeliveryOutcome | null;
  timingProgress: number;
  timingInWindow: boolean;
  speedGun: { speedKph: number; deliveryType: DeliveryType; lengthLabel: DeliveryLengthLabel } | null;
  bowlingMeterActive: boolean;
  bowlingMeterValue: number;
  muted: boolean;
  cameraPreset: CameraPreset;
  aimDeg: number;
  loft: boolean;
  footwork: FootworkType;
  creaseOffsetX: number;
  selectedDelivery: DeliveryType;
  selectedShot: string | null;
  field: string[];
  onMenu: (menu: TacticsMenu) => void;
  bowlerTargetX: number;
  bowlerTargetZ: number;
  onToggleMute: () => void;
  onCycleCamera: () => void;
  onPause: () => void;
  onRestart: () => void;
  onChangeAim: (deg: number) => void;
  onToggleLoft: () => void;
  onChangeFootwork: (f: FootworkType) => void;
  onChangeCrease: (offsetX: number) => void;
  onSwing: () => void;
  onSelectDelivery: (type: DeliveryType) => void;
  onMoveBowlerTarget: (x: number, z: number) => void;
  onBowl: () => void;
}

const shortList = DELIVERIES.slice(0, 6);
const deliveryName = (type: DeliveryType) => DELIVERIES.find(d => d.type === type)?.name ?? type;

export function PlayingHUD({
  match,
  playerRole,
  phase,
  isMultiplayer,
  waitingForOpponent,
  lastOutcome,
  timingProgress,
  timingInWindow,
  speedGun,
  bowlingMeterActive,
  bowlingMeterValue,
  muted,
  cameraPreset,
  aimDeg,
  loft,
  footwork,
  creaseOffsetX,
  selectedDelivery,
  selectedShot,
  field,
  onMenu,
  bowlerTargetX,
  bowlerTargetZ,
  onToggleMute,
  onCycleCamera,
  onPause,
  onRestart,
  onChangeAim,
  onToggleLoft,
  onChangeFootwork,
  onChangeCrease,
  onSwing,
  onSelectDelivery,
  onMoveBowlerTarget,
  onBowl,
}: PlayingHUDProps) {
  const [dockOpen, setDockOpen] = useState(true);
  const wheelDraggingRef = useRef(false);
  const inn = match.currentInnings;
  const batTeam = getTeam(inn.battingTeamCode);
  const bowlTeam = getTeam(inn.bowlingTeamCode);
  const striker = inn.batterStats[inn.strikerIndex];
  const nonStriker = inn.batterStats[inn.nonStrikerIndex];
  const bowler = inn.bowlerStats[inn.bowlerIndex];

  const ballsLeft = Math.max(0, inn.maxOvers * 6 - inn.legalBalls);
  const runsNeeded = match.targetRuns !== null ? Math.max(0, match.targetRuns - inn.runs) : null;
  const activeShotName = lookupShot(selectedShot)?.name ?? classifyCricketShotName(aimDeg, footwork, loft);
  const activeLengthLabel = getDeliveryLengthLabel(bowlerTargetZ);

  const updateWheelFromPointer = (clientX: number, clientY: number, el: HTMLDivElement) => {
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = clientX - cx;
    const dy = cy - clientY;
    if (Math.hypot(dx, dy) < 3) return;
    const deg = Math.round((Math.atan2(dx, dy) * 180) / Math.PI);
    onChangeAim(deg);
  };

  const batting = playerRole === 'batting';
  const inWindow = batting ? timingInWindow : Math.abs(bowlingMeterValue - .52) <= .08;
  const showMeter = batting ? phase === 'in_flight' || phase === 'runup' : bowlingMeterActive;
  const showDock = phase === 'aiming' || (batting && (phase === 'runup' || phase === 'in_flight'));
  const recentBalls = inn.currentOverLog.length ? inn.currentOverLog
    : phase === 'outcome' ? inn.ballLog.filter(b => b.over === inn.ballLog.at(-1)?.over) : [];
  const emptyBalls = Math.max(0, 6 - recentBalls.filter(b => !b.isExtra).length);
  const score = `${inn.runs}/${inn.wickets}`;
  const action = batting ? 'Swing' : bowlingMeterActive ? 'Release' : 'Bowl';
  const step = batting ? timingProgress : bowlingMeterValue;

  return (
    <div className="broadcast" onClick={e => (e.target as HTMLElement).closest('button')?.blur()}>
      <section className="score" aria-label="Match scoreboard">
        <div className="score-line">
          <TeamFlag code={batTeam.code} />{batTeam.code}
          <strong key={score} aria-label="Current score">{score}</strong>
          <span>{formatOvers(inn.legalBalls)} / {inn.maxOvers} <small>OV</small></span>
          <i>v {bowlTeam.code}</i>
          {isMultiplayer && <small>LIVE</small>}
        </div>
        <div className="score-stats">
          <div>
            {striker && <span>{striker.shortName}* <b>{striker.runs} ({striker.balls})</b></span>}
            {nonStriker && <span>{nonStriker.shortName} <b>{nonStriker.runs} ({nonStriker.balls})</b></span>}
          </div>
          <div>
            {bowler && <span>{bowler.shortName} <b>{bowler.wickets}-{bowler.runsConceded} ({formatOvers(bowler.ballsBowled)})</b></span>}
            <span>CRR <b>{calculateRunRate(inn.runs, inn.legalBalls)}</b></span>
          </div>
        </div>
        <div className="over-log">
          {inn.freeHit ? <span className="free-hit" role="status">FREE HIT</span> : <span>{playerRole}</span>}
          {recentBalls.slice(-(8 - emptyBalls)).map((b, i) =>
            <b key={i} className={b.isWicket ? 'out' : b.isExtra ? 'extra' : b.runs >= 4 ? 'boundary' : ''}>{b.label}</b>
          )}
          {Array.from({ length: emptyBalls }, (_, i) =>
            <b key={'ball' + i} className="empty" />
          )}
        </div>
        {runsNeeded !== null && (
          <div className="chase">Need {runsNeeded} from {ballsLeft} · Target {match.targetRuns} · RRR {calculateRequiredRate(runsNeeded, ballsLeft)}</div>
        )}
      </section>

      <div className="utilities">
        <button onClick={onToggleMute} aria-label={muted ? 'Unmute audio' : 'Mute audio'} title="Mute [M]">
          {muted ? <VolumeX /> : <Volume2 />}
        </button>
        <button onClick={onCycleCamera} aria-label={'Change camera view (' + cameraPreset + ')'} title="Change camera [C]">
          <Camera /><span>{cameraPreset}</span>
        </button>
        <button onClick={onRestart} aria-label="Restart match" title="Restart [R]"><RotateCcw /></button>
        <button onClick={onPause} aria-label="Pause match" title="Pause [P]"><Pause /></button>
      </div>

      {(phase === 'aiming' || phase === 'runup' || phase === 'in_flight') && (
        <div className="field-radar">
          <FieldDiagram field={field} aim={batting ? aimDeg : undefined} />
        </div>
      )}
      {waitingForOpponent && <div className="waiting">{batting ? 'Waiting for bowler' : 'Waiting for shot'}</div>}
      {speedGun && (phase === 'in_flight' || phase === 'shot_flight') && (
        <div className="speed">
          <strong>{speedGun.speedKph} <small>km/h</small></strong>
          {deliveryName(speedGun.deliveryType)} · {speedGun.lengthLabel}
        </div>
      )}

      {phase === 'outcome' && lastOutcome && (
        <div role="status" className={'outcome' + (lastOutcome.isWicket ? ' wicket' : '')}>
          <strong>{lastOutcome.noBall ? 'No ball' : lastOutcome.kind === 'run' ? lastOutcome.runs + (lastOutcome.runs === 1 ? ' run' : ' runs')
            : lastOutcome.kind === 'dot' ? 'Dot ball' : lastOutcome.kind}</strong>
          <div>
            {lastOutcome.isExtra && (
              <div className="penalty">
                <b>+1 penalty</b>
                {lastOutcome.noBall && lastOutcome.runs > 1 && <b> + {lastOutcome.runs - 1} off the bat</b>}
                {lastOutcome.noBall && <span>{lastOutcome.noBall}</span>}
              </div>
            )}
            {lastOutcome.timing && lastOutcome.timingOffsetMs !== undefined && !lastOutcome.isExtra && (
              <b>{lastOutcome.timing} {lastOutcome.timingOffsetMs > 0 ? '+' : ''}{lastOutcome.timingOffsetMs} ms</b>
            )}
            {lastOutcome.shotName && <span>{lastOutcome.shotName}</span>}
            {lastOutcome.distanceMeters > 0 && <b>{lastOutcome.distanceMeters} m · {lastOutcome.exitSpeedKph} km/h</b>}
            {lastOutcome.commentary && <p>{lastOutcome.commentary}</p>}
          </div>
        </div>
      )}

      {showDock && (
        <div className="play-controls">
          {phase === 'aiming' && !bowlingMeterActive && (
            <div className="tactic-bar">
              {batting ? (
                <button onClick={() => onMenu('shots')} aria-haspopup="dialog" aria-keyshortcuts="X">
                  <kbd>X</kbd> Shots <b>{selectedShot ? activeShotName : 'Auto'}</b><ChevronUp size={15} />
                </button>
              ) : (
                <>
                  <button onClick={() => onMenu('deliveries')} aria-haspopup="dialog" aria-keyshortcuts="B">
                    <kbd>B</kbd> Deliveries <b>{deliveryName(selectedDelivery)}</b><ChevronUp size={15} />
                  </button>
                  <button onClick={() => onMenu('field')} aria-haspopup="dialog" aria-keyshortcuts="F"
                    disabled={!!inn.fieldLock} title={inn.fieldLock ? 'Field locked for this free hit' : 'Set the field'}>
                    <kbd>F</kbd> Field <b>{inn.fieldLock ? 'Locked' : fieldName(field)}</b>
                    {!inn.fieldLock && <ChevronUp size={15} />}
                  </button>
                </>
              )}
            </div>
          )}
          {showMeter && (
            <div className="timing">
              <span>{batting ? 'Shot timing' : 'Release'}</span>
              <b>{!batting && step > .945 ? 'Overstep' : inWindow ? 'Sweet spot' : action + ' in green'}</b>
              <div className={batting ? 'bat-meter' : 'bowl-meter'}>
                <i style={{ left: Math.min(100, Math.max(0, step * 100)) + '%' }} />
              </div>
            </div>
          )}
          <div className="dock">
            <button className="collapse-dock" onClick={() => setDockOpen(!dockOpen)}
              aria-expanded={dockOpen} aria-label={dockOpen ? 'Hide controls' : 'Show controls'}>
              {dockOpen ? <ChevronDown /> : <ChevronUp />}
            </button>
            {dockOpen && (batting ? (
              <>
                <div
                  className="shot-wheel"
                  role="slider" aria-label="Shot direction wheel" aria-valuemin={-155} aria-valuemax={155} aria-valuenow={aimDeg}
                  tabIndex={0}
                  onPointerDown={e => {
                    wheelDraggingRef.current = true;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    updateWheelFromPointer(e.clientX, e.clientY, e.currentTarget);
                  }}
                  onPointerMove={e => {
                    if (wheelDraggingRef.current) updateWheelFromPointer(e.clientX, e.clientY, e.currentTarget);
                  }}
                  onLostPointerCapture={() => { wheelDraggingRef.current = false; }}
                  title="Drag to aim [A / D]"
                >
                  <svg viewBox="-50 -50 100 100" aria-hidden="true">
                    <circle r="48" fill="#172d46" stroke="#7a8da5" />
                    <path d="M0 -48V48M-48 0H48M-34 -34L34 34M-34 34L34 -34" stroke="#ffffff36" />
                    <g transform={'rotate(' + aimDeg + ')'} fill={loft ? '#ffad54' : '#ccff38'}>
                      <path d="M0 -46L-7 -32H-2V0H2V-32H7Z"/>
                    </g>
                    <circle r="4" fill="white"/>
                    <text x="-39" y="14">LEG</text><text x="18" y="14">OFF</text>
                  </svg>
                </div>
                <div className="shot-name">
                  <b>{activeShotName}</b>
                  {Math.abs(aimDeg)}° {aimDeg > 0 ? 'Off' : aimDeg < 0 ? 'Leg' : 'Straight'}
                </div>
                <div className="bat-options">
                  <button onClick={() => onChangeCrease(creaseOffsetX - .14)} title="Shuffle leg-side [Q]">‹ Q</button>
                  <button onClick={() => onChangeCrease(creaseOffsetX + .14)} title="Shuffle off-side [E]">E ›</button>
                  <button onClick={() => onChangeFootwork(footwork === 'front' ? 'back' : 'front')} title="Footwork [W / S]">{footwork}</button>
                  <button onClick={onToggleLoft} title="Toggle loft [Shift]" aria-pressed={loft}>{loft ? 'Loft' : 'Ground'}</button>
                </div>
              </>
            ) : (
              <>
                <div role="application" aria-label="Pitch line and length map" title="Set line and length [Arrow keys]" className="pitch-map"
                  onClick={e => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    onMoveBowlerTarget(1.25 - (e.clientX - rect.left) / rect.width * 2.5, 7.8 - (e.clientY - rect.top) / rect.height * 9.3);
                  }}>
                  <i style={{ left: ((1.25 - bowlerTargetX) / 2.5 * 100) + '%', top: ((7.8 - bowlerTargetZ) / 9.3 * 100) + '%' }}/>
                </div>
                <div className="bowl-options">
                  <div>
                    {shortList.map((d, i) => (
                      <button key={d.type} onClick={() => onSelectDelivery(d.type)} aria-pressed={selectedDelivery === d.type}>
                        <span>{i + 1} </span>{d.name}
                      </button>
                    ))}
                  </div>
                  <div>
                    {Object.entries({ Yorker: 7.8, Full: 5.9, Good: 3.8, Short: .4 }).map(([label, z]) => (
                      <button key={label} onClick={() => onMoveBowlerTarget(bowlerTargetX, z)}
                        aria-pressed={activeLengthLabel === label}>{label}</button>
                    ))}
                  </div>
                </div>
              </>
            ))}
            <button type="button" className="delivery-action" disabled={waitingForOpponent || (batting && phase !== 'in_flight')}
              onPointerDown={e => { if (e.button === 0) (batting ? onSwing : onBowl)(); }}
              onClick={e => { if (e.detail === 0) (batting ? onSwing : onBowl)(); }}>
              {action}<small>Space</small>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
