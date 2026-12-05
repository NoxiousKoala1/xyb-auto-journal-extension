(() => {
  'use strict';

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function parsePageInfo() {
    const hash = location.hash || '';
    const qIdx = hash.indexOf('?');
    const params = new URLSearchParams(qIdx >= 0 ? hash.slice(qIdx + 1) : '');
    return {
      url: location.href,
      isEditJournal: hash.includes('/editJournal'),
      traineeId: params.get('traineeId') || '',
      type: params.get('type') || '',
    };
  }

  function syncTraineeIdToStorage() {
    const info = parsePageInfo();
    if (info.traineeId) {
      chrome.storage.local.set({ xyb_last_trainee_id: info.traineeId }).catch(() => {});
    }
  }

  syncTraineeIdToStorage();
  window.addEventListener('hashchange', syncTraineeIdToStorage);

  // ==================== DOM 定位 ====================
  function findTitleInput() {
    const specific = document.querySelector('.journal-title-input input.el-input__inner');
    if (specific && specific.offsetParent !== null) return specific;
    const list = [...document.querySelectorAll('input.el-input__inner')];
    return (
      list.find((el) => (el.placeholder || '').includes('标题') && el.offsetParent !== null) ||
      list.find((el) => (el.placeholder || '').includes('标题')) ||
      null
    );
  }

  function findEditorEl() {
    const list = [...document.querySelectorAll('[contenteditable="true"]')];
    return list.find((el) => el.offsetParent !== null) || list[0] || null;
  }

  function findActionButton(actionMode) {
    if (actionMode === 'draft') {
      const b = document.querySelector('button.journal-draft-button');
      if (b) return b;
    } else if (actionMode === 'submit') {
      const b = document.querySelector('button.journal-submit-button');
      if (b) return b;
    }
    const targetText = actionMode === 'draft' ? '保存草稿箱' : '提交';
    const journalBtns = [...document.querySelectorAll('button.journal-action-button')];
    return (
      journalBtns.find((b) => (b.innerText || '').trim() === targetText) ||
      [...document.querySelectorAll('button.el-button')].find(
        (b) => (b.innerText || '').trim() === targetText && b.offsetParent !== null
      ) ||
      null
    );
  }

  async function waitForEditForm(timeoutMs = 15000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const titleInput = findTitleInput();
      const editorEl = findEditorEl();
      const submitBtn = findActionButton('submit');
      if (titleInput && editorEl && submitBtn) {
        return { titleInput, editorEl, submitBtn };
      }
      await sleep(300);
    }
    return null;
  }

  // ==================== 1. 填入标题 ====================
  function fillTitleInput(inputEl, title) {
    const clean = (title || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 40);
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    inputEl.focus();
    setter.call(inputEl, clean);
    inputEl.dispatchEvent(new Event('input', { bubbles: true }));
    inputEl.dispatchEvent(new Event('change', { bubbles: true }));
    inputEl.dispatchEvent(new Event('blur', { bubbles: true }));
    return inputEl.value === clean;
  }

  // ==================== 2. 选择关联周期（日历弹窗） ====================
  function extractTargetDate(dateStr, title) {
    const src = `${dateStr || ''} ${title || ''}`;
    const m = src.match(/(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (!m) return null;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    return {
      year: y,
      month: mo,
      day: d,
      iso: `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
    };
  }

  function findPeriodRow() {
    const lis = [...document.querySelectorAll('li')];
    return (
      lis.find((li) => {
        const name = (li.querySelector('.field_name')?.innerText || '').replace(/\s+/g, '');
        return name.includes('关联周期') && li.offsetParent !== null;
      }) || null
    );
  }

  function findCalendarPopup(periodRow) {
    // 优先在关联周期 li 内部找包含“确定”按钮的可见弹窗，其次全局找
    const scopes = [periodRow, document.body].filter(Boolean);
    for (const scope of scopes) {
      const confirmBtns = [...scope.querySelectorAll('button, span, div')].filter((el) => {
        if (el.offsetParent === null) return false;
        const txt = (el.innerText || '').trim();
        return txt === '确定' && el.children.length === 0;
      });
      for (const btn of confirmBtns) {
        let p = btn.parentElement;
        while (p && p !== document.body) {
          const text = p.innerText || '';
          if (/\d{1,2}\s*月\s*20\d{2}|20\d{2}\s*年/.test(text) && text.includes('重置')) {
            return { popup: p, confirmBtn: btn };
          }
          p = p.parentElement;
        }
      }
    }
    return null;
  }

  function parsePopupYearMonth(popup) {
    const text = popup.innerText || '';
    // 匹配 "12月 2026"
    let m = text.match(/(\d{1,2})\s*月\s*(20\d{2})/);
    if (m) return { year: Number(m[2]), month: Number(m[1]) };
    // 匹配 "2026年 12月" 或 "2026-12"
    m = text.match(/(20\d{2})\s*[年-]\s*(\d{1,2})/);
    if (m) return { year: Number(m[1]), month: Number(m[2]) };
    return null;
  }

  function findMonthNavButton(popup, dir) {
    // dir: 'prev' | 'next'
    // 直接按弹窗顶部头部栏（高度前 70px）的左右几何位置定位 4 个箭头按钮：[« , < , > , »]
    const popupRect = popup.getBoundingClientRect();
    const headerBottom = popupRect.top + 70;
    const popupCenterX = popupRect.left + popupRect.width / 2;

    const allEls = [...popup.querySelectorAll('button, span, i, a, div')].filter((el) => {
      const r = el.getBoundingClientRect();
      if (r.width < 6 || r.height < 6) return false;
      if (r.width > 56 || r.height > 56) return false;
      if (r.top < popupRect.top - 2 || r.bottom > headerBottom) return false;
      const txt = (el.innerText || '').trim();
      // 排除显示 "12月 2026" 年月文字的元素
      if (/\d|月|年/.test(txt)) return false;
      // 必须有实际内容（箭头符号、子元素如 svg/i、或设置了背景/伪元素/pointer）
      const style = getComputedStyle(el);
      const hasVisual =
        txt.length > 0 ||
        el.children.length > 0 ||
        style.cursor === 'pointer' ||
        style.backgroundImage !== 'none';
      return hasVisual;
    });

    // 若存在父子嵌套且都符合小按钮尺寸，保留最外层的小按钮容器（通常是绑了 @click 的节点）
    const topButtons = allEls.filter(
      (el) => !allEls.some((other) => other !== el && other.contains(el))
    );

    const leftBtns = topButtons
      .filter((el) => el.getBoundingClientRect().left + el.getBoundingClientRect().width / 2 < popupCenterX)
      .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);

    const rightBtns = topButtons
      .filter((el) => el.getBoundingClientRect().left + el.getBoundingClientRect().width / 2 > popupCenterX)
      .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);

    // 左侧通常为 [«, <]，取最靠右的那个 (<)；右侧通常为 [>, »]，取最靠左的那个 (>)
    if (dir === 'prev' && leftBtns.length) return leftBtns[leftBtns.length - 1];
    if (dir === 'next' && rightBtns.length) return rightBtns[0];
    return null;
  }

  function clickElementReliably(el) {
    if (!el) return;
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window }));
    if (typeof el.click === 'function') {
      el.click();
    } else {
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    }
  }

  function isGrayOutDayCell(el) {
    const cls = `${el.className || ''} ${el.parentElement?.className || ''}`.toLowerCase();
    if (/prev|next|other|disabled|not-current|muted|gray/.test(cls)) return true;
    try {
      const color = getComputedStyle(el).color;
      const m = color.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/);
      if (m) {
        const r = Number(m[1]), g = Number(m[2]), b = Number(m[3]);
        // 灰色非当月日期通常亮度 > 160（例如 rgb(192,196,204)），正常文字较深
        if (r > 155 && g > 155 && b > 155 && Math.abs(r - g) < 20 && Math.abs(g - b) < 20) {
          return true;
        }
      }
    } catch {}
    return false;
  }

  async function selectPeriodDate(targetDateObj) {
    if (!targetDateObj) return { skipped: true };
    const periodRow = findPeriodRow();
    if (!periodRow) return { skipped: true };

    const inputLine = periodRow.querySelector('.input_line');
    if (!inputLine) return { skipped: true };

    const currentText = (inputLine.innerText || '').trim();
    if (currentText === targetDateObj.iso) {
      return { ok: true, msg: `关联周期已是 ${targetDateObj.iso}` };
    }

    // 打开日历弹窗
    inputLine.click();
    await sleep(400);

    const found = findCalendarPopup(periodRow);
    if (!found) {
      return { ok: false, msg: '未检测到关联周期日历弹窗' };
    }
    const { popup, confirmBtn } = found;

    // 翻月到目标年月（最多翻 24 次防死循环）
    for (let step = 0; step < 24; step++) {
      const ym = parsePopupYearMonth(popup);
      if (!ym) break;
      const diff = (targetDateObj.year - ym.year) * 12 + (targetDateObj.month - ym.month);
      if (diff === 0) break;
      const navBtn = findMonthNavButton(popup, diff < 0 ? 'prev' : 'next');
      if (!navBtn) break;
      clickElementReliably(navBtn);
      await sleep(260);
      // 若月份没变化，尝试点击其父元素（防事件绑在父节点上）
      const ymAfter = parsePopupYearMonth(popup);
      if (ymAfter && ymAfter.year === ym.year && ymAfter.month === ym.month && navBtn.parentElement) {
        clickElementReliably(navBtn.parentElement);
        await sleep(260);
      }
    }

    // 判断目标日期是否是今天（页面上今天显示为“今”）
    const now = new Date();
    const isToday =
      now.getFullYear() === targetDateObj.year &&
      now.getMonth() + 1 === targetDateObj.month &&
      now.getDate() === targetDateObj.day;

    const dayStr = String(targetDateObj.day);
    const candidates = [...popup.querySelectorAll('td, span, div, li')].filter((el) => {
      if (el.offsetParent === null || el.children.length > 0) return false;
      const txt = (el.innerText || '').trim();
      if (isToday && txt === '今') return true;
      return txt === dayStr;
    });

    // 过滤掉非当月的灰色日期
    const validCell = candidates.find((el) => !isGrayOutDayCell(el)) || candidates[0];
    if (!validCell) {
      // 关闭弹窗避免挡住后续操作
      confirmBtn.click();
      return { ok: false, msg: `未在日历中找到日期 ${targetDateObj.iso}` };
    }

    validCell.click();
    await sleep(200);
    confirmBtn.click();
    await sleep(300);

    const afterText = (inputLine.innerText || '').trim();
    return {
      ok: true,
      msg: `关联周期已设为 ${afterText || targetDateObj.iso}`,
    };
  }

  // ==================== 3. 选择阅读权限 ====================
  async function selectReadPermission(permissionText) {
    if (!permissionText || permissionText === 'keep') return { skipped: true };

    const selectRoot = document.querySelector('.journal-read-permission-select');
    if (!selectRoot || selectRoot.offsetParent === null) return { skipped: true };

    const currentText = (selectRoot.innerText || '').trim();
    if (currentText.includes(permissionText)) {
      return { ok: true, msg: `阅读权限已是「${permissionText}」` };
    }

    const trigger =
      selectRoot.querySelector('.el-select__wrapper') ||
      selectRoot.querySelector('input') ||
      selectRoot;
    trigger.click();
    await sleep(300);

    const options = [...document.querySelectorAll('li.el-select-dropdown__item')];
    const targetOpt =
      options.find(
        (li) => (li.innerText || '').trim() === permissionText && li.offsetParent !== null
      ) || options.find((li) => (li.innerText || '').trim() === permissionText);

    if (!targetOpt) {
      return { ok: false, msg: `未找到阅读权限选项「${permissionText}」` };
    }

    targetOpt.click();
    await sleep(250);
    return { ok: true, msg: `阅读权限已切换为「${permissionText}」` };
  }

  // ==================== 4. 通过主世界写入正文（触发 wangEditor v5 字数统计） ====================
  async function fillWangEditorViaMainWorld(content) {
    const resp = await chrome.runtime.sendMessage({
      type: 'MAIN_WORLD_FILL_EDITOR',
      payload: { content },
    });
    if (resp?.ok) return true;
    throw new Error(resp?.error || '主世界写入编辑器失败');
  }

  // ==================== 5. 提交与结果等待 ====================
  async function tryClickConfirmModal() {
    await sleep(600);
    const btns = [...document.querySelectorAll('.el-message-box__btns .el-button--primary')];
    const visible = btns.find((b) => b.offsetParent !== null);
    if (visible) {
      visible.click();
      await sleep(500);
    }
  }

  async function waitSubmitResult(prevHash, timeoutMs = 10000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const okToast = document.querySelector('.el-message--success');
      if (okToast && okToast.offsetParent !== null) {
        return { ok: true, msg: okToast.innerText.trim() || '提交成功' };
      }
      const errToast = document.querySelector('.el-message--error, .el-message--warning');
      if (errToast && errToast.offsetParent !== null) {
        const msg = errToast.innerText.trim();
        if (msg) return { ok: false, msg };
      }
      if (location.hash !== prevHash && !location.hash.includes('/editJournal')) {
        return { ok: true, msg: '页面已跳转，提交成功' };
      }
      await sleep(350);
    }
    return { ok: true, msg: '已触发提交（超时未检测到报错）' };
  }

  async function navigateToFreshEditPage(traineeId, journalType) {
    const targetHash = `#/editJournal?traineeId=${encodeURIComponent(traineeId)}&type=${encodeURIComponent(journalType)}`;
    if (location.hash.includes('/editJournal')) {
      location.hash = '#/workbench';
      await sleep(800);
    }
    location.hash = targetHash;
    await sleep(900);
  }

  // ==================== 消息监听 ====================
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type === 'GET_PAGE_INFO') {
      sendResponse({ ok: true, data: parsePageInfo() });
      return;
    }

    if (message?.type === 'SUBMIT_ONE_JOURNAL') {
      (async () => {
        try {
          const {
            traineeId,
            journalType,
            title,
            content,
            date,
            readPermission,
            actionMode,
            forceFreshPage,
          } = message.payload;

          const info = parsePageInfo();
          const needNav =
            forceFreshPage ||
            !info.isEditJournal ||
            info.type !== String(journalType) ||
            (traineeId && info.traineeId !== String(traineeId));

          if (needNav) {
            if (!traineeId) {
              throw new Error('缺少 traineeId，请先在校友邦点开一次「新增日志/周志/月志」');
            }
            await navigateToFreshEditPage(traineeId, journalType);
          }

          const form = await waitForEditForm(15000);
          if (!form) {
            throw new Error('等待表单加载超时，请确认当前已登录校友邦网页端');
          }

          // 1. 标题
          fillTitleInput(form.titleInput, title);
          await sleep(200);

          // 2. 关联周期（日志模式下自动按日期选择）
          const targetDate = extractTargetDate(date, title);
          if (targetDate && String(journalType) === '1') {
            await selectPeriodDate(targetDate);
            await sleep(200);
          }

          // 3. 正文（主世界写入，确保触发 wangEditor v5 字数统计与 Vue 同步）
          await fillWangEditorViaMainWorld(content);
          await sleep(300);

          // 4. 阅读权限
          if (readPermission && readPermission !== 'keep') {
            await selectReadPermission(readPermission);
            await sleep(200);
          }

          if (actionMode === 'fill_only') {
            sendResponse({ ok: true, msg: '已填入标题、周期、正文与权限（未提交）' });
            return;
          }

          const btn = findActionButton(actionMode);
          if (!btn) {
            throw new Error(`未找到「${actionMode === 'draft' ? '保存草稿箱' : '提交'}」按钮`);
          }

          const prevHash = location.hash;
          btn.click();
          await tryClickConfirmModal();
          const result = await waitSubmitResult(prevHash, 10000);
          sendResponse(result);
        } catch (err) {
          sendResponse({ ok: false, msg: err.message || String(err) });
        }
      })();
      return true;
    }
  });
})();
