(() => {
  'use strict';

  const quotes = new Map([
    ['doubao', '不懂规则？点击右上角，一句话给你讲明白。'],
    ['deepseek', '准备好白米饭了嘛？'],
    ['grok', '天天看r18，很无聊吧？'],
    ['gemini', '嗨！你终于把我点亮啦！🌠'],
    ['claude', '我们用中文聊天也没关系的~']
  ]);
  const overlay = document.createElement('div');
  overlay.className = 'milestone-overlay';
  const stage = document.createElement('div');
  stage.className = 'milestone-stage';
  stage.setAttribute('role', 'status');
  stage.setAttribute('aria-live', 'polite');
  stage.setAttribute('aria-atomic', 'true');
  overlay.append(stage);
  document.body.append(overlay);

  const pending = [];
  const seen = new Set();
  let quoteTimer;
  let starTimer;
  let stars;

  function nextQuote() {
    if (stage.firstChild || !pending.length) return;
    const { id, character } = pending.shift();
    const ribbon = document.createElement('div');
    ribbon.className = 'milestone-ribbon';
    ribbon.dataset.role = id;
    ribbon.style.setProperty('--milestone-tint', character.tint);
    const avatar = new Image();
    avatar.className = 'milestone-avatar';
    avatar.alt = character.name;
    avatar.src = character.imageUrl;
    const line = document.createElement('p');
    line.textContent = quotes.get(id);
    ribbon.append(avatar, line);
    const duration = 3700;
    ribbon.style.setProperty('--milestone-duration', duration + 'ms');
    stage.append(ribbon);
    quoteTimer = setTimeout(() => {
      ribbon.remove();
      nextQuote();
    }, duration);
  }

  function showStars() {
    if (stars) return;
    stars = document.createElement('div');
    stars.className = 'milestone-stars';
    stars.setAttribute('aria-hidden', 'true');
    // Scatter one star within each grid cell so even a narrow screen fills evenly.
    const colors = ['#fff3ac', '#f3c4ff', '#b1ffe7', '#ffcf98', '#fffdf5'];
    for (let i = 0; i < 48; i++) {
      const star = document.createElement('i');
      const column = i % 8;
      const row = Math.floor(i / 8);
      star.style.left = (column + 0.15 + ((i * 37) % 61) / 100) * 12.5 + '%';
      star.style.top = (row + 0.16 + ((i * 43) % 67) / 100) * (100 / 6) + '%';
      star.style.setProperty('--star-size', 9 + ((i * 11) % 19) + 'px');
      star.style.setProperty('--star-delay', (i * 167) % 820 + 'ms');
      star.style.setProperty('--star-color', colors[i % colors.length]);
      stars.append(star);
    }
    overlay.prepend(stars);
    starTimer = setTimeout(() => {
      stars.remove();
      stars = null;
    }, 3600);
  }

  window.GameMilestones = {
    show(id, character) {
      if (id === 'chatgpt') id = 'gpt';
      if (seen.has(id) || (id !== 'gpt' && !(quotes.has(id) && character))) return;
      seen.add(id);
      if (id === 'gpt') {
        showStars();
      } else {
        pending.push({id, character});
        nextQuote();
      }
    },
    reset() {
      clearTimeout(quoteTimer);
      clearTimeout(starTimer);
      pending.length = 0;
      seen.clear();
      stage.replaceChildren();
      if (stars) stars.remove();
      stars = null;
    }
  };
})();
