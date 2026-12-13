/**
 * 换头像 —— 结构照 docs/设计/home-v2/index.html 的 #avaModal 搬。
 *
 * 两半：
 * 左半边是四个预设（点一下立即生效）；右半边是上传 + 裁剪。
 * 裁剪的做法：图片按 cover 铺满 300×300 的方框，用拖动改偏移、用滑杆缩放，
 * 右边 120×120 的 canvas 里画同一块内容并裁成圆 —— 圆框里就是确认后的样子。
 */
import { useEffect, useRef, useState } from 'react';
import { writeAvatar } from './avatar';

type Props = { onClose: () => void };

const STAGE = 300; // .ava-stage 的边长，跟 CSS 一致
const VIEW = 120; // canvas.ava-round 的边长，跟 CSS 一致

const PRESETS = [
  { id: 'cleo', img: '/assets/avatar-cleo-ink.jpg', label: '可莉欧' },
  { id: 'qcleo', img: '/assets/avatar-cleo.jpg', label: 'Q 版' },
  { id: 'seal', ch: '回', label: '印章' },
  { id: 'ink', ch: '你', label: '文字' },
];

export default function AvatarModal({ onClose }: Props) {
  const [preset, setPreset] = useState('cleo');
  const [src, setSrc] = useState<string | null>(null); // 上传的图（dataURL）
  const [zoom, setZoom] = useState(1);
  const [off, setOff] = useState({ x: 0, y: 0 });
  const [natural, setNatural] = useState({ w: 0, h: 0 });

  const imgRef = useRef<HTMLImageElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<{ dx: number; dy: number } | null>(null);

  // cover：图片至少铺满方框，多出来的部分靠拖动决定露哪块
  const cover = natural.w ? Math.max(STAGE / natural.w, STAGE / natural.h) : 1;
  const w = natural.w * cover * zoom;
  const h = natural.h * cover * zoom;
  const left = (STAGE - w) / 2 + off.x;
  const top = (STAGE - h) / 2 + off.y;

  // 圆框预览：把方框里的内容按同比例缩小重画一遍
  useEffect(() => {
    const cv = canvasRef.current;
    const img = imgRef.current;
    if (!cv || !img || !src) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const r = VIEW / STAGE;
    ctx.clearRect(0, 0, VIEW, VIEW);
    ctx.save();
    ctx.beginPath();
    ctx.arc(VIEW / 2, VIEW / 2, VIEW / 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(img, left * r, top * r, w * r, h * r);
    ctx.restore();
  }, [src, zoom, off, w, h, left, top]);

  function readFile(file: File | undefined) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setSrc(String(reader.result));
      setZoom(1);
      setOff({ x: 0, y: 0 });
    };
    reader.readAsDataURL(file);
  }

  function onDown(e: React.PointerEvent<HTMLDivElement>) {
    if (!src) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { dx: e.clientX - off.x, dy: e.clientY - off.y };
  }
  function onMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragRef.current) return;
    setOff({ x: e.clientX - dragRef.current.dx, y: e.clientY - dragRef.current.dy });
  }
  const onUp = () => {
    dragRef.current = null;
  };

  /** 保存：传了图就把当前裁剪框画成 256 的圆图存下，否则存选中的预设。 */
  function confirm() {
    const img = imgRef.current;
    if (src && img && natural.w) {
      const size = 256;
      const cv = document.createElement('canvas');
      cv.width = size;
      cv.height = size;
      const ctx = cv.getContext('2d');
      if (ctx) {
        const r = size / STAGE;
        ctx.beginPath();
        ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(img, left * r, top * r, w * r, h * r);
        writeAvatar(cv.toDataURL('image/jpeg', 0.9));
        onClose();
        return;
      }
    }
    writeAvatar(preset);
    onClose();
  }

  return (
    <div className={`ava-veil show${src ? ' has-upload' : ''}`} role="presentation">
      <div className="ava-win">
        <button className="ava-close" type="button" onClick={onClose} aria-label="关闭">
          ×
        </button>

        <div className="ava-head">
          <h3>换头像</h3>
          <p>选一张预设，或者上传自己的图片。不是方图也没关系，框出你想用的部分就行。</p>
        </div>

        <div className="ava-body">
          <div className="ava-side">
            <div className="ava-kicker">预 设</div>
            <div className="ava-presets">
              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`ava-pset${preset === p.id ? ' on' : ''}`}
                  onClick={() => {
                    setPreset(p.id);
                    // 文案写的是「点预设立即生效」，那就真的存下来再关
                    writeAvatar(p.id);
                    onClose();
                  }}
                >
                  {p.img ? <img src={p.img} alt="" /> : <i>{p.ch}</i>}
                  <span>{p.label}</span>
                </button>
              ))}
            </div>
            <div className="ava-tip">点预设立即生效；上传的图片只存在本机。</div>
          </div>

          <div className="ava-main">
            <div className="ava-kicker">上 传 自 己 的</div>

            <label className="ava-drop" htmlFor="avaFile">
              <b>选择一张图片</b>
              <span>JPG / PNG · 会自动裁成方形</span>
              <input
                id="avaFile"
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => readFile(e.target.files?.[0])}
              />
            </label>

            <div className="ava-crop">
              <div
                className="ava-stage"
                onPointerDown={onDown}
                onPointerMove={onMove}
                onPointerUp={onUp}
                onPointerCancel={onUp}
              >
                {src && (
                  <img
                    ref={imgRef}
                    src={src}
                    alt=""
                    onLoad={(e) =>
                      setNatural({
                        w: e.currentTarget.naturalWidth,
                        h: e.currentTarget.naturalHeight,
                      })
                    }
                    style={{ left, top, width: w, height: h }}
                  />
                )}
                <div className="ava-guide" />
              </div>
              <canvas className="ava-round" ref={canvasRef} width={VIEW} height={VIEW} />
            </div>

            <div className="ava-ctrl">
              <span>缩放</span>
              <input
                type="range"
                min={1}
                max={4}
                step={0.01}
                value={zoom}
                onChange={(e) => setZoom(Number(e.target.value))}
              />
              <label className="ava-re" htmlFor="avaFile2">
                重选
                <input
                  id="avaFile2"
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(e) => readFile(e.target.files?.[0])}
                />
              </label>
            </div>

            <div className="ava-actions">
              <button className="ava-ghost" type="button" onClick={onClose}>
                取消
              </button>
              <button className="ava-primary" type="button" onClick={confirm}>
                就这张
              </button>
            </div>
          </div>
        </div>

        <div className="ava-foot">拖动图片调整位置 · 圆框里是确认后的样子</div>
      </div>
    </div>
  );
}
