import React, { useState } from 'react';
import {
  IonBadge,
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonTitle,
  IonToolbar,
} from '@ionic/react';
import { closeOutline, personCircleOutline } from 'ionicons/icons';

import type { PartidoDeJugador } from '../services/elo.service';
import type { Player } from '../types/transfermarkt';

import './PlayerDetail.css';
import './Home.css';

interface PlayerDetailProps {
  player: Player | null;
  /** ELO a mostrar en la cabecera (el mismo de la tarjeta), como texto simple. */
  elo: number;
  /** URL de bandera de la primera nacionalidad (opcional). */
  flagUrl?: string | null;
  isOpen: boolean;
  onClose: () => void;
  /** Partidos jugados cargados (nivel siguiente del Esqueleto Jugadores). */
  partidos?: PartidoDeJugador[];
  /** Abre el Modal de Partido como nivel siguiente (reemplaza esta ficha). */
  onOpenPartido?: (item: PartidoDeJugador) => void;
}

function formatFechaCorta(iso: string): string {
  const partes = iso.split('-');
  return partes.length === 3 ? `${partes[2]}/${partes[1]}/${partes[0]}` : iso;
}

function eloClass(elo: number): string {
  return elo > 0 ? 'positive' : elo < 0 ? 'negative' : 'neutral';
}

/**
 * Ficha de jugador con datos locales (base global 1872–1890): sin fetch en
 * vivo, sin spinner y sin círculos de ELO. El ELO va como texto a la derecha.
 */
const PlayerDetail: React.FC<PlayerDetailProps> = ({
  player,
  elo,
  flagUrl,
  isOpen,
  onClose,
  partidos,
  onOpenPartido,
}) => {
  const [clubLogoError, setClubLogoError] = useState(false);
  const [photoError, setPhotoError] = useState(false);

  const nationality = player?.nationality?.trim() || 'Desconocida';
  const showClubLogo = !!player?.clubLogoUrl && !clubLogoError;
  const showPhoto = !!player?.photoUrl && !photoError;

  if (!isOpen) return null;

  return (
    <div
      className="overlay-root open"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="overlay-panel">
        <IonHeader>
          <IonToolbar className="home-toolbar">
            <IonTitle>{player?.name ?? 'Detalle'}</IonTitle>
            <IonButtons slot="end">
              <IonButton onClick={onClose} aria-label="Cerrar">
                <IonIcon icon={closeOutline} />
              </IonButton>
            </IonButtons>
          </IonToolbar>
        </IonHeader>

        <IonContent className="home-content">
          {player && (
            <div className="detail-wrap">
              {/* Cabecera */}
              <div className="detail-header">
                <div className="detail-photo-wrap">
                  {showPhoto ? (
                    <img
                      className="detail-photo"
                      src={player.photoUrl}
                      alt={player.name}
                      onError={() => setPhotoError(true)}
                    />
                  ) : (
                    <IonIcon
                      icon={personCircleOutline}
                      style={{
                        width: '72px',
                        height: '72px',
                        fontSize: '56px',
                        color: '#8fae94',
                      }}
                      aria-label="Sin foto"
                    />
                  )}
                  {showClubLogo && (
                    <img
                      className="detail-shield"
                      src={player.clubLogoUrl}
                      alt=""
                      onError={() => setClubLogoError(true)}
                    />
                  )}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <h1 className="detail-name">{player.name}</h1>
                  <p className="detail-sub">
                    {player.normalizedPosition}
                    {player.age ? ` · ${player.age} años` : ''}
                  </p>
                  <p className="detail-sub">
                    {player.club}
                    {player.value ? ` · ${player.value}` : ''}
                  </p>
                  <div style={{ marginTop: '6px' }}>
                    {flagUrl && (
                      <img
                        className="bandera-img"
                        src={flagUrl}
                        alt=""
                        style={{ marginRight: '6px' }}
                      />
                    )}
                    <IonBadge color={nationality === 'Desconocida' ? 'medium' : 'success'}>
                      {nationality}
                    </IonBadge>
                  </div>
                </div>
                <div
                  className={`elo-text elo-text-big ${eloClass(elo)}`}
                  title="ELO del jugador"
                >
                  {Math.round(elo)}
                  <span className="elo-text-label">ELO</span>
                </div>
              </div>

              {/* Partidos jugados (Esqueleto Jugadores, nivel 2) */}
              {partidos && partidos.length > 0 && onOpenPartido && (
                <div className="detail-section">
                  <h3>Partidos jugados</h3>
                  {partidos.map((item, i) => (
                    <div
                      key={`${item.partido.fecha}-${item.partido.rival}-${i}`}
                      className="partido-row"
                      role="button"
                      tabIndex={0}
                      style={{ cursor: 'pointer' }}
                      onClick={() => onOpenPartido(item)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') onOpenPartido(item);
                      }}
                    >
                      <div className="partido-fecha">{formatFechaCorta(item.partido.fecha)}</div>
                      <div className="partido-main">
                        <div className="partido-line1">
                          <b>{item.seleccionNombre}</b>{' '}
                          <span className="partido-score">
                            {item.partido.gf}-{item.partido.gc}
                          </span>{' '}
                          vs <b>{item.partido.rival}</b>
                        </div>
                        <div className="partido-torneo">
                          {item.partido.torneo}
                          {item.partido.etapa ? ` · ${item.partido.etapa}` : ''}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </IonContent>
      </div>
    </div>
  );
};

export default PlayerDetail;
