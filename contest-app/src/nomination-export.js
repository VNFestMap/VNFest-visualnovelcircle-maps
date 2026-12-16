import { DEFAULT_EMBLEM, resolveContestTemplate } from './contest-template.js';

const FONT_FAMILY = '"Microsoft YaHei UI", "PingFang SC", "Noto Sans CJK SC", sans-serif';

export async function renderNominationPoster(works, accountName, templateOrSignal, maybeSignal) {
  const legacySignal = templateOrSignal && typeof templateOrSignal.aborted === 'boolean' ? templateOrSignal : null;
  const template = legacySignal ? resolveContestTemplate({}) : (templateOrSignal || resolveContestTemplate({}));
  const signal = maybeSignal || legacySignal || new AbortController().signal;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const palette = {
    ink: '#202020',
    accent: template.accentInk || '#262626',
    accentBright: template.accentBright || '#262626',

    
    muted: '#686868',
    border: '#dededb',
    paper: '#f7f7f5',
  };

  async function loadArt(src) {
    if (!src || signal.aborted) return null;
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.decoding = 'async';
    const cancel = () => image.removeAttribute('src');
    const timeout = setTimeout(cancel, 5000);
    signal.addEventListener('abort', cancel, { once: true });
    try {
      image.src = src;
      await image.decode();
      return image;
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener('abort', cancel);
    }
  }

  async function firstAvailable(...sources) {
    for (const src of new Set(sources.filter(Boolean))) {
      if (signal.aborted) break;
      const image = await loadArt(src);
      if (image) return image;
    }
    return null;
  }

  const artwork = new Array(works.length);
  let nextIndex = 0;
  async function loadCovers() {
    while (!signal.aborted && nextIndex < works.length) {
      const index = nextIndex++;
      const work = works[index];
      artwork[index] = await firstAvailable(work.image, work.image_large, work.image_small);
    }
  }

  const [logo, chibi] = await Promise.all([
    firstAvailable(template.exportEmblem, template.emblem, DEFAULT_EMBLEM),
    loadArt(template.chibi),
    ...Array.from({ length: Math.min(5, works.length) }, loadCovers),
  ]);
  if (signal.aborted) throw new DOMException('Preview cancelled', 'AbortError');

  function font(size, weight = 400) {
    ctx.font = `${weight} ${size}px ${FONT_FAMILY}`;
  }
  function text(value, x, y, size, weight, color = palette.ink) {
    font(size, weight);
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }
  function fitText(value, x, y, size, minSize, weight, color, maxWidth, align = 'left') {
    let fitted = String(value || '').replace(/\s+/g, ' ').trim();
    let fittedSize = size;
    font(fittedSize, weight);
    while (fittedSize > minSize && ctx.measureText(fitted).width > maxWidth) {
      fittedSize -= 1;
      font(fittedSize, weight);
    }
    if (ctx.measureText(fitted).width > maxWidth) {
      const chars = Array.from(fitted);
      while (chars.length > 1 && ctx.measureText(chars.join('') + '…').width > maxWidth) chars.pop();
      fitted = chars.join('').trimEnd() + '…';
    }
    font(fittedSize, weight);
    ctx.fillStyle = color;
    const width = ctx.measureText(fitted).width;
    ctx.fillText(fitted, align === 'right' ? x - width : x, y);
  }
  function panel(x, y, width, height, radius, color, outline) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, width, height, radius);
    else ctx.rect(x, y, width, height);
    ctx.fillStyle = color;
    ctx.fill();
    if (outline) {
      ctx.lineWidth = 2;
      ctx.strokeStyle = outline;
      ctx.stroke();
    }
  }
  function cover(context, image, x, y, width, height) {
    const factor = Math.max(width / image.naturalWidth, height / image.naturalHeight);
    const imageWidth = image.naturalWidth * factor;
    const imageHeight = image.naturalHeight * factor;
    context.drawImage(image, x + (width - imageWidth) / 2, y + (height - imageHeight) * 0.34, imageWidth, imageHeight);
  }
  function drawArtwork(image, x, y, width, height) {
    if (!image) return;
    if (image.naturalWidth / image.naturalHeight >= 1.35) {
      cover(ctx, image, x, y, width, height);
      return;
    }
    ctx.save();
    ctx.filter = 'blur(16px)';
    cover(ctx, image, x - 18, y - 18, width + 36, height + 36);
    ctx.restore();
    const artWidth = width * 0.58;
    const start = x + width - artWidth;
    ctx.save();
    ctx.beginPath();
    ctx.rect(start, y, artWidth, height);
    ctx.clip();
    const scale = Math.max(artWidth / image.naturalWidth, height / image.naturalHeight);
    const scaledHeight = image.naturalHeight * scale;
    ctx.drawImage(image, start, y - (scaledHeight - height) * 0.24, image.naturalWidth * scale, scaledHeight);
    ctx.restore();
    const edge = ctx.createLinearGradient(start - 150, 0, start + 175, 0);
    edge.addColorStop(0, '#17171900');
    edge.addColorStop(150 / 325, '#171719');
    edge.addColorStop(1, '#17171900');
    ctx.fillStyle = edge;
    ctx.fillRect(start - 150, y, 325, height);
  }
  function wrapTitle(title) {
    const normalized = String(title || '').replace(/\s+/g, ' ').trim();
    const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh', { granularity: 'word' }) : null;
    const chunks = segmenter
      ? Array.from(segmenter.segment(normalized), ({ segment }) => segment)
      : Array.from(normalized);
    const lines = [];
    let line = '';
    for (const unit of chunks.flatMap(chunk => ctx.measureText(chunk).width > 855 ? Array.from(chunk) : [chunk])) {
      if (line && ctx.measureText(line + unit).width > 855) {
        lines.push(line.trimEnd());
        line = '';
      }
      line = line ? line + unit : unit.trimStart();
    }
    if (line) lines.push(line.trimEnd());
    if (lines.length <= 2) return lines;
    return [lines[0], lines[1] + '…'];
  }

  const titleSize = works.length > 8 ? 38 : 42;
  const lineHeight = titleSize + 8;
  const baseHeight = works.length > 8 ? 192 : works.length > 4 ? 208 : 228;
  font(titleSize, 800);
  const rows = works.map((work, index) => {
    const lines = wrapTitle(work.title);
    return { work, lines, image: artwork[index], height: Math.max(baseHeight, 90 + lines.length * lineHeight) };
  });
  const width = 1080;
  const listTop = 264;
  const gap = 12;
  const listHeight = rows.reduce((height, row) => height + row.height, 0) + Math.max(0, rows.length - 1) * gap;
  const height = listTop + listHeight + 88;
  const scale = Math.min(1, Math.sqrt(15000000 / (width * height)), 16000 / height);
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  ctx.scale(scale, scale);
  ctx.fillStyle = palette.paper;
  ctx.fillRect(0, 0, width, height);

  const textStart = logo ? 140 : 48;
  const textWidth = (chibi ? 833 : 1032) - textStart;
  if (logo) {
    const ratio = Math.min(72 / logo.naturalWidth, 72 / logo.naturalHeight);
    const logoWidth = logo.naturalWidth * ratio;
    const logoHeight = logo.naturalHeight * ratio;
    ctx.drawImage(logo, 84 - logoWidth / 2, 75 - logoHeight / 2, logoWidth, logoHeight);
  }
  fitText(template.exportTitle, textStart, 70, 32, 21, 750, palette.accent, textWidth);
  fitText(template.exportSubtitle, textStart, 104, 21, 17, 500, palette.muted, textWidth);
  if (chibi) ctx.drawImage(chibi, 867, 30, 158, 158);
  text('我的提名名单', 46, 183, 56, 800);
  const name = String(accountName || '').trim();
  if (name) fitText('提名者 · ' + name, 430, 178, 24, 18, 600, palette.muted, 396);
  panel(48, 211, 984, 2, 1, palette.border);
  panel(48, 209, 80, 6, 3, palette.accentBright);
  text(works[0]?.sources?.[0]?.provider?.endsWith('character')?'提名角色':'提名作品', 48, 248, 23, 700);
  fitText(`共 ${works.length} 项`, 1032, 248, 23, 18, 700, palette.accent, 180, 'right');

  let y = listTop;
  for (const { work, lines, image, height: rowHeight } of rows) {
    ctx.save();
    const isBangumi = work.sources?.[0]?.provider?.startsWith('bangumi');
    const tint = ctx.createLinearGradient(48, y + rowHeight, 1032, y);
    tint.addColorStop(0, '#181818');
    tint.addColorStop(1, isBangumi ? '#5a5a56' : '#444644');
    panel(48, y, 984, rowHeight, 12, tint);
    ctx.clip();
    drawArtwork(image, 48, y, 984, rowHeight);
    if (!image) {
      ctx.strokeStyle = '#ffffff18';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let line = 0; line < 4; line++) {
        const x = 790 + line * 42;
        ctx.moveTo(x, y);
        ctx.lineTo(x - rowHeight * 0.55, y + rowHeight);
      }
      ctx.stroke();
    }
    const sideShade = ctx.createLinearGradient(48, 0, 1032, 0);
    sideShade.addColorStop(0, '#121212e8');
    sideShade.addColorStop(0.46, '#121212a6');
    sideShade.addColorStop(1, '#12121208');
    const bottomShade = ctx.createLinearGradient(0, y, 0, y + rowHeight);
    bottomShade.addColorStop(0, '#12121200');
    bottomShade.addColorStop(0.44, '#12121212');
    bottomShade.addColorStop(1, '#121212c0');
    for (const shade of [sideShade, bottomShade]) {
      ctx.fillStyle = shade;
      ctx.fillRect(48, y, 984, rowHeight);
    }
    const titleTop = y + rowHeight - 26 - Math.max(0, lines.length - 1) * lineHeight;
    const source = work.sources?.[0];
    const sourceText = source
      ? `${source.provider.startsWith('bangumi') ? 'Bangumi' : 'VNDB'} · ${source.id}`
      : '作品提名';
    panel(83, titleTop - titleSize - 34, 5, 18, 2, palette.accentBright);
    text(sourceText, 101, titleTop - titleSize - 18, 20, 600, '#ffffffdf');
    ctx.shadowColor = '#12121290';
    ctx.shadowBlur = 7;
    lines.forEach((line, index) => text(line, 83, titleTop + index * lineHeight, titleSize, 800, '#ffffff'));
    ctx.restore();
    y += rowHeight + gap;
  }
  ctx.fillStyle = palette.border;
  ctx.fillRect(48, y + 10, 984, 2);
  text('VNFest', 48, y + 47, 25, 800, palette.accent);
  fitText(template.exportFooter, 1031, y + 47, 21, 14, 600, palette.accent, 640, 'right');

  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob(result => result ? resolve(result) : reject(new Error('PNG encoding failed')), 'image/png');
  });
  return { canvas, blob };
}
