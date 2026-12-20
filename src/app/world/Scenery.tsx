import { memo } from 'react';
import { COL_WIDTH, COURT_PLOT_CENTERS, RESIDENTS, ROW_EDGES, type WorldScene } from './scene';
import type { Crops } from './interaction';

const pool = [[654, 245], [792, 146], [879, 333], [1049, 240], [1296, 143], [1318, 323]];
const leaves = [[188, 631], [414, 561], [1119, 867], [319, 203], [1234, 408], [828, 951]];
const cropNames = new Set(['seed', 'sprout', 'bud', 'bloom']);

/** 线淡、尾鳍分开摆动。路径只经过水面，抛竿期间把视线留给浮标。 */
function Minnow({ x, y, delay }: { x: number; y: number; delay: number }) {
  return <svg className="town-minnow" viewBox="0 0 52 25"
    style={{ left: x, top: y, animationDelay: `-${delay}s` }}>
    <path className="town-fin" d="M16 13Q10 7 2 4L6 12L2 21Q12 18 16 13" />
    <path d="M12 13Q23 2 38 7Q46 9 49 13Q45 18 36 19Q24 21 12 13 M25 8L30 3L33 7 M25 17L30 23L33 18" />
  </svg>;
}

/** 环境小动效均留在原画平面，各自有独立的小边界，面板打开时暂停。 */
export const Scenery = memo(function Scenery({ scene }: { scene: WorldScene }) {
  if (scene === 'court') return <>
    <Minnow x={699} y={277} delay={2.9} />
    <Minnow x={666} y={297} delay={2.2} />
    <Minnow x={1100} y={212} delay={8.2} />
    {pool.map(([x,y], i) => <svg key={x} className="town-glint" viewBox="0 0 74 18"
      style={{ left: x, top: y, animationDelay: `-${i * 1.43}s` }}>
      <path d="M1 8 Q12 6 22 8 T41 7 Q36 11 27 10 T1 8 M25 14 Q38 12 51 14 Q38 16 25 14 M45 4 Q61 0 73 3 Q64 6 45 4" />
    </svg>)}
    {[[843,225],[983,376],[1254,268]].map(([x,y], i) => <i key={x} className="town-ring"
      style={{ left: x, top: y, animationDelay: `-${i * 2.16}s` }} />)}
    <i className="town-chimney" />
  </>;
  if (scene === 'room') return <>
    <i className="town-light" />
    <i className="town-lamplight" />
    {Array.from({ length: 9 }, (_, i) => <i key={i} className="town-mote"
      style={{ left: 183 + i * 32, top: 150 + ((i * 79) % 306), animationDelay: `-${i * 1.57}s` }} />)}
  </>;
  return <>
    {RESIDENTS.map(npc => (
      <div key={npc.key} data-neighbor={npc.key} className="town-neighbor" style={{ left: npc.x, top: npc.y, zIndex: npc.y }}>
        <img src={`/assets/town-npc-${npc.key}.png`} alt="" draggable={false} />
      </div>
    ))}
    {leaves.map(([x,y], i) => <svg key={x} className="town-leaf" viewBox="0 0 14 11"
      style={{ left: x, top: y, animationDelay: `-${i * 2.81}s`, animationDuration: `${6 + (i % 3) * 1.4}s` }}>
      <path d="M1 9 Q3 0 13 1 Q10 10 1 9Z" fill={i % 2 ? '#b18837' : '#9a9b42'} stroke="#907638" strokeWidth=".6"/>
      <path d="M0 10 L9 4" stroke="#faf1bf" strokeWidth=".9"/>
    </svg>)}
  </>;
});

export const Field = memo(function Field({ farmStages, farmWatered }: Crops) {
  return COURT_PLOT_CENTERS.map(({ x, y }, slot) => {
    const row = Math.floor(slot / 5);
    const top = ROW_EDGES[row] + 9;
    const stage = farmStages?.[slot];
    const wet = stage && stage !== 'bloom' && farmWatered?.[slot];
    return <div key={slot} className="town-plot" data-plot={slot} data-wet={wet || undefined}
      style={{ left: x - COL_WIDTH / 2 + 9, top, width: COL_WIDTH - 18, height: ROW_EDGES[row + 1] - top - 9 }}>
      {stage && cropNames.has(stage) && <>
        <i className="town-soil" style={{ top: y - top }} />
        <img src={`/assets/farm/crop-${stage}.png`} data-growth={stage}
          style={{ top: y - top, zIndex: y }} alt="" draggable={false} />
      </>}
    </div>;
  });
});
