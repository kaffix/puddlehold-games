import type { CapacitorConfig } from '@capacitor/cli';

// WARNING: the appId becomes the permanent Google Play package name on first upload.
// It can never be changed afterwards. Decide before creating the Play Console entry.
const APP_ID = 'de.irrgartenwacht.game';

const config: CapacitorConfig = {
  appId: APP_ID,
  appName: 'Puddlehold: Maze',
  webDir: 'dist',
  android: { backgroundColor: '#241810' },
  // No `server.url` / live reload: release builds always load the bundled files.
  server: { androidScheme: 'https' },
};

export default config;
