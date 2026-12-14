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
import { settingsOutline, trophyOutline } from 'ionicons/icons';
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
          {/* React Router v7 (con Ionic 9): API `element`, sin `exact`/`Redirect`. */}
          <Route path="/" element={<Home />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </IonRouterOutlet>

        <IonTabBar
          slot="bottom"
          style={{
            '--background': '#10240F',
            '--color': '#8FAE94',
            '--border': '0',
            borderTop: '1px solid rgba(129, 199, 132, 0.35)',
          }}
        >
          <IonTabButton tab="ranking" href="/" style={{ '--color-selected': '#81C784' }}>
            <IonIcon icon={trophyOutline} />
            <IonLabel>Ranking</IonLabel>
          </IonTabButton>
          <IonTabButton tab="settings" href="/settings" style={{ '--color-selected': '#81C784' }}>
            <IonIcon icon={settingsOutline} />
            <IonLabel>Configuración</IonLabel>
          </IonTabButton>
        </IonTabBar>
      </IonTabs>
    </IonReactRouter>
  </IonApp>
);

export default App;
