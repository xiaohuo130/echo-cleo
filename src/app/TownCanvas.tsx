/** 三张手绘地图共用的舞台。React 管理稳定图层和面板，移动过程中不更新 React 状态。 */
import { useLayoutEffect, useRef, useState } from 'react';
import { GROUNDS, H, W } from './world/scene';
import { Field, Scenery } from './world/Scenery';
import { loadArt } from './world/frames';
import { startWorld, type TownProps } from './world/runtime';
import '../styles/town.css';

export { readHomePos, courtPlotAt, COURT_PLOT_CENTERS, type WorldScene, type EntryGate } from './world/scene';

export default function TownCanvas(props: TownProps) {
  const { scene, from } = props;
  const wrapRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const groundRef = useRef<HTMLImageElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const keyRef = useRef<HTMLElement>(null);
  const instance = useRef<ReturnType<typeof startWorld> | null>(null);
  const latest = useRef(props);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);

  useLayoutEffect(() => {
    latest.current = props;
    instance.current?.update(props);
  });

  useLayoutEffect(() => {
    const wrap = wrapRef.current, stage = stageRef.current, ground = groundRef.current;
    const canvas = canvasRef.current, bubble = bubbleRef.current, text = textRef.current, key = keyRef.current;
    if (!wrap || !stage || !ground || !canvas || !bubble || !key || !text) return;
    let disposed = false;
    setError(false);
    wrap.dataset.ready = 'false';
    bubble.hidden = true;
    Promise.all([loadArt(scene), ground.decode()]).then(([art]) => {
      if (disposed) return;
      instance.current = startWorld({ wrap, stage, canvas, bubble, text, key }, art, latest.current);
      wrap.dataset.ready = 'true';
    }).catch(() => {
      if (!disposed) setError(true);
    });
    return () => {
      disposed = true;
      instance.current?.dispose();
      instance.current = null;
    };
  }, [scene, from, retry]);

  return (
    <div className="town-world" ref={wrapRef} data-scene={scene}>
      <div key={`${scene}-${retry}`} ref={stageRef} className="town-stage" style={{ width: W, height: H }} aria-hidden="true">
        <img className="town-ground" ref={groundRef} src={GROUNDS[scene]} draggable={false} alt="" />
        <Scenery scene={scene} />
        {scene === 'court' && <Field farmStages={props.farmStages} farmWatered={props.farmWatered} />}
        <canvas ref={canvasRef} className="town-canvas" />
      </div>
      <div ref={bubbleRef} className="town-hint" role="status" hidden>
        <kbd ref={keyRef}>E</kbd>
        <span ref={textRef} />
      </div>
      {error && (
        <div className="town-error" role="alert">
          场景素材没有载入
          <button type="button" onClick={() => setRetry(n => n + 1)}>重新载入</button>
        </div>
      )}
    </div>
  );
}
