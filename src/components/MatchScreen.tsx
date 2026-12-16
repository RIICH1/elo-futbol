import { IonIcon } from '@ionic/react';
import { App as CapacitorApp } from '@capacitor/app';
import { chevronForwardOutline } from 'ionicons/icons';
import { useEffect, useMemo, useState } from 'react';

import {
  escudoHistorico,
  escudoPorClubId,
  fotoJugador,
  getJugadorPorId,
  getPartidosDeJugadorBaseDatos,
  urlBanderaSeleccion,
  type AlineacionPartido,
  type JugadorAlineacionGlobal,
  type JugadorPartido,
  type PartidoGlobal,
  type PartidoSeleccion,
} from '../services/elo.service';
import { useAnioGlobal } from './AnioSelector';
import { MatchDetailModal } from '../pages/Home';
import PlayerDetail from '../pages/PlayerDetail';
import type { Player } from '../types/transfermarkt';

import '../pages/Database.css';

/** "2024-06-20" -> "20/06/2024". */
export function formatFecha(iso: string): string {
  const partes = iso.split('-');
  return partes.length === 3 ? `${partes[2]}/${partes[1]}/${partes[0]}` : iso;
}

export function formatDelta(delta: number): string {
  const txt = String(Math.abs(delta).toFixed(1)).replace('.', ',');
  return delta > 0 ? `+${txt}` : delta < 0 ? `−${txt}` : txt;
}

export function deltaClass(delta: number): string {
  return delta > 0 ? 'positive' : delta < 0 ? 'negative' : 'neutral';
}

/**
 * Escudo de una selección en un año: histórico verificado (misma fuente que
 * las listas); sin asset verificado devuelve '' (la UI oculta el <img>).
 * Nunca el escudo actual para un año viejo.
 */
export function escudoDeSeleccion(id: number, anio: number): string {
  return escudoHistorico(id, anio) ?? '';
}

function ocultarImg(e: React.SyntheticEvent<HTMLImageElement>) {
  e.currentTarget.style.display = 'none';
}

/** Adapta un partido global al detalle compartido (propia = local). */
export function partidoSeleccionDe(p: PartidoGlobal): PartidoSeleccion {
  return {
    fecha: p.fecha,
    rival: p.visitante.nombre,
    rivalId: p.visitante.id,
    condicion: p.condicionLocal,
    etapa: p.etapa,
    torneo: p.torneo,
    gf: p.golesLocal,
    gc: p.golesVisitante,
    detalle: p.detalle,
    oficial: p.oficial,
    w: p.wLocal ?? 0,
    resultado: p.golesLocal > p.golesVisitante ? 'V' : p.golesLocal === p.golesVisitante ? 'E' : 'D',
    deltaElo: p.deltaEloLocal ?? 0,
    eloDespues: p.eloLocalDespues ?? 0,
  };
}

/** Alineación real de TM (aufstellung) adaptada al detalle compartido. */
export function alineacionDe(p: PartidoGlobal): AlineacionPartido | null {
  // Sin datos se guarda [] + sin_datos (nunca alineación inventada).
  if (!p.alineaciones || Array.isArray(p.alineaciones)) return null;
  const map = (lista: JugadorAlineacionGlobal[]) =>
    lista.map((j) => ({
      tmId: j.tmId,
      nombre: j.nombre,
      posicion: j.posicion,
      foto: j.foto,
      rol: j.rol,
      goles: 0,
      amarillas: 0,
      rojas: 0,
    }));
  return {
    propia: map(p.alineaciones.local),
    rival: map(p.alineaciones.visitante),
    eventos: [],
  };
}

