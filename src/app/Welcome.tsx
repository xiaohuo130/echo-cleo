/**
 * 问名页（首次进入）。
 *
 * 规矩（D25 修订）：只问一句「我该怎么称呼你？」+ 头像（3 个预设 + 可上传自己的图）
 * + 昵称 +「开始记手账」；只存本机 localStorage（echo.welcome / echo.avatar），不联网、无账号。
 *
 * 2026-11-27 用户定：
 *   - AI 接入改成**必填**，而且是「真的连得上」才算填好：三项填全后点「开始记手账」会先探一次，
 *     探不通就不放行（否则进去什么都干不了）。本机曾经成功进过（echo.welcome 存在）且配置仍在，
 *     才允许直接进，避免老用户被网络波动挡在门外。
 *   - 头像支持上传自定义图（居中裁成 256×256 JPEG，存 dataURL）。
 *   - 去掉「先随便看看」——没有 AI 进去什么也做不了。
 *   - 接入教程与设置页共用 AiGuide，「不会填」不再是无解。
 */
import { useRef, useState } from 'react';
import { DEFAULT_IMAGE_MODEL, loadConfig, probe, saveConfig } from '../lib/ai';
import { checkImageOnce } from './aiCheck';
import { openExternal } from '../lib/openUrl';
import AiGuide from './AiGuide';
import { PRESET_AVATARS, fileToAvatar, writeAvatar } from './avatar';

export type WelcomeResult = { name: string; avatar: string };

type Props = {
  onDone: (r: WelcomeResult) => void;
};

/** 把 probe 回来的原始错误翻成人话；认不出来就把原文附上，方便对照。 */
function friendlyError(detail: string): string {
  const d = detail || '连接失败，原因未知';
  if (/no_endpoint|不支持协议/.test(d))
    return '这格像是生图模型（seedream 那类只能出图），换成对话模型，如 deepseek-v4.1-flash。';
  if (/abort|超时|timeout/i.test(d)) return '连接超时：网络不通，或这个模型太慢。换个快些的再试。';
  if (/401|unauthorized|invalid.*(api.*)?key/i.test(d)) return '密钥不对或已失效，回控制台重新生成一把。';
  if (/403|forbidden|无权访问/i.test(d)) return '这把 key 没有该模型的权限，换列表里有的模型。';
  if (/404|not\s*found/i.test(d)) return '地址不对：必须以 /v1 结尾（如 https://tokendance.space/gateway/v1）。';
  if (/model.*(not.*found|不存在)/i.test(d)) return '模型名不对，照控制台原样复制。';
  return d;
}

