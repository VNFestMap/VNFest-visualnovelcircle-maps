import logoScript from '../../js/vnfest-logo.js?raw';

// js/vnfest-logo.js is the canonical brand asset for the whole site.  Read the
// serialized SVG at build time so contest pages never depend on script order
// or on a cached external global being present when the component mounts.
const match = logoScript.match(/window\.VNFEST_LOGO_SVG\s*=\s*("(?:\\.|[^"\\])*")\s*;/);

if (!match) {
  throw new Error('Unable to read VNFEST_LOGO_SVG from js/vnfest-logo.js');
}

export const VNFEST_LOGO_SVG = JSON.parse(match[1]);
