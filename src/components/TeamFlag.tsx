import india from 'flag-icons/flags/4x3/in.svg';
import australia from 'flag-icons/flags/4x3/au.svg';
import england from 'flag-icons/flags/4x3/gb-eng.svg';
import southAfrica from 'flag-icons/flags/4x3/za.svg';
import newZealand from 'flag-icons/flags/4x3/nz.svg';
import pakistan from 'flag-icons/flags/4x3/pk.svg';
import sriLanka from 'flag-icons/flags/4x3/lk.svg';
import { getTeam, type TeamCode } from '../game/teams';

const flags: Partial<Record<TeamCode, string>> = { IND: india, AUS: australia, ENG: england, RSA: southAfrica, NZ: newZealand, PAK: pakistan, SL: sriLanka };

export function TeamFlag({ code }: { code: TeamCode }) {
  if (flags[code]) return <img className="team-flag" alt="" src={flags[code]} />;
  if (code === 'WI') return <span className="team-flag wi" aria-hidden="true">WI</span>;
  const team = getTeam(code);
  return (
    <span className="team-flag monogram" aria-hidden="true"
      style={{ backgroundColor: team.primaryCss, borderBottomColor: team.secondaryCss }}>
      {code}
    </span>
  );
}
