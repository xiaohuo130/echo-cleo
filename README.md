![知识回响 · Echo Cleo，可莉欧坐在翻开的手账上，身后是灯笼和池塘](./docs/showcase/echo-cleo.jpg)

<p align="center">
  <b><a href="https://github.com/xiaohuo130/echo-cleo/releases/tag/v0.2.3">下载 Windows 版</a></b>　·　<a href="https://github.com/xiaohuo130/echo-cleo/discussions/2">和大家聊聊</a>　·　<a href="https://github.com/xiaohuo130/echo-cleo/issues/new?template=01-feedback.yml">写体验反馈</a>　·　<a href="https://github.com/xiaohuo130/echo-cleo/issues/new?template=02-bug.yml">报告问题</a>
</p>

**完成今天的三件小事，抽一张英语词卡，把它种进可莉欧的小院。**

知识回响是一款 Windows 桌面应用。你可以记手账、导入课表，把主窗口收起来，让可莉欧留在桌面上。等有空了，再带她去湖边钓鱼、到小镇走走，在游戏里复习英语。

> **下载前请留意**　Windows x64 版 0.2.3 首次使用需要自己配置文字和生图服务，两项都要测试通过。安装包不含密钥，测试也可能产生费用。没有服务账号也可以先看下面的实机画面，或[直接留言](https://github.com/xiaohuo130/echo-cleo/discussions/2)。

## 跟可莉欧过一天

**早上，写下三件想做的事。** 比如给薄荷浇水、还一本画册、去河边散步。完成一件就勾掉一件。已完成的记录不能撤回，勾选前记得确认。

![今日手账实机画面。示例用户小禾已经完成浇花，今天还剩两件事](./docs/showcase/journal.jpg)

**午后，去小院转一圈。** 每完成三件待办就能抽一次词卡。走到田边，把能种的卡种下，复习时给它浇水。走到栈桥尽头，还可以抛竿钓鱼。

<p>
  <img src="./docs/showcase/lake.jpg" alt="可莉欧站在田地和湖边栈桥之间" width="49%">
  <img src="./docs/showcase/village.jpg" alt="可莉欧来到有商店、图书馆和邮筒的小镇广场" width="49%">
</p>

**回到桌面，接着做自己的事。** 选择桌宠模式后，收起主窗口，可莉欧会留在桌面。小窗和主窗口共用一份手账。右键点击托盘图标可以重新打开程序或退出，退出后提醒也会停止。

以上画面来自 0.2.3，手账中的昵称与任务均为演示数据。

## 安装与第一次使用

[下载安装包 · Windows x64 · 41.7 MiB](https://github.com/xiaohuo130/echo-cleo/releases/download/v0.2.3/Echo-Cleo_0.2.3_x64-setup.exe)　·　[核对 SHA-256](https://github.com/xiaohuo130/echo-cleo/releases/download/v0.2.3/SHA256SUMS.txt)　·　[下载同版精简源码](https://github.com/xiaohuo130/echo-cleo/releases/download/v0.2.3/Echo-Cleo_0.2.3_source.zip)

1. 下载文件名以 `x64-setup.exe` 结尾的安装包。这个版本尚未数字签名。请核对下载来源和校验值，遇到系统拦截时不要关闭安全防护。
2. 在欢迎页设置称呼，填写可信服务商提供的接口地址、密钥和模型名，分别测试文字和生图。生图服务需要实际返回一张图。两项都通过后，点「开始记手账」。
3. 从左侧进入家园。用方向键或 `W A S D` 移动，靠近田地、栈桥尽头或店员后按 `E` 互动。

<details>
<summary>怎样导入课表？</summary>

在手账里点「导入课表」，选择教务系统导出的表格版或列表版 PDF，也可以使用 XLSX、DOCX、CSV、TSV、ICS、TXT 或 JSON。不同学校的版式可能不同，扫描图片不一定能识别。

如果文件只有教学周和节次，先核对第一周的周一、每节时长和具体上下课时间。逐项预览，确认日期和提醒时间正确后再导入。可以先用虚构的一门课试一遍。

</details>

<details>
<summary>怎样核对安装包？</summary>

在下载目录打开 PowerShell，运行下面的命令，将输出和 [SHA256SUMS.txt](https://github.com/xiaohuo130/echo-cleo/releases/download/v0.2.3/SHA256SUMS.txt) 中安装包对应的那一行比较。结果不一致时请不要运行。

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath ".\Echo-Cleo_0.2.3_x64-setup.exe"
```

</details>

## 想听听你的体验

[随便聊一句](https://github.com/xiaohuo130/echo-cleo/discussions/2)　·　[许愿新玩法](https://github.com/xiaohuo130/echo-cleo/discussions/categories/ideas)　·　[使用问答](https://github.com/xiaohuo130/echo-cleo/discussions/categories/q-a)　·　[查看已知问题](https://github.com/xiaohuo130/echo-cleo/issues)

如果你只想告诉我「哪个地方没看懂」，[一句话就能反馈](https://github.com/xiaohuo130/echo-cleo/issues/new?template=01-feedback.yml)。遇到能重复出现的故障，可以用[问题报告表](https://github.com/xiaohuo130/echo-cleo/issues/new?template=02-bug.yml)写下最后一步操作和实际结果。

**保护隐私**　课表文件在本机解析。使用在线功能时，相关的任务文字、提示词或学习内容可能发往你配置的服务。密钥保存在本机应用存储中，请谨慎使用共享电脑。讨论区和 Issues 都是公开的，请用虚构的例子，别上传密钥、真实课表、私人对话、完整日志或带账号信息的截图。

## 源码与贡献

<details>
<summary>本地运行、测试和工程入口</summary>

开发环境使用 Node.js 26 和 pnpm 11。构建 Windows 桌面程序还需要 Rust、MSVC 构建工具及 WebView2。

```sh
pnpm install --frozen-lockfile
pnpm dev
```

`pnpm desktop` 启动桌面调试，`pnpm desktop:build` 构建安装包。本地调试可能与已安装版本共用应用数据，请使用独立测试环境。回归检查如下。

```sh
pnpm build
pnpm test:t0
pnpm test:companion
pnpm test:world
cargo test --manifest-path src-tauri/Cargo.toml --locked --lib
```

- [今日手账](src/app/HomeShell.tsx) · [桌宠与课表](src/app/companion/) · [Windows 桌面交互](src-tauri/src/companion.rs)
- [抽卡规则](src/lib/draw.ts) · [种植和英语复习](src/features/english/) · [家园交互](src/app/HomeWindow.tsx) · [移动与碰撞](src/app/world/)
- [文字服务](src/lib/ai.ts) · [卡面插画](src/lib/cardArt.ts) · [角色设定](docs/产品命名与角色.md)

发行页的精简源码包含运行和测试所需文件。GitHub 自动生成的源码存档还包含仓库内的历史项目文档。参与开发前请从当前默认分支开始，提交前检查修改列表，排除个人配置、调试资料和真实用户数据。

</details>

<details>
<summary>团队、AI 使用与素材来源</summary>

Echo Cleo 由 Azusa 团队共同制作。我们使用 AI 辅助完成需求整理、编程、美术和文档，并由团队进行设计、选择、修改和测试。可莉欧和游戏场景采用团队的原创设定。[团队分工](docs/团队分工/08-五人分工-20261104.md)和[参考来源](docs/参考来源台账.md)保留项目初期的协作记录。

代码 Copyright © 2026 知识回响（Echo Cleo）团队，杭州电子科技大学。代码采用 [MulanPSL-2.0](LICENSE)。考试词汇使用 [ECDICT](https://github.com/skywind3000/ECDICT) 数据。设计参考项目为「离谱发明所」`moyanyanyanyan/hackson`。字体、词库、外部发音服务和其他第三方内容遵循各自许可，见[随附说明](public/licenses/)及上游项目。

</details>
