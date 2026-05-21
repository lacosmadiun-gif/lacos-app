import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.lacosmadiun.mobile',
  appName: 'Lacos',
  webDir: 'dist/capacitor/www',
  server: {
    androidScheme: 'https', // requests will appear as https://localhost → worker CORS allows this
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: true, // set false for production APK
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 0,
    },
  },
};

export default config;
