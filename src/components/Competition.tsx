import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import {
  competitionTeams, getTeam, INTERNATIONAL_CODES, IPL_CODES, isIPL,
  type PlayerProfile, type TeamCode,
} from '../game/teams';
import { TeamFlag } from './TeamFlag';

interface CompetitionProps {
  team: TeamCode;
  onSwitch: (first: TeamCode, second: TeamCode) => void;
}

export function CompetitionSwitch({ team, onSwitch }: CompetitionProps) {
  const ipl = isIPL(team);
  return (
    <div className="competition-switch" role="group" aria-label="Competition">
      <button aria-pressed={!ipl} onClick={() => ipl && onSwitch(INTERNATIONAL_CODES[0], INTERNATIONAL_CODES[1])}>
        International
      </button>
      <button aria-pressed={ipl} onClick={() => !ipl && onSwitch(IPL_CODES[0], IPL_CODES[1])}>IPL</button>
    </div>
  );
}

const roles = { BAT: 'Batter', WK: 'Keeper', AR: 'All-rounder', FAST: 'Pace', SPIN: 'Spin' };

function PlayerList({ players, label }: { players: PlayerProfile[]; label: string }) {
  return (
    <section>
      <h3 className="eyebrow">{label} · {players.length}</h3>
      <ul>
        {players.map(player => (
          <li key={player.id}><span>{player.name}</span><small>{roles[player.role]}</small></li>
        ))}
      </ul>
    </section>
  );
}

export function SquadSheet({ initialTeam, onClose }: { initialTeam: TeamCode; onClose: () => void }) {
  const [code, setCode] = useState(initialTeam);
  const dialog = useRef<HTMLDialogElement>(null);
  const team = getTeam(code);
  const reserves = team.squad?.filter(player => !team.players.some(p => p.id === player.id)) ?? [];
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);

  return (
    <dialog className="squad-sheet" aria-label="Squads" ref={dialog} onCancel={onClose}>
      <header>
        <h2>{isIPL(code) ? 'IPL' : 'International'} squads</h2>
        <button aria-label="Close squads" onClick={onClose}><X size={21} /></button>
      </header>
      <div className="squad-selector">
        <TeamFlag code={code} />
        <select aria-label="View squad" value={code} onChange={e => setCode(e.target.value as TeamCode)}>
          {competitionTeams(code).map(c => <option key={c} value={c}>{getTeam(c).name}</option>)}
        </select>
      </div>
      <div className={reserves.length ? 'squad-lists with-reserves' : 'squad-lists'}>
        <PlayerList label="Suggested game XI" players={team.players} />
        {reserves.length > 0 && <PlayerList label="Other squad members" players={reserves} />}
      </div>
    </dialog>
  );
}
