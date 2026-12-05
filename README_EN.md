# XYB Auto Journal Extension (XiaoYouBang Daily / Weekly / Monthly Report Assistant)

<p align="center">
  <a href="./README.md">简体中文</a> | <strong>English</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Version-v1.0.0-2563eb?style=flat" alt="Version" />
  <img src="https://img.shields.io/badge/Manifest-V3-10b981?style=flat" alt="Manifest V3" />
  <img src="https://img.shields.io/badge/Browser-Chrome%20%7C%20Edge-f59e0b?style=flat" alt="Browser" />
  <img src="https://img.shields.io/badge/License-GPL--3.0-red?style=flat" alt="License GPL-3.0" />
</p>

A lightweight **Manifest V3 + Chrome/Edge Side Panel** browser extension for managing, AI-rewriting from templates, and batch-submitting internship **daily, weekly, and monthly journals** on the XiaoYouBang web portal (`www.xybsyw.com`).

---

## Screenshots

| Submission Queue & Auto Run | Template AI Batch Rewriting |
| :---: | :---: |
| <img src="./docs/images/preview-queue.png" width="320" alt="Submission Queue" /> | <img src="./docs/images/preview-template.png" width="320" alt="AI Template Rewrite" /> |
| **Bulk File Import (.txt / .md / .json)** | **OpenAI-Compatible API Presets** |
| <img src="./docs/images/preview-import.png" width="320" alt="Bulk Import" /> | <img src="./docs/images/preview-settings.png" width="320" alt="API Settings" /> |

---

## Key Features

- **Clean Native Side Panel UI**: Opens cleanly alongside the XiaoYouBang web page without blocking page content. Supports persistent task queues, item editing, and pause/resume at any time.
- **Template-Based AI Batch Rewriting**: Paste or import a sample journal template and connect any OpenAI-compatible LLM API (built-in presets for DeepSeek, Kimi, SiliconFlow, and OpenAI) to generate multiple non-repetitive entries directly into the queue for review before submission.
- **Bulk Content Import**: Drag and drop `.txt` / `.md` files (entries separated by `---` on its own line) or `.json` arrays to queue dozens of pre-written internship entries at once.
- **Tailored for XiaoYouBang Web Portal**:
  - Automatically detects `traineeId` and supports Daily (`type=1`), Weekly (`type=2`), and Monthly (`type=3`) journals.
  - Injects into the page **MAIN World** to activate the wangEditor v5 (Slate) selection and paste content cleanly, properly updating live character counts and form validation.
  - Automatically parses `YYYY-MM-DD` dates from `date` or `title` fields and navigates the calendar picker to select the target period.
  - Configurable visibility/read permission selector (`仅老师可见`, `仅老师和好友可见`, `全网公开`, or keep default).
  - Three safe execution modes: **Fill Only**, **Save as Draft (Recommended for testing)**, and **Submit**, with configurable delay intervals between entries.

---

## Installation

### Option 1: From GitHub Releases (Recommended)
1. Download the latest `xyb-extension-v1.0.0.zip` from the [Releases](https://github.com/NoxiousKoala1/xyb-auto-journal-extension/releases) page and extract it to a local folder.
2. Open Chrome (`chrome://extensions/`) or Edge (`edge://extensions/`).
3. Enable **Developer mode**, click **Load unpacked**, and select the extracted folder.

### Option 2: From Source (Developers / Collaborators)
```bash
git clone https://github.com/NoxiousKoala1/xyb-auto-journal-extension.git
```
Load the cloned repository root directory via **Load unpacked** in Chrome/Edge. After editing code, click **Reload** on the extension card and refresh the XiaoYouBang tab.

---

## Bulk Import Formats

### JSON Format (Recommended — see `examples/sample-journals.json`)
```json
[
  {
    "title": "2025-03-03 Internship Log: Onboarding and Workflow Overview",
    "date": "2025-03-03",
    "content": "Journal body content..."
  }
]
```

### Plain Text / Markdown Format
Separate multiple entries with `---` on a standalone line. Start the first line of each entry with `标题：` or `Title:`:
```text
Title: 2025-03-03 Internship Log: Onboarding
Journal body content...
---
Title: 2025-03-04 Internship Log: Daily Tasks
Journal body content...
```

---

## Project Structure

```text
├── manifest.json          # MV3 extension manifest and permissions
├── background.js          # Side panel toggle, CORS-free AI proxy, MAIN-world editor writer
├── content.js             # XiaoYouBang DOM automation (title, date picker, permission, submit)
├── sidepanel.html         # Side panel markup
├── sidepanel.css          # Side panel styles
├── sidepanel.js           # Queue management, AI template rewriting, bulk import & settings
├── icons/                 # Extension icons (16 / 48 / 128px)
├── docs/images/           # UI preview screenshots
├── examples/              # Sanitized import format sample
├── LICENSE                # GNU GPL-3.0 License
├── README.md              # Chinese documentation
└── README_EN.md           # English documentation
```

---

## Privacy & Disclaimer

- All settings, API keys, and queued drafts are stored locally in `chrome.storage.local` and are never sent to any third-party server (AI rewriting calls only the API endpoint you configure).
- This project is intended for educational purposes and personal productivity. Please ensure your internship records reflect your actual experience and comply with your institution's and platform's policies.

---

## License

This project is licensed under the **[GNU General Public License v3.0 (GPL-3.0)](./LICENSE)**. Any modifications or derivative works distributed must also be licensed under GPL-3.0.