export default function Welcome({ onDone }: Props) {

  const [av, setAv] = useState<string>('cleo');
  const [custom, setCustom] = useState('');
  const [name, setName] = useState('');
  // AI 必填：默认展开，不让它藏在「可选」后面
  const [aiOpen, setAiOpen] = useState(true);
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState('');
  const [err, setErr] = useState('');
  const [guideOpen, setGuideOpen] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testMsg, setTestMsg] = useState<{ ok: boolean; text: string } | null>(null);
  /** 已经测通过的配置组合（三项一改就失效，必须重测） */
  const [passedKey, setPassedKey] = useState('');
  /**
   * 第二组：生图配置。地址/密钥可留空＝沿用上面文字那组，
   * 但**必须真的出一张图**才放行（用户 2026-11-28 定的开局门禁）。
   */
  const [imgBase, setImgBase] = useState('');
  const [imgKey, setImgKey] = useState('');
  const [imgModel, setImgModel] = useState(DEFAULT_IMAGE_MODEL);
  const [imgTesting, setImgTesting] = useState(false);
  const [imgMsg, setImgMsg] = useState<{ ok: boolean; text: string } | null>(null);
  /** 测通过的生图组合；配置一改就失效 */
  const [imgPassedKey, setImgPassedKey] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const triple = () => ({ b: baseUrl.trim(), k: apiKey.trim(), m: model.trim() });
  const keyOf = (t: { b: string; k: string; m: string }) => `${t.b}|${t.k}|${t.m}`;
  /** 生图那组的「组合指纹」：地址/密钥留空也参与比较（留空等于沿用文字组） */
  const imgTriple = () => ({
    b: imgBase.trim(),
    k: imgKey.trim(),
    m: imgModel.trim() || DEFAULT_IMAGE_MODEL,
  });
  const imgKeyOf = (t: { b: string; k: string; m: string }) => `${t.b}|${t.k}|${t.m}`;

  const pickFile = async (file?: File) => {
    if (!file) return;
    try {
      const url = await fileToAvatar(file);
      setCustom(url);
      setAv('custom');
      setErr('');
    } catch (e) {
      setErr(e instanceof Error ? e.message : '这张图用不了，换一张试试');
    }
  };

  /** 真的连一次。连上返回 true，并把用时/错误摊在面板里。 */
  const runTest = async (): Promise<boolean> => {
    const t = triple();
    if (!t.b || !t.k || !t.m) {
      setErr('三项都填了才能测。');
      return false;
    }
    setTesting(true);
    setErr('');
    setTestMsg(null);
    // probe() 读的是已保存的配置，所以先落一次草稿；放行仍以本次探测结果为准。
    // 注意 saveConfig 是整份覆盖，先把已有的生图字段带上，别冲掉第二组。
    saveConfig({ ...loadConfig(), baseUrl: t.b, apiKey: t.k, model: t.m });
    const t0 = Date.now();
    try {
      const r = await probe();
      if (r.status === 'online') {
        setPassedKey(keyOf(t));
        setTestMsg({ ok: true, text: `连上了 · 用时 ${Date.now() - t0}ms` });
        return true;
      }
      const text = friendlyError(r.detail);
      setPassedKey('');
      setTestMsg({ ok: false, text });
      return false;
    } catch (e) {
      const text = friendlyError(e instanceof Error ? e.message : String(e));
      setPassedKey('');
      setTestMsg({ ok: false, text });
      return false;
    } finally {
      setTesting(false);
    }
  };

  /**
   * 第二道门：真的生一张图。
   * 文字通只能说明「能说话」，卡面 / 道具图走的生图接口还得单独验。
   */
  const runImageTest = async (): Promise<boolean> => {
    const im = imgTriple();
    setImgTesting(true);
    setImgMsg(null);
    setErr('');
    const r = await checkImageOnce({
      baseUrl: im.b,
      apiKey: im.k,
      model: im.m,
      textBaseUrl: baseUrl,
      textApiKey: apiKey,
    });
    setImgTesting(false);
    if (r.ok) {
      setImgPassedKey(imgKeyOf(im));
      setImgMsg({ ok: true, text: r.text });
      return true;
    }
    setImgPassedKey('');
    setImgMsg({ ok: false, text: r.text });
    return false;
  };

  const commit = (avatarValue: string) => {
    const finalName = name.trim() || '阿响';
    writeAvatar(avatarValue);
    localStorage.setItem(
      'echo.welcome',
      JSON.stringify({ name: finalName, avatar: avatarValue, skipped: false, at: Date.now() }),
    );
    onDone({ name: finalName, avatar: avatarValue });
  };

  const finish = async () => {
    if (testing || imgTesting) return;
    const t = triple();
    const avatarValue = av === 'custom' ? custom : av;
    if (!avatarValue) {
      setErr('头像还没选好，再试一次。');
      return;
    }

    if (!complete) {
      setErr('AI 是必用的：两组三项都填了、并且都测通（文字能连上、生图能出图），才能开始。');
      setAiOpen(true);
      return;
    }

    // 三项都填了：必须真的连得上才放行
    if (passedKey !== keyOf(t)) {
      const ok = await runTest();
      if (!ok) {
        setErr('还连不上，先照着上面那行提示改，改好点「测试一下」。');
        setAiOpen(true);
        return;
      }
    }
    // 第二道门：生图必须真的出过一张图，否则不让进（用户 2026-11-28 定）
    if (imgPassedKey !== imgKeyOf(imgTriple())) {
      const ok = await runImageTest();
      if (!ok) {
        setErr('第二组（生图）还没测通：必须真的出一张图，才能开始。');
        setAiOpen(true);
        return;
      }
    }
    saveConfig({
      baseUrl: t.b,
      apiKey: t.k,
      model: t.m,
      imageBaseUrl: imgBase.trim(),
      imageApiKey: imgKey.trim(),
      imageModel: imgModel.trim() || DEFAULT_IMAGE_MODEL,
    });
    commit(avatarValue);
  };

  const complete = Boolean(baseUrl.trim() && apiKey.trim() && model.trim());
  const hint = complete
    ? '两组都填好并各测一次：文字连得上、生图出得来，才能开始。'
    : '两组都要填：文字（地址/密钥/模型名）+ 生图（地址/密钥/模型名）。只存本机。';

  return (
    <div className="welcome show" role="presentation">
      <div className="w-card">
        <span className="w-seal">
          回<br />声
        </span>
        <div className="w-kicker">初 次 见 面</div>
        <h2 className="w-title">我该怎么称呼你？</h2>
        <p className="w-sub">名字只留在本机。以后想改，随时能在「个人资料」里改。</p>

        <div className="w-avatars">
          {PRESET_AVATARS.map((a) => (
            <button
              key={a.id}
              type="button"
              className={av === a.id ? 'w-av on' : 'w-av'}
              data-av={a.id}
              aria-label={a.label}
              onClick={() => {
                setAv(a.id);
                setErr('');
              }}
            >
              {'img' in a ? <img src={a.img} alt="" /> : <span>{a.text}</span>}
            </button>
          ))}
          <button
            type="button"
            className={av === 'custom' ? 'w-av w-av-add on' : 'w-av w-av-add'}
            aria-label="上传自己的头像"
            title="上传自己的头像"
            onClick={() => fileRef.current?.click()}
          >
            {custom ? <img src={custom} alt="" /> : <span>＋</span>}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              pickFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>
        <p className="w-av-hint">点「＋」可以换成自己的图</p>

        <input
          className="w-input"
          placeholder="比如：阿响"
          maxLength={8}
          aria-label="你的名字"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void finish();
          }}
        />

        <div className="w-ai">
          <button
            type="button"
            className="w-ai-toggle"
            aria-expanded={aiOpen}
            onClick={() => setAiOpen((v) => !v)}
          >
            {aiOpen ? '收起 AI 接入' : '接入 AI（必填）'}
          </button>
          {aiOpen && (
            <div className="w-ai-body">
              <input
                className="w-input"
                placeholder="接口地址，如 …/v1"
                value={baseUrl}
                onChange={(e) => {
                  setBaseUrl(e.target.value);
                  setTestMsg(null);
                  setErr('');
                }}
                aria-label="AI 接口地址"
              />
              <input
                className="w-input"
                type="password"
                placeholder="密钥"
                value={apiKey}
                onChange={(e) => {
                  setApiKey(e.target.value);
                  setTestMsg(null);
                  setErr('');
                }}
                aria-label="AI 密钥"
              />
              <input
                className="w-input"
                placeholder="模型名，如 deepseek-v4.1-flash"
                value={model}
                onChange={(e) => {
                  setModel(e.target.value);
                  setTestMsg(null);
                  setErr('');
                }}
                aria-label="AI 模型名"
              />

              <div className="w-ai-tools">
                <button
                  type="button"
                  className="w-ai-link"
                  onClick={() => setGuideOpen(true)}
                >
                  不会填？看接入教程
                </button>
                <span className="w-ai-sep">·</span>
                <button
                  type="button"
                  className="w-ai-link"
                  disabled={testing}
                  onClick={() => void runTest()}
                >
                  {testing ? '测试中…' : '测试一下'}
                </button>
                <span className="w-ai-sep">·</span>
                <a
                  className="w-ai-link"
                  href="https://tokendance.space"
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => {
                    e.preventDefault();
                    void openExternal('https://tokendance.space');
                  }}
                >
                  去 tokendance.space 注册（注册后在控制台建 key）
                </a>
              </div>

              <p className="w-ai-hint">
                地址填 <code>https://tokendance.space/gateway/v1</code>（必须以 /v1 结尾）。
              </p>

              <div className="w-ai-sub">第二组 · 生图（卡面 / 道具图，必填两格并测验）</div>
              <input
                className="w-input"
                placeholder="生图地址（留空＝用上面的）"
                value={imgBase}
                onChange={(e) => {
                  setImgBase(e.target.value);
                  setImgMsg(null);
                  setImgPassedKey('');
                }}
                aria-label="生图接口地址"
              />
              <input
                className="w-input"
                type="password"
                placeholder="生图密钥（留空＝用上面的）"
                value={imgKey}
                onChange={(e) => {
                  setImgKey(e.target.value);
                  setImgMsg(null);
                  setImgPassedKey('');
                }}
                aria-label="生图密钥"
              />
              <input
                className="w-input"
                placeholder={`生图模型（默认 ${DEFAULT_IMAGE_MODEL}）`}
                value={imgModel}
                onChange={(e) => {
                  setImgModel(e.target.value);
                  setImgMsg(null);
                  setImgPassedKey('');
                }}
                aria-label="生图模型名"
              />
              <div className="w-ai-tools">
                <button
                  type="button"
                  className="w-ai-link"
                  disabled={imgTesting}
                  onClick={() => void runImageTest()}
                >
                  {imgTesting ? '正在出图…（最长约 3 分钟）' : '测试生图（必须通过）'}
                </button>
              </div>
              {imgMsg && (
                <p className={imgMsg.ok ? 'w-ai-ok' : 'w-ai-err'}>
                  {imgMsg.ok ? `生图通了 · ${imgMsg.text}` : `出不来图：${imgMsg.text}`}
                </p>
              )}

              <p className="w-ai-hint">{hint}</p>
              {testMsg && (
                <p className={testMsg.ok ? 'w-ai-ok' : 'w-ai-err'}>
                  {testMsg.ok ? testMsg.text : `连不上：${testMsg.text}`}
                </p>
              )}
            </div>
          )}
          {err && <p className="w-ai-err">{err}</p>}
        </div>

        <div className="w-actions">
          <button className="w-go" type="button" disabled={testing} onClick={() => void finish()}>
            {testing ? '正在连接…' : '开始记手账'}
          </button>
        </div>

        <div className="w-foot">纸 已 铺 好 · 今 天 也 可 以 只 写 一 行</div>
      </div>

      {guideOpen && <AiGuide onClose={() => setGuideOpen(false)} />}
    </div>
  );
}
