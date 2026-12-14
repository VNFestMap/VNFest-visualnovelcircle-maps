(() => {
  'use strict';

  const desktop = matchMedia('(min-width: 901px)');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const gutter = 12;

  function bounds() {
    const sidebar = document.querySelector('.tool-sidebar')?.getBoundingClientRect();
    const topbar = document.querySelector('.vn-topbar')?.getBoundingClientRect();
    return {
      left: Math.max(0, sidebar?.right || 0) + gutter,
      top: Math.max(0, topbar?.bottom || 0) + gutter,
      right: document.documentElement.clientWidth - gutter,
      bottom: document.documentElement.clientHeight - gutter
    };
  }

  function fit(rect, area) {
    const availableWidth = Math.max(1, area.right - area.left);
    const availableHeight = Math.max(1, area.bottom - area.top);
    const width = clamp(rect.width, Math.min(252, availableWidth), availableWidth);
    const height = clamp(rect.height, Math.min(220, availableHeight), availableHeight);
    return {
      width,
      height,
      x: clamp(rect.x, area.left, Math.max(area.left, area.right - width)),
      y: clamp(rect.y, area.top, Math.max(area.top, area.bottom - height))
    };
  }

  function mount(panel, name, header, options = {}) {
    const storageKey = 'vnfest:galgame-floating-pool:' + name;
    const pillKey = storageKey + ':pill';
    const initialWidth = options.width || 320;
    let saved;
    let savedPill;
    try {
      const value = JSON.parse(localStorage.getItem(storageKey));
      if (value && ['x', 'y', 'width', 'height'].every(key => Number.isFinite(value[key]))) saved = value;
      const pill = JSON.parse(localStorage.getItem(pillKey));
      if (pill && Number.isFinite(pill.x) && Number.isFinite(pill.y)) savedPill = pill;
    } catch (_) { /* Use the default placement. */ }
    let open = false;
    let current;
    let pillTimer;
    let pillGesture;

    function render(rect) {
      current = rect;
      panel.style.setProperty('--float-left', rect.x + 'px');
      panel.style.setProperty('--float-top', rect.y + 'px');
      panel.style.setProperty('--float-width', rect.width + 'px');
      panel.style.setProperty('--float-height', rect.height + 'px');
    }

    // 药丸也有明确宽高，收起后位置才稳定；测量时先把变量放回默认。
    function measurePill() {
      if (open || !desktop.matches) return;
      panel.style.setProperty('--pill-width', 'auto');
      panel.style.setProperty('--pill-height', 'auto');
      panel.style.removeProperty('--pill-left');
      panel.style.removeProperty('--pill-top');
      const rect = panel.getBoundingClientRect();
      const area = bounds();
      panel.style.setProperty('--pill-width', Math.ceil(rect.width) + 'px');
      panel.style.setProperty('--pill-height', Math.ceil(rect.height) + 'px');
      const target = savedPill
        ? fit({ ...savedPill, width: rect.width, height: rect.height }, area)
        : { x: rect.left, y: rect.top };
      panel.style.setProperty('--pill-left', Math.round(target.x) + 'px');
      panel.style.setProperty('--pill-top', Math.round(target.y) + 'px');
    }

    function rememberPill() {
      const rect = panel.getBoundingClientRect();
      savedPill = { x: Math.round(rect.left), y: Math.round(rect.top) };
      try { localStorage.setItem(pillKey, JSON.stringify(savedPill)); } catch (_) { /* Keep the session placement. */ }
    }

    function layout(refreshPill = true) {
      if (!desktop.matches || panel.closest('[hidden]')) return;
      const area = bounds();
      const initial = {
        x: area.right - initialWidth, y: area.top, width: initialWidth,
        height: Math.min(640, (area.bottom - area.top) * .78)
      };
      render(fit(saved || initial, area));
      if (!open && refreshPill) measurePill();
    }

    function remember(rect) {
      saved = rect;
      try { localStorage.setItem(storageKey, JSON.stringify(rect)); } catch (_) { /* Keep the session placement. */ }
    }

    function adjust(start, kind, dx, dy) {
      const area = bounds();
      if (kind === 'move') return fit({ ...start, x: start.x + dx, y: start.y + dy }, area);
      const right = start.x + start.width;
      const availableWidth = kind === 'left' ? right - area.left : area.right - start.x;
      const availableHeight = area.bottom - start.y;
      const width = clamp(start.width + (kind === 'left' ? -dx : dx), Math.min(252, availableWidth), availableWidth);
      const height = clamp(start.height + dy, Math.min(220, availableHeight), availableHeight);
      return { x: kind === 'left' ? right - width : start.x, y: start.y, width, height };
    }

    function bindHandle(handle, kind) {
      let gesture;
      handle.addEventListener('pointerdown', event => {
        if (!desktop.matches || !open || !event.isPrimary || event.button !== 0 || !current) return;
        gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, rect: current };
        panel.classList.add('is-float-dragging');
        handle.setPointerCapture(event.pointerId);
      });
      window.addEventListener('pointermove', event => {
        if (gesture?.id !== event.pointerId || !desktop.matches || !open) return;
        render(adjust(gesture.rect, kind, event.clientX - gesture.x, event.clientY - gesture.y));
      });
      window.addEventListener('pointerup', event => {
        if (gesture?.id !== event.pointerId) return;
        if (desktop.matches && open) remember(current);
        gesture = undefined;
        panel.classList.remove('is-float-dragging');
      });
      const cancel = event => {
        if (!gesture || (event.pointerId !== undefined && event.pointerId !== gesture.id)) return;
        gesture = undefined;
        panel.classList.remove('is-float-dragging');
        layout();
      };
      handle.addEventListener('lostpointercapture', cancel);
      window.addEventListener('pointercancel', cancel);
      window.addEventListener('blur', cancel);
      handle.addEventListener('keydown', event => {
        const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
        if (!direction || !desktop.matches || !open || !current) return;
        event.preventDefault();
        const step = event.shiftKey ? 40 : 12;
        const rect = adjust(current, kind, direction[0] * step, direction[1] * step);
        render(rect);
        remember(rect);
      });
    }

    function handle(kind, label) {
      const node = document.createElement('button');
      node.type = 'button';
      node.className = 'tool-float-handle tool-float-' + kind;
      node.dataset.buttonShape = 'keep';
      node.title = label;
      node.setAttribute('aria-label', label + '，也可使用方向键');
      bindHandle(node, kind);
      return node;
    }

    // 收起后的药丸也能拖动：超过 6px 才算拖动，否则仍按点击展开。
    // 注意：pointerdown 时不要 setPointerCapture，否则 click 会落到 header 上，
    // 药丸就"点不开"了；只有真正开始拖动后才捕获指针。
    function bindPillDrag() {
      let suppressClick = false;
      header.addEventListener('pointerdown', event => {
        if (open || !desktop.matches || !event.isPrimary || event.button !== 0) return;
        const rect = panel.getBoundingClientRect();
        pillGesture = { id: event.pointerId, x: event.clientX, y: event.clientY, left: rect.left, top: rect.top, moved: false };
      });
      window.addEventListener('pointermove', event => {
        if (pillGesture?.id !== event.pointerId || open) return;
        const dx = event.clientX - pillGesture.x;
        const dy = event.clientY - pillGesture.y;
        if (!pillGesture.moved && Math.hypot(dx, dy) < 6) return;
        if (!pillGesture.moved) {
          pillGesture.moved = true;
          try { header.setPointerCapture(event.pointerId); } catch (_) { /* Drag without capture. */ }
          panel.classList.add('is-pill-dragging');
        }
        event.preventDefault();
        const area = bounds();
        const width = panel.offsetWidth;
        const height = panel.offsetHeight;
        const x = clamp(pillGesture.left + dx, area.left, Math.max(area.left, area.right - width));
        const y = clamp(pillGesture.top + dy, area.top, Math.max(area.top, area.bottom - height));
        panel.style.setProperty('--pill-left', Math.round(x) + 'px');
        panel.style.setProperty('--pill-top', Math.round(y) + 'px');
      });
      const end = event => {
        if (pillGesture?.id !== event.pointerId) return;
        const moved = pillGesture.moved;
        pillGesture = undefined;
        panel.classList.remove('is-pill-dragging');
        if (!moved) return;
        rememberPill();
        suppressClick = true;
        setTimeout(() => { suppressClick = false; }, 0);
      };
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', end);
      header.addEventListener('click', event => {
        if (!suppressClick) return;
        event.preventDefault();
        event.stopImmediatePropagation();
      }, true);
    }

    header.prepend(handle('move', '拖动素材窗口'));
    panel.append(handle('left', '从左下调整窗口大小'), handle('right', '从右下调整窗口大小'));
    bindPillDrag();
    window.addEventListener('resize', layout);
    desktop.addEventListener('change', layout);
    window.addEventListener('vnfest-tool-viewchange', () => requestAnimationFrame(layout));
    layout();

    return {
      setOpen(next) {
        if (open === next) return;
        open = next;
        panel.classList.toggle('is-open', open);
        // 收起时先让过渡跑完再重测药丸尺寸，否则测量会瞬间跳尺寸、吃掉动画
        layout(open);
        clearTimeout(pillTimer);
        if (!open) pillTimer = setTimeout(measurePill, 300);
        // 动画只做一次轻量淡入，尺寸直接切换，简单利落
        if (open && !reducedMotion.matches) {
          panel.animate([
            { opacity: 0, transform: 'scale(.97)' },
            { opacity: 1, transform: 'none' }
          ], { duration: 150, easing: 'ease-out' });
        }
      },
      // 内容（如数量徽标）变化后重测药丸尺寸，保证收起动画落点正确。
      refresh() {
        layout();
      }
    };
  }

  window.toolFloatingPool = { mount };
})();
