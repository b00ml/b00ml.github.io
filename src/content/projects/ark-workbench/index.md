---
title: Ark 知识工作台
description: 一个常驻本机的个人知识服务：笔记是真源，Agent、Obsidian、命令行与手机共用同一个大脑；能写，但每次写都可一键回滚，能发出去，但外部动作要先确认。
pubDate: 2026-10-18
updatedDate: 2026-12-02
status: ongoing
role: 独立开发
period: 2026 至今
order: 2
highlights:
  - 2,300+ 项前后端自动化测试 · 单进程双协议统一 Obsidian / Claude Code / DSH / 手机 QQ 四端闭环
  - 划词批注共笔 + 单快照词级 Diff 同步撤销 · 2k 常驻 + 4k 按需上下文与 Trace/Rubric 双闭环
  - 宿主后台异步作业引擎 + 知识园丁：后台合成成熟笔记，重复件勾选删改全库入链
stack: [MCP, Obsidian 插件, TypeScript, Preact, Python, 检索, LLM]
links:
  - label: 交互演示
    href: /projects/ark-workbench/demo/
  - label: 产品概念页
    href: /projects/ark-workbench/product/
  - label: 全渠道架构图
    href: /diagrams/ark-architecture.html
---

## 它解决的是哪个问题

我的笔记散在 Obsidian 里，用了几年，问题是同一件：**写得进去，取不出来**。模型每次对话都从零开始，三个月前为什么这么判断、当时否掉了哪个方案，一句也接不上。

现成的做法是再买一个「第二大脑」，把资料搬过去。我没有这么做——搬过去之后，笔记的真源就不再是我自己的 Markdown 文件，而是一家公司的数据库。Ark 的取舍相反：**Vault 里的 Markdown 永远是唯一真源，其余全是删掉能重建的派生物。**

于是它要同时回答三件事：

1. **收集**——视频、文章、邮件里的链接丢进去，出来一条带来源、能检索、能引用的结构化笔记。
2. **接续**——这次在 Obsidian 里聊到一半，下次换 Claude Code 或手机 QQ，能接着上次的假设往下想，不用重述背景。
3. **复用**——把结论送出去（发邮件、发消息），但送出去之前得有人点头。

三条共用一个大脑：本机只跑**一个** `ark serve` 进程（`127.0.0.1:8650`），所有宿主、所有设备都连它。不是在各设备之间同步状态，而是根本没有第二份状态。

## 五条硬约束

系统里只保留五条不能破的约束，其余全交给「事后能撤销」兜底。这不是安全清单，是设计边界：**凡是 Git 管得住的地方，就不设审批。**

1. **原始素材只读。** `raw/` 之类的目录由路径守卫强制拒写——原始素材丢了，谁也重建不出来。通用工具同时拒绝一切点开头路径（`.git/`、`.ark/`、`.env`）、根目录的 `ark.toml` 与 `ark/` 状态目录，`write`/`patch` 只写 `.md`。
2. **每一次 Vault 写入都可撤销。** 一次用户操作、一次插件请求或一次定时任务运行，期间所有写入合成**一个** Git 快照，提交信息带来源（`ark(<source>): <操作> <路径>`）。快照的单位是操作，不是工具调用。
3. **外部写动作执行前必须确认。** 发邮件、发消息、对外发布 git 撤不回来，所以只有这一类走事前确认；定时任务在启用时一次性授权，外部宿主调用时由宿主自己负责审批。
4. **Ark 自己的模型调用有预算。** 单次会话与每日 token 双上限，覆盖自带 Agent 的回环、记忆抽取和插件里的模型调用。外部宿主自己的模型调用由它自己记账。
5. **凭据只放 `.env`。** 不进仓库、不进 Vault、不进日志。

## 可核验的指标

这些数字都能在仓库里指到具体位置，不是估算：

| 指标 | 读数 | 怎么来的 |
| --- | --- | --- |
| 自动化测试 | **2,300+ 项** | 前后端全仓一次运行（Python `packages/`+`plugins/` 与 TS `ark-ui`+`ark-obsidian`）；含真实 `ark serve` 场景、契约快照字节门禁与知识园丁隔离测试 |
| 常驻层上下文 | **2k token** | 已确认偏好 + 当前话题的 Live State + 已启用插件的 `context.md`，会话开始时装配 |
| 按需层上下文 | **4k token** | 记忆与笔记检索共用，各占一半预算，用不满的让给另一边 |
| 双宿主验收 | **Claude Code 2.1.304 + DSH 0.1.0-rc.7** | 2026-11-01 实机四步通过：提问、引用、写笔记、撤销 |
| 手机 QQ 渠道 | **AstrBot 实机验收通过** | 经 `streamable_http` 连接 `/mcp`，私聊共享 Collect 采集与 Tasks 任务查询/创建/拆分闭环通过 |
| Obsidian 面板 | **实机多轮全过** | 涵盖对话/历史红绿词级 Diff/记忆确认与降级/外部动作拦截，以及 Spec 3b 划词批注共笔同步撤销、Spec 4 知识园丁三种入口与 `unresolved` 零断链删除 |
| 评测闭环 | **Trace + 二元 Rubric** | 每轮一条轨迹，可升格成回归用例；门禁脚本统一跑，缺模型配置时显式标 `skipped` |

