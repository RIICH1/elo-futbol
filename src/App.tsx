import {
  IonApp,
  IonIcon,
  IonLabel,
  IonRouterOutlet,
  IonTabBar,
  IonTabButton,
  IonTabs,
  setupIonicReact,
} from '@ionic/react';
import { IonReactRouter } from '@ionic/react-router';
import {
  football,
  footballOutline,
  globe,
  globeOutline,
  person,
  personOutline,
  server,
  serverOutline,
  settings,
  settingsOutline,
} from 'ionicons/icons';
import { Navigate, Route, useLocation } from 'react-router-dom';

import Database from './pages/Database';
import Home from './pages/Home';
import Settings from './pages/Settings';

import './App.css';

/* Core CSS required for Ionic components to work properly */
import '@ionic/react/css/core.css';

/* Basic CSS for apps built with Ionic */
import '@ionic/react/css/normalize.css';
import '@ionic/react/css/structure.css';
import '@ionic/react/css/typography.css';

/* Optional CSS utils that can be commented out */
import '@ionic/react/css/padding.css';
import '@ionic/react/css/float-elements.css';
import '@ionic/react/css/text-alignment.css';
import '@ionic/react/css/text-transformation.css';
import '@ionic/react/css/flex-utils.css';
import '@ionic/react/css/display.css';

setupIonicReact();

type TabId = 'selecciones' | 'equipos' | 'jugadores' | 'base-de-datos' | 'settings';

/**
 * Los tres tabs de Home comparten la ruta `/` (se distinguen por
 * `?view=`), así que el `selected` automático de Ionic no puede saber
 * cuál está activo. Se deriva de la URL actual y se marca a mano.
 */
function useActiveTab(): TabId {
  const location = useLocation();
  if (location.pathname.startsWith('/settings')) return 'settings';
  if (location.pathname.startsWith('/base-de-datos')) return 'base-de-datos';
  const view = new URLSearchParams(location.search).get('view');
  if (view === 'equipos' || view === 'jugadores') return view;
  return 'selecciones';
}

const TabBar: React.FC = () => {
  const active = useActiveTab();

  const buttonClass = (tab: TabId) => (tab === active ? 'tab-button tab-active' : 'tab-button');

  return (
    <IonTabBar slot="bottom" className="app-tab-bar">
      <IonTabButton
        tab="selecciones"
        href="/?view=selecciones"
        selected={active === 'selecciones'}
        className={buttonClass('selecciones')}
      >
        <IonIcon icon={active === 'selecciones' ? globe : globeOutline} />
        <IonLabel>Selecciones</IonLabel>
      </IonTabButton>
      <IonTabButton
        tab="equipos"
        href="/?view=equipos"
        selected={active === 'equipos'}
        className={buttonClass('equipos')}
      >
        <IonIcon icon={active === 'equipos' ? football : footballOutline} />
        <IonLabel>Equipos</IonLabel>
      </IonTabButton>
      <IonTabButton
        tab="jugadores"
        href="/?view=jugadores"
        selected={active === 'jugadores'}
        className={buttonClass('jugadores')}
      >
        <IonIcon icon={active === 'jugadores' ? person : personOutline} />
        <IonLabel>Jugadores</IonLabel>
      </IonTabButton>
      <IonTabButton
        tab="base-de-datos"
        href="/base-de-datos"
        selected={active === 'base-de-datos'}
        className={buttonClass('base-de-datos')}
      >
        <IonIcon icon={active === 'base-de-datos' ? server : serverOutline} />
        <IonLabel>Base de Datos</IonLabel>
      </IonTabButton>
      <IonTabButton
        tab="settings"
        href="/settings"
        selected={active === 'settings'}
        className={buttonClass('settings')}
      >
        <IonIcon icon={active === 'settings' ? settings : settingsOutline} />
        <IonLabel>Config</IonLabel>
      </IonTabButton>
    </IonTabBar>
  );
};

const App: React.FC = () => (
  <IonApp>
    <IonReactRouter>
      <IonTabs>
        <IonRouterOutlet>
          <Route path="/" element={<Home />} />
          <Route path="/base-de-datos" element={<Database />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </IonRouterOutlet>

        <TabBar />
      </IonTabs>
    </IonReactRouter>
  </IonApp>
);

export default App;
