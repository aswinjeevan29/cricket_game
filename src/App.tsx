import { useCallback, useEffect, useRef, useState } from 'react';
import { LobbyModal } from './components/LobbyModal';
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
import { getTeam, getTeamBowlers, type TeamCode } from './game/teams';
import { useMultiplayer } from './net/useMultiplayer';
import { CameraPreset, CricketSceneEngine } from './scene/CricketScene';

type AppScreen = 'title' | 'playing' | 'paused' | 'innings_break' | 'match_over';

const CAMERA_CYCLE: CameraPreset[] = ['auto', 'batter', 'bowler', 'broadcast', 'aerial'];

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

  const [muted, setMuted] = useState(false);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('auto');

  const [aimDeg, setAimDeg] = useState(0);
  const [loft, setLoft] = useState(false);
  const [footwork, setFootwork] = useState<FootworkType>('front');
  const [creaseOffsetX, setCreaseOffsetX] = useState(0);
  const [selectedDelivery, setSelectedDelivery] = useState<DeliveryType>('fast');
  const [bowlerTargetX, setBowlerTargetX] = useState(0.12);
  const [bowlerTargetZ, setBowlerTargetZ] = useState(4.6);

  const nextBallTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const aiBowlTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const aiBatTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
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
  const loftRef = useRef(loft);
  loftRef.current = loft;
  const footworkRef = useRef(footwork);
  footworkRef.current = footwork;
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
    if (nextBallTimerRef.current) clearTimeout(nextBallTimerRef.current);
    if (aiBowlTimerRef.current) clearTimeout(aiBowlTimerRef.current);
    if (aiBatTimerRef.current) clearTimeout(aiBatTimerRef.current);
    if (bowlMeterTimerRef.current) clearInterval(bowlMeterTimerRef.current);
    nextBallTimerRef.current = null;
    aiBowlTimerRef.current = null;
    aiBatTimerRef.current = null;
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
    engine.setAppMode(mappedMode);
    engine.setMatchRole(playerRole, isMultiplayer);
    engine.updateScoreboard(match);

    document.body.dataset.state = mappedMode;
  }, [screen, playerRole, isMultiplayer, match]);

  // Schedule AI bowling delivery when solo player is batting
  const scheduleAiBowl = useCallback((legalBalls: number) => {
    if (aiBowlTimerRef.current) clearTimeout(aiBowlTimerRef.current);
    aiBowlTimerRef.current = setTimeout(() => {
      if (screenRef.current !== 'playing') return;
      if (matchRef.current.mode !== 'solo') return;
      if (playerRoleRef.current !== 'batting') return;
      const inn = matchRef.current.currentInnings;
      const bowlers = getTeamBowlers(inn.bowlingTeamCode as TeamCode);
      const currentBowler = bowlers[inn.bowlerIndex % bowlers.length];
      const bowlerStyle = currentBowler?.role === 'SPIN' ? 'SPIN' : 'FAST';
      const plan = generateAiDeliveryPlan(legalBalls, bowlerStyle);
      engineRef.current?.startDelivery(plan);
    }, 850);
  }, []);

  // Wire multiplayer delivery events
  mpEventsRef.current.onDeliveryStarted = (_seq, plan) => {
    setLastOutcome(null);
    engineRef.current?.prepareNextBall();
    engineRef.current?.startDelivery(plan);
  };

  mpEventsRef.current.onDeliveryResolved = ({ exitVel, hitOrigin, outcome, shot, match: nextMatch, inningsEnded, matchEnded }) => {
    setLastOutcome(outcome);
    setMatch(nextMatch);
    engineRef.current?.updateScoreboard(nextMatch);
    engineRef.current?.applyAuthoritativeResolution(exitVel, hitOrigin, outcome, shot);

    if (nextBallTimerRef.current) clearTimeout(nextBallTimerRef.current);
    nextBallTimerRef.current = setTimeout(() => {
      if (matchEnded) {
        setScreen('match_over');
      } else if (inningsEnded) {
        setScreen('innings_break');
      } else {
        engineRef.current?.prepareNextBall();
      }
    }, 2200);
  };

  // Transition into playing when multiplayer room transitions from lobby -> playing
  useEffect(() => {
    if (!mp.room) return;
    if (mp.room.status === 'playing' && mp.room.match) {
      setLobbyOpen(false);
      setMatch(mp.room.match);
      if (screenRef.current !== 'playing') {
        setScreen('playing');
        setLastOutcome(null);
        engineRef.current?.prepareNextBall();
      }
    } else if (mp.room.status === 'innings_break' && mp.room.match) {
      setMatch(mp.room.match);
      setScreen('innings_break');
    } else if (mp.room.status === 'match_over' && mp.room.match) {
      setMatch(mp.room.match);
      setScreen('match_over');
    }
  }, [mp.room?.status, mp.room?.code]);

  // Mount Three.js engine exactly once
  useEffect(() => {
    if (!canvasMountRef.current) return;

    const engine = new CricketSceneEngine(canvasMountRef.current, {
      onPhaseChange: (phase) => {
        setPlayPhase(phase);
        // When solo player bowls and ball goes in flight, let AI batter react!
        if (
          phase === 'in_flight' &&
          matchRef.current.mode === 'solo' &&
          playerRoleRef.current === 'bowling'
        ) {
          if (aiBatTimerRef.current) clearTimeout(aiBatTimerRef.current);
          const plan = createDeliveryPreset(
            selectedDeliveryRef.current,
            bowlerTargetRef.current.x,
            bowlerTargetRef.current.z,
          );
          aiBatTimerRef.current = setTimeout(() => {
            if (screenRef.current === 'playing' && playPhaseRef.current === 'in_flight') {
              engine.applyAiShot(generateAiShotInput(plan));
            }
          }, 420);
        }
      },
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
        // In multiplayer, server owns match state transitions
        if (matchRef.current.mode === 'multiplayer') {
          setLastOutcome(outcome);
          return;
        }

        setLastOutcome(outcome);
        const applied = applyDeliveryOutcome(matchRef.current, outcome);
        setMatch(applied.nextMatch);
        engine.updateScoreboard(applied.nextMatch);

        if (nextBallTimerRef.current) clearTimeout(nextBallTimerRef.current);
        nextBallTimerRef.current = setTimeout(() => {
          if (screenRef.current !== 'playing') return;
          if (applied.matchEnded) {
            setScreen('match_over');
          } else if (applied.inningsEnded) {
            setScreen('innings_break');
          } else {
            engine.prepareNextBall();
            if (applied.nextMatch.currentInnings.battingTeam === 'A') {
              scheduleAiBowl(applied.nextMatch.currentInnings.legalBalls);
            }
          }
        }, 2050);
      },
    });

    engineRef.current = engine;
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
      scheduleAiBowl(0);
    }

    return () => {
      clearTimers();
      engine.dispose();
      engineRef.current = null;
    };
  }, [clearTimers, scheduleAiBowl]);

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
      engineRef.current?.setAppMode('playing');
      engineRef.current?.setMatchRole('batting', false);
      engineRef.current?.updateScoreboard(fresh);
      engineRef.current?.prepareNextBall();
      document.body.dataset.state = 'playing';
      scheduleAiBowl(0);
    },
    [clearTimers, selectedOvers, scheduleAiBowl],
  );

  const handleSelectTeamA = useCallback(
    (code: TeamCode) => {
      teamACodeRef.current = code;
      setTeamACode(code);
      const nextB = code === teamBCodeRef.current ? (code === 'IND' ? 'AUS' : 'IND') : teamBCodeRef.current;
      if (nextB !== teamBCodeRef.current) {
        teamBCodeRef.current = nextB;
        setTeamBCode(nextB);
      }
      const preview = createMatchState({
        mode: 'solo',
        totalOvers: selectedOvers,
        maxWickets: 5,
        teamACode: code,
        teamBCode: nextB,
        teamAName: getTeam(code).name,
        teamBName: getTeam(nextB).name,
      });
      setMatch(preview);
      engineRef.current?.updateScoreboard(preview);
    },
    [selectedOvers],
  );

  const handleSelectTeamB = useCallback(
    (code: TeamCode) => {
      teamBCodeRef.current = code;
      setTeamBCode(code);
      const nextA = code === teamACodeRef.current ? (code === 'AUS' ? 'IND' : 'AUS') : teamACodeRef.current;
      if (nextA !== teamACodeRef.current) {
        teamACodeRef.current = nextA;
        setTeamACode(nextA);
      }
      const preview = createMatchState({
        mode: 'solo',
        totalOvers: selectedOvers,
        maxWickets: 5,
        teamACode: nextA,
        teamBCode: code,
        teamAName: getTeam(nextA).name,
        teamBName: getTeam(code).name,
      });
      setMatch(preview);
      engineRef.current?.updateScoreboard(preview);
    },
    [selectedOvers],
  );

  const handleSwing = useCallback(() => {
    engineRef.current?.triggerBatterSwing();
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
    if (distFromCenter <= 0.08) {
      basePlan.speedKph = Math.min(152, basePlan.speedKph + 3);
    } else if (distFromCenter > 0.25) {
      basePlan.speedKph = Math.max(82, basePlan.speedKph - 5);
    }

    if (matchRef.current.mode === 'multiplayer') {
      mpRef.current.bowlDelivery(basePlan);
    } else {
      engineRef.current?.startDelivery(basePlan);
    }
  }, []);

  const handleBowl = useCallback(() => {
    engineRef.current?.unlockAudio();
    if (bowlMeterActiveRef.current) {
      releaseBowlingDelivery(bowlMeterValRef.current);
      return;
    }
    if (playPhaseRef.current !== 'aiming') return;

    // Start oscillating Dream Cricket-style release accuracy meter
    setBowlingMeterActive(true);
    setBowlingMeterValue(0.08);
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

  const handleChangeAim = useCallback((deg: number) => {
    const clamped = Math.max(-75, Math.min(75, deg));
    setAimDeg(clamped);
    engineRef.current?.setBattingControls(clamped, loftRef.current, footworkRef.current, creaseOffsetRef.current);
  }, []);

  const handleToggleLoft = useCallback(() => {
    setLoft((prev) => {
      const next = !prev;
      engineRef.current?.setBattingControls(aimDegRef.current, next, footworkRef.current, creaseOffsetRef.current);
      return next;
    });
  }, []);

  const handleChangeFootwork = useCallback((fw: FootworkType) => {
    setFootwork(fw);
    engineRef.current?.setBattingControls(aimDegRef.current, loftRef.current, fw, creaseOffsetRef.current);
  }, []);

  const handleChangeCrease = useCallback((offsetX: number) => {
    const clamped = Math.max(-0.35, Math.min(0.35, offsetX));
    creaseOffsetRef.current = clamped;
    setCreaseOffsetX(clamped);
    engineRef.current?.setBattingControls(aimDegRef.current, loftRef.current, footworkRef.current, clamped);
  }, []);

  const handleMoveBowlerTarget = useCallback((x: number, z: number) => {
    const cx = Math.max(-0.85, Math.min(0.85, x));
    const cz = Math.max(-1.5, Math.min(7.8, z));
    setBowlerTargetX(cx);
    setBowlerTargetZ(cz);
    engineRef.current?.setBowlerTarget(cx, cz);
  }, []);

  const handleCycleCamera = useCallback(() => {
    setCameraPreset((prev) => {
      const next = CAMERA_CYCLE[(CAMERA_CYCLE.indexOf(prev) + 1) % CAMERA_CYCLE.length];
      engineRef.current?.setCameraPreset(next);
      return next;
    });
  }, []);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      engineRef.current?.setMuted(next);
      return next;
    });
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
    engineRef.current?.setAppMode('playing');
    engineRef.current?.updateScoreboard(next);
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
    engineRef.current?.prepareNextBall();
    document.body.dataset.state = 'title';
  }, [clearTimers]);

  // Unified Window Keyboard Listeners
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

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
        } else if (e.code === 'Digit1') setSelectedDelivery('fast');
        else if (e.code === 'Digit2') setSelectedDelivery('outswing');
        else if (e.code === 'Digit3') setSelectedDelivery('inswing');
        else if (e.code === 'Digit4') setSelectedDelivery('spin');
        else if (e.code === 'Digit5') setSelectedDelivery('bouncer');
        else if (e.code === 'Digit6') {
          setSelectedDelivery('yorker');
          handleMoveBowlerTarget(bowlerTargetRef.current.x, 7.9);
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
    handleBowl,
  ]);

  const waitingForOpponent =
    isMultiplayer &&
    ((playerRole === 'batting' && playPhase === 'aiming') ||
      (playerRole === 'bowling' && playPhase === 'in_flight'));

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#0b1612]">
      {/* Isolated WebGL canvas container — never torn down on HUD updates */}
      <div ref={canvasMountRef} className="fixed inset-0 z-0" />

      {screen === 'title' && !lobbyOpen && (
        <TitleScreen
          selectedOvers={selectedOvers}
          teamACode={teamACode}
          teamBCode={teamBCode}
          onSelectOvers={setSelectedOvers}
          onSelectTeamA={handleSelectTeamA}
          onSelectTeamB={handleSelectTeamB}
          onStartSolo={() => startSoloMatch()}
          onOpenMultiplayer={() => {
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

      {(screen === 'playing' || screen === 'paused') && (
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
          onSelectDelivery={(d) => {
            setSelectedDelivery(d);
            if (d === 'yorker') {
              handleMoveBowlerTarget(bowlerTargetRef.current.x, 7.9);
            } else if (d === 'bouncer') {
              handleMoveBowlerTarget(bowlerTargetRef.current.x, 0.5);
            }
          }}
          onMoveBowlerTarget={handleMoveBowlerTarget}
          onBowl={handleBowl}
        />
      )}

      {(screen === 'paused' || screen === 'innings_break' || screen === 'match_over') && (
        <ResultModal
          mode={screen}
          match={match}
          isMultiplayer={isMultiplayer}
          onResume={() => setScreen('playing')}
          onStartSecondInnings={handleStartSecondInnings}
          onRestart={handleRestartMatch}
          onReturnTitle={handleReturnTitle}
        />
      )}
    </div>
  );
}
