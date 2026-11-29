(() => {
  'use strict';

  if (location.hostname.endsWith('.deed.page')) document.documentElement.classList.add('deed-hosted');

  const characters = [
    ['doubao', '豆包', '#ffe4c8', '#a97858'],
    ['glm', 'GLM', '#ccedeb', '#729d9b'],
    ['kimi', 'Kimi', '#d6e5ff', '#788da9'],
    ['qwen', 'Qwen', '#dcd4fb', '#8c7cab'],
    ['deepseek', 'DeepSeek', '#cfe7ff', '#7397ba'],
    ['grok', 'Grok', '#e0e1ef', '#89869c'],
    ['gemini', 'Gemini', '#e4d9ff', '#9474b6'],
    ['claude', 'Claude', '#ffdcc8', '#ae826b'],
    ['gpt', 'ChatGPT', '#d3f1df', '#7da28e']
  ].map(([id, name, tint, rim]) => ({id, name, tint, rim, imageUrl: 'assets/avatars/' + id + '.webp?v=classic-1'}));
  const finalLevel = characters.length - 1;

  const $ = (id) => document.getElementById(id);
  const board = $('board');
  const panel = $('dialog');
  const startScreen = $('start-screen');
  const startButton = $('start');
  const storage = {
    get(key) { try { return localStorage.getItem('pixel-arcade.' + key); } catch { return null; } },
    set(key, value) { try { localStorage.setItem('pixel-arcade.' + key, String(value)); } catch {} }
  };
  const discovered = new Set(characters
    .filter(c => storage.get('discovered.' + c.id) === '1')
    .map(c => c.id));
  let best = Math.max(0, Number.parseInt(storage.get('best'), 10) || 0);
  let soundOn = storage.get('sound') !== 'off';
  let audio;
  let started = false;
  let aim = 250;
  let lastFrame = 0;
  let keyboardDirection = 0;
  let heldPointer = null;
  let regainPlay = false;
  let messageTimer;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const engine = new MergeEngine({onEvent: onGameEvent});
  const renderer = new ArcadeRenderer(board, engine, characters);
  const points = value => String(value).padStart(6, '0');
  const levelTag = i => 'LV.' + String(i + 1).padStart(2, '0');
  // Keep the small previews legible while retaining the board's size progression.
  function setPortraitSize(element, level) {
    const radii = engine.radii;
    const progress = (radii[level] - radii[0]) / (radii[radii.length - 1] - radii[0]);
    element.style.setProperty('--size-progress', progress);
  }

  function portrait(level) {
    const c = characters[level];
    const wrapper = document.createElement('span');
    wrapper.className = 'portrait';
    wrapper.dataset.character = c.id;
    wrapper.classList.toggle('undiscovered', !discovered.has(c.id));
    wrapper.style.setProperty('--tint', c.tint);
    wrapper.style.setProperty('--rim', c.rim);
    setPortraitSize(wrapper, level);
    const image = new Image();
    image.alt = '';
    image.src = c.imageUrl;
    wrapper.append(image);
    return wrapper;
  }

  function updateCollection() {
    for (const el of document.querySelectorAll('.portrait[data-character]')) {
      el.classList.toggle('undiscovered', !discovered.has(el.dataset.character));
    }
    characters.forEach((c, i) => {
      const tile = $('roster').children[i];
      const status = discovered.has(c.id) ? '已点亮' : '未点亮';
      tile.setAttribute('aria-label', levelTag(i) + ' ' + c.name + '，' + status + '，查看合成配方');
    });
    const count = $('roster-count');
    count.textContent = discovered.size + '/' + characters.length;
    count.title = '图鉴已点亮 ' + count.textContent;
    count.setAttribute('aria-label', count.title);
  }

  function discover(level) {
    const id = characters[level].id;
    if (discovered.has(id)) return;
    discovered.add(id);
    storage.set('discovered.' + id, '1');
    updateCollection();
  }

  function updateInfo() {
    $('score').textContent = points(engine.score);
    $('best').textContent = points(best);
    const next = characters[engine.next];
    $('next-name').textContent = next.name;
    $('next-level').textContent = levelTag(engine.next);
    $('next-img').src = next.imageUrl;
    $('next-portrait').style.setProperty('--tint', next.tint);
    $('next-portrait').style.setProperty('--rim', next.rim);
    setPortraitSize($('next-portrait'), engine.next);
  }

  function updateOverlay() {
    const paused = engine.state === 'paused';
    startScreen.hidden = started && (engine.state === 'playing' || panel.open);
    startScreen.querySelector('.start-word').textContent = !started ? 'AI MERGE!' : paused ? 'PAUSED' : 'GAME OVER';
    const label = !started ? '开始游戏' : paused ? '继续游戏' : '再来一局';
    startButton.lastChild.textContent = label;
    $('pause-label').textContent = paused ? '继续' : '暂停';
    $('pause').setAttribute('aria-label', paused ? '继续游戏' : '暂停游戏');
    $('pause').title = paused ? '继续游戏 (P)' : '暂停游戏 (P)';
  }

  function updateSound() {
    $('sound-icon').setAttribute('href', soundOn ? '#i-sound' : '#i-muted');
    $('sound-label').textContent = soundOn ? '音效开' : '音效关';
    $('sound-toggle').setAttribute('aria-pressed', String(soundOn));
  }
  function primeAudio() {
    if (!soundOn) return;
    try {
      if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume().catch(() => {});
    } catch {}
  }
  function tones(notes) {
    if (!audio || !soundOn || audio.state !== 'running') return;
    notes.forEach(([frequency, delay, duration, loudness = 0.045]) => {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      const t = audio.currentTime + delay;
      osc.type = 'triangle';
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(loudness, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
      osc.connect(gain).connect(audio.destination);
      osc.start(t);
      osc.stop(t + duration + 0.01);
      osc.onended = () => { osc.disconnect(); gain.disconnect(); };
    });
  }

  function announce(text) { $('announcement').textContent = text; }
  function clearMessage() { clearTimeout(messageTimer); $('board-message').textContent = ''; }
  function message(text) {
    clearMessage();
    $('board-message').textContent = text;
    messageTimer = setTimeout(clearMessage, 1700);
  }
  function focusBoard() { board.focus({preventScroll:true}); }
  function startRound() {
    GameMilestones.reset();
    if (started) engine.reset();
    started = true;
    renderer.reset();
    aim = engine.width / 2;
    clearMessage();
    updateOverlay();
    primeAudio();
    tones([[392,0,.12],[523.25,.09,.16]]);
    focusBoard();
    announce('游戏开始，前两颗都是豆包。');
  }
  function startOrResume() {
    if (!started || engine.state === 'over') startRound();
    else if (engine.state === 'paused') { engine.setPaused(false); focusBoard(); }
  }
  function pauseOrResume() {
    if (!started || engine.state === 'over' || panel.open) return;
    keyboardDirection = 0;
    engine.setPaused(engine.state === 'playing');
    if (engine.state === 'paused') startButton.focus({preventScroll:true});
    else focusBoard();
  }
  function clampAim(value) {
    const radius = engine.radii[engine.current];
    return Math.max(radius, Math.min(engine.width - radius, value));
  }
  function drop() {
    if (panel.open || engine.state === 'paused' || engine.state === 'over') return;
    if (!started) startRound();
    primeAudio();
    engine.drop(aim);
    focusBoard();
  }
  function onGameEvent(evt) {
    if (evt.type === 'drop' || evt.type === 'merge') discover(evt.level);
    if (evt.type === 'merge') {
      renderer.addMerge(evt);
      const character = characters[evt.level];
      GameMilestones.show(character.id, character);
      if (evt.score > best) { best = evt.score; storage.set('best', best); }
      const note = 320 + evt.level * 48;
      tones([[note,0,.11],[note*1.5,.07,.17]]);
      announce('合成 ' + character.name + '，获得 ' + evt.points + ' 分。');
    } else if (evt.type === 'drop') {
      if (evt.level === 0) GameMilestones.show('doubao', characters[0]);
      tones([[180,0,.09,.035]]);
      aim = clampAim(aim);
    } else if (evt.type === 'over') {
      keyboardDirection = 0;
      tones([[370,0,.13],[294,.12,.14],[220,.23,.28]]);
      openDialog('本局结束', '<p class="character-info">本局得分<strong class="result-score">' + points(evt.score) + '</strong>最高阶角色为 ' + characters[evt.highestLevel].name + '。</p>', [
        {label:'再来一局', action:startRound, primary:true}
      ]);
    }
    updateInfo();
    if (['pause','resume','over','reset'].includes(evt.type)) updateOverlay();
  }

  function openDialog(title, content, actions = [{label:'知道了',primary:true}]) {
    if (panel.open) return;
    keyboardDirection = 0;
    regainPlay = started && engine.state === 'playing';
    if (regainPlay) engine.setPaused(true);
    $('dialog-title').textContent = title;
    const body = $('dialog-body');
    if (typeof content === 'string') body.innerHTML = content;
    else body.replaceChildren(content);
    const buttons = actions.map(item => {
      const button = document.createElement('button');
      button.className = item.primary ? 'primary' : 'secondary';
      button.textContent = item.label;
      button.onclick = () => { closeDialog(); item.action?.(); };
      return button;
    });
    $('dialog-actions').replaceChildren(...buttons);
    panel.showModal();
    updateOverlay();
    (buttons.find(b => b.className === 'primary') || $('dialog-close')).focus({preventScroll:true});
  }
  function closeDialog() {
    if (!panel.open) return;
    panel.close();
    if (regainPlay && !document.hidden) engine.setPaused(false);
    regainPlay = false;
    updateOverlay();
    if (started && engine.state === 'playing') focusBoard();
  }
  function showCharacter(index) {
    const c = characters[index];
    const detail = document.createElement('div');
    detail.className = 'character-info';
    const row = document.createElement('div');
    row.className = 'recipe';
    if (index > 0) {
      for (const symbol of ['+', '→']) {
        const sign = document.createElement('span');
        sign.className = 'symbol';
        sign.textContent = symbol;
        row.append(portrait(index - 1), sign);
      }
    }
    row.append(portrait(index));
    const p = document.createElement('p');
    const level = document.createElement('span');
    level.className = 'lv';
    level.textContent = levelTag(index);
    const description = index ? '两位 ' + characters[index - 1].name + ' 相碰，合成 ' + c.name + '。' : '每局前两颗都是豆包，相碰就会合成 ' + characters[1].name + '。';
    p.append(level,description);
    detail.append(row,p);
    if (c.id === 'qwen') {
      const unlock = document.createElement('p');
      unlock.textContent = '本局首次合出 Qwen 后，新抽取的角色有 10% 概率是 Qwen。';
      detail.append(unlock);
    }
    if (index === finalLevel) {
      const line = document.createElement('p');
      line.textContent = '这是图鉴的最后一阶，合成后可以继续游戏。';
      detail.append(line);
    }
    openDialog(c.name, detail, [{label:'返回游戏',primary:true}]);
  }
  characters.forEach((c, i) => {
    const tile = document.createElement('button');
    tile.className = 'roster-item';
    const name = document.createElement('strong');
    name.textContent = c.name;
    tile.append(portrait(i),name);
    tile.onclick = () => showCharacter(i);
    $('roster').append(tile);
  });
  updateCollection();
  $('help-toggle').onclick = () => openDialog('玩法说明',
    '<p>瞄准后松手投放，两位相同的 AI 娘相碰就会合成下一阶，堆过警戒线 1.5 秒就结束。</p>');
  $('credits').onclick = () => openDialog('角色美术与许可',
    '<p>GLM 至 ChatGPT 的八张 Q 版插画由 <strong>ApprenTice</strong> 参考 <strong>ZipZipPipe</strong> 的角色设计，以 AI 辅助创作。DeepSeek 的鲸鱼娘原型由<strong>上善无形</strong>创作，女仆造型由 ZipZipPipe 设计。画作收录于 HABAI182 整理的 <a href="https://github.com/HABAI182/ai-girls-atlas" target="_blank" rel="noopener">AI Girls Atlas</a>。</p>' +
    '<p>本作将八张插画裁切为头像、缩放至 320 像素、添加圆形蒙版并转为 WebP。头像按 <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/deed.zh-hans" target="_blank" rel="noopener">CC BY-NC-SA 4.0</a> 提供，可署名后非商业分享，改编头像也须以同一协议发布。<a href="https://github.com/Apprentice-Geo/AI-Fanworks/blob/ee1f5176710f3bcfd60ee5cb0af00f77ed96748e/ApprenTice/AI-Girls-and-Chibis/README.md" target="_blank" rel="noopener">插画作者声明</a></p>' +
    '<p><a href="assets/avatars/NOTICE.txt?v=classic-1" target="_blank" rel="noopener">逐张原图、署名与使用说明</a> · <a href="assets/fonts/OFL.txt" target="_blank" rel="noopener">像素字体许可</a></p>');
  $('sound-toggle').onclick = () => {
    soundOn = !soundOn;
    storage.set('sound', soundOn ? 'on' : 'off');
    primeAudio();
    updateSound();
    tones([[523.25,0,.1]]);
  };
  $('dialog-close').onclick = closeDialog;
  panel.addEventListener('cancel', e => { e.preventDefault(); closeDialog(); });
  panel.addEventListener('click', e => { if (e.target === panel) closeDialog(); });
  $('restart').onclick = () => {
    if (!started || engine.state === 'over' || !engine.bodies.length) { startRound(); return; }
    openDialog('重新开始？', '<p>本局棋盘和得分将清空，历史最高分会保留。</p>',
      [{label:'返回'},{label:'重新开始',action:startRound,primary:true}]);
  };
  $('pause').onclick = () => { if (!started) { message('点击开始游戏后即可暂停'); return; } pauseOrResume(); };
  startButton.onclick = startOrResume;
  $('drop').onclick = drop;
  function stepAim(by) {
    if (panel.open || (started && engine.state !== 'playing')) return;
    aim = clampAim(aim + by);
  }
  for (const [id, direction] of [['aim-left',-1],['aim-right',1]]) {
    const button = $(id);
    button.onpointerdown = e => {
      if (!e.isPrimary || e.button !== 0) return;
      button.setPointerCapture(e.pointerId);
      stepAim(direction * 16);
      keyboardDirection = direction;
    };
    button.onlostpointercapture = () => { keyboardDirection = 0; };
    button.onclick = e => { if (!e.detail) stepAim(direction * 16); };
  }
  function aimWithPointer(e) {
    const rect = board.getBoundingClientRect();
    aim = clampAim((e.clientX - rect.left) * engine.width / rect.width);
  }
  // The board owns a drag through release. Keep embedded browsers from treating
  // it as a page fling and consuming the next tap on a game control.
  board.addEventListener('touchstart', e => e.preventDefault(), {passive:false});
  board.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0 || panel.open || engine.state !== 'playing') return;
    e.preventDefault();
    heldPointer = e.pointerId;
    board.setPointerCapture(e.pointerId);
    if (!started) startRound();
    focusBoard();
    aimWithPointer(e);
  };
  board.onpointermove = e => {
    if (engine.state === 'playing' && !panel.open && (heldPointer === e.pointerId || e.pointerType === 'mouse')) aimWithPointer(e);
  };
  board.onpointerup = e => {
    if (heldPointer !== e.pointerId) return;
    heldPointer = null;
    if (board.hasPointerCapture(e.pointerId)) board.releasePointerCapture(e.pointerId);
    aimWithPointer(e);
    drop();
  };
  board.onlostpointercapture = () => { heldPointer = null; };
  document.addEventListener('keydown', e => {
    if (panel.open || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
      e.preventDefault();
      if (!e.repeat) {
        keyboardDirection = e.code === 'ArrowLeft' ? -1 : 1;
        stepAim(keyboardDirection * 12);
      }
    } else if (e.code === 'Space' && !e.target.closest('button,a')) {
      e.preventDefault();
      if (e.repeat) return;
      if (!started || engine.state !== 'playing') startOrResume(); else drop();
    } else if ((e.code === 'KeyP' || e.code === 'Escape') && !e.repeat) {
      e.preventDefault(); pauseOrResume();
    }
  });
  document.addEventListener('keyup', e => {
    if ((e.code === 'ArrowLeft' && keyboardDirection < 0) || (e.code === 'ArrowRight' && keyboardDirection > 0)) keyboardDirection = 0;
  });
  window.addEventListener('blur', () => { keyboardDirection = 0; heldPointer = null; });
  document.addEventListener('visibilitychange', () => {
    lastFrame = 0;
    if (document.hidden && started && engine.state === 'playing') engine.setPaused(true);
  });
  window.addEventListener('storage', e => {
    if (e.key === 'pixel-arcade.best') { best = Math.max(best, Number.parseInt(e.newValue,10) || 0); updateInfo(); }
    if (e.key === null || e.key.startsWith('pixel-arcade.discovered.')) {
      // Separate entries let two tabs discover different characters concurrently.
      for (const c of characters) {
        if (storage.get('discovered.' + c.id) === '1') discovered.add(c.id);
        else discovered.delete(c.id);
      }
      updateCollection();
    }
  });
  function frame(now) {
    const dt = lastFrame ? Math.min(0.12, (now-lastFrame)/1000) : 0;
    lastFrame = now;
    if (keyboardDirection) stepAim(keyboardDirection * 310 * dt);
    if (started && !panel.open) engine.update(dt);
    $('danger-line').classList.toggle('hot',engine.danger > 0);
    renderer.draw({time:now/1000,aim,started,reducedMotion:reducedMotion.matches});
    requestAnimationFrame(frame);
  }
  updateInfo();
  updateOverlay();
  updateSound();
  requestAnimationFrame(frame);
})();
