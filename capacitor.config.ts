import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.habitisland.app',
  appName: 'HabitIsland',
  webDir: 'dist',
  android: { allowMixedContent: false, backgroundColor: '#F7F5EA', adjustMarginsForEdgeToEdge: 'auto' },
  server: { androidScheme: 'https' }
};

export default config;
