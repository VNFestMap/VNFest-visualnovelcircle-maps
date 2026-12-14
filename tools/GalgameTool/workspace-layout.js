(() => {
  const logo = document.querySelector('.tool-brand-mark');
  if (logo && typeof window.VNFEST_LOGO_SVG === 'string') {
    logo.innerHTML = window.VNFEST_LOGO_SVG;
  }

  document.querySelectorAll('.tool-more-toggle').forEach(toggle => {
    toggle.addEventListener('click', () => {
      const expanded = toggle.getAttribute('aria-expanded') === 'true';
      toggle.setAttribute('aria-expanded', String(!expanded));
    });
  });
})();
