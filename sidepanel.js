(() => {
  'use strict';

  const TYPE_MAP = {
    '1': { name: '日志', unit: '天' },
    '2': { name: '周志', unit: '周' },
    '3': { name: '月志', unit: '月' },
  };

  const DEFAULT_SETTINGS = {
    traineeId: '',
    journalType: '2',
    actionMode: 'draft',
    delaySec: 6,
    readPermission: '仅老师可见',
    apiBase: 'https://api.deepseek.com/v1',
    apiKey: '',
    model: 'deepseek-chat',
    tplContent: '',
    tplCount: 5,
    tplStartIndex: 1,
    tplRole: '',
    tplRule: '保留模板语气和结构，替换具体工作事件和体会，不要出现Markdown符号。',
  };

  let settings = { ...DEFAULT_SETTINGS };
  let queue = []; // [{ id, title, content, status: 'pending'|'running'|'done'|'failed', error?: string }]
  let isQueueRunning = false;
  let stopQueueFlag = false;
  let isAIGenerating = false;
  let stopAIFlag = false;
  let editingId = null;

  const $ = (id) => document.getElementById(id);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const genId = () => `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  // ==================== 存储读写 ====================
  async function loadAll() {
    const res = await chrome.storage.local.get([
      'xyb_settings',
      'xyb_queue',
      'xyb_last_trainee_id',
    ]);
    settings = { ...DEFAULT_SETTINGS, ...(res.xyb_settings || {}) };
    if (!settings.traineeId && res.xyb_last_trainee_id) {
      settings.traineeId = res.xyb_last_trainee_id;
    }
    queue = Array.isArray(res.xyb_queue) ? res.xyb_queue : [];
    // 若上次关闭前有卡在 running 的项，重置为 pending
    let changed = false;
    queue.forEach((item) => {
      if (item.status === 'running') {
        item.status = 'pending';
        changed = true;
      }
    });
    if (changed) await saveQueue();
  }

  async function saveSettings() {
    await chrome.storage.local.set({ xyb_settings: settings });
  }

  async function saveQueue() {
    await chrome.storage.local.set({ xyb_queue: queue });
  }

  function setStatus(text, type = '') {
    const bar = $('status-bar');
    bar.textContent = text;
    bar.className = `status-bar ${type}`;
  }

  // ==================== 与校友邦标签页通信 ====================
  async function findXybTab() {
    const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (active && active.url && active.url.includes('xybsyw.com')) {
      return active;
    }
    const all = await chrome.tabs.query({ url: 'https://www.xybsyw.com/*' });
    return all[0] || null;
  }

  async function refreshPageStatus() {
    const pill = $('page-status');
    const tab = await findXybTab();
    if (!tab) {
      pill.textContent = '未打开校友邦';
      pill.className = 'status-pill status-warn';
      return;
    }
    try {
      const resp = await chrome.tabs.sendMessage(tab.id, { type: 'GET_PAGE_INFO' });
      if (resp?.ok) {
        pill.textContent = '已连接校友邦';
        pill.className = 'status-pill status-ok';
        if (resp.data.traineeId && !$('cfg-traineeId').value.trim()) {
          $('cfg-traineeId').value = resp.data.traineeId;
          settings.traineeId = resp.data.traineeId;
          saveSettings();
        }
        return;
      }
    } catch {
      // content script 可能还没注入（例如装完扩展未刷新校友邦页面）
    }
    pill.textContent = '请刷新校友邦页面';
    pill.className = 'status-pill status-warn';
  }

  async function sendOneToPage(item, forceFreshPage = false) {
    const tab = await findXybTab();
    if (!tab) {
      throw new Error('未找到已打开的校友邦网页标签，请先登录 www.xybsyw.com');
    }
    // 确保标签页激活，避免后台标签页焦点问题导致富文本写入异常
    await chrome.tabs.update(tab.id, { active: true });
    await sleep(200);

    let resp;
    try {
      resp = await chrome.tabs.sendMessage(tab.id, {
        type: 'SUBMIT_ONE_JOURNAL',
        payload: {
          traineeId: settings.traineeId,
          journalType: settings.journalType,
          title: item.title,
          content: item.content,
          date: item.date || '',
          readPermission: settings.readPermission || 'keep',
          actionMode: settings.actionMode,
          forceFreshPage,
        },
      });
    } catch (e) {
      throw new Error('无法连接校友邦页面，请刷新校友邦网页后重试');
    }

    if (!resp?.ok) {
      throw new Error(resp?.msg || '页面提交返回失败');
    }
    return resp.msg || '操作成功';
  }

  // ==================== 队列渲染 ====================
  function renderQueue() {
    const listEl = $('queue-list');
    const pendingCount = queue.filter((x) => x.status === 'pending').length;
    const doneCount = queue.filter((x) => x.status === 'done').length;

    $('badge-queue').textContent = pendingCount;
    $('queue-summary').textContent = `共 ${queue.length} 篇 · 待提交 ${pendingCount} · 已完成 ${doneCount}`;

    if (!queue.length) {
      listEl.innerHTML = `
        <div class="empty-state">
          队列为空<br/>
          请前往「模板改写」用 AI 生成，或在「批量导入」上传你写好的多篇文案
        </div>
      `;
      return;
    }

    const statusLabel = {
      pending: ['待提交', 'tag-pending'],
      running: ['提交中...', 'tag-running'],
      done: ['已完成', 'tag-done'],
      failed: ['失败', 'tag-failed'],
    };

    listEl.innerHTML = '';
    queue.forEach((item, idx) => {
      const [label, cls] = statusLabel[item.status] || statusLabel.pending;
      const div = document.createElement('div');
      div.className = `q-item ${item.status === 'running' ? 'running' : ''}`;
      div.innerHTML = `
        <div class="q-item-top">
          <div class="q-title" title="${escapeHtml(item.title)}">${idx + 1}. ${escapeHtml(item.title)}</div>
          <span class="q-tag ${cls}">${label}</span>
        </div>
        <div class="q-preview">${escapeHtml(item.content)}</div>
        ${item.error ? `<div class="q-error">原因：${escapeHtml(item.error)}</div>` : ''}
        <div class="q-footer">
          <span class="muted">${item.content.length} 字${item.date ? ` · ${escapeHtml(item.date)}` : ''}</span>
          <div class="toolbar-actions">
            <button class="link-btn act-fill" data-id="${item.id}">填当前页</button>
            <button class="link-btn act-edit" data-id="${item.id}">编辑</button>
            <button class="link-btn danger-text act-del" data-id="${item.id}">删除</button>
          </div>
        </div>
      `;
      listEl.appendChild(div);
    });
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // ==================== 文本解析（多篇导入） ====================
  function parseMultiArticles(rawText) {
    const text = (rawText || '').trim();
    if (!text) return [];
    const typeName = (TYPE_MAP[settings.journalType] || TYPE_MAP['2']).name;

    if (text.startsWith('[')) {
      try {
        const arr = JSON.parse(text);
        if (Array.isArray(arr)) {
          return arr
            .map((x, idx) => {
              const title = String(x.title || `第${idx + 1}篇实习${typeName}`)
                .replace(/[\r\n]+/g, ' ')
                .trim()
                .slice(0, 40);
              const dateMatch = (x.date || title).match(/(20\d{2}-\d{2}-\d{2})/);
              return {
                title,
                date: x.date || (dateMatch ? dateMatch[1] : ''),
                content: String(x.content || '').trim(),
              };
            })
            .filter((x) => x.content);
        }
      } catch {}
    }

    const blocks = text
      .split(/\r?\n\s*(?:---+|\={3,})\s*\r?\n/)
      .map((b) => b.trim())
      .filter(Boolean);

    return blocks
      .map((block, idx) => {
        const lines = block.split(/\r?\n/);
        let title = `第${idx + 1}篇实习${typeName}`;
        let content = block;
        const first = lines[0].trim();
        const m = first.match(/^(?:标题|title)[：:]\s*(.+)$/i);
        if (m) {
          title = m[1].trim().slice(0, 40);
          content = lines.slice(1).join('\n').trim();
        } else if (first.length <= 35 && lines.length >= 2) {
          title = first.slice(0, 40);
          content = lines.slice(1).join('\n').trim();
        }
        return { title, content };
      })
      .filter((x) => x.content);
  }

  // ==================== 核心执行：依次提交队列 ====================
  async function runQueue() {
    if (isQueueRunning) return;
    syncQuickConfig();

    const pendingItems = queue.filter((x) => x.status === 'pending');
    if (!pendingItems.length) {
      setStatus('队列中没有待提交的篇目。', 'err');
      return;
    }
    if (!settings.traineeId) {
      setStatus('缺少 traineeId，请先在校友邦点开任意新增日志页或手动填入。', 'err');
      return;
    }

    if (settings.actionMode === 'submit') {
      const typeName = (TYPE_MAP[settings.journalType] || TYPE_MAP['2']).name;
      const ok = confirm(
        `即将依次【正式提交】 ${pendingItems.length} 篇${typeName}，确定开始吗？\n（首次建议先用「保存草稿箱」测试）`
      );
      if (!ok) return;
    }

    isQueueRunning = true;
    stopQueueFlag = false;
    $('btn-run-queue').style.display = 'none';
    $('btn-pause-queue').style.display = 'block';

    let processed = 0;
    try {
      for (let i = 0; i < queue.length; i++) {
        if (stopQueueFlag) break;
        const item = queue[i];
        if (item.status !== 'pending') continue;

        item.status = 'running';
        item.error = '';
        renderQueue();
        setStatus(`正在处理 (${processed + 1}/${pendingItems.length})：《${item.title}》...`);

        try {
          const msg = await sendOneToPage(item, processed > 0);
          item.status = 'done';
          item.error = '';
          processed += 1;
          await saveQueue();
          renderQueue();
          setStatus(`完成 (${processed}/${pendingItems.length})：${msg}`, 'ok');

          if (settings.actionMode === 'fill_only') {
            setStatus('「仅填入不提交」模式已填入 1 篇并暂停。', 'ok');
            break;
          }
        } catch (err) {
          item.status = 'failed';
          item.error = err.message || String(err);
          await saveQueue();
          renderQueue();
          setStatus(`第 ${i + 1} 篇失败：${item.error}`, 'err');
          // 遇到错误先暂停，避免连续失败
          break;
        }

        // 检查是否还有下一个 pending
        const hasNext = queue.slice(i + 1).some((x) => x.status === 'pending');
        if (hasNext && !stopQueueFlag) {
          const waitSec = Math.max(2, Number(settings.delaySec) || 6);
          for (let s = waitSec; s > 0; s--) {
            if (stopQueueFlag) break;
            setStatus(`等待 ${s} 秒后提交下一篇...`);
            await sleep(1000);
          }
        }
      }

      if (stopQueueFlag) {
        setStatus('已暂停队列提交。');
      }
    } finally {
      isQueueRunning = false;
      $('btn-run-queue').style.display = 'block';
      $('btn-pause-queue').style.display = 'none';
      renderQueue();
    }
  }

  // ==================== AI 模板批量改写 ====================
  async function runAITemplateRewrite() {
    if (isAIGenerating) return;
    syncTemplateConfig();

    if (!settings.apiKey) {
      setStatus('请先到「API设置」填写大模型 API Key', 'err');
      switchTab('settings');
      return;
    }
    if (!settings.tplContent.trim()) {
      setStatus('请先粘贴或导入参考范文模板', 'err');
      return;
    }

    const total = Math.max(1, Number(settings.tplCount) || 1);
    const startIdx = Math.max(1, Number(settings.tplStartIndex) || 1);
    const typeInfo = TYPE_MAP[settings.journalType] || TYPE_MAP['2'];

    isAIGenerating = true;
    stopAIFlag = false;
    $('btn-ai-generate').disabled = true;
    $('btn-ai-stop').style.display = 'block';

    const prevTitles = queue.map((x) => x.title);
    let successCount = 0;

    try {
      for (let i = 0; i < total; i++) {
        if (stopAIFlag) break;
        const seqNum = startIdx + i;
        $('ai-progress-text').textContent = `正在根据模板改写第 ${i + 1} / ${total} 篇（第 ${seqNum} ${typeInfo.unit}）...`;
        setStatus(`AI 正在生成第 ${i + 1} / ${total} 篇...`);

        const resp = await chrome.runtime.sendMessage({
          type: 'AI_REWRITE_ONE',
          payload: {
            apiBase: settings.apiBase,
            apiKey: settings.apiKey,
            model: settings.model,
            template: settings.tplContent,
            typeName: typeInfo.name,
            unitName: typeInfo.unit,
            seqNum,
            totalCount: total,
            roleInfo: settings.tplRole,
            extraRule: settings.tplRule,
            prevTitles,
          },
        });

        if (!resp?.ok) {
          throw new Error(resp?.error || 'AI 生成失败');
        }

        const { title, content } = resp.data;
        prevTitles.push(title);
        queue.push({
          id: genId(),
          title,
          content,
          status: 'pending',
        });
        successCount += 1;
        await saveQueue();
        renderQueue();
      }

      $('ai-progress-text').textContent = stopAIFlag
        ? `已停止，本次共生成 ${successCount} 篇并加入队列`
        : `完成！已生成 ${successCount} 篇并加入「提交队列」`;
      setStatus(`AI 批量改写完成，共加入 ${successCount} 篇到提交队列`, 'ok');
    } catch (err) {
      $('ai-progress-text').textContent = `生成中断：${err.message}`;
      setStatus(`AI 改写出错：${err.message}`, 'err');
    } finally {
      isAIGenerating = false;
      $('btn-ai-generate').disabled = false;
      $('btn-ai-stop').style.display = 'none';
    }
  }

  // ==================== 界面绑定 ====================
  function switchTab(tabName) {
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === `tab-${tabName}`);
    });
  }

  function syncQuickConfig() {
    settings.traineeId = $('cfg-traineeId').value.trim();
    settings.journalType = $('cfg-type').value;
    settings.actionMode = $('cfg-actionMode').value;
    settings.delaySec = Number($('cfg-delaySec').value) || 6;
    settings.readPermission = $('cfg-readPermission').value;
    saveSettings();
  }

  function syncTemplateConfig() {
    settings.tplContent = $('tpl-content').value;
    settings.tplCount = Number($('tpl-count').value) || 5;
    settings.tplStartIndex = Number($('tpl-startIndex').value) || 1;
    settings.tplRole = $('tpl-role').value.trim();
    settings.tplRule = $('tpl-rule').value.trim();
    saveSettings();
  }

  function fillUIFromSettings() {
    $('cfg-traineeId').value = settings.traineeId;
    $('cfg-type').value = settings.journalType;
    $('cfg-actionMode').value = settings.actionMode;
    $('cfg-delaySec').value = settings.delaySec;
    $('cfg-readPermission').value = settings.readPermission || 'keep';

    $('tpl-content').value = settings.tplContent;
    $('tpl-count').value = settings.tplCount;
    $('tpl-startIndex').value = settings.tplStartIndex;
    $('tpl-role').value = settings.tplRole;
    $('tpl-rule').value = settings.tplRule;

    $('api-base').value = settings.apiBase;
    $('api-key').value = settings.apiKey;
    $('api-model').value = settings.model;
  }

  function bindEvents() {
    // Tab 切换
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // 队列顶部配置实时保存
    ['cfg-traineeId', 'cfg-type', 'cfg-actionMode', 'cfg-delaySec', 'cfg-readPermission'].forEach((id) => {
      $(id).addEventListener('change', syncQuickConfig);
    });

    // 模板配置实时保存
    ['tpl-content', 'tpl-count', 'tpl-startIndex', 'tpl-role', 'tpl-rule'].forEach((id) => {
      $(id).addEventListener('change', syncTemplateConfig);
    });

    // 队列工具栏
    $('btn-reset-failed').addEventListener('click', async () => {
      queue.forEach((x) => {
        if (x.status === 'failed') {
          x.status = 'pending';
          x.error = '';
        }
      });
      await saveQueue();
      renderQueue();
      setStatus('已将所有失败项重置为待提交');
    });

    $('btn-clear-done').addEventListener('click', async () => {
      queue = queue.filter((x) => x.status !== 'done');
      await saveQueue();
      renderQueue();
      setStatus('已清理所有已完成项');
    });

    $('btn-clear-all').addEventListener('click', async () => {
      if (!queue.length || !confirm('确定清空全部队列内容吗？')) return;
      queue = [];
      await saveQueue();
      renderQueue();
      setStatus('队列已清空');
    });

    $('btn-export-queue').addEventListener('click', () => {
      if (!queue.length) return;
      const data = JSON.stringify(
        queue.map(({ title, content, status }) => ({ title, content, status })),
        null,
        2
      );
      const blob = new Blob([data], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `xyb-queue-${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });

    // 队列项操作委托
    $('queue-list').addEventListener('click', async (e) => {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      const id = target.dataset.id;
      if (!id) return;
      const item = queue.find((x) => x.id === id);
      if (!item) return;

      if (target.classList.contains('act-del')) {
        queue = queue.filter((x) => x.id !== id);
        await saveQueue();
        renderQueue();
      } else if (target.classList.contains('act-edit')) {
        editingId = id;
        $('modal-title').value = item.title;
        $('modal-date').value = item.date || '';
        $('modal-content').value = item.content;
        $('edit-modal').style.display = 'flex';
      } else if (target.classList.contains('act-fill')) {
        syncQuickConfig();
        setStatus(`正在将《${item.title}》填入当前页...`);
        try {
          const prevMode = settings.actionMode;
          settings.actionMode = 'fill_only';
          const msg = await sendOneToPage(item, false);
          settings.actionMode = prevMode;
          setStatus(msg, 'ok');
        } catch (err) {
          setStatus(`填入失败：${err.message}`, 'err');
        }
      }
    });

    // 编辑弹窗
    const closeModal = () => {
      $('edit-modal').style.display = 'none';
      editingId = null;
    };
    $('modal-close').addEventListener('click', closeModal);
    $('modal-cancel').addEventListener('click', closeModal);
    $('modal-save').addEventListener('click', async () => {
      const item = queue.find((x) => x.id === editingId);
      if (item) {
        item.title = $('modal-title').value.trim().slice(0, 40) || item.title;
        item.date = $('modal-date').value.trim();
        item.content = $('modal-content').value.trim();
        await saveQueue();
        renderQueue();
      }
      closeModal();
    });

    // 模板文件导入
    $('btn-load-tpl-file').addEventListener('click', () => $('input-tpl-file').click());
    $('input-tpl-file').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        $('tpl-content').value = reader.result || '';
        syncTemplateConfig();
        setStatus(`已载入模板文件：${file.name}`, 'ok');
      };
      reader.readAsText(file, 'utf-8');
      e.target.value = '';
    });

    // AI 批量改写
    $('btn-ai-generate').addEventListener('click', runAITemplateRewrite);
    $('btn-ai-stop').addEventListener('click', () => {
      stopAIFlag = true;
    });

    // 批量导入文件与拖拽
    const dropzone = $('dropzone');
    const importFileInput = $('input-import-file');
    const importTextarea = $('import-textarea');

    const updateImportPreview = () => {
      const list = parseMultiArticles(importTextarea.value);
      $('import-preview-count').textContent = `识别到 ${list.length} 篇`;
    };

    const readImportFile = (file) => {
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        importTextarea.value = reader.result || '';
        updateImportPreview();
        setStatus(`已读取文件：${file.name}`, 'ok');
      };
      reader.readAsText(file, 'utf-8');
    };

    dropzone.addEventListener('click', () => importFileInput.click());
    importFileInput.addEventListener('change', (e) => {
      readImportFile(e.target.files?.[0]);
      e.target.value = '';
    });
    dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('dragover');
    });
    dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
      readImportFile(e.dataTransfer?.files?.[0]);
    });
    importTextarea.addEventListener('input', updateImportPreview);

    $('btn-import-confirm').addEventListener('click', async () => {
      const parsed = parseMultiArticles(importTextarea.value);
      if (!parsed.length) {
        setStatus('未识别到有效文案，请检查内容格式', 'err');
        return;
      }
      parsed.forEach((p) => {
        const m = (p.date || p.title).match(/(20\d{2}-\d{2}-\d{2})/);
        queue.push({
          id: genId(),
          title: p.title,
          date: p.date || (m ? m[1] : ''),
          content: p.content,
          status: 'pending',
        });
      });
      await saveQueue();
      renderQueue();
      importTextarea.value = '';
      updateImportPreview();
      setStatus(`成功导入 ${parsed.length} 篇文案到提交队列`, 'ok');
      switchTab('queue');
    });

    // API 设置
    document.querySelectorAll('.preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        $('api-base').value = btn.dataset.base;
        $('api-model').value = btn.dataset.model;
      });
    });

    $('btn-save-api').addEventListener('click', async () => {
      settings.apiBase = $('api-base').value.trim();
      settings.apiKey = $('api-key').value.trim();
      settings.model = $('api-model').value.trim();
      await saveSettings();
      $('api-test-msg').textContent = '配置已保存。';
      setStatus('API 配置已保存', 'ok');
    });

    $('btn-test-api').addEventListener('click', async () => {
      settings.apiBase = $('api-base').value.trim();
      settings.apiKey = $('api-key').value.trim();
      settings.model = $('api-model').value.trim();
      await saveSettings();

      if (!settings.apiKey) {
        $('api-test-msg').textContent = '请先填写 API Key';
        return;
      }
      $('api-test-msg').textContent = '正在测试连接...';
      const resp = await chrome.runtime.sendMessage({
        type: 'AI_TEST_CONNECTION',
        payload: {
          apiBase: settings.apiBase,
          apiKey: settings.apiKey,
          model: settings.model,
        },
      });
      $('api-test-msg').textContent = resp?.ok ? resp.msg : `连接失败：${resp?.error}`;
    });

    // 底部队列执行按钮
    $('btn-run-queue').addEventListener('click', runQueue);
    $('btn-pause-queue').addEventListener('click', () => {
      stopQueueFlag = true;
    });
  }

  // ==================== 启动 ====================
  async function init() {
    await loadAll();
    fillUIFromSettings();
    renderQueue();
    bindEvents();
    refreshPageStatus();
    setInterval(refreshPageStatus, 3000);
  }

  init();
})();
