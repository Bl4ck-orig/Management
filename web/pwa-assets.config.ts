import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config';

// `npm run icons` renders favicon.ico and the Apple icon from public/icon.svg (Management isn't installable).
export default defineConfig({
  headLinkOptions: { preset: '2023' },
  preset: {
    ...minimal2023Preset,
    maskable: { ...minimal2023Preset.maskable, resizeOptions: { background: '#1d1d1b' } },
    apple: { ...minimal2023Preset.apple, resizeOptions: { background: '#1d1d1b' } },
  },
  images: ['public/icon.svg'],
});
