import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Settings, CAMERAS, type Quality } from './components/Settings';
import { LobbyModal } from './components/LobbyModal';
import { Tactics, type TacticsMenu } from './components/Tactics';
import { DELIVERIES, FIELDS, lookupShot, validField } from './game/tactics';
import { PlayingHUD } from './components/PlayingHUD';
import { ResultModal } from './components/ResultModal';
import { TitleScreen } from './components/TitleScreen';
import { createDeliveryPreset, type DeliveryLengthLabel } from './game/physics';
import {
  applyDeliveryOutcome,
  createMatchState,
  generateAiDeliveryPlan,
  generateAiShotInput,
  startSecondInnings,
} from './game/rules';
import type {
  DeliveryOutcome,
  DeliveryPlan,
  DeliveryType,
  FootworkType,
  MatchState,
  ShotInput,
  Vec3,
} from './game/types';
import { competitionTeams, getTeam, getTeamBowlers, type TeamCode } from './game/teams';
import { useMultiplayer } from './net/useMultiplayer';
import { CameraPreset, CricketSceneEngine } from './scene/CricketScene';

type AppScreen = 'title' | 'playing' | 'paused' | 'innings_break' | 'match_over';

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<CricketSceneEngine | null>(null);

  const [screen, setScreen] = useState<AppScreen>('title');
  const [selectedOvers, setSelectedOvers] = useState<number>(2);
  const [teamACode, setTeamACode] = useState<TeamCode>('IND');
  const [teamBCode, setTeamBCode] = useState<TeamCode>('AUS');
  const [lobbyOpen, setLobbyOpen] = useState(false);
  const [urlRoomCode] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('room');
    return code ? code.trim().toUpperCase().slice(0, 6) : null;
  });

  const [match, setMatch] = useState<MatchState>(() =>
    createMatchState({
      mode: 'solo',
      totalOvers: 2,
      maxWickets: 5,
      teamACode: 'IND',
      teamBCode: 'AUS',
      teamAName: getTeam('IND').name,
      teamBName: getTeam('AUS').name,
    }),
  );
  const [playPhase, setPlayPhase] = useState<'aiming' | 'runup' | 'in_flight' | 'shot_flight' | 'outcome'>('aiming');
  const [lastOutcome, setLastOutcome] = useState<DeliveryOutcome | null>(null);
  const [timingProgress, setTimingProgress] = useState(0);
  const [timingInWindow, setTimingInWindow] = useState(false);
  const [speedGun, setSpeedGun] = useState<{
    speedKph: number;
    deliveryType: DeliveryType;
    lengthLabel: DeliveryLengthLabel;
  } | null>(null);
  const [bowlingMeterActive, setBowlingMeterActive] = useState(false);
  const [bowlingMeterValue, setBowlingMeterValue] = useState(0.5);

  const [ready, setReady] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [quality, setQuality] = useState<Quality>('auto');
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('auto');

  const [commentary, setCommentary] = useState(true);
  const [menu, setMenu] = useState<TacticsMenu | null>(null);
  const [field, setField] = useState(FIELDS[0].ids);
  const [selectedShot, setSelectedShot] = useState<string | null>(null);
  const [aimDeg, setAimDeg] = useState(0);
  const [loft, setLoft] = useState(false);
  const [footwork, setFootwork] = useState<FootworkType>('front');
  const [creaseOffsetX, setCreaseOffsetX] = useState(0);
  const [selectedDelivery, setSelectedDelivery] = useState<DeliveryType>('fast');
  const [bowlerTargetX, setBowlerTargetX] = useState(0.12);
  const [bowlerTargetZ, setBowlerTargetZ] = useState(4.6);

  const completedBall = useRef<{ inningsEnded: boolean; matchEnded: boolean; nextMatch: MatchState } | null>(null);
  const bowlMeterTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const bowlMeterStartRef = useRef<number>(0);
  const bowlMeterActiveRef = useRef(false);
  bowlMeterActiveRef.current = bowlingMeterActive;
  const bowlMeterValRef = useRef(0.5);
  bowlMeterValRef.current = bowlingMeterValue;

  // Refs for stable event callbacks inside Three.js & window listeners
  const screenRef = useRef(screen);
  screenRef.current = screen;
  const matchRef = useRef(match);
  matchRef.current = match;
  const playPhaseRef = useRef(playPhase);
  playPhaseRef.current = playPhase;
  const aimDegRef = useRef(aimDeg);
  aimDegRef.current = aimDeg;
  const creaseOffsetRef = useRef(creaseOffsetX);
  creaseOffsetRef.current = creaseOffsetX;
  const selectedDeliveryRef = useRef(selectedDelivery);
  selectedDeliveryRef.current = selectedDelivery;
  const teamACodeRef = useRef<TeamCode>(teamACode);
  teamACodeRef.current = teamACode;
  const teamBCodeRef = useRef<TeamCode>(teamBCode);
  teamBCodeRef.current = teamBCode;
  const bowlerTargetRef = useRef({ x: bowlerTargetX, z: bowlerTargetZ });
  bowlerTargetRef.current = { x: bowlerTargetX, z: bowlerTargetZ };

  const clearTimers = useCallback(() => {
    completedBall.current = null;
    setMenu(null);
    setSelectedShot(null);
    setField(FIELDS[0].ids);
    setAimDeg(0);
    setLoft(false);
    setFootwork('front');
    setCreaseOffsetX(0);
    if (bowlMeterTimerRef.current) clearInterval(bowlMeterTimerRef.current);
    bowlMeterTimerRef.current = null;
    setBowlingMeterActive(false);
  }, []);

  const mpEventsRef = useRef<{
    onDeliveryStarted: (seq: number, plan: DeliveryPlan) => void;
    onDeliveryResolved: (payload: {
      plan: DeliveryPlan;
      shot: ShotInput | null;
      exitVel: Vec3 | null;
      hitOrigin: Vec3 | null;
      outcome: DeliveryOutcome;
      match: MatchState;
      inningsEnded: boolean;
      matchEnded: boolean;
    }) => void;
  }>({
    onDeliveryStarted: () => {},
    onDeliveryResolved: () => {},
  });

  const mp = useMultiplayer({
    onDeliveryStarted: (seq, plan) => mpEventsRef.current.onDeliveryStarted(seq, plan),
    onDeliveryResolved: (p) => mpEventsRef.current.onDeliveryResolved(p),
  });
  const mpRef = useRef(mp);
  mpRef.current = mp;

  const isMultiplayer = match.mode === 'multiplayer' && mp.room !== null;
  const myTeam: 'A' | 'B' = isMultiplayer
    ? mp.room?.players.find((p) => p.id === mp.playerId)?.team ?? 'A'
    : 'A';
  const playerRole: 'batting' | 'bowling' =
    match.currentInnings.battingTeam === myTeam ? 'batting' : 'bowling';
  const playerRoleRef = useRef(playerRole);
  playerRoleRef.current = playerRole;

  // Keep engine state synced with game mode & role
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const mappedMode =
      screen === 'title'
        ? 'title'
        : screen === 'paused'
        ? 'paused'
        : screen === 'playing'
        ? 'playing'
        : 'gameover';
    engine.setMatchRole(playerRole, isMultiplayer);
    engine.setAppMode(isMultiplayer && screen === 'paused' ? 'playing' : mappedMode);
    engine.updateScoreboard(match);

    document.body.dataset.state = mappedMode;
  }, [screen, playerRole, isMultiplayer, match]);

  // Keep the same opponent plan while browsing shots or pausing. The radar
  // shows the field for the upcoming ball as soon as the batter takes guard.
  const aiPlan = useMemo(() => {
    if (match.mode !== 'solo' || playerRole !== 'batting') return null;
    const inn = match.currentInnings;
    const bowlers = getTeamBowlers(inn.bowlingTeamCode as TeamCode);
    const bowler = bowlers[inn.bowlerIndex % bowlers.length];
    const plan = generateAiDeliveryPlan(inn.legalBalls, bowler?.role === 'SPIN' ? 'SPIN' : 'FAST');
    if (inn.fieldLock) plan.field = inn.fieldLock;
    return plan;
  }, [match, playerRole]);

  useEffect(() => {
    if (screen !== 'playing' || playPhase !== 'aiming' || !aiPlan) return;
    setField(aiPlan.field ?? FIELDS[0].ids);
    if (menu) return;
    const timer = setTimeout(() => engineRef.current?.startDelivery(aiPlan), 2300);
    return () => clearTimeout(timer);
  }, [screen, aiPlan, playPhase, menu]);

  useEffect(() => {
    if (playPhase !== 'aiming') return;
    const lock = match.currentInnings.fieldLock;
    if (lock) setField(lock);
    engineRef.current?.setField(lock ?? field);
  }, [field, playPhase, match.currentInnings.fieldLock]);

  useEffect(() => {
    engineRef.current?.setBattingControls(aimDeg, loft, footwork, creaseOffsetX);
    engineRef.current?.setShotPreset(selectedShot);
  }, [aimDeg, loft, footwork, creaseOffsetX, selectedShot]);

  useEffect(() => {
    engineRef.current?.setCommentary(commentary);
  }, [commentary]);

  useEffect(() => {
    if (screen !== 'playing' || playPhase !== 'outcome' || !completedBall.current) return;
    const { matchEnded, inningsEnded } = completedBall.current;
    const timer = setTimeout(() => {
      completedBall.current = null;
      if (matchEnded) setScreen('match_over');
      else if (inningsEnded) setScreen('innings_break');
      else engineRef.current?.prepareNextBall();
    }, 2050);
    return () => clearTimeout(timer);
  }, [screen, playPhase, match]);

  useEffect(() => {
    if (screen === 'paused' && bowlMeterTimerRef.current) {
      clearInterval(bowlMeterTimerRef.current);
      bowlMeterTimerRef.current = null;
      setBowlingMeterActive(false);
    }
  }, [screen]);

  // Wire multiplayer delivery events
  mpEventsRef.current.onDeliveryStarted = (_seq, plan) => {
    completedBall.current = null;
    setMenu(null);
    setField(plan.field && validField(plan.field) ? plan.field : FIELDS[0].ids);
    setLastOutcome(null);
    engineRef.current?.prepareNextBall();
    engineRef.current?.startDelivery(plan);
  };

  mpEventsRef.current.onDeliveryResolved = ({ exitVel, hitOrigin, outcome, shot, match: nextMatch, inningsEnded, matchEnded }) => {
    // Defer the scoreboard and modal until the ball reaches the rope or fielder.
    completedBall.current = { nextMatch, inningsEnded, matchEnded };
    engineRef.current?.applyAuthoritativeResolution(exitVel, hitOrigin, outcome, shot);
  };

  // Transition into playing when multiplayer room transitions from lobby -> playing
  useEffect(() => {
    if (!mp.room || (completedBall.current && mp.room.status !== 'playing')) return;
    if (mp.room.status === 'playing' && mp.room.match) {
      setLobbyOpen(false);
      setMatch(mp.room.match);
      clearTimers();
      setSettingsOpen(false);
      setScreen('playing');
      setLastOutcome(null);
      engineRef.current?.prepareNextBall();
    } else if (mp.room.status === 'innings_break' && mp.room.match) {
      setMatch(mp.room.match);
      setScreen('innings_break');
    } else if (mp.room.status === 'match_over' && mp.room.match) {
      setMatch(mp.room.match);
      setScreen('match_over');
    }
  }, [mp.room?.status, mp.room?.code, mp.room?.battingFirst, clearTimers]);

  // Mount Three.js engine exactly once
  useEffect(() => {
    if (!canvasMountRef.current) return;

    const engine = new CricketSceneEngine(canvasMountRef.current, {
      onPhaseChange: setPlayPhase,
      onTimingUpdate: (progress01, inWindow) => {
        setTimingProgress(progress01);
        setTimingInWindow(inWindow);
      },
      onBallReleased: (speedKph, deliveryType, lengthLabel) => {
        setSpeedGun({ speedKph, deliveryType, lengthLabel });
      },
      onBatSwingMultiplayer: (shot, contactPos) => {
        mpRef.current.sendSwing(shot, contactPos);
      },
      onDeliveryResolved: (outcome) => {
        setLastOutcome(outcome);
        if (matchRef.current.mode === 'solo') {
          completedBall.current = applyDeliveryOutcome(matchRef.current, outcome);
        }
        if (completedBall.current) setMatch(completedBall.current.nextMatch);
      },
    });

    engineRef.current = engine;
    engine.updateScoreboard(matchRef.current);
    const firstFrame = requestAnimationFrame(() => setReady(true));
    engine.setBattingControls(0, false, 'front');
    engine.setBowlerTarget(0.12, 4.6);

    // Handle URL flags (?autostart=1 or ?room=CODE)
    const params = new URLSearchParams(window.location.search);
    if (params.get('room')) {
      setLobbyOpen(true);
      mpRef.current.ensureActive();
    } else if (params.get('autostart') === '1') {
      const m = createMatchState({
        mode: 'solo',
        totalOvers: 2,
        maxWickets: 5,
        teamACode: 'IND',
        teamBCode: 'AUS',
        teamAName: getTeam('IND').name,
        teamBName: getTeam('AUS').name,
      });
      setMatch(m);
      setScreen('playing');
      engine.setAppMode('playing');
      engine.setMatchRole('batting', false);
      engine.updateScoreboard(m);
      engine.prepareNextBall();
      document.body.dataset.state = 'playing';
    }

    return () => {
      clearTimers();
      cancelAnimationFrame(firstFrame);
      engine.dispose();
      engineRef.current = null;
    };
  }, [clearTimers]);

  useEffect(() => {
    engineRef.current?.setQuality(quality);
    engineRef.current?.setVolume(volume);
    engineRef.current?.setMuted(muted);
    engineRef.current?.setCameraPreset(cameraPreset);
  }, [quality, volume, muted, cameraPreset]);

  const startSoloMatch = useCallback(
    (overs?: number) => {
      clearTimers();
      engineRef.current?.unlockAudio();
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      const ov = overs ?? selectedOvers;
      const codeA = teamACodeRef.current;
      const codeB = teamBCodeRef.current;
      const fresh = createMatchState({
        mode: 'solo',
        totalOvers: ov,
        maxWickets: 5,
        teamACode: codeA,
        teamBCode: codeB,
        teamAName: getTeam(codeA).name,
        teamBName: getTeam(codeB).name,
        battingFirst: 'A',
      });
      setLobbyOpen(false);
      setMatch(fresh);
      setLastOutcome(null);
      setScreen('playing');
      engineRef.current?.setMatchRole('batting', false);
      engineRef.current?.setAppMode('playing');
      engineRef.current?.updateScoreboard(fresh);
      engineRef.current?.prepareNextBall();
      document.body.dataset.state = 'playing';
    },
    [clearTimers, selectedOvers],
  );

  const handleMatchup = useCallback((home: TeamCode, away: TeamCode) => {
    const sides = competitionTeams(home);
    if (home === away || !sides.includes(away)) return;
    teamACodeRef.current = home;
    teamBCodeRef.current = away;
    setTeamACode(home);
    setTeamBCode(away);
    setMatch(createMatchState({
      mode: 'solo',
      totalOvers: selectedOvers,
      maxWickets: 5,
      teamACode: home,
      teamBCode: away,
      teamAName: getTeam(home).name,
      teamBName: getTeam(away).name,
    }));
  }, [selectedOvers]);

  const handleSwing = useCallback(() => {
    if (playPhaseRef.current === 'in_flight') engineRef.current?.triggerBatterSwing();
  }, []);

  const releaseBowlingDelivery = useCallback((meterValue: number) => {
    if (bowlMeterTimerRef.current) {
      clearInterval(bowlMeterTimerRef.current);
      bowlMeterTimerRef.current = null;
    }
    setBowlingMeterActive(false);

    // Accuracy offset: green sweet spot = 0.44..0.60
    const distFromCenter = Math.abs(meterValue - 0.52);
    const accuracyErr = distFromCenter <= 0.08 ? 0 : (distFromCenter - 0.08) * 1.4;
    const sign = meterValue < 0.52 ? -1 : 1;

    const basePlan = createDeliveryPreset(
      selectedDeliveryRef.current,
      bowlerTargetRef.current.x + sign * accuracyErr * 0.45,
      bowlerTargetRef.current.z - accuracyErr * 1.35,
    );
    basePlan.field = matchRef.current.currentInnings.fieldLock ?? field;
    basePlan.frontFootOverstep = meterValue > .945;
    if (distFromCenter <= 0.08) {
      basePlan.speedKph = Math.min(152, basePlan.speedKph + 3);
    } else if (distFromCenter > 0.25) {
      basePlan.speedKph = Math.max(82, basePlan.speedKph - 5);
    }

    if (matchRef.current.mode === 'multiplayer') {
      mpRef.current.bowlDelivery(basePlan);
    } else {
      engineRef.current?.startDelivery(basePlan);
      engineRef.current?.applyAiShot(generateAiShotInput(basePlan));
    }
  }, [field]);

  const handleBowl = useCallback(() => {
    engineRef.current?.unlockAudio();
    if (bowlMeterActiveRef.current) {
      releaseBowlingDelivery(bowlMeterValRef.current);
      return;
    }
    if (playPhaseRef.current !== 'aiming') return;

    // Start the oscillating accuracy meter.
    setBowlingMeterActive(true);
    setBowlingMeterValue(0);
    bowlMeterStartRef.current = performance.now();
    if (bowlMeterTimerRef.current) clearInterval(bowlMeterTimerRef.current);
    bowlMeterTimerRef.current = setInterval(() => {
      const elapsed = (performance.now() - bowlMeterStartRef.current) / 1000;
      // Smooth back-and-forth sweep across the meter
      const phase = (elapsed * 1.25) % 2;
      const val = phase <= 1 ? phase : 2 - phase;
      setBowlingMeterValue(val);
      if (elapsed >= 1.45) {
        releaseBowlingDelivery(val);
      }
    }, 24);
  }, [releaseBowlingDelivery]);

  const handleShot = useCallback((id: string | null) => {
    const shot = lookupShot(id);
    if (shot) {
      setAimDeg(shot.angle);
      setLoft(shot.loft);
      setFootwork(shot.footwork);
    }
    setSelectedShot(shot?.id ?? null);
    setMenu(null);
  }, []);

  const handleChangeAim = useCallback((deg: number) => {
    setSelectedShot(null);
    setAimDeg(Math.max(-155, Math.min(155, deg)));
  }, []);

  const handleToggleLoft = useCallback(() => {
    setSelectedShot(null);
    setLoft(prev => !prev);
  }, []);

  const handleChangeFootwork = useCallback((fw: FootworkType) => {
    setSelectedShot(null);
    setFootwork(fw);
  }, []);

  const handleChangeCrease = useCallback((offsetX: number) => {
    setCreaseOffsetX(Math.max(-0.35, Math.min(0.35, offsetX)));
  }, []);

  const handleMoveBowlerTarget = useCallback((x: number, z: number) => {
    const cx = Math.max(-1.25, Math.min(1.25, x));
    const cz = Math.max(-1.5, Math.min(7.8, z));
    if ((selectedDeliveryRef.current === 'bouncer' && cz > 1.8) ||
        (selectedDeliveryRef.current === 'yorker' && cz < 7.6)) {
      setSelectedDelivery('fast');
    }
    setBowlerTargetX(cx);
    setBowlerTargetZ(cz);
    engineRef.current?.setBowlerTarget(cx, cz);
  }, []);

  const handleSelectDelivery = useCallback((delivery: DeliveryType) => {
    const { x } = bowlerTargetRef.current;
    if (delivery === 'yorker') handleMoveBowlerTarget(x, 7.8);
    if (delivery === 'bouncer') handleMoveBowlerTarget(x, .5);
    setSelectedDelivery(delivery);
    setMenu(null);
  }, [handleMoveBowlerTarget]);

  const handleCycleCamera = useCallback(() => {
    setCameraPreset(prev => CAMERAS[(CAMERAS.indexOf(prev) + 1) % CAMERAS.length]);
  }, []);

  const handleToggleMute = useCallback(() => {
    engineRef.current?.unlockAudio();
    setMuted(prev => !prev);
  }, []);

  const handleStartSecondInnings = useCallback(() => {
    clearTimers();
    if (matchRef.current.mode === 'multiplayer') {
      mpRef.current.startSecondInnings();
      return;
    }
    const next = startSecondInnings(matchRef.current);
    setMatch(next);
    setLastOutcome(null);
    setScreen('playing');
    engineRef.current?.setMatchRole('bowling', false);
    engineRef.current?.setAppMode('playing');
    engineRef.current?.prepareNextBall();
  }, [clearTimers]);

  const handleRestartMatch = useCallback(() => {
    if (matchRef.current.mode === 'multiplayer') {
      mpRef.current.rematch();
    } else {
      startSoloMatch(matchRef.current.totalOvers);
    }
  }, [startSoloMatch]);

  const handleReturnTitle = useCallback(() => {
    clearTimers();
    if (mpRef.current.room) {
      mpRef.current.leaveRoom();
    }
    setLobbyOpen(false);
    setLastOutcome(null);
    setScreen('title');
    setMatch(createMatchState({ mode: 'solo', totalOvers: selectedOvers, teamACode, teamBCode }));
    engineRef.current?.prepareNextBall();
    document.body.dataset.state = 'title';
  }, [clearTimers, selectedOvers, teamACode, teamBCode]);

  // Unified Window Keyboard Listeners
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (lobbyOpen || settingsOpen || menu || !ready || target?.closest('input, textarea, select, dialog')) return;
      if (target?.closest('button') && (e.code === 'Enter' || e.code === 'Space')) return;
      if (e.repeat && !/^(Arrow|Key[WASDQE])/.test(e.code)) return;

      if (screenRef.current === 'title' && !lobbyOpen) {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          startSoloMatch();
        }
        return;
      }

      if (e.code === 'KeyM') {
        handleToggleMute();
        return;
      }
      if (e.code === 'KeyC') {
        handleCycleCamera();
        return;
      }
      if (e.code === 'KeyP' || e.code === 'Escape') {
        if (screenRef.current === 'playing') {
          setScreen('paused');
        } else if (screenRef.current === 'paused') {
          setScreen('playing');
        }
        return;
      }
      if (e.code === 'KeyR' && (screenRef.current === 'playing' || screenRef.current === 'paused')) {
        handleRestartMatch();
        return;
      }

      if (screenRef.current !== 'playing') return;

      if (playPhaseRef.current === 'aiming' && !bowlMeterActiveRef.current) {
        if (playerRoleRef.current === 'batting' && e.code === 'KeyX') setMenu('shots');
        if (playerRoleRef.current === 'bowling' && e.code === 'KeyB') setMenu('deliveries');
        if (playerRoleRef.current === 'bowling' && e.code === 'KeyF' && !matchRef.current.currentInnings.fieldLock) setMenu('field');
      }

      if (playerRoleRef.current === 'batting') {
        if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
          e.preventDefault();
          handleChangeAim(aimDegRef.current - 12);
        } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
          e.preventDefault();
          handleChangeAim(aimDegRef.current + 12);
        } else if (e.code === 'KeyQ') {
          e.preventDefault();
          handleChangeCrease(creaseOffsetRef.current - 0.14);
        } else if (e.code === 'KeyE') {
          e.preventDefault();
          handleChangeCrease(creaseOffsetRef.current + 0.14);
        } else if (e.code === 'ArrowUp' || e.code === 'KeyW') {
          e.preventDefault();
          handleChangeFootwork('front');
        } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
          e.preventDefault();
          handleChangeFootwork('back');
        } else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
          handleToggleLoft();
        } else if (e.code === 'Space' && !e.repeat) {
          e.preventDefault();
          handleSwing();
        }
      } else {
        if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
          e.preventDefault();
          handleMoveBowlerTarget(bowlerTargetRef.current.x + 0.14, bowlerTargetRef.current.z);
        } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
          e.preventDefault();
          handleMoveBowlerTarget(bowlerTargetRef.current.x - 0.14, bowlerTargetRef.current.z);
        } else if (e.code === 'ArrowUp' || e.code === 'KeyW') {
          e.preventDefault();
          handleMoveBowlerTarget(bowlerTargetRef.current.x, bowlerTargetRef.current.z + 0.55);
        } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
          e.preventDefault();
          handleMoveBowlerTarget(bowlerTargetRef.current.x, bowlerTargetRef.current.z - 0.55);
        } else if (/^Digit[1-6]$/.test(e.code)) {
          handleSelectDelivery(DELIVERIES[Number(e.code[5]) - 1].type);
        } else if (e.code === 'Space' && !e.repeat) {
          e.preventDefault();
          handleBowl();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    lobbyOpen,
    settingsOpen,
    menu,
    ready,
    startSoloMatch,
    handleToggleMute,
    handleCycleCamera,
    handleRestartMatch,
    handleChangeAim,
    handleChangeCrease,
    handleChangeFootwork,
    handleToggleLoft,
    handleSwing,
    handleMoveBowlerTarget,
    handleSelectDelivery,
    handleBowl,
  ]);

  const waitingForOpponent =
    isMultiplayer &&
    ((playerRole === 'batting' && playPhase === 'aiming') ||
      (playerRole === 'bowling' && playPhase === 'in_flight'));

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#081525]">
      {/* Isolated WebGL canvas container — never torn down on HUD updates */}
      <div ref={canvasMountRef} className="fixed inset-0 z-0" />

      {!ready && <div className="intro z-50">CREASE<progress aria-label="Loading stadium" /></div>}
      {ready && screen === 'title' && !lobbyOpen && (
        <TitleScreen
          selectedOvers={selectedOvers}
          teamACode={teamACode}
          teamBCode={teamBCode}
          onSelectOvers={setSelectedOvers}
          onMatchup={handleMatchup}
          onSettings={() => setSettingsOpen(true)}
          onStartSolo={() => startSoloMatch()}
          onOpenMultiplayer={() => {
            engineRef.current?.unlockAudio();
            mp.ensureActive();
            setLobbyOpen(true);
          }}
          initialRoomCode={urlRoomCode}
        />
      )}

      {lobbyOpen && (
        <LobbyModal
          playerId={mp.playerId}
          connected={mp.connected}
          room={mp.room}
          publicRooms={mp.publicRooms}
          chat={mp.chat}
          error={mp.error}
          defaultRoomCode={urlRoomCode ?? ''}
          defaultTeamCode={teamACode}
          defaultOvers={selectedOvers}
          onClose={() => setLobbyOpen(false)}
          onClearError={mp.clearError}
          onRefreshRooms={mp.refreshRooms}
          onCreateRoom={mp.createRoom}
          onJoinRoom={mp.joinRoom}
          onLeaveRoom={mp.leaveRoom}
          onUpdateSettings={mp.updateSettings}
          onStartMatch={mp.startMatch}
          onSendChat={mp.sendChat}
        />
      )}

      {screen === 'playing' && (
        <PlayingHUD
          match={match}
          playerRole={playerRole}
          phase={playPhase}
          isMultiplayer={isMultiplayer}
          waitingForOpponent={waitingForOpponent}
          lastOutcome={lastOutcome}
          timingProgress={timingProgress}
          timingInWindow={timingInWindow}
          speedGun={speedGun}
          bowlingMeterActive={bowlingMeterActive}
          bowlingMeterValue={bowlingMeterValue}
          muted={muted}
          cameraPreset={cameraPreset}
          aimDeg={aimDeg}
          loft={loft}
          footwork={footwork}
          creaseOffsetX={creaseOffsetX}
          selectedDelivery={selectedDelivery}
          selectedShot={selectedShot}
          field={field}
          onMenu={setMenu}
          bowlerTargetX={bowlerTargetX}
          bowlerTargetZ={bowlerTargetZ}
          onToggleMute={handleToggleMute}
          onCycleCamera={handleCycleCamera}
          onPause={() => setScreen('paused')}
          onRestart={handleRestartMatch}
          onChangeAim={handleChangeAim}
          onToggleLoft={handleToggleLoft}
          onChangeFootwork={handleChangeFootwork}
          onChangeCrease={handleChangeCrease}
          onSwing={handleSwing}
          onSelectDelivery={handleSelectDelivery}
          onMoveBowlerTarget={handleMoveBowlerTarget}
          onBowl={handleBowl}
        />
      )}

      {(screen === 'paused' || screen === 'innings_break' || screen === 'match_over') && (
        <ResultModal
          mode={screen}
          match={match}
          isMultiplayer={isMultiplayer}
          onSettings={() => setSettingsOpen(true)}
          onResume={() => setScreen('playing')}
          onStartSecondInnings={handleStartSecondInnings}
          onRestart={handleRestartMatch}
          onReturnTitle={handleReturnTitle}
        />
      )}
      {menu && screen === 'playing' && playPhase === 'aiming' && (
        <Tactics menu={menu} field={field} selectedDelivery={selectedDelivery} selectedShot={selectedShot}
          onShot={handleShot} onDelivery={handleSelectDelivery} onClose={() => setMenu(null)}
          onApply={ids => { if (!match.currentInnings.fieldLock && validField(ids)) { setField(ids); setMenu(null); } }} />
      )}

      {settingsOpen && (
        <Settings commentary={commentary} onCommentary={setCommentary} volume={volume} quality={quality} muted={muted} camera={cameraPreset}
          onVolume={v => { setVolume(v); setMuted(false); }}
          onQuality={setQuality} onToggleMute={handleToggleMute} onCamera={setCameraPreset}
          onClose={() => setSettingsOpen(false)} />
      )}
    </div>
  );
}
