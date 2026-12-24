import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowRight, ChevronDown, Keyboard, Settings2, UsersRound, ClipboardList } from 'lucide-react';
import { gsap } from 'gsap';
import { competitionTeams, getTeam, isIPL, type TeamCode } from '../game/teams';
import { CompetitionSwitch, SquadSheet } from './Competition';
import { TeamFlag } from './TeamFlag';

interface TitleScreenProps {
  selectedOvers: number;
  teamACode: TeamCode;
  teamBCode: TeamCode;
  onSelectOvers: (overs: number) => void;
  onMatchup: (home: TeamCode, away: TeamCode) => void;
  onStartSolo: () => void;
  onOpenMultiplayer: () => void;
  onSettings: () => void;
  initialRoomCode?: string | null;
}

function TeamPicker({ label, code, opponent, onSelect }: {
  opponent: TeamCode;
  label: string;
  code: TeamCode;
  onSelect: (code: TeamCode) => void;
}) {
  return (
    <label className="team-picker">
      <span className="eyebrow">{label}</span>
      <span className="team-name" key={code}>
        <TeamFlag code={code} />
        <strong className={isIPL(code) ? 'franchise' : getTeam(code).name.length > 9 ? 'long-name' : undefined}>{getTeam(code).name}</strong>
        <ChevronDown size={16} strokeWidth={2.5} />
      </span>
      <select aria-label={label} value={code} onChange={e => onSelect(e.target.value as TeamCode)}>
        {competitionTeams(code).map(c => <option value={c} key={c} disabled={opponent === c}>{getTeam(c).name}</option>)}
      </select>
    </label>
  );
}

export function TitleScreen({
  selectedOvers, teamACode, teamBCode, onSelectOvers, onMatchup,
  onStartSolo, onOpenMultiplayer, onSettings, initialRoomCode,
}: TitleScreenProps) {
  const [squadsOpen, setSquadsOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const media = gsap.matchMedia();
    media.add('(prefers-reduced-motion: no-preference)', () => {
      gsap.from('.reveal-item', { x: -34, opacity: 0, duration: .54, ease: 'power3.out', stagger: .065 });
      gsap.from('.seam', { rotation: -110, duration: .74, ease: 'power3.out', transformOrigin: 'center' });
    }, panel);
    return () => media.revert();
  }, []);

  return (
    <main className="title-view" ref={panel}>
      <button type="button" className="title-settings" onClick={onSettings}>
        <Settings2 size={18} /> Settings
      </button>
      <div className="match-setup">
        <h1 className="brand reveal-item">
          <svg aria-hidden="true" viewBox="0 0 90 90">
            <g className="seam">
              <circle cx="45" cy="45" r="43" fill="currentColor" />
              <g fill="none" stroke="#071525" transform="rotate(36 45 45)">
                <path d="M42 0 Q16 45 42 90M48 0 Q22 45 48 90" strokeWidth="3"/>
                <path d="M36 0 Q10 45 36 90M54 0 Q28 45 54 90" strokeDasharray="4 3" strokeWidth="2"/>
              </g>
            </g>
          </svg>
          <span>Crease</span>
        </h1>
        <div className="competition-row reveal-item">
          <CompetitionSwitch team={teamACode} onSwitch={onMatchup} />
          <button className="squads-link" aria-haspopup="dialog" onClick={() => setSquadsOpen(true)}>
            <ClipboardList size={16} /> Squads
          </button>
        </div>
        <div className="matchup reveal-item">
          <TeamPicker label="Your team" code={teamACode} opponent={teamBCode} onSelect={home => onMatchup(home, teamBCode)} />
          <span className="versus">VS</span>
          <TeamPicker label="Opponent" code={teamBCode} opponent={teamACode} onSelect={away => onMatchup(teamACode, away)} />
        </div>
        <div className="format reveal-item">
          <span className="eyebrow">Overs per innings</span>
          <div role="group" aria-label="Overs per innings">
            {[1, 2, 5].map(ov => (
              <button type="button" key={ov} onClick={() => onSelectOvers(ov)}
                aria-label={ov + (ov === 1 ? ' over' : ' overs')} aria-pressed={selectedOvers === ov}>{ov}</button>
            ))}
          </div>
        </div>
        <div className="start-actions reveal-item">
          <button type="button" data-start="true" onClick={onStartSolo}>
            Play Match <ArrowRight size={24} strokeWidth={2.6} />
          </button>
          <button type="button" onClick={onOpenMultiplayer}>
            <UsersRound size={19} />
            {initialRoomCode ? 'Join ' + initialRoomCode : 'Play with Friends'}
          </button>
        </div>
      </div>
      {squadsOpen && <SquadSheet initialTeam={teamACode} onClose={() => setSquadsOpen(false)} />}
      <button className="control-guide reveal-item" onClick={onSettings}>
        <Keyboard size={19} /> <span><kbd>A</kbd> <kbd>D</kbd> Aim</span>
        <span><kbd>Shift</kbd> Loft</span> <span><kbd>Space</kbd> Swing / Bowl</span>
        <span><kbd>P</kbd> Pause</span>
      </button>
    </main>
  );
}
