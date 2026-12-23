import { getTeam, TEAM_CODES, TeamCode } from '../game/teams';

interface TitleScreenProps {
  selectedOvers: number;
  teamACode: TeamCode;
  teamBCode: TeamCode;
  onSelectOvers: (overs: number) => void;
  onSelectTeamA: (code: TeamCode) => void;
  onSelectTeamB: (code: TeamCode) => void;
  onStartSolo: () => void;
  onOpenMultiplayer: () => void;
  initialRoomCode?: string | null;
}

export function TitleScreen({
  selectedOvers,
  teamACode,
  teamBCode,
  onSelectOvers,
  onSelectTeamA,
  onSelectTeamB,
  onStartSolo,
  onOpenMultiplayer,
  initialRoomCode,
}: TitleScreenProps) {
  const teamA = getTeam(teamACode);
  const teamB = getTeam(teamBCode);

  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-6 md:p-12">
      {/* Subtle directional left scrim so ivory display lockup pops over golden-hour stadium */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'linear-gradient(95deg, rgba(8, 20, 16, 0.88) 0%, rgba(8, 20, 16, 0.62) 40%, rgba(8, 20, 16, 0.0) 72%)',
        }}
      />

      <div className="relative z-10 max-w-xl my-auto pointer-events-auto">
        {/* Custom Inline SVG Cricket Crest & Title Lockup */}
        <div className="flex items-center gap-4 mb-3">
          <svg viewBox="0 0 64 64" className="w-13 h-13 shrink-0" aria-hidden="true">
            <circle cx="32" cy="32" r="30" fill="#0d261c" stroke="#d8ae52" strokeWidth="2.5" />
            <rect x="22" y="16" width="4" height="32" rx="2" fill="#ebd7aa" />
            <rect x="30" y="16" width="4" height="32" rx="2" fill="#ebd7aa" />
            <rect x="38" y="16" width="4" height="32" rx="2" fill="#ebd7aa" />
            <rect x="21" y="13.5" width="10" height="2.6" rx="1.2" fill="#d8ae52" />
            <rect x="33" y="13.5" width="10" height="2.6" rx="1.2" fill="#d8ae52" />
            <circle cx="44" cy="40" r="8.5" fill="#f8f7f2" stroke="#991b1f" strokeWidth="2" />
            <path d="M38 35 Q44 40 50 45" fill="none" stroke="#991b1f" strokeWidth="1.8" strokeDasharray="2 1.8" />
          </svg>
          <div>
            <h1
              className="font-display text-6xl md:text-7xl font-bold tracking-tight text-[#f5f3ec] leading-none"
              style={{ fontFamily: 'var(--font-display)', textShadow: '0 4px 18px rgba(0,0,0,0.55)' }}
            >
              CREASE
            </h1>
            <div className="text-xs font-semibold tracking-widest uppercase text-[#d8ae52] mt-1">
              {teamA.name} vs {teamB.name}
            </div>
          </div>
        </div>

        {/* Real International Team Matchup Selectors */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 my-5">
          <div className="p-3 rounded bg-[#091c15]/92 border border-white/15">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#d8ae52]">Your Team</span>
              <span className="text-[11px] text-[#c5d6cc] truncate">{teamA.players[0].shortName} · {teamA.players[2].shortName}</span>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {TEAM_CODES.map((code) => {
                const t = getTeam(code);
                const active = code === teamACode;
                return (
                  <button
                    key={code}
                    type="button"
                    aria-label={`Select your team ${t.name}`}
                    onClick={() => onSelectTeamA(code)}
                    className={`py-1.5 text-xs font-bold rounded transition-colors cursor-pointer whitespace-nowrap border ${
                      active
                        ? 'text-white border-[#d8ae52]'
                        : 'bg-white/5 text-[#d7e2dc] border-transparent hover:bg-white/12'
                    }`}
                    style={active ? { backgroundColor: t.primaryCss } : undefined}
                  >
                    {code}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="p-3 rounded bg-[#091c15]/92 border border-white/15">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#d8ae52]">Opponent</span>
              <span className="text-[11px] text-[#c5d6cc] truncate">{teamB.players[0].shortName} · {teamB.players[7].shortName}</span>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {TEAM_CODES.map((code) => {
                const t = getTeam(code);
                const active = code === teamBCode;
                return (
                  <button
                    key={code}
                    type="button"
                    aria-label={`Select opponent ${t.name}`}
                    onClick={() => onSelectTeamB(code)}
                    className={`py-1.5 text-xs font-bold rounded transition-colors cursor-pointer whitespace-nowrap border ${
                      active
                        ? 'text-white border-[#d8ae52]'
                        : 'bg-white/5 text-[#d7e2dc] border-transparent hover:bg-white/12'
                    }`}
                    style={active ? { backgroundColor: t.primaryCss } : undefined}
                  >
                    {code}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Match Format Selector */}
        <div className="mb-6">
          <div className="text-[11px] font-semibold tracking-wider uppercase text-[#d8ae52] mb-2">
            Match Format
          </div>
          <div className="inline-flex items-center gap-1 p-1 rounded-md bg-[#0b1f17]/92 border border-[#d8ae52]/30">
            {[1, 2, 5].map((ov) => (
              <button
                key={ov}
                type="button"
                onClick={() => onSelectOvers(ov)}
                className={`px-4 py-1.5 text-sm font-semibold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  selectedOvers === ov
                    ? 'bg-[#d8ae52] text-[#0d1f17]'
                    : 'text-[#e6e3d8] hover:text-white hover:bg-white/10'
                }`}
              >
                {ov} {ov === 1 ? 'Over' : 'Overs'}
              </button>
            ))}
          </div>
        </div>

        {/* Primary Menu Actions */}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            data-start="true"
            onClick={onStartSolo}
            className="px-7 py-3 text-base font-bold rounded-md bg-[#d8ae52] text-[#0b1d15] hover:bg-[#e5bf69] transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-lg"
          >
            Play Match
          </button>

          <button
            type="button"
            onClick={onOpenMultiplayer}
            className="px-6 py-3 text-base font-semibold rounded-md bg-[#0d241b]/94 text-[#f5f3ec] border border-[#f5f3ec]/25 hover:border-[#d8ae52] hover:text-[#f8e6b4] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {initialRoomCode ? `Join Room ${initialRoomCode}` : 'Play with Friends'}
          </button>
        </div>
      </div>

      {/* Single flat borderless control hint line */}
      <div className="relative z-10 text-xs md:text-sm text-[#e6e2d4]/85 hud-text-shadow font-medium">
        A / D Aim Wheel · Q / E Shuffle · W / S Footwork · Shift Loft · Space Swing / Bowl · C Camera · P Pause
      </div>
    </div>
  );
}
