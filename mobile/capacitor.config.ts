import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.lacosmadiun.mobile',
  appName: 'Lacos',
  webDir: 'dist/capacitor/www',
  server: {
    androidScheme: 'https', // production APK: origin = https://localhost → CORS OK
    // DEV ONLY: uncomment below + run `adb reverse tcp:9000 tcp:9000` for live reload
    // url: 'http://localhost:9000',
    // cleartext: true,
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
