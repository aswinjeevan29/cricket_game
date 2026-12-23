import { useRef, useState } from 'react';
import { Volume2, VolumeX, Camera, Pause, RotateCcw, ChevronDown, ChevronUp } from 'lucide-react';
import { classifyCricketShotName, getDeliveryLengthLabel, type DeliveryLengthLabel } from '../game/physics';
import { calculateRequiredRate, calculateRunRate, formatOvers } from '../game/rules';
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

const DELIVERY_LABELS: { type: DeliveryType; label: string; key: string }[] = [
  { type: 'fast', label: 'Fast', key: '1' },
  { type: 'outswing', label: 'Outswing', key: '2' },
  { type: 'inswing', label: 'Inswing', key: '3' },
  { type: 'spin', label: 'Spin', key: '4' },
  { type: 'bouncer', label: 'Bouncer', key: '5' },
  { type: 'yorker', label: 'Yorker', key: '6' },
];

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
  const activeShotName = classifyCricketShotName(aimDeg, footwork, loft);
  const activeLengthLabel = getDeliveryLengthLabel(bowlerTargetZ);

  const updateWheelFromPointer = (clientX: number, clientY: number, el: HTMLDivElement) => {
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.bottom - 8;
    const dx = clientX - cx;
    const dy = Math.max(6, cy - clientY);
    const deg = Math.round((Math.atan2(dx, dy) * 180) / Math.PI);
    onChangeAim(Math.max(-75, Math.min(75, deg)));
  };

  return (
    <div className="fixed inset-0 z-10 pointer-events-none">
      {/* Top-Right Compact Utility Controls */}
      <div className="fixed top-4 right-4 flex items-center gap-2 pointer-events-auto">
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            onToggleMute();
          }}
          aria-label={muted ? 'Unmute audio' : 'Mute audio'}
          title="Mute [M]"
          className="w-10 h-10 flex items-center justify-center rounded-sm bg-[#061426]/92 border border-[#00b4ff]/40 text-[#f2f8ff] hover:border-[#38d3ff] cursor-pointer"
        >
          {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>

        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            onCycleCamera();
          }}
          aria-label={`Change camera view (${cameraPreset})`}
          title={`Camera: ${cameraPreset} [C]`}
          className="h-10 px-3 flex items-center gap-1.5 rounded-sm bg-[#061426]/92 border border-[#00b4ff]/40 text-[#f2f8ff] hover:border-[#38d3ff] cursor-pointer text-xs font-semibold uppercase whitespace-nowrap"
        >
          <Camera className="w-4 h-4 text-[#38d3ff]" />
          <span>{cameraPreset}</span>
        </button>

        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            onPause();
          }}
          aria-label="Pause match"
          title="Pause [P]"
          className="w-10 h-10 flex items-center justify-center rounded-sm bg-[#061426]/92 border border-[#00b4ff]/40 text-[#f2f8ff] hover:border-[#38d3ff] cursor-pointer"
        >
          <Pause className="w-4 h-4" />
        </button>

        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            onRestart();
          }}
          aria-label="Restart match"
          title="Restart [R]"
          className="w-10 h-10 flex items-center justify-center rounded-sm bg-[#061426]/92 border border-[#00b4ff]/40 text-[#f2f8ff] hover:border-[#38d3ff] cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
        </button>
      </div>

      {/* Top-Left Broadcast Match Header Badge */}
      <div
        className="fixed top-4 left-4 flex items-center gap-2.5 pl-4 pr-5 py-2 bg-[#061426]/94 border-l-4 border-[#00b4ff] text-xs shadow-lg"
        style={{ clipPath: 'polygon(0 0, 100% 0, calc(100% - 10px) 100%, 0 100%)' }}
      >
        <div className="flex flex-col h-3.5 w-5 overflow-hidden rounded-[2px] border border-white/25">
          <span className="flex-1" style={{ backgroundColor: batTeam.flagColors[0] }} />
          <span className="flex-1" style={{ backgroundColor: batTeam.flagColors[1] }} />
          <span className="flex-1" style={{ backgroundColor: batTeam.flagColors[2] }} />
        </div>
        <span className="font-bold text-[#f2f8ff] tracking-wide">{batTeam.code}</span>
        <span className="text-[#38d3ff] font-bold">VS</span>
        <span className="font-bold text-[#f2f8ff] tracking-wide">{bowlTeam.code}</span>
        <span aria-hidden="true" className="text-[#00b4ff]/60 font-bold">//</span>
        <span className="text-[#38d3ff] font-bold uppercase tracking-wider">
          {playerRole === 'batting' ? 'Batting' : 'Bowling'}
        </span>
        {isMultiplayer && (
          <>
            <span aria-hidden="true" className="text-[#00b4ff]/60 font-bold">//</span>
            <span className="text-[#6de096] font-bold uppercase">Live</span>
          </>
        )}
      </div>

      {waitingForOpponent && (
        <div
          className="fixed top-16 left-1/2 -translate-x-1/2 px-6 py-1.5 bg-[#061426]/94 border-b-2 border-[#00b4ff] text-xs font-semibold text-[#f2f8ff]"
          style={{ clipPath: 'polygon(8px 0, 100% 0, calc(100% - 8px) 100%, 0 100%)' }}
        >
          {playerRole === 'batting' ? 'Waiting for opponent to bowl...' : 'Waiting for opponent shot...'}
        </div>
      )}

      {/* Dramatic Delivery Outcome Callout (FOUR / SIX / BOWLED / CAUGHT) */}
      {phase === 'outcome' && lastOutcome && (
        <div className="fixed top-18 left-1/2 -translate-x-1/2 text-center pointer-events-none">
          <div
            className="inline-flex items-center gap-3 px-8 py-2 bg-[#061426]/95 border-b-[3px] shadow-2xl"
            style={{
              clipPath: 'polygon(14px 0, 100% 0, calc(100% - 14px) 100%, 0 100%)',
              borderColor:
                lastOutcome.kind === 'six'
                  ? '#38d3ff'
                  : lastOutcome.kind === 'four'
                  ? '#43c474'
                  : lastOutcome.isWicket
                  ? '#ff4757'
                  : '#009fe8',
            }}
          >
            <span className="text-[#00b4ff] text-2xl font-black tracking-tighter select-none">//</span>
            <span
              className="text-4xl md:text-5xl font-extrabold italic tracking-tight"
              style={{
                fontFamily: 'var(--font-display)',
                color:
                  lastOutcome.kind === 'six'
                    ? '#38d3ff'
                    : lastOutcome.kind === 'four'
                    ? '#6de096'
                    : lastOutcome.isWicket
                    ? '#ff5f6d'
                    : '#f2f8ff',
              }}
            >
              {lastOutcome.kind === 'six'
                ? 'SIX!'
                : lastOutcome.kind === 'four'
                ? 'FOUR!'
                : lastOutcome.kind === 'bowled'
                ? 'BOWLED!'
                : lastOutcome.kind === 'caught'
                ? 'CAUGHT!'
                : lastOutcome.kind === 'wide'
                ? 'WIDE'
                : lastOutcome.runs === 0
                ? 'DOT BALL'
                : `${lastOutcome.runs} RUN${lastOutcome.runs > 1 ? 'S' : ''}`}
            </span>
            <span className="text-[#00b4ff] text-2xl font-black tracking-tighter select-none">//</span>
          </div>
          <div className="mt-1.5 px-4 py-1 bg-[#061426]/94 border border-[#00b4ff]/35 text-xs md:text-sm text-[#ebf5ff] inline-flex flex-wrap items-center justify-center gap-2 shadow-lg">
            {lastOutcome.timing && lastOutcome.timingOffsetMs !== undefined && !lastOutcome.isExtra && (
              <span
                className={`px-1.5 py-0.5 rounded-[2px] font-mono text-[11px] font-bold uppercase ${
                  lastOutcome.timing === 'perfect'
                    ? 'bg-[#00b4ff] text-[#04101f]'
                    : lastOutcome.timing === 'good'
                    ? 'bg-[#43c474] text-[#04160e]'
                    : 'bg-[#e01f2d] text-white'
                }`}
              >
                {lastOutcome.timing} {lastOutcome.timingOffsetMs >= 0 ? `+${lastOutcome.timingOffsetMs}` : lastOutcome.timingOffsetMs}ms
              </span>
            )}
            <span>
              {lastOutcome.shotName ? `${lastOutcome.shotName} · ` : striker && !lastOutcome.isExtra ? `${striker.shortName}: ` : ''}
              {lastOutcome.commentary}
            </span>
            {lastOutcome.distanceMeters > 0 && (
              <span className="text-[#38d3ff] font-mono font-bold tabular-nums">
                {lastOutcome.distanceMeters}m · {lastOutcome.exitSpeedKph} kph
              </span>
            )}
          </div>
        </div>
      )}

      {/* Broadcast Speed Gun (appears right after ball release) */}
      {speedGun && (phase === 'in_flight' || phase === 'shot_flight') && (
        <div
          className="fixed top-16 right-4 pl-5 pr-3.5 py-1.5 bg-[#061426]/95 border-r-[3px] border-[#00b4ff] text-right pointer-events-none shadow-lg"
          style={{ clipPath: 'polygon(10px 0, 100% 0, 100% 100%, 0 100%)' }}
        >
          <div className="font-mono text-lg font-extrabold text-[#38d3ff] leading-none tabular-nums">
            {speedGun.speedKph} <span className="text-[10px] font-bold text-[#c7e2f5]">KM/H</span>
          </div>
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#e6f3ff] mt-0.5">
            {speedGun.deliveryType} <span className="text-[#00b4ff]">//</span> {speedGun.lengthLabel}
          </div>
        </div>
      )}

      {/* Batting Millisecond Timing Meter (appears live while ball is in flight) */}
      {playerRole === 'batting' && phase === 'in_flight' && (
        <div className="fixed bottom-36 left-1/2 -translate-x-1/2 w-72 pointer-events-none">
          <div className="flex justify-between items-center text-[11px] font-bold uppercase tracking-wider text-[#f2f8ff] bg-[#061426]/94 px-2.5 py-0.5 border border-b-0 border-[#00b4ff]/45">
            <span className="text-[#ff6b78]">Early</span>
            <span className={timingInWindow ? 'text-[#38d3ff]' : 'text-[#e8f4ff]'}>
              {timingInWindow ? 'SWEET SPOT' : activeShotName}
            </span>
            <span className="text-[#ff6b78]">Late</span>
          </div>
          <div className="relative h-3.5 bg-[#061426]/96 border border-[#00b4ff]/55 overflow-hidden">
            <div className="absolute top-0 bottom-0 bg-[#e01f2d]/65" style={{ left: '54%', width: '16%' }} />
            <div className="absolute top-0 bottom-0 bg-[#f59e0b]/85" style={{ left: '70%', width: '9%' }} />
            <div className="absolute top-0 bottom-0 bg-[#38d3ff]" style={{ left: '79%', width: '9%' }} />
            <div className="absolute top-0 bottom-0 bg-[#f59e0b]/85" style={{ left: '88%', width: '6%' }} />
            <div className="absolute top-0 bottom-0 bg-[#e01f2d]/70" style={{ left: '94%', width: '6%' }} />
            <div
              className="absolute top-0 bottom-0 w-1.5 bg-white shadow"
              style={{
                transform: `translateX(${Math.min(100, Math.max(0, timingProgress * 92)) * 2.82}px)`,
              }}
            />
          </div>
        </div>
      )}

      {/* Bowling Execution Release Meter (when bowler starts run-up timing) */}
      {playerRole === 'bowling' && bowlingMeterActive && (
        <div className="fixed bottom-36 left-1/2 -translate-x-1/2 w-72 pointer-events-none">
          <div className="flex justify-between items-center text-[11px] font-bold uppercase tracking-wider text-[#f2f8ff] bg-[#061426]/94 px-2.5 py-0.5 border border-b-0 border-[#00b4ff]/50">
            <span>Release Accuracy</span>
            <span className="text-[#38d3ff]">Hit Space in Cyan</span>
          </div>
          <div className="relative h-4 bg-[#061426]/96 border border-[#00b4ff]/55 overflow-hidden">
            <div className="absolute top-0 bottom-0 bg-[#e01f2d]/65" style={{ left: '0%', width: '34%' }} />
            <div className="absolute top-0 bottom-0 bg-[#f59e0b]/75" style={{ left: '34%', width: '10%' }} />
            <div className="absolute top-0 bottom-0 bg-[#38d3ff]" style={{ left: '44%', width: '16%' }} />
            <div className="absolute top-0 bottom-0 bg-[#f59e0b]/75" style={{ left: '60%', width: '10%' }} />
            <div className="absolute top-0 bottom-0 bg-[#e01f2d]/65" style={{ left: '70%', width: '30%' }} />
            <div
              className="absolute top-0 bottom-0 w-2 bg-white shadow"
              style={{ left: `calc(${Math.max(0, Math.min(98, bowlingMeterValue * 100))}% - 4px)` }}
            />
          </div>
        </div>
      )}

      {/* TV-Broadcast Bottom-Left Live Scorecard with Real Batters & Bowler */}
      <div className="fixed bottom-4 left-4 overflow-hidden border border-[#00b4ff]/55 bg-[#061426]/95 shadow-2xl min-w-[338px] max-w-[448px]">
        {/* Top stripe in batting team's real jersey color + electric cyan bar */}
        <div className="flex h-1.5 w-full">
          <div className="w-2/3" style={{ backgroundColor: batTeam.primaryCss }} />
          <div className="w-1/3 bg-[#00b4ff]" />
        </div>

        <div className="flex items-stretch">
          <div className="px-3.5 py-2 flex-1">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-extrabold uppercase tracking-wider text-[#38d3ff]">
                {batTeam.code}
                {runsNeeded !== null ? ` // TGT ${match.targetRuns}` : ''}
              </span>
              <span className="font-mono text-[11px] text-[#9ec8e6] tabular-nums">
                CRR {calculateRunRate(inn.runs, inn.legalBalls)}
              </span>
            </div>
            <div className="flex items-baseline gap-2 mt-0.5">
              <span
                className="text-3xl font-extrabold text-[#f5faff] tabular-nums leading-none"
                style={{ fontFamily: 'var(--font-display)' }}
                aria-label="Current score"
              >
                {inn.runs}/{inn.wickets}
              </span>
              <span className="font-mono text-sm text-[#38d3ff] font-semibold tabular-nums">
                ({formatOvers(inn.legalBalls)}/{inn.maxOvers})
              </span>
            </div>
          </div>

          {/* Live Real Batters & Current Bowler Figures */}
          <div className="px-3 py-2 bg-[#04101f] border-l border-[#00b4ff]/25 text-[11px] font-mono tabular-nums flex flex-col justify-center min-w-[168px] space-y-0.5">
            {striker && (
              <div className="flex justify-between gap-2 text-[#f5faff] font-bold">
                <span className="truncate">{striker.shortName}*</span>
                <span>{striker.runs}({striker.balls})</span>
              </div>
            )}
            {nonStriker && (
              <div className="flex justify-between gap-2 text-[#9bb8cf]">
                <span className="truncate">{nonStriker.shortName}</span>
                <span>{nonStriker.runs}({nonStriker.balls})</span>
              </div>
            )}
            {bowler && (
              <div className="flex justify-between gap-2 text-[#38d3ff] border-t border-[#00b4ff]/20 pt-0.5 mt-0.5 font-semibold">
                <span className="truncate">{bowler.shortName}</span>
                <span>
                  {bowler.wickets}-{bowler.runsConceded} ({formatOvers(bowler.ballsBowled)})
                </span>
              </div>
            )}
          </div>
        </div>

        {/* This Over + Required Run Rate Strip */}
        <div className="px-3.5 py-1.5 bg-[#040e1a] border-t border-[#00b4ff]/25 flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
          <div className="flex items-center gap-1">
            <span className="text-[#7fa8c4] mr-1 font-semibold">OV:</span>
            {inn.currentOverLog.length === 0 ? (
              <span className="text-[#4f728a]">—</span>
            ) : (
              inn.currentOverLog.map((b, i) => (
                <span
                  key={i}
                  className={`px-1.5 py-0.5 rounded-[2px] font-bold ${
                    b.isWicket
                      ? 'bg-[#e01f2d] text-white'
                      : b.outcome === 'six'
                      ? 'bg-[#00b4ff] text-[#04101f]'
                      : b.outcome === 'four'
                      ? 'bg-[#43c474] text-[#04160e]'
                      : 'bg-white/10 text-[#e6f3ff]'
                  }`}
                >
                  {b.label}
                </span>
              ))
            )}
          </div>
          {runsNeeded !== null && (
            <span className="text-[#38d3ff] font-semibold whitespace-nowrap">
              Need {runsNeeded} ({ballsLeft}b) · RRR {calculateRequiredRate(runsNeeded, ballsLeft)}
            </span>
          )}
        </div>
      </div>

      {/* Collapsible Bottom-Center/Right Gameplay Action Dock */}
      <div className="fixed bottom-4 right-4 flex flex-col items-end pointer-events-auto">
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            setDockOpen((v) => !v);
          }}
          className="mb-0.5 px-3 py-0.5 bg-[#061426]/95 border border-b-0 border-[#00b4ff]/45 text-[11px] font-semibold text-[#c7e2f5] hover:text-white inline-flex items-center gap-1 cursor-pointer"
        >
          {dockOpen ? <ChevronDown className="w-3.5 h-3.5 text-[#38d3ff]" /> : <ChevronUp className="w-3.5 h-3.5 text-[#38d3ff]" />}
          {dockOpen ? 'Hide Controls' : 'Show Controls'}
        </button>

        {dockOpen && (
          <div className="flex flex-wrap items-center justify-end gap-3 px-3.5 py-2.5 bg-[#061426]/95 border border-[#00b4ff]/50 shadow-2xl">
            {playerRole === 'batting' ? (
              <>
                {/* Interactive 360-style Shot Direction Wheel */}
                <div className="flex items-center gap-2.5">
                  <div
                    role="slider"
                    aria-label="Shot direction wheel"
                    aria-valuemin={-75}
                    aria-valuemax={75}
                    aria-valuenow={aimDeg}
                    tabIndex={-1}
                    onPointerDown={(e) => {
                      wheelDraggingRef.current = true;
                      e.currentTarget.setPointerCapture(e.pointerId);
                      updateWheelFromPointer(e.clientX, e.clientY, e.currentTarget);
                    }}
                    onPointerMove={(e) => {
                      if (!wheelDraggingRef.current) return;
                      updateWheelFromPointer(e.clientX, e.clientY, e.currentTarget);
                    }}
                    onPointerUp={() => {
                      wheelDraggingRef.current = false;
                    }}
                    className="relative w-24 h-13 select-none cursor-crosshair shrink-0"
                    title="Click or drag to aim shot direction [A / D]"
                  >
                    <svg viewBox="0 0 120 66" className="w-full h-full">
                      <path d="M 8 60 A 52 52 0 0 1 112 60 Z" fill="#08243b" stroke="#00b4ff" strokeOpacity="0.65" strokeWidth="1.5" />
                      <line x1="60" y1="60" x2="60" y2="8" stroke="rgba(56,211,255,0.22)" strokeWidth="1" />
                      <line x1="60" y1="60" x2="22" y2="24" stroke="rgba(56,211,255,0.18)" strokeWidth="1" />
                      <line x1="60" y1="60" x2="98" y2="24" stroke="rgba(56,211,255,0.18)" strokeWidth="1" />
                      <line
                        x1="60"
                        y1="60"
                        x2={60 + Math.sin((aimDeg * Math.PI) / 180) * 46}
                        y2={60 - Math.cos((aimDeg * Math.PI) / 180) * 46}
                        stroke={loft ? '#ff4757' : '#38d3ff'}
                        strokeWidth="3.5"
                        strokeLinecap="round"
                      />
                      <circle cx="60" cy="60" r="4" fill="#f5faff" />
                      <text x="15" y="54" fill="#9ec8e6" fontSize="8" fontWeight="700">LEG</text>
                      <text x="90" y="54" fill="#9ec8e6" fontSize="8" fontWeight="700">OFF</text>
                    </svg>
                  </div>

                  <div className="min-w-[110px]">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[#9ec8e6]">Shot Selection</div>
                    <div className="text-xs font-extrabold text-[#38d3ff] leading-tight mt-0.5 truncate max-w-[130px]">
                      {activeShotName}
                    </div>
                    <div className="font-mono text-[10px] text-[#dceeff] tabular-nums">
                      {aimDeg > 0 ? `+${aimDeg}° Off` : aimDeg < 0 ? `${aimDeg}° Leg` : '0° Straight'}
                    </div>
                  </div>
                </div>

                {/* Crease Shuffle + Footwork + Loft */}
                <div className="flex flex-col gap-1">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onChangeCrease(creaseOffsetX - 0.14);
                      }}
                      title="Shuffle leg-side [Q]"
                      className="px-2 py-1 text-[11px] font-bold rounded bg-white/10 hover:bg-white/15 text-[#f5f3ec] cursor-pointer"
                    >
                      &lt; Q
                    </button>
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onChangeCrease(creaseOffsetX + 0.14);
                      }}
                      title="Shuffle off-side [E]"
                      className="px-2 py-1 text-[11px] font-bold rounded bg-white/10 hover:bg-white/15 text-[#f5f3ec] cursor-pointer"
                    >
                      E &gt;
                    </button>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onChangeFootwork(footwork === 'front' ? 'back' : 'front');
                      }}
                      className="px-2 py-1 text-[11px] font-semibold rounded bg-white/10 hover:bg-white/15 text-[#f5f3ec] cursor-pointer whitespace-nowrap"
                    >
                      {footwork === 'front' ? 'Front' : 'Back'}
                    </button>
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onToggleLoft();
                      }}
                      className={`px-2 py-1 text-[11px] font-semibold rounded cursor-pointer whitespace-nowrap ${
                        loft ? 'bg-[#c94e36] text-white' : 'bg-white/10 text-[#f5f3ec] hover:bg-white/15'
                      }`}
                    >
                      {loft ? 'Loft' : 'Ground'}
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onSwing();
                  }}
                  className="px-5 py-2.5 text-sm font-extrabold uppercase tracking-wide rounded-[2px] bg-[#00b4ff] text-[#04101f] hover:bg-[#38d3ff] cursor-pointer whitespace-nowrap shadow"
                >
                  Swing [Space]
                </button>
              </>
            ) : (
              <>
                {/* Mini Interactive Pitch Target Map */}
                <div
                  role="application"
                  aria-label="Pitch line and length map"
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const nx = (e.clientX - rect.left) / rect.width;
                    const ny = (e.clientY - rect.top) / rect.height;
                    const tx = (nx - 0.5) * 1.7;
                    const tz = -1.5 + (1 - ny) * 9.5;
                    onMoveBowlerTarget(tx, tz);
                  }}
                  className="relative w-16 h-16 rounded-[2px] border border-[#00b4ff]/55 bg-[#b8844c]/35 cursor-crosshair overflow-hidden shrink-0"
                  title="Click pitch map to set line and length"
                >
                  <div className="absolute inset-x-0 top-0 h-[14%] bg-[#ef4444]/30 border-b border-white/15" />
                  <div className="absolute inset-x-0 top-[14%] h-[22%] bg-[#f59e0b]/20 border-b border-white/15" />
                  <div className="absolute inset-x-0 top-[36%] h-[32%] bg-[#22c55e]/20 border-b border-white/15" />
                  <div className="absolute inset-x-0 bottom-0 h-[32%] bg-[#38bdf8]/20" />
                  <div
                    className="absolute w-3 h-3 rounded-full border-2 border-white bg-[#00b4ff] -translate-x-1/2 -translate-y-1/2"
                    style={{
                      left: `${((bowlerTargetX + 0.85) / 1.7) * 100}%`,
                      top: `${(1 - (bowlerTargetZ + 1.5) / 9.5) * 100}%`,
                    }}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center gap-1">
                    {DELIVERY_LABELS.map((d) => (
                      <button
                        key={d.type}
                        type="button"
                        tabIndex={-1}
                        onClick={(e) => {
                          e.currentTarget.blur();
                          onSelectDelivery(d.type);
                        }}
                        className={`px-2 py-1 text-[11px] font-bold rounded-[2px] cursor-pointer whitespace-nowrap ${
                          selectedDelivery === d.type
                            ? 'bg-[#00b4ff] text-[#04101f]'
                            : 'bg-white/10 text-[#e4f2ff] hover:bg-white/15'
                        }`}
                      >
                        {d.key}. {d.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1.5 text-[10px]">
                    <span className="text-[#9ec8e6] uppercase font-semibold">Length:</span>
                    {[
                      { label: 'Yorker', z: 7.8 },
                      { label: 'Full', z: 5.9 },
                      { label: 'Good', z: 3.8 },
                      { label: 'Short', z: 0.4 },
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        tabIndex={-1}
                        onClick={(e) => {
                          e.currentTarget.blur();
                          onMoveBowlerTarget(bowlerTargetX, preset.z);
                        }}
                        className={`px-1.5 py-0.5 rounded-[2px] font-semibold cursor-pointer ${
                          activeLengthLabel === preset.label
                            ? 'bg-[#00b4ff]/25 border border-[#38d3ff] text-[#38d3ff]'
                            : 'bg-white/8 text-[#c7e2f5] hover:bg-white/15'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  tabIndex={-1}
                  disabled={(phase !== 'aiming' && !bowlingMeterActive) || waitingForOpponent}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onBowl();
                  }}
                  className={`px-5 py-2.5 text-sm font-extrabold uppercase tracking-wide rounded-[2px] cursor-pointer whitespace-nowrap disabled:opacity-45 shadow ${
                    bowlingMeterActive
                      ? 'bg-[#43c474] text-[#04160e]'
                      : 'bg-[#00b4ff] text-[#04101f] hover:bg-[#38d3ff]'
                  }`}
                >
                  {bowlingMeterActive ? 'Release [Space]' : 'Bowl [Space]'}
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