export const PartidoGlobalRow: React.FC<{
  partido: PartidoGlobal;
  anio: number;
  onOpen: (p: PartidoGlobal) => void;
}> = ({ partido: p, anio, onOpen }) => (
  <div
    className="bd-partido-row bd-partido-row-tap"
    role="button"
    tabIndex={0}
    onClick={() => onOpen(p)}
    onKeyDown={(e) => {
      if (e.key === 'Enter' || e.key === ' ') onOpen(p);
    }}
  >
    <div className="bd-partido-fecha">{formatFecha(p.fecha)}</div>
    <div className="bd-partido-main">
      <div className="bd-partido-line1">
        <img
          className="bd-escudo"
          src={escudoDeSeleccion(p.local.id, anio)}
          alt=""
          loading="lazy"
          onError={ocultarImg}
        />
        <b>{p.local.nombre}</b>
        <span className="bd-partido-score">
          {p.golesLocal}–{p.golesVisitante}
        </span>
        <b>{p.visitante.nombre}</b>
        <img
          className="bd-escudo"
          src={escudoDeSeleccion(p.visitante.id, anio)}
          alt=""
          loading="lazy"
          onError={ocultarImg}
        />
        {p.detalle ? <span className="bd-partido-cond"> {p.detalle}</span> : null}
      </div>
      <div className="bd-partido-torneo">
        {p.torneo}
        {p.etapa ? ` · ${p.etapa}` : ''}
        {p.sede === 'neutral' ? ' · sede neutral' : ''}
        {p.oficial === false ? ' · No oficial (W atenuado)' : ''}
      </div>
      <div className="bd-partido-deltas">
        {p.sinElo ? (
          <span className="bd-delta neutral">ELO no calculado — club pendiente de mapeo (sin ID de Transfermarkt)</span>
        ) : (
          <>
            <span className={`bd-delta ${deltaClass(p.deltaEloLocal ?? 0)}`}>
              {p.local.nombre} ΔELO {formatDelta(p.deltaEloLocal ?? 0)}
            </span>
            <span className={`bd-delta ${deltaClass(p.deltaEloVisitante ?? 0)}`}>
              {p.visitante.nombre} ΔELO {formatDelta(p.deltaEloVisitante ?? 0)}
            </span>
          </>
        )}
      </div>
    </div>
    <IonIcon icon={chevronForwardOutline} className="bd-partido-chevron" aria-hidden="true" />
  </div>
);

interface MatchContexto {
  partido: PartidoSeleccion;
  alineacion: AlineacionPartido | null;
  propiaNombre: string;
  propiaId: number | null;
  escudoPropiaUrl: string | null;
  escudoRivalUrl: string | null;
  banderaPropiaUrl: string | null;
  banderaRivalUrl: string | null;
}

export interface MatchScreenProps {
  partido: PartidoSeleccion;
  alineacion: AlineacionPartido | null;
  propiaNombre: string;
  propiaId?: number | null;
  escudoPropiaUrl: string | null;
  escudoRivalUrl: string | null;
  banderaPropiaUrl: string | null;
  banderaRivalUrl: string | null;
  /** Volver al nivel anterior (salir del partido). */
  onClose: () => void;
}

interface JugadorAbierto {
  player: Player;
  elo: number;
  flagUrl: string | null;
  tmId: number | null;
}

/**
 * Último nivel del Esqueleto Modal: el Modal de Partido. Nunca monta dos
 * pantallas a la vez y nunca abre otro modal encima: tocar un jugador de la
 * alineación REEMPLAZA el partido por la ficha (back vuelve exacto al
 * partido, sin capas residuales) y el botón atrás de Android sigue esa
 * misma pila de un solo nivel visible.
 */
