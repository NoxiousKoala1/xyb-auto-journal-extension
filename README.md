# 校友邦日志 / 周志 / 月志自动提交助手

<p align="center">
  <strong>简体中文</strong> | <a href="./README_EN.md">English</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Version-v1.0.0-2563eb?style=flat" alt="Version" />
  <img src="https://img.shields.io/badge/Manifest-V3-10b981?style=flat" alt="Manifest V3" />
  <img src="https://img.shields.io/badge/Browser-Chrome%20%7C%20Edge-f59e0b?style=flat" alt="Browser" />
  <img src="https://img.shields.io/badge/License-GPL--3.0-red?style=flat" alt="License GPL-3.0" />
</p>

一个基于 **Manifest V3 + Side Panel（原生侧边栏）** 的轻量浏览器扩展，用于在校友邦网页端（`www.xybsyw.com`）辅助管理、AI 模板改写与批量依次提交实习 **日志 / 周志 / 月志**。

---

## 界面预览

| 提交队列与一键依次执行 | 模板 AI 批量改写 |
| :---: | :---: |
| <img src="./docs/images/preview-queue.png" width="320" alt="提交队列" /> | <img src="./docs/images/preview-template.png" width="320" alt="模板AI改写" /> |
| **多篇文案拖拽批量导入** | **OpenAI 兼容 API 快捷配置** |
| <img src="./docs/images/preview-import.png" width="320" alt="批量导入" /> | <img src="./docs/images/preview-settings.png" width="320" alt="API设置" /> |

---

## 核心功能

- **原生侧边栏交互**：点击扩展图标即可在浏览器右侧滑出，不遮挡校友邦网页，支持任务队列本地持久化与随时暂停/继续。
- **模板 AI 批量改写**：粘贴或导入一篇自己的范文模板，接入任意 OpenAI 兼容大模型 API（内置 DeepSeek / Kimi / 硅基流动 / OpenAI 快捷预设），按岗位与要求批量改写多篇不雷同文案并加入队列，支持逐篇预览和编辑后再提交。
- **多篇文案批量导入**：支持拖拽或上传 `.txt` / `.md`（每篇之间用单独一行 `---` 分隔）或 `.json` 数组文件，一次性导入几十天的实习记录。
- **精准适配校友邦网页端表单**：
  - 自动捕获 `traineeId`，支持日志（`type=1`）、周志（`type=2`）、月志（`type=3`）。
  - 在网页主世界（MAIN World）激活 wangEditor v5（Slate）选区并原生写入正文，正常触发字数统计与表单校验。
  - 自动识别标题或 `date` 字段中的 `YYYY-MM-DD` 日期并操作日历弹窗翻月选择「关联周期」。
  - 支持下拉选择「阅读权限」（保持默认 / 仅老师可见 / 仅老师和好友可见 / 全网公开）。
  - 支持「仅填入不提交」「保存草稿箱（推荐测试）」「正式提交」三种执行模式，并可自定义每篇间隔秒数。

---

## 安装方式

### 方式一：下载 Release 压缩包（推荐普通用户）
1. 在本仓库 [Releases](https://github.com/NoxiousKoala1/xyb-auto-journal-extension/releases) 页面下载最新的 `xyb-extension-v1.0.0.zip` 并解压到本地文件夹。
2. 打开 Chrome（`chrome://extensions/`）或 Edge（`edge://extensions/`）。
3. 开启 **开发者模式**，点击 **加载已解压的扩展程序**，选择解压后的文件夹即可。

### 方式二：从源码加载（开发者 / 协作者）
```bash
git clone https://github.com/NoxiousKoala1/xyb-auto-journal-extension.git
```
在 Chrome / Edge 扩展管理页加载克隆下来的仓库根目录即可。修改代码后点击扩展卡片的 **🔄 重新加载** 并刷新校友邦页面即可生效。

---

## 批量导入格式参考

### JSON 格式（推荐，详见 `examples/sample-journals.json`）
```json
[
  {
    "title": "2025-03-03 实习日志：熟悉团队与日常工作流程",
    "date": "2025-03-03",
    "content": "正文内容..."
  }
]
```

### 纯文本 / Markdown 格式
每篇之间使用单独一行的 `---` 分隔，首行以 `标题：` 开头即可：
```text
标题：2025-03-03 实习日志：熟悉团队与日常工作流程
正文内容...
---
标题：2025-03-04 实习日志：参与日常文档整理与协作
正文内容...
```

---

## 目录结构

```text
├── manifest.json          # MV3 扩展清单与权限配置
├── background.js          # 侧边栏控制、免跨域 AI 请求代理、主世界编辑器写入
├── content.js             # 校友邦页面 DOM 交互（标题 / 关联周期 / 阅读权限 / 提交）
├── sidepanel.html         # 侧边栏界面结构
├── sidepanel.css          # 侧边栏样式
├── sidepanel.js           # 队列管理、模板 AI 改写、批量导入与配置逻辑
├── icons/                 # 扩展图标 (16 / 48 / 128px)
├── docs/images/           # 界面预览截图
├── examples/              # 脱敏导入格式示例
├── LICENSE                # GNU GPL-3.0 开源协议
├── README.md              # 中文说明文档
└── README_EN.md           # 英文说明文档
```

---

## 隐私与免责声明

- 所有配置、API Key 与待提交队列均仅存储在本地浏览器 `chrome.storage.local` 中，不会上传至任何第三方服务器（使用 AI 改写时仅直接请求你自行配置的 API 服务商）。
- 本项目仅用于浏览器扩展开发学习与辅助提高文档整理效率，请结合真实实习经历如实填写，并遵守所在学校及平台的相关管理规定。

---

## 开源协议

本项目基于 **[GNU General Public License v3.0 (GPL-3.0)](./LICENSE)** 开源发布。任何修改或衍生分发均需遵循 GPL-3.0 协议并保持开源。
