// 点击扩展图标时自动打开侧边栏
chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((err) => console.error('[XYB Background] setPanelBehavior error:', err));

// 代理大模型 API 请求（在 Service Worker 中发送，无 CORS 限制）
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === 'AI_REWRITE_ONE') {
    handleAIRewrite(message.payload)
      .then((data) => sendResponse({ ok: true, data }))
      .catch((err) => sendResponse({ ok: false, error: err.message || String(err) }));
    return true; // 保持异步消息通道开启
  }

  if (message?.type === 'AI_TEST_CONNECTION') {
    handleAITest(message.payload)
      .then((msg) => sendResponse({ ok: true, msg }))
      .catch((err) => sendResponse({ ok: false, error: err.message || String(err) }));
    return true;
  }

  if (message?.type === 'MAIN_WORLD_FILL_EDITOR') {
    const tabId = sender?.tab?.id;
    if (!tabId) {
      sendResponse({ ok: false, error: '无法获取当前标签页 ID' });
      return;
    }
    fillWangEditorInMainWorld(tabId, message.payload?.content || '')
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err.message || String(err) }));
    return true;
  }
});

async function fillWangEditorInMainWorld(tabId, content) {
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    world: 'MAIN',
    args: [content],
    func: async (text) => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const clean = String(text || '').trim();
      const editorEl =
        [...document.querySelectorAll('[contenteditable="true"]')].find(
          (el) => el.offsetParent !== null
        ) || document.querySelector('[contenteditable="true"]');

      if (!editorEl) {
        return { ok: false, error: '主世界未找到富文本编辑器节点' };
      }

      // 辅助：检查 Slate 真正渲染出的文本长度（只有 Slate 接管的内容才在 data-slate-string 里）
      const getSlateTextLen = () => {
        const nodes = [...editorEl.querySelectorAll('[data-slate-string="true"]')];
        return nodes.map((n) => n.textContent || '').join('').replace(/\s+/g, '').length;
      };

      // 辅助：激活 Slate 内部 selection（Slate 必须先收到有效 selectionchange 才会响应 paste / beforeinput）
      const activateSlateSelection = async (selectAll = false) => {
        const rect = editorEl.getBoundingClientRect();
        const cx = rect.left + Math.min(40, rect.width / 2);
        const cy = rect.top + Math.min(30, rect.height / 2);
        const target =
          editorEl.querySelector('[data-slate-zero-width]') ||
          editorEl.querySelector('[data-slate-string="true"]') ||
          editorEl.querySelector('[data-slate-leaf="true"]') ||
          editorEl.querySelector('p') ||
          editorEl;

        for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
          target.dispatchEvent(
            new MouseEvent(type, {
              bubbles: true,
              cancelable: true,
              view: window,
              clientX: cx,
              clientY: cy,
            })
          );
        }
        editorEl.focus();
        await wait(60);

        const sel = window.getSelection();
        const range = document.createRange();
        if (selectAll) {
          range.selectNodeContents(editorEl);
        } else {
          // 定位到第一个文本节点内部，确保 Slate 能把 DOM Range 映射为 Slate Point
          const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT);
          const textNode = walker.nextNode();
          if (textNode) {
            range.setStart(textNode, 0);
            range.collapse(true);
          } else {
            range.selectNodeContents(target);
            range.collapse(true);
          }
        }
        sel.removeAllRanges();
        sel.addRange(range);
        document.dispatchEvent(new Event('selectionchange'));
        await wait(120);
      };

      // 1. 若编辑器内已有 Slate 内容，先全选并用 beforeinput 删除
      if (getSlateTextLen() > 0) {
        await activateSlateSelection(true);
        editorEl.dispatchEvent(
          new InputEvent('beforeinput', {
            bubbles: true,
            cancelable: true,
            inputType: 'deleteContentBackward',
          })
        );
        await wait(120);
      }

      // 2. 激活光标到空段落内
      await activateSlateSelection(false);

      // 3. 方案一：向已激活选区的 Slate 派发原生 ClipboardEvent('paste')
      try {
        const dt = new DataTransfer();
        dt.setData('text/plain', clean);
        const pasteEvt = new ClipboardEvent('paste', {
          bubbles: true,
          cancelable: true,
          clipboardData: dt,
        });
        editorEl.dispatchEvent(pasteEvt);
      } catch (e) {
        console.warn('[XYB MAIN] paste 异常:', e);
      }
      await wait(300);

      // 4. 方案二：若 Slate 仍未写入，使用 Slate 原生监听的 beforeinput('insertText') 逐段输入
      if (getSlateTextLen() < Math.min(8, clean.replace(/\s+/g, '').length)) {
        await activateSlateSelection(false);
        const lines = clean.split(/\n+/).filter((l) => l.trim());
        for (let i = 0; i < lines.length; i++) {
          editorEl.dispatchEvent(
            new InputEvent('beforeinput', {
              bubbles: true,
              cancelable: true,
              inputType: 'insertText',
              data: lines[i],
            })
          );
          await wait(50);
          if (i < lines.length - 1) {
            editorEl.dispatchEvent(
              new InputEvent('beforeinput', {
                bubbles: true,
                cancelable: true,
                inputType: 'insertParagraph',
              })
            );
            await wait(50);
          }
        }
        await wait(250);
      }

      // 5. 方案三：若仍未写入，使用 insertFromPaste 类型的 InputEvent
      if (getSlateTextLen() < Math.min(8, clean.replace(/\s+/g, '').length)) {
        await activateSlateSelection(false);
        const dt = new DataTransfer();
        dt.setData('text/plain', clean);
        editorEl.dispatchEvent(
          new InputEvent('beforeinput', {
            bubbles: true,
            cancelable: true,
            inputType: 'insertFromPaste',
            dataTransfer: dt,
          })
        );
        await wait(300);
      }

      const finalLen = getSlateTextLen();
      return {
        ok: finalLen >= Math.min(8, clean.replace(/\s+/g, '').length),
        length: finalLen,
        error:
          finalLen < Math.min(8, clean.replace(/\s+/g, '').length)
            ? `编辑器内部状态未同步（Slate字数=${finalLen}）`
            : '',
      };
    },
  });

  const first = results?.[0]?.result;
  return first || { ok: false, error: '主世界执行未返回结果' };
}

