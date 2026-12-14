# Shirone source adaptation

Upstream: https://github.com/LyraVoid/Shirone

Pinned source revision: `5c6a4195c6f8e8346194b1eef28da126c8cdff18`.

`src/components/shirone/Button.svelte` and `Card.svelte` are the original Svelte 5 atoms. `src/mc-utils.ts` is the original HCT wrapper. The contest application uses these components directly with Astro hydration; the input, tournament, workspace and ballot views are new application components consuming the same semantic tokens. No blog author text, demo media, remote fonts or music features were copied.

Shirone copyright and MIT license: `src/components/shirone/LICENSE.txt`. Material Color Utilities uses Apache-2.0; build output retains dependency licenses under `contest-assets/licenses/`.

The existing React management shell embeds the independent application using a same-origin iframe to isolate styles and the Svelte runtime. The bridge handles frame height, a ready handshake and the light/dark theme enum, with origin and window checks on both sides. Club selection is passed in the frame URL and is never trusted for authorization by the API. Embedded atoms consume existing VNFest theme tokens and management density. Both moe and twelve views map the existing submission-page palette to Shirone semantic roles in `src/twelve-theme.js`. No authentication credentials are sent in messages.

Twelve motion reuses the repository's GSAP 3.13.0, loaded from the same origin only when needed. Its original license notice remains in `js/lib/gsap-3.13.0.min.js`; GSAP is not covered by Shirone's MIT license. Desktop View Transition snapshots provide short exits without leaving hidden chapters in document flow. GSAP owns panel entrances on fallback/mobile and workspace panels; native snapshot entrances suppress those GSAP tweens.
