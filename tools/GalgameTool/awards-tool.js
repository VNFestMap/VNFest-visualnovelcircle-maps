(() => {
  'use strict';

  const view = document.getElementById('awardsView');
  if (!view) return;

  const currentYear = new Date().getFullYear();
  const storagePrefix = 'vnfest:galgame-awards:';
  const schemaVersion = 1;
  const maxJsonBytes = 32 * 1024 * 1024;
  const maxWorks = 2000;
  const maxPrizes = 120;
  const coverSlots = ['hero', 'rank', 'prize'];
  const defaultCrop = { x: .5, y: .5, zoom: 1 };
  const exportWidth = 780;
  const exportScale = 2;
  const maxExportSide = 16384;
  const maxExportPixels = 16000000;
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const sourceLabels = { bangumi: 'Bangumi', cngal: 'CnGal', vndb: 'VNDB', manual: '手动添加' };
  const decorations = {
    trophy: './assets/awards-trophy.png?v=20261119-v5full',
    book: './assets/awards-book.png?v=20261119-v5full',
    none: ''
  };
  const styles = ['classic', 'journal', 'cinema', 'album'];
  let characters = [];
  let characterRequest;
  const artDialog = document.getElementById('awardsArtDialog');
  const identityDialog = document.getElementById('awardsIdentityDialog');
  const accountIdentity = { username: '', avatar: '' };
  let pendingAvatar = '';
  let identityNameEdited = false;
  let identityAvatarEdited = false;
  let avatarRequest = 0;
  const defaultPrizes = ['最佳剧本', '最佳音乐', '最佳原画', '最佳角色'];
  const coverProxy = new URL('../../api/image_proxy.php', document.baseURI);
  const unavailableCovers = new Set();
  const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const motion = new WeakMap();
  const drafts = new Map();
  const $ = id => document.getElementById(id);
  const workDialog = $('awardsWorksDialog');
  const picker = $('awardsPicker');
  const cropDialog = $('awardsCrop');
  const pool = $('awardsPool');
  const floatingPool = window.toolFloatingPool.mount(pool, 'awards', $('awardsPoolHeader'), { width: 340 });
  const preview = $('awardsPreview');
  let board;
  let editing;
  let workDrag;
  let cropEditor;
  let searchController;
  let collection;
  let replacement;
  let previewUrl;
  let exporting = false;

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function button(label, handler, ariaLabel) {
    const node = element('button', 'btn btn-secondary', label);
    node.type = 'button';
    if (ariaLabel) node.setAttribute('aria-label', ariaLabel);
    node.addEventListener('click', handler);
    return node;
  }

  function status(id, message, error = false) {
    const node = $(id);
    if (node.textContent !== message) node.textContent = message;
    node.toggleAttribute('data-error', error);
  }

  function enter(node, { duration = 180, offset = 5 } = {}) {
    if (!node || reduceMotion()) return;
    motion.get(node)?.cancel();
    const easing = getComputedStyle(view).getPropertyValue('--vn-ease-spring').trim() || 'ease-out';
    motion.set(node, node.animate([
      { opacity: .45, transform: 'translateY(' + offset + 'px)' },
      { opacity: 1, transform: 'translateY(0)' }
    ], { duration, easing }));
  }

  function validYear(value) {
    return Number.isInteger(value) && value >= 1900 && value <= 9999;
  }

  function normalizedText(value, max, required = false) {
    if (typeof value !== 'string' || value.length > max || (required && !value.trim())) {
      throw new Error('榜单包含无效或过长的文本。');
    }
    return value.trim();
  }

  function normalizeCover(value) {
    if (typeof value !== 'string' || value.length > 2 * 1024 * 1024) throw new Error('封面格式无效。');
    if (!value) return '';
    const embedded = /^data:image\/(png|jpeg|webp);base64,([a-z0-9+/]+={0,2})$/i.exec(value);
    if (embedded) {
      if (embedded[2].length % 4 !== 0) throw new Error('封面格式无效。');
      const signature = atob(embedded[2].slice(0, 16));
      const mime = embedded[1].toLowerCase();
      if ((mime === 'png' && signature.startsWith('\x89PNG\r\n\x1a\n')) ||
          (mime === 'jpeg' && signature.startsWith('\xff\xd8\xff')) ||
          (mime === 'webp' && signature.startsWith('RIFF') && signature.slice(8, 12) === 'WEBP')) return value;
    }
    try {
      const url = value.startsWith(coverProxy.pathname + '?') ? new URL(value, coverProxy) : new URL(value);
      if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) {
        // Keep exported covers portable across hosts when a provider uses the site proxy.
        if (url.pathname === coverProxy.pathname) {
          const original = new URL(url.searchParams.get('url'));
          if (['https:', 'http:'].includes(original.protocol) && !original.username && !original.password) return original.href;
        } else {
          return url.href;
        }
      }
    } catch (_) { /* Report invalid images without changing the draft. */ }
    throw new Error('封面格式无效。');
  }

  function parseBoard(value) {
    if (value?.version !== schemaVersion || !validYear(value.year) ||
        !Array.isArray(value.works) || !Array.isArray(value.prizes) ||
        !Array.isArray(value.ranks) || value.ranks.length !== 3) {
      throw new Error('请选择有效的年度作品榜单 JSON（版本 1）。');
    }
    if (value.works.length > maxWorks || value.prizes.length > maxPrizes) throw new Error('候选作品或分项奖数量过多。');
    const ids = new Set();
    const works = value.works.map(work => {
      if (!work || !Object.hasOwn(sourceLabels, work.source)) throw new Error('存在无效的作品来源。');
      const id = normalizedText(work.id, 220, true);
      if (ids.has(id)) throw new Error('作品编号重复。');
      ids.add(id);
      const result = {
        id, source: work.source, title: normalizedText(work.title, 160, true),
        subtitle: normalizedText(work.subtitle ?? '', 240), image: normalizeCover(work.image ?? '')
      };
      const crops = normalizeCrops(work.crops);
      if (Object.keys(crops).length) result.crops = crops;
      return result;
    });
    const workRef = id => {
      if (id === null || ids.has(id)) return id;
      throw new Error('名次或奖项引用了不存在的作品。');
    };
    const ranks = value.ranks.map(workRef);
    const ranked = ranks.filter(Boolean);
    if (new Set(ranked).size !== ranked.length) throw new Error('综合榜不能重复选择同一作品。');
    const prizes = value.prizes.map(prize => {
      if (!prize) throw new Error('分项奖格式无效。');
      const imageCrops = normalizeCrops(prize.imageCrops ? { prize: prize.imageCrops } : undefined);
      return {
        name: normalizedText(prize.name, 48), work: workRef(prize.work),
        image: normalizeCover(prize.image ?? ''),
        imageCrops: imageCrops.prize || null,
        recipient: normalizedText(prize.recipient ?? '', 120), note: normalizedText(prize.note ?? '', 360)
      };
    });
    const decoration = value.decoration ?? 'trophy';
    if (!Object.hasOwn(decorations, decoration) && !/^character:[a-z][a-z0-9_]*$/.test(decoration)) {
      throw new Error('角色插图选项无效。');
    }
    const style = value.style ?? 'classic';
    if (!styles.includes(style)) throw new Error('榜单样式无效。');
    // Empty legacy fields follow the account defaults. Null means the user cleared the field.
    const username = value.username === null ? null : normalizedText(value.username ?? '', 60);
    const avatar = value.avatar === null ? null : normalizeCover(value.avatar ?? '');
    return { version: schemaVersion, year: value.year, works, ranks, prizes, decoration, style, username, avatar };
  }

  function loadYear(year) {
    if (!drafts.has(year)) {
      let draft = {
        version: schemaVersion, year, works: [], ranks: [null, null, null], decoration: 'trophy',
        style: 'classic', username: '', avatar: '',
        prizes: defaultPrizes.map(name => ({ name, work: null, image: '', imageCrops: null, recipient: '', note: '' }))
      };
      try {
        const raw = localStorage.getItem(storagePrefix + year);
        if (raw) {
          const saved = parseBoard(JSON.parse(raw));
          if (saved.year !== year) throw new Error('草稿年份不匹配。');
          draft = saved;
        }
      } catch (_) {
        status('awardsStatus', '无法读取本机草稿。', true);
      }
      drafts.set(year, draft);
    }
    board = drafts.get(year);
    if (artDialog.open) artDialog.close();
    if (identityDialog.open) identityDialog.close();
    if (picker.open) closePicker();
    cancelWorkDrag();
    renderEditor();
  }

  function save(redraw = true) {
    try {
      localStorage.setItem(storagePrefix + board.year, JSON.stringify(board));
      status('awardsStatus', board.year + ' 年草稿已保存到此浏览器');
    } catch (_) {
      status('awardsStatus', '无法写入浏览器草稿。请导出 JSON 保留更改。', true);
    }
    if (redraw) renderPaper($('awardsPaper'), false);
  }

  function findWork(id) {
    return board.works.find(work => work.id === id);
  }

  function normalizeCrops(value) {    const crops = {};
    for (const slot of coverSlots) {
      const crop = value?.[slot];
      if (crop && [crop.x, crop.y, crop.zoom].every(Number.isFinite)) {
        crops[slot] = { x: clamp(crop.x, 0, 1), y: clamp(crop.y, 0, 1), zoom: clamp(crop.zoom, 1, 4) };
      }
    }
    return crops;
  }

  function setFrameCrop(frame, crop = defaultCrop) {
    frame.style.setProperty('--crop-x', crop.x * 100 + '%');
    frame.style.setProperty('--crop-y', crop.y * 100 + '%');
    frame.style.setProperty('--crop-zoom', crop.zoom);
  }

  function cover(work, prioritize = false, slot) {
    const frame = element('div', 'awards-cover');
    if (slot) {
      frame.dataset.coverSlot = slot;
      setFrameCrop(frame, work?.crops?.[slot]);
    }
    const placeholder = element('span', '', work?.title || '');
    placeholder.setAttribute('aria-hidden', 'true');
    frame.append(placeholder);
    if (work?.image) {
      const image = element('img');
      image.alt = '';
      image.draggable = false;
      image.referrerPolicy = 'no-referrer';
      image.loading = prioritize ? 'eager' : 'lazy';
      image.addEventListener('load', () => {
        unavailableCovers.delete(work.image);
        placeholder.hidden = true;
      }, { once: true });
      image.addEventListener('error', () => {
        unavailableCovers.add(work.image);
        image.remove();
      }, { once: true });
      image.src = work.image.startsWith('data:') ? work.image : getImageProxyUrl(work.image) || work.image;
      frame.append(image);
    }
    return frame;
  }

  function paperHeader(title) {
    const header = element('header', 'awards-paper-head');
    const heading = element('div', 'awards-paper-heading');
    heading.append(element('h2', '', title), element('span', 'awards-paper-year', board.year));
    header.append(heading);
    return header;
  }

  function decorationAsset() {
    if (board.decoration.startsWith('character:')) {
      const id = board.decoration.slice('character:'.length);
      return './assets/chibi/' + id + '.webp?v=20261119-chibi2';
    }
    return decorations[board.decoration];
  }

  function effectiveIdentity() {
    return {
      username: board.username === '' ? accountIdentity.username : (board.username ?? ''),
      avatar: board.avatar === '' ? accountIdentity.avatar : (board.avatar ?? '')
    };
  }

  function renderPaperIdentity(identity, forExport) {
    const { username, avatar } = effectiveIdentity();
    identity.replaceChildren();
    if (avatar) {
      const image = element('img', 'awards-avatar');
      image.alt = '';
      image.src = avatar;
      image.addEventListener('error', () => image.remove(), { once: true });
      identity.append(image);
    }
    if (username || !forExport) identity.append(element('span', '', username || '添加用户名与头像'));
  }

  function paperFooter(forExport) {
    const footer = element('footer', 'awards-paper-footer');
    const byline = element('div', 'awards-byline');
    const author = element('div', 'awards-author');
    const asset = decorationAsset();
    if (asset) {
      const image = element('img', 'awards-paper-art');
      image.alt = '';
      image.src = new URL(asset, document.baseURI).href;
      image.addEventListener('error', () => image.remove(), { once: true });
      if (forExport) byline.append(image);
      else {
        const choose = button('', () => $('awardsDecoration').click(), '更换角色插图');
        choose.className = 'awards-art-trigger';
        choose.append(image);
        byline.append(choose);
      }
    }
    const identity = element(forExport ? 'div' : 'button', 'awards-identity');
    if (!forExport) {
      identity.type = 'button';
      identity.setAttribute('aria-label', '编辑用户名与头像');
      identity.addEventListener('click', openIdentity);
    }
    renderPaperIdentity(identity, forExport);
    if (identity.childElementCount) author.append(identity);
    author.append(element('span', 'awards-paper-credit', 'VNFest · GalgameTool'));
    byline.prepend(author);
    footer.append(byline);
    return footer;
  }

  function paperCover(work, prioritize, slot) {
    const image = cover(work, prioritize, slot);
    if (board.style !== 'album' || slot === 'rank') return image;
    const photo = element('figure', 'awards-album-photo');
    photo.append(image);
    return photo;
  }

  function renderPaper(target, forExport) {
    target.dataset.style = board.style;
    target.replaceChildren(paperHeader('我的年度galgame榜单'));
    const ranking = element('section', 'awards-paper-section');
    ranking.append(element('h3', '', '综合前三名'));
    const podium = element('div', 'awards-podium');
    if (!forExport) podium.id = 'awardsRanks';
    ranking.append(podium);
    board.ranks.forEach((id, index) => {
      const work = findWork(id);
      if (forExport && !work) return;
      const card = element('article', 'awards-rank');
      card.dataset.rank = String(index + 1);
      card.toggleAttribute('data-empty', !work);
      const copy = element('div', 'awards-rank-copy');
      copy.append(element('span', 'awards-rank-number', '第 ' + (index + 1) + ' 名'),
        element('strong', '', work?.title || '待选作品'));
      card.append(paperCover(work, true, index === 0 ? 'hero' : 'rank'), copy);
      if (!forExport) attachCardEditor(card, 'rank', index, '编辑第 ' + (index + 1) + ' 名');
      podium.append(card);
    });
    podium.dataset.lowerCount = podium.querySelectorAll('.awards-rank:not([data-rank="1"])').length;
    if (podium.childElementCount) target.append(ranking);

    const prizes = element('section', 'awards-paper-section');
    prizes.append(element('h3', '', '分项奖'));
    const grid = element('div', 'awards-prizes');
    if (!forExport) grid.id = 'awardsCategories';
    const empty = element('p', 'awards-empty', '添加奖项后，获奖作品会显示在这里。');
    prizes.append(grid);
    for (const [index, prize] of board.prizes.entries()) {
      const work = findWork(prize.work);
      // 分项奖可以不用候选作品的封面，直接上传自己的奖项图片（可裁剪取景）。
      const entry = prize.image
        ? { title: work?.title || '', image: prize.image, crops: prize.imageCrops ? { prize: prize.imageCrops } : undefined }
        : work;
      const name = prize.name.trim() || '自定义奖项';
      const recipient = prize.recipient.trim();
      const note = prize.note.trim();
      if (forExport && !entry && !recipient && !note) continue;
      const card = element('article', 'awards-prize');
      const copy = element('div', 'awards-prize-copy');
      copy.append(element('h4', '', name));
      if (recipient) copy.append(element('strong', '', recipient));
      if (work || (!forExport && !prize.image)) {
        copy.append(element(recipient ? 'p' : 'strong', 'awards-prize-work', work?.title || '待选作品'));
      }
      if (entry || !forExport) {
        card.append(paperCover(entry, forExport, 'prize'));
      } else {
        card.classList.add('awards-prize-text-only');
      }
      if (note) copy.append(element('p', 'awards-prize-note', note));
      card.append(copy);
      if (!forExport) {
        attachCardEditor(card, 'prize', index, '编辑' + name);
        const sort = element('button', 'awards-prize-sort', '⠿');
        sort.type = 'button';
        sort.setAttribute('aria-label', '拖动排序：' + name + '，也可使用方向键');
        sort.dataset.buttonShape = 'keep';
        sort.title = '拖动排序';
        card.append(sort);
      }
      grid.append(card);
    }
    if (!grid.childElementCount && !forExport) prizes.append(empty);
    if (!forExport) prizes.append($('awardsCategoryTemplate').content.cloneNode(true));
    if (grid.childElementCount || !forExport) target.append(prizes);
    target.append(paperFooter(forExport));
  }

  function attachCardEditor(card, type, index, label) {
    card.dataset.card = type + '-' + index;
    const edit = button('', () => openCard(type, index), label);
    edit.className = 'awards-card-edit';
    edit.dataset.buttonShape = 'keep';
    edit.append(element('span', '', '编辑'));
    card.append(edit);
  }

  function matchingWorks(query) {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return board.works.filter(work => {
      const title = (work.title + ' ' + work.subtitle).toLowerCase();
      return terms.every(term => title.includes(term));
    });
  }

  function workTile(work, tag) {
    const tile = element(tag, 'awards-work-tile');
    tile.dataset.workId = work.id;
    tile.append(cover(work), element('span', 'awards-work-tile-title', work.title));
    return tile;
  }

  function pickerSlot() {
    if (!editing) return undefined;
    if (editing.type !== 'rank') return 'prize';
    return editing.index === 0 ? 'hero' : 'rank';
  }

  function pickerEntry() {
    // 奖项上传了自己的图片时优先显示它，否则回落到所选候选作品的封面。
    if (editing?.type === 'prize' && editing.image) {
      return {
        title: $('awardsPrizeName').value.trim() || '',
        image: editing.image,
        crops: editing.imageCrops ? { prize: editing.imageCrops } : undefined
      };
    }
    return findWork(editing?.work);
  }

  function updatePrizeImageUI() {
    if (!editing) return;
    const has = Boolean(editing.image);
    $('awardsPrizeImageClear').hidden = !has;
    $('awardsPrizeImageHint').hidden = !has;
  }

  function renderPickerSelection() {
    const entry = pickerEntry();
    const work = findWork(editing?.work);
    const selection = $('awardsPickerSelection');
    const copy = element('div', 'awards-picker-selection-copy');
    copy.append(element('strong', '', entry?.title || '待选作品'));
    if (editing?.image) copy.append(element('span', 'awards-picker-selection-meta', '使用上传的奖项图片'));
    selection.replaceChildren(cover(entry, false, entry ? pickerSlot() : undefined), copy);
    $('awardsPickerClear').disabled = !entry;
    // 候选作品封面和奖项自定义图片都支持裁剪取景
    $('awardsPickerCrop').disabled = !(work?.image || editing?.image);
    for (const option of $('awardsPickerGrid').querySelectorAll('button[data-work-id]')) {
      option.setAttribute('aria-pressed', String(option.dataset.workId === editing?.work));
    }
  }

  function selectPickerWork(id) {
    if (!editing) return;
    editing.work = id;
    renderPickerSelection();
  }

  function renderPickerWorks() {
    const tiles = matchingWorks($('awardsPickerQuery').value).map(work => {
      const tile = workTile(work, 'button');
      tile.type = 'button';
      tile.dataset.buttonShape = 'keep';
      tile.setAttribute('aria-pressed', String(editing?.work === work.id));
      tile.addEventListener('click', () => selectPickerWork(work.id));
      return tile;
    });
    const grid = $('awardsPickerGrid');
    grid.replaceChildren(...tiles);
    if (!tiles.length) grid.append(element('p', 'awards-status', board.works.length ? '没有匹配的候选作品。' : '请先在「候选作品」中添加作品。'));
  }

  function openCard(type, index, newName) {
    const isPrize = type === 'prize';
    const isNew = isPrize && index === board.prizes.length;
    const prize = isPrize ? board.prizes[index] || { name: newName, work: null, image: '', imageCrops: null, recipient: '', note: '' } : null;
    editing = {
      type, index,
      work: isPrize ? prize.work : board.ranks[index],
      image: isPrize ? prize.image || '' : '',
      imageCrops: isPrize ? prize.imageCrops || null : null
    };
    $('awardsPickerTitle').textContent = isPrize ? (isNew ? '添加分项奖' : '编辑分项奖') : '第 ' + (index + 1) + ' 名 · 选择作品';
    $('awardsPrizeFields').hidden = !isPrize;
    $('awardsPrizeName').value = prize?.name || '';
    $('awardsPrizeRecipient').value = prize?.recipient || '';
    $('awardsPrizeNote').value = prize?.note || '';
    $('awardsPrizeUp').hidden = !isPrize || isNew || index === 0;
    $('awardsPrizeDown').hidden = !isPrize || isNew || index === board.prizes.length - 1;
    $('awardsPrizeDelete').hidden = !isPrize || isNew;
    $('awardsPickerQuery').value = '';
    $('awardsPrizeImage').value = '';
    renderPickerWorks();
    updatePrizeImageUI();
    renderPickerSelection();
    picker.showModal();
    enter(picker, { duration: 220, offset: 8 });
    $('awardsPickerQuery').focus({ preventScroll: true });
    $('awardsPickerGrid').scrollTop = 0;
  }

  function closePicker(targetIndex = editing?.index) {
    const target = editing?.type + '-' + targetIndex;
    editing = undefined;
    picker.close();
    const card = view.querySelector('[data-card="' + target + '"] .awards-card-edit');
    (card || $('awardsCategoryPreset'))?.focus({ preventScroll: true });
  }

  function assignWork(type, index, id) {
    const previous = type === 'rank' && id ? board.ranks.indexOf(id) : -1;
    if (type === 'rank') {
      if (previous >= 0) board.ranks[previous] = board.ranks[index];
      board.ranks[index] = id;
    } else {
      board.prizes[index].work = id;
    }
    save();
    for (const position of new Set([index, previous])) {
      enter(view.querySelector('[data-card="' + type + '-' + position + '"]'), { offset: 3 });
    }
  }

  function savePicker(move = 0) {
    if (!editing) return;
    const { type, index, work, image, imageCrops } = editing;
    if (type === 'rank') {
      assignWork(type, index, work);
      closePicker();
      return;
    }
    const prize = {
      name: $('awardsPrizeName').value.trim(), work,
      image: image || '', imageCrops: imageCrops || null,
      recipient: $('awardsPrizeRecipient').value.trim(), note: $('awardsPrizeNote').value.trim()
    };
    const destination = index + move;
    if (move) board.prizes[index] = board.prizes[destination];
    board.prizes[destination] = prize;
    save();
    closePicker(destination);
  }

  function renderEditor() {
    $('awardsYear').value = board.year;
    const years = new Set([currentYear, ...drafts.keys()]);
    try {
      for (let index = 0; index < localStorage.length; index++) {
        const key = localStorage.key(index);
        if (key?.startsWith(storagePrefix)) {
          const year = Number(key.slice(storagePrefix.length));
          if (validYear(year)) years.add(year);
        }
      }
    } catch (_) { /* The year input also accepts typed values. */ }
    $('awardsYears').replaceChildren(...[...years].sort((a, b) => b - a).map(year => new Option('', year)));
    $('awardsOpenWorks').textContent = '候选作品（' + board.works.length + '）';
    $('awardsPoolCount').textContent = board.works.length;
    floatingPool.refresh?.();
    $('awardsStyle').value = board.style;
    renderPaper($('awardsPaper'), false);
    if (!$('awardsPoolBody').hidden) renderPoolWorks();
    if (workDialog.open && !collection) renderWorkList();
  }

  function setPoolOpen(open) {
    const body = $('awardsPoolBody');
    if (body.hidden === !open) return;
    const restoreFocus = !open && body.contains(document.activeElement);
    if (!open) cancelWorkDrag();
    body.hidden = !open;
    $('awardsPoolToggle').setAttribute('aria-expanded', String(open));
    $('awardsOpenWorks').setAttribute('aria-expanded', String(open));
    view.classList.toggle('is-pool-open', open);
    floatingPool.setOpen(open);
    if (open) renderPoolWorks();
    if (restoreFocus) $('awardsPoolToggle').focus({ preventScroll: true });
  }

  function renderPoolWorks() {
    cancelWorkDrag();
    const tiles = matchingWorks($('awardsPoolQuery').value).map(work => {
      const tile = workTile(work, 'div');
      const handle = element('span', 'awards-work-drag-handle', '⠿');
      handle.setAttribute('aria-hidden', 'true');
      tile.append(handle);
      return tile;
    });
    const grid = $('awardsPoolGrid');
    grid.replaceChildren(...tiles);
    if (!tiles.length) grid.append(element('p', 'awards-status', board.works.length ? '没有匹配的候选作品。' : '可在「管理候选」中导入或添加作品。'));
  }

  function beginWorkDrag(event) {
    const tile = event.target.closest('.awards-work-tile');
    if (!tile || workDrag || !event.isPrimary || event.button !== 0) return;
    if (event.pointerType !== 'mouse' && !event.target.closest('.awards-work-drag-handle')) return;
    const work = findWork(tile.dataset.workId);
    if (!work) return;
    workDrag = { work, tile, pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    tile.setPointerCapture(event.pointerId);
  }

  function beginPrizeDrag(event) {
    const handle = event.target.closest('.awards-prize-sort');
    if (!handle || workDrag || !event.isPrimary || event.button !== 0) return;
    const card = handle.closest('[data-card]');
    const from = Number(card.dataset.card.slice(6));
    workDrag = { from, tile: handle, pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    handle.setPointerCapture(event.pointerId);
  }
  function moveWorkDrag(event) {
    const drag = workDrag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (!drag.badge) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 7) return;
      drag.badge = element('div', 'awards-drag-badge', drag.work?.title || board.prizes[drag.from]?.name || '分项奖');
      drag.badge.setAttribute('aria-hidden', 'true');
      document.body.append(drag.badge);
      if (drag.work) pool.classList.add('is-card-dragging');
    }
    event.preventDefault();
    drag.badge.style.transform = 'translate(' + (event.clientX + 10) + 'px, ' + (event.clientY + 12) + 'px)';
    const target = dropTarget(event, drag);
    if (target === drag.target) return;
    clearDropMarker(drag.target);
    if (target) {
      const marker = drag.work ? 'is-work-drop-target' :
        Number(target.dataset.card.slice(6)) > drag.from ? 'is-prize-drop-after' : 'is-prize-drop-before';
      target.classList.add(marker);
    }
    drag.target = target;
  }

  function dropTarget(event, drag) {
    const card = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-card]');
    if (!card || !$('awardsPaper').contains(card)) return null;
    if (drag.work || (card.dataset.card.startsWith('prize-') && card.dataset.card !== 'prize-' + drag.from)) return card;
    return null;
  }

  function clearDropMarker(card) {
    card?.classList.remove('is-work-drop-target', 'is-prize-drop-before', 'is-prize-drop-after');
  }

  function cancelWorkDrag() {
    if (!workDrag) return;
    const { tile, pointerId, badge, target } = workDrag;
    workDrag = undefined;
    badge?.remove();
    clearDropMarker(target);
    pool.classList.remove('is-card-dragging');
    if (tile.hasPointerCapture(pointerId)) tile.releasePointerCapture(pointerId);
  }

  function finishWorkDrag(event) {
    if (!workDrag || event.pointerId !== workDrag.pointerId) return;
    const drag = workDrag;
    const card = drag.badge && dropTarget(event, drag);
    cancelWorkDrag();
    if (!card) return;
    const [type, index] = card.dataset.card.split('-');
    if (drag.work && findWork(drag.work.id)) assignWork(type, Number(index), drag.work.id);
    else if (!drag.work) reorderPrize(drag.from, Number(index));
  }

  function reorderPrize(from, to) {
    if (from === to || !board.prizes[from] || !board.prizes[to]) return;
    const [prize] = board.prizes.splice(from, 1);
    board.prizes.splice(to, 0, prize);
    save();
    const card = $('awardsPaper').querySelector('[data-card="prize-' + to + '"]');
    enter(card, { offset: 4 });
    card?.querySelector('.awards-prize-sort')?.focus({ preventScroll: true });
  }

  function workRow(work, action, tag = 'div') {
    const row = element(tag, 'awards-result');
    const title = element('div', 'awards-result-title', work.title);
    title.append(element('small', '', [sourceLabels[work.source], work.subtitle].filter(Boolean).join(' · ')));
    row.append(cover(work), title);
    if (action) row.append(action);
    return row;
  }

  function renderWorkList(focusId) {
    const list = $('awardsWorkList');
    const rows = board.works.map(work => {
      const remove = button('移除', () => {
        const inUse = board.ranks.includes(work.id) || board.prizes.some(prize => prize.work === work.id);
        if (inUse && !window.confirm('移除此作品也会清空对应的名次和奖项。继续移除？')) return;
        board.works = board.works.filter(item => item.id !== work.id);
        board.ranks = board.ranks.map(id => id === work.id ? null : id);
        board.prizes.forEach(prize => { if (prize.work === work.id) prize.work = null; });
        save();
        renderEditor();
        list.querySelector('button')?.focus();
      }, '移除 ' + work.title);
      const actions = element('div', 'awards-actions awards-result-actions');
      actions.append(button('换封面', () => {
        replacement = { board, id: work.id };
        $('awardsReplacementCover').click();
      }, '更换 ' + work.title + ' 的封面'));
      if (work.image) actions.append(button('裁剪', () => recropWork(work), '裁剪 ' + work.title + ' 的封面'));
      actions.append(remove);
      const row = workRow(work, actions);
      row.tabIndex = -1;
      row.dataset.workId = work.id;
      return row;
    });
    list.replaceChildren(...rows);
    if (!rows.length) list.append(element('p', 'awards-status', '还没有候选作品。'));
    if (focusId) rows.find(row => row.dataset.workId === focusId)?.focus();
  }

  function mergeWorks(works) {
    const counts = { added: 0, repaired: 0, skipped: 0, full: 0 };
    const byId = new Map(board.works.map(work => [work.id, work]));
    for (const work of works) {
      const existing = byId.get(work.id);
      if (existing && work.image && (!existing.image || unavailableCovers.has(existing.image))) {
        existing.image = work.image;
        if (work.crops) existing.crops = work.crops;
        else delete existing.crops;
        counts.repaired++;
      } else if (existing) {
        counts.skipped++;
      } else if (board.works.length < maxWorks) {
        board.works.push(work);
        byId.set(work.id, work);
        counts.added++;
      } else {
        counts.full++;
      }
    }
    if (counts.added || counts.repaired) {
      save(false);
      renderEditor();
    }
    return counts;
  }

  function addWork(work) {
    const counts = mergeWorks([work]);
    if (counts.full) {
      status('awardsSearchStatus', '本年度候选作品已达到 ' + maxWorks + ' 部。', true);
      return false;
    }
    renderWorkList(work.id);
    const message = counts.repaired ? '已补齐封面：' + work.title :
      counts.added ? '已加入候选：' + work.title : '这部作品已在候选中。';
    status('awardsSearchStatus', message);
    return true;
  }

  function providerCover(...values) {
    for (const value of values) {
      if (!value) continue;
      try { return normalizeCover(value); } catch (_) { /* Try the next size or field. */ }
    }
    return '';
  }

  async function fillBangumiCover(work, signal) {
    const id = /^bangumi:bgm_vn_(\d+)$/.exec(work.id)?.[1];
    if (!id || work.image || signal.aborted) return;
    try {
      const result = await fetchBangumiProxy('get', { id }, { signal });
      const images = result.data?.images || {};
      work.image = providerCover(images.large, images.medium, images.common, images.small, images.grid, result.data?.image_url);
    } catch (_) { /* The user can add a cover to the candidate. */ }
  }

  function clearSearch(message = '') {
    searchController?.abort();
    searchController = undefined;
    $('awardsSearchResults').replaceChildren();
    status('awardsSearchStatus', message);
  }

  async function search() {
    clearSearch();
    const query = $('awardsQuery').value.trim();
    if (!query) {
      status('awardsSearchStatus', '请输入作品名称。');
      return;
    }
    const source = $('awardsSource').value;
    const provider = { bangumi: searchBangumi, cngal: searchCnGal, vndb: searchVNDB }[source];
    const controller = new AbortController();
    searchController = controller;
    status('awardsSearchStatus', '正在搜索 ' + sourceLabels[source] + '…');
    try {
      const items = await provider(query, '', 'work', { signal: controller.signal });
      if (searchController !== controller) return;
      const pending = [];
      const rows = items.filter(item => item.id && typeof item.title === 'string' && item.title.trim()).map(item => {
        const work = {
          id: source + ':' + item.id, source, title: item.title.trim().slice(0, 160),
          subtitle: String(item.sub || '').trim().slice(0, 240), image: providerCover(item.image)
        };
        const add = button('加入', () => addImportedWork(work), '加入 ' + work.title);
        const row = workRow(work, add);
        if (source === 'bangumi' && !work.image) {
          add.disabled = true;
          add.textContent = '读取封面…';
          pending.push({ work, row, add });
        }
        return row;
      });
      $('awardsSearchResults').replaceChildren(...rows);
      status('awardsSearchStatus', rows.length ? '找到 ' + rows.length + ' 部作品。' : '没有收到匹配结果。可换个关键词、来源，或手动添加。');
      await mapWithConcurrency(pending, 4, async ({ work, row, add }) => {
        await fillBangumiCover(work, controller.signal);
        if (controller.signal.aborted) return;
        if (work.image) row.firstElementChild.replaceWith(cover(work));
        add.textContent = '加入';
        add.disabled = false;
      });
    } catch (_) {
      if (searchController === controller) status('awardsSearchStatus', '搜索暂不可用，请重试或手动添加。', true);
    }
  }

  function leaveCollection(focus = true) {
    collection?.controller.abort();
    collection = undefined;
    $('awardsCollection').hidden = true;
    $('awardsWorkPicker').hidden = false;
    $('awardsWorkDialogHead').hidden = false;
    workDialog.classList.remove('is-collection');
    workDialog.setAttribute('aria-labelledby', 'awardsWorksTitle');
    if (focus) {
      renderWorkList();
      $('awardsOpenCollection').focus();
    }
  }

  function openCollection() {
    clearSearch();
    collection = {
      controller: new AbortController(), board, items: new Map(), selected: new Set(),
      existing: new Map(board.works.map(work => [work.id, work])), checkboxes: new Map(),
      offset: 0, total: 0, eligible: 0, hasMore: false, autoSelect: true, authenticated: false, busy: false
    };
    $('awardsWorkPicker').hidden = true;
    $('awardsWorkDialogHead').hidden = true;
    workDialog.classList.add('is-collection');
    workDialog.setAttribute('aria-labelledby', 'awardsCollectionTitle');
    const pane = $('awardsCollection');
    pane.hidden = false;
    $('awardsCollectionCaption').textContent = '勾选 ' + board.year + ' 年玩过的作品。默认勾选可导入作品，可清空后逐项挑选。';
    $('awardsCollectionRows').replaceChildren();
    $('awardsCollectionRows').scrollTop = 0;
    $('awardsCollectionAccount').hidden = true;
    $('awardsCollectionTitle').focus();
    enter(pane);
    loadCollectionPage();
  }

  function updateCollectionActions(state) {
    for (const id of ['awardsCollectionMore', 'awardsCollectionLoadAll']) {
      $(id).hidden = !state.hasMore;
      $(id).disabled = state.busy;
    }
    $('awardsCollectionSelectAll').disabled = !state.eligible || state.selected.size === state.eligible;
    $('awardsCollectionClear').disabled = !state.selected.size && !state.eligible;
    $('awardsCollectionConfirm').disabled = state.busy || state.selected.size === 0;
    const selection = '已选 ' + state.selected.size + ' 部';
    if ($('awardsCollectionSelection').textContent !== selection) $('awardsCollectionSelection').textContent = selection;
  }

  function setCollectionSelection(selected) {
    const state = collection;
    if (!state) return;
    state.autoSelect = selected;
    state.selected.clear();
    for (const [id, check] of state.checkboxes) {
      if (check.disabled) continue;
      check.checked = selected;
      if (selected) state.selected.add(id);
    }
    updateCollectionActions(state);
  }

  function collectionRow(state, work) {
    const check = element('input');
    check.type = 'checkbox';
    check.setAttribute('aria-label', '选择 ' + work.title);
    const existing = state.existing.get(work.id);
    if (existing?.image && !unavailableCovers.has(existing.image)) {
      check.disabled = true;
      work = { ...work, subtitle: '已在本年度候选中' };
    } else {
      state.eligible++;
      check.checked = state.autoSelect;
      if (check.checked) state.selected.add(work.id);
    }
    state.checkboxes.set(work.id, check);
    check.addEventListener('change', () => {
      if (check.checked) state.selected.add(work.id);
      else state.selected.delete(work.id);
      updateCollectionActions(state);
    });
    const row = workRow(work, null, 'label');
    row.prepend(check);
    row.classList.toggle('is-existing', check.disabled);
    return row;
  }

  function appendCollectionPage(state, result) {
    const items = Array.isArray(result.items) ? result.items : [];
    state.offset += items.length;
    state.total = Number(result.pagination?.total) || state.total;
    state.hasMore = Boolean(result.pagination?.has_more) && items.length > 0 &&
      (!state.total || state.offset < state.total);
    const rows = document.createDocumentFragment();
    for (const item of items) {
      const subjectId = Number(item.bangumi_id);
      const title = String(item.title_cn || item.title || '').trim();
      if (!Number.isSafeInteger(subjectId) || subjectId < 1 || !title) continue;
      const id = 'bangumi:bgm_vn_' + subjectId;
      if (state.items.has(id)) continue;
      const work = {
        id, source: 'bangumi', title: title.slice(0, 160),
        subtitle: item.title && title !== item.title ? String(item.title).slice(0, 240) : '',
        image: providerCover(item.image, item.image_url, item.image_url_raw)
      };
      state.items.set(id, work);
      rows.append(collectionRow(state, work));
    }
    $('awardsCollectionRows').append(rows);
  }

  async function loadCollectionPage(loadAll = false) {
    const state = collection;
    if (!state || state.busy) return;
    state.busy = true;
    $('awardsCollectionRetry').hidden = true;
    updateCollectionActions(state);
    status('awardsCollectionStatus', '正在读取已玩收藏…');
    const { signal } = state.controller;
    try {
      if (!state.authenticated) {
        const result = await fetchJson('../../api/auth.php?action=me', { signal });
        if (signal.aborted) return;
        if (!result.ok) throw new Error('暂时无法读取账号状态，请重试。');
        if (!result.logged_in || !result.user?.bangumi_bound) {
          const message = result.logged_in ? '请先在账号设置绑定 Bangumi。' : '请先登录 VNFmap，再导入 Bangumi 收藏。';
          status('awardsCollectionStatus', message, true);
          $('awardsCollectionAccount').hidden = false;
          return;
        }
        state.authenticated = true;
      }
      do {
        const url = bangumiImportApiUrl({ action: 'collections', limit: 100, offset: state.offset });
        const result = await fetchJson(url, { signal });
        if (signal.aborted) return;
        if (!result.ok || !result.success) throw new Error(result.message || '读取收藏失败，请重试。');
        appendCollectionPage(state, result);
        const progress = state.items.size + (state.total ? ' / ' + state.total : '');
        status('awardsCollectionStatus', state.items.size
          ? '已加载 ' + progress + ' 部'
          : 'Bangumi 收藏里还没有标记为「看过」的游戏。');
        updateCollectionActions(state);
      } while (loadAll === true && state.hasMore);
    } catch (error) {
      if (signal.aborted) return;
      status('awardsCollectionStatus', error.message, true);
      $('awardsCollectionRetry').hidden = false;
    } finally {
      if (!signal.aborted) {
        state.busy = false;
        updateCollectionActions(state);
      }
    }
  }

  async function importCollection() {
    const state = collection;
    if (!state || state.busy || !state.selected.size) return;
    state.busy = true;
    updateCollectionActions(state);
    status('awardsCollectionStatus', '正在准备所选作品的封面…');
    const works = [...state.selected].map(id => state.items.get(id));
    const { signal } = state.controller;
    await mapWithConcurrency(works, 4, work => fillBangumiCover(work, signal));
    if (signal.aborted || state.board !== board) return;
    const counts = mergeWorks(works);
    leaveCollection();
    const summary = '已加入 ' + counts.added + ' 部 · 补齐 ' + counts.repaired +
      ' 张封面 · 跳过 ' + counts.skipped + ' 部重复作品';
    status('awardsSearchStatus', summary + (counts.full ? ' · 候选已满，未加入 ' + counts.full + ' 部' : ''), counts.full > 0);
  }

  async function readManualImage(file) {
    if (!file) return '';
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 12 * 1024 * 1024) {
      throw new Error('请选用 12 MB 以内的 PNG、JPEG 或 WebP 封面。');
    }
    const bitmap = await createImageBitmap(file);
    try {
      const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
      const canvas = element('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return normalizeCover(canvas.toDataURL('image/webp', .82));
    } finally {
      bitmap.close();
    }
  }

  function adjustedCoverSize(image, width, height, zoom) {
    const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight) * zoom;
    return { width: image.naturalWidth * scale, height: image.naturalHeight * scale };
  }

  function cropPreview() {
    const slot = $('awardsCropSlot').value;
    const viewport = $('awardsCropViewport');
    viewport.replaceChildren(cover(cropEditor.work, true, slot));
    setFrameCrop(viewport.firstElementChild, cropEditor.crops[slot]);
    $('awardsCropZoom').value = (cropEditor.crops[slot] || defaultCrop).zoom;
  }

  function closeCropDialog(crops) {
    const editor = cropEditor;
    cropEditor = undefined;
    if (cropDialog.open) cropDialog.close();
    editor?.resolve(crops);
  }

  function askCoverCrop(work, slot = 'hero') {
    return new Promise(resolve => {
      if (cropEditor) { resolve(null); return; }
      cropEditor = { work, crops: normalizeCrops(work.crops), resolve };
      cropDialog.returnValue = '';
      $('awardsCropName').textContent = work.title;
      $('awardsCropSlot').value = slot;
      cropPreview();
      cropDialog.showModal();
      enter(cropDialog, { duration: 220, offset: 8 });
    });
  }

  function updateCoverCrop(changes) {
    const slot = $('awardsCropSlot').value;
    const crop = { ...(cropEditor.crops[slot] || defaultCrop), ...changes };
    cropEditor.crops[slot] = crop;
    setFrameCrop($('awardsCropViewport').firstElementChild, crop);
  }

  function bindCoverCrop() {
    const viewport = $('awardsCropViewport');
    let drag;
    viewport.addEventListener('pointerdown', event => {
      const image = viewport.querySelector('img');
      if (!event.isPrimary || event.button !== 0 || !image?.naturalWidth) return;
      const crop = cropEditor.crops[$('awardsCropSlot').value] || defaultCrop;
      const { width, height } = adjustedCoverSize(image, viewport.clientWidth, viewport.clientHeight, crop.zoom);
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, crop,
        horizontal: width - viewport.clientWidth, vertical: height - viewport.clientHeight };
      viewport.setPointerCapture(event.pointerId);
    });
    viewport.addEventListener('pointermove', event => {
      if (drag?.id !== event.pointerId) return;
      const next = {};
      if (drag.horizontal > 1) next.x = clamp(drag.crop.x - (event.clientX - drag.x) / drag.horizontal, 0, 1);
      if (drag.vertical > 1) next.y = clamp(drag.crop.y - (event.clientY - drag.y) / drag.vertical, 0, 1);
      updateCoverCrop(next);
    });
    viewport.addEventListener('lostpointercapture', () => { drag = undefined; });
    viewport.addEventListener('keydown', event => {
      const direction = { ArrowLeft: ['x', 1], ArrowRight: ['x', -1], ArrowUp: ['y', 1], ArrowDown: ['y', -1] }[event.key];
      if (!direction) return;
      event.preventDefault();
      const [axis, sign] = direction;
      const crop = cropEditor.crops[$('awardsCropSlot').value] || defaultCrop;
      updateCoverCrop({ [axis]: clamp(crop[axis] + sign * (event.shiftKey ? .15 : .04), 0, 1) });
    });
    $('awardsCropSlot').addEventListener('change', () => { drag = undefined; cropPreview(); });
    $('awardsCropZoom').addEventListener('input', event => updateCoverCrop({ zoom: Number(event.currentTarget.value) }));
    $('awardsCropReset').addEventListener('click', () => {
      delete cropEditor.crops[$('awardsCropSlot').value];
      cropPreview();
    });
    $('awardsCropCancel').addEventListener('click', () => closeCropDialog(null));
    $('awardsCropForm').addEventListener('submit', event => {
      event.preventDefault();
      closeCropDialog(cropEditor ? cropEditor.crops : null);
    });
    cropDialog.addEventListener('close', () => {
      // ESC / 点击遮罩也会走这里；已经 resolve 过就什么都不做
      closeCropDialog(null);
    });
  }

  async function addImportedWork(work) {
    const existing = findWork(work.id);
    if (!work.image || (existing?.image && !unavailableCovers.has(existing.image)) || (!existing && board.works.length >= maxWorks)) {
      addWork(work);
      return;
    }
    const target = board;
    const crops = await askCoverCrop(work);
    if (crops && board === target && workDialog.open) addWork({ ...work, crops });
  }

  async function recropWork(work) {
    const crops = await askCoverCrop(work);
    if (!crops || findWork(work.id) !== work) return;
    work.crops = crops;
    save(false);
    renderEditor();
    renderWorkList(work.id);
  }

  async function replaceCover(event) {
    const input = event.currentTarget;
    const file = input.files[0];
    input.value = '';
    const target = replacement;
    replacement = undefined;
    if (!file || !target) return;
    try {
      const image = await readManualImage(file);
      if (board !== target.board) return;
      const work = findWork(target.id);
      if (!work) return;
      const crops = await askCoverCrop({ ...work, image, crops: {} });
      if (!crops || board !== target.board || findWork(target.id) !== work) return;
      work.image = image;
      work.crops = crops;
      save(false);
      renderEditor();
      renderWorkList(work.id);
      status('awardsSearchStatus', '已更换封面：' + work.title);
    } catch (_) {
      status('awardsSearchStatus', '封面无法读取。请选择 12 MB 以内的 PNG、JPEG 或 WebP。', true);
    }
  }

  async function addManual(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector('button');
    const year = board.year;
    const title = $('awardsManualTitle').value.trim();
    if (!title) {
      status('awardsSearchStatus', '请输入作品标题。', true);
      return;
    }
    submit.disabled = true;
    try {
      const image = await readManualImage($('awardsManualImage').files[0]);
      if (board.year !== year || !workDialog.open) return;
      const id = crypto.randomUUID?.() || Date.now() + '-' + Math.random().toString(36).slice(2);
      const work = { id: 'manual:' + id, source: 'manual', title, subtitle: '', image };
      const crops = image ? await askCoverCrop(work) : {};
      if (crops && board.year === year && workDialog.open && addWork({ ...work, crops })) {
        form.reset();
        $('awardsManualDetails').open = false;
      }
    } catch (_) {
      status('awardsSearchStatus', '封面无法读取。请选择 12 MB 以内的 PNG、JPEG 或 WebP。', true);
    } finally {
      submit.disabled = false;
    }
  }

  function download(url, name) {
    const link = element('a');
    link.href = url;
    link.download = name;
    link.click();
  }

  function downloadBlob(blob, name) {
    const url = URL.createObjectURL(blob);
    download(url, name);
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  async function importJson(event) {
    const input = event.currentTarget;
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    try {
      if (file.size > maxJsonBytes) throw new Error('JSON 文件超过 32 MB。');
      const incoming = parseBoard(JSON.parse(await file.text()));
      const existing = drafts.get(incoming.year);
      const hasContent = existing?.works.length || existing?.prizes.length;
      let stored = false;
      try { stored = localStorage.getItem(storagePrefix + incoming.year) !== null; } catch (_) { /* Memory draft still applies. */ }
      const action = stored || hasContent ? '替换该年的现有草稿' : '导入并打开该年榜单';
      if (!window.confirm('文件中的游玩年度为 ' + incoming.year + ' 年。是否' + action + '？')) return;
      drafts.set(incoming.year, incoming);
      loadYear(incoming.year);
      save();
    } catch (error) {
      const message = error instanceof SyntaxError ? 'JSON 内容无法读取。' : error.message;
      status('awardsStatus', message, true);
    }
  }

  function loadExportCover(source) {
    return new Promise(resolve => {
      const image = new Image();
      const finish = result => {
        clearTimeout(timer);
        image.onload = image.onerror = null;
        resolve(result);
      };
      const timer = setTimeout(() => finish(null), 7000);
      image.crossOrigin = 'anonymous';
      image.referrerPolicy = 'no-referrer';
      image.onload = () => finish(image);
      image.onerror = () => finish(null);
      image.src = source;
    });
  }

  async function prepareExportCovers(paper, images) {
    const replacements = [...paper.querySelectorAll('.awards-cover img')].map(async original => {
      const frame = original.parentElement;
      const source = original.src;
      if (!images.has(source)) images.set(source, loadExportCover(source));
      const image = await images.get(source);
      const width = frame.clientWidth;
      const height = frame.clientHeight;
      if (!image || !width || !height) {
        original.remove();
        frame.querySelector('span').hidden = false;
        return;
      }
      const canvas = element('canvas', 'awards-export-cover');
      canvas.width = Math.round(width * exportScale);
      canvas.height = Math.round(height * exportScale);
      const x = parseFloat(frame.style.getPropertyValue('--crop-x')) / 100;
      const y = parseFloat(frame.style.getPropertyValue('--crop-y')) / 100;
      const zoom = Number(frame.style.getPropertyValue('--crop-zoom'));
      const size = adjustedCoverSize(image, canvas.width, canvas.height, zoom);
      // 用整数 + 1px 外扩绘制：分数尺寸会在底边留 1px 透明，导出后看起来像一条白线
      const dx = Math.floor((canvas.width - size.width) * x) - 1;
      const dy = Math.floor((canvas.height - size.height) * y) - 1;
      canvas.getContext('2d').drawImage(image, dx, dy,
        Math.ceil(size.width) + 2, Math.ceil(size.height) + 2);
      original.remove();
      frame.append(canvas);
      frame.querySelector('span').hidden = true;
    });
    for (const artwork of paper.querySelectorAll('img.awards-paper-art, img.awards-avatar')) {
      replacements.push(loadExportCover(artwork.src).then(image => {
        if (!image) {
          artwork.remove();
          return;
        }
        const canvas = element('canvas', artwork.className);
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        canvas.getContext('2d').drawImage(image, 0, 0);
        artwork.replaceWith(canvas);
      }));
    }
    await Promise.all(replacements);
  }

  function canvasBlob(canvas) {
    return new Promise((resolve, reject) => canvas.toBlob(blob => {
      if (blob) resolve(blob);
      else reject(new Error('图片无法保存。'));
    }, 'image/png'));
  }

  function showPreview(blob, year) {
    previewUrl = URL.createObjectURL(blob);
    const image = element('img');
    image.src = previewUrl;
    image.alt = year + ' 年度作品榜单';
    const filename = 'galgame-awards-' + year + '.png';
    const save = button('保存图片', () => download(previewUrl, filename));
    save.className = 'btn btn-primary';
    $('awardsPreviewPages').replaceChildren(save, image);
    status('awardsPreviewNote', '已生成完整榜单。');
  }

  function clearPreview() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = undefined;
    $('awardsPreviewPages').replaceChildren();
  }

  function createExportFrame() {
    // Capture an isolated document so the renderer never waits on the site's
    // wallpaper, third-party fonts, or stylesheets for the other tools.
    const rules = [...$('awardsStyles').sheet.cssRules].map(rule => rule.cssText).join('\n');
    const frame = element('iframe');
    frame.tabIndex = -1;
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;left:-12000px;top:0;width:' + exportWidth + 'px;height:1180px;border:0;pointer-events:none';
    document.body.append(frame);
    const doc = frame.contentDocument;
    const style = doc.createElement('style');
    style.textContent = 'html {color-scheme:light} body {margin:0;font:400 14px/1.5 system-ui, "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif}' + rules
      + '.awards-capture .awards-prize-text-only{grid-template-columns:minmax(0,1fr)}'
      + '.awards-capture :is(.awards-prize-copy,.awards-rank-copy){overflow-wrap:anywhere}';
    doc.head.append(style);
    return frame;
  }

  async function exportPng() {
    if (exporting) return;
    if (typeof window.html2canvas !== 'function') {
      status('awardsStatus', '图片导出组件未加载，请刷新页面后重试。', true);
      return;
    }
    clearPreview();
    const host = element('div', 'awards-capture');
    host.setAttribute('aria-hidden', 'true');
    const paper = element('div', 'awards-paper');
    renderPaper(paper, true);
    if (!paper.querySelector('.awards-rank, .awards-prize')) {
      status('awardsStatus', '请至少填好一个名次或分项奖，再保存图片。', true);
      return;
    }
    exporting = true;
    const year = board.year;
    $('awardsExportPng').disabled = true;
    status('awardsPreviewNote', '正在读取作品封面…');
    preview.showModal();
    let frame;
    try {
      frame = createExportFrame();
      host.append(paper);
      frame.contentDocument.body.append(host);
      await Promise.all([
        prepareExportCovers(paper, new Map()),
        paper.dataset.style === 'classic'
          ? Promise.resolve()
          : frame.contentDocument.fonts.load('normal 400 40px "Awards Year"', String(year)).catch(() => {})
      ]);
      if (!preview.open) return;
      status('awardsPreviewNote', '正在生成完整榜单…');
      const height = Math.ceil(paper.getBoundingClientRect().height);
      frame.style.height = height + 'px';
      // Keep the entire sheet within common canvas limits on phones as it grows.
      const scale = Math.min(exportScale, maxExportSide / height,
        Math.sqrt(maxExportPixels / (exportWidth * height)));
      const canvas = await window.html2canvas(paper, {
        scale,
        width: exportWidth,
        height,
        windowWidth: exportWidth,
        windowHeight: height,
        backgroundColor: getComputedStyle(paper).backgroundColor,
        scrollX: 0,
        scrollY: 0,
        imageTimeout: 5000,
        logging: false
      });
      if (!preview.open) return;
      const blob = await canvasBlob(canvas);
      if (preview.open) showPreview(blob, year);
    } catch (error) {
      console.error('Annual awards image export failed:', error);
      clearPreview();
      status('awardsPreviewNote', '图片生成失败，请重试。', true);
    } finally {
      frame?.remove();
      exporting = false;
      $('awardsExportPng').disabled = false;
    }
  }

  for (const dialog of [workDialog, preview, artDialog, identityDialog]) {
    dialog.querySelector('[data-awards-close]').addEventListener('click', () => dialog.close());
  }
  workDialog.addEventListener('close', () => {
    if (cropDialog.open) cropDialog.close();
    clearSearch();
    leaveCollection(false);
    replacement = undefined;
  });
  preview.addEventListener('close', clearPreview);
  $('awardsYearForm').addEventListener('submit', event => {
    event.preventDefault();
    const year = $('awardsYear').valueAsNumber;
    if (validYear(year)) {
      const previous = board.year;
      status('awardsStatus', '正在编辑 ' + year + ' 年榜单');
      loadYear(year);
      if (previous !== year) enter($('awardsPaper'));
    }
  });
  $('awardsStyle').addEventListener('change', event => {
    board.style = event.currentTarget.value;
    save();
    enter($('awardsPaper'));
  });
  function showAvatarPreview() {
    $('awardsAvatarPreview').hidden = !pendingAvatar;
    if (pendingAvatar) $('awardsAvatarPreview').src = pendingAvatar;
    else $('awardsAvatarPreview').removeAttribute('src');
  }

  function openIdentity() {
    const { username, avatar } = effectiveIdentity();
    identityNameEdited = false;
    identityAvatarEdited = false;
    pendingAvatar = avatar;
    $('awardsUsername').value = username;
    $('awardsAvatarFile').value = '';
    $('awardsIdentityForm').querySelector('[type=submit]').disabled = false;
    status('awardsIdentityStatus', '');
    showAvatarPreview();
    identityDialog.showModal();
    $('awardsUsername').focus();
  }
  identityDialog.addEventListener('close', () => { avatarRequest++; });
  $('awardsIdentityOpen').addEventListener('click', openIdentity);
  $('awardsUsername').addEventListener('input', () => { identityNameEdited = true; });
  $('awardsAvatarFile').addEventListener('change', async event => {
    const file = event.currentTarget.files[0];
    if (!file) return;
    const request = ++avatarRequest;
    const submit = $('awardsIdentityForm').querySelector('[type=submit]');
    submit.disabled = true;
    try {
      const image = await readManualImage(file);
      if (request !== avatarRequest || !identityDialog.open) return;
      identityAvatarEdited = true;
      pendingAvatar = image;
      showAvatarPreview();
      status('awardsIdentityStatus', '');
    } catch (error) {
      if (request === avatarRequest) status('awardsIdentityStatus', error.message, true);
    } finally {
      if (request === avatarRequest) submit.disabled = false;
    }
  });
  $('awardsAvatarClear').addEventListener('click', () => {
    avatarRequest++;
    identityAvatarEdited = true;
    pendingAvatar = '';
    $('awardsIdentityForm').querySelector('[type=submit]').disabled = false;
    showAvatarPreview();
  });
  $('awardsIdentityForm').addEventListener('submit', event => {
    event.preventDefault();
    if (identityNameEdited) board.username = $('awardsUsername').value.trim() || null;
    if (identityAvatarEdited) board.avatar = pendingAvatar || null;
    save();
    identityDialog.close();
  });

  function applyAccountIdentity(auth) {
    if (!auth.logged_in || !auth.user?.id) return;
    accountIdentity.username = galgameAccountDisplayName(auth.user).trim().slice(0, 60);
    try {
      accountIdentity.avatar = normalizeCover(resolveAccountMediaUrl(auth.user.avatar_url));
    } catch (_) { /* An invalid account avatar does not prevent filling the name. */ }
    if (!board) return;
    const paperIdentity = $('awardsPaper').querySelector('.awards-identity');
    if (paperIdentity) renderPaperIdentity(paperIdentity, false);
    if (!identityDialog.open) return;
    const { username, avatar } = effectiveIdentity();
    if (!identityNameEdited) $('awardsUsername').value = username;
    if (!identityAvatarEdited) {
      pendingAvatar = avatar;
      showAvatarPreview();
    }
  }
  $('awardsDecoration').addEventListener('click', async () => {
    artDialog.showModal();
    renderCharacterChoices();
    if (!characterRequest) {
      characterRequest = fetch('./assets/chibi/characters.json?v=20261119-chibi2')
        .then(response => {
          if (!response.ok) throw new Error('Character catalog unavailable');
          return response.json();
        })
        .then(items => { characters = items; status('awardsArtStatus', ''); })
        .catch(() => {
          characterRequest = undefined;
          status('awardsArtStatus', '角色列表加载失败，可关闭后重试。', true);
        });
    }
    await characterRequest;
    if (artDialog.open) renderCharacterChoices();
  });

  function renderCharacterChoices() {
    const choices = [
      { id: 'none', name: '关闭插图', work: '', image: '' },
      { id: 'trophy', name: '亚托莉 · 星光奖杯', work: 'ATRI', image: decorations.trophy },
      { id: 'book', name: '乾纱凪 · 剧本书签', work: '纯白交响曲', image: decorations.book },
      ...characters.map(item => ({ ...item, id: 'character:' + item.id, image: item.thumbnail }))
    ];
    $('awardsArtGrid').replaceChildren(...choices.map(choice => {
      const option = button('', () => {
        board.decoration = choice.id;
        save();
        artDialog.close();
        enter(view.querySelector('.awards-paper-art'));
        // dialog 关闭会把滚动位置拉回顶部；preventScroll 保持当前视野。
        $('awardsDecoration').focus({ preventScroll: true });
      });
      option.className = 'awards-art-choice';
      option.setAttribute('aria-pressed', String(board.decoration === choice.id));
      if (choice.image) {
        const image = element('img');
        image.src = choice.image;
        image.loading = 'lazy';
        image.alt = '';
        option.append(image);
      }
      option.append(element('strong', '', choice.name), element('span', '', choice.work));
      return option;
    }));
  }
  $('awardsOpenWorks').addEventListener('click', () => setPoolOpen(true));
  $('awardsPoolToggle').addEventListener('click', () => setPoolOpen($('awardsPoolBody').hidden));
  $('awardsPoolQuery').addEventListener('input', renderPoolWorks);
  const poolGrid = $('awardsPoolGrid');
  const paper = $('awardsPaper');
  bindCoverCrop();
  paper.addEventListener('pointerdown', beginPrizeDrag);
  paper.addEventListener('lostpointercapture', cancelWorkDrag);
  paper.addEventListener('keydown', event => {
    const handle = event.target.closest('.awards-prize-sort');
    const step = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!handle || !step) return;
    event.preventDefault();
    const index = Number(handle.closest('[data-card]').dataset.card.slice(6));
    reorderPrize(index, index + step);
  });
  poolGrid.addEventListener('pointerdown', beginWorkDrag);
  window.addEventListener('pointermove', moveWorkDrag, { passive: false });
  window.addEventListener('pointerup', finishWorkDrag);
  window.addEventListener('pointercancel', event => {
    if (workDrag?.pointerId === event.pointerId) cancelWorkDrag();
  });
  window.addEventListener('blur', cancelWorkDrag);
  poolGrid.addEventListener('lostpointercapture', cancelWorkDrag);
  pool.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    if (workDrag) cancelWorkDrag();
    else setPoolOpen(false);
  });
  $('awardsManageWorks').addEventListener('click', () => {
    workDialog.showModal();
    enter(workDialog, { duration: 220, offset: 8 });
    renderWorkList();
  });
  $('awardsPickerQuery').addEventListener('input', renderPickerWorks);
  $('awardsPickerQuery').addEventListener('keydown', event => {
    if (event.key === 'Enter') event.preventDefault();
  });
  $('awardsPickerClear').addEventListener('click', () => selectPickerWork(null));
  // 奖项自定义图片：上传后就地预览，保存时写进奖项 JSON。
  $('awardsPrizeImage').addEventListener('change', async event => {
    const file = event.target.files?.[0];
    if (!file || editing?.type !== 'prize') return;
    try {
      const image = await readManualImage(file);
      if (!image || !editing) return;
      editing.image = image;
      editing.imageCrops = null;
      updatePrizeImageUI();
      renderPickerSelection();
    } catch (error) {
      status('awardsStatus', error.message || '无法读取这张图片。', true);
    } finally {
      event.target.value = '';
    }
  });
  $('awardsPrizeImageClear').addEventListener('click', () => {
    if (editing?.type !== 'prize') return;
    editing.image = '';
    editing.imageCrops = null;
    updatePrizeImageUI();
    renderPickerSelection();
  });
  // 二级弹窗（选作品）里点「编辑图片」→ 三级裁剪弹窗。
  // 两个 <dialog> 都是 modal，嵌套 showModal 在部分内核下会失败，所以按
  // 「关二级 → 开三级 → 保存后回二级」走，编辑上下文与已填字段都带回来。
  $('awardsPickerCrop').addEventListener('click', async () => {
    const work = findWork(editing?.work);
    // 奖项自己上传的图片也能裁剪，和候选作品封面走同一套取景弹窗。
    const customImage = editing?.type === 'prize' ? editing.image : '';
    if (!work?.image && !customImage) return;
    const { type, index } = editing;
    const slot = pickerSlot();
    const stashed = type === 'prize' ? {
      name: $('awardsPrizeName').value,
      recipient: $('awardsPrizeRecipient').value,
      note: $('awardsPrizeNote').value,
      work: editing.work,
      image: editing.image,
      imageCrops: editing.imageCrops || null
    } : null;
    const target = customImage
      ? { id: 'prize-image', title: stashed.name.trim() || '奖项图片', image: customImage,
          crops: editing.imageCrops ? { prize: editing.imageCrops } : undefined }
      : work;
    closePicker();
    const crops = await askCoverCrop(target, slot);
    if (customImage) {
      if (crops) stashed.imageCrops = crops.prize || null;
    } else if (crops && findWork(work.id) === work) {
      work.crops = crops;
      save(false);
      status('awardsStatus', '已更新「' + work.title + '」的封面取景');
    }
    openCard(type, index);
    if (stashed) {
      $('awardsPrizeName').value = stashed.name;
      $('awardsPrizeRecipient').value = stashed.recipient;
      $('awardsPrizeNote').value = stashed.note;
      editing.work = stashed.work;
      editing.image = stashed.image;
      editing.imageCrops = stashed.imageCrops;
      updatePrizeImageUI();
      renderPickerSelection();
    }
  });
  $('awardsPickerClose').addEventListener('click', () => closePicker());
  picker.addEventListener('cancel', event => {
    event.preventDefault();
    closePicker();
  });
  $('awardsPickerForm').addEventListener('submit', event => {
    event.preventDefault();
    savePicker();
  });
  $('awardsPrizeUp').addEventListener('click', () => savePicker(-1));
  $('awardsPrizeDown').addEventListener('click', () => savePicker(1));
  $('awardsPrizeDelete').addEventListener('click', () => {
    const { index } = editing;
    board.prizes.splice(index, 1);
    save();
    closePicker(Math.min(index, board.prizes.length - 1));
  });
  $('awardsOpenCollection').addEventListener('click', openCollection);
  $('awardsOpenCollectionDirect').addEventListener('click', () => {
    workDialog.showModal();
    openCollection();
  });
  $('awardsCollectionBack').addEventListener('click', () => {
    leaveCollection();
    enter($('awardsWorkPicker'));
  });
  $('awardsCollectionMore').addEventListener('click', loadCollectionPage);
  $('awardsCollectionLoadAll').addEventListener('click', () => loadCollectionPage(true));
  $('awardsCollectionSelectAll').addEventListener('click', () => setCollectionSelection(true));
  $('awardsCollectionClear').addEventListener('click', () => setCollectionSelection(false));
  $('awardsCollectionRetry').addEventListener('click', loadCollectionPage);
  $('awardsCollectionConfirm').addEventListener('click', importCollection);
  $('awardsReplacementCover').addEventListener('change', replaceCover);
  $('awardsSearchForm').addEventListener('submit', event => {
    event.preventDefault();
    search();
  });
  $('awardsQuery').addEventListener('input', () => clearSearch());
  $('awardsSource').addEventListener('change', () => {
    if ($('awardsQuery').value.trim()) search();
    else clearSearch();
  });
  $('awardsManualForm').addEventListener('submit', addManual);
  $('awardsPaper').addEventListener('submit', event => {
    if (event.target.id !== 'awardsCategoryForm') return;
    event.preventDefault();
    if (board.prizes.length >= maxPrizes) {
      status('awardsStatus', '本年度分项奖已达到 ' + maxPrizes + ' 项。', true);
      return;
    }
    openCard('prize', board.prizes.length, $('awardsCategoryPreset').value);
  });
  $('awardsImportJson').addEventListener('click', () => $('awardsJsonFile').click());
  $('awardsJsonFile').addEventListener('change', importJson);
  $('awardsExportJson').addEventListener('click', () => {
    const snapshot = {
      ...board,
      username: board.username === '' ? accountIdentity.username : board.username,
      avatar: board.avatar === '' ? accountIdentity.avatar : board.avatar
    };
    const data = new Blob([JSON.stringify(snapshot, null, 2) + '\n'], { type: 'application/json' });
    downloadBlob(data, 'galgame-awards-' + board.year + '.json');
  });
  $('awardsExportPng').addEventListener('click', exportPng);
  window.addEventListener('vnfest-tool-viewchange', event => {
    if (event.detail === 'awards' && !board) loadYear(currentYear);
    if (event.detail !== 'awards') {
      if (artDialog.open) artDialog.close();
      if (identityDialog.open) identityDialog.close();
      cancelWorkDrag();
      if (cropDialog.open) cropDialog.close();
      if (picker.open) closePicker();
      if (workDialog.open) workDialog.close();
      if (preview.open) preview.close();
    }
  });
  if (typeof getGalgameToolAccount === 'function') getGalgameToolAccount().then(applyAccountIdentity);
  if (document.body.dataset.toolView === 'awards') loadYear(currentYear);
})();
