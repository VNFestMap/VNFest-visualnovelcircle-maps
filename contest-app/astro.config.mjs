import {defineConfig} from 'astro/config';
import svelte from '@astrojs/svelte';
export default defineConfig({integrations:[svelte()],output:'static',build:{format:'file',assets:'contest-assets'},vite:{ssr:{noExternal:['@material/material-color-utilities']}}});
