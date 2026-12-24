import { calculateRunRate, formatOvers } from '../game/rules';
import { getTeam } from '../game/teams';
import type { MatchState } from '../game/types';

interface ResultModalProps {
  mode: 'paused' | 'innings_break' | 'match_over';
  match: MatchState;
  isMultiplayer: boolean;
  onResume: () => void;
  onSettings: () => void;
  onStartSecondInnings: () => void;
  onRestart: () => void;
  onReturnTitle: () => void;
}

export function ResultModal({
  mode,
  match,
  isMultiplayer,
  onResume,
  onSettings,
  onStartSecondInnings,
  onRestart,
  onReturnTitle,
}: ResultModalProps) {
  const inn = match.currentInnings;
  const first = match.firstInningsSummary;
  const batTeam = getTeam(inn.battingTeamCode);

  const battersWhoBatted = inn.batterStats.filter(
    (b, idx) => b.balls > 0 || b.out || idx === inn.strikerIndex || idx === inn.nonStrikerIndex,
  );
  const bowlersWhoBowled = inn.bowlerStats.filter((bw) => bw.ballsBowled > 0 || bw.runsConceded > 0);

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-[#040d1c]/82">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={mode === 'paused' ? (isMultiplayer ? 'Online match continues' : 'Match Paused') : mode === 'innings_break' ? 'Innings Complete' : 'Match Result'}
        className="w-full max-w-lg rounded-lg bg-[#081525] border border-[#ccff38]/40 text-[#ffffff] shadow-2xl overflow-hidden"
      >
        <div className="h-1.5 w-full" style={{ backgroundColor: batTeam.primaryCss }} />
        <div className="p-6 space-y-4">
          <div className="text-center">
            <div className="text-xs uppercase tracking-widest text-[#ccff38] font-semibold mb-1">
              {mode === 'paused' ? 'Match Paused' : mode === 'innings_break' ? 'Innings Break' : 'Final Result'}
            </div>
            <h2 className="text-4xl font-bold tracking-tight" style={{ fontFamily: 'var(--font-display)' }}>
              {mode === 'paused'
                ? `${batTeam.name} ${inn.runs}/${inn.wickets}`
                : mode === 'innings_break'
                ? `Target: ${match.targetRuns}`
                : match.resultText || 'Match Complete'}
            </h2>
            {mode === 'innings_break' && (
              <p className="text-sm text-[#b9ced8] mt-1">
                {batTeam.name} posted {inn.runs}/{inn.wickets} in {formatOvers(inn.legalBalls)} overs
              </p>
            )}
          </div>

          {/* Summary Stat Tiles */}
          <div className="grid grid-cols-3 gap-2.5 text-center">
            <div className="p-2.5 rounded bg-[#071426] border border-white/10">
              <div className="text-[11px] uppercase text-[#8ea5b0]">Score</div>
              <div className="font-mono text-xl font-bold tabular-nums mt-0.5">
                {inn.runs}/{inn.wickets}
              </div>
            </div>
            <div className="p-2.5 rounded bg-[#071426] border border-white/10">
              <div className="text-[11px] uppercase text-[#8ea5b0]">Run Rate</div>
              <div className="font-mono text-xl font-bold tabular-nums mt-0.5">
                {calculateRunRate(inn.runs, inn.legalBalls)}
              </div>
            </div>
            <div className="p-2.5 rounded bg-[#071426] border border-white/10">
              <div className="text-[11px] uppercase text-[#8ea5b0]">4s · 6s</div>
              <div className="font-mono text-xl font-bold tabular-nums mt-0.5">
                {inn.fours} · {inn.sixes}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 text-xs text-[#b7c9dd] tabular-nums">
            <b>Extras {inn.extras}</b>
            <span>Wides {inn.wides} · No balls {inn.noBalls}</span>
          </div>

          {/* Real Player Batting & Bowling Scorecard */}
          {battersWhoBatted.length > 0 && (
            <div className="rounded bg-[#071426] border border-white/10 overflow-hidden text-xs">
              <div className="px-3 py-1.5 bg-white/5 text-[#ccff38] font-semibold flex justify-between">
                <span>{batTeam.name} Batting</span>
                <span className="font-mono">R (B) · 4s/6s</span>
              </div>
              <div className="divide-y divide-white/5 max-h-32 overflow-y-auto">
                {battersWhoBatted.map((b) => (
                  <div key={b.playerId} className="px-3 py-1.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-semibold text-[#ffffff]">{b.shortName}</span>
                      <span className="text-[10px] text-[#8ea5b0] ml-2 truncate">
                        {b.out ? b.dismissalText : 'not out'}
                      </span>
                    </div>
                    <span className="font-mono tabular-nums text-[#e5ecf8] whitespace-nowrap">
                      {b.runs} ({b.balls}) · {b.fours}/{b.sixes}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {bowlersWhoBowled.length > 0 && (
            <div className="rounded bg-[#071426] border border-white/10 overflow-hidden text-xs">
              <div className="px-3 py-1.5 bg-white/5 text-[#ccff38] font-semibold flex justify-between">
                <span>Bowling Figures</span>
                <span className="font-mono">O · W-R</span>
              </div>
              <div className="divide-y divide-white/5 max-h-24 overflow-y-auto">
                {bowlersWhoBowled.map((bw) => (
                  <div key={bw.playerId} className="px-3 py-1.5 flex items-center justify-between">
                    <span className="font-semibold text-[#ffffff]">{bw.shortName}</span>
                    <span className="font-mono tabular-nums text-[#e5ecf8]">
                      {formatOvers(bw.ballsBowled)} · {bw.wickets}-{bw.runsConceded}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {mode === 'match_over' && first && (
            <div className="text-xs text-[#b8cfd8] bg-[#071426] border border-white/10 rounded px-3.5 py-2 flex justify-between font-mono tabular-nums">
              <span>
                1st: {first.battingTeamCode} {first.runs}/{first.wickets}
              </span>
              <span>
                2nd: {inn.battingTeamCode} {inn.runs}/{inn.wickets}
              </span>
            </div>
          )}

          <div className="flex flex-col gap-2 pt-1">
            {mode === 'paused' && (
              <button
                type="button"
                onClick={onResume}
                className="w-full py-2.5 rounded font-bold bg-[#ccff38] text-[#081525] hover:bg-[#e2ff87] cursor-pointer"
              >
                Resume Match
              </button>
            )}
            {mode === 'paused' && (
              <button type="button" onClick={onSettings} className="w-full py-2.5 rounded font-bold bg-white/10 hover:bg-white/20">
                Settings
              </button>
            )}
            {mode === 'innings_break' && (
              <button
                type="button"
                data-start="true"
                onClick={onStartSecondInnings}
                className="w-full py-2.5 rounded font-bold bg-[#ccff38] text-[#081525] hover:bg-[#e2ff87] cursor-pointer"
              >
                {isMultiplayer ? 'Start 2nd Innings' : 'Bowl second innings'}
              </button>
            )}
            {(mode === 'match_over' || mode === 'paused') && (
              <button
                type="button"
                data-start={mode === 'match_over' ? 'true' : undefined}
                onClick={onRestart}
                className="w-full py-2.5 rounded font-bold bg-[#254361] text-white hover:bg-[#355672] cursor-pointer"
              >
                {mode === 'match_over' ? (isMultiplayer ? 'Rematch' : 'Play Again') : 'Restart Match'}
              </button>
            )}
            <button
              type="button"
              onClick={onReturnTitle}
              className="w-full py-2 rounded text-sm text-[#c5d6dd] hover:text-white hover:bg-white/5 cursor-pointer"
            >
              Back to Title
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
