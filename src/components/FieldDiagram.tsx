import { memo, useRef, type PointerEvent } from 'react';
import { fieldSpot } from '../game/tactics';
import { PITCH_CONSTANTS } from '../game/types';

const { BOUNDARY_RADIUS, INNER_CIRCLE_RADIUS, BATTER_STANCE_Z } = PITCH_CONSTANTS;

interface DiagramProps {
  field: string[];
  aim?: number;
  selected?: number;
  onSelect?: (index: number) => void;
  onMove?: (index: number, x: number, z: number) => void;
}

/** x and z are world metres. Rotate the ground for the bowler's view. */
export const FieldDiagram = memo(function FieldDiagram({ field, aim, selected, onSelect, onMove }: DiagramProps) {
  const batting = aim !== undefined;
  const detailed = !!onSelect;
  const positions = field.map(id => fieldSpot(id)!);
  const pointer = useRef<{ id: number; index: number; startX: number; startY: number; grabbed: boolean } | null>(null);

  // The editor is shown from the bowler's end. Invert the SVG transform
  // including its letterboxing before converting the pointer to world metres.
  function worldPoint(e: PointerEvent<SVGSVGElement>) {
    const matrix = e.currentTarget.getScreenCTM();
    if (!matrix) return null;
    const point = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
    return { x: -point.x, z: -point.y };
  }

  function begin(e: PointerEvent<SVGSVGElement>) {
    if (!onMove || !e.isPrimary || e.button !== 0 || pointer.current) return;
    const hit = worldPoint(e);
    if (!hit) return;
    let index = selected ?? 0;
    // Expand the touch target on small screens, choosing the closest player
    // when neighbouring markers share a hit area.
    const unitsPerPixel = 138 / e.currentTarget.getBoundingClientRect().height;
    let closest = e.pointerType === 'touch' ? Math.min(11, 17 * unitsPerPixel) : 4.4;
    let grabbed = false;
    positions.forEach((p, i) => {
      const distance = Math.hypot(hit.x - p.baseX, hit.z - p.baseZ);
      if (distance < closest) {
        index = i;
        closest = distance;
        grabbed = true;
      }
    });
    if (!grabbed && Math.hypot(hit.x, hit.z) > BOUNDARY_RADIUS) return;
    pointer.current = { id: e.pointerId, index, startX: e.clientX, startY: e.clientY, grabbed };
    e.currentTarget.setPointerCapture(e.pointerId);
    onSelect?.(index);
  }

  function place(e: PointerEvent<SVGSVGElement>) {
    const drag = pointer.current;
    if (!drag || drag.id !== e.pointerId || !onMove) return;
    if (drag.grabbed && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 3) return;
    const hit = worldPoint(e);
    if (hit) onMove(drag.index, hit.x, hit.z);
  }
  const label = 'Field positions from the ' + (batting ? 'batter' : 'bowler') + ' end. ' +
    positions.map(p => p.name).join(', ') + ', wicketkeeper and bowler.';

  return (
    <svg viewBox="-69 -69 138 138" role="img" aria-label={label}
      onPointerDown={begin} onPointerMove={place}
      onPointerUp={e => { place(e); pointer.current = null; }}
      onLostPointerCapture={() => { pointer.current = null; }}>
      <circle r="66" fill="#081928" stroke="#ffffff75" />
      <circle r={BOUNDARY_RADIUS} fill="#16443f" stroke="#9dd0c4" strokeWidth=".6" />
      <circle r={INNER_CIRCLE_RADIUS} fill="#1e554d" stroke="#ffffff8c" strokeWidth=".7" strokeDasharray="2 2" />
      <g textAnchor="middle" fontSize={detailed ? 5 : 9} fontWeight="700" fill="#bbe1d5">
        <text x="-36" y="-36">{batting ? 'LEG' : 'OFF'}</text>
        <text x="36" y="-36">{batting ? 'OFF' : 'LEG'}</text>
      </g>
      <g transform={batting ? undefined : 'rotate(180)'}>
        <path d="M-62 8.65H62" stroke="#fff4" strokeWidth=".6" strokeDasharray="3 2" />
        <rect x="-2" y="-10" width="4" height="20" rx=".5" fill="#d9bd85" />
        {batting && (
          <g transform={'translate(0 ' + BATTER_STANCE_Z + ') rotate(' + aim + ')'}>
            <path d="M0 0V-43" stroke="var(--lime)" strokeDasharray="3 2" strokeWidth="1.7" />
            <path d="M0 -49L-4 -40H4Z" fill="var(--lime)" />
          </g>
        )}
        <circle cy={BATTER_STANCE_Z} r="2.2" fill="var(--lime)"><title>Striker</title></circle>
        <circle cy="-11" r="2.2" fill="#ffbb68"><title>Bowler</title></circle>
        <circle cx=".25" cy="14.5" r="1.8" fill="#ffbb68"><title>Keeper</title></circle>
        {positions.map((pos, i) => (
          <g key={i} transform={'translate(' + pos.baseX + ' ' + pos.baseZ + ')'}
            className={i === selected ? 'fielder selected' : 'fielder'}>
            <title>{'Fielder ' + (i + 1) + ' · ' + pos.name}</title>
            <circle r={detailed ? 2 : 2.4} stroke="#0a2126" strokeWidth=".6" />
            {detailed && <circle r="4.3" fill="transparent" strokeWidth=".8" />}
          </g>
        ))}
      </g>
    </svg>
  );
});
