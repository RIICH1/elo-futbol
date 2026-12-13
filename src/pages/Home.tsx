import {
  IonAlert,
  IonBadge,
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonInput,
  IonItem,
  IonLabel,
  IonList,
  IonPage,
  IonRefresher,
  IonRefresherContent,
  IonSelect,
  IonSelectOption,
  IonSpinner,
  IonText,
  IonThumbnail,
  IonTitle,
  IonToolbar,
} from '@ionic/react';
import { personCircleOutline, refreshOutline } from 'ionicons/icons';
import { useEffect, useMemo, useRef, useState } from 'react';

import {
  getCachedRanking,
  getRanking,
  isFresh,
  parseAge,
} from '../services/ranking.service';
import type { Player } from '../types/transfermarkt';

type SortKey = 'value' | 'age' | 'name';

function formatDate(ts: number | null): string {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('es-AR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// --------------------------------------------------------------------
// Fila de jugador (con fallback de foto)
// --------------------------------------------------------------------

const PlayerRow: React.FC<{ player: Player; rank: number }> = ({ player, rank }) => {
  const [imgError, setImgError] = useState(false);
  const showPhoto = player.photoUrl.length > 0 && !imgError;
  const nationality = player.nationality?.trim() || 'Desconocida';

  return (
    <IonItem>
      <IonThumbnail slot="start">
        {showPhoto ? (
          <img
            src={player.photoUrl}
            alt={player.name}
            loading="lazy"
            onError={() => setImgError(true)}
          />
        ) : (
          <IonIcon
            icon={personCircleOutline}
            style={{ width: '100%', height: '100%', fontSize: '40px', color: '#999' }}
          />
        )}
      </IonThumbnail>

      <IonLabel>
        <h2>{player.name}</h2>
        <p>
          {player.position || 'Sin posición'}
          {player.club ? ` • ${player.club}` : ''}
        </p>
        <p>
          {player.age ? `${player.age} años` : 'Edad s/d'}
          {player.value ? ` • ${player.value}` : ' • Valor s/d'}
        </p>
        <div style={{ marginTop: '4px' }}>
          <IonBadge color={nationality === 'Desconocida' ? 'medium' : 'primary'}>
            {nationality}
          </IonBadge>
        </div>
      </IonLabel>

      <IonBadge slot="end" color={rank <= 3 ? 'success' : 'medium'}>
        #{rank}
      </IonBadge>
    </IonItem>
  );
};

// --------------------------------------------------------------------
// Pantalla principal
// --------------------------------------------------------------------

const Home: React.FC = () => {
  const [players, setPlayers] = useState<Player[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const [stale, setStale] = useState(false);
  const [scrapedAt, setScrapedAt] = useState<number | null>(null);
  const [confirmForceOpen, setConfirmForceOpen] = useState(false);

  const [search, setSearch] = useState('');
  const [positionFilter, setPositionFilter] = useState<string>('');
  const [sortBy, setSortBy] = useState<SortKey>('value');

  const loadingRef = useRef(false);

  const applyResult = (result: Awaited<ReturnType<typeof getRanking>>) => {
    setPlayers(result.players);
    setScrapedAt(result.scrapedAt);
    setFromCache(result.fromCache);
    setStale(result.stale);
    setErrorMsg(result.error ?? null);
  };

  const load = async (forceRefresh: boolean): Promise<void> => {
    // Anti doble toque / anti martillo: una sola petición en curso.
    if (loadingRef.current) return;
    loadingRef.current = true;
    setRefreshing(forceRefresh);

    try {
      const result = await getRanking({ forceRefresh });
      applyResult(result);
    } catch (error) {
      // Incluir el código del plugin (BLOCKED, SCRAPING_ERROR…) si viene,
      // para que el cartel sea diagnóstico y no un genérico "sin datos".
      const message =
        error instanceof Error
          ? error.message
          : 'No se pudo obtener el ranking. Revisá tu conexión e intentá de nuevo.';
      const code = (error as { code?: unknown } | null)?.code;
      setErrorMsg(
        typeof code === 'string' && code.length > 0 && !message.startsWith(code)
          ? `${code}: ${message}`
          : message,
      );
    } finally {
      loadingRef.current = false;
      setLoading(false);
      setRefreshing(false);
    }
  };

  // Al abrir: caché TS al instante + llamada normal (el nativo
  // devuelve su caché de 24 h sin tocar la red si está fresca).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const cached = await getCachedRanking();
      if (!cancelled && cached) applyResult(cached);
      await load(false);
    })();
    return () => {
      cancelled = true;
    };
    // load/applyResult son estables en la práctica para este montaje único.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const positions = useMemo(() => {
    const unique = new Set(
      players.map((p) => p.position).filter((p) => p.trim().length > 0),
    );
    return [...unique].sort((a, b) => a.localeCompare(b, 'es'));
  }, [players]);

  const visiblePlayers = useMemo(() => {
    const query = search.trim().toLowerCase();
    const filtered = players.filter((p) => {
      const matchesSearch =
        query.length === 0 ||
        p.name.toLowerCase().includes(query) ||
        p.club.toLowerCase().includes(query) ||
        (p.nationality ?? '').toLowerCase().includes(query);
      const matchesPosition =
        positionFilter === '' || p.position === positionFilter;
      return matchesSearch && matchesPosition;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'value') {
        // Sin valor parseable => al final.
        return (b.valueEur ?? -1) - (a.valueEur ?? -1);
      }
      if (sortBy === 'age') {
        return (parseAge(a.age) ?? 999) - (parseAge(b.age) ?? 999);
      }
      return a.name.localeCompare(b.name, 'es');
    });
  }, [players, search, positionFilter, sortBy]);

  const hasData = players.length > 0;
  const fresh = isFresh(scrapedAt);

  // Botón manual: si los datos tienen <24 h, confirmar antes de
  // forzar un scraping nuevo contra Transfermarkt.
  const handleManualRefresh = () => {
    if (hasData && fresh) {
      setConfirmForceOpen(true);
    } else {
      void load(true);
    }
  };

  const handlePullRefresh = async (event: {
    detail: { complete: () => void };
  }) => {
    await load(true); // gesto explícito del usuario = confirmación
    event.detail.complete();
  };

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonTitle>Elo Futbol</IonTitle>
          <IonButtons slot="end">
            <IonButton
              onClick={handleManualRefresh}
              disabled={loading || refreshing}
              aria-label="Actualizar ranking"
            >
              {refreshing ? (
                <IonSpinner name="crescent" />
              ) : (
                <IonIcon slot="icon-only" icon={refreshOutline} />
              )}
            </IonButton>
          </IonButtons>
        </IonToolbar>
      </IonHeader>

      <IonContent>
        <IonRefresher slot="fixed" onIonRefresh={handlePullRefresh}>
          <IonRefresherContent />
        </IonRefresher>

        <div style={{ padding: '16px' }}>
          {/* Estado de caché / actualización */}
          <div style={{ marginBottom: '12px', fontSize: '13px', color: '#555' }}>
            <div>
              Última actualización: <strong>{formatDate(scrapedAt)}</strong>
            </div>
            <div style={{ marginTop: '4px', display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              {hasData && fromCache && !stale && (
                <IonBadge color="medium">Caché activa (24 h)</IonBadge>
              )}
              {hasData && stale && (
                <IonBadge color="warning">Datos vencidos — se muestra caché</IonBadge>
              )}
              {hasData && !fromCache && <IonBadge color="success">Actualizado recién</IonBadge>}
            </div>
            {errorMsg && (
              <div style={{ marginTop: '6px', color: '#b00020' }}>{errorMsg}</div>
            )}
          </div>

          {/* Controles */}
          <IonButton
            expand="block"
            onClick={handleManualRefresh}
            disabled={loading || refreshing}
            style={{ marginBottom: '12px' }}
          >
            {refreshing ? 'Actualizando…' : 'Actualizar ranking'}
          </IonButton>

          <IonInput
            label="Buscar"
            labelPlacement="stacked"
            placeholder="Jugador o club"
            value={search}
            onIonInput={(e) => setSearch(e.detail.value ?? '')}
            clearInput
          />

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: '12px',
              marginTop: '8px',
              marginBottom: '12px',
            }}
          >
            <IonSelect
              label="Posición"
              labelPlacement="stacked"
              value={positionFilter}
              onIonChange={(e) => setPositionFilter(e.detail.value ?? '')}
              interface="popover"
            >
              <IonSelectOption value="">Todas</IonSelectOption>
              {positions.map((pos) => (
                <IonSelectOption key={pos} value={pos}>
                  {pos}
                </IonSelectOption>
              ))}
            </IonSelect>

            <IonSelect
              label="Ordenar por"
              labelPlacement="stacked"
              value={sortBy}
              onIonChange={(e) => setSortBy(e.detail.value as SortKey)}
              interface="popover"
            >
              <IonSelectOption value="value">Valor de mercado</IonSelectOption>
              <IonSelectOption value="age">Edad (menor primero)</IonSelectOption>
              <IonSelectOption value="name">Nombre</IonSelectOption>
            </IonSelect>
          </div>

          {/* Lista / estados */}
          {loading && !hasData ? (
            <div style={{ textAlign: 'center', padding: '48px 16px' }}>
              <IonSpinner name="crescent" />
              <p style={{ color: '#666' }}>Cargando ranking…</p>
            </div>
          ) : !hasData ? (
            <div style={{ textAlign: 'center', padding: '32px 16px', color: '#666' }}>
              <p>Todavía no hay datos del ranking.</p>
              {errorMsg && (
                <IonText color="danger">
                  <p style={{ fontWeight: 600 }}>Error: {errorMsg}</p>
                </IonText>
              )}
              <p>La primera vez puede tardar: se scrapea página a página con pausas anti-bloqueo.</p>
              <IonButton onClick={() => void load(false)} disabled={refreshing}>
                Intentar de nuevo
              </IonButton>
            </div>
          ) : visiblePlayers.length === 0 ? (
            <p style={{ textAlign: 'center', color: '#666', padding: '24px' }}>
              Sin resultados para esos filtros.
            </p>
          ) : (
            <IonList>
              {visiblePlayers.map((player, index) => (
                <PlayerRow key={`${player.profileUrl}-${index}`} player={player} rank={index + 1} />
              ))}
            </IonList>
          )}
        </div>

        <IonAlert
          isOpen={confirmForceOpen}
          header="Forzar actualización"
          message="Los datos tienen menos de 24 horas. Esto vuelve a consultar Transfermarkt ahora (con pausas de seguridad). ¿Continuar?"
          buttons={[
            { text: 'Cancelar', role: 'cancel' },
            {
              text: 'Actualizar igual',
              handler: () => {
                void load(true);
              },
            },
          ]}
          onDidDismiss={() => setConfirmForceOpen(false)}
        />
      </IonContent>
    </IonPage>
  );
};

export default Home;
