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
  earth,
  earthOutline,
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
  trophy,
  trophyOutline,
} from 'ionicons/icons';
import { Navigate, Route, useLocation } from 'react-router-dom';

import Continentes from './pages/Continentes';
import Database from './pages/Database';
import Home from './pages/Home';
import Competiciones from './pages/Competiciones';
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

type TabId =
  | 'continentes'
  | 'competiciones'
  | 'selecciones'
  | 'equipos'
  | 'jugadores'
  | 'base-de-datos'
  | 'settings';

/**
 * Cada tab tiene su propia ruta (las tres vistas de Home conservan además
 * su `?view=` interno). Compartir `/` entre tabs rompía la navegación de
 * Ionic al volver desde otra pestaña (quedaba cacheada la página raíz).
 * Arranque: `/` redirige a Continentes.
 */
function useActiveTab(): TabId {
  const location = useLocation();
  if (location.pathname.startsWith('/continentes')) return 'continentes';
  if (location.pathname.startsWith('/competiciones') || location.pathname.startsWith('/ligas')) return 'competiciones';
  if (location.pathname.startsWith('/settings')) return 'settings';
  if (location.pathname.startsWith('/base-de-datos')) return 'base-de-datos';
  if (location.pathname.startsWith('/equipos')) return 'equipos';
  if (location.pathname.startsWith('/jugadores')) return 'jugadores';
  if (location.pathname.startsWith('/selecciones')) return 'selecciones';
  return 'continentes';
}

const TabBar: React.FC = () => {
  const active = useActiveTab();

  const buttonClass = (tab: TabId) => (tab === active ? 'tab-button tab-active' : 'tab-button');

  return (
    <IonTabBar slot="bottom" className="app-tab-bar">
      <IonTabButton
        tab="continentes"
        href="/continentes"
        selected={active === 'continentes'}
        className={buttonClass('continentes')}
      >
        <IonIcon icon={active === 'continentes' ? earth : earthOutline} />
        <IonLabel>Contin.</IonLabel>
      </IonTabButton>
      <IonTabButton
        tab="competiciones"
        href="/competiciones"
        selected={active === 'competiciones'}
        className={`${buttonClass('competiciones')} tab-competiciones`}
      >
        <IonIcon icon={active === 'competiciones' ? trophy : trophyOutline} />
        <IonLabel>Competiciones</IonLabel>
      </IonTabButton>
      <IonTabButton
        tab="selecciones"
        href="/selecciones?view=selecciones"
        selected={active === 'selecciones'}
        className={buttonClass('selecciones')}
      >
        <IonIcon icon={active === 'selecciones' ? globe : globeOutline} />
        <IonLabel>Selec.</IonLabel>
      </IonTabButton>
      <IonTabButton
        tab="equipos"
        href="/equipos?view=equipos"
        selected={active === 'equipos'}
        className={buttonClass('equipos')}
      >
        <IonIcon icon={active === 'equipos' ? football : footballOutline} />
        <IonLabel>Equipos</IonLabel>
      </IonTabButton>
      <IonTabButton
        tab="jugadores"
        href="/jugadores?view=jugadores"
        selected={active === 'jugadores'}
        className={buttonClass('jugadores')}
      >
        <IonIcon icon={active === 'jugadores' ? person : personOutline} />
        <IonLabel>Jugad.</IonLabel>
      </IonTabButton>
      <IonTabButton
        tab="base-de-datos"
        href="/base-de-datos"
        selected={active === 'base-de-datos'}
        className={buttonClass('base-de-datos')}
      >
        <IonIcon icon={active === 'base-de-datos' ? server : serverOutline} />
        <IonLabel>B.Datos</IonLabel>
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
          <Route path="/" element={<Navigate to="/continentes" replace />} />
          <Route path="/selecciones" element={<Home />} />
          <Route path="/equipos" element={<Home />} />
          <Route path="/jugadores" element={<Home />} />
          <Route path="/continentes" element={<Continentes />} />
          <Route path="/competiciones" element={<Competiciones />} />
          <Route path="/ligas" element={<Navigate to="/competiciones" replace />} />
          <Route path="/base-de-datos" element={<Database />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/continentes" replace />} />
        </IonRouterOutlet>

        <TabBar />
      </IonTabs>
    </IonReactRouter>
  </IonApp>
);

export default App;
