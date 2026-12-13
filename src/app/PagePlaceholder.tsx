/**
 * 占位页：正式实现之前，让每个页面都有东西可看。
 *
 * 作用有三个：
 * 1. 切过去不是白屏，能确认路由通了；
 * 2. 写清这一页归谁、要做哪几件事，接手的人不用再翻文档；
 * 3. 五个页面结构一致，合并时冲突范围可预期。
 */
type Props = {
  title: string;
  owner: string;
  items: string[];
};

export default function PagePlaceholder({ title, owner, items }: Props) {
  return (
    <section className="page-placeholder">
      <header className="page-placeholder-head">
        <h1>{title}</h1>
        <span className="page-placeholder-owner">负责人 {owner}</span>
      </header>
      <p className="page-placeholder-desc">
        这一页还没开始做。下面是要交付的内容，做完一条划掉一条。
      </p>
      <ul className="page-placeholder-list">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      <p className="page-placeholder-tip">
        只改 <code>src/features/{'{'}本页目录{'}'}/index.tsx</code>，不要动别的页面。
      </p>
    </section>
  );
}
