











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
