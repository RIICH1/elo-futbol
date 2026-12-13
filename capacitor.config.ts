import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.elofutbol',
  appName: 'Elo Futbol',
  webDir: 'www',
  plugins: {
    LocalNotifications: {
      // Solo color: el icono chico usa el default del plugin (un recurso
      // personalizado inexistente haría fallar la notificación).
      iconColor: '#1a237e',
    },
  },
};

export default config;
