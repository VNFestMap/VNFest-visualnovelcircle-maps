const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

const base = process.env.GALGAME_TOOL_BASE_URL || 'http://127.0.0.1:4173';
const live = process.env.GALGAME_AWARDS_LIVE === '1';
const screenshotDir = process.env.GALGAME_AWARDS_SCREENSHOTS;

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1440,
    height: 1000,
    useContentSize: true,
    show: false,
    webPreferences: { partition: 'awards-smoke-' + Date.now(), backgroundThrottling: false }
  });
  const run = script => win.webContents.executeJavaScript(script, true);
  win.webContents.debugger.attach('1.3');
  const cdp = (name, params) => win.webContents.debugger.sendCommand(name, params);
  const rect = selector => run(`(() => {
    const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
    return { x: box.x, y: box.y, width: box.width, height: box.height };
  })()`);
  const center = box => ({ x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) });
  const mouseDrag = async (start, end) => {
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...start });
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', buttons: 1, clickCount: 1, ...start });
    for (const fraction of [.25, .5, .75, 1]) {
      await cdp('Input.dispatchMouseEvent', {
        type: 'mouseMoved', buttons: 1,
        x: Math.round(start.x + (end.x - start.x) * fraction),
        y: Math.round(start.y + (end.y - start.y) * fraction)
      });
    }
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', buttons: 0, clickCount: 1, ...end });
  };
  win.webContents.on('console-message', event => {
    if (event.message?.includes('Annual awards image export failed')) console.error(event.message);
  });
  const wait = async (script, timeout = 25000) => {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      const result = await run(script);
      if (result) return result;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    const progress = await run('["#awardsPreviewNote", "#awardsSearchStatus", "#awardsCollectionStatus"].map(selector => document.querySelector(selector)?.textContent).filter(Boolean).join(" · ")');
    throw new Error('Timed out: ' + script + (progress ? '\n' + progress : ''));
  };
  const screenshot = async name => {
    if (!screenshotDir) return;
    fs.mkdirSync(screenshotDir, { recursive: true });
    await new Promise(resolve => setTimeout(resolve, 120));
    fs.writeFileSync(path.join(screenshotDir, name + '.png'), (await win.webContents.capturePage()).toPNG());
  };

  try {
    await win.loadURL(base + '/tools/GalgameTool/#awards');
    await wait('document.querySelectorAll("#awardsRanks .awards-card-edit").length === 3');
    assert.equal(await run('document.querySelector("button[data-tool-view=awards]").getAttribute("aria-current")'), 'page');
    assert.equal(await run('Number(document.querySelector("#awardsYear").value) === new Date().getFullYear()'), true);
    assert.deepEqual(await run('[...document.querySelectorAll("#awardsCategories h4")].map(node => node.textContent)'), ['最佳剧本', '最佳音乐', '最佳原画', '最佳角色']);
    await wait('document.querySelector(".awards-paper-art")?.naturalWidth > 0');

    await run(`
      window.realFetchForAwards = window.fetch;
      window.providerRequests = [];
      window.renderedCovers = [];
      const captureAwards = window.html2canvas;
      window.html2canvas = (paper, options) => {
        if (paper.classList.contains('awards-paper')) {
          renderedCovers.push(paper.querySelectorAll('.awards-export-cover').length);
          const page = paper.getBoundingClientRect();
          const art = paper.querySelector('.awards-paper-art')?.getBoundingClientRect();
          if (art) window.artPixelBox = {
            x: Math.floor((art.x - page.x) * options.scale), y: Math.floor((art.y - page.y) * options.scale),
            w: Math.floor(art.width * options.scale), h: Math.floor(art.height * options.scale)
          };
          const prizes = [...paper.querySelectorAll('.awards-prize')];
          window.exportedPrizes = prizes.map(prize => prize.querySelector('h4').textContent);
          const lastTitle = prizes.at(-1)?.querySelector('h4').getBoundingClientRect();
          if (lastTitle) window.lastPrizeTitle = {
            x: Math.floor((lastTitle.left - page.left) * options.scale),
            y: Math.floor((lastTitle.top - page.top) * options.scale),
            width: Math.floor(lastTitle.width * options.scale),
            height: Math.floor(lastTitle.height * options.scale)
          };
          const hero = paper.querySelector('[data-cover-slot=hero]');
          if (hero) {
            const box = hero.getBoundingClientRect();
            window.heroPixel = { x: Math.round((box.x - page.x + box.width * .2) * options.scale),
              y: Math.round((box.y - page.y + box.height * .15) * options.scale) };
          }
          const cards = [...paper.querySelectorAll('.awards-rank')].map(card => card.getBoundingClientRect());
          if (cards.length === 3) window.exportPodiumAligned = cards[0].width > cards[1].width &&
            cards[1].y === cards[2].y && cards[1].y > cards[0].bottom && cards[2].x > cards[1].x;
        }
        return captureAwards(paper, options);
      };
      window.confirmed = [];
      window.confirm = text => { confirmed.push(text); return true; };
      window.downloads = [];
      const click = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () {
        if (!this.download) return click.call(this);
        downloads.push({ name: this.download, data: fetch(this.href).then(response => response.blob()) });
      };
      window.setControl = (selector, value, type = 'change') => {
        const node = document.querySelector(selector);
        node.value = value;
        node.dispatchEvent(new Event(type, { bubbles: true }));
      };
      window.loadAwardJson = json => {
        const files = new DataTransfer();
        files.items.add(new File([JSON.stringify(json)], 'awards.json', { type: 'application/json' }));
        const input = document.querySelector('#awardsJsonFile');
        input.files = files.files;
        input.dispatchEvent(new Event('change'));
      };
      window.readDraft = () => JSON.parse(localStorage.getItem('vnfest:galgame-awards:' + document.querySelector('#awardsYear').value));
      window.uploadPrizeImage = async () => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 120;
        const ink = canvas.getContext('2d');
        ink.fillStyle = '#27547a'; ink.fillRect(0, 0, 120, 120);
        ink.fillStyle = '#e8c95a'; ink.fillRect(0, 60, 120, 60);
        const upload = new DataTransfer();
        upload.items.add(new File([await new Promise(resolve => canvas.toBlob(resolve))], 'prize.png', { type: 'image/png' }));
        const input = document.querySelector('#awardsPrizeImage');
        input.files = upload.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      };
      void 0;
    `);

    if (!live) {
      await run(`
        const cover = document.createElement('canvas');
        cover.width = cover.height = 80;
        const context = cover.getContext('2d');
        context.fillStyle = '#a83969';
        context.fillRect(0, 0, 80, 80);
        const coverData = cover.toDataURL();
        const relativeCover = '/api/image_proxy.php?url=' + encodeURIComponent(location.origin + '/tools/GalgameTool/assets/awards-trophy.png');
        window.authScenario = 'guest';
        window.failCollection = false;
        window.fetch = async (input, options) => {
          const url = new URL(input, location.href);
          if (url.pathname === '/api/auth.php') {
            const bound = authScenario === 'bound';
            return Response.json({ logged_in: authScenario !== 'guest', user: { id: 1, bangumi_bound: bound } });
          }
          if (url.pathname === '/api/bangumi_account.php') {
            if (failCollection) return Response.json({ success: false, message: '收藏暂不可用' }, { status: 503 });
            const offset = Number(url.searchParams.get('offset'));
            const limit = Number(url.searchParams.get('limit'));
            const items = Array.from({ length: Math.min(limit, 314 - offset) }, (_, index) => ({
              bangumi_id: 45 + offset + index, title_cn: 'Bangumi 收藏 ' + (offset + index + 1), image: relativeCover
            }));
            providerRequests.push({ source: 'collection', offset, limit });
            return Response.json({ success: true, items, pagination: { total: 314, has_more: offset + items.length < 314 } });
          }
          if (url.pathname === '/api/bangumi_proxy.php' && url.searchParams.get('action') === 'get') {
            providerRequests.push({ source: 'bangumi-detail', id: url.searchParams.get('id') });
            return Response.json({ success: true, data: { images: { large: relativeCover } } });
          }
          const sources = {
            '/api/bangumi_proxy.php': ['bangumi', { success: true, data: [{ bangumi_id: 45, title_cn: '星空回声', title: '星空のこだま', air_date: '2019-01-01', image_url: '' }] }],
            '/api/home/Search': ['cngal', { pagedResultDto: { data: [{ entry: { type: 'Game', id: 17, name: '紫色黄昏', mainImage: coverData } }] } }],
            '/kana/vn': ['vndb', { results: [{ id: 'v10', title: 'Songs under the Moon', image: { url: coverData } }] }]
          };
          const entry = sources[url.pathname];
          if (!entry) return realFetchForAwards(input, options);
          const query = url.searchParams.get('keyword') || url.searchParams.get('Text') || JSON.parse(options.body).filters[2];
          providerRequests.push({ source: entry[0], query, url: url.href });
          if (query === '迟到请求') await new Promise(resolve => setTimeout(resolve, 900));
          if (query === '没有此作品') return Response.json({ pagedResultDto: { data: [] } });
          return Response.json(entry[1]);
        };
        void 0;
      `);
    }

    if (live) {
      await run('document.querySelector("#awardsOpenCollectionDirect").click()');
      await wait('document.querySelector("#awardsCollectionStatus").textContent.includes("请先登录")');
      assert.equal(await run('document.querySelector("#awardsWorksDialog").getBoundingClientRect().width >= 1000'), true);
      await run('document.querySelector("#awardsCollectionBack").click()');
    } else {
      await run('document.querySelector("#awardsOpenWorks").click(); document.querySelector("#awardsManageWorks").click()');
    }
    for (const [source, query] of [['bangumi', 'ATRI'], ['cngal', '枝江往事'], ['vndb', 'ATRI -My Dear Moments-']]) {
      await run(`
        document.querySelector('#awardsSource').value = ${JSON.stringify(source)};
        setControl('#awardsQuery', ${JSON.stringify(query)}, 'input');
        document.querySelector('#awardsSearchForm').requestSubmit();
      `);
      await wait('!!document.querySelector("#awardsSearchResults .awards-result:has(img) button:enabled")');
      await run('document.querySelector("#awardsSearchResults .awards-result:has(img) button:enabled").click()');
      await wait('document.querySelector("#awardsCrop").open');
      await run('document.querySelector("#awardsCropSave").click()');
      await wait('readDraft()?.works.at(-1)?.source === ' + JSON.stringify(source));
      assert.equal(await run('readDraft().works.at(-1).source'), source);
      await wait('[...document.querySelectorAll("#awardsWorkList img")].at(-1)?.naturalWidth > 0');
      if (live) console.log(source + ': ' + await run('readDraft().works.at(-1).title'));
    }
    await run('document.querySelector("#awardsSearchResults .awards-result:has(img) button:enabled").click()');
    assert.equal(await run('readDraft().works.length'), 3);
    assert.equal(await run('document.activeElement.dataset.workId === readDraft().works[2].id'), true);

    if (!live) {
      assert.equal(await run('providerRequests.some(item => item.source === "bangumi-detail" && item.id === "45")'), true);
      await run(`
        setControl('#awardsQuery', '迟到请求', 'input');
        document.querySelector('#awardsSearchForm').requestSubmit();
        setControl('#awardsQuery', '没有此作品', 'input');
        setControl('#awardsSource', 'cngal');
      `);
      await wait('document.querySelector("#awardsSearchStatus").textContent.includes("没有收到")');
      await wait('providerRequests.some(item => item.query === "迟到请求")');
      await new Promise(resolve => setTimeout(resolve, 1000));
      assert.equal(await run('document.querySelectorAll("#awardsSearchResults button").length'), 0);
    }

    await run(`(async () => {
      document.querySelector('#awardsManualDetails').open = true;
      document.querySelector('#awardsManualTitle').value = '手动录入示例';
      const upload = new DataTransfer();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 100;
      const ink = canvas.getContext('2d');
      ink.fillStyle = '#b32344';
      ink.fillRect(0, 0, 100, 50);
      ink.fillStyle = '#13ae78';
      ink.fillRect(0, 50, 100, 50);
      upload.items.add(new File([await new Promise(resolve => canvas.toBlob(resolve))], 'cover.png', { type: 'image/png' }));
      document.querySelector('#awardsManualImage').files = upload.files;
      document.querySelector('#awardsManualForm').requestSubmit();
    })()`);
    await wait('document.querySelector("#awardsCrop").open && document.querySelector("#awardsCropViewport img")?.naturalWidth > 0');
    await run('setControl("#awardsCropZoom", "1.5", "input")');
    const cropPoint = center(await rect('#awardsCropViewport'));
    await mouseDrag(cropPoint, { x: cropPoint.x, y: cropPoint.y - 90 });
    await run('document.querySelector("#awardsCropSave").click()');
    await wait('readDraft().works.length === 4');
    assert.match(await run('readDraft().works[3].image'), /^data:image\/webp;base64,/);
    assert.ok(await run('readDraft().works[3].crops.hero.y > .6 && readDraft().works[3].crops.hero.zoom === 1.5'));
    await run(`
      document.querySelector('#awardsWorksDialog [data-awards-close]').click();
      const workIds = readDraft().works.map(work => work.id);
      const pick = id => {
        if (id) document.querySelector('#awardsPickerGrid button[data-work-id="' + CSS.escape(id) + '"]').click();
        else document.querySelector('#awardsPickerClear').click();
      };
      const savePicker = () => document.querySelector('#awardsPickerForm').requestSubmit();
      const rank = (index, id) => {
        document.querySelector('[data-card="rank-' + index + '"] .awards-card-edit').click();
        pick(id);
        savePicker();
      };
      rank(0, workIds[0]);
      rank(1, workIds[3]);
      rank(2, workIds[2]);
      rank(0, workIds[3]);
      document.querySelector('#awardsDecoration').click();
      [...document.querySelectorAll('.awards-art-choice')].find(button => button.textContent.includes('剧本书签')).click();
      document.querySelector('[data-card="prize-0"] .awards-card-edit').click();
      pick(workIds[3]);
      setControl('#awardsPrizeName', '年度配乐', 'input');
      setControl('#awardsPrizeRecipient', '某首歌曲', 'input');
      setControl('#awardsPrizeNote', '保留这段评语', 'input');
      savePicker();
      document.querySelector('[data-card="prize-1"] .awards-card-edit').click();
      pick(workIds[0]);
      setControl('#awardsPrizeName', '最佳剧本', 'input');
      document.querySelector('#awardsPrizeUp').click();
      document.querySelector('[data-card="prize-2"] .awards-card-edit').click();
      document.querySelector('#awardsPrizeDelete').click();
      document.querySelector('[data-card="prize-2"] .awards-card-edit').click();
      pick(workIds[1]);
      savePicker();
      rank(1, '');
      document.querySelector('[data-card="prize-1"] .awards-card-edit').click();
      setControl('#awardsPrizeNote', '取消后不应保存', 'input');
      pick(workIds[1]);
      document.querySelector('#awardsPickerClose').click();
    `);
    assert.deepEqual(await run('readDraft().ranks.map(id => readDraft().works.findIndex(work => work.id === id))'), [3, -1, 2]);
    assert.deepEqual(await run('readDraft().prizes.map(prize => [prize.name, prize.recipient])'), [['最佳剧本', ''], ['年度配乐', '某首歌曲'], ['最佳角色', '']]);
    assert.equal(await run('readDraft().prizes[1].note'), '保留这段评语');
    assert.equal(await run('readDraft().ranks[0] === readDraft().prizes[1].work'), true);
    if (!live) {
      // 分项奖可自定义编辑并上传图片，不依赖候选作品封面
      await run('document.querySelector("[data-card=prize-2] .awards-card-edit").click()');
      await wait('document.querySelector("#awardsPicker").open');
      assert.equal(await run('document.querySelector("#awardsPrizeImage").hidden'), false);
      await run('pick(null)');
      assert.equal(await run('document.querySelector("#awardsPickerSelection strong").textContent'), '待选作品');
      await run('uploadPrizeImage()');
      await wait('document.querySelector("#awardsPickerSelection img")?.naturalWidth > 0');
      assert.equal(await run('document.querySelector("#awardsPrizeImageClear").hidden'), false);
      assert.equal(await run('document.querySelector("#awardsPrizeImageHint").hidden'), false);
      // 上传的奖项图片可以裁剪取景，和候选作品封面走同一套弹窗
      assert.equal(await run('document.querySelector("#awardsPickerCrop").disabled'), false);
      await run('document.querySelector("#awardsPickerCrop").click()');
      await wait('document.querySelector("#awardsCrop").open && document.querySelector("#awardsCropViewport img")?.naturalWidth > 0');
      const prizeCrop = center(await rect('#awardsCropViewport'));
      await mouseDrag(prizeCrop, { x: prizeCrop.x - 36, y: prizeCrop.y - 24 });
      await run('document.querySelector("#awardsCropSave").click()');
      await wait('!document.querySelector("#awardsCrop").open && document.querySelector("#awardsPicker").open');
      assert.equal(await run('Boolean(document.querySelector("#awardsPickerSelection img"))'), true);
      await run('setControl("#awardsPrizeRecipient", "久远寺有珠", "input")');
      await run('document.querySelector("#awardsPickerForm").requestSubmit()');
      await wait('readDraft()?.prizes[2]?.image?.startsWith("data:image/webp")');
      assert.equal(await run('Boolean(readDraft().prizes[2].imageCrops && Number.isFinite(readDraft().prizes[2].imageCrops.zoom))'), true,
        'prize image crop should persist');
      assert.deepEqual(await run('[readDraft().prizes[2].work, readDraft().prizes[2].recipient]'), [null, '久远寺有珠']);
      assert.equal(await run('Boolean(document.querySelector("[data-card=prize-2] .awards-cover img"))'), true);
      assert.equal(await run('Boolean(document.querySelector("[data-card=prize-2] .awards-prize-work"))'), false);
      // 再打开可移除奖项图片，退回纯文本奖项；随后再传一张，保证导出仍覆盖奖项图片分支
      await run('document.querySelector("[data-card=prize-2] .awards-card-edit").click()');
      await wait('document.querySelector("#awardsPicker").open');
      assert.equal(await run('document.querySelector("#awardsPrizeImageClear").hidden'), false);
      await run('document.querySelector("#awardsPrizeImageClear").click()');
      assert.equal(await run('Boolean(document.querySelector("#awardsPickerSelection img"))'), false);
      await run('document.querySelector("#awardsPickerForm").requestSubmit()');
      await wait('readDraft()?.prizes[2]?.image === ""');
      await run('document.querySelector("[data-card=prize-2] .awards-card-edit").click()');
      await wait('document.querySelector("#awardsPicker").open');
      await run('uploadPrizeImage()');
      await wait('document.querySelector("#awardsPickerSelection img")?.naturalWidth > 0');
      await run('document.querySelector("#awardsPickerForm").requestSubmit()');
      await wait('readDraft()?.prizes[2]?.image?.startsWith("data:image/webp")');
    }
    await wait('[...document.querySelectorAll("#awardsRanks .awards-rank")].every(card => !card.getAnimations().some(animation => animation.playState === "running"))');
    const podium = await rect('#awardsRanks');
    const first = await rect('[data-card=rank-0]');
    const second = await rect('[data-card=rank-1]');
    const third = await rect('[data-card=rank-2]');
    assert.ok(first.width === podium.width && second.y === third.y && second.y > first.y + first.height && third.x > second.x,
      JSON.stringify({ podium, first, second, third }));
    if (!live) {
      await run('window.scrollTo(0, 0)');
      await run(`(() => {
        const style = document.createElement('style');
        style.id = 'awards-test-no-motion';
        style.textContent = '* { transition-duration: 0s !important; }';
        document.head.append(style);
      })()`);
      const settlePool = async () => {
        // 隐藏窗口里 WAAPI 动画可能不推进，直接把它推到终点再测量
        await run('document.querySelector("#awardsPool")?.getAnimations().forEach(animation => animation.finish())');
        let last = '';
        for (let step = 0; step < 24; step += 1) {
          const box = JSON.stringify(await rect('#awardsPool'));
          if (box === last) return box;
          last = box;
          await new Promise(resolve => setTimeout(resolve, 70));
        }
        return last;
      };
      await run('if (!document.querySelector("#awardsPoolBody").hidden) document.querySelector("#awardsPoolToggle").click()');
      await settlePool();
      // 收起后的药丸可拖动，拖动不会误触展开
      const pillBefore = await rect('#awardsPool');
      assert.ok(pillBefore.height < 60, 'collapsed pool stays a pill');
      const pillCenter = center(pillBefore);
      await mouseDrag(pillCenter, { x: pillCenter.x - 140, y: pillCenter.y + 70 });
      const pillAfter = await rect('#awardsPool');
      assert.ok(pillAfter.x < pillBefore.x - 90 && pillAfter.y > pillBefore.y + 40,
        JSON.stringify({ pillBefore, pillAfter }));
      assert.equal(await run('document.querySelector("#awardsPoolBody").hidden'), true, 'pill drag should not expand');
      assert.equal(await run('Boolean(JSON.parse(localStorage.getItem("vnfest:galgame-floating-pool:awards:pill"))?.x)'), true,
        'pill position should persist');
      // 真实鼠标点击药丸仍能展开（pointer capture 不能吞掉 click）
      const pillClick = center(pillAfter);
      await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...pillClick });
      await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', buttons: 1, clickCount: 1, ...pillClick });
      await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', buttons: 0, clickCount: 1, ...pillClick });
      await settlePool();
      assert.equal(await run('document.querySelector("#awardsPoolBody").hidden'), false, 'pill click should expand');
      await run('document.querySelector("#awardsPoolToggle").click()');
      await settlePool();
      const paper = await rect('#awardsPaper');
      await run('document.querySelector("#awardsOpenWorks").click()');
      assert.deepEqual(await rect('#awardsPaper'), paper);
      await settlePool();
      const initial = await rect('#awardsPool');
      const handle = center(await rect('#awardsPool .tool-float-move'));
      await mouseDrag(handle, { x: handle.x - 100, y: handle.y + 38 });
      const moved = await rect('#awardsPool');
      assert.ok(moved.x < initial.x - 70 && moved.y > initial.y + 20,
        JSON.stringify({ initial, handle, moved }));
      const resize = center(await rect('#awardsPool .tool-float-left'));
      await mouseDrag(resize, { x: resize.x - 60, y: resize.y + 30 });
      const resized = await rect('#awardsPool');
      assert.ok(resized.width > moved.width + 40 && resized.height > moved.height + 20);
      await run('document.querySelector("#awardsPoolToggle").click(); document.querySelector("#awardsPoolToggle").click()');
      await settlePool();
      assert.deepEqual(await rect('#awardsPool'), resized);
      assert.deepEqual(await rect('#awardsPaper'), paper);
      await run('setControl("#awardsPoolQuery", "手动录入", "input")');
      assert.equal(await run('document.querySelectorAll("#awardsPoolGrid .awards-work-tile").length'), 1);
      await run('document.querySelector("[data-card=prize-1]").scrollIntoView({ block: "center" })');
      await mouseDrag(center(await rect('#awardsPoolGrid .awards-work-tile')), center(await rect('[data-card=prize-1]')));
      assert.equal(await run('readDraft().prizes[1].note'), '保留这段评语');
      await run('setControl("#awardsPoolQuery", "星空回声", "input")');
      await mouseDrag(center(await rect('#awardsPoolGrid .awards-work-tile')), center(await rect('[data-card=prize-1]')));
      assert.deepEqual(await run('[readDraft().prizes[1].work === workIds[0], readDraft().prizes[1].note]'), [true, '保留这段评语']);
      await run('document.querySelector("[data-card=prize-1] .awards-card-edit").click(); pick(workIds[3]); savePicker();');
      await run('document.querySelector("#awardsPoolToggle").click()');
      await run('document.querySelector("[data-card=prize-0]").scrollIntoView({ block: "center" })');
      await mouseDrag(center(await rect('[data-card=prize-0] .awards-prize-sort')), center(await rect('[data-card=prize-1]')));
      assert.deepEqual(await run('readDraft().prizes.map(prize => prize.name)'), ['年度配乐', '最佳剧本', '最佳角色']);
      await run('document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true }))');
      assert.deepEqual(await run('readDraft().prizes.map(prize => prize.name)'), ['最佳剧本', '年度配乐', '最佳角色']);
    }
    assert.equal(await run('readDraft().decoration'), 'book');
    await run('rank(1, workIds[1]); window.scrollTo(0, 0)');
    // 图片裁剪走「卡片编辑（二级弹窗）→ 编辑图片（三级弹窗）」
    const cropReady = await run('Boolean(document.querySelector("[data-card=prize-0] .awards-cover img"))');
    if (cropReady) {
      await run('document.querySelector("[data-card=prize-0] .awards-card-edit").click()');
      await wait('document.querySelector("#awardsPicker").open');
      assert.equal(await run('document.querySelector("#awardsPickerCrop").disabled'), false);
      await run('document.querySelector("#awardsPickerCrop").click()');
      await wait('document.querySelector("#awardsCrop").open');
      const cropCenter = center(await rect('#awardsCropViewport'));
      await mouseDrag(cropCenter, { x: cropCenter.x - 60, y: cropCenter.y - 30 });
      await run('document.querySelector("#awardsCropSave").click()');
      await wait('!document.querySelector("#awardsCrop").open');
      await new Promise(resolve => setTimeout(resolve, 600));
      const storedCrops = await run('JSON.stringify((readDraft().works.find(work => work.id === readDraft().prizes[0].work) || {}).crops || {})');
      assert.ok(storedCrops.includes('prize'), 'Picker crop should store the prize crop');
      await run('document.querySelector("#awardsPickerClose").click()');
    }
    await screenshot('desktop');

    if (!live) await run('Object.defineProperty(document.fonts, "ready", { value: new Promise(() => {}) }); void 0;');
    await run('document.querySelector("#awardsExportPng").click()');
    await wait('document.querySelector("#awardsPreviewPages img")?.naturalWidth === 1560');
    assert.equal(await run('renderedCovers[0]'), 6, 'All assigned covers should reach the image renderer');
    assert.equal(await run('exportPodiumAligned'), true);
    if (screenshotDir) {
      const png = await run(`fetch(document.querySelector('#awardsPreviewPages img').src)
        .then(response => response.blob()).then(blob => new Promise(resolve => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result.split(',')[1]);
          reader.readAsDataURL(blob);
        }))`);
      fs.writeFileSync(path.join(screenshotDir, 'export.png'), Buffer.from(png, 'base64'));
    }
    assert.equal(await run(`
      (async () => {
        const img = document.querySelector('#awardsPreviewPages img');
        const bitmap = await createImageBitmap(await (await fetch(img.src)).blob());
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(bitmap, 0, 0);
        const pixel = [...ctx.getImageData(heroPixel.x, heroPixel.y, 1, 1).data];
        const includedCover = pixel[1] > 140 && pixel[0] < 55 && pixel[2] < 150;
        const headerArt = ctx.getImageData(artPixelBox.x, artPixelBox.y, artPixelBox.w, artPixelBox.h).data;
        const colorfulPixels = headerArt.filter((channel, offset) =>
          offset % 4 === 0 && channel < 235 && Math.abs(headerArt[offset + 2] - headerArt[offset + 1]) > 12);
        return includedCover && colorfulPixels.length > 100;
      })()
    `), true, 'PNG should contain the uploaded green cover on the first-place card');
    await screenshot('png-preview');
    await run(`
      document.querySelector('#awardsPreviewPages button').click();
      document.querySelector('#awardsPreview [data-awards-close]').click();
      document.querySelector('#awardsExportJson').click();
    `);
    const exported = await run('downloads.at(-1).data.then(blob => blob.text()).then(JSON.parse)');
    assert.equal(exported.works.length, 4);
    assert.equal(exported.decoration, 'book');
    const invalid = { ...exported, ranks: ['missing', null, null] };
    await run('loadAwardJson(' + JSON.stringify(invalid) + ')');
    await wait('document.querySelector("#awardsStatus").hasAttribute("data-error")');
    assert.deepEqual(await run('readDraft().ranks'), exported.ranks);

    if (!live) {
      const missing = { ...exported, works: exported.works.map((work, index) => index === 0 ? { ...work, image: '' } : work) };
      await run('loadAwardJson(' + JSON.stringify(missing) + ')');
      await wait('readDraft().works[0].image === ""');
      await run('document.querySelector("#awardsOpenCollectionDirect").click()');
      await wait('document.querySelector("#awardsCollectionStatus").textContent.includes("请先登录")');
      await run('authScenario = "unbound"; document.querySelector("#awardsCollectionBack").click(); document.querySelector("#awardsOpenCollection").click(); void 0');
      await wait('document.querySelector("#awardsCollectionStatus").textContent.includes("绑定 Bangumi")');
      await run('authScenario = "bound"; failCollection = true; document.querySelector("#awardsCollectionBack").click(); document.querySelector("#awardsOpenCollection").click(); void 0');
      await wait('!document.querySelector("#awardsCollectionRetry").hidden');
      await run('failCollection = false; document.querySelector("#awardsCollectionRetry").click()');
      await wait('document.querySelectorAll("#awardsCollectionRows input").length === 100 && !document.querySelector("#awardsCollectionMore").disabled');
      assert.match(await run('document.querySelector("#awardsCollectionStatus").textContent'), /100 \/ 314/);
      assert.equal(await run('document.querySelector("#awardsCollectionSelection").textContent'), '已选 100 部');
      assert.equal(await run('getComputedStyle(document.querySelector("#awardsCollectionRows")).gridTemplateColumns.split(" ").length'), 3);
      assert.equal(await run('document.querySelector("#awardsCollectionRows").clientHeight > 450'), true);
      await screenshot('collection-desktop');
      win.setContentSize(390, 844);
      await wait('innerWidth === 390 && getComputedStyle(document.querySelector("#awardsCollectionRows")).gridTemplateColumns.split(" ").length === 1');
      assert.equal(await run('document.querySelector(".awards-collection-footer").getBoundingClientRect().bottom <= innerHeight'), true);
      win.setContentSize(1440, 1000);
      await run('document.querySelector("#awardsCollectionClear").click(); document.querySelector("#awardsCollectionRows input").click(); document.querySelector("#awardsCollectionMore").click()');
      await wait('document.querySelectorAll("#awardsCollectionRows input").length === 200 && !document.querySelector("#awardsCollectionLoadAll").disabled');
      await run('document.querySelector("#awardsCollectionLoadAll").click()');
      await wait('document.querySelectorAll("#awardsCollectionRows input").length === 314 && document.querySelector("#awardsCollectionLoadAll").hidden');
      assert.equal(await run('document.querySelector("#awardsCollectionSelection").textContent'), '已选 1 部');
      assert.deepEqual(await run('providerRequests.filter(request => request.source === "collection").map(({offset, limit}) => [offset, limit])'), [[0, 100], [100, 100], [200, 100], [300, 100]]);
      await run('document.querySelector("#awardsCollectionSelectAll").click(); document.querySelector("#awardsCollectionRows .awards-result:last-child input").click()');
      assert.equal(await run('document.querySelector("#awardsCollectionSelection").textContent'), '已选 313 部');
      await run('document.querySelector("#awardsCollectionConfirm").click()');
      await wait('readDraft().works.length === 316 && !!readDraft().works[0].image');
      assert.match(await run('document.querySelector("#awardsSearchStatus").textContent'), /补齐 1 张封面/);
      console.log('Loaded 314 collection entries and added 312 new candidates in one import.');
      await run('document.querySelector("#awardsOpenCollection").click()');
      await wait('document.querySelectorAll("#awardsCollectionRows input:disabled").length === 100');
      assert.equal(await run('document.querySelector("#awardsCollectionSelection").textContent'), '已选 0 部');
      await run('document.querySelector("#awardsCollectionBack").click()');
      await run(`(async () => {
        const input = document.querySelector('#awardsReplacementCover');
        input.click = () => {};
        document.querySelector('#awardsWorkList .awards-result-actions button').click();
        delete input.click;
        const blob = await (await fetch('./assets/awards-book.png')).blob();
        const files = new DataTransfer();
        files.items.add(new File([blob], 'replacement.png', { type: 'image/png' }));
        input.files = files.files;
        input.dispatchEvent(new Event('change'));
      })()`);
      await wait('document.querySelector("#awardsCrop").open');
      await run('document.querySelector("#awardsCropSave").click()');
      await wait('readDraft().works[0].image.startsWith("data:image/webp")');
      await run('document.querySelector("#awardsWorksDialog [data-awards-close]").click()');
      const long = {
        ...exported, year: exported.year - 1,
        works: exported.works.map((work, index) => index === 2
          ? { ...work, image: base + '/missing-awards-cover.png' }
          : work),
        prizes: Array.from({ length: 26 }, (_, index) => ({
          ...exported.prizes[1],
          name: '自定义分项奖 ' + (index + 1),
          note: '评语和颁奖理由。'.repeat(8)
        }))
      };
      long.prizes[24] = { name: '留空的奖项', work: null, recipient: '', note: '' };
      long.prizes[25] = { name: '只填获奖对象', work: null, recipient: '独立曲目', note: '没有关联作品也要显示' };
      delete long.decoration;
      await run('loadAwardJson(' + JSON.stringify(long) + ')');
      await wait('document.querySelectorAll("#awardsCategories .awards-prize").length === 26');
      assert.equal(await run('readDraft().decoration'), 'trophy');
      await wait('!document.querySelector(".awards-rank[data-rank=\'3\'] img")');
      assert.ok(await run('document.querySelector(".awards-rank[data-rank=\'3\'] .awards-cover span").textContent'));
      assert.match(await run('confirmed.at(-1)'), new RegExp(String(long.year)));
      await run('document.querySelector("#awardsExportPng").click()');
      await wait('document.querySelector("#awardsPreviewPages img")?.naturalHeight > 0', 65000);
      assert.equal(await run('document.querySelectorAll("#awardsPreviewPages img").length'), 1);
      assert.deepEqual(await run('exportedPrizes'), long.prizes.filter((_, index) => index !== 24).map(prize => prize.name));
      const count = await run('downloads.length');
      await run('document.querySelector("#awardsPreviewPages button").click()');
      assert.equal(await run('downloads.at(-1).name'), 'galgame-awards-' + long.year + '.png');
      assert.equal(await run('downloads.length'), count + 1);
      assert.equal(await run('downloads.at(-1).data.then(blob => blob.type)'), 'image/png');
      assert.equal(await run(`(async () => {
        const full = await createImageBitmap(await downloads.at(-1).data);
        const title = lastPrizeTitle;
        if (title.y + title.height > full.height) return false;
        const canvas = document.createElement('canvas');
        canvas.width = title.width;
        canvas.height = title.height;
        const context = canvas.getContext('2d');
        context.drawImage(full, title.x, title.y, title.width, title.height, 0, 0, title.width, title.height);
        const pixels = context.getImageData(0, 0, title.width, title.height).data;
        return pixels.some((value, index) => index % 4 === 0 && value < 180);
      })()`), true, 'The final text-only award title should be visible in the saved PNG');
      await run('document.querySelector("#awardsPreview [data-awards-close]").click()');
      console.log('Long board exported one complete PNG, including the final text-only award.');
    }

    win.setContentSize(390, 844);
    await win.loadURL(base + '/tools/GalgameTool/?awards-mobile=1#awards');
    await wait('document.querySelectorAll("#awardsRanks .awards-card-edit").length === 3');
    assert.deepEqual(await run('JSON.parse(localStorage.getItem("vnfest:galgame-awards:" + document.querySelector("#awardsYear").value)).ranks'), exported.ranks);
    assert.equal(await run('document.documentElement.scrollWidth <= innerWidth'), true);
    assert.equal(await run('JSON.parse(localStorage.getItem("vnfest:galgame-awards:" + document.querySelector("#awardsYear").value)).decoration'), 'book');
    assert.equal(await run('document.querySelectorAll("#awardsCategories .awards-prize").length'), 3);
    assert.equal(await run('getComputedStyle(document.querySelector(".awards-podium")).gridTemplateColumns.split(" ").length'), 2);
    const theme = await run('document.documentElement.dataset.theme');
    await run('document.querySelector("#themeToggle").click()');
    await wait('document.documentElement.dataset.theme !== ' + JSON.stringify(theme));
    await new Promise(resolve => setTimeout(resolve, 350));
    await screenshot('mobile-light');
    await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }]
    });
    await run('document.querySelector("[data-card=rank-0] .awards-card-edit").click()');
    assert.equal(await run('document.activeElement.id'), 'awardsPickerQuery');
    assert.equal(await run('document.querySelector("#awardsPicker").getAnimations().length'), 0);
    await run('document.querySelector("#awardsPickerClose").click()');
    assert.equal(await run('document.activeElement.closest("[data-card]").dataset.card'), 'rank-0');
    if (!live) {
      await run('document.querySelector("#awardsOpenWorks").click(); document.querySelector("[data-card=rank-0]").scrollIntoView({ block: "start" })');
      const drawer = await rect('#awardsPool');
      assert.ok(drawer.width >= 380 && drawer.y + drawer.height <= 845);
      const start = center(await rect('#awardsPoolGrid .awards-work-drag-handle'));
      const target = await rect('[data-card=rank-0]');
      const end = { x: Math.round(target.x + target.width / 2), y: Math.round(Math.max(85, target.y + 75)) };
      assert.ok(end.y < drawer.y);
      await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
      await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
      for (const fraction of [.3, .65, 1]) {
        await cdp('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{
          x: start.x + (end.x - start.x) * fraction, y: start.y + (end.y - start.y) * fraction
        }] });
      }
      await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      assert.equal(await run(`(() => {
        const draft = JSON.parse(localStorage.getItem('vnfest:galgame-awards:' + document.querySelector('#awardsYear').value));
        return draft.ranks[0] === draft.works[0].id;
      })()`), true, 'Touch handle should drag a candidate into the first rank');
      await cdp('Emulation.setTouchEmulationEnabled', { enabled: false });
      await run('document.querySelector("#awardsPoolToggle").click()');
    }
    assert.equal(await run('location.hash'), '#awards');
    for (const tool of ['resume', 'meme', 'tier', 'awards']) {
      await run('document.querySelector("button[data-tool-view=' + tool + ']").click()');
      await wait('document.body.dataset.toolView === ' + JSON.stringify(tool));
      assert.equal(await run('document.querySelectorAll(".tool-view:not([hidden])").length'), 1);
      if (tool === 'tier') {
        assert.equal(await run('getComputedStyle(document.querySelector(".main-content")).paddingTop'), '0px',
          'The mobile Tier view should not reserve extra space for the in-flow top bar');
        await run('document.querySelector("#tierAddCard").click()');
        await wait('!document.querySelector("#tierPoolBody").hidden && document.activeElement.id === "tierSearchInput"');
      }
    }
    if (!live) {
      await run(`
        document.querySelector('#awardsYear').value = ${exported.year - 1};
        document.querySelector('#awardsYearForm').requestSubmit();
      `);
      assert.equal(await run('document.querySelectorAll("#awardsCategories .awards-prize").length'), 26);

      await run(`localStorage.setItem('vnfest_galgame_tier_data:guest', JSON.stringify({
        schema_version: 1,
        board: { title: '浮窗回归', rows: [{ id: 'first', label: 'S' }, { id: 'second', label: 'A' }], unranked: [
          { id: 'tier-probe', title: '候选素材', image: new URL('./assets/awards-book.png', location.href).href }
        ] }, settings: { cardSize: 'sm', showTitles: true }
      }))`);
      win.setContentSize(1440, 1000);
      await win.loadURL(base + '/tools/GalgameTool/?floating-tier=1#tier');
      await wait('!!document.querySelector("#tierUnrankedGrid [data-card-id=tier-probe]")');
      const tierPaper = await rect('#tierBoard');
      await run('if (document.querySelector("#tierPoolBody").hidden) document.querySelector("#tierPoolToggle").click()');
      assert.deepEqual(await rect('#tierBoard'), tierPaper);
      const tierPool = await rect('.tier-pool-row');
      const tierHandle = center(await rect('.tier-pool-row .tool-float-move'));
      await mouseDrag(tierHandle, { x: tierHandle.x - 90, y: tierHandle.y + 35 });
      const tierMoved = await rect('.tier-pool-row');
      assert.ok(tierMoved.x < tierPool.x - 60 && tierMoved.y > tierPool.y + 20);
      const tierHandleSize = center(await rect('.tier-pool-row .tool-float-right'));
      await mouseDrag(tierHandleSize, { x: tierHandleSize.x + 50, y: tierHandleSize.y - 30 });
      const tierResized = await rect('.tier-pool-row');
      assert.ok(tierResized.width > tierMoved.width + 25 && tierResized.height < tierMoved.height - 15);
      assert.deepEqual(await rect('#tierBoard'), tierPaper);
      await run(`(() => {
        const card = document.querySelector('#tierUnrankedGrid [data-card-id=tier-probe]');
        const row = document.querySelector('.tier-row');
        const dataTransfer = new DataTransfer();
        card.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer }));
        row.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
      })()`);
      await wait('!!document.querySelector(".tier-row [data-card-id=tier-probe]")');
      await run(`
        document.querySelector('.tier-row [data-card-id=tier-probe]').dispatchEvent(
          new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      `);
      await wait('!!document.querySelector(".tier-row[data-row-id=second] [data-card-id=tier-probe]")');
      await run(`(() => {
        const card = document.querySelector('.tier-row [data-card-id=tier-probe]');
        const dataTransfer = new DataTransfer();
        card.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer }));
        document.querySelector('#tierUnrankedPanel').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
      })()`);
      await wait('!!document.querySelector("#tierUnrankedGrid [data-card-id=tier-probe]")');
      win.setContentSize(1060, 690);
      await wait(`(() => {
        const box = document.querySelector('.tier-pool-row').getBoundingClientRect();
        return innerWidth === 1060 && innerHeight === 690 && box.right <= innerWidth && box.bottom <= innerHeight;
      })()`);
      const fitted = await rect('.tier-pool-row');
      assert.ok(fitted.x + fitted.width <= 1060 && fitted.y + fitted.height <= 690);
      assert.ok(fitted.x >= 232);
      win.setContentSize(1440, 1000);
      await wait('innerWidth === 1440 && innerHeight >= 950');
      await win.loadURL(base + '/tools/GalgameTool/?floating-restore=1#tier');
      await wait('!!document.querySelector("#tierUnrankedGrid [data-card-id=tier-probe]")');
      await run('if (document.querySelector("#tierPoolBody").hidden) document.querySelector("#tierPoolToggle").click()');
      await wait('innerWidth === 1440 && document.querySelector(".tier-pool-row").getBoundingClientRect().x === ' + tierResized.x);
      assert.deepEqual(await rect('.tier-pool-row'), tierResized);
      await run(`(() => {
        window.confirm = () => true;
        const file = new File([JSON.stringify({ board: { title: '导入的 Tier 表', rows: [
          { id: 'first', label: 'S', cards: [{ id: 'imported-card', title: '导入素材' }] }
        ] } })], 'test-tier.json', { type: 'application/json' });
        const transfer = new DataTransfer();
        transfer.items.add(file);
        const input = document.querySelector('#tierJsonInput');
        input.files = transfer.files;
        input.dispatchEvent(new Event('change'));
      })()`);
      await wait('!!document.querySelector(".tier-row [data-card-id=imported-card]")');
      await run(`(() => {
        const renderer = window.html2canvas;
        window.tierCaptureHasPool = null;
        window.html2canvas = (target, options) => {
          tierCaptureHasPool = !!target.querySelector('.tool-floating-pool');
          return renderer(target, options);
        };
        window.savedTierPng = '';
        HTMLAnchorElement.prototype.click = function () { if (this.download) savedTierPng = this.download; };
        document.querySelector('#tierSaveImage').click();
      })()`);
      await wait('savedTierPng === "galgame-tier-board.png"', 45000);
      assert.equal(await run('tierCaptureHasPool'), false);
      console.log('Award and Tier floating panels moved and resized without changing board geometry.');
    }
    console.log((live ? 'Live' : 'Local') + ' annual awards browser checks passed.');
  } catch (error) {
    console.error(error);
    await screenshot('failure');
    app.exit(1);
  } finally {
    win.destroy();
    app.quit();
  }
});