export const MatchScreen: React.FC<MatchScreenProps> = (props) => {
  const [ctx, setCtx] = useState<MatchContexto>({
    partido: props.partido,
    alineacion: props.alineacion,
    propiaNombre: props.propiaNombre,
    propiaId: props.propiaId ?? null,
    escudoPropiaUrl: props.escudoPropiaUrl,
    escudoRivalUrl: props.escudoRivalUrl,
    banderaPropiaUrl: props.banderaPropiaUrl,
    banderaRivalUrl: props.banderaRivalUrl,
  });
  const [jugador, setJugador] = useState<JugadorAbierto | null>(null);
  const [anioGlobal] = useAnioGlobal();

  const partidosJugador = useMemo(
    () =>
      jugador?.tmId != null
        ? getPartidosDeJugadorBaseDatos(jugador.tmId, anioGlobal)
        : [],
    [jugador, anioGlobal],
  );

  // Botón atrás de Android: primero cierra la ficha (vuelve al partido);
  // sin ficha abierta, sale del partido al nivel anterior.
  useEffect(() => {
    let handle: { remove: () => void } | null = null;
    let cancelled = false;
    void CapacitorApp.addListener('backButton', () => {
      if (jugador) setJugador(null);
      else props.onClose();
    }).then((h) => {
      if (cancelled) h.remove();
      else handle = h;
    });
    return () => {
      cancelled = true;
      handle?.remove();
    };
    // props.onClose se lee al momento del back; no re-registrar por identidad.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jugador]);

  const handlePlayerTap = async (j: JugadorPartido, lado: 'propia' | 'rival') => {
    const esPropia = lado === 'propia';
    const u = j.tmId != null ? await getJugadorPorId(j.tmId) : null;
    const clubNombre = esPropia ? ctx.propiaNombre : ctx.partido.rival;
    const fallback: Player = {
      name: j.nombre,
      age: '',
      position: j.posicion ?? '',
      normalizedPosition: j.posicion ?? '',
      club: clubNombre,
      clubUrl: `https://www.transfermarkt.com.ar/x/startseite/verein/${
        esPropia ? ctx.propiaId ?? u?.seleccionId ?? '' : ctx.partido.rivalId ?? ''
      }`,
      clubLogoUrl: (esPropia ? ctx.escudoPropiaUrl : ctx.escudoRivalUrl) ?? '',
      nationality: clubNombre,
      value: '',
      valueEur: null,
      photoUrl: j.foto ?? fotoJugador(j.tmId) ?? '',
      profileUrl:
        j.tmId != null ? `https://www.transfermarkt.com.ar/jugador/profil/spieler/${j.tmId}` : '',
    };
    const player: Player = u
      ? {
          ...fallback,
          name: u.nombre || fallback.name,
          position: u.posicion ?? fallback.position,
          normalizedPosition: u.posicion ?? fallback.normalizedPosition,
          club: fallback.club,
          clubUrl: fallback.clubUrl,
          clubLogoUrl: fallback.clubLogoUrl,
          nationality: u.nacionalidad ?? fallback.nationality,
          value: u.valorTexto ?? fallback.value,
          valueEur: u.valorEur ?? fallback.valueEur,
          photoUrl: u.fotoUrl ?? fallback.photoUrl,
          profileUrl:
            u.tmId > 0
              ? `https://www.transfermarkt.com.ar/jugador/profil/spieler/${u.tmId}`
              : fallback.profileUrl,
        }
      : fallback;
    setJugador({
      player,
      elo: 0,
      flagUrl: urlBanderaSeleccion(
        u?.seleccionId ?? (esPropia ? ctx.propiaId : ctx.partido.rivalId ?? null),
      ),
      tmId: j.tmId,
    });
  };

  if (jugador) {
    return (
      <PlayerDetail
        player={jugador.player}
        elo={jugador.elo}
        flagUrl={jugador.flagUrl}
        isOpen
        onClose={() => setJugador(null)}
        partidos={partidosJugador}
        onOpenPartido={(item) => {
          const anio = Number(item.partido.fecha.slice(0, 4)) || 0;
          setCtx({
            partido: item.partido,
            alineacion: item.alineacion,
            propiaNombre: item.seleccionNombre,
            propiaId: item.seleccionId,
            escudoPropiaUrl: escudoDeSeleccion(item.seleccionId, anio),
            escudoRivalUrl: item.partido.rivalId
              ? escudoDeSeleccion(item.partido.rivalId, anio)
              : escudoPorClubId(''),
            banderaPropiaUrl: urlBanderaSeleccion(item.seleccionId),
            banderaRivalUrl: urlBanderaSeleccion(item.partido.rivalId ?? null),
          });
          setJugador(null);
        }}
      />
    );
  }

  return (
    <MatchDetailModal
      partido={ctx.partido}
      alineacion={ctx.alineacion}
      seleccionNombre={ctx.propiaNombre}
      escudoPropiaUrl={ctx.escudoPropiaUrl}
      escudoRivalUrl={ctx.escudoRivalUrl}
      banderaPropiaUrl={ctx.banderaPropiaUrl}
      banderaRivalUrl={ctx.banderaRivalUrl}
      onClose={props.onClose}
      onPlayerTap={handlePlayerTap}
    />
  );
};
