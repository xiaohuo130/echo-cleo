import { useState } from 'react';
import { playChime } from '../reminder';
import { LEADS, isTime, leadLabel, modes, type Mode } from './agenda';
import { desktop, foldMain, resetPosition, systemNotify } from './bridge';
import { Glyph } from './Controls';
import type { Agenda } from './useAgenda';

function Switch({ checked, label, change }: { checked: boolean; label: string; change: (checked: boolean) => void }) {
  return <button type="button" className="agenda-switch" role="switch" aria-checked={checked}
    aria-label={label} onClick={() => change(!checked)}><span /></button>;
}

export function CompanionSettings({ agenda }: { agenda: Agenda }) {
  const { prefs, changePrefs, review, changeReview } = agenda;
  const [status, setStatus] = useState('');
  const [time, setTime] = useState(review.at);

  function select(mode: Mode) {
    setStatus('');
    changePrefs({ mode });
  }
  async function tryIt() {
    setStatus('');
    try {
      if (prefs.mode === 'system') {
        await systemNotify('知响 · 测试通知', '提醒正常时，你会在这里看到课程和任务。', prefs.sound);
        setStatus('已交给 Windows。若未显示，请检查系统通知和免打扰设置。');
      } else {
        await foldMain();
      }
    } catch {
      setStatus('没有成功。请确认已安装桌面版，并在 Windows 设置中允许知响显示通知。');
    }
  }
  return (
    <section className="set-pane on companion-settings" data-pane="companion">
      <div className="mode-picker" aria-label="收起主窗口后" role="group">
        {(Object.keys(modes) as Mode[]).map(mode => (
          <button type="button" key={mode} aria-pressed={prefs.mode === mode} onClick={() => select(mode)}>
            {mode === 'system' ? <Glyph name="bell" size={27} /> :
              <img alt="" src={mode === 'cleo' ? '/companion/peek.png' : '/companion/bell.png'} />}
            {modes[mode]}
          </button>
        ))}
      </div>
      <p className="companion-copy">
        {prefs.mode === 'system' ? '屏幕边缘不留小窗。到点只发 Windows 通知。' :
          prefs.mode === 'cleo' ? '可莉欧从屏幕右侧探头。拖动她换位置，点一下展开今日手账。' :
          '边缘只留风铃。到点手账展开，风铃轻轻摇动。'}
      </p>
      {desktop && <div className="companion-tools">
        <button type="button" className="paper-link" onClick={tryIt}>{prefs.mode === 'system' ? '发送测试通知' : '收起主窗口试试'}<Glyph name="arrow" size={13}/></button>
        {prefs.mode !== 'system' && <button type="button" className="paper-link"
          onClick={() => { void resetPosition(); setStatus('已移回主屏幕右侧。'); }}>重置位置</button>}
      </div>}
      {status && <p className="companion-copy" role="status">{status}</p>}
      <div className="companion-rule">
        <label htmlFor="agenda-minutes">课程和定时任务</label>
        <select aria-label="默认提前提醒" id="agenda-minutes" value={prefs.minutes} disabled={!prefs.enabled}
          onChange={e => changePrefs({ minutes: Number(e.target.value) })}>
          {LEADS.map(n => <option key={n} value={n}>{leadLabel(n)}</option>)}
        </select>
        <Switch label="开启时段提醒" checked={prefs.enabled} change={enabled => changePrefs({ enabled })}/>
      </div>
      <div className="companion-rule">
        <label htmlFor="review-at">每日英语复习</label>
        <input type="time" id="review-at" aria-label="每日复习时间" disabled={review.off} value={time}
          onChange={e => {
            const at = e.target.value;
            setTime(at);
            if (isTime(at)) changeReview({ at, off: false });
          }} onBlur={() => setTime(review.at)} />
        <Switch label="开启每日复习" checked={!review.off} change={on => changeReview({ at: review.at, off: !on })}/>
      </div>
      <div className="companion-rule">
        <span>提醒声音{prefs.mode !== 'system' && <small className="sound-length">三声 · 约 2.4 秒</small>}</span>
        {prefs.mode !== 'system' ? <>
          <input type="range" aria-label="提醒音量" disabled={!prefs.sound} min={5} max={100} step={5}
            value={prefs.volume} onChange={e => changePrefs({ volume: Number(e.target.value) })}/>
          <output>{prefs.volume}%</output>
          <button className="paper-link" type="button" disabled={!prefs.sound} onClick={() =>
            setStatus(playChime(prefs.volume) ? '' : '无法播放，请检查声音权限。')}>试听</button>
        </> : <small>音量和时长跟随 Windows</small>}
        <Switch label="开启提示音" checked={prefs.sound} change={sound => changePrefs({ sound })}/>
      </div>
      <p className="companion-copy">
        {desktop ? '关掉主窗口后，知响留在托盘。右键点托盘里的知响可以重新打开小窗或退出。退出后提醒停止。' :
          '桌宠和系统通知仅在 Windows 桌面版提供。网页版保留当前页面时可以收到页内提醒。'}
      </p>
    </section>
  );
}
