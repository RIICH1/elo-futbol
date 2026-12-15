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
  earthOutline,
  earth,
  flagOutline,
  flag,
  footballOutline,
  football,
  globeOutline,
  globe,
  personOutline,
  person,
  serverOutline,
  server,
  settingsOutline,
  settings,
} from 'ionicons/icons';
import { Navigate, Route, useLocation } from 'react-router-dom';

import Continentes from './pages/Continentes';
import Database from './pages/Database';
import Home from './pages/Home';
import Mundo from './pages/Mundo';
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
  | 'mundo'
  | 'continente'
  | 'selecciones'
  | 'clubes'
  | 'jugadores'
  | 'datos'
  | 'opciones';

/**
 * Bottom nav fijo de 7 ítems (orden exacto del Esqueleto Modal):
 * Mundo | Continente | Selecciones | Clubes | Jugadores | Datos | Opciones.
 * Cada pestaña es un esqueleto independiente con su propio stack de niveles
 * (sin filtros ni viewMode); las rutas viejas redirigen a la nueva.
 */
function useActiveTab(): TabId {
  const location = useLocation();
  if (location.pathname.startsWith('/mundo')) return 'mundo';
  if (location.pathname.startsWith('/continente')) return 'continente';
  if (location.pathname.startsWith('/selecciones')) return 'selecciones';
  if (location.pathname.startsWith('/clubes') || location.pathname.startsWith('/equipos')) return 'clubes';
  if (location.pathname.startsWith('/jugadores')) return 'jugadores';
  if (location.pathname.startsWith('/datos') || location.pathname.startsWith('/base-de-datos')) return 'datos';
  if (location.pathname.startsWith('/opciones') || location.pathname.startsWith('/settings')) return 'opciones';
  if (location.pathname.startsWith('/competiciones') || location.pathname.startsWith('/ligas')) return 'mundo';
  return 'mundo';
}

const TabBar: React.FC = () => {
  const active = useActiveTab();

  const buttonClass = (tab: TabId) => (tab === active ? 'tab-button tab-active' : 'tab-button');

  return (
    <IonTabBar slot="bottom" className="app-tab-bar">
      <IonTabButton
        tab="mundo"
        href="/mundo"
        selected={active === 'mundo'}
        className={buttonClass('mundo')}
      >
        <IonIcon icon={active === 'mundo' ? earth : earthOutline} />
        <IonLabel>Mundo</IonLabel>
      </IonTabButton>
      <IonTabButton
        tab="continente"
        href="/continente"
        selected={active === 'continente'}
        className={buttonClass('continente')}
      >
        <IonIcon icon={active === 'continente' ? globe : globeOutline} />
        <IonLabel>Continente</IonLabel>
      </IonTabButton>
      <IonTabButton
        tab="selecciones"
        href="/selecciones"
        selected={active === 'selecciones'}
        className={buttonClass('selecciones')}
      >
        <IonIcon icon={active === 'selecciones' ? flag : flagOutline} />
        <IonLabel>Selecciones</IonLabel>
      </IonTabButton>
      <IonTabButton
        tab="clubes"
        href="/clubes"
        selected={active === 'clubes'}
        className={buttonClass('clubes')}
      >
        <IonIcon icon={active === 'clubes' ? football : footballOutline} />
        <IonLabel>Clubes</IonLabel>
      </IonTabButton>
      <IonTabButton
        tab="jugadores"
        href="/jugadores"
        selected={active === 'jugadores'}
        className={buttonClass('jugadores')}
      >
        <IonIcon icon={active === 'jugadores' ? person : personOutline} />
        <IonLabel>Jugadores</IonLabel>
      </IonTabButton>
      <IonTabButton
        tab="datos"
        href="/datos"
        selected={active === 'datos'}
        className={buttonClass('datos')}
      >
        <IonIcon icon={active === 'datos' ? server : serverOutline} />
        <IonLabel>Datos</IonLabel>
      </IonTabButton>
      <IonTabButton
        tab="opciones"
        href="/opciones"
        selected={active === 'opciones'}
        className={buttonClass('opciones')}
      >
        <IonIcon icon={active === 'opciones' ? settings : settingsOutline} />
        <IonLabel>Opciones</IonLabel>
      </IonTabButton>
    </IonTabBar>
  );
};

const App: React.FC = () => (
  <IonApp>
    <IonReactRouter>
      <IonTabs>
        <IonRouterOutlet>
          <Route path="/" element={<Navigate to="/mundo" replace />} />
          <Route path="/mundo" element={<Mundo />} />
          <Route path="/continente" element={<Continentes />} />
          <Route path="/selecciones" element={<Home section="selecciones" />} />
          <Route path="/clubes" element={<Home section="clubes" />} />
          <Route path="/jugadores" element={<Home section="jugadores" />} />
          <Route path="/datos" element={<Database />} />
          <Route path="/opciones" element={<Settings />} />
          {/* Rutas viejas: las competiciones viven en Mundo/Continente. */}
          <Route path="/continentes" element={<Navigate to="/continente" replace />} />
          <Route path="/competiciones" element={<Navigate to="/mundo" replace />} />
          <Route path="/ligas" element={<Navigate to="/mundo" replace />} />
          <Route path="/equipos" element={<Navigate to="/clubes" replace />} />
          <Route path="/base-de-datos" element={<Navigate to="/datos" replace />} />
          <Route path="/settings" element={<Navigate to="/opciones" replace />} />
          <Route path="*" element={<Navigate to="/mundo" replace />} />
        </IonRouterOutlet>

        <TabBar />
      </IonTabs>
    </IonReactRouter>
  </IonApp>
);

export default App;