async function handleAITest({ apiBase, apiKey, model }) {
  const endpoint = `${apiBase.replace(/\/+$/, '')}/chat/completions`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey.trim()}`,
    },
    body: JSON.stringify({
      model: model.trim() || 'deepseek-chat',
      messages: [{ role: 'user', content: '回复OK两个字即可' }],
      max_tokens: 16,
    }),
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`HTTP ${res.status}: ${txt.slice(0, 180)}`);
  }
  const json = await res.json();
  const reply = json?.choices?.[0]?.message?.content?.trim() || 'OK';
  return `连接成功，模型响应：${reply}`;
}

async function handleAIRewrite({
  apiBase,
  apiKey,
  model,
  template,
  typeName,
  unitName,
  seqNum,
  totalCount,
  roleInfo,
  extraRule,
  prevTitles = [],
}) {
  const endpoint = `${apiBase.replace(/\/+$/, '')}/chat/completions`;

  const systemPrompt = [
    '你是一名正在企业实习的大学生，需要根据用户提供的参考模板，改写出一篇全新、自然、真实且不雷同的实习记录。',
    '要求：',
    '1. 保留模板的整体风格、语气和大致结构，但必须替换具体工作事件、细节、遇到的问题与反思收获，避免查重雷同。',
    '2. 正文不要使用任何 Markdown 格式符号（不要出现 **、#、-、``` 等）。',
    '3. 必须严格输出纯 JSON 对象：{"title": "标题(1-35字)", "content": "正文内容"}，不要输出代码块标记或额外解释。',
  ].join('\n');

  const userPrompt = [
    `【目标类型】实习${typeName}（第 ${seqNum} ${unitName}，共需生成 ${totalCount} 篇，请确保本篇与其他篇内容侧重点不同）`,
    roleInfo ? `【实习岗位/背景】${roleInfo}` : '',
    extraRule ? `【额外要求】${extraRule}` : '',
    prevTitles.length
      ? `【已生成过的标题（请勿重复相似主题）】${prevTitles.slice(-8).join('、')}`
      : '',
    '【参考模板】',
    template,
  ]
    .filter(Boolean)
    .join('\n');

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey.trim()}`,
    },
    body: JSON.stringify({
      model: model.trim() || 'deepseek-chat',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      temperature: 0.9,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`API HTTP ${res.status}: ${errText.slice(0, 200)}`);
  }

  const data = await res.json();
  let raw = (data?.choices?.[0]?.message?.content || '').trim();
  if (!raw) throw new Error('模型返回内容为空');

  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) raw = fenced[1].trim();

  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    const objMatch = raw.match(/\{[\s\S]*\}/);
    if (objMatch) {
      try {
        parsed = JSON.parse(objMatch[0]);
      } catch {
        parsed = null;
      }
    }
  }

  if (parsed && parsed.content) {
    return {
      title: String(parsed.title || `第${seqNum}${unitName}实习${typeName}`)
        .replace(/[\r\n]+/g, ' ')
        .trim()
        .slice(0, 40),
      content: String(parsed.content).trim(),
    };
  }

  return {
    title: `第${seqNum}${unitName}实习${typeName}`,
    content: raw,
  };
}
