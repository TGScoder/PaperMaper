# PaperMaper 共享工作记录

三位成员共同维护下表。每次工作结束追加一行，按日期保留历史。验证栏填写实际结果或未验证的原因。“Git 提交链接”指向本次改动的 GitHub 提交，使用完整 SHA 的固定链接。

| 日期（北京时间） | 成员 | 分支或 PR | 本次工作 | 验证 | 待办 / 交接 | Git 提交链接 |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-11-28 | Codex（代记） | chore/team-collaboration | 加入编程前必读的协作 Skill、仓库入口和共享工作表 | 校验 Skill 格式、文档链接和表格结构 | 合并后各成员拉取默认分支，从仓库根目录开启任务 | [5cb8e6d](https://github.com/TGScoder/PaperMaper/commit/5cb8e6d2e7d81dfb394f7a4df1e7faea2276cd2e) |
| 2026-11-28 | Codex（代记） | chore/worklog-commit-links | 增加 Git 提交链接与一条任务指令的协作流程 | Skill 格式、表格链接及临时仓库回滚验证通过 | 合入后队友从最新默认分支继续开发 | [9237f75](https://github.com/TGScoder/PaperMaper/commit/9237f757be720f0c9ef0d49023edd982c38942e5) |
| 2026-11-28 | Codex（代记） | docs/mvp-implementation-plan | 讨论 PaperMaper 首版方案：用二维地图定位论文，用有出处的证据展示前作、后续研究和遗留问题，并支持按问题、方法与条件检查已有选题。拟采用 React、TypeScript、Vite、ECharts、FastAPI 和 PostgreSQL。 | 核对远程主分支和所选工具的官方文档。本轮完成方案讨论。 | 确定试点子领域，选 3 篇有承接关系的种子论文，先对齐 API 样例与图谱字段。 | 关联 Demo [ec5f473](https://github.com/TGScoder/PaperMaper/commit/ec5f473e2096e2fd73b73901ab06e2d2c3e1bb53) |
| 2026-11-28 | Codex（代记） | feat/paper-terrain-demo | 制作零依赖的静态地形图 Demo。用九篇高效 Transformer 样本实现方向筛选、地图与列表、DOI 定位、研究关系和术语选题匹配。 | 核对论文来源与数据结构；浏览器验证筛选、DOI 定位、后续研究跳转、样例和未匹配状态，以及宽窄布局。 | 用浏览器打开 demo/index.html 体验。确认试点资料后可替换样本。 | [ec5f473](https://github.com/TGScoder/PaperMaper/commit/ec5f473e2096e2fd73b73901ab06e2d2c3e1bb53) |
| 2026-11-28 | Codex（代记） | feat/paper-terrain-demo | 将地图改为带地形网格、阴影和等高线的三维沙盘，加入拖动环视、自动环视、缩放、复位和自适应论文标签。 | 浏览器验证完整环视、拖动、缩放、复位、论文筛选和 DOI 定位，并检查宽窄布局及默认视角标签互不遮挡。 | 可直接打开 demo/index.html 操作，暂以九篇示范论文验证交互。 | [ec5f473](https://github.com/TGScoder/PaperMaper/commit/ec5f473e2096e2fd73b73901ab06e2d2c3e1bb53) |