**逐次工具审批次数：0。** 默认路径上不会弹出「允许写这个文件吗」——那件事由快照与撤销承担。

## 本地跑起来（依赖就绪后 5 步）

前置：Python 3.11+、Git、一个已有的 Obsidian Vault。开机自启是可选第 6 步，不计入。

1. **初始化**：`ark init <vault>`（Python 包形态下是 `python -m ark_core init`）在 Vault 根生成 `ark.toml`、`mcp.json` 与 `.env`（含随机 Bearer token），并给还不是 Git 仓库的 Vault 建一个仓库。
2. **填配置**：`ark.toml` 里写 `vault`、`readonly = ["raw/"]`、`[core] listen`、`[model] chat`/`extract` 与两处预算；模型 API key 放进 `.env`。配置只有三个文件，程序不改写 `ark.toml`。
3. **启动服务**：`ark serve` 起单个常驻进程，`/mcp` 是 MCP Streamable HTTP，`/v1` 是 OpenAI 兼容的 SSE 与动作确认接口；确认 `/mcp` 有应答。
4. **装 Obsidian 插件**：插件里填地址与 `ARK_TOKEN`，四个面板（对话 / 历史 / 记忆 / 设置）用同一套 Core 工具，不经 Agent 回环也能用。
5. **接第二个宿主**：Claude Code 用 `.mcp.json`、DSH 用 Cordis YAML 条目，指向同一个 `/mcp` 并带上 `Authorization: Bearer`，然后问一个只读问题，看它是否带出处、资料不足时是否直说。

只想把它当 MCP 服务用时，第 4 步可以跳过——不启用 Agent 和插件，进程只提供 Core 工具。

## 先动手，再读字

[交互演示](/projects/ark-workbench/demo/)在浏览器里还原了左栏 Markdown Vault 笔记与右栏可拉伸的 8 个实机面板（含划词批注共笔、红绿词级 Diff 同步撤销、知识园丁整理与勾选删重、Collect 采集与 V7 多标签任务洞察），顶部四个预设剧本可以把「划词批注共笔与同步撤销」「知识园丁整理与勾选删重」「跨端采集到外发拦截」「记忆确认与并发保护」各走一遍；如果想按产品导览节奏快速浏览实机截图、核心痛点与双轨接入方式，也可以打开独立的[产品概念页](/projects/ark-workbench/product/)对比查看。

<iframe src="/diagrams/ark-architecture.html" title="Ark v2 全渠道交互架构图" loading="lazy" style="width:100%;height:720px;border:1px solid #8884;border-radius:8px;"></iframe>

_图：全渠道拓扑（交互版）。五个渠道共用同一台 `ark serve`，绿色实线（Obsidian、Claude Code、DSH、手机 QQ 经 AstrBot）是已完成实机/自动验收的链路，虚线（邮件经腾讯 AgentMail MCP）是标准 MCP 协议扩展接入、尚未实机验收的链路；鼠标悬停任一渠道可聚焦通路，支持滚轮缩放与深浅主题切换。[在新窗口打开](/diagrams/ark-architecture.html)可放大细看。_

## 四篇工程深读

总览说「是什么」，这四篇说「为什么这么做」和「哪一步出过错」：

- [v1 → v2：一次做减法的重构](/projects/ark-workbench/v1-to-v2)：为什么删掉逐次写审批和那几套各自为政的账本，改成 Vault 内免审批直接写 + Git 按操作单快照，只给不可逆的外部动作留事前确认。
- [多渠道共享大脑与上下文工程](/projects/ark-workbench/multi-host-and-context)：单进程同时暴露 `/mcp` 与 `/v1`，连自带 Agent 也只经 MCP 调内核；桌面三宿主、手机 QQ、邮件端的协同拓扑，2k/4k 双层预算，以及 `rev`/`base_rev` 把过期写入逼进 `.pending` 的并发规则。**每条渠道都标了它停在哪一级证据上。**
- [记忆防污染与插件契约](/projects/ark-workbench/memory-and-plugins)：`inferred` 与 `confirmed` 的数据隔离、确认通道 `via` 与按通道一键降级，以及「插件数据只放 Vault Markdown、不建私有库」的硬契约。
- [观测与回归双闭环](/projects/ark-workbench/eval-loops)：轮次轨迹怎么落盘、怎么升格成二元 Rubric 用例、门禁脚本怎么在 pre-push 与 CI 上守住「以前能用的现在还能用」。

## 发布状态

**v2 开源发布准备中。** 仓库正在按公开发布的标准整理（安装路径、示例配置、验收清单），正式公开之前这里不放仓库地址——提前挂一个空仓库或者指向 9 月的旧版本，对读代码的人没有好处。

现在能核验的是上面那张表里的读数与四篇深读；等 v2 仓库公开，我会把地址补在这里，并把验收记录一并挪进仓库。

## 适用范围

单人、本机 Vault、自己的模型配置。不做团队协作、不多端同步状态、不做账号体系——加了这些，`raw/` 只读和「一台机器跑大脑」这两条就得先拆掉，那已经是另一个产品。

Obsidian 移动端暂不适配：多端先覆盖的是不同 Agent、QQ 和邮件这些渠道。手机里看笔记用 Obsidian 自己的同步就够，接续思考要等回到主机。
