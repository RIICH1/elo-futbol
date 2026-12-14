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
  footballOutline,
  globeOutline,
  personOutline,
  settingsOutline,
} from 'ionicons/icons';
import { Navigate, Route } from 'react-router-dom';

import Home from './pages/Home';
import Settings from './pages/Settings';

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

const App: React.FC = () => (
  <IonApp>
    <IonReactRouter>
      <IonTabs>
        <IonRouterOutlet>
          <Route path="/" element={<Home />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </IonRouterOutlet>

        <IonTabBar
          slot="bottom"
          style={{
            '--background': '#10240f',
            '--color': '#8FAE94',
            '--border': '0',
            borderTop: '1px solid rgba(129, 199, 132, 0.35)',
          }}
        >
          <IonTabButton tab="jugadores" href="/?view=jugadores" style={{ '--color-selected': '#81C784' }}>
            <IonIcon icon={personOutline} />
            <IonLabel>Jugadores</IonLabel>
          </IonTabButton>
          <IonTabButton tab="equipos" href="/?view=equipos" style={{ '--color-selected': '#81C784' }}>
            <IonIcon icon={footballOutline} />
            <IonLabel>Equipos</IonLabel>
          </IonTabButton>
          <IonTabButton tab="selecciones" href="/?view=selecciones" style={{ '--color-selected': '#81C784' }}>
            <IonIcon icon={globeOutline} />
            <IonLabel>Selecciones</IonLabel>
          </IonTabButton>
          <IonTabButton tab="settings" href="/settings" style={{ '--color-selected': '#81C784' }}>
            <IonIcon icon={settingsOutline} />
            <IonLabel>Config</IonLabel>
          </IonTabButton>
        </IonTabBar>
      </IonTabs>
    </IonReactRouter>
  </IonApp>
);

export default App;