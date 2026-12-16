const SHARED_ASSET_ROOT = '/contest-assets/templates/shared/';
export const DEFAULT_EMBLEM = `${SHARED_ASSET_ROOT}chibi-101.webp`;
export const SHARED_HERO_IMAGES = [
  `${SHARED_ASSET_ROOT}hero-1.webp`,
  `${SHARED_ASSET_ROOT}hero-2.webp`,
  `${SHARED_ASSET_ROOT}hero-3.webp`,
];
export const SHARED_CHIBI = `${SHARED_ASSET_ROOT}chibi-127.webp`;
export const CHIBI_LIBRARY = [127, 12, 66, 101, 134, 40, 60].map(id => SHARED_ASSET_ROOT + 'chibi-' + id + '.webp');
export const WALLPAPER_LIBRARY = [...SHARED_HERO_IMAGES, SHARED_ASSET_ROOT + 'wallpaper.webp'];
export const SHARED_STAGE_ART = Object.freeze({
  nomination: `${SHARED_ASSET_ROOT}chibi-127.webp`,
  qualify: `${SHARED_ASSET_ROOT}chibi-12.webp`,
  voting: `${SHARED_ASSET_ROOT}chibi-66.webp`,
});
export const DEFAULT_EXPORT_SUBTITLE = 'VNFest · 同好会作品评选';

export const DEFAULT_ACCENT = '#e74c3c';
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const SHARED_TEMPLATE_ASSET = /^\/contest-assets\/templates\/shared\/[a-zA-Z0-9._/-]+$/;
const EVENT_UPLOAD_ASSET = /^\/uploads\/contests\/([a-zA-Z0-9_-]+)\/[a-zA-Z0-9._/-]+$/;

