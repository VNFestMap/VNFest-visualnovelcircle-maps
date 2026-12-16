/* Normalize first-party page headers without replacing page-specific behavior. */
(function () {
  'use strict';

  var path = window.location.pathname || '';
  if (/\/(?:user-v2\.html|canvas-design\.html|docs|Game|club-operation-portrait|tools\/pdf-reader|node_modules)(?:\/|$)/i.test(path)) return;

  // Keep links into the protected space hidden until the shared auth endpoint
  // confirms a member-level identity. The space page itself owns its React
  // access gate, so internal navigation is not altered here.
  function gateSpaceEntries() {
    if (/^\/column(?:\/|$)/i.test(path)) return;
    var hierarchy = { visitor: 0, external: 0.5, member: 1, manager: 2, representative: 3, super_admin: 4 };
    var entries = Array.prototype.filter.call(document.querySelectorAll('a[href]'), function (node) {
      try {
        var target = new URL(node.getAttribute('href'), window.location.href).pathname;
        return /^\/column(?:\/|$)/i.test(target);
      } catch (_) {
        return false;
      }
    });
    if (!entries.length) return;
    entries.forEach(function (entry) {
      entry.setAttribute('data-space-entry', 'true');
      entry.style.display = 'none';
      entry.setAttribute('aria-hidden', 'true');
    });
    fetch('/api/auth.php?action=me', { credentials: 'same-origin' })
      .then(function (response) { return response.json(); })
      .then(function (data) {
        var level = data && data.logged_in && data.user ? (hierarchy[data.user.role] || 0) : 0;
        (data && data.memberships || []).forEach(function (membership) {
          if (membership.status === 'active') level = Math.max(level, hierarchy[membership.role] || 0);
        });
        var allowed = Boolean(data && data.logged_in && level >= hierarchy.member);
        entries.forEach(function (entry) {
          entry.style.display = allowed ? '' : 'none';
          entry.setAttribute('aria-hidden', allowed ? 'false' : 'true');
        });
      })
      .catch(function () { /* fail closed: keep space links hidden */ });
  }

  gateSpaceEntries();

  var headerSelectors = [
    '[data-page-header]',
    '.starmap-topbar',
    '.topbar',
    '.poster-header',
    '.wiki-header',
    '.guide-header',
    '.admin-topbar',
    '.top-header',
    '.mh-topbar',
    '.md-topbar',
    '.mb-topbar'
  ];
  var root = document.querySelector(headerSelectors.join(','));
  var hadHeader = Boolean(root);

  function clean(value) {
    return String(value || '').replace(/\s+/g, ' ').trim();
  }

  function pageName() {
    var explicit = clean(document.body && document.body.getAttribute('data-page-name'));
    if (explicit) return explicit;
    if (root && root.classList.contains('wiki-header')) {
      if (document.body && document.body.classList.contains('wiki-index-body')) return 'WIKI';
      if (document.querySelector('.wiki-reading-page')) return document.documentElement.lang === 'ja' ? 'サークルWiki' : '同好会维基';
    }
    var heading = root && root.querySelector('h1, [data-page-title], .page-title, .site-title, .guide-header-brand strong');
    var fromHeading = clean(heading && heading.textContent);
    if (fromHeading && !/^VNFest$/i.test(fromHeading)) return fromHeading;
    var fromTitle = clean(document.title)
      .replace(/\s*[-|｜]\s*VNFest.*$/i, '')
      .replace(/^VNFest\s*[-|｜]\s*/i, '');
    return fromTitle || '页面';
  }

  function rootPrefix() {
    var directory = new URL('.', window.location.href).pathname;
    var segments = directory.split('/').filter(Boolean);
    return '../'.repeat(segments.length);
  }

  function brandLogoMarkup() {
    if (typeof window.VNFEST_LOGO_SVG === 'string' && /^\s*<svg[\s>]/i.test(window.VNFEST_LOGO_SVG)) {
      // Current first-party headers own a real h1/content heading, so the brand
      // SVG is exposed as a decorative mark plus a stable accessible name.
      return '<span class="vn-topbar-logo">' + window.VNFEST_LOGO_SVG + '</span>'
        + '<span class="vn-topbar-name vn-topbar-name--sr">VNFest</span>';
    }
    return '<span class="vn-topbar-name">VNFest</span>';
  }

  function makeBrand(label) {
    var brand = document.createElement('a');
    brand.className = 'vn-topbar-brand vn-topbar-brand--svg';
    brand.href = rootPrefix() + 'index.html?guest=1';
    brand.setAttribute('aria-label', '返回地图');
    brand.innerHTML = brandLogoMarkup()
      + '<span class="vn-topbar-divider" aria-hidden="true"></span>'
      + '<span class="vn-topbar-sub"></span>';
    brand.querySelector('.vn-topbar-sub').textContent = label || pageName();
    return brand;
  }

  function brandLogoNode() {
    var slot = document.createElement('span');
    slot.className = 'vn-topbar-logo';
    slot.innerHTML = window.VNFEST_LOGO_SVG;
    return slot;
  }

  // Some manual headers reserve a brand-only slot instead of a text label.
  // Keep the surrounding link and its nested copy, and fill that slot with the
  // canonical SVG before the generic text-matching paths are attempted.
  function fillBrandSlots(container) {
    if (!container || container.querySelector('.vn-topbar-logo svg') || !hasLogo()) return false;
    var slots = Array.prototype.slice.call(container.querySelectorAll(
      '.tool-brand-mark, .brand-mark, .brand-symbol, .brand-logo, .site-logo'
    ));
    var target = slots.find(function (node) { return !node.closest('.vn-topbar-logo'); });
    if (!target) return false;
    target.innerHTML = '';
    target.appendChild(brandLogoNode());
    target.classList.add('vn-topbar-brand--svg');
    return true;
  }

  function hideBrandText(container) {
    Array.prototype.slice.call(container.querySelectorAll('strong, .brand-copy, .brand-name, .brand-text, .header-brand-text')).forEach(function (node) {
      if (node.classList.contains('vn-topbar-logo') || node.closest('.vn-topbar-logo')) return;
      if (node.parentElement && node.parentElement.querySelector('.vn-topbar-logo')) {
        node.className = (node.className ? node.className + ' ' : '') + 'vn-topbar-name--sr';
      }
    });
  }

  function hasLogo() {
    return typeof window.VNFEST_LOGO_SVG === 'string' && /^\s*<svg[\s>]/i.test(window.VNFEST_LOGO_SVG);
  }

  // Replace a textual brand with the canonical SVG without replacing the
  // containing link or any of its real controls/event listeners.
  function applyBrandSvg(container) {
    if (!container || container.querySelector('.vn-topbar-logo svg') || !hasLogo()) return false;
    if (container.querySelector('img, svg.vnf-mark')) return applyBrandPictures(container);
    if (fillBrandSlots(container)) {
      if (!container.querySelector('.vn-topbar-name--sr')) {
        var filledName = document.createElement('span');
        filledName.className = 'vn-topbar-name vn-topbar-name--sr';
        filledName.textContent = 'VNFest';
        container.insertBefore(filledName, container.firstChild);
      }
      return true;
    }
    var name = container.querySelector('.vn-topbar-name');
    if (name && name.textContent.trim() === 'VNFest') {
      name.replaceWith(brandLogoNode());
      container.classList.add('vn-topbar-brand--svg');
    } else if (!container.querySelector('svg.vnf-mark')) {
      var firstText = Array.prototype.slice.call(container.childNodes).find(function (node) {
        return node.nodeType === 3 && /^\s*VNFest\s*$/i.test(node.textContent || '');
      });
      if (firstText) {
        firstText.replaceWith(brandLogoNode());
        container.classList.add('vn-topbar-brand--svg');
      } else {
        var anchor = container.querySelector('a, a.guide-site-link');
        if (anchor && anchor.textContent.trim() === 'VNFest') {
          anchor.replaceWith(brandLogoNode());
          container.classList.add('vn-topbar-brand--svg');
        } else if (container.matches('.wiki-header, .guide-header')) {
          var literal = Array.prototype.slice.call(container.childNodes).find(function (node) {
            return node.nodeType === 3 && /Galgame|VNFest/i.test(node.textContent || '');
          });
          if (literal) {
            literal.replaceWith(brandLogoNode());
            container.classList.add('vn-topbar-brand--svg');
          }
        }
      }
    }
    if (container.querySelector('.vn-topbar-logo')) {
      if (!container.querySelector('.vn-topbar-name--sr')) {
        var hiddenName = document.createElement('span');
        hiddenName.className = 'vn-topbar-name vn-topbar-name--sr';
        hiddenName.textContent = 'VNFest';
        container.insertBefore(hiddenName, container.firstChild);
      }
      hideBrandText(container);
      return true;
    }
    return false;
  }

  // Manual headers use a picture/logo slot or a text brand. Replace only that
  // slot, preserving all sibling copy and action controls.
  function applyBrandPictures(container) {
    if (!container || container.querySelector('.vn-topbar-logo svg') || !hasLogo()) return false;
    if (fillBrandSlots(container)) {
      if (!container.querySelector('.vn-topbar-name--sr')) {
        var filledName = document.createElement('span');
        filledName.className = 'vn-topbar-name vn-topbar-name--sr';
        filledName.textContent = 'VNFest';
        container.insertBefore(filledName, container.firstChild);
      }
      container.classList.add('vn-topbar-brand--svg');
      return true;
    }
    var picture = container.querySelector('img, svg');
    if (picture) {
      picture.replaceWith(brandLogoNode());
    } else {
      applyBrandSvg(container);
    }
    if (container.querySelector('.vn-topbar-logo')) {
      container.classList.add('vn-topbar-brand--svg');
      if (!container.querySelector('.vn-topbar-name--sr')) {
        var hiddenName = document.createElement('span');
        hiddenName.className = 'vn-topbar-name vn-topbar-name--sr';
        hiddenName.textContent = 'VNFest';
        container.insertBefore(hiddenName, container.firstChild);
      }
      hideBrandText(container);
      return true;
    }
    return false;
  }

  // Non-text brand slots such as the tool header reserve `.vn-topbar-logo`
  // before the shared runtime starts. Fill those empty slots in place.
  function hydrateBrandSlots() {
    var slots = Array.prototype.slice.call(document.querySelectorAll('.vn-topbar-logo'));
    var changed = false;
    slots.forEach(function (slot) {
      if (slot.querySelector('svg.vnf-mark') || !hasLogo()) return;
      slot.innerHTML = window.VNFEST_LOGO_SVG;
      var brand = slot.closest('.vn-topbar-brand, .header-brand, .brand');
      if (brand) {
        brand.classList.add('vn-topbar-brand--svg');
        if (!brand.querySelector('.vn-topbar-name--sr')) {
          var label = document.createElement('span');
          label.className = 'vn-topbar-name vn-topbar-name--sr';
          label.textContent = 'VNFest';
          brand.insertBefore(label, brand.firstChild);
        }
      }
      changed = true;
    });
    return changed;
  }

  function applyBrandToPage() {
    var brands = Array.prototype.slice.call(document.querySelectorAll('.vn-topbar-brand, .topbar-brand, .brand, .site-title, .guide-header-brand, .header-left, .admin-brand, .header-brand, .showcase-header > .header-brand, .starmap-topbar > .topbar-back'));
    var count = 0;
    brands.forEach(function (node) {
      if (node.querySelector('.vn-topbar-logo')) return;
      if (node.matches('.starmap-topbar > .topbar-back')) {
        var slot = brandLogoNode();
        slot.classList.add('starmap-brand');
        node.parentElement.insertBefore(slot, node);
        return;
      }
      var done = node.matches('.guide-header-brand') ? applyBrandSvg(node) : applyBrandPictures(node);
      if (done) count++;
    });
    return count;
  }

  function isInteractive(node) {
    return node && /^(A|BUTTON|INPUT|SELECT|TEXTAREA|FORM)$/.test(node.tagName);
  }

  function isLegacyBrand(node) {
    return node && node.nodeType === 1 && node.matches(
      '.topbar-brand, .brand, .site-title, .guide-header-brand, .header-left, .admin-brand, .header-brand'
    );
  }

  function findActions() {
    if (!root) return null;
    var direct = Array.prototype.slice.call(root.children);
    return direct.find(function (node) {
      return node.matches('nav, .topbar-nav, .header-nav, .guide-header-tools, .topbar-right, .topbar-actions, .header-actions, .header-tools, .admin-topbar-actions, .actions');
    }) || null;
  }

  function addActionClass(node) {
    if (!isInteractive(node)) return;
    node.classList.add('vn-topbar-action');
    var label = clean(node.getAttribute('aria-label') || node.getAttribute('title') || node.textContent);
    if (!label && node.tagName === 'BUTTON') node.setAttribute('aria-label', '页面操作');
    if (!clean(node.textContent) && !node.querySelector('svg, img')) node.classList.add('is-icon');
  }

  function defaultActions() {
    var actions = document.createElement('nav');
    actions.className = 'vn-topbar-actions';
    actions.setAttribute('aria-label', '页面操作');
    [
      ['返回地图', rootPrefix() + 'index.html?guest=1'],
      ['用户中心', rootPrefix() + 'user.html']
    ].forEach(function (item) {
      var link = document.createElement('a');
      link.className = 'vn-topbar-action';
      link.href = item[1];
      link.textContent = item[0];
      actions.appendChild(link);
    });
    return actions;
  }

  function removeSharedActionClasses(actions) {
    if (!actions) return;
    actions.classList.remove('vn-topbar-actions');
    Array.prototype.slice.call(actions.querySelectorAll('a, button, input, select, textarea, form')).forEach(function (node) {
      node.classList.remove('vn-topbar-action', 'is-icon');
    });
  }

  function clearSharedHeaderMetadata() {
    if (!root) return;
    root.classList.remove('vn-topbar', 'vn-topbar--overlay', 'admin-topbar--manual');
    root.removeAttribute('data-page-header');
    root.removeAttribute('data-header-manual');
  }

  function unwrapSharedLeading(selector) {
    var leading = root && root.querySelector(selector);
    if (!leading) return;
    var brand = leading.querySelector('.vn-topbar-brand');
    if (brand) brand.remove();
    while (leading.firstChild) root.insertBefore(leading.firstChild, leading);
    leading.remove();
  }

  // Manual desktop headers keep their original page-specific DOM in the
  // mobile layout. This runs before paint so the shared desktop skeleton does
  // not alter the existing mobile toolbar, spacing, or control order.
  function restoreManualMobileHeader() {
    if (!root || !root.hasAttribute('data-header-manual')) return;

    if (root.classList.contains('showcase-header')) {
      var showcaseBrand = root.querySelector('.header-brand');
      if (showcaseBrand) {
        showcaseBrand.classList.add('vn-topbar-brand');
        var mark = showcaseBrand.querySelector('.brand-mark');
        if (mark) mark.remove();
        if (!showcaseBrand.querySelector('.vn-topbar-logo') && hasLogo()) {
          showcaseBrand.insertBefore(brandLogoNode(), showcaseBrand.firstChild);
          showcaseBrand.classList.add('vn-topbar-brand--svg');
        }
      }
      clearSharedHeaderMetadata();
      return;
    }

    if (root.classList.contains('column-header')) {
      var columnBrand = root.querySelector('.vn-topbar-brand');
      if (columnBrand) applyBrandSvg(columnBrand);
      return;
    }

    if (root.classList.contains('wiki-site-header')) {
      if (!root.classList.contains('vn-topbar')) {
        var legacyLinks = Array.prototype.slice.call(root.querySelectorAll('a'));
        if (legacyLinks.length) {
          var legacy = legacyLinks[0];
          legacy.className = 'vn-topbar-brand';
          applyBrandSvg(legacy);
          var legacyActions = document.createElement('nav');
          legacyActions.className = 'vn-topbar-actions';
          legacyActions.setAttribute('aria-label', '页面操作');
          legacyLinks.slice(1).forEach(function (link) {
            if (link.closest('.vn-topbar-actions')) return;
            link.className = 'vn-topbar-action';
            legacyActions.appendChild(link);
          });
          if (legacyActions.children.length) root.appendChild(legacyActions);
          root.classList.add('vn-topbar');
          root.setAttribute('data-page-header', '');
        }
      }
      var wikiBrand = root.querySelector('.vn-topbar-brand');
      var wikiActions = root.querySelector('.vn-topbar-actions');
      var wikiGuide = wikiActions && wikiActions.querySelector('.wiki-guide-entry');
      if (wikiBrand) {
        wikiBrand.className = 'vn-topbar-brand';
        wikiBrand.href = '../index.html';
        wikiBrand.removeAttribute('aria-label');
        if (!applyBrandSvg(wikiBrand)) {
          wikiBrand.textContent = 'Galgame 同好会地图';
        }
      }
      if (wikiActions) {
        Array.prototype.slice.call(wikiActions.querySelectorAll('a:not(.wiki-guide-entry)')).forEach(function (node) { node.remove(); });
        removeSharedActionClasses(wikiActions);
        wikiActions.remove();
      }
      if (wikiBrand) {
        var wikiLabel = document.createElement('span');
        wikiLabel.textContent = 'VNFest WIKI';
        root.insertBefore(wikiLabel, wikiBrand.nextSibling);
      }
      if (wikiGuide) {
        wikiGuide.classList.remove('vn-topbar-action');
        root.appendChild(wikiGuide);
      }
      clearSharedHeaderMetadata();
      return;
    }

    if (root.classList.contains('guide-header')) {
      var guideSharedBrand = root.querySelector('.vn-topbar-brand');
      var guideActions = root.querySelector('.guide-header-tools') || root.querySelector('.vn-topbar-actions');
      var guideBrand = document.createElement('div');
      guideBrand.className = 'guide-header-brand';
      guideBrand.innerHTML = '<a href="../../index.html" class="guide-site-link">VNFest</a>'
        + '<span aria-hidden="true">/</span>'
        + '<a href="../index.html" class="guide-site-link" data-i18n="wikiHome">WIKI</a>'
        + '<span aria-hidden="true">/</span>'
        + '<strong data-i18n="guideName">使用文档</strong>';
      if (guideSharedBrand) guideSharedBrand.remove();
      if (guideActions) {
        guideActions.classList.remove('vn-topbar-actions');
        guideActions.classList.add('guide-header-tools');
        removeSharedActionClasses(guideActions);
      }
      root.insertBefore(guideBrand, root.firstChild);
      clearSharedHeaderMetadata();
      return;
    }

    // Manual admin headers retain their breadcrumb and controls, but keep the
    // canonical brand visible instead of removing it on mobile.
    var manualBrand = root.querySelector('.vn-topbar-brand');
    if (manualBrand) applyBrandSvg(manualBrand);
    removeSharedActionClasses(root.querySelector('.vn-topbar-actions'));
  }

  function normalizeLegacyWikiHeader() {
    var children = Array.prototype.slice.call(root.children);
    var actions = document.createElement('nav');
    actions.className = 'vn-topbar-actions';
    actions.setAttribute('aria-label', document.documentElement.lang === 'ja' ? 'ページ操作' : '页面操作');

    // Wiki article headers predate the shared skeleton. Their direct spans are
    // labels, while the direct links and appearance button are real controls.
    children.forEach(function (node) {
      if (!isInteractive(node)) return;
      if (node.tagName === 'A' || node.tagName === 'BUTTON') actions.appendChild(node);
    });
    children.forEach(function (node) {
      if (node.parentElement === root) node.remove();
    });

    root.classList.add('vn-topbar');
    root.setAttribute('data-page-header', '');
    root.insertBefore(makeBrand(), root.firstChild);
    root.appendChild(actions);
    Array.prototype.slice.call(actions.querySelectorAll('a, button, input, select, textarea, form')).forEach(addActionClass);
    Array.prototype.slice.call(root.querySelectorAll('.vn-topbar-actions > a, .vn-topbar-actions > button')).forEach(addActionClass);
  }

  // Mobile and desktop share the same canonical SVG brand. Manual headers
  // choose their own responsive arrangement, but they must not drop or rebuild
  // the brand into plain text when the viewport becomes narrow.
  hydrateBrandSlots();
  if (!root) {
    root = document.createElement('header');
    root.className = 'vn-topbar';
    root.setAttribute('data-page-header', '');
    root.appendChild(makeBrand());
    root.appendChild(defaultActions());
    document.body.insertBefore(root, document.body.firstChild);
    return;
  }

  if (root.hasAttribute('data-page-header') || root.hasAttribute('data-header-manual')) {
    if (root.classList.contains('showcase-header')) {
      var showcaseBrand = root.querySelector('.header-brand');
      if (showcaseBrand) {
        showcaseBrand.classList.add('vn-topbar-brand');
        var mark = showcaseBrand.querySelector('.brand-mark');
        if (mark) mark.remove();
        // Showcase headers carry an event name rather than the literal VNFest
        // label, so append the canonical wordmark explicitly before the copy.
        if (!showcaseBrand.querySelector('.vn-topbar-logo') && hasLogo()) {
          showcaseBrand.insertBefore(brandLogoNode(), showcaseBrand.firstChild);
          showcaseBrand.classList.add('vn-topbar-brand--svg');
          if (!showcaseBrand.querySelector('.vn-topbar-name--sr')) {
            var showcaseName = document.createElement('span');
            showcaseName.className = 'vn-topbar-name vn-topbar-name--sr';
            showcaseName.textContent = 'VNFest';
            showcaseBrand.insertBefore(showcaseName, showcaseBrand.firstChild);
          }
        }
      }
      return;
    }
    var staticBrand = root.querySelector('.vn-topbar-brand, .header-brand');
    if (staticBrand) applyBrandPictures(staticBrand);
    if (!root.querySelector('.vn-topbar-logo')) {
      var fallback = document.createElement('a');
      fallback.className = 'vn-topbar-brand';
      fallback.href = rootPrefix() + 'index.html?guest=1';
      fallback.setAttribute('aria-label', '返回地图');
      fallback.innerHTML = brandLogoMarkup();
      root.insertBefore(fallback, root.firstChild);
    }
    return;
  }

  normalizeLegacyHeader();
  return;

  function leftOverflowCheck() {
    var headerLeft = root.querySelector('.header-left');
    if (headerLeft) headerLeft.classList.add('vn-topbar-leading');
  }

  function normalizeLegacyHeader() {
  if (root.matches('.poster-header')) {
    var left = root.querySelector('.header-left');
    var title = root.querySelector('.site-title');
    var label = root.querySelector('.page-label');
    if (left && !left.querySelector('.vn-topbar-brand')) {
      var brand = document.createElement('a');
      brand.className = 'vn-topbar-brand';
      brand.href = rootPrefix() + 'index.html?guest=1';
      brand.setAttribute('aria-label', '返回地图');
      brand.innerHTML = brandLogoMarkup();
      var sub = document.createElement('span');
      sub.className = 'vn-topbar-sub';
      sub.textContent = 'GalOnly' + (label && label.textContent ? ' · ' + clean(label.textContent) : '');
      brand.appendChild(sub);
      left.insertBefore(brand, left.firstChild);
      if (title) title.remove();
      if (label) label.remove();
      applyBrandSvg(brand);
      leftOverflowCheck();
    }
    var nav = root.querySelector('.header-nav');
    if (nav) {
      nav.classList.add('vn-topbar-actions');
      Array.prototype.slice.call(nav.querySelectorAll('a, button')).forEach(addActionClass);
    }
    root.classList.add('vn-topbar');
    root.setAttribute('data-page-header', '');
    return;
  }
  var legacyBrands = Array.prototype.slice.call(root.querySelectorAll(
    '.topbar-brand, .brand, .site-title, .guide-header-brand, .header-left, .admin-brand, .header-brand'
  ));
  var actions = findActions();
  if (!actions) {
    actions = document.createElement('nav');
    actions.className = 'vn-topbar-actions';
    actions.setAttribute('aria-label', '页面操作');
    Array.prototype.slice.call(root.children).forEach(function (child) {
      if (isInteractive(child) && !isLegacyBrand(child)) actions.appendChild(child);
    });
  } else {
    actions.classList.add('vn-topbar-actions');
    actions.setAttribute('aria-label', actions.getAttribute('aria-label') || '页面操作');
  }

  // Preserve existing controls and their listeners, including dynamically wired buttons.
  Array.prototype.slice.call(root.querySelectorAll('a, button, input, select, textarea, form')).forEach(function (node) {
    if (actions.contains(node) || legacyBrands.some(function (brand) { return brand.contains(node); })) return;
    if (node.parentElement === root || node.closest('.topbar-right, .header-tools, .admin-topbar-actions')) {
      actions.appendChild(node);
    }
  });

  legacyBrands.forEach(function (node) {
    if (node !== root && node.parentElement) node.remove();
  });

  if (!actions.children.length) actions = defaultActions();
  Array.prototype.slice.call(actions.querySelectorAll('a, button, input, select, textarea, form')).forEach(addActionClass);

  root.classList.add('vn-topbar');
  if (root.classList.contains('starmap-topbar')) root.classList.add('vn-topbar--overlay');
  root.setAttribute('data-page-header', '');
  root.insertBefore(makeBrand(), root.firstChild);
  if (!actions.parentElement) root.appendChild(actions);
  }
})();