/**
 * 设置页（占位）。
 *
 * 这一页归 P1，其他人不要动这个文件。
 * 正式实现时把 <PagePlaceholder /> 整个换掉即可，路由不用改。
 *
 * 待实现：
 * - AI 连接：baseURL / apiKey / model 三个输入 + 「测试连接」按钮
 * - 主题切换：和纸 / 夜读 / 青竹（对照 docs/决策记录.md D27）
 * - 数据与存档：导出 / 导入 / 清空（本地 localStorage）
 * - 关于页：版本、许可、AI 调用日志导出（lib/ai.ts 的 exportLogsMarkdown）
 */
import PagePlaceholder from '../../app/PagePlaceholder';

export default function SettingsPage() {
  return (
    <PagePlaceholder
      title="设置"
      owner="P1"
      items={[
      'AI 连接：baseURL / apiKey / model 三个输入 + 「测试连接」按钮',
      '主题切换：和纸 / 夜读 / 青竹（对照 docs/决策记录.md D27）',
      '数据与存档：导出 / 导入 / 清空（本地 localStorage）',
      '关于页：版本、许可、AI 调用日志导出（lib/ai.ts 的 exportLogsMarkdown）',
      ]}
    />
  );
}
