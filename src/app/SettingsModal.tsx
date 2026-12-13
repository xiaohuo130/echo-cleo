/**
 * 设置弹窗 —— 结构照 docs/设计/home-v2/index.html 的 #setModal 搬。
 *
 * 规矩（D24）：
 *   屏幕居中、最上层；只有右上角 ✕ 能关（点遮罩不关、Esc 不关）；
 *   左侧四分类，右侧显示对应内容；外部入口点进来时定位到那一类。
 */
import { useState } from 'react';
import { DEFAULT_IMAGE_MODEL, loadConfig, probe, saveConfig, type AiConfig } from '../lib/ai';
import { openExternal } from '../lib/openUrl';
import { checkImageOnce } from './aiCheck';
import AvatarModal from './AvatarModal';
import AiGuide from './AiGuide';
import { avatarImage, readAvatar } from './avatar';
import { loadReminder, saveReminder } from './reminder';
import { readProfileStats } from './profileStats';

export type Pane = 'profile' | 'theme' | 'data' | 'about';

const NAV: { id: Pane; num: string; label: string; sub: string }[] = [
  { id: 'profile', num: '壹', label: '个人资料', sub: '阿响' },
  { id: 'theme', num: '贰', label: '外观主题', sub: '和纸墨朱' },
  { id: 'data', num: '叁', label: '数据与存档', sub: '本机 · 自动保存' },
  { id: 'about', num: '肆', label: '关于知识回响', sub: `v${__APP_VERSION__}` },
];

const HEAD: Record<Pane, { title: string; sub: string }> = {
  profile: { title: '个人资料', sub: '她记住的你，也在这里改。' },
  theme: { title: '外观主题', sub: '换纸不换数据，卡册与复习记录都留在原处。' },
  data: { title: '数据与存档', sub: '全部落在你自己这台机器上，不联网。' },
  about: { title: '关于知识回响', sub: '一本会回话的手账。' },
};

const THEMES = [
  { id: 'paper', name: '和纸墨朱', note: '默认 · 纸上朱印' },
  { id: 'night', name: '墨夜', note: '暗色 · 夜读' },
  { id: 'jade', name: '青笺', note: '竹青 · 宣纸' },
] as const;

type Props = {
  pane: Pane;
  onPaneChange: (p: Pane) => void;
  onClose: () => void;
  theme: string;
  onThemeChange: (t: string) => void;
  nickname: string;
  onNicknameChange: (n: string) => void;
};

