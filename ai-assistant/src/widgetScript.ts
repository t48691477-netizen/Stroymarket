export function buildEmbeddableWidgetScript(): string {
  return `(function () {
  if (typeof window === 'undefined' || window.__STROYMAG_AI_WIDGET_LOADED__) return;
  window.__STROYMAG_AI_WIDGET_LOADED__ = true;

  var scriptEl = document.currentScript;
  var inferredOrigin = '';
  try {
    if (scriptEl && scriptEl.src) {
      inferredOrigin = new URL(scriptEl.src, window.location.href).origin;
    } else {
      inferredOrigin = window.location.origin;
    }
  } catch (e) {
    inferredOrigin = window.location.origin;
  }

  var apiBase = (scriptEl && scriptEl.getAttribute('data-api-base')) || inferredOrigin;
  apiBase = String(apiBase).replace(/\\/+$/, '');
  var widgetTitle = (scriptEl && scriptEl.getAttribute('data-title')) || 'ИИ-консультант СтройМаг 41КМ';
  var phoneDisplay = (scriptEl && scriptEl.getAttribute('data-phone')) || '+7(916)366-94-42';
  var storageKey = 'sm41_ai_chat_v1';

  var host = document.createElement('div');
  host.id = 'stroymag41-ai-widget-host';
  host.style.position = 'fixed';
  host.style.zIndex = '2147483000';
  host.style.bottom = '20px';
  host.style.right = '20px';
  document.body.appendChild(host);

  var shadow = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;

  var style = document.createElement('style');
  style.textContent = [
    ':host { all: initial; font-family: "Manrope", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }',
    '* { box-sizing: border-box; margin: 0; padding: 0; }',
    '.sm-btn { display: inline-flex; align-items: center; gap: 10px; padding: 13px 18px; border-radius: 999px; border: 1px solid rgba(255,255,255,0.14); background: #14181f; color: #ffffff; font-family: inherit; font-size: 14px; font-weight: 700; cursor: pointer; box-shadow: 0 14px 34px rgba(20,24,31,0.34); transition: transform .2s ease, background .2s ease; }',
    '.sm-btn:hover { transform: translateY(-2px); background: #1d232d; }',
    '.sm-dot { width: 10px; height: 10px; border-radius: 50%; background: #e8890c; box-shadow: 0 0 0 4px rgba(232,137,12,0.25); flex-shrink: 0; }',
    '.sm-panel { position: fixed; bottom: 82px; right: 20px; width: 390px; max-width: calc(100vw - 24px); height: 570px; max-height: calc(100vh - 110px); background: #ffffff; border: 1px solid #e2e5ec; border-radius: 18px; box-shadow: 0 24px 60px rgba(20,24,31,0.28); display: none; flex-direction: column; overflow: hidden; color: #14181f; }',
    '.sm-panel.open { display: flex; }',
    '.sm-head { background: #14181f; color: #ffffff; padding: 14px 16px; display: flex; align-items: center; justify-content: space-between; gap: 10px; border-bottom: 2px solid #e8890c; }',
    '.sm-head-title { font-size: 14px; font-weight: 800; line-height: 1.25; }',
    '.sm-head-sub { font-size: 11px; color: #b9c2cd; margin-top: 2px; }',
    '.sm-close { width: 32px; height: 32px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.16); background: transparent; color: #ffffff; font-size: 18px; line-height: 1; cursor: pointer; display: flex; align-items: center; justify-content: center; }',
    '.sm-close:hover { background: rgba(255,255,255,0.12); }',
    '.sm-body { flex: 1; overflow-y: auto; padding: 14px; background: #f6f7f9; display: flex; flex-direction: column; gap: 10px; }',
    '.sm-msg { max-width: 88%; padding: 10px 13px; border-radius: 14px; font-size: 13.5px; line-height: 1.48; white-space: pre-wrap; word-break: break-word; }',
    '.sm-msg.user { align-self: flex-end; background: #14181f; color: #ffffff; border-bottom-right-radius: 4px; }',
    '.sm-msg.bot { align-self: flex-start; background: #ffffff; color: #14181f; border: 1px solid #e5e7eb; border-bottom-left-radius: 4px; }',
    '.sm-msg.err { align-self: flex-start; background: #fef2f2; color: #991b1b; border: 1px solid #fecaca; font-size: 12.5px; }',
    '.sm-cards { display: flex; flex-direction: column; gap: 6px; margin-top: 4px; }',
    '.sm-card { background: #fdf3e3; border: 1px solid #f4cc8c; border-radius: 10px; padding: 8px 10px; font-size: 12px; }',
    '.sm-card-name { font-weight: 700; color: #14181f; line-height: 1.3; }',
    '.sm-card-meta { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-top: 4px; color: #4b5563; font-size: 11.5px; }',
    '.sm-card-price { font-weight: 800; color: #c96f00; }',
    '.sm-prompts { display: flex; gap: 6px; overflow-x: auto; padding: 8px 12px 0; background: #ffffff; border-top: 1px solid #eceef2; }',
    '.sm-chip { flex-shrink: 0; padding: 5px 10px; border-radius: 999px; border: 1px solid #d1d5db; background: #f9fafb; color: #14181f; font-family: inherit; font-size: 11.5px; font-weight: 600; cursor: pointer; }',
    '.sm-chip:hover { border-color: #e8890c; background: #fdf3e3; }',
    '.sm-form { display: flex; gap: 8px; padding: 10px 12px 12px; background: #ffffff; }',
    '.sm-input { flex: 1; min-height: 40px; padding: 8px 12px; border-radius: 10px; border: 1px solid #d1d5db; font-family: inherit; font-size: 13.5px; color: #14181f; background: #f9fafb; outline: none; }',
    '.sm-input:focus { border-color: #e8890c; background: #ffffff; }',
    '.sm-send { min-height: 40px; padding: 0 14px; border-radius: 10px; border: none; background: #e8890c; color: #ffffff; font-family: inherit; font-size: 13px; font-weight: 700; cursor: pointer; }',
    '.sm-send:disabled { opacity: 0.55; cursor: default; }',
    '.sm-foot { padding: 6px 12px 10px; background: #ffffff; font-size: 11px; color: #6b7280; display: flex; justify-content: space-between; gap: 8px; }',
    '.sm-foot a { color: #c96f00; font-weight: 700; text-decoration: none; }',
    '@media (max-width: 520px) { .sm-panel { right: 12px; left: 12px; bottom: 76px; width: auto; max-width: none; height: 74vh; } }'
  ].join('\\n');
  shadow.appendChild(style);

  var panel = document.createElement('div');
  panel.className = 'sm-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', widgetTitle);

  var head = document.createElement('div');
  head.className = 'sm-head';
  var headInfo = document.createElement('div');
  var hTitle = document.createElement('div');
  hTitle.className = 'sm-head-title';
  hTitle.textContent = widgetTitle;
  var hSub = document.createElement('div');
  hSub.className = 'sm-head-sub';
  hSub.textContent = 'Подбор товаров и расчёт расхода по прайсу';
  headInfo.appendChild(hTitle);
  headInfo.appendChild(hSub);

  var closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'sm-close';
  closeBtn.setAttribute('aria-label', 'Закрыть чат');
  closeBtn.textContent = '×';
  head.appendChild(headInfo);
  head.appendChild(closeBtn);
  panel.appendChild(head);

  var body = document.createElement('div');
  body.className = 'sm-body';
  panel.appendChild(body);

  var promptsRow = document.createElement('div');
  promptsRow.className = 'sm-prompts';
  var quickPrompts = [
    'Клей для керамогранита на 25 м²',
    'Пеноплэкс 50 мм цена и наличие',
    'Шумоизоляция стен SoundGuard',
  ];
  quickPrompts.forEach(function (q) {
    var chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'sm-chip';
    chip.textContent = q;
    chip.addEventListener('click', function () {
      sendUserMessage(q);
    });
    promptsRow.appendChild(chip);
  });
  panel.appendChild(promptsRow);

  var form = document.createElement('form');
  form.className = 'sm-form';
  var input = document.createElement('input');
  input.type = 'text';
  input.className = 'sm-input';
  input.placeholder = 'Спросите про товар, цену или расход...';
  input.maxLength = 900;
  var sendBtn = document.createElement('button');
  sendBtn.type = 'submit';
  sendBtn.className = 'sm-send';
  sendBtn.textContent = 'Спросить';
  form.appendChild(input);
  form.appendChild(sendBtn);
  panel.appendChild(form);

  var foot = document.createElement('div');
  foot.className = 'sm-foot';
  var footLeft = document.createElement('span');
  footLeft.textContent = 'СтройМаг 41КМ · МКАД 41 км';
  var telLink = document.createElement('a');
  telLink.href = 'tel:' + phoneDisplay.replace(/[^+\\d]/g, '');
  telLink.textContent = phoneDisplay;
  foot.appendChild(footLeft);
  foot.appendChild(telLink);
  panel.appendChild(foot);

  var toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.className = 'sm-btn';
  var dot = document.createElement('span');
  dot.className = 'sm-dot';
  var btnLabel = document.createElement('span');
  btnLabel.textContent = 'ИИ-консультант';
  toggleBtn.appendChild(dot);
  toggleBtn.appendChild(btnLabel);

  shadow.appendChild(panel);
  shadow.appendChild(toggleBtn);

  var history = [];
  try {
    var saved = sessionStorage.getItem(storageKey);
    if (saved) {
      var parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) history = parsed.slice(-10);
    }
  } catch (e) {}

  function saveHistory() {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(history.slice(-10)));
    } catch (e) {}
  }

  function appendMessage(role, text, products, isError) {
    var bubble = document.createElement('div');
    bubble.className = 'sm-msg ' + (isError ? 'err' : role === 'user' ? 'user' : 'bot');
    bubble.textContent = text;
    body.appendChild(bubble);

    if (Array.isArray(products) && products.length > 0) {
      var cardsWrap = document.createElement('div');
      cardsWrap.className = 'sm-cards';
      products.forEach(function (item) {
        var card = document.createElement('div');
        card.className = 'sm-card';
        var titleEl = document.createElement('div');
        titleEl.className = 'sm-card-name';
        titleEl.textContent = item.name;
        var metaEl = document.createElement('div');
        metaEl.className = 'sm-card-meta';
        var codeEl = document.createElement('span');
        codeEl.textContent = 'Код: ' + item.code + ' · ' + item.status;
        var priceEl = document.createElement('span');
        priceEl.className = 'sm-card-price';
        priceEl.textContent = Number(item.price).toLocaleString('ru-RU') + ' ₽';
        metaEl.appendChild(codeEl);
        metaEl.appendChild(priceEl);
        card.appendChild(titleEl);
        card.appendChild(metaEl);
        cardsWrap.appendChild(card);
      });
      body.appendChild(cardsWrap);
    }

    body.scrollTop = body.scrollHeight;
  }

  if (history.length === 0) {
    appendMessage(
      'assistant',
      'Здравствуйте! Я ИИ-консультант СтройМаг 41КМ. Подберу материалы по прайсу (4 486 позиций), подскажу наличие и посчитаю расход на вашу площадь.',
      []
    );
  } else {
    history.forEach(function (item) {
      appendMessage(item.role, item.content, []);
    });
  }

  var busy = false;
  function sendUserMessage(rawText) {
    var text = String(rawText || '').trim();
    if (!text || busy) return;
    busy = true;
    sendBtn.disabled = true;
    input.value = '';

    appendMessage('user', text, []);
    var prevHistory = history.slice(-10);
    history.push({ role: 'user', content: text });
    saveHistory();

    var loadingBubble = document.createElement('div');
    loadingBubble.className = 'sm-msg bot';
    loadingBubble.textContent = 'Подбираю ответ по каталогу...';
    body.appendChild(loadingBubble);
    body.scrollTop = body.scrollHeight;

    fetch(apiBase + '/api/assistant/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: text,
        history: prevHistory
      })
    })
      .then(function (res) {
        return res.json().then(function (data) {
          return { ok: res.ok, data: data };
        });
      })
      .then(function (result) {
        if (loadingBubble.parentNode) loadingBubble.parentNode.removeChild(loadingBubble);
        if (!result.ok || !result.data || !result.data.reply) {
          var errMsg = (result.data && result.data.error) || 'Не удалось получить ответ консультанта.';
          appendMessage('assistant', errMsg, [], true);
          return;
        }
        history.push({ role: 'assistant', content: result.data.reply });
        saveHistory();
        appendMessage('assistant', result.data.reply, result.data.products || [], false);
      })
      .catch(function () {
        if (loadingBubble.parentNode) loadingBubble.parentNode.removeChild(loadingBubble);
        appendMessage('assistant', 'Ошибка соединения с сервером ассистента.', [], true);
      })
      .finally(function () {
        busy = false;
        sendBtn.disabled = false;
      });
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    sendUserMessage(input.value);
  });

  function setOpen(nextOpen) {
    if (nextOpen) {
      panel.classList.add('open');
      setTimeout(function () {
        input.focus();
      }, 60);
    } else {
      panel.classList.remove('open');
    }
  }

  toggleBtn.addEventListener('click', function () {
    setOpen(!panel.classList.contains('open'));
  });
  closeBtn.addEventListener('click', function () {
    setOpen(false);
  });

  window.StroymagAssistant = {
    open: function () { setOpen(true); },
    close: function () { setOpen(false); },
    ask: function (q) { setOpen(true); sendUserMessage(q); }
  };
})();
`;
}
