import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Check, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { DELIVERIES, FIELDS, POSITIONS, SHOTS, fieldSpot, manualSpot, validField } from '../game/tactics';
import { PITCH_CONSTANTS, type DeliveryType } from '../game/types';
import { FieldDiagram } from './FieldDiagram';
import './Tactics.css';

export type TacticsMenu = 'shots' | 'deliveries' | 'field';
const headings = { shots: 'Choose a shot', deliveries: 'Choose a delivery', field: 'Set the field' };
const groups = Array.from(new Set(SHOTS.map(shot => shot.group)));
const sortedPositions = [...POSITIONS].sort((a, b) => a.name.localeCompare(b.name));

export function fieldName(field: string[]) {
  return FIELDS.find(preset => preset.ids.every(id => field.includes(id)))?.name ?? 'Custom';
}

interface FieldEditorProps {
  field: string[];
  onApply: (field: string[]) => void;
}

function FieldEditor({ field, onApply }: FieldEditorProps) {
  const [draft, setDraft] = useState(field);
  const [selected, setSelected] = useState(0);
  const selects = useRef<(HTMLSelectElement | null)[]>([]);
  const valid = validField(draft);
  const name = fieldName(draft);
  const presetIndex = FIELDS.findIndex(p => p.name === name);
  const spots = draft.map(id => fieldSpot(id)!);
  const deep = spots.filter(p => Math.hypot(p.baseX, p.baseZ) > PITCH_CONSTANTS.INNER_CIRCLE_RADIUS).length;
  const behind = spots.filter(p => p.baseX < 0 && p.baseZ > PITCH_CONSTANTS.BATTER_STANCE_Z).length;
  const error = valid ? '' : deep > 5 ? 'Move a fielder inside the circle.'
    : behind > 2 ? 'Move a leg-side fielder in front of square.'
    : 'Keep clear of the pitch and leave 1.8 m between players.';

  function placeFielder(index: number, x: number, z: number) {
    // Leave a metre to the rope and allow for rounding to a tenth of a metre.
    const scale = Math.min(1, (PITCH_CONSTANTS.BOUNDARY_RADIUS - 1.08) / Math.hypot(x, z));
    moveFielder(index, manualSpot(x * scale, z * scale));
  }

  function cycle(delta: number) {
    const next = presetIndex < 0 ? 0 : (presetIndex + delta + FIELDS.length) % FIELDS.length;
    setDraft(FIELDS[next].ids);
  }

  function moveFielder(index: number, id: string) {
    setSelected(index);
    setDraft(prev => prev[index] === id ? prev : prev.map((value, i) => i === index ? id : value));
  }

  return (
    <div className="field-editor">
      <div className="field-presets" aria-label="Field presets" role="group">
        <span className="eyebrow">Field preset</span>
        <button onClick={() => cycle(-1)} aria-label="Previous preset"><ChevronLeft size={18} /></button>
        <select aria-label="Field preset" value={presetIndex} onChange={e => setDraft(FIELDS[Number(e.target.value)].ids)}>
          {presetIndex < 0 && <option value={-1} disabled>Custom</option>}
          {FIELDS.map((preset, i) => <option value={i} key={preset.name}>{preset.name}</option>)}
        </select>
        <button onClick={() => cycle(1)} aria-label="Next preset"><ChevronRight size={18} /></button>
      </div>
      <div className="field-map">
        <FieldDiagram field={draft} selected={selected} onSelect={i => { setSelected(i); selects.current[i]?.focus({ preventScroll: true }); }}
          onMove={placeFielder} />
        <p>Drag a fielder or tap the grass to move #{selected + 1}</p>
        <small>Keeper and bowler are fixed in orange</small>
      </div>
      <div className="field-selectors">
        {draft.map((id, i) => (
          <label key={i} className={i === selected ? 'selected' : ''}>
            <span>{i + 1}</span>
            <select aria-label={'Fielder ' + (i + 1)} value={id}
              ref={el => { selects.current[i] = el; }}
              onFocus={() => setSelected(i)} onChange={e => moveFielder(i, e.target.value)}>
              {!POSITIONS.some(pos => pos.id === id) && <option value={id}>{spots[i].name}</option>}
              {sortedPositions.map(pos => (
                <option value={pos.id} key={pos.id} disabled={id !== pos.id && draft.includes(pos.id)}>{pos.name}</option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <footer>
        <span role="status" className={valid ? '' : 'invalid'}>
          {!valid && <b>{error} </b>}
          {deep}/5 outside the circle · {behind}/2 behind square on the leg side
        </span>
        <button disabled={!valid} onClick={() => onApply(draft)}>Apply field <Check size={17} /></button>
      </footer>
    </div>
  );
}

interface TacticsProps extends FieldEditorProps {
  menu: TacticsMenu;
  selectedShot: string | null;
  selectedDelivery: DeliveryType;
  onShot: (id: string | null) => void;
  onDelivery: (id: DeliveryType) => void;
  onClose: () => void;
}

export function Tactics({ menu, selectedShot, selectedDelivery, onClose, onShot, onDelivery, field, onApply }: TacticsProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [filter, setFilter] = useState('All shots');
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);

  return (
    <dialog className="tactics" ref={dialog} aria-label={headings[menu]} onCancel={onClose}>
      <header>
        <h2>{headings[menu]}</h2>
        <button onClick={onClose} aria-label="Close tactics"><X size={20} /></button>
      </header>
      {menu === 'field' && <FieldEditor field={field} onApply={onApply} />}
      {menu === 'deliveries' && (
        <div className="catalog deliveries">
          {DELIVERIES.map(delivery => (
            <button key={delivery.type} aria-pressed={selectedDelivery === delivery.type} onClick={() => onDelivery(delivery.type)}>
              {delivery.name}
            </button>
          ))}
        </div>
      )}
      {menu === 'shots' && (
        <>
          <div className="auto-shot">
            <button aria-pressed={selectedShot === null} onClick={() => onShot(null)}>Auto shot</button>
            <p>Use your aim, footwork and loft to choose the shot.</p>
          </div>
          <select className="group-picker" aria-label="Shot group" value={filter} onChange={e => setFilter(e.target.value)}>
            {['All shots', ...groups].map(group => <option key={group}>{group}</option>)}
          </select>
          {groups.filter(group => filter === 'All shots' || group === filter).map(group => (
            <section key={group}>
              <h3 className="eyebrow">{group}</h3>
              <div className="catalog">
                {SHOTS.filter(s => s.group === group).map(shot => (
                  <button key={shot.id} aria-pressed={selectedShot === shot.id} onClick={() => onShot(shot.id)}>
                    <ArrowUp size={18} style={{ transform: 'rotate(' + shot.angle + 'deg)' }} />
                    <span>{shot.name}<small>{shot.footwork} foot · {shot.loft ? 'loft' : 'ground'}</small></span>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </>
      )}
    </dialog>
  );
}