export default function SettingsModal({
  pane,
  onPaneChange,
  onClose,
  theme,
  onThemeChange,
  nickname,
  onNicknameChange,
}: Props) {
  const [exam, setExam] = useState('四级');
  const [font, setFont] = useState('小');
  const [anim, setAnim] = useState(true);
  /* 提醒时间存 localStorage，改一次立刻落盘；主界面每 20 秒读它判断要不要弹 */
  const [remind, setRemind] = useState(() => loadReminder().at);
  const [remindOff, setRemindOff] = useState(() => loadReminder().off);
  /* 资料页这些数字以前是写死的（第 42 天 / 3 格 / 12 张 / 86 词 / 5 天），现在按本机真实数据算 */
  const [stats] = useState(() => readProfileStats());
  /** AI 接入的真实状态：读 cleo.ai.config，不再是写死的假「已接入」 */
  const [aiCfg, setAiCfg] = useState(() => loadConfig());
  const [aiEdit, setAiEdit] = useState(() => /[?&]aiedit=1/.test(location.href));
  const [aiDraft, setAiDraft] = useState<AiConfig>({
    baseUrl: '',
    apiKey: '',
    model: '',
    imageModel: '',
    imageBaseUrl: '',
    imageApiKey: '',
  });
  /** 「!」接入教程展开态；?ainote=1 可强制展开，方便截图验收 */
  const [aiNote, setAiNote] = useState(() => /[?&]ainote=1/.test(location.href));
  /** 换头像弹窗：个人资料页的「换头像」，关掉时把新头像同步回卡片 */
  const [avaOpen, setAvaOpen] = useState(false);
  const [avaSrc, setAvaSrc] = useState(() => avatarImage(readAvatar()));
  /** 「测试」按钮：真的发一次请求，把成功/失败原因摊开，不再只说「没连上」 */
  const [aiTesting, setAiTesting] = useState(false);
  const [aiTest, setAiTest] = useState<{ ok: boolean; text: string } | null>(null);
  /** 生图测试：真的出一张小图，确认卡面 / 道具图那条链路通 */
  const [imgTesting, setImgTesting] = useState(false);
  const [imgTest, setImgTest] = useState<{ ok: boolean; text: string } | null>(null);
  const aiReady = Boolean(aiCfg.baseUrl && aiCfg.apiKey && aiCfg.model);
  const aiHost = (() => {
    try {
      return new URL(aiCfg.baseUrl).host;
    } catch {
      return aiCfg.baseUrl;
    }
  })();
  const maskKey = (k: string) => (k.length <= 8 ? '••••••••' : `${k.slice(0, 3)}••••••••${k.slice(-4)}`);
  const saveAi = () => {
    const next = {
      baseUrl: aiDraft.baseUrl.trim(),
      apiKey: aiDraft.apiKey.trim(),
      model: aiDraft.model.trim(),
      imageModel: (aiDraft.imageModel ?? '').trim() || DEFAULT_IMAGE_MODEL,
      imageBaseUrl: (aiDraft.imageBaseUrl ?? '').trim(),
      imageApiKey: (aiDraft.imageApiKey ?? '').trim(),
    };
    // 文字三项齐了才写，半份配置不落盘；生图留空就用默认
    if (!next.baseUrl || !next.apiKey || !next.model) return;
    saveConfig(next);
    setAiCfg(loadConfig());
    setAiEdit(false);
  };
  const runTest = async () => {
    setAiTesting(true);
    setAiTest(null);
    const t0 = Date.now();
    const r = await probe();
    const ok = r.status === 'online';
    // 把常见失败码翻成人话，原文仍附在后面，方便对照
    const friendly = (d: string) => {
      if (/no_endpoint|不支持协议/.test(d))
        return `这格是文字模型，你填的像生图模型（seedream 那类只能出图）→ 换成 deepseek-v4.1-flash 或 qwen3.8-max。原文：${d}`;
      if (/abort|超时/i.test(d))
        return `请求被中断了（超时，或页面被切走）。推理型模型较慢，换 deepseek-v4.1-flash 这类快的再试。原文：${d}`;
      if (/temperature|不支持.*参数|not\s*support/i.test(d))
        return `这个模型不接受某个可选参数（如 temperature）。这是旧版客户端的问题，刷新页面（Ctrl+F5）后重试即可。原文：${d}`;
      if (/401|invalid.*(api.*)?key|unauthorized/i.test(d))
        return `密钥不对或已失效 → 回控制台重新生成一把。原文：${d}`;
      if (/403|forbidden|无权访问/i.test(d))
        return `这把 key 没有该模型的访问权（不是密钥错，是权限范围）→ 去控制台照可用模型列表改，或先换回 kimi-k3。原文：${d}`;
      if (/404|not\s*found/i.test(d))
        return `地址不对 → 必须以 /v1 结尾（如 https://tokendance.space/gateway/v1）。原文：${d}`;
      if (/model.*(not.*found|不存在|无权限)/i.test(d))
        return `模型名不对 → 照控制台原样复制。原文：${d}`;
      return d;
    };
    setAiTest({
      ok,
      text: ok ? `用时 ${Date.now() - t0}ms` : friendly(r.detail || '请求失败，原因未知'),
    });
    setAiTesting(false);
  };
  /**
   * 生图测试：用「正在编辑的草稿」（没在编辑就用已保存的）真出一张图。
   * 生图地址/密钥留空＝沿用文字那组，与保存逻辑一致。
   */
  const runImageTest = async () => {
    const src = aiEdit ? aiDraft : aiCfg;
    setImgTesting(true);
    setImgTest(null);
    const r = await checkImageOnce({
      baseUrl: (src.imageBaseUrl ?? '').trim(),
      apiKey: (src.imageApiKey ?? '').trim(),
      model: (src.imageModel ?? '').trim(),
      textBaseUrl: (src.baseUrl ?? '').trim(),
      textApiKey: (src.apiKey ?? '').trim(),
    });
    setImgTesting(false);
    setImgTest({ ok: r.ok, text: r.text });
  };
  const head = HEAD[pane];

  return (
    <div className="set-veil open" role="presentation">
      <div className="set-win" role="dialog" aria-modal="true" aria-labelledby="setTitle">
        <aside className="set-side">
          <div className="set-brand">
            <span className="set-seal">
              设<br />置
            </span>
            <span className="set-brand-t">
              设置<small>SETTINGS</small>
            </span>
          </div>
          <nav className="set-nav">
            {NAV.map((n) => (
              <button
                key={n.id}
                type="button"
                data-pane={n.id}
                className={pane === n.id ? 'on' : ''}
                onClick={() => onPaneChange(n.id)}
              >
                <i>{n.num}</i>
                <b>{n.label}</b>
                <span>{n.sub}</span>
              </button>
            ))}
          </nav>
          <div className="set-side-foot">
            <b>回声不会骗人。</b>只有右上角的 ✕ 能关掉
          </div>
        </aside>

        <div className="set-main">
          <button className="set-x" type="button" aria-label="关闭设置" onClick={onClose}>
            ×
          </button>
          <div className="set-head">
            <h3 id="setTitle">{head.title}</h3>
            <p id="setSub">{head.sub}</p>
          </div>

          <div className="set-body">
            {pane === 'profile' && (
              <section className="set-pane on" data-pane="profile">
                <div className="id-card">
                  <span className="id-avatar">
                    <img src={avaSrc} alt="我的头像" />
                  </span>
                  <div className="id-info">
                    <b>{nickname || '阿响'}</b>
                    <span>第 {stats.dayNo} 天 · 今天也来记一笔</span>
                  </div>
                  <button className="id-edit" type="button" onClick={() => setAvaOpen(true)}>
                    换头像
                  </button>
                </div>

                <div className="f-row">
                  <label>昵称</label>
                  <input
                    className="f-input"
                    value={nickname}
                    maxLength={8}
                    aria-label="昵称"
                    onChange={(e) => onNicknameChange(e.target.value)}
                  />
                </div>

                <div className="f-row">
                  <label>目标考试</label>
                  <div className="f-fields">
                    <div className="chips">
                      {['四级', '六级', '考研', '雅思'].map((x) => (
                        <span
                          key={x}
                          className={exam === x ? 'chip on' : 'chip'}
                          onClick={() => setExam(x)}
                        >
                          {x}
                        </span>
                      ))}
                    </div>
                    <span className="f-hint">决定首期用哪套词表</span>
                  </div>
                </div>

                <div className="f-row">
                  <label>种卡上限</label>
                  <div className="f-fields">
                    <span className="f-val">
                      田里 {stats.planted} / {stats.slots} 格
                    </span>
                    <div className="plot-slots" aria-hidden="true">
                      {Array.from({ length: stats.slots }, (_, i) => (
                        <i key={i} className={i < stats.planted ? 'on' : ''} />
                      ))}
                    </div>
                  </div>
                </div>

                <div className="f-row">
                  <label>复习提醒</label>
                  <div className="remind-box">
                    <label className="remind-time">
                      <span className="remind-pre">每天</span>
                      <input
                        type="time"
                        value={remind}
                        aria-label="提醒时间"
                        onChange={(e) => {
                          const at = e.target.value;
                          setRemind(at);
                          /* 改时间就清掉「今天已提醒过」，否则改完今天不会再弹 */
                          saveReminder({ at, off: loadReminder().off });
                        }}
                      />
                    </label>
                    <span className="remind-note">本机通知</span>
                    <button
                      className="remind-off"
                      type="button"
                      aria-pressed={remindOff}
                      onClick={() => {
                        const next = !remindOff;
                        setRemindOff(next);
                        saveReminder({ at: loadReminder().at, off: next });
                      }}
                    >
                      不提醒
                    </button>
                  </div>
                </div>

                <div className="f-row">
                  <label>回声口令</label>
                  <input className="f-input" defaultValue="把今天折成一声回响" maxLength={16} aria-label="回声口令" />
                </div>

                <div className="stat-row">
                  <div className="stat">
                    <b>{stats.cards}</b>
                    <span>藏卡</span>
                  </div>
                  <div className="stat">
                    <b>{stats.mastered}</b>
                    <span>已掌握词</span>
                  </div>
                  <div className="stat">
                    <b>{stats.streak}</b>
                    <span>连续天数</span>
                  </div>
                </div>
              </section>
            )}

            {pane === 'theme' && (
              <section className="set-pane on" data-pane="theme">
                <div className="theme-grid">
                  {THEMES.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className={theme === t.id ? 'theme-card on' : 'theme-card'}
                      data-theme={t.id}
                      onClick={() => onThemeChange(t.id)}
                    >
                      <span className={`tc-swatch ${t.id}`} />
                      <b>{t.name}</b>
                      <small>{t.note}</small>
                    </button>
                  ))}
                </div>

                <div className="f-row">
                  <label>字号</label>
                  <div className="seg">
                    {['小', '中', '大'].map((x) => (
                      <button
                        key={x}
                        type="button"
                        className={font === x ? 'on' : ''}
                        onClick={() => setFont(x)}
                      >
                        {x}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="type-preview">
                  把做过的事，折成回声。
                  <small>当前 15px · 楷体 · 行距 1.7</small>
                </div>

                <div className="f-row">
                  <label>手账动效</label>
                  <button
                    className={anim ? 'sw on' : 'sw'}
                    type="button"
                    data-sw
                    aria-pressed={anim}
                    aria-label="手账动效"
                    onClick={() => setAnim(!anim)}
                  >
                    <i />
                  </button>
                </div>

                <p className="note-line">
                  换纸不换数据。主题只是桌面上的这一层纸，卡册与复习记录都留在原处。
                </p>
              </section>
            )}

            {pane === 'data' && (
              <section className="set-pane on" data-pane="data">
                <div className="f-row">
                  <label className="f-label-tip">
                    AI 接入
                    <button
                      type="button"
                      className={aiNote ? 'f-tip on' : 'f-tip'}
                      aria-label="接入教程"
                      aria-expanded={aiNote}
                      title="接入教程"
                      onClick={() => setAiNote(!aiNote)}
                    >
                      !
                    </button>
                  </label>
                  <div className="f-fields">
                    {aiEdit ? (
                      <>
                        <div className="f-ai-group">
                          <span className="f-ai-head">文字 · 折愿望用（三项必填）</span>
                          <label className="f-ai-line">
                            <span>地址</span>
                            <input
                              className="f-input"
                              placeholder="https://…/v1"
                              aria-label="文字接口地址"
                              value={aiDraft.baseUrl}
                              onChange={(e) => setAiDraft({ ...aiDraft, baseUrl: e.target.value })}
                            />
                          </label>
                          <label className="f-ai-line">
                            <span>密钥</span>
                            <input
                              className="f-input"
                              type="password"
                              placeholder="sk-…"
                              aria-label="文字密钥"
                              value={aiDraft.apiKey}
                              onChange={(e) => setAiDraft({ ...aiDraft, apiKey: e.target.value })}
                            />
                          </label>
                          <label className="f-ai-line">
                            <span>模型名</span>
                            <input
                              className="f-input"
                              placeholder="deepseek-v4.1-flash"
                              aria-label="文字模型名"
                              value={aiDraft.model}
                              onChange={(e) => setAiDraft({ ...aiDraft, model: e.target.value })}
                            />
                          </label>
                        </div>
                        <div className="f-ai-group">
                          <span className="f-ai-head">生图 · 卡面 / 道具图用（留空＝用上面的）</span>
                          <span className="f-ai-url">
                            网关注册：{''}
                            <a
                              href="https://tokendance.space"
                              target="_blank"
                              rel="noreferrer"
                              onClick={(e) => {
                                e.preventDefault();
                                void openExternal('https://tokendance.space');
                              }}
                            >
                              https://tokendance.space
                            </a>
                            {' · '}
                            接口地址填 <code>https://tokendance.space/gateway/v1</code>
                          </span>
                          <label className="f-ai-line">
                            <span>地址</span>
                            <input
                              className="f-input"
                              placeholder="留空＝用上面的"
                              aria-label="生图接口地址"
                              value={aiDraft.imageBaseUrl ?? ''}
                              onChange={(e) => setAiDraft({ ...aiDraft, imageBaseUrl: e.target.value })}
                            />
                          </label>
                          <label className="f-ai-line">
                            <span>密钥</span>
                            <input
                              className="f-input"
                              type="password"
                              placeholder="留空＝用上面的"
                              aria-label="生图密钥"
                              value={aiDraft.imageApiKey ?? ''}
                              onChange={(e) => setAiDraft({ ...aiDraft, imageApiKey: e.target.value })}
                            />
                          </label>
                          <label className="f-ai-line">
                            <span>模型名</span>
                            <input
                              className="f-input"
                              placeholder={`留空＝自动（先 ${DEFAULT_IMAGE_MODEL}，失败换备用）`}
                              aria-label="生图模型"
                              value={aiDraft.imageModel ?? ''}
                              onChange={(e) => setAiDraft({ ...aiDraft, imageModel: e.target.value })}
                            />
                          </label>
                        </div>
                        <div className="key-row">
                          <button className="key-eye" type="button" onClick={saveAi}>
                            保存
                          </button>
                          <button className="key-eye" type="button" onClick={() => setAiEdit(false)}>
                            取消
                          </button>
                          <button
                            className="key-eye"
                            type="button"
                            disabled={imgTesting}
                            onClick={() => void runImageTest()}
                          >
                            {imgTesting ? '出图中…' : '测试生图'}
                          </button>
                        </div>
                        {imgTest && (
                          <span className={imgTest.ok ? 'ai-test ok' : 'ai-test bad'}>
                            {imgTest.ok ? `生图通了 · ${imgTest.text}` : `出不来图 · ${imgTest.text}`}
                          </span>
                        )}
                        <span className="f-hint">文字三项必填；生图三项可全留空 · 只存本机</span>
                        <span className="f-hint">
                          这里填的模型排第一；出不来图会自动依次换备用模型（seedream-5.0-pro /
                          qwen-image-2.1-pro / kling-image-4.0 等），模型名不对的会被跳过、本次运行不再重试。
                        </span>
                        {/^seedream/i.test(aiDraft.model.trim()) && (
                          <span className="ai-test bad">
                            seedream 是<strong>生图模型</strong>，填进「模型名」会 400（不支持对话协议）。
                            这里要填对话模型，想快就用 <code>deepseek-v4.1-flash</code>。
                          </span>
                        )}
                      </>
                    ) : aiReady ? (
                      <>
                        <div className="key-row">
                          <span className="key-mask">{maskKey(aiCfg.apiKey)}</span>
                          <button
                            className="key-eye"
                            type="button"
                            onClick={() => {
                              setAiDraft({ ...aiCfg });
                              setAiEdit(true);
                            }}
                          >
                            修改
                          </button>
                          <button className="key-eye" type="button" disabled={aiTesting} onClick={runTest}>
                            {aiTesting ? '测试中…' : '测试'}
                          </button>
                          <button
                            className="key-eye"
                            type="button"
                            disabled={imgTesting}
                            onClick={() => void runImageTest()}
                          >
                            {imgTesting ? '出图中…' : '测试生图'}
                          </button>
                        </div>
                        {imgTest && (
                          <span className={imgTest.ok ? 'ai-test ok' : 'ai-test bad'}>
                            {imgTest.ok ? `生图通了 · ${imgTest.text}` : `出不来图 · ${imgTest.text}`}
                          </span>
                        )}
                        <span className="f-hint">
                          文字 {aiCfg.model} · 生图 {aiCfg.imageModel || `自动（${DEFAULT_IMAGE_MODEL} 起）`} · {aiHost}
                        </span>
                        {aiTest && (
                          <span className={aiTest.ok ? 'ai-test ok' : 'ai-test bad'}>
                            {aiTest.ok ? '连上了 · ' : '连不上 · '}
                            {aiTest.text}
                          </span>
                        )}
                      </>
                    ) : (
                      <>
                        <div className="key-row">
                          <span className="key-mask">未配置</span>
                          <button
                            className="key-eye"
                            type="button"
                            onClick={() => {
                              setAiDraft({ baseUrl: '', apiKey: '', model: '' });
                              setAiEdit(true);
                            }}
                          >
                            填写
                          </button>
                        </div>
                        <span className="f-hint">不填也能记手账，只是折愿望时只能给本地草稿</span>
                      </>
                    )}
                  </div>
                </div>
                {aiNote && <AiGuide onClose={() => setAiNote(false)} />}
                <div className="f-row">
                  <label>存档位置</label>
                  <span className="f-val">本机 · 应用私有目录</span>
                </div>
                <div className="f-row media-row">
                  <label>媒体资产库</label>
                  <div className="media-edit">
                    <span className="f-val">D:\EchoCleo\media</span>
                    <span className="f-hint">视频 / 卡面源文件 / 生成缓存 · 可放移动硬盘或同步盘</span>
                    <button className="act small" type="button">
                      更改
                    </button>
                  </div>
                </div>
              </section>
            )}

            {pane === 'about' && (
              <section className="set-pane on" data-pane="about">
                <div className="f-row">
                  <label>版本</label>
                  <span className="f-val">v{__APP_VERSION__} · 构建 {__APP_BUILD__}</span>
                </div>
                <div className="f-row">
                  <label>这是什么</label>
                  <span className="f-val">
                    一本会把做过的事折成回声的手账。卡牌是种子，浇水就是复习。
                  </span>
                </div>
                <div className="f-row">
                  <label>数据</label>
                  <span className="f-val">全部在本机，不联网、无账号。</span>
                </div>
                <p className="note-line">
                  把做过的事，折成回声。
                  <br />
                  回声不会骗人。
                </p>
              </section>
            )}
          </div>
        </div>
      </div>

      {avaOpen && (
        <AvatarModal
          onClose={() => {
            setAvaOpen(false);
            setAvaSrc(avatarImage(readAvatar()));
          }}
        />
      )}
    </div>
  );
}
