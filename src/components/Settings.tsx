import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import type { CameraPreset } from '../scene/CricketScene';

export const CAMERAS: CameraPreset[] = ['auto', 'batter', 'bowler', 'broadcast', 'aerial'];
const QUALITIES = ['auto', 'low', 'high'] as const;
export type Quality = typeof QUALITIES[number];

interface SettingsProps {
  quality: Quality;
  volume: number;
  camera: CameraPreset;
  muted: boolean;
  commentary: boolean;
  onCommentary: (enabled: boolean) => void;
  onQuality: (quality: Quality) => void;
  onVolume: (volume: number) => void;
  onCamera: (camera: CameraPreset) => void;
  onToggleMute: () => void;
  onClose: () => void;
}

export function Settings({ commentary, onCommentary, quality, volume, camera, muted, onQuality, onVolume, onCamera, onToggleMute, onClose }: SettingsProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);

  return (
    <dialog ref={dialog} className="settings" aria-label="Settings" onCancel={onClose}>
      <header>
        <h2>Settings</h2>
        <button onClick={onClose} aria-label="Close settings"><X /></button>
      </header>
      <label>
        Graphics
        <select value={quality} onChange={e => onQuality(e.target.value as Quality)}>
          {QUALITIES.map(q => <option value={q} key={q}>{q}</option>)}
        </select>
      </label>
      <label>
        Match camera
        <select value={camera} onChange={e => onCamera(e.target.value as CameraPreset)}>
          {CAMERAS.map(c => <option value={c} key={c}>{c}</option>)}
        </select>
      </label>
      <label>
        Volume
        <input type="range" min={0} max={100} step={1} value={Math.round(volume * 100)}
          onChange={e => onVolume(Number(e.target.value) / 100)} />
        <output>{Math.round(volume * 100)}%</output>
      </label>
      <label>Mute sound<input type="checkbox" checked={muted} onChange={onToggleMute} /></label>
      <label>Commentary<input type="checkbox" checked={commentary} onChange={e => onCommentary(e.target.checked)} /></label>
      <h3 className="eyebrow">Match controls</h3>
      <p><b>Batting</b> · Press X to choose a shot. Aim with A / D, shuffle with Q / E and choose front or back foot with W / S. Shift toggles loft. Press Space or tap Swing as the marker reaches green.</p>
      <p><b>Bowling</b> · Press B for deliveries, 1–6 for quick picks or F to set the field. Aim with the arrow keys or tap the pitch map. Press Space to bowl and again to release in green. The red end of the meter is a no-ball overstep.</p>
      <p><b>Free hit</b> · A no-ball gives the batter a free hit. The field stays locked if the same batter faces it. A wide or another no-ball carries the free hit over.</p>
      <p><b>C</b> Camera · <b>M</b> Mute · <b>P</b> Pause · <b>R</b> Restart</p>
      <button className="done" onClick={onClose}>Done</button>
    </dialog>
  );
}
