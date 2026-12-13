/**
 * AI 接入教程（首次问名页与设置页共用）。
 *
 * 规矩：只讲「怎么拿到三项、三格各填什么、怎么知道成了」，
 * 不在这里做配置本身；文案与设置页完全一致，避免两处说法打架。
 */
import { DEFAULT_IMAGE_MODEL } from '../lib/ai';
import { openExternal } from '../lib/openUrl';

type Props = {
  onClose: () => void;
};

export default function AiGuide({ onClose }: Props) {
  return (
    <div className="f-sheet-mask" onClick={onClose}>
      <div
        className="f-sheet"
        role="dialog"
        aria-label="AI 接入教程"
        onClick={(e) => e.stopPropagation()}
      >
        <button className="f-sheet-x" type="button" aria-label="关闭教程" onClick={onClose}>
          ×
        </button>
        <div className="f-note">
          <p className="f-note-title">接入教程 · 三步走完</p>

          <p>
            <b>一 · 先拿一个 key</b>
          </p>
          <ul>
            <li>
              <b className="f-pick">推荐</b>
              <a
                href="https://tokendance.space"
                target="_blank"
                rel="noreferrer"
                onClick={(e) => {
                  e.preventDefault();
                  void openExternal('https://tokendance.space');
                }}
              >
                tokendance.space
              </a>
              ：注册后创建 key。它一把 key 同时有对话模型和生图模型，文字三项 + 生图模型名按这套填最省事。
            </li>
            <li>
              别家也能用——只要对方给的是 <b>OpenAI 兼容</b>接口（能拿到一个填进「地址」、以
              <code>/v1</code> 结尾的地址，以及一个对话模型名）。Claude、GPT、Gemini 的官方原生接口格式各不相同，
              要用它们自家的 SDK；想在这三格填，得走兼容层或中转站给的兼容地址。
            </li>
            <li>key 一般只在创建时显示一遍，先粘进「密钥」再关窗口；丢了就重新生成一把。</li>
          </ul>

          <p>
            <b>二 · 三格各填什么</b>
          </p>
          <ul>
            <li>
              接口地址：上面那个服务的地址，<b>以 <code>/v1</code> 结尾</b>——程序拿它拼
              <code>/chat/completions</code>，少一段就连不上。示例{' '}
              <code>https://tokendance.space/gateway/v1</code>。
            </li>
            <li>密钥：刚才复制的那串 key。</li>
            <li>
              <strong>文字</strong>模型：照控制台里列出的对话模型抄。想快就填{' '}
              <code>deepseek-v4.1-flash</code>；要更会写用 <code>qwen3.8-max</code> 或{' '}
              <code>glm-5.3</code>；<code>kimi-k3</code> 是推理型，会慢一些。报 <b>403 无权访问</b>{' '}
              说明这把 key 没开那个模型，换列表里有的。
            </li>
            <li>
              <strong>生图</strong>模型（设置页里单独一组，可留空）：留空就用默认降级链，从
              <code>{DEFAULT_IMAGE_MODEL}</code> 开始，出不来图自动换
              <code>seedream-5.0-pro</code> / <code>qwen-image-2.1-pro</code> /{' '}
              <code>kling-image-4.0</code> 等备用；填了就以你填的排第一，后面仍接备用链。文字和图片分开填、各走各的；
              同一家就只填模型名，换别家再填它自己的地址与密钥。
            </li>
          </ul>
          <p className="warn">
            <b>别把生图模型填进「文字」那格。</b>
            它不支持对话协议，会直接 400。反过来，DeepSeek 之类只有对话模型，能折愿望但开卡面一定失败——
            生图交给默认链（<code>{DEFAULT_IMAGE_MODEL}</code> 起，失败自动换备用），TokenDance
            那同一把 key 就能调。
          </p>

          <p>
            <b>三 · 怎么知道成了</b>
          </p>
          <ul>
            <li>填完点「测试一下」：连上了会显示用时；连不上会显示真实错误，照着改就行。</li>
            <li>
              常见错误：<b>401</b> 密钥错；<b>404</b> 地址错（检查是否以 <code>/v1</code>{' '}
              结尾）；<b>400</b> 模型名错或把生图模型填进了文字那格；<b>403</b> 这把 key 没有该模型的权限。
            </li>
            <li>进主页写一句愿望点「折」：它会先问 1–3 个问题，你答完 / 点「就按这个」再按需要折成几条。</li>
          </ul>

          <p className="f-note-foot">
            只存本机 <code>cleo.ai.config</code>，不上传任何地方；换电脑要重填。
            装成桌面端后外链可能点不开，复制地址到浏览器打开即可。
          </p>
        </div>
      </div>
    </div>
  );
}
