import { useState } from 'react';
import { Copy, Check, RefreshCw, X } from 'lucide-react';
import { competitionTeams, getTeam, isIPL, type TeamCode } from '../game/teams';
import { CompetitionSwitch } from './Competition';
import type { PublicRoomListing, RoomChatMessage, RoomSnapshot } from '../shared/protocol';

interface LobbyModalProps {
  playerId: string;
  connected: boolean;
  room: RoomSnapshot | null;
  publicRooms: PublicRoomListing[];
  chat: RoomChatMessage[];
  error: string | null;
  defaultRoomCode?: string;
  defaultTeamCode?: TeamCode;
  defaultOvers: number;
  onClose: () => void;
  onClearError: () => void;
  onRefreshRooms: () => void;
  onCreateRoom: (name: string, teamCode: TeamCode, overs: number, battingFirst: 'A' | 'B') => void;
  onJoinRoom: (code: string, name: string, teamCode: TeamCode) => void;
  onLeaveRoom: () => void;
  onUpdateSettings: (overs?: number, battingFirst?: 'A' | 'B', teamCode?: TeamCode) => void;
  onStartMatch: () => void;
  onSendChat: (text: string) => void;
}

export function LobbyModal({
  playerId,
  connected,
  room,
  publicRooms,
  chat,
  error,
  defaultRoomCode = '',
  defaultTeamCode = 'IND',
  defaultOvers,
  onClose,
  onClearError,
  onRefreshRooms,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onUpdateSettings,
  onStartMatch,
  onSendChat,
}: LobbyModalProps) {
  const [name, setName] = useState('Player');
  const [myTeamCode, setMyTeamCode] = useState<TeamCode>(defaultTeamCode);
  const [codeInput, setCodeInput] = useState(defaultRoomCode);
  const [overs, setOvers] = useState(defaultOvers);
  const [battingFirst, setBattingFirst] = useState<'A' | 'B'>('A');
  const [chatText, setChatText] = useState('');
  const [copied, setCopied] = useState(false);
  const [showInvite, setShowInvite] = useState(false);

  const isHost = room?.hostId === playerId;
  const me = room?.players.find(p => p.id === playerId);
  const opponent = room?.players.find(p => p.id !== playerId);

  function joinRoom(code: string) {
    const host = publicRooms.find(r => r.code === code)?.hostTeamCode;
    const choice = host && (myTeamCode === host || isIPL(myTeamCode) !== isIPL(host))
      ? competitionTeams(host).find(c => c !== host)!
      : myTeamCode;
    onJoinRoom(code, name.trim() || 'Challenger', choice);
  }
  const inviteUrl = room ? `${window.location.origin}/?room=${room.code}` : '';

  const copyInvite = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setShowInvite(true);
      setCopied(false);
    }
  };

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-[#040d1c]/78">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Multiplayer Lobby"
        className="w-full max-w-2xl rounded-lg bg-[#081525] border border-[#ccff38]/35 text-[#ffffff] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <div>
            <h2
              className="text-2xl font-bold tracking-tight"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {room ? `Match Room · ${room.code}` : 'Play with Friends'}
            </h2>
            <p className="text-xs text-[#b7c9dd] mt-0.5">
              {connected ? 'Connected to live match server' : 'Connecting to match server...'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (room) onLeaveRoom();
              onClose();
            }}
            aria-label="Close multiplayer lobby"
            className="p-2 rounded text-[#d3dfed] hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="mx-6 mt-4 px-4 py-2.5 rounded bg-[#5e1f22] border border-[#d46060]/50 text-sm text-[#fde8e8] flex items-center justify-between">
            <span>{error}</span>
            <button
              type="button"
              onClick={onClearError}
              className="text-xs underline ml-3 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {!room ? (
          <div className="p-6 space-y-6">
            {/* Player Display Name & Team Selection */}
            <div className="space-y-3">
              <div>
                <label htmlFor="mp-name" className="block text-xs font-medium text-[#ccff38] uppercase tracking-wider mb-1.5">
                  Your Name
                </label>
                <input
                  id="mp-name"
                  type="text"
                  maxLength={18}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Enter captain name"
                  className="w-full px-3.5 py-2 rounded bg-[#061121] border border-white/15 text-[#ffffff] placeholder-[#728c7d] focus:outline-none focus:border-[#ccff38]"
                />
              </div>
              <div>
                <div className="mb-3 flex items-center justify-between flex-wrap gap-2">
                  <CompetitionSwitch team={myTeamCode} onSwitch={code => setMyTeamCode(code)} />
                  <span className="text-xs font-semibold text-[#ccff38]">{getTeam(myTeamCode).name}</span>
                </div>
                <div className={isIPL(myTeamCode) ? 'grid grid-cols-5 sm:grid-cols-10 gap-1.5' : 'grid grid-cols-4 sm:grid-cols-8 gap-1.5'}>
                  {competitionTeams(myTeamCode).map((code) => {
                    const t = getTeam(code);
                    const active = code === myTeamCode;
                    return (
                      <button
                        key={code}
                        type="button"
                        onClick={() => setMyTeamCode(code)}
                        aria-pressed={active}
                        title={t.name}
                        className={`py-1.5 text-xs font-bold rounded border cursor-pointer ${
                          active ? 'text-white border-[#ccff38]' : 'bg-white/5 text-[#d7e2ed] border-transparent hover:bg-white/12'
                        }`}
                        style={active ? { backgroundColor: t.primaryCss, backgroundImage: 'linear-gradient(#02091455,#02091466)' } : undefined}
                      >
                        {code}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Create Private Room */}
              <div className="p-4 rounded bg-[#0e2036] border border-white/10 space-y-4">
                <h3 className="text-base font-semibold text-[#ffffff]">Host a Match</h3>

                <div>
                  <span className="block text-xs text-[#b7c9dd] mb-1.5">Overs per Innings</span>
                  <div className="flex gap-1.5">
                    {[1, 2, 5].map((o) => (
                      <button
                        key={o}
                        type="button"
                        onClick={() => setOvers(o)}
                        className={`flex-1 py-1.5 text-sm font-semibold rounded cursor-pointer transition-colors ${
                          overs === o
                            ? 'bg-[#ccff38] text-[#081525]'
                            : 'bg-white/5 text-[#d7e2ed] hover:bg-white/10'
                        }`}
                      >
                        {o}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="block text-xs text-[#b7c9dd] mb-1.5">First Role</span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => setBattingFirst('A')}
                      className={`flex-1 py-1.5 text-sm font-semibold rounded cursor-pointer transition-colors ${
                        battingFirst === 'A'
                          ? 'bg-[#3767a2] text-white'
                          : 'bg-white/5 text-[#d7e2ed] hover:bg-white/10'
                      }`}
                    >
                      Bat First
                    </button>
                    <button
                      type="button"
                      onClick={() => setBattingFirst('B')}
                      className={`flex-1 py-1.5 text-sm font-semibold rounded cursor-pointer transition-colors ${
                        battingFirst === 'B'
                          ? 'bg-[#3767a2] text-white'
                          : 'bg-white/5 text-[#d7e2ed] hover:bg-white/10'
                      }`}
                    >
                      Bowl First
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onCreateRoom(name.trim() || 'Captain', myTeamCode, overs, battingFirst)}
                  className="w-full py-2.5 rounded font-bold bg-[#ccff38] text-[#081525] hover:bg-[#e2ff87] transition-colors cursor-pointer"
                >
                  Create Room
                </button>
              </div>

              {/* Join by Code */}
              <div className="p-4 rounded bg-[#0e2036] border border-white/10 flex flex-col justify-between space-y-4">
                <div className="space-y-3">
                  <h3 className="text-base font-semibold text-[#ffffff]">Join with Room Code</h3>
                  <label htmlFor="mp-code" className="block text-xs text-[#b7c9dd]">
                    Ask your friend for their 4-character room code
                  </label>
                  <input
                    id="mp-code"
                    type="text"
                    maxLength={6}
                    value={codeInput}
                    onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                    placeholder="e.g. K7M4"
                    className="w-full px-3.5 py-2.5 rounded bg-[#061121] border border-white/15 font-mono text-lg tracking-widest text-center uppercase text-[#ffffff] placeholder-[#5c7868] focus:outline-none focus:border-[#ccff38]"
                  />
                </div>
                <button
                  type="button"
                  disabled={!codeInput.trim()}
                  onClick={() => joinRoom(codeInput.trim())}
                  className="w-full py-2.5 rounded font-bold bg-[#254361] text-white hover:bg-[#355672] disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  Join Match
                </button>
              </div>
            </div>

            {/* Active Open Rooms */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium uppercase tracking-wider text-[#b7c9dd]">
                  Active Rooms
                </span>
                <button
                  type="button"
                  onClick={onRefreshRooms}
                  className="inline-flex items-center gap-1 text-xs text-[#ccff38] hover:underline cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Refresh
                </button>
              </div>
              {publicRooms.length === 0 ? (
                <div className="text-xs text-[#a8bed9] py-3 text-center border border-dashed border-white/10 rounded">
                  No active rooms yet. Host a match and share the code with a friend.
                </div>
              ) : (
                <div className="divide-y divide-white/10 border border-white/10 rounded overflow-hidden">
                  {publicRooms.map((r) => (
                    <div key={r.code} className="flex items-center justify-between px-4 py-2.5 bg-[#0e2036]">
                      <div className="text-sm">
                        <span className="font-mono font-semibold text-[#ccff38] mr-2.5">{r.code}</span>
                        <span className="text-[#e8e5db]">{r.hostName}</span>
                        <span className="text-xs text-[#a8bed9] ml-2">
                          · {isIPL(r.hostTeamCode) ? 'IPL' : 'International'} · {r.hostTeamCode} · {r.totalOvers} ov · {r.playerCount}/2
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={r.playerCount >= 2 || r.status !== 'lobby'}
                        onClick={() => joinRoom(r.code)}
                        className="px-3 py-1 text-xs font-semibold rounded bg-[#254361] text-white hover:bg-[#355672] disabled:opacity-40 cursor-pointer"
                      >
                        {r.playerCount >= 2 ? 'Full' : 'Join'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          /* Inside Created / Joined Waiting Room */
          <div className="p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded bg-[#0e2036] border border-[#ccff38]/25">
              <div>
                <div className="text-xs text-[#b7c9dd] uppercase tracking-wider">Invite Code</div>
                <div className="font-mono text-3xl font-bold tracking-widest text-[#ccff38] tabular-nums">
                  {room.code}
                </div>
              </div>
              <button
                type="button"
                onClick={copyInvite}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded bg-white/10 hover:bg-white/15 text-[#ffffff] cursor-pointer whitespace-nowrap"
              >
                {copied ? <Check className="w-4 h-4 text-[#6ad68f]" /> : <Copy className="w-4 h-4" />}
                {copied ? 'Copied Invite Link' : 'Copy Invite Link'}
              </button>
            </div>

            {showInvite && <input aria-label="Invite link" className="w-full select-all" readOnly value={inviteUrl} />}
            {me && (
              <label className="room-team">
                {isIPL(me.teamCode) ? 'IPL team' : 'National team'}
                <select aria-label="Your team" value={me.teamCode}
                  onChange={e => onUpdateSettings(undefined, undefined, e.target.value as TeamCode)}>
                  {competitionTeams(me.teamCode).map(team => (
                    <option value={team} key={team} disabled={team === opponent?.teamCode}>{getTeam(team).name}</option>
                  ))}
                </select>
              </label>
            )}
            {/* Players Roster */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[0, 1].map((slotIdx) => {
                const pl = room.players[slotIdx];
                const teamLabel = slotIdx === 0 ? (room.battingFirst === 'A' ? 'Batting 1st' : 'Bowling 1st') : (room.battingFirst === 'B' ? 'Batting 1st' : 'Bowling 1st');
                return (
                  <div
                    key={slotIdx}
                    className={`p-4 rounded border ${
                      pl ? 'bg-[#1d344f] border-[#ccff38]/40' : 'bg-[#061121] border-dashed border-white/15'
                    }`}
                  >
                    <div className="text-xs text-[#b7c9dd] mb-1">
                      Player {slotIdx + 1} · {teamLabel}
                    </div>
                    {pl ? (
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-base text-[#ffffff]">
                          {pl.name} · {getTeam(pl.teamCode).name} {pl.id === playerId ? '(You)' : ''}
                        </span>
                        <span className="text-xs text-[#ccff38]">
                          {pl.connected ? 'Ready' : 'Away'}
                        </span>
                      </div>
                    ) : (
                      <div className="text-sm text-[#a8bed9]">Waiting for friend to join...</div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Host Controls */}
            {isHost && (
              <div className="flex flex-wrap items-center gap-4 text-sm">
                <div className="flex items-center gap-2">
                  <span className="text-[#b7c9dd]">Overs:</span>
                  {[1, 2, 5].map((ov) => (
                    <button
                      key={ov}
                      type="button"
                      onClick={() => onUpdateSettings(ov, undefined)}
                      className={`px-3 py-1 rounded font-semibold cursor-pointer ${
                        room.totalOvers === ov ? 'bg-[#ccff38] text-[#081525]' : 'bg-white/10 text-[#e0dfd6]'
                      }`}
                    >
                      {ov}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => onUpdateSettings(undefined, room.battingFirst === 'A' ? 'B' : 'A')}
                  className="px-3 py-1 rounded bg-white/10 hover:bg-white/15 text-[#e0dfd6] cursor-pointer"
                >
                  Swap Bat / Bowl First
                </button>
              </div>
            )}

            {/* Quick Room Chat */}
            <div className="rounded bg-[#061121] border border-white/10 p-3 space-y-2">
              <div className="max-h-24 overflow-y-auto space-y-1 text-xs">
                {chat.length === 0 ? (
                  <div className="text-[#a8bed9]">Chat with your opponent while setting up...</div>
                ) : (
                  chat.map((m) => (
                    <div key={m.id}>
                      <span className="font-semibold text-[#ccff38]">{m.senderName}: </span>
                      <span className="text-[#e5ecf8]">{m.text}</span>
                    </div>
                  ))
                )}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!chatText.trim()) return;
                  onSendChat(chatText.trim());
                  setChatText('');
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  placeholder="Say hello..."
                  className="flex-1 min-w-0 px-3 py-1.5 text-xs rounded bg-[#081525] border border-white/15 text-[#ffffff] focus:outline-none focus:border-[#ccff38]"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 text-xs font-semibold rounded bg-white/10 hover:bg-white/15 text-[#ffffff] cursor-pointer"
                >
                  Send
                </button>
              </form>
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={onLeaveRoom}
                className="px-4 py-2 text-sm text-[#d3dfed] hover:text-white cursor-pointer"
              >
                Leave Room
              </button>
              {isHost ? (
                <button
                  type="button"
                  disabled={room.players.length < 2}
                  onClick={onStartMatch}
                  className="px-6 py-2.5 rounded font-bold bg-[#ccff38] text-[#081525] hover:bg-[#e2ff87] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                >
                  {room.players.length < 2 ? 'Waiting for Opponent...' : 'Start Match'}
                </button>
              ) : (
                <span className="text-sm text-[#ccff38]">Waiting for host to start...</span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
