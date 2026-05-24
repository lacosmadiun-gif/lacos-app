/* eslint-env node */
import { configure } from 'quasar/wrappers';

export default configure(function (/* ctx */) {
  return {
    // Boot files run before Vue app starts
    boot: ['pinia', 'auth', 'keyboard'],

    // CSS files
    css: ['app.scss'],

    // Quasar extras
    extras: ['material-icons'],

    // Build config
    build: {
      target: {
        browser: ['es2019', 'edge88', 'firefox78', 'chrome87', 'safari13.1'],
        node: 'node20',
      },
      vueRouterMode: 'hash', // hash mode needed for Capacitor
      vitePlugins: [],
    },

    // Dev server
    devServer: {
      open: true,
    },

    // Quasar framework config
    framework: {
      config: {
        dark: true, // force dark mode
        notify: { position: 'bottom', timeout: 2500 },
        loading: {},
      },
      plugins: ['Notify', 'Loading', 'Dialog', 'LocalStorage'],
    },

    // Animations
    animations: [],

    // PWA config
    pwa: {
      workboxMode: 'generateSW',
      injectPwaMetaTags: true,
      swFilename: 'sw.js',
      manifestFilename: 'manifest.json',
      useCredentialsForManifestTag: false,
      manifest: {
        name: 'Lacos',
        short_name: 'Lacos',
        description: 'Lacos Internal Management App',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#0e0e12',
        theme_color: '#e8293a',
        icons: [
          { src: 'icons/icon-128x128.png', sizes: '128x128', type: 'image/png' },
          { src: 'icons/icon-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-256x256.png', sizes: '256x256', type: 'image/png' },
          { src: 'icons/icon-384x384.png', sizes: '384x384', type: 'image/png' },
          { src: 'icons/icon-512x512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
    },

    // Capacitor config
    capacitor: {
      hideSplashscreen: true,
    },
  };
});