function clampText(value, max = 160) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function safeHostClubLogo(value) {
  const path = String(value || '').trim();
  if (!path || path.length > 600 || path.startsWith('//') || /[\u0000-\u001f"'<>\\]/.test(path)) return '';
  if (path.startsWith('/')) return path.startsWith('/data/') ? path : '';
  try {
    const parsed = new URL(path);
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && parsed.host ? parsed.href : '';
  } catch {
    return '';
  }
}

export function safeTemplateAsset(value, eventId = '') {
  const path = String(value || '').trim();
  if (!path || path.length > 600 || path.includes('..') || path.includes('//')) return '';
  if (SHARED_TEMPLATE_ASSET.test(path)) return path;
  const upload = EVENT_UPLOAD_ASSET.exec(path);
  if (!upload || !eventId || upload[1] !== String(eventId)) return '';
  return path;
}

function parseHex(value) {
  const match = HEX_COLOR.exec(value || '');
  if (!match) return null;
  return [
    Number.parseInt(value.slice(1, 3), 16),
    Number.parseInt(value.slice(3, 5), 16),
    Number.parseInt(value.slice(5, 7), 16),
  ];
}

function toHex(rgb) {
  return `#${rgb.map((channel) => Math.round(Math.max(0, Math.min(255, channel))).toString(16).padStart(2, '0')).join('')}`;
}

function mixHex(source, target, targetWeight) {
  const a = parseHex(source);
  const b = parseHex(target);
  if (!a || !b) return source;
  const weight = Math.max(0, Math.min(1, targetWeight));
  return toHex(a.map((channel, index) => channel * (1 - weight) + b[index] * weight));
}

function luminance(hex) {
  const rgb = parseHex(hex);
  if (!rgb) return 0;
  const linear = rgb.map((channel) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function accentTokens(value) {
  const accent = HEX_COLOR.test(value || '') ? value.toLowerCase() : DEFAULT_ACCENT;
  if (accent === DEFAULT_ACCENT) {
    return { accent, accentBright: accent, accentInk: '#bd392c', accentSoft: '#fff0ed', accentOn: '#ffffff', accentHighlight: '#ffb7a9' };
  }
  const light = luminance(accent);
  let ink = accent;
  while (luminance(ink) > 0.18) ink = mixHex(ink, '#000000', 0.1);
  const highlight = light > 0.52 ? accent : mixHex(accent, '#ffffff', 0.58);
  return {
    accent,
    accentBright: light > 0.72 ? accent : mixHex(accent, '#ffffff', 0.13),
    accentInk: ink,
    accentSoft: mixHex(accent, '#ffffff', 0.9),
    accentOn: '#ffffff',
    accentHighlight: highlight,
  };
}

function customTemplateIsSafe(raw, eventId) {
  if ('hero_images' in raw) {
    if (!Array.isArray(raw.hero_images)) return false;
    const images = raw.hero_images.map((value) => String(value || '').trim()).filter(Boolean);
    if (images.length > 3 || images.some((value) => !safeTemplateAsset(value, eventId))) return false;
  }
  if ('stage_art' in raw) {
    if (!raw.stage_art || typeof raw.stage_art !== 'object' || Array.isArray(raw.stage_art)) return false;
    for (const value of Object.values(raw.stage_art)) {
      const asset = String(value || '').trim();
      if (asset && !safeTemplateAsset(asset, eventId)) return false;
    }
  }
  for (const value of [raw.emblem, raw.chibi]) {
    const asset = String(value || '').trim();
    if (asset && !safeTemplateAsset(asset, eventId)) return false;
  }
  return true;
}

export function resolveContestTemplate(event = {}) {
  const raw = event?.template && typeof event.template === 'object' ? event.template : {};
  const eventId = String(event?.id || '');
  const custom = raw.preset === 'custom' && customTemplateIsSafe(raw, eventId);
  const eventTitle = clampText(event?.title, 120) || '活动模板';
  const configuredHeroes = custom && Array.isArray(raw.hero_images)
    ? raw.hero_images.map((value) => safeTemplateAsset(value, eventId)).filter(Boolean).slice(0, 3)
    : [];
  const configuredStageArt = {};
  if (custom && raw.stage_art && typeof raw.stage_art === 'object') {
    for (const [key, value] of Object.entries(raw.stage_art)) {
      const asset = safeTemplateAsset(value, eventId);
      if (asset) configuredStageArt[key] = asset;
    }
  }
  const sharedStageArt = {};
  for (const [key, value] of Object.entries(SHARED_STAGE_ART)) {
    const asset = safeTemplateAsset(value);
    if (asset) sharedStageArt[key] = asset;
  }
  const exportTitle = (custom && clampText(raw.export_title, 120)) || eventTitle;
  const exportSubtitle = (custom && clampText(raw.export_subtitle, 120)) || (event.type==='moe'?'VNFest · 同好会角色评选':DEFAULT_EXPORT_SUBTITLE);
  const exportFooter = (custom && clampText(raw.export_footer, 160)) || `${exportTitle} · 提名阶段`;
  const color = custom ? accentTokens(String(raw.accent || '').trim()) : accentTokens(DEFAULT_ACCENT);
  const hostClubLogo = safeHostClubLogo(event?.club_logo);
  const configuredEmblem = custom ? safeTemplateAsset(raw.emblem, eventId) : '';
  const emblem = configuredEmblem || hostClubLogo || DEFAULT_EMBLEM;
  return {
    preset: custom ? 'custom' : 'neutral',
    heroImages: configuredHeroes.length ? configuredHeroes : [...SHARED_HERO_IMAGES],
    emblem,
    exportEmblem: emblem,
    chibi: (custom && safeTemplateAsset(raw.chibi, eventId)) || SHARED_CHIBI,
    stageArt: custom && raw.chibi ? configuredStageArt : { ...sharedStageArt, ...configuredStageArt, voting: configuredStageArt.voting || configuredStageArt.final || sharedStageArt.voting },
    exportTitle,
    exportSubtitle,
    exportFooter,
    ...color,
  };
}

export function templateCssVariables(template) {
  return [
    `--festival:${template.accentBright}`,
    `--festival-ink:${template.accentInk}`,
    `--festival-soft:${template.accentSoft}`,
    `--festival-on:${template.accentOn}`,
  ].join(';');
}

export function posterFileName(template, accountName) {
  const clean = (value) => String(value || '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '')
    .replace(/\s+/g, '-')
    .replace(/[. -]+$/g, '')
    .slice(0, 48) || '我的提名';
  const title = clean(template?.exportTitle || '我的提名');
  const owner = clean(accountName || '我的提名');
  return `${title}-${owner}.png`;
}
