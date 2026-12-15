import { CapacitorSQLite, SQLiteConnection } from '@capacitor-community/sqlite';
import type { SQLiteDBConnection } from '@capacitor-community/sqlite';
import { Preferences } from '@capacitor/preferences';

import tipo2025 from '../../public/historico/2025.json';
import seleccionesData from '../../public/historico/selecciones.json';
import torneosNacionalesData from '../../public/historico/torneos_nacionales.json';
import argentinaEloData from '../../public/historico/selecciones_elo/3437.json';
import uruguayEloData from '../../public/historico/selecciones_elo/3449.json';
import brasilEloData from '../../public/historico/selecciones_elo/3439.json';
import baseDatosIndexData from '../../public/historico/base_datos/index.json';
import baseDatos1872Data from '../../public/historico/base_datos/1872.json';
import baseDatos1888Data from '../../public/historico/base_datos/1888.json';
import baseDatos1889Data from '../../public/historico/base_datos/1889.json';
import baseDatos1890Data from '../../public/historico/base_datos/1890.json';
import seleccionesGlobalData from '../../public/historico/base_datos/selecciones_global.json';
import clubesGlobalData from '../../public/historico/base_datos/clubes_global.json';
import argentinaJugadoresData from '../../public/historico/seleccion_jugadores/3437.json';
import uruguayJugadoresData from '../../public/historico/seleccion_jugadores/3449.json';
import banderasData from '../../public/historico/seleccion_jugadores/banderas.json';
import jugadoresFotosData from '../../public/historico/jugadores_fotos.json';

/** Retratos versionados por id TM (og:image de cada ficha), scrapeados una vez. */
const FOTO_POR_TM_ID: Record<string, string> = (jugadoresFotosData as any).fotos ?? {};

/** Foto conocida de un jugador por su id TM (mapa scrapeado), o null. */
export function fotoJugador(tmId: number | null | undefined): string | null {
  if (tmId == null) return null;
  return FOTO_POR_TM_ID[String(tmId)] ?? null;
}

/** Ids de bandera TM (flagge) por id de selección, verificados en las fichas. */
const BANDERA_ID_POR_SELECCION: Record<string, number> = banderasData as Record<string, number>;

/** URL de la bandera de una selección (primera nacionalidad), o null. */
export function urlBanderaSeleccion(seleccionId: number | null | undefined): string | null {
  if (seleccionId == null) return null;
  const flagId = BANDERA_ID_POR_SELECCION[String(seleccionId)];
  return flagId != null
    ? `https://img.a.transfermarkt.technology/flagge/begegnungslider/${flagId}.png`
    : null;
}
import type { MatchEvent } from '../types/transfermarkt';
import {
  calcularCurvaEloJugador,
  type CurvaEloJugador,
  type EloJugadorAnioBase,
} from './eloJugadorCurva';

export type { CurvaEloJugador, EloJugadorAnioDinamico } from './eloJugadorCurva';

/**
 * JSON 2025 embebido en el bundle (Vite copia `public/` a `www/` al build,
 * pero en Capacitor/Safari web el fetch de esa ruta puede fallar por
 * origen/ruta. Al importarlo estático queda incluido en el bundle y la
 * importación no depende de la red.
 */
const HISTORICO_2025_EMBEDDED = tipo2025 as {
  anio?: number;
  equipos?: any[];
  jugadores_argentinos?: any[];
  jugadores?: any[];
  ligas?: any[];
};

export interface HistoricoLiga {
  nombre: string;
  torneos: string[];
}

const HISTORICO_2025_LIGAS: HistoricoLiga[] = (HISTORICO_2025_EMBEDDED.ligas ?? []).map((l: any) => ({
  nombre: String(l?.nombre ?? ''),
  torneos: Array.isArray(l?.torneos) ? l.torneos.map((t: any) => String(t)) : [],
}));

export async function getLigasHistorico(year: number): Promise<HistoricoLiga[]> {
  if (year !== 2025) return [];
  return HISTORICO_2025_LIGAS;
}

// ---------------------------------------------------------------------
// Selecciones nacionales (top 50 FIFA, ELO base 0 por ahora)
// ---------------------------------------------------------------------

/** Datos de plantilla de una selección (snapshot de Transfermarkt). */
export interface PlantillaSeleccion {
  jugadores: number | null;
  edadMedia: number | null;
  /** Valor total de mercado ya formateado ("929,5 M€"); null si no hay dato. */
  valorTotal: string | null;
}

/** Un título ganado (solo campeonatos, nunca subcampeonatos). */
export interface LogroSeleccion {
  torneo: string;
  cantidad: number;
  /** Años/temporadas en que se ganó, tal como los publica TM ("2022", "58/59"). */
  anios: string[];
  /** Imagen del trofeo (erfolge de TM); null si no hay. */
  imagen: string | null;
}

/** Una selección nacional del ranking (tabla `elo_selecciones`). */
export interface SeleccionSummary {
  /** Id de Transfermarkt de la selección. */
  id: number;
  nombre: string;
  /** URL del escudo (wappen de Transfermarkt). "" si no se conoce. */
  escudo: string;
  elo: number;
  confederacion: string;
  /** Puesto en el ranking FIFA del JSON (informativo; el orden es por ELO). */
  rankingFifa?: number;
  /** Datos de plantilla; null/undefined si la fuente no los tenía. */
  plantilla?: PlantillaSeleccion | null;
  /** Fecha de fundación formateada ("21 feb 1893"); null si no hay dato. */
  fundacion?: string | null;
  /**
   * Títulos ganados por competición. `undefined` = sin datos cargados;
   * `[]` = cargado y la selección no tiene títulos registrados.
   */
  logros?: LogroSeleccion[] | null;
  /** Estadísticas históricas acumuladas (solo selecciones con ELO calculado). */
  victorias?: number;
  empates?: number;
  derrotas?: number;
  pj?: number;
  gf?: number;
  gc?: number;
  /** ELO al cierre de cada año con partidos (para la gráfica de evolución). */
  eloPorAnio?: EloAnio[];
  /** Lista completa de partidos calculados (con ΔELO), orden cronológico asc. */
  partidos?: PartidoSeleccion[];
}

/** Un partido de la serie histórica de una selección (3437.json → partidos). */
export interface PartidoSeleccion {
  /** Fecha ISO "2024-06-20". */
  fecha: string;
  rival: string;
  /** Id TM del rival (para resolver su escudo histórico); null si no consta. */
  rivalId?: number | null;
  /** 'H' local · 'A' visitante · 'N' nominal/neutro según TM. */
  condicion: string;
  /** Instancia/ronda según TM ("Grupo A", "Final"...); null si no consta. */
  etapa: string | null;
  torneo: string;
  gf: number;
  gc: number;
  /** "pen." / "pró." si TM lo indica; "" en caso contrario. */
  detalle: string;
  /** false si el partido es anterior al primer oficial (1872-11-30). */
  oficial?: boolean;
  /** W aplicado a esta selección (1/0.5/0 oficial; 0.75/0.25 si no oficial). */
  w?: number;
  resultado: 'V' | 'E' | 'D';
  /** Variación de ELO que aplicó este partido (1 decimal). */
  deltaElo: number;
  /** ELO de la selección inmediatamente después del partido. */
  eloDespues: number;
}

/** Fila de `elo_por_anio` en el JSON histórico de una selección (3437.json). */
export interface EloAnio {
  anio: number;
  elo: number;
  pj: number;
  victorias: number;
  empates: number;
  derrotas: number;
  gf: number;
  gc: number;
}

/** Año de la foto de selecciones importada (coincide con el JSON). */
export const SELECCIONES_ANIO = 2026;

const SELECCIONES_EMBEDDED_RAW: any[] = Array.isArray((seleccionesData as any).selecciones)
  ? (seleccionesData as any).selecciones
  : ((seleccionesData as any) ?? []);

function seleccionDesdeFila(row: any): SeleccionSummary {
  // Logros: en el JSON viene como array; en SQLite como texto JSON.
  let logros: LogroSeleccion[] | null | undefined;
  if (Array.isArray(row.logros)) {
    logros = row.logros;
  } else if (typeof row.logros === 'string' && row.logros.trim() !== '') {
    try {
      const parsed = JSON.parse(row.logros);
      logros = Array.isArray(parsed) ? parsed : null;
    } catch {
      logros = null;
    }
  } else if (row.logros != null) {
    logros = null;
  }

  // Plantilla: objeto en el JSON; columnas sueltas en SQLite.
  let plantilla: PlantillaSeleccion | null | undefined;
  if (row.plantilla && typeof row.plantilla === 'object') {
    plantilla = {
      jugadores: row.plantilla.jugadores != null ? Number(row.plantilla.jugadores) : null,
      edadMedia: row.plantilla.edadMedia != null ? Number(row.plantilla.edadMedia) : null,
      valorTotal: row.plantilla.valorTotal != null ? String(row.plantilla.valorTotal) : null,
    };
  } else if (
    row.plantilla_jugadores != null ||
    row.edad_media != null ||
    row.valor_plantilla != null
  ) {
    plantilla = {
      jugadores: row.plantilla_jugadores != null ? Number(row.plantilla_jugadores) : null,
      edadMedia: row.edad_media != null ? Number(row.edad_media) : null,
      valorTotal: row.valor_plantilla != null ? String(row.valor_plantilla) : null,
    };
  }

  return {
    id: Number(row.id ?? 0),
    nombre: String(row.nombre ?? ''),
    escudo: String(row.escudo ?? ''),
    elo: Number(row.elo ?? 0),
    confederacion: String(row.confederacion ?? ''),
    rankingFifa:
      row.rankingFifa != null
        ? Number(row.rankingFifa)
        : row.ranking_fifa != null && Number(row.ranking_fifa) > 0
          ? Number(row.ranking_fifa)
          : undefined,
    plantilla,
    fundacion: row.fundacion != null ? String(row.fundacion) : null,
    logros,
    victorias: row.victorias != null ? Number(row.victorias) : undefined,
    empates: row.empates != null ? Number(row.empates) : undefined,
    derrotas: row.derrotas != null ? Number(row.derrotas) : undefined,
    pj: row.pj != null ? Number(row.pj) : undefined,
    gf: row.gf != null ? Number(row.gf) : undefined,
    gc: row.gc != null ? Number(row.gc) : undefined,
    eloPorAnio: parseEloPorAnio(row),
    partidos: parsePartidos(row),
  };
}

function parsePartidos(row: any): PartidoSeleccion[] | undefined {
  let raw: any = null;
  if (Array.isArray(row.partidos)) raw = row.partidos;
  else if (typeof row.partidos_hist === 'string' && row.partidos_hist.trim() !== '') {
    try {
      raw = JSON.parse(row.partidos_hist);
    } catch {
      return undefined;
    }
  }
  if (!Array.isArray(raw)) return undefined;
  return raw
    .filter((p) => p && p.fecha && p.rival)
    .map((p) => ({
      fecha: String(p.fecha),
      rival: String(p.rival),
      rivalId: p.rivalId != null ? Number(p.rivalId) : null,
      condicion: String(p.condicion ?? 'N'),
      etapa: p.etapa != null ? String(p.etapa) : null,
      torneo: String(p.torneo ?? ''),
      gf: Number(p.gf ?? 0),
      gc: Number(p.gc ?? 0),
      detalle: String(p.detalle ?? ''),
      oficial: p.oficial !== false,
      w: p.w != null ? Number(p.w) : undefined,
      resultado: (p.resultado === 'V' || p.resultado === 'E' || p.resultado === 'D'
        ? p.resultado
        : p.gf > p.gc
          ? 'V'
          : p.gf === p.gc
            ? 'E'
            : 'D') as PartidoSeleccion['resultado'],
      deltaElo: Number(p.deltaElo ?? 0),
      eloDespues: Number(p.eloDespues ?? 0),
    }));
}

function parseEloPorAnio(row: any): EloAnio[] | undefined {
  let raw: any = null;
  if (Array.isArray(row.elo_por_anio)) raw = row.elo_por_anio;
  else if (Array.isArray(row.eloPorAnio)) raw = row.eloPorAnio;
  else if (typeof row.elo_hist === 'string' && row.elo_hist.trim() !== '') {
    try {
      raw = JSON.parse(row.elo_hist);
    } catch {
      return undefined;
    }
  }
  if (!Array.isArray(raw)) return undefined;
  return raw
    .filter((y) => y && y.anio != null)
    .map((y) => ({
      anio: Number(y.anio),
      elo: Number(y.elo ?? 0),
      pj: Number(y.pj ?? 0),
      victorias: Number(y.victorias ?? 0),
      empates: Number(y.empates ?? 0),
      derrotas: Number(y.derrotas ?? 0),
      gf: Number(y.gf ?? 0),
      gc: Number(y.gc ?? 0),
    }))
    .sort((a, b) => a.anio - b.anio);
}

/**
 * Históricos ELO calculados embebidos, uno por selección procesada
 * (Argentina 3437, Uruguay 3449, Brasil 3439).
 */
const HISTORICOS_ELO_EMBEDDED: any[] = [
  argentinaEloData as any,
  uruguayEloData as any,
  brasilEloData as any,
];

/**
 * Series del cálculo global multilateral desde 1888
 * (`base_datos/selecciones_global.json`, generado por
 * `scripts/historico/generate_base_datos_global.cjs`).
 */
const GLOBALES_ELO_EMBEDDED: any[] = Array.isArray(
  (seleccionesGlobalData as any)?.selecciones,
)
  ? ((seleccionesGlobalData as any).selecciones as any[])
  : [];

/** Ids con serie individual (fuente histórica actual de ARG/URU/BRA). */
const IDS_SERIE_INDIVIDUAL = new Set(
  HISTORICOS_ELO_EMBEDDED.map((d) => Number((d as any)?.seleccionId ?? 0)).filter(Boolean),
);

/** Aplica un JSON histórico (individual o global) sobre su selección. */
function aplicarUnHistorico(list: SeleccionSummary[], data: any): SeleccionSummary[] {
  if (!data || !Array.isArray(data.elo_por_anio) || data.elo_por_anio.length === 0) {
    return list;
  }
  const resumen = data.resumen ?? {};
  const targetId = Number(data.seleccionId ?? 0);
  if (!targetId) return list;
  const overlay = (s: SeleccionSummary): SeleccionSummary => ({
    ...s,
    elo: Number(data.elo_actual ?? s.elo),
    victorias: resumen.victorias != null ? Number(resumen.victorias) : s.victorias,
    empates: resumen.empates != null ? Number(resumen.empates) : s.empates,
    derrotas: resumen.derrotas != null ? Number(resumen.derrotas) : s.derrotas,
    pj: resumen.pj != null ? Number(resumen.pj) : s.pj,
    gf: resumen.gf != null ? Number(resumen.gf) : s.gf,
    gc: resumen.gc != null ? Number(resumen.gc) : s.gc,
    eloPorAnio: parseEloPorAnio(data),
    partidos: parsePartidos(data) ?? s.partidos,
  });
  if (list.some((s) => s.id === targetId)) {
    return list.map((s) => (s.id === targetId ? overlay(s) : s));
  }
  // Selección histórica fuera del top 50 (ej. Irlanda 3509): se agrega al
  // ranking solo con los datos del histórico (nombre/confederación del JSON).
  return [
    ...list,
    overlay({
      id: targetId,
      nombre: String(data.nombre ?? targetId),
      escudo: String(data.escudo ?? ''),
      elo: 0,
      confederacion: String(data.confederacion ?? ''),
    }),
  ];
}

/**
 * Overlay del ELO histórico calculado sobre la lista base: ELO actual real
 * + V-E-D/PJ/GF/GC + serie por año + partidos. No-op por selección si su
 * JSON no trae datos.
 *
 * Precedencia mientras el global multilateral está incompleto (hoy solo
 * 1888-1890, docs §5.2): las series individuales de ARG/URU/BRA mandan para
 * esas selecciones; el global se aplica al resto (Inglaterra, Escocia,
 * Gales, Irlanda) con su ELO al cierre del último año procesado. Cuando el
 * global cubra la historia completa de una selección, pasa a ser su fuente.
 */
function aplicarEloHistorico(list: SeleccionSummary[]): SeleccionSummary[] {
  let out = list;
  for (const data of HISTORICOS_ELO_EMBEDDED) {
    out = aplicarUnHistorico(out, data);
  }
  for (const data of GLOBALES_ELO_EMBEDDED) {
    if (IDS_SERIE_INDIVIDUAL.has(Number(data?.seleccionId ?? 0))) continue;
    out = aplicarUnHistorico(out, data);
  }
  return out;
}

/** Orden del ranking de selecciones: ELO descendente, desempate por nombre. */
function ordenarSelecciones(list: SeleccionSummary[]): SeleccionSummary[] {
  return [...list].sort(
    (a, b) => b.elo - a.elo || a.nombre.localeCompare(b.nombre, 'es'),
  );
}

/** Selecciones del JSON embebido: fallback si SQLite está vacío/no disponible. */
function seleccionesDesdeEmbedded(): SeleccionSummary[] {
  return aplicarEloHistorico(
    ordenarSelecciones(
      SELECCIONES_EMBEDDED_RAW.filter((s) => s?.nombre).map(seleccionDesdeFila),
    ),
  );
}

/**
 * Importa las 50 selecciones del JSON a `elo_selecciones`. Idempotente:
 * si la fila ya existe solo actualiza nombre/escudo/confederación y
 * NUNCA toca el ELO (que a futuro se moverá con los partidos).
 */
export async function importarSelecciones(anio: number = SELECCIONES_ANIO): Promise<number> {
  const list = seleccionesDesdeEmbedded();
  const conn = await getDb();
  if (!conn) return list.length;
  for (const s of list) {
    await conn.run(
      `INSERT INTO elo_selecciones (id, nombre, escudo, elo, anio, confederacion, ranking_fifa,
                                    plantilla_jugadores, edad_media, valor_plantilla, fundacion, logros)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id, anio) DO UPDATE SET
         nombre = excluded.nombre,
         escudo = excluded.escudo,
         confederacion = excluded.confederacion,
         ranking_fifa = excluded.ranking_fifa,
         plantilla_jugadores = excluded.plantilla_jugadores,
         edad_media = excluded.edad_media,
         valor_plantilla = excluded.valor_plantilla,
         fundacion = excluded.fundacion,
         logros = excluded.logros`,
      [
        s.id,
        s.nombre,
        s.escudo,
        s.elo,
        anio,
        s.confederacion,
        s.rankingFifa ?? 0,
        s.plantilla?.jugadores ?? null,
        s.plantilla?.edadMedia ?? null,
        s.plantilla?.valorTotal ?? null,
        s.fundacion ?? null,
        s.logros != null ? JSON.stringify(s.logros) : null,
      ],
    );
  }
  // ELO histórico calculado (3437.json y futuros): pisa el ELO base solo
  // para esas selecciones, con estadísticas, serie por año y partidos.
  for (const hist of HISTORICOS_ELO_EMBEDDED) {
    if (!hist || !Array.isArray(hist.elo_por_anio) || hist.elo_por_anio.length === 0) {
      continue;
    }
    const r = hist.resumen ?? {};
    await conn.run(
      `UPDATE elo_selecciones SET elo = ?, victorias = ?, empates = ?, derrotas = ?,
         pj = ?, gf = ?, gc = ?, elo_hist = ?, partidos_hist = ?
       WHERE id = ? AND anio = ?`,
      [
        Number(hist.elo_actual ?? 0),
        Number(r.victorias ?? 0),
        Number(r.empates ?? 0),
        Number(r.derrotas ?? 0),
        Number(r.pj ?? 0),
        Number(r.gf ?? 0),
        Number(r.gc ?? 0),
        JSON.stringify(hist.elo_por_anio),
        JSON.stringify(hist.partidos ?? []),
        Number(hist.seleccionId ?? 0),
        anio,
      ],
    );
  }
  // Global multilateral 1888+ (misma precedencia que en memoria): solo para
  // selecciones sin serie individual; su ELO es al cierre del último año
  // procesado en base_datos (no el actual de hoy).
  for (const hist of GLOBALES_ELO_EMBEDDED) {
    if (!hist || !Array.isArray(hist.elo_por_anio) || hist.elo_por_anio.length === 0) {
      continue;
    }
    const targetId = Number(hist.seleccionId ?? 0);
    if (!targetId || IDS_SERIE_INDIVIDUAL.has(targetId)) continue;
    const r = hist.resumen ?? {};
    await conn.run(
      `UPDATE elo_selecciones SET elo = ?, victorias = ?, empates = ?, derrotas = ?,
         pj = ?, gf = ?, gc = ?, elo_hist = ?, partidos_hist = ?
       WHERE id = ? AND anio = ?`,
      [
        Number(hist.elo_actual ?? 0),
        Number(r.victorias ?? 0),
        Number(r.empates ?? 0),
        Number(r.derrotas ?? 0),
        Number(r.pj ?? 0),
        Number(r.gf ?? 0),
        Number(r.gc ?? 0),
        JSON.stringify(hist.elo_por_anio),
        JSON.stringify(hist.partidos ?? []),
        targetId,
        anio,
      ],
    );
  }
  return list.length;
}

/**
 * Lista de selecciones del año, ordenada por ELO descendente (desempate
 * por nombre). Si la tabla está vacía cae al JSON embebido.
 */
export async function getSelecciones(
  anio: number = SELECCIONES_ANIO,
): Promise<SeleccionSummary[]> {
  const conn = await getDb();
  if (!conn) return seleccionesDesdeEmbedded();
  const res = await conn.query(
    'SELECT * FROM elo_selecciones WHERE anio = ? ORDER BY elo DESC, nombre ASC',
    [anio],
  );
  const rows = (res.values ?? []).map(seleccionDesdeFila).filter((s) => s.nombre);
  if (rows.length === 0) {
    console.warn('[EloFutbol] elo_selecciones vacío: fallback al JSON embebido');
    return seleccionesDesdeEmbedded();
  }
  return aplicarEloHistorico(ordenarSelecciones(rows));
}

/** ELO actual de una selección por nombre (null si no está en el ranking). */
export async function getEloSeleccion(nombre: string): Promise<number | null> {
  const target = nombre.trim().toLowerCase();
  if (!target) return null;
  const list = await getSelecciones();
  return list.find((s) => s.nombre.trim().toLowerCase() === target)?.elo ?? null;
}

// ---------------------------------------------------------------------
// Corte temporal por año (`< año >`): ELO coherente con el año elegido,
// sin mezclar bases. Multilateral (selecciones_global) manda en sus años;
// las series individuales viejas (ARG/BRA/URU, rival=0) solo valen en su
// año más reciente (2025). Fuera de eso: 0 con etiqueta "en recálculo".
// ---------------------------------------------------------------------

/** Selecciones con cálculo multilateral (base_datos/selecciones_global.json). */
const IDS_MULTILATERAL = new Set(
  GLOBALES_ELO_EMBEDDED.map((d) => Number((d as any)?.seleccionId ?? 0)).filter(Boolean),
);

/** ELO de una selección al corte de un año (o "en recálculo" si su base no cubre el año). */
export interface SeleccionCorte {
  seleccion: SeleccionSummary;
  elo: number;
  enRecalculo: boolean;
  /** Cierre del año con dato válido; null si está en recálculo para ese año. */
  cierre: EloAnio | null;
}

export function corteSeleccion(s: SeleccionSummary, anio: number): SeleccionCorte {
  const cierre = s.eloPorAnio?.find((y) => y.anio === anio) ?? null;
  if (IDS_MULTILATERAL.has(s.id) && cierre) {
    return { seleccion: s, elo: cierre.elo, enRecalculo: false, cierre };
  }
  if (IDS_SERIE_INDIVIDUAL.has(s.id) && anio === ANIO_JUGADORES_SELECCIONES) {
    return { seleccion: s, elo: s.elo, enRecalculo: false, cierre };
  }
  if (IDS_MULTILATERAL.has(s.id) || IDS_SERIE_INDIVIDUAL.has(s.id)) {
    return { seleccion: s, elo: 0, enRecalculo: true, cierre: null };
  }
  // Sin serie histórica: su ELO es foto moderna; solo vale en el año moderno.
  if (anio === ANIO_JUGADORES_SELECCIONES) {
    return { seleccion: s, elo: s.elo, enRecalculo: false, cierre };
  }
  return { seleccion: s, elo: 0, enRecalculo: true, cierre: null };
}

/** Ranking de selecciones al corte de un año (ELO desc; en recálculo = 0). */
export function getSeleccionesCorte(lista: SeleccionSummary[], anio: number): SeleccionCorte[] {
  return lista
    .map((s) => corteSeleccion(s, anio))
    .sort((a, b) => b.elo - a.elo || a.seleccion.nombre.localeCompare(b.seleccion.nombre, 'es'));
}

// ---------------------------------------------------------------------
// Base de Datos: años cargados por el pipeline global multilateral
// (scripts/historico/generate_base_datos_global.cjs). La app solo lee:
// la carga/scrapeo ocurre en la PC con checkpoints por año.
// ---------------------------------------------------------------------

/** Resumen por año del índice de Base de Datos (`index.json` → `anios`). */
export interface BaseDatosAnioResumen {
  anio: number;
  partidos: number;
  selecciones: number;
  /** Clubes con partidos de torneos oficiales ese año (docs §10); ausente en años viejos. */
  clubes?: number;
  /** Jugadores conocidos del año (0 = sin alineaciones en TM, ej. 1888). */
  jugadores: number;
  torneos: string[];
  estado: string;
}

/** Índice general de la base (`public/historico/base_datos/index.json`). */
export interface BaseDatosIndex {
  version: number;
  sistemaElo: string;
  descripcion: string;
  desde: number;
  hasta: number;
  ultimoAnioProcesado: number | null;
  sincronizando: boolean;
  checkpoints: Record<string, { estado: string; seleccionesScrapeadas: number }>;
  /** Años entre el primero y el último sin procesar (huecos de la cadena). */
  aniosSinProcesar: number[];
  anios: BaseDatosAnioResumen[];
  conflictos: unknown[];
  notas: string[];
}

/** Jugador de una alineación global (formación de TM, `aufstellung`). */
export interface JugadorAlineacionGlobal {
  tmId: number | null;
  nombre: string;
  /** Posición cruda de TM (Portero, Defensa central, Mediapunta…). */
  posicion: string | null;
  dorsal: number | null;
  capitan: boolean;
  foto: string | null;
  rol: 'titular' | 'suplente';
}

/** Un partido del año en el cálculo multilateral (ΔELO de ambos lados). */
export interface PartidoGlobal {
  fecha: string;
  /** 'club' = torneo oficial de clubes (pool ELO separado, docs §10); 'seleccion' o ausente en años anteriores a esa carga. */
  clase?: 'seleccion' | 'club';
  /** Alcance heredado de su competición (nunca del equipo local): ver `clasificarTorneo`. */
  scope?: CompeticionScope;
  /** Confederación de la competición; null si es mundial/intercontinental. */
  continent?: ContinenteCodigo | null;
  local: { id: number; nombre: string };
  visitante: { id: number; nombre: string };
  golesLocal: number;
  golesVisitante: number;
  /** 'local' | 'neutral' según la sede publicada por TM. */
  sede: string;
  /** false si es anterior al primer oficial (30/11/1872): W atenuado. */
  oficial: boolean;
  /** W aplicado al local (1/0.5/0 oficial; 0.75/0.5/0.25 si no oficial). */
  wLocal: number;
  /** W aplicado al visitante (complemento del local). */
  wVisitante: number;
  condicionLocal: string;
  condicionVisitante: string;
  torneo: string;
  etapa: string | null;
  /** "pen." / "pró." si TM lo indica; "" en caso contrario. */
  detalle: string;
  k: number;
  multiInstancia: number;
  deltaEloLocal: number;
  deltaEloVisitante: number;
  eloLocalAntes: number;
  eloLocalDespues: number;
  eloVisitanteAntes: number;
  eloVisitanteDespues: number;
  /** Id del informe en TM (puerta a la formación); null si no se resolvió. */
  matchId: number | null;
  /** Alineaciones reales de TM (`aufstellung`); null si TM no las publica. */
  alineaciones: { local: JugadorAlineacionGlobal[]; visitante: JugadorAlineacionGlobal[] } | null;
}

/** ELO al cierre del año de una selección dentro del cálculo global. */
export interface SeleccionGlobalAnio {
  id: number;
  nombre: string;
  eloCierre: number;
  victorias: number;
  empates: number;
  derrotas: number;
  pj: number;
  gf: number;
  gc: number;
}

/** ELO al cierre del año de un club dentro del multilateral de clubes (§10). Misma forma que SeleccionGlobalAnio. */
export type ClubGlobalAnio = SeleccionGlobalAnio;

/** Datos de un año cargado (`public/historico/base_datos/{anio}.json`). */
export interface BaseDatosAnio {
  anio: number;
  sistemaElo: string;
  partidos: PartidoGlobal[];
  selecciones: SeleccionGlobalAnio[];
  /** ELO de clubes al cierre del año; ausente en años cargados antes de §10 (ej. 1872). */
  clubes?: ClubGlobalAnio[];
  /** Jugadores/alineaciones del año; [] si TM no publica (1888-1890). */
  jugadores: unknown[];
}

const BASE_DATOS_INDEX: BaseDatosIndex = baseDatosIndexData as unknown as BaseDatosIndex;

/**
 * Años embebidos en el bundle. Al procesar un año nuevo con
 * `generate_base_datos_global.cjs --from 1888 --to AAAA`, sumar su import
 * acá (mismo patrón que los históricos individuales).
 */
const BASE_DATOS_ANIOS_EMBEDDED: BaseDatosAnio[] = [
  baseDatos1872Data as unknown as BaseDatosAnio,
  baseDatos1888Data as unknown as BaseDatosAnio,
  baseDatos1889Data as unknown as BaseDatosAnio,
  baseDatos1890Data as unknown as BaseDatosAnio,
];

/** Índice/estado general de la Base de Datos (último año, checkpoints). */
export function getBaseDatosIndex(): BaseDatosIndex {
  return BASE_DATOS_INDEX;
}

/** Años cargados en la Base de Datos, orden cronológico ascendente. */
export function getBaseDatosAnios(): BaseDatosAnio[] {
  return [...BASE_DATOS_ANIOS_EMBEDDED].sort((a, b) => a.anio - b.anio);
}

/** Datos completos de un año cargado, o null si el año no está procesado. */
export function getBaseDatosAnio(anio: number): BaseDatosAnio | null {
  return BASE_DATOS_ANIOS_EMBEDDED.find((d) => d?.anio === anio) ?? null;
}

/**
 * Años con datos cargados en la app (corte temporal del selector `< año >`):
 * los de la Base de Datos (1872, 1888–1890…) más el año de plantillas/liga
 * moderna (2025). Nunca muestra años sin datos.
 */
export function getAniosConDatos(): number[] {
  const set = new Set<number>(BASE_DATOS_ANIOS_EMBEDDED.map((d) => d.anio));
  set.add(ANIO_JUGADORES_SELECCIONES);
  return [...set].sort((a, b) => a - b);
}

// ---------------------------------------------------------------------
// Continentes y Ligas (pantallas nuevas, docs §11)
// ELO propio por promedio ponderado (PJ) de sus selecciones/equipos,
// base 0, clamp ±5000. El peso por torneo de abajo es ESTRUCTURA para
// un recálculo futuro: todavía NO multiplica ningún K existente.
// ---------------------------------------------------------------------

export type CategoriaPesoTorneo =
  | 'champions'
  | 'continental-secundaria'
  | 'liga-local'
  | 'copa-nacional'
  | 'supercopa'
  | 'otra';

/** Estructura de peso/K por tipo de torneo (§11). No aplicada aún. */
export interface PesoTorneoInfo {
  categoria: CategoriaPesoTorneo;
  /** K base sugerido para el próximo recálculo. */
  kBase: number;
  /** Multiplicador sugerido sobre el K del partido. */
  peso: number;
}

export const PESO_POR_CATEGORIA: Record<CategoriaPesoTorneo, PesoTorneoInfo> = {
  champions: { categoria: 'champions', kBase: 60, peso: 1.5 },
  'continental-secundaria': { categoria: 'continental-secundaria', kBase: 50, peso: 1.3 },
  'liga-local': { categoria: 'liga-local', kBase: 40, peso: 1.0 },
  'copa-nacional': { categoria: 'copa-nacional', kBase: 30, peso: 0.9 },
  supercopa: { categoria: 'supercopa', kBase: 20, peso: 0.8 },
  otra: { categoria: 'otra', kBase: 30, peso: 1.0 },
};

/** Clasifica un torneo por nombre y devuelve su peso/K estructural (§11). */
export function pesoTorneo(nombre: string | null | undefined): PesoTorneoInfo {
  const n = String(nombre ?? '').toLowerCase();
  if (/champions|libertadores/.test(n)) return PESO_POR_CATEGORIA.champions;
  if (/europa league|sudamericana|conference league|concacaf.*campeones/.test(n)) {
    return PESO_POR_CATEGORIA['continental-secundaria'];
  }
  if (/supercopa|super cup|recopa/.test(n)) return PESO_POR_CATEGORIA.supercopa;
  if (/fa cup|sfa cup|scottish cup|copa nacional|national cup|coppa|pokal/.test(n)) {
    return PESO_POR_CATEGORIA['copa-nacional'];
  }
  if (
    /first division|premier|la liga|serie a|bundesliga|ligue|brasileir|profesional|liga/.test(n)
  ) {
    return PESO_POR_CATEGORIA['liga-local'];
  }
  return PESO_POR_CATEGORIA.otra;
}

function eloPromedioPonderado(items: { elo: number; peso: number }[]): number {
  if (items.length === 0) return 0;
  const sumaPesos = items.reduce((a, i) => a + Math.max(0, i.peso), 0);
  const crudo =
    sumaPesos > 0
      ? items.reduce((a, i) => a + i.elo * Math.max(0, i.peso), 0) / sumaPesos
      : items.reduce((a, i) => a + i.elo, 0) / items.length;
  return Math.round(Math.max(-5000, Math.min(5000, crudo)));
}

/** Un equipo dentro del detalle de una liga (stats solo en ese torneo). */
export interface EquipoLiga {
  clubId: number;
  nombre: string;
  elo: number;
  victorias: number;
  empates: number;
  derrotas: number;
  pj: number;
  gf: number;
  gc: number;
}

/** Una liga (con datos de clubes cargados o placeholder moderno sin datos). */
export interface LigaResumen {
  /** Código de competición TM ("FAC"/"SFA"/"EFD1") o slug del placeholder. */
  codigo: string;
  nombre: string;
  pais: string;
  confederacion: string;
  /** ELO de liga ponderado por PJ (§11); null = sin datos cargados todavía. */
  elo: number | null;
  cantidadEquipos: number;
  torneosAsociados: string[];
  equipos: EquipoLiga[];
  conDatos: boolean;
}

const LIGAS_CLUBES_DEFS: { torneo: string; codigo: string; nombre: string; pais: string }[] = [
  { torneo: 'FA Cup', codigo: 'FAC', nombre: 'FA Cup', pais: 'Inglaterra' },
  { torneo: 'First Division (- 91/92)', codigo: 'EFD1', nombre: 'Football League First Division', pais: 'Inglaterra' },
  { torneo: 'SFA Cup', codigo: 'SFA', nombre: 'SFA Cup', pais: 'Escocia' },
];

const LIGAS_SIN_DATOS: { codigo: string; nombre: string; pais: string; confederacion: string }[] = [
  { codigo: 'GB1', nombre: 'Premier League', pais: 'Inglaterra', confederacion: 'UEFA' },
  { codigo: 'ES1', nombre: 'La Liga', pais: 'España', confederacion: 'UEFA' },
  { codigo: 'IT1', nombre: 'Serie A', pais: 'Italia', confederacion: 'UEFA' },
  { codigo: 'DE1', nombre: 'Bundesliga', pais: 'Alemania', confederacion: 'UEFA' },
  { codigo: 'FR1', nombre: 'Ligue 1', pais: 'Francia', confederacion: 'UEFA' },
  { codigo: 'CL1', nombre: 'Liga Profesional Argentina', pais: 'Argentina', confederacion: 'CONMEBOL' },
  { codigo: 'BR1', nombre: 'Brasileirão Série A', pais: 'Brasil', confederacion: 'CONMEBOL' },
];

/**
 * Ligas con ELO propio (§11): las de clubes ya cargadas (1888–1890, pool
 * `clubes_global.json`) con ELO = promedio ponderado por PJ en ese torneo
 * de los ELO globales de sus clubes (clamp ±5000), ordenadas por ELO desc;
 * después las modernas sin datos (`elo: null`), por nombre.
 */
export function getLigas(): LigaResumen[] {
  const clubes: any[] = Array.isArray((clubesGlobalData as any)?.clubes)
    ? ((clubesGlobalData as any).clubes as any[])
    : [];

  const conDatos: LigaResumen[] = LIGAS_CLUBES_DEFS.map((def) => {
    const equipos: EquipoLiga[] = [];
    for (const c of clubes) {
      const comp = ((c.por_competencia as any[]) ?? []).find((x: any) => x?.nombre === def.torneo);
      if (!comp) continue;
      let victorias = 0, empates = 0, derrotas = 0, gf = 0, gc = 0, pj = 0;
      for (const p of (c.partidos as any[]) ?? []) {
        if (p?.torneo !== def.torneo) continue;
        pj++;
        gf += Number(p.gf ?? 0);
        gc += Number(p.gc ?? 0);
        if (p.resultado === 'V') victorias++;
        else if (p.resultado === 'E') empates++;
        else if (p.resultado === 'D') derrotas++;
      }
      equipos.push({
        clubId: Number(c.clubId ?? 0),
        nombre: String(c.nombre ?? c.clubId ?? ''),
        elo: Number(c.elo_actual ?? 0),
        victorias, empates, derrotas, pj, gf, gc,
      });
    }
    equipos.sort((a, b) => b.elo - a.elo || a.nombre.localeCompare(b.nombre, 'es'));
    return {
      codigo: def.codigo,
      nombre: def.nombre,
      pais: def.pais,
      confederacion: 'UEFA',
      elo: equipos.length > 0 ? eloPromedioPonderado(equipos.map((e) => ({ elo: e.elo, peso: e.pj }))) : null,
      cantidadEquipos: equipos.length,
      torneosAsociados: [def.torneo],
      equipos,
      conDatos: equipos.length > 0,
    };
  }).sort((a, b) => (b.elo ?? -Infinity) - (a.elo ?? -Infinity) || a.nombre.localeCompare(b.nombre, 'es'));

  const sinDatos: LigaResumen[] = LIGAS_SIN_DATOS.map((l) => ({
    ...l,
    elo: null,
    cantidadEquipos: 0,
    torneosAsociados: [l.nombre],
    equipos: [],
    conDatos: false,
  })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));

  return [...conDatos, ...sinDatos];
}

// ---------------------------------------------------------------------
// Clubes (pestaña Clubes): pool ELO de clubes 1888–1890, separado del
// de selecciones (clubes_global.json, docs §10). Es la única fuente con
// partidos/competiciones/GF-GC cargados por club.
// ---------------------------------------------------------------------

/** Un club del ranking de Clubes (ELO propio, separado del de selecciones). */
export interface ClubResumen {
  clubId: number;
  nombre: string;
  elo: number;
  victorias: number;
  empates: number;
  derrotas: number;
  pj: number;
  gf: number;
  gc: number;
  escudo: string;
  primerAnio: number;
  ultimoAnio: number;
}

/** Detalle de un club: resumen + competiciones jugadas + partidos (perspectiva del club). */
export interface ClubDetalle extends ClubResumen {
  competiciones: { nombre: string; pj: number; k: number }[];
  partidos: PartidoSeleccion[];
}

function clubCrudoPorId(clubId: number): any | null {
  const clubes: any[] = Array.isArray((clubesGlobalData as any)?.clubes)
    ? ((clubesGlobalData as any).clubes as any[])
    : [];
  return clubes.find((c) => Number(c.clubId) === clubId) ?? null;
}

function clubResumenDesdeCrudo(c: any): ClubResumen {
  const r = c.resumen ?? {};
  const clubId = Number(c.clubId ?? 0);
  return {
    clubId,
    nombre: String(c.nombre ?? clubId),
    elo: Number(c.elo_actual ?? 0),
    victorias: Number(r.victorias ?? 0),
    empates: Number(r.empates ?? 0),
    derrotas: Number(r.derrotas ?? 0),
    pj: Number(r.pj ?? 0),
    gf: Number(r.gf ?? 0),
    gc: Number(r.gc ?? 0),
    escudo: escudoPorClubId(clubId),
    primerAnio: Number(c.primer_anio ?? 0),
    ultimoAnio: Number(c.ultimo_anio_procesado ?? c.ultimo_anio ?? 0),
  };
}

/** Ranking de clubes por ELO descendente (desempate por nombre). */
export function getClubesRanking(): ClubResumen[] {
  const clubes: any[] = Array.isArray((clubesGlobalData as any)?.clubes)
    ? ((clubesGlobalData as any).clubes as any[])
    : [];
  return clubes
    .map(clubResumenDesdeCrudo)
    .filter((c) => c.nombre)
    .sort((a, b) => b.elo - a.elo || a.nombre.localeCompare(b.nombre, 'es'));
}

/** Mapea un partido crudo de clubes_global a la forma de la UI (perspectiva del club). */
function partidoClubDesdeCrudo(p: any): PartidoSeleccion {
  return {
    fecha: String(p.fecha),
    rival: String(p.rival),
    rivalId: p.rivalId != null ? Number(p.rivalId) : null,
    condicion: String(p.condicion ?? 'N'),
    etapa: p.etapa != null ? String(p.etapa) : null,
    torneo: String(p.torneo ?? ''),
    gf: Number(p.gf ?? 0),
    gc: Number(p.gc ?? 0),
    detalle: String(p.detalle ?? ''),
    oficial: p.oficial !== false,
    w: p.w != null ? Number(p.w) : undefined,
    resultado: (p.resultado === 'V' || p.resultado === 'E' || p.resultado === 'D'
      ? p.resultado
      : Number(p.gf ?? 0) > Number(p.gc ?? 0)
        ? 'V'
        : Number(p.gf ?? 0) === Number(p.gc ?? 0)
          ? 'E'
          : 'D') as PartidoSeleccion['resultado'],
    deltaElo: Number(p.deltaElo ?? 0),
    eloDespues: Number(p.eloDespues ?? 0),
  };
}

/** Detalle de un club con sus competiciones y partidos (orden cronológico asc). */
export function getClubDetalle(clubId: number): ClubDetalle | null {
  const crudo = clubCrudoPorId(clubId);
  if (!crudo) return null;
  const partidos: PartidoSeleccion[] = ((crudo.partidos as any[]) ?? [])
    .filter((p) => p && p.fecha && p.rival)
    .map(partidoClubDesdeCrudo)
    .sort((a, b) => a.fecha.localeCompare(b.fecha));
  return {
    ...clubResumenDesdeCrudo(crudo),
    competiciones: ((crudo.por_competencia as any[]) ?? []).map((x) => ({
      nombre: String(x?.nombre ?? ''),
      pj: Number(x?.pj ?? 0),
      k: Number(x?.k ?? 0),
    })),
    partidos,
  };
}

/** Cierre anual de un club crudo (`elo_por_anio[anio]`), o null si ese año no jugó. */
function cierreClubAnio(crudo: any, anio: number): any | null {
  const lista: any[] = Array.isArray(crudo.elo_por_anio) ? crudo.elo_por_anio : [];
  return lista.find((y) => Number(y?.anio) === anio) ?? null;
}

/** Ranking de clubes al cierre de un año multilateral (solo clubes que jugaron ese año). */
export function getClubesCorte(anio: number): ClubResumen[] {
  const clubes: any[] = Array.isArray((clubesGlobalData as any)?.clubes)
    ? ((clubesGlobalData as any).clubes as any[])
    : [];
  const out: ClubResumen[] = [];
  for (const c of clubes) {
    const y = cierreClubAnio(c, anio);
    if (!y) continue;
    const base = clubResumenDesdeCrudo(c);
    out.push({
      ...base,
      elo: Number(y.elo ?? 0),
      pj: Number(y.pj ?? 0),
      victorias: Number(y.victorias ?? 0),
      empates: Number(y.empates ?? 0),
      derrotas: Number(y.derrotas ?? 0),
      gf: Number(y.gf ?? 0),
      gc: Number(y.gc ?? 0),
    });
  }
  return out.sort((a, b) => b.elo - a.elo || a.nombre.localeCompare(b.nombre, 'es'));
}

/** Detalle de un club al corte de un año: cierre anual + partidos/competiciones de ese año. */
export function getClubDetalleCorte(clubId: number, anio: number): ClubDetalle | null {
  const crudo = clubCrudoPorId(clubId);
  if (!crudo) return null;
  const y = cierreClubAnio(crudo, anio);
  if (!y) return null;
  const partidos: PartidoSeleccion[] = ((crudo.partidos as any[]) ?? [])
    .filter((p) => p && p.fecha && p.rival && Number(String(p.fecha).slice(0, 4)) === anio)
    .map(partidoClubDesdeCrudo)
    .sort((a, b) => a.fecha.localeCompare(b.fecha));
  const kPorTorneo = new Map<string, number>(
    (((crudo.por_competencia as any[]) ?? []) as any[]).map((x) => [String(x?.nombre ?? ''), Number(x?.k ?? 0)]),
  );
  const pjPorTorneo = new Map<string, number>();
  for (const p of partidos) pjPorTorneo.set(p.torneo, (pjPorTorneo.get(p.torneo) ?? 0) + 1);
  const base = clubResumenDesdeCrudo(crudo);
  return {
    ...base,
    elo: Number(y.elo ?? 0),
    pj: Number(y.pj ?? 0),
    victorias: Number(y.victorias ?? 0),
    empates: Number(y.empates ?? 0),
    derrotas: Number(y.derrotas ?? 0),
    gf: Number(y.gf ?? 0),
    gc: Number(y.gc ?? 0),
    competiciones: [...pjPorTorneo.entries()].map(([nombre, pj]) => ({
      nombre,
      pj,
      k: kPorTorneo.get(nombre) ?? 0,
    })),
    partidos,
  };
}

/** Alcance de una competición (Esqueleto Modal §10): nunca se deduce del equipo local. */
export type CompeticionScope = 'continental' | 'intercontinental' | 'world';

/** Confederación dueña de una competición continental; null en mundiales/intercontinentales. */
export type ContinenteCodigo = 'UEFA' | 'CONMEBOL' | 'CONCACAF' | 'CAF' | 'AFC' | 'OFC';

/** Scope + continente de una competición o partido. */
export interface ScopeContinente {
  scope: CompeticionScope;
  continent: ContinenteCodigo | null;
}

/** Una competición del modelo §10 (scope + continent obligatorios según alcance). */
export interface TorneoContinental {
  nombre: string;
  /** URL del logo verificada (Wikimedia/Transfermarkt CDN); null = fallback a ícono. */
  logo: string | null;
  /** Logo de una sola tinta oscura: se muestra en blanco puro sobre el tema oscuro. */
  monocromo?: boolean;
  /** `selecciones`: participantes = selecciones de la confederación. `clubes`: equipos (sin datos cargados por ahora). */
  tipo: 'selecciones' | 'clubes';
  /** Alcance: continental lleva `continent`; world/intercontinental llevan null (van en Mundo). */
  scope: CompeticionScope;
  continent: ContinenteCodigo | null;
  /** Año de fundación: la competición solo existe si `fundacion <= año seleccionado`. */
  fundacion: number;
}

/** Competiciones de alcance mundial/intercontinental (pestaña Mundo, §3; sin ELO cargado todavía). */
export const COMPETICIONES_MUNDO: TorneoContinental[] = [
  { nombre: 'Copa del Mundo', logo: null, tipo: 'selecciones', scope: 'world', continent: null, fundacion: 1930 },
  { nombre: 'Copa Confederaciones', logo: null, tipo: 'selecciones', scope: 'world', continent: null, fundacion: 1992 },
  { nombre: 'Finalissima CONMEBOL-UEFA', logo: null, tipo: 'selecciones', scope: 'intercontinental', continent: null, fundacion: 1985 },
  { nombre: 'Copa Intercontinental', logo: null, tipo: 'clubes', scope: 'intercontinental', continent: null, fundacion: 1960 },
  { nombre: 'Mundial de Clubes', logo: null, tipo: 'clubes', scope: 'world', continent: null, fundacion: 2000 },
  { nombre: 'Amistosos intercontinentales', logo: null, tipo: 'selecciones', scope: 'intercontinental', continent: null, fundacion: 1872 },
];

/** @deprecated Usar `COMPETICIONES_MUNDO` (mismo contenido, modelo §10). */
export const COMPETICIONES_INTERCONTINENTALES: TorneoContinental[] = COMPETICIONES_MUNDO;

function normalizarTexto(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

/**
 * Clasifica un torneo por nombre (y, para amistosos, por las confederaciones
 * de ambos equipos): el scope/continent sale de la COMPETICIÓN, nunca del
 * local. Mapeo de lo ya cargado 1888–1890: FA Cup, Football League (First
 * Division), SFA Cup y British Home Championship son continentales UEFA;
 * un amistoso entre dos confederaciones distintas es intercontinental (Mundo)
 * y entre equipos de la misma confederación es continental de esa
 * confederación.
 */
export function clasificarTorneo(
  nombreTorneo: string | null | undefined,
  confLocal?: string | null,
  confVisitante?: string | null,
): ScopeContinente {
  const n = normalizarTexto(String(nombreTorneo ?? ''));
  const conf = (c?: string | null): ContinenteCodigo | null => {
    const v = String(c ?? '').trim().toUpperCase();
    return (['UEFA', 'CONMEBOL', 'CONCACAF', 'CAF', 'AFC', 'OFC'] as ContinenteCodigo[]).includes(v as ContinenteCodigo)
      ? (v as ContinenteCodigo)
      : null;
  };
  const cl = conf(confLocal);
  const cv = conf(confVisitante);

  if (/home championship/.test(n)) return { scope: 'continental', continent: 'UEFA' };
  if (/fa cup|sfa cup|first division|football league/.test(n)) {
    return { scope: 'continental', continent: 'UEFA' };
  }
  if (/amistoso|friendly/.test(n)) {
    if (cl && cv && cl !== cv) return { scope: 'intercontinental', continent: null };
    const unica = cl ?? cv;
    return unica
      ? { scope: 'continental', continent: unica }
      : { scope: 'intercontinental', continent: null };
  }
  if (/mundial de clubes|club world cup/.test(n)) return { scope: 'world', continent: null };
  if (/copa del mundo|world cup|copa confederaciones|confederations cup/.test(n)) {
    return { scope: 'world', continent: null };
  }
  if (/finalissima|copa intercontinental|intercontinental cup/.test(n)) {
    return { scope: 'intercontinental', continent: null };
  }
  // Desconocido: si se conocen ambas confederaciones y difieren es
  // intercontinental; si coinciden, continental de esa confederación.
  if (cl && cv && cl !== cv) return { scope: 'intercontinental', continent: null };
  if (cl ?? cv) return { scope: 'continental', continent: (cl ?? cv) as ContinenteCodigo };
  return { scope: 'intercontinental', continent: null };
}

/** Aliases TM ↔ nombre de competición de la UI (para casar partidos cargados). */
const ALIAS_COMPETICION: Record<string, string[]> = {
  'copa del mundo': ['copa del mundo', 'world cup', 'mundial'],
  'copa confederaciones': ['copa confederaciones', 'confederations cup'],
  'finalissima conmebol-uefa': ['finalissima'],
  'copa intercontinental': ['copa intercontinental', 'intercontinental cup'],
  'mundial de clubes': ['mundial de clubes', 'club world cup'],
  'amistosos intercontinentales': ['amistoso', 'friendly'],
  eurocopa: ['eurocopa', 'european championship', 'europeo'],
  'uefa nations league': ['nations league', 'liga de naciones'],
  'champions league': ['champions league', 'champions'],
  'europa league': ['europa league'],
  'conference league': ['conference league'],
  'copa america': ['copa america', 'american championship'],
  'copa libertadores': ['libertadores'],
  'copa sudamericana': ['sudamericana'],
  'recopa sudamericana': ['recopa'],
  'copa oro': ['copa oro', 'gold cup'],
  'liga de campeones concacaf': ['concacaf champions', 'liga de campeones concacaf'],
  'copa centroamericana': ['centroamericana', 'central american cup'],
  'copa africana de naciones': ['copa africana', 'africa cup of nations', 'copa de naciones africana'],
  'liga de campeones caf': ['caf champions', 'liga de campeones caf'],
  'copa confederacion caf': ['caf confederation', 'copa confederacion caf'],
  'copa asiatica': ['copa asiatica', 'asian cup'],
  'liga de campeones afc': ['afc champions', 'liga de campeones afc'],
  'copa afc': ['copa afc', 'afc cup'],
  'copa de naciones de ofc': ['copa de naciones de ofc', 'ofc nations cup'],
  'liga de campeones ofc': ['ofc champions', 'liga de campeones ofc'],
  'fa cup': ['fa cup'],
  'sfa cup': ['sfa cup'],
  'british home championship': ['home championship'],
  'football league first division': ['first division', 'football league'],
};

/** ¿El torneo de un partido cargado corresponde a esta competición de la UI? */
export function esTorneoDeCompeticion(nombreTorneoPartido: string, nombreCompeticion: string): boolean {
  const clave = normalizarTexto(nombreCompeticion);
  const partido = normalizarTexto(nombreTorneoPartido);
  const aliases = ALIAS_COMPETICION[clave];
  if (aliases) {
    // "Mundial" a secas no debe casar con Mundial de Clubes ni viceversa.
    return aliases.some((a) => {
      if (a === 'mundial' && /clubes/.test(partido)) return false;
      if (a === 'mundial de clubes' && !/clubes/.test(partido)) return false;
      return partido.includes(a);
    });
  }
  return partido === clave || partido.includes(clave) || clave.includes(partido);
}

/** Enriquece un partido global con scope/continent heredados de su competición. */
export function enriquecerPartidoGlobal<P extends PartidoGlobal>(
  partido: P,
  confPorId: Map<number, string>,
): P & ScopeContinente {
  const sc = clasificarTorneo(
    partido.torneo,
    confPorId.get(partido.local.id) ?? null,
    confPorId.get(partido.visitante.id) ?? null,
  );
  return { ...partido, scope: sc.scope, continent: sc.continent };
}

/** Todos los partidos de los años embebidos (para Mundo/Continente/Datos). */
export function getTodosLosPartidosBaseDatos(): (PartidoGlobal & { anio: number })[] {
  const out: (PartidoGlobal & { anio: number })[] = [];
  for (const datos of BASE_DATOS_ANIOS_EMBEDDED) {
    for (const p of datos.partidos ?? []) {
      const anio = Number(String(p.fecha ?? '').slice(0, 4)) || datos.anio;
      out.push({ ...p, anio });
    }
  }
  return out.sort((a, b) => a.fecha.localeCompare(b.fecha));
}

/** Un continente/confederación con su ELO ponderado y sus selecciones (§11). */
export interface ContinenteResumen {
  confederacion: string;
  nombre: string;
  /** Escudo/logo de la confederación (URL verificada); null = fallback a ícono. */
  escudo: string | null;
  /** Escudo de una sola tinta oscura: se muestra en blanco puro (sin caja). */
  escudoMonocromo?: boolean;
  /** ELO de continente: promedio ponderado por PJ de sus selecciones (clamp ±5000). */
  elo: number;
  cantidadSelecciones: number;
  cantidadLigas: number;
  selecciones: SeleccionSummary[];
  ligas: LigaResumen[];
  /** Torneos continentales informativos (sin ELO cargado todavía). */
  torneosContinentales: TorneoContinental[];
}

// Emblemas verificados visualmente uno por uno (2026-12-15): logos de
// confederación desde Wikimedia (en/commons) y logos de torneo desde el
// CDN de Transfermarkt (patrón logo/homepageWappen150x150/{código}.png,
// mismo host que los escudos de clubes) o Wikimedia. Los que no se
// pudieron verificar quedan en null y la UI muestra el ícono.
const TM_LOGO = (codigo: string) =>
  `https://img.a.transfermarkt.technology/logo/homepageWappen150x150/${codigo}.png`;

const CONTINENTES_BASE: {
  confederacion: string;
  nombre: string;
  escudo: string;
  escudoMonocromo?: boolean;
  torneos: TorneoContinental[];
}[] = [
  {
    confederacion: 'UEFA',
    nombre: 'UEFA (Europa)',
    escudo:
      'https://thumb.wikimedia.org/wikipedia/en/thumb/9/9d/UEFA_full_logo.svg/1280px-UEFA_full_logo.svg.png',
    torneos: [
      { nombre: 'FA Cup', logo: null, tipo: 'clubes', scope: 'continental', continent: 'UEFA', fundacion: 1871 },
      { nombre: 'SFA Cup', logo: null, tipo: 'clubes', scope: 'continental', continent: 'UEFA', fundacion: 1873 },
      { nombre: 'British Home Championship', logo: null, tipo: 'selecciones', scope: 'continental', continent: 'UEFA', fundacion: 1884 },
      { nombre: 'Football League First Division', logo: null, tipo: 'clubes', scope: 'continental', continent: 'UEFA', fundacion: 1888 },
      { nombre: 'Champions League', logo: TM_LOGO('cl'), monocromo: true, tipo: 'clubes', scope: 'continental', continent: 'UEFA', fundacion: 1955 },
      { nombre: 'Eurocopa', logo: TM_LOGO('euro'), tipo: 'selecciones', scope: 'continental', continent: 'UEFA', fundacion: 1960 },
      {
        nombre: 'Europa League',
        logo: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/1/1b/UEFA_Europa_League_logo_%282024_version%29.svg/960px-UEFA_Europa_League_logo_%282024_version%29.svg.png',
        tipo: 'clubes',
        scope: 'continental',
        continent: 'UEFA',
        fundacion: 1971,
      },
      { nombre: 'UEFA Nations League', logo: TM_LOGO('unla'), tipo: 'selecciones', scope: 'continental', continent: 'UEFA', fundacion: 2018 },
      { nombre: 'Conference League', logo: null, tipo: 'clubes', scope: 'continental', continent: 'UEFA', fundacion: 2021 },
    ],
  },
  {
    confederacion: 'CONMEBOL',
    nombre: 'CONMEBOL (Sudamérica)',
    escudo:
      'https://thumb.wikimedia.org/wikipedia/en/thumb/a/a8/CONMEBOL_logo_%282017%29.svg/1280px-CONMEBOL_logo_%282017%29.svg.png',
    torneos: [
      { nombre: 'Copa América', logo: null, tipo: 'selecciones', scope: 'continental', continent: 'CONMEBOL', fundacion: 1916 },
      {
        nombre: 'Copa Libertadores',
        logo: 'https://thumb.wikimedia.org/wikipedia/en/thumb/a/a1/Copa_Libertadores_logo.svg/1280px-Copa_Libertadores_logo.svg.png',
        monocromo: true,
        tipo: 'clubes',
        scope: 'continental',
        continent: 'CONMEBOL',
        fundacion: 1960,
      },
      { nombre: 'Recopa Sudamericana', logo: null, tipo: 'clubes', scope: 'continental', continent: 'CONMEBOL', fundacion: 1989 },
      { nombre: 'Copa Sudamericana', logo: null, tipo: 'clubes', scope: 'continental', continent: 'CONMEBOL', fundacion: 2002 },
    ],
  },
  {
    confederacion: 'CONCACAF',
    nombre: 'CONCACAF (Norte/Centroamérica y Caribe)',
    escudo:
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/8/87/Concacaf_logo.svg/1280px-Concacaf_logo.svg.png',
    escudoMonocromo: true,
    torneos: [
      { nombre: 'Liga de Campeones CONCACAF', logo: null, tipo: 'clubes', scope: 'continental', continent: 'CONCACAF', fundacion: 1962 },
      {
        nombre: 'Copa Oro',
        logo: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/b/b5/Concacaf_Gold_Cup_2021.svg/960px-Concacaf_Gold_Cup_2021.svg.png',
        tipo: 'selecciones',
        scope: 'continental',
        continent: 'CONCACAF',
        fundacion: 1963,
      },
      { nombre: 'Copa Centroamericana', logo: null, tipo: 'clubes', scope: 'continental', continent: 'CONCACAF', fundacion: 2017 },
    ],
  },
  {
    confederacion: 'CAF',
    nombre: 'CAF (África)',
    escudo:
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/3/3f/Caf_llogo.svg/960px-Caf_llogo.svg.png',
    escudoMonocromo: true,
    torneos: [
      { nombre: 'Copa Africana de Naciones', logo: null, tipo: 'selecciones', scope: 'continental', continent: 'CAF', fundacion: 1957 },
      { nombre: 'Liga de Campeones CAF', logo: null, tipo: 'clubes', scope: 'continental', continent: 'CAF', fundacion: 1964 },
      { nombre: 'Copa Confederación CAF', logo: null, tipo: 'clubes', scope: 'continental', continent: 'CAF', fundacion: 2004 },
    ],
  },
  {
    confederacion: 'AFC',
    nombre: 'AFC (Asia)',
    escudo:
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/5/59/Asian_Football_Confederation_emblem.svg/960px-Asian_Football_Confederation_emblem.svg.png',
    escudoMonocromo: true,
    torneos: [
      { nombre: 'Copa Asiática', logo: null, tipo: 'selecciones', scope: 'continental', continent: 'AFC', fundacion: 1956 },
      { nombre: 'Liga de Campeones AFC', logo: null, tipo: 'clubes', scope: 'continental', continent: 'AFC', fundacion: 1967 },
      { nombre: 'Copa AFC', logo: null, tipo: 'clubes', scope: 'continental', continent: 'AFC', fundacion: 2004 },
    ],
  },
  {
    confederacion: 'OFC',
    nombre: 'OFC (Oceanía)',
    escudo:
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/9/93/Oceania_Football_Confederation_logo.svg/1280px-Oceania_Football_Confederation_logo.svg.png',
    escudoMonocromo: true,
    torneos: [
      { nombre: 'Copa de Naciones de OFC', logo: null, tipo: 'selecciones', scope: 'continental', continent: 'OFC', fundacion: 1973 },
      { nombre: 'Liga de Campeones OFC', logo: null, tipo: 'clubes', scope: 'continental', continent: 'OFC', fundacion: 1987 },
    ],
  },
];

/**
 * Continentes con ELO propio (§11): selecciones agrupadas por confederación
 * desde el ranking ya cargado (ordenadas por ELO desc) y ligas de
 * `getLigas()` de esa confederación. OFC sin selecciones en el top 50 sale
 * igual, con "Sin selecciones cargadas todavía" en su detalle.
 */
export async function getContinentes(): Promise<ContinenteResumen[]> {
  const [selecciones, ligas] = await Promise.all([getSelecciones(), Promise.resolve(getLigas())]);
  const construir = (
    confederacion: string,
    nombre: string,
    escudo: string | null,
    torneos: TorneoContinental[],
    escudoMonocromo = false,
  ): ContinenteResumen => {
    const sels = selecciones
      .filter((s) => String(s.confederacion ?? '').trim().toUpperCase() === confederacion)
      .sort((a, b) => b.elo - a.elo || a.nombre.localeCompare(b.nombre, 'es'));
    const ligasConf = ligas.filter((l) => l.confederacion === confederacion);
    return {
      confederacion,
      nombre,
      escudo,
      escudoMonocromo,
      elo: eloPromedioPonderado(sels.map((s) => ({ elo: s.elo, peso: s.pj ?? 0 }))),
      cantidadSelecciones: sels.length,
      cantidadLigas: ligasConf.length,
      selecciones: sels,
      ligas: ligasConf,
      torneosContinentales: torneos,
    };
  };

  const conocidos = new Set(CONTINENTES_BASE.map((c) => c.confederacion));
  const extras = [...new Set(selecciones.map((s) => String(s.confederacion ?? '').trim().toUpperCase()).filter(Boolean))]
    .filter((c) => !conocidos.has(c))
    .sort()
    .map((c) => construir(c, c, null, []));

  // Orden estable por confederación (UEFA, CONMEBOL, CONCACAF, CAF, AFC,
  // OFC), no por ELO: el ELO de continente depende de la cobertura cargada
  // (§11) y cambiaría de orden a medida que se carguen más selecciones.
  return [
    ...CONTINENTES_BASE.map((c) =>
      construir(c.confederacion, c.nombre, c.escudo, c.torneos, c.escudoMonocromo ?? false),
    ),
    ...extras,
  ];
}

// ---------------------------------------------------------------------
// Torneos nacionales por selección (primera/segunda/copa/supercopa)
// ---------------------------------------------------------------------

export type CategoriaTorneo = 'primera' | 'segunda' | 'copa' | 'supercopa' | 'otra';

/** Un torneo nacional de un país (tabla `torneos_nacionales`). */
export interface TorneoNacional {
  id: number;
  /** Id TM de la selección dueña (3437 = Argentina). */
  seleccionId: number;
  nombre: string;
  categoria: CategoriaTorneo;
  /** Logo en buena resolución (150×150); null = sin logo, usar ícono. */
  logo: string | null;
  /** Código de competición de Transfermarkt ("ARG1", "GB1", "FAC"...). */
  tmId: string;
}

const CATEGORIA_ORDER: Record<CategoriaTorneo, number> = {
  primera: 0,
  segunda: 1,
  copa: 2,
  supercopa: 3,
  otra: 4,
};

const TORNEOS_EMBEDDED_RAW: any[] = Array.isArray((torneosNacionalesData as any).torneos)
  ? (torneosNacionalesData as any).torneos
  : ((torneosNacionalesData as any) ?? []);

function torneoDesdeFila(row: any): TorneoNacional {
  const seleccionId = Number(row.seleccion_id ?? row.seleccionId ?? 0);
  const tmId = String(row.tm_id ?? row.tmId ?? '');
  const categoria = (String(row.categoria ?? 'otra') as CategoriaTorneo) in CATEGORIA_ORDER
    ? (row.categoria as CategoriaTorneo)
    : 'otra';
  return {
    id: Number(row.id ?? 0) || Math.abs(hashCode(`${seleccionId}:${tmId}`)) || 1,
    seleccionId,
    nombre: String(row.nombre ?? ''),
    categoria,
    logo: row.logo ? String(row.logo) : null,
    tmId,
  };
}

function ordenarTorneos(list: TorneoNacional[]): TorneoNacional[] {
  return [...list].sort(
    (a, b) =>
      CATEGORIA_ORDER[a.categoria] - CATEGORIA_ORDER[b.categoria] ||
      a.nombre.localeCompare(b.nombre, 'es'),
  );
}

/** Torneos del JSON embebido: fallback si SQLite está vacío/no disponible. */
function torneosDesdeEmbedded(): TorneoNacional[] {
  return TORNEOS_EMBEDDED_RAW.filter((t) => t?.nombre && t?.tmId).map(torneoDesdeFila);
}

/**
 * Importa los torneos nacionales del JSON a `torneos_nacionales`.
 * Idempotente (PK determinista por selección+código, INSERT OR REPLACE).
 */
export async function importarTorneosNacionales(): Promise<number> {
  const list = torneosDesdeEmbedded();
  const conn = await getDb();
  if (!conn) return list.length;
  for (const t of list) {
    await conn.run(
      `INSERT OR REPLACE INTO torneos_nacionales (id, seleccion_id, nombre, categoria, logo, tm_id)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [t.id, t.seleccionId, t.nombre, t.categoria, t.logo, t.tmId],
    );
  }
  return list.length;
}

/**
 * Torneos de una selección ordenados por categoría
 * (primera, segunda, copa, supercopa, otra). Fallback al JSON embebido.
 */
export async function getTorneosPorSeleccion(
  seleccionId: number,
): Promise<TorneoNacional[]> {
  const conn = await getDb();
  if (!conn) {
    return ordenarTorneos(torneosDesdeEmbedded().filter((t) => t.seleccionId === seleccionId));
  }
  const res = await conn.query('SELECT * FROM torneos_nacionales WHERE seleccion_id = ?', [
    seleccionId,
  ]);
  const rows = (res.values ?? []).map(torneoDesdeFila).filter((t) => t.nombre);
  if (rows.length === 0) {
    return ordenarTorneos(torneosDesdeEmbedded().filter((t) => t.seleccionId === seleccionId));
  }
  return ordenarTorneos(rows);
}

/** Todos los torneos nacionales cargados (para agrupar por selección en UI). */
/**
 * Escudos históricos verificados por selección y rango de años. Lo que no
 * está acá cae al escudo actual del ranking. Hoy:
 * - Inglaterra 1872–1948: tres leones azules sobre plata con corona, sin
 *   rosas Tudor (llegaron en 1949). Asset local
 *   `/historico/escudos/escudo-inglaterra-1872-1948.svg`, recreación
 *   recoloreada desde "Royal arms of England.svg" de Wikimedia Commons al
 *   blasón pre-1949 de la FA (ver comentario en el propio SVG).
 * - Escocia 1872–1881: león rampante blanco (bordado en 1872 por Marion
 *   Wotherspoon para Queen's Park; el rojo se documenta desde 1875 y se
 *   generaliza en los 80). Asset local, mismo criterio de recreación.
 * - Argentina 1958–1965 (escudo de las Copas del Mundo 1958/62, sin
 *   laureles) y 1976–1981 (primer escudo en la camiseta, diseño de
 *   Norberto Rud, antes de los laureles de 1982), archivos de Commons.
 * Uruguay: sin archivo histórico verificado todavía (las 4 estrellas se
 * agregaron en los 90 y hubo rediseño en 2017; se usa el actual).
 */
const ESCUDOS_HISTORICOS: Record<number, { desde: number; hasta: number; url: string }[]> = {
  3299: [
    {
      desde: 1872,
      hasta: 1948,
      url: '/historico/escudos/escudo-inglaterra-1872-1948.svg',
    },
  ],
  3380: [
    {
      desde: 1872,
      hasta: 1881,
      url: '/historico/escudos/escudo-escocia-1872-1881.svg',
    },
  ],
  3437: [
    {
      desde: 1958,
      hasta: 1975,
      url: 'https://upload.wikimedia.org/wikipedia/commons/0/03/Argentina_Football_Team_Badge_1958_and_1962.svg',
    },
    {
      desde: 1976,
      hasta: 1981,
      url: 'https://upload.wikimedia.org/wikipedia/commons/2/21/Argentina_Football_Team_Badge_1974_and_1978_(home).svg',
    },
  ],
};

/**
 * Escudo histórico de un rival para un año dado, o null si no hay mapeo
 * verificado (en ese caso corresponde el escudo actual del ranking).
 */
export function escudoHistoricoRival(rivalId: number | null | undefined, anio: number): string | null {
  if (rivalId == null) return null;
  const rangos = ESCUDOS_HISTORICOS[rivalId];
  if (!rangos) return null;
  return rangos.find((r) => anio >= r.desde && anio <= r.hasta)?.url ?? null;
}

/**
 * Escudo histórico de una selección para un año dado (propio o rival), o
 * null si no hay mapeo verificado para ese rango (fallback: escudo actual).
 */
export function escudoHistorico(
  seleccionId: number | null | undefined,
  anio: number,
): string | null {
  return escudoHistoricoRival(seleccionId, anio);
}

export async function getTorneosNacionales(): Promise<TorneoNacional[]> {
  const conn = await getDb();
  if (!conn) return torneosDesdeEmbedded();
  const res = await conn.query('SELECT * FROM torneos_nacionales');
  const rows = (res.values ?? []).map(torneoDesdeFila).filter((t) => t.nombre);
  return rows.length > 0 ? rows : torneosDesdeEmbedded();
}

// ---------------------------------------------------------------------
// Jugadores de selección extraídos de los spielbericht (Tanda 2)
// ---------------------------------------------------------------------

/** Jugador agregado de una selección sobre los partidos procesados. */
export interface JugadorSeleccion {
  tmId: number | null;
  nombre: string;
  posicion: string | null;
  /** Retrato TM (medium, con versión) si se capturó en alguna cronología. */
  foto?: string | null;
  partidos: number;
  titularidades: number;
  suplencias: number;
  goles: number;
  amarillas: number;
  rojas: number;
}

/** Un jugador en la alineación de un partido puntual. */
export interface JugadorPartido {
  tmId: number | null;
  nombre: string;
  posicion: string | null;
  foto?: string | null;
  rol: 'titular' | 'suplente';
  goles: number;
  amarillas: number;
  rojas: number;
}

/** Evento de la cronología de un partido (goles/cambios/tarjetas/penales). */
export interface EventoPartido {
  tipo: 'gol' | 'cambio' | 'tarjeta' | 'penaltis' | string;
  lado: 'propia' | 'rival';
  tmId: number | null;
  jugador: string;
  descripcion: string;
  marcador: string | null;
}

/** Alineaciones de ambos equipos en un partido (propia = selección abierta). */
export interface AlineacionPartido {
  propia: JugadorPartido[];
  rival: JugadorPartido[];
  eventos?: EventoPartido[];
  /** Estadísticas del partido si TM las publica ahí; hoy siempre null. */
  estadisticas?: Record<string, { local: string; visitante: string }> | null;
}

const JUGADORES_EMBEDDED: any[] = [
  argentinaJugadoresData as any,
  uruguayJugadoresData as any,
];

/** Selecciones que ya tienen jugadores extraídos (para el selector en UI). */
export const SELECCIONES_CON_JUGADORES: { id: number; nombre: string }[] =
  JUGADORES_EMBEDDED.filter(
    (d) => d && d.seleccionId != null && Array.isArray(d.jugadores) && d.jugadores.length > 0,
  ).map((d) => ({ id: Number(d.seleccionId), nombre: String(d.nombre ?? d.seleccionId) }));

function jugadorSeleccionId(seleccionId: number, tmId: number | null, nombre: string): number {
  return Math.abs(hashCode(`${seleccionId}:${tmId ?? nombre}`)) || 1;
}

function jugadoresSeleccionDesdeEmbedded(seleccionId: number): JugadorSeleccion[] {
  const data = JUGADORES_EMBEDDED.find((d) => Number(d?.seleccionId) === seleccionId);
  if (!data || !Array.isArray(data.jugadores)) return [];
  return data.jugadores.map((j: any) => ({
    tmId: j.tmId != null ? Number(j.tmId) : null,
    nombre: String(j.nombre ?? ''),
    posicion: j.posicion != null ? String(j.posicion) : null,
    foto: j.foto != null ? String(j.foto) : null,
    partidos: Number(j.partidos ?? 0),
    titularidades: Number(j.titularidades ?? 0),
    suplencias: Number(j.suplencias ?? 0),
    goles: Number(j.goles ?? 0),
    amarillas: Number(j.amarillas ?? 0),
    rojas: Number(j.rojas ?? 0),
  }));
}

/**
 * Importa jugadores y alineaciones por partido desde los JSON embebidos.
 * Idempotente (PK determinista). El ELO de jugador queda en 0 por ahora:
 * esta tanda solo puebla la lista y el vínculo con partidos.
 */
export async function importarJugadoresSeleccion(): Promise<number> {
  const conn = await getDb();
  if (!conn) return 0;
  let total = 0;

  // INSERT multilínea por lote: una sola sentencia cada 100 filas (el
  // bridge por-fila tardaba minutos en emuladores/dispositivos lentos).
  const BATCH = 100;
  async function insertBatch(
    table: string,
    cols: string[],
    rows: any[][],
  ): Promise<void> {
    for (let i = 0; i < rows.length; i += BATCH) {
      const chunk = rows.slice(i, i + BATCH);
      const one = `(${cols.map(() => '?').join(', ')})`;
      const sql = `INSERT OR REPLACE INTO ${table} (${cols.join(', ')}) VALUES ${chunk
        .map(() => one)
        .join(', ')}`;
      await conn!.run(sql, chunk.flat());
    }
  }

  for (const data of JUGADORES_EMBEDDED) {
    if (!data || !Array.isArray(data.jugadores)) continue;
    const seleccionId = Number(data.seleccionId ?? 0);
    const jugadoresRows = (data.jugadores as any[]).map((j) => {
      const tmId = j.tmId != null ? Number(j.tmId) : null;
      return [
        jugadorSeleccionId(seleccionId, tmId, String(j.nombre ?? '')),
        tmId,
        String(j.nombre ?? ''),
        j.posicion != null ? String(j.posicion) : null,
        j.foto != null ? String(j.foto) : null,
        seleccionId,
        Number(j.partidos ?? 0),
        Number(j.titularidades ?? 0),
        Number(j.suplencias ?? 0),
        Number(j.goles ?? 0),
        Number(j.amarillas ?? 0),
        Number(j.rojas ?? 0),
      ];
    });
    await insertBatch(
      'seleccion_jugadores',
      ['id', 'tm_id', 'nombre', 'posicion', 'foto', 'seleccion_id', 'partidos', 'titularidades', 'suplencias', 'goles', 'amarillas', 'rojas'],
      jugadoresRows,
    );
    total += jugadoresRows.length;

    const partidoRows: any[][] = [];
    for (const partido of (data.partidos as any[]) ?? []) {
      const fecha = String(partido.fecha ?? '');
      const rival = String(partido.rival ?? '');
      const grupos: [string, any[]][] = [
        ['propia', partido.alineacionPropia ?? []],
        ['rival', partido.alineacionRival ?? []],
      ];
      for (const [lado, lista] of grupos) {
        for (const j of lista as any[]) {
          partidoRows.push([
            seleccionId,
            fecha,
            rival,
            j.tmId != null ? Number(j.tmId) : null,
            String(j.nombre ?? ''),
            j.posicion != null ? String(j.posicion) : null,
            j.foto != null ? String(j.foto) : null,
            String(j.rol ?? 'titular'),
            lado,
            Number(j.goles ?? 0),
            Number(j.amarillas ?? 0),
            Number(j.rojas ?? 0),
          ]);
        }
      }
    }
    await insertBatch(
      'partido_jugadores',
      ['seleccion_id', 'fecha', 'rival', 'tm_id', 'nombre', 'posicion', 'foto', 'rol', 'lado', 'goles', 'amarillas', 'rojas'],
      partidoRows,
    );

    const detalleRows = ((data.partidos as any[]) ?? []).map((partido) => [
      seleccionId,
      String(partido.fecha ?? ''),
      String(partido.rival ?? ''),
      partido.eventos != null ? JSON.stringify(partido.eventos) : null,
      partido.estadisticas != null ? JSON.stringify(partido.estadisticas) : null,
    ]);
    await insertBatch(
      'partido_detalles',
      ['seleccion_id', 'fecha', 'rival', 'eventos', 'estadisticas'],
      detalleRows,
    );
  }
  return total;
}

/**
 * Jugadores de una selección ordenados por partidos jugados (desc).
 * Lee del JSON embebido si existe (misma fuente que persiste la tabla):
 * evita depender de la cola de INSERTs de la importación inicial.
 */
export async function getJugadoresSeleccion(seleccionId: number): Promise<JugadorSeleccion[]> {
  const embedded = jugadoresSeleccionDesdeEmbedded(seleccionId);
  if (embedded.length > 0) return embedded;
  const conn = await getDb();
  if (!conn) return embedded;
  const res = await conn.query(
    'SELECT * FROM seleccion_jugadores WHERE seleccion_id = ? ORDER BY partidos DESC, nombre ASC',
    [seleccionId],
  );
  const rows = (res.values ?? []).map((r: any) => ({
    tmId: r.tm_id != null ? Number(r.tm_id) : null,
    nombre: String(r.nombre ?? ''),
    posicion: r.posicion != null ? String(r.posicion) : null,
    foto: r.foto != null ? String(r.foto) : null,
    partidos: Number(r.partidos ?? 0),
    titularidades: Number(r.titularidades ?? 0),
    suplencias: Number(r.suplencias ?? 0),
    goles: Number(r.goles ?? 0),
    amarillas: Number(r.amarillas ?? 0),
    rojas: Number(r.rojas ?? 0),
  }));
  return rows.length > 0 ? rows : jugadoresSeleccionDesdeEmbedded(seleccionId);
}

/**
 * Posiciones reales del ranking de Jugadores (ELO global individual por
 * puesto). Sin comodín "todas": el ELO de jugador se define por posición.
 */
export const POSICIONES_JUGADOR = [
  'Arquero',
  'Defensa central',
  'Lateral izquierdo',
  'Lateral derecho',
  'Pivote',
  'Mediocentro',
  'Mediocentro ofensivo',
  'Extremo izquierdo',
  'Extremo derecho',
  'Delantero centro',
] as const;

export type PosicionJugador = (typeof POSICIONES_JUGADOR)[number];

/**
 * Mapea la posición cruda de TM (nombres completos o códigos como DEL, MP,
 * EI, ED) a la posición canónica de la UI. Null si no mapea a ninguna.
 * Aproximaciones documentadas: "Defensa"/"DC" genéricos → Defensa central;
 * "Mediocampista" genérico → Mediocentro; "DEL"/"Delantero" → Delantero centro.
 */
export function normalizarPosicion(raw: string | null | undefined): PosicionJugador | null {
  if (!raw) return null;
  const p = raw.trim().toLowerCase();
  if (!p) return null;
  if (/portero|arquero/.test(p)) return 'Arquero';
  if (/lateral izquierdo/.test(p)) return 'Lateral izquierdo';
  if (/lateral derecho/.test(p)) return 'Lateral derecho';
  if (/mediocentro ofensivo|mediapunta|media punta|^mp$/.test(p)) return 'Mediocentro ofensivo';
  if (/pivote|volante defensivo|contenci[oó]n/.test(p)) return 'Pivote';
  if (/extremo izquierdo|^ei$/.test(p)) return 'Extremo izquierdo';
  if (/extremo derecho|^ed$/.test(p)) return 'Extremo derecho';
  if (/defensa central/.test(p) || p === 'defensa' || p === 'dc') return 'Defensa central';
  if (/mediocentro|mediocampista|centrocampista/.test(p)) return 'Mediocentro';
  if (/delantero|^del$|centrodelantero/.test(p)) return 'Delantero centro';
  if (/defensa/.test(p)) return 'Defensa central';
  return null;
}

/** Año de las plantillas de selecciones ya extraídas (ARG/URU). */
export const ANIO_JUGADORES_SELECCIONES = 2025;

/** Jugador para el ranking global por año/posición (pestaña Jugadores). */
export interface JugadorGlobal {
  tmId: number | null;
  nombre: string;
  /** Posición canónica (ver POSICIONES_JUGADOR). */
  posicion: PosicionJugador;
  posicionRaw: string | null;
  seleccionId: number | null;
  seleccionNombre: string;
  foto: string | null;
  partidos: number;
  titularidades: number;
  suplencias: number;
  goles: number;
  amarillas: number;
  rojas: number;
  /**
   * ELO global individual por posición. Todavía no hay fórmula de ELO de
   * jugadores calculada (define goles/tarjetas/minutos/posición por
   * partido): hoy vale 0 y el orden lo desempata PJ/goles. Nunca es el
   * ELO normalizado por valor de mercado de clubes.
   */
  eloGlobal: number;
}

/** Años seleccionables en Jugadores: los de Base de Datos + plantillas 2025. */
export function getAniosJugadores(): number[] {
  const anios = new Set<number>(getBaseDatosAnios().map((a) => a.anio));
  anios.add(ANIO_JUGADORES_SELECCIONES);
  return [...anios].sort((a, b) => a - b);
}

/**
 * Jugadores de un año y una posición ordenados por ELO global individual
 * (desc; desempate PJ/goles/nombre).
 * - Años de Base de Datos: desde `jugadores` del año (alineaciones
 *   futuras; hoy [] → lista vacía y la UI muestra "sin datos").
 * - 2025: plantillas de selecciones extraídas (ARG/URU), ELO global 0.
 */
export async function getJugadoresGlobal(
  anio: number,
  posicion: string,
): Promise<JugadorGlobal[]> {
  const canon = normalizarPosicion(posicion);
  if (!canon) return [];
  let lista: JugadorGlobal[] = [];

  if (anio === ANIO_JUGADORES_SELECCIONES) {
    const porSeleccion = await Promise.all(
      SELECCIONES_CON_JUGADORES.map(async (s) => {
        const jugadores = await getJugadoresSeleccion(s.id);
        return jugadores
          .filter((j) => normalizarPosicion(j.posicion) === canon)
          .map(
            (j): JugadorGlobal => ({
              tmId: j.tmId,
              nombre: j.nombre,
              posicion: canon,
              posicionRaw: j.posicion,
              seleccionId: s.id,
              seleccionNombre: s.nombre,
              foto: j.foto ?? fotoJugador(j.tmId),
              partidos: j.partidos,
              titularidades: j.titularidades,
              suplencias: j.suplencias,
              goles: j.goles,
              amarillas: j.amarillas,
              rojas: j.rojas,
              eloGlobal: 0,
            }),
          );
      }),
    );
    lista = porSeleccion.flat();
  } else {
    const datos = getBaseDatosAnio(anio);
    const crudos: any[] = Array.isArray(datos?.jugadores) ? (datos!.jugadores as any[]) : [];
    lista = crudos
      .map((r) => {
        const posRaw = r?.posicion ?? r?.position ?? null;
        return {
          tmId: r?.tmId != null ? Number(r.tmId) : r?.id != null ? Number(r.id) : null,
          nombre: String(r?.nombre ?? r?.name ?? ''),
          posicion: normalizarPosicion(posRaw),
          posicionRaw: posRaw != null ? String(posRaw) : null,
          seleccionId: r?.seleccionId != null ? Number(r.seleccionId) : null,
          seleccionNombre: String(r?.seleccionNombre ?? r?.seleccion ?? ''),
          foto: r?.foto != null ? String(r.foto) : r?.photoUrl != null ? String(r.photoUrl) : null,
          partidos: Number(r?.partidos ?? r?.pj ?? 0),
          titularidades: Number(r?.titularidades ?? 0),
          suplencias: Number(r?.suplencias ?? 0),
          goles: Number(r?.goles ?? 0),
          amarillas: Number(r?.amarillas ?? 0),
          rojas: Number(r?.rojas ?? 0),
          eloGlobal: Number(r?.eloGlobal ?? r?.elo ?? 0),
        } as JugadorGlobal;
      })
      .filter((j) => j.nombre && j.posicion === canon);
  }

  return lista.sort(
    (a, b) =>
      b.eloGlobal - a.eloGlobal ||
      b.partidos - a.partidos ||
      b.goles - a.goles ||
      a.nombre.localeCompare(b.nombre, 'es'),
  );
}

/**
 * Secciones de la pestaña Jugadores (Esqueleto Modal §7): agrupación por
 * posición en 4 bloques fijos, sin filtro. Cada posición canónica cae en
 * exactamente una sección.
 */
export const GRUPOS_POSICION: { titulo: string; posiciones: PosicionJugador[] }[] = [
  { titulo: 'Arquero', posiciones: ['Arquero'] },
  { titulo: 'Defensa', posiciones: ['Defensa central', 'Lateral izquierdo', 'Lateral derecho'] },
  { titulo: 'Mediocampista', posiciones: ['Pivote', 'Mediocentro', 'Mediocentro ofensivo'] },
  { titulo: 'Delantero', posiciones: ['Extremo izquierdo', 'Extremo derecho', 'Delantero centro'] },
];

/** Jugadores de un año agrupados por sección de posición (Arquero, Defensa, Mediocampista, Delantero). */
export async function getJugadoresAgrupados(
  anio: number,
): Promise<{ titulo: string; jugadores: JugadorGlobal[] }[]> {
  const grupos: { titulo: string; jugadores: JugadorGlobal[] }[] = [];
  for (const grupo of GRUPOS_POSICION) {
    const listas = await Promise.all(grupo.posiciones.map((p) => getJugadoresGlobal(anio, p)));
    const jugadores = listas.flat().sort(
      (a, b) =>
        b.eloGlobal - a.eloGlobal ||
        b.partidos - a.partidos ||
        b.goles - a.goles ||
        a.nombre.localeCompare(b.nombre, 'es'),
    );
    grupos.push({ titulo: grupo.titulo, jugadores });
  }
  return grupos;
}

/** Un partido jugado por un jugador (con su alineación si está cargada). */
export interface PartidoDeJugador {
  partido: PartidoSeleccion;
  alineacion: AlineacionPartido | null;
  seleccionId: number;
  seleccionNombre: string;
}

/**
 * Partidos del jugador (por id TM) en las muestras de selección con
 * alineaciones cargadas (ARG/URU): cruza la alineación propia embebida con
 * la serie histórica de esa selección. Orden descendente por fecha.
 */
export function getPartidosDeJugador(tmId: number): PartidoDeJugador[] {
  if (!tmId || tmId <= 0) return [];
  const out: PartidoDeJugador[] = [];
  for (const data of JUGADORES_EMBEDDED) {
    if (!data || !Array.isArray(data.partidos)) continue;
    const seleccionId = Number(data.seleccionId ?? 0);
    const seleccionNombre = String(data.nombre ?? '');
    const historico = HISTORICOS_ELO_EMBEDDED.find(
      (h) => Number((h as any)?.seleccionId ?? 0) === seleccionId,
    );
    const partidosHist = new Map<string, PartidoSeleccion>(
      (parsePartidos(historico ?? {}) ?? []).map((p) => [`${p.fecha}|${p.rival}`, p]),
    );
    const alineaciones = alineacionesDesdeEmbedded(seleccionId);
    for (const partido of data.partidos as any[]) {
      const propia: any[] = Array.isArray(partido.alineacionPropia) ? partido.alineacionPropia : [];
      if (!propia.some((j) => Number(j?.tmId) === tmId)) continue;
      const clave = `${String(partido.fecha)}|${String(partido.rival)}`;
      const hist = partidosHist.get(clave);
      if (!hist) continue;
      out.push({
        partido: hist,
        alineacion: alineaciones[clave] ?? null,
        seleccionId,
        seleccionNombre,
      });
    }
  }
  return out.sort((a, b) => b.partido.fecha.localeCompare(a.partido.fecha));
}

/**
 * Jugadores de la Base de Datos que jugaron hasta un año (agregado por id TM
 * sumando los años <= `anio`): nunca incluye jugadores modernos en años
 * históricos. Fuente: `jugadores` de cada año embebido (1872: 22; 1888: 92…).
 */
export function getJugadoresBaseDatosHasta(anio: number): JugadorGlobal[] {
  const porKey = new Map<string, JugadorGlobal>();
  for (const datos of BASE_DATOS_ANIOS_EMBEDDED) {
    if (datos.anio > anio) continue;
    const crudos: any[] = Array.isArray(datos.jugadores) ? (datos.jugadores as any[]) : [];
    for (const r of crudos) {
      const pos = normalizarPosicion(r?.posicion ?? r?.position ?? null);
      const nombre = String(r?.nombre ?? r?.name ?? '');
      if (!pos || !nombre) continue;
      const tmId = r?.tmId != null ? Number(r.tmId) : null;
      const key = `${tmId ?? ''}:${nombre}`;
      const fila: JugadorGlobal = {
        tmId,
        nombre,
        posicion: pos,
        posicionRaw: r?.posicion != null ? String(r.posicion) : null,
        seleccionId: r?.seleccionId != null ? Number(r.seleccionId) : null,
        seleccionNombre: String(r?.seleccionNombre ?? r?.seleccion ?? ''),
        foto: r?.foto != null ? String(r.foto) : null,
        partidos: Number(r?.partidos ?? r?.pj ?? 0),
        titularidades: Number(r?.titularidades ?? 0),
        suplencias: Number(r?.suplencias ?? 0),
        goles: Number(r?.goles ?? 0),
        amarillas: Number(r?.amarillas ?? 0),
        rojas: Number(r?.rojas ?? 0),
        eloGlobal: Number(r?.eloGlobal ?? r?.elo ?? 0),
      };
      const prev = porKey.get(key);
      if (!prev) {
        porKey.set(key, fila);
      } else {
        prev.partidos += fila.partidos;
        prev.titularidades += fila.titularidades;
        prev.suplencias += fila.suplencias;
        prev.goles += fila.goles;
        prev.amarillas += fila.amarillas;
        prev.rojas += fila.rojas;
        prev.foto = prev.foto ?? fila.foto;
      }
    }
  }
  return [...porKey.values()].sort(
    (a, b) =>
      b.eloGlobal - a.eloGlobal ||
      b.partidos - a.partidos ||
      b.goles - a.goles ||
      a.nombre.localeCompare(b.nombre, 'es'),
  );
}

/** Jugadores agrupados por sección al corte de un año (2025 = muestras modernas; antes = Base de Datos). */
export async function getJugadoresAgrupadosCorte(
  anio: number,
): Promise<{ titulo: string; jugadores: JugadorGlobal[] }[]> {
  if (anio === ANIO_JUGADORES_SELECCIONES) return getJugadoresAgrupados(anio);
  const todos = getJugadoresBaseDatosHasta(anio);
  return GRUPOS_POSICION.map((g) => ({
    titulo: g.titulo,
    jugadores: todos.filter((j) => g.posiciones.includes(j.posicion)),
  }));
}

/**
 * Partidos de un jugador (por id TM) en la Base de Datos hasta un año:
 * cruza las alineaciones reales de cada partido (perspectiva de su equipo).
 */
export function getPartidosDeJugadorBaseDatos(tmId: number, anioHasta: number): PartidoDeJugador[] {
  if (!tmId || tmId <= 0) return [];
  const mapJugadores = (lista: JugadorAlineacionGlobal[]): JugadorPartido[] =>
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
  const out: PartidoDeJugador[] = [];
  for (const p of getTodosLosPartidosBaseDatos()) {
    if (p.anio > anioHasta || !p.alineaciones) continue;
    const enLocal = p.alineaciones.local.some((j) => j.tmId === tmId);
    const enVisitante = p.alineaciones.visitante.some((j) => j.tmId === tmId);
    if (!enLocal && !enVisitante) continue;
    const gf = enLocal ? p.golesLocal : p.golesVisitante;
    const gc = enLocal ? p.golesVisitante : p.golesLocal;
    out.push({
      partido: {
        fecha: p.fecha,
        rival: enLocal ? p.visitante.nombre : p.local.nombre,
        rivalId: enLocal ? p.visitante.id : p.local.id,
        condicion: enLocal ? p.condicionLocal : p.condicionVisitante,
        etapa: p.etapa,
        torneo: p.torneo,
        gf,
        gc,
        detalle: p.detalle,
        oficial: p.oficial,
        w: enLocal ? p.wLocal : p.wVisitante,
        resultado: gf > gc ? 'V' : gf === gc ? 'E' : 'D',
        deltaElo: enLocal ? p.deltaEloLocal : p.deltaEloVisitante,
        eloDespues: enLocal ? p.eloLocalDespues : p.eloVisitanteDespues,
      },
      alineacion: {
        propia: mapJugadores(p.alineaciones.local),
        rival: mapJugadores(p.alineaciones.visitante),
        eventos: [],
      },
      seleccionId: enLocal ? p.local.id : p.visitante.id,
      seleccionNombre: enLocal ? p.local.nombre : p.visitante.nombre,
    });
  }
  return out.sort((a, b) => b.partido.fecha.localeCompare(a.partido.fecha));
}

/**
 * Peak ELO + ELO dinámico con curva de edad de un jugador (docs §9).
 *
 * Serie BASE anual derivada de los datos ya embebidos, sin tabla nueva:
 * para jugadores de las muestras de selección con alineaciones cargadas
 * (ARG/URU, partidos 2021/22–2025), por cada año con partidos del jugador:
 *
 *   eloBase(anio) = ELO de su selección al cierre del año (elo_por_anio del
 *                   histórico 3437/3449)
 *                 + bonus por tarjetas del jugador ese año
 *                   (amarilla/roja de BONUS_EVENTOS, tope anual [-30, +15];
 *                    los goles no suman bonus: hoy no hay bonus por gol)
 *
 * y `pj` = apariciones en alineación propia ese año. Es la misma definición
 * de ELO de jugador que usa el resto de la app (equipo + bonus, §9); todavía
 * NO existe un ELO individual v2.0 de rendimiento por partido para jugadores.
 * La ventana es la muestra cargada: años sin partidos del jugador dentro de
 * esa ventana cuentan como inactividad, y ≥2 hasta el último año de la
 * muestra se leen como retiro de esa serie (el ELO queda congelado).
 *
 * `anioNacimiento`: las fichas de selección embebidas no traen fecha de
 * nacimiento, así que la edad (y por lo tanto el decaimiento por edad y la
 * edad del pico) solo se activa cuando el llamador la conoce (ej. la edad
 * del ranking en vivo de clubes). Sin ese dato: pico/inactividad/retiro sí
 * se calculan, pero con tasa de edad 0 y `edadPico = null`.
 *
 * Devuelve null si el jugador no está en las muestras propias cargadas o si
 * tiene menos de 2 años con partidos (UI: "Sin datos suficientes").
 */
export function getCurvaEloJugador(
  tmId: number,
  anioNacimiento: number | null = null,
): CurvaEloJugador | null {
  if (!tmId || tmId <= 0) return null;

  for (const data of JUGADORES_EMBEDDED) {
    if (!data || !Array.isArray(data.partidos)) continue;
    const seleccionId = Number(data.seleccionId ?? 0);
    const historico = HISTORICOS_ELO_EMBEDDED.find(
      (h) => Number((h as any)?.seleccionId ?? 0) === seleccionId,
    );
    const cierrePorAnio = new Map<number, number>(
      (parseEloPorAnio(historico ?? {}) ?? []).map((y) => [y.anio, y.elo]),
    );

    const porAnio = new Map<number, { pj: number; amarillas: number; rojas: number }>();
    let cierreMuestra = 0;
    for (const partido of data.partidos as any[]) {
      const anio = Number(String(partido?.fecha ?? '').slice(0, 4)) || 0;
      if (!anio) continue;
      cierreMuestra = Math.max(cierreMuestra, anio);
      for (const j of (partido.alineacionPropia as any[]) ?? []) {
        if (Number(j?.tmId) !== tmId) continue;
        const fila = porAnio.get(anio) ?? { pj: 0, amarillas: 0, rojas: 0 };
        fila.pj += 1;
        fila.amarillas += Number(j.amarillas ?? 0);
        fila.rojas += Number(j.rojas ?? 0);
        porAnio.set(anio, fila);
      }
    }
    if (porAnio.size === 0) continue;

    const serieBase: EloJugadorAnioBase[] = [...porAnio.entries()]
      .filter(([anio]) => cierrePorAnio.has(anio))
      .map(([anio, fila]) => {
        const bonusRaw =
          fila.amarillas * BONUS_EVENTOS.yellow_card + fila.rojas * BONUS_EVENTOS.red_card;
        const bonus = Math.max(-30, Math.min(15, bonusRaw));
        return { anio, elo: (cierrePorAnio.get(anio) ?? 0) + bonus, pj: fila.pj };
      })
      .sort((a, b) => a.anio - b.anio);

    return calcularCurvaEloJugador({
      serieBase,
      anioNacimiento,
      anioCierreSerie: cierreMuestra > 0 ? cierreMuestra : null,
    });
  }
  return null;
}

const BD_ANIO_KEY = 'elo-futbol:bd-anio';

/** Año elegido en Base de Datos/Jugadores (compartido entre ambas pantallas). */
export function getAnioBaseDatosActual(): number | null {
  try {
    const v = localStorage.getItem(BD_ANIO_KEY);
    const n = v ? parseInt(v, 10) : NaN;
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

export function setAnioBaseDatosActual(anio: number): void {
  try {
    localStorage.setItem(BD_ANIO_KEY, String(anio));
  } catch {
    // Sin storage (modo privado): el año solo vive en estado de pantalla.
  }
}

function alineacionesDesdeEmbedded(
  seleccionId: number,
): Record<string, AlineacionPartido> {
  const data = JUGADORES_EMBEDDED.find((d) => Number(d?.seleccionId) === seleccionId);
  const map: Record<string, AlineacionPartido> = {};
  const mapJugadores = (lista: any[]): JugadorPartido[] =>
    (lista ?? []).map((j) => ({
      tmId: j.tmId != null ? Number(j.tmId) : null,
      nombre: String(j.nombre ?? ''),
      posicion: j.posicion != null ? String(j.posicion) : null,
      foto: j.foto != null ? String(j.foto) : null,
      rol: j.rol === 'suplente' ? 'suplente' : 'titular',
      goles: Number(j.goles ?? 0),
      amarillas: Number(j.amarillas ?? 0),
      rojas: Number(j.rojas ?? 0),
    }));
  for (const partido of (data?.partidos as any[]) ?? []) {
    map[`${String(partido.fecha)}|${String(partido.rival)}`] = {
      propia: mapJugadores(partido.alineacionPropia),
      rival: mapJugadores(partido.alineacionRival),
      eventos: ((partido.eventos as any[]) ?? []).map((e) => ({
        tipo: String(e.tipo ?? ''),
        lado: e.lado === 'rival' ? 'rival' : 'propia',
        tmId: e.tmId != null ? Number(e.tmId) : null,
        jugador: String(e.jugador ?? ''),
        descripcion: String(e.descripcion ?? ''),
        marcador: e.marcador != null ? String(e.marcador) : null,
      })),
      estadisticas: (partido.estadisticas as any) ?? null,
    };
  }
  return map;
}

/**
 * Alineaciones por partido de una selección, clave `${fecha}|${rival}`.
 * Fallback al JSON embebido si la tabla está vacía.
 */
export async function getAlineacionesPorSeleccion(
  seleccionId: number,
): Promise<Record<string, AlineacionPartido>> {
  // Embedded primero: es la misma fuente que se persiste y responde al
  // instante (la query a SQLite puede quedar detrás de la importación).
  const embeddedMap = alineacionesDesdeEmbedded(seleccionId);
  if (Object.keys(embeddedMap).length > 0) return embeddedMap;
  const conn = await getDb();
  if (conn) {
    const res = await conn.query('SELECT * FROM partido_jugadores WHERE seleccion_id = ?', [
      seleccionId,
    ]);
    const rows = res.values ?? [];
    if (rows.length > 0) {
      const map: Record<string, AlineacionPartido> = {};
      for (const r of rows) {
        const key = `${String(r.fecha)}|${String(r.rival)}`;
        if (!map[key]) map[key] = { propia: [], rival: [] };
        const jugador: JugadorPartido = {
          tmId: r.tm_id != null ? Number(r.tm_id) : null,
          nombre: String(r.nombre ?? ''),
          posicion: r.posicion != null ? String(r.posicion) : null,
          foto: r.foto != null ? String(r.foto) : null,
          rol: r.rol === 'suplente' ? 'suplente' : 'titular',
          goles: Number(r.goles ?? 0),
          amarillas: Number(r.amarillas ?? 0),
          rojas: Number(r.rojas ?? 0),
        };
        if (r.lado === 'rival') map[key].rival.push(jugador);
        else map[key].propia.push(jugador);
      }
      // Eventos/estadísticas por partido (tabla partido_detalles).
      try {
        const det = await conn.query(
          'SELECT * FROM partido_detalles WHERE seleccion_id = ?',
          [seleccionId],
        );
        for (const r of det.values ?? []) {
          const key = `${String(r.fecha)}|${String(r.rival)}`;
          if (!map[key]) map[key] = { propia: [], rival: [] };
          try {
            map[key].eventos = r.eventos ? JSON.parse(String(r.eventos)) : [];
          } catch {
            map[key].eventos = [];
          }
          try {
            map[key].estadisticas = r.estadisticas ? JSON.parse(String(r.estadisticas)) : null;
          } catch {
            map[key].estadisticas = null;
          }
        }
      } catch {
        /* tabla aún no creada en esta DB: queda el mapa de alineaciones */
      }
      return map;
    }
  }
  return alineacionesDesdeEmbedded(seleccionId);
}

// ---------------------------------------------------------------------
// Jugador unificado por id TM (clubes 2025 + selecciones en un registro)
// ---------------------------------------------------------------------

/**
 * Registro único de jugador por id de Transfermarkt. Clubes y Selecciones
 * leen de acá: mismo id = mismo jugador, sin duplicar por nombre (hay
 * homónimos reales, ej. dos Santiago Sosa con ids distintos).
 */
export interface JugadorUnificado {
  tmId: number;
  nombre: string;
  posicion: string | null;
  clubActual: string | null;
  clubId: string | null;
  seleccionId: number | null;
  nacionalidad: string | null;
  fotoUrl: string | null;
  valorTexto: string | null;
  valorEur: number | null;
  eloClubes: number | null;
  pjSeleccion: number;
  titularidadesSeleccion: number;
  suplenciasSeleccion: number;
  golesSeleccion: number;
  amarillasSeleccion: number;
  rojasSeleccion: number;
}

/** Fusiona las fuentes embebidas por tmId (2025 clubes + muestras de selección). */
function buildJugadoresUnificados(): JugadorUnificado[] {
  const map = new Map<number, JugadorUnificado>();
  const get = (tmId: number): JugadorUnificado => {
    if (!map.has(tmId)) {
      map.set(tmId, {
        tmId,
        nombre: '',
        posicion: null,
        clubActual: null,
        clubId: null,
        seleccionId: null,
        nacionalidad: null,
        fotoUrl: null,
        valorTexto: null,
        valorEur: null,
        eloClubes: null,
        pjSeleccion: 0,
        titularidadesSeleccion: 0,
        suplenciasSeleccion: 0,
        golesSeleccion: 0,
        amarillasSeleccion: 0,
        rojasSeleccion: 0,
      });
    }
    return map.get(tmId)!;
  };

  // Clubes 2025 (dataset de argentinos en el mundo).
  const clubes: any[] =
    (HISTORICO_2025_EMBEDDED.jugadores_argentinos as any[]) ??
    (HISTORICO_2025_EMBEDDED.jugadores as any[]) ??
    [];
  for (const j of clubes) {
    const tmId = Number(j.id);
    if (!tmId || !j.nombre) continue;
    const u = get(tmId);
    u.nombre = String(j.nombre);
    u.posicion = j.posicion != null ? String(j.posicion) : u.posicion;
    u.clubActual = j.club != null ? String(j.club) : u.clubActual;
    u.clubId = j.clubId != null ? String(j.clubId) : u.clubId;
    u.nacionalidad = 'Argentina';
    u.valorTexto = j.valor != null ? String(j.valor) : u.valorTexto;
    u.valorEur = j.valorEur != null ? Number(j.valorEur) : u.valorEur;
    u.eloClubes = j.elo != null ? Number(j.elo) : u.eloClubes;
    u.fotoUrl = u.fotoUrl ?? fotoJugador(tmId);
  }

  // Muestras de selección (agregados por jugador propio).
  for (const data of JUGADORES_EMBEDDED) {
    if (!data || !Array.isArray(data.jugadores)) continue;
    const seleccionId = Number(data.seleccionId ?? 0);
    const selNombre = String(data.nombre ?? '');
    for (const j of data.jugadores as any[]) {
      const tmId = j.tmId != null ? Number(j.tmId) : 0;
      if (!tmId) continue;
      const u = get(tmId);
      if (String(j.nombre ?? '').length > u.nombre.length) u.nombre = String(j.nombre);
      if (!u.posicion && j.posicion) u.posicion = String(j.posicion);
      u.seleccionId = seleccionId;
      if (!u.nacionalidad) u.nacionalidad = selNombre || null;
      if (j.foto) u.fotoUrl = String(j.foto);
      else u.fotoUrl = u.fotoUrl ?? fotoJugador(tmId);
      u.pjSeleccion = Number(j.partidos ?? 0);
      u.titularidadesSeleccion = Number(j.titularidades ?? 0);
      u.suplenciasSeleccion = Number(j.suplencias ?? 0);
      u.golesSeleccion = Number(j.goles ?? 0);
      u.amarillasSeleccion = Number(j.amarillas ?? 0);
      u.rojasSeleccion = Number(j.rojas ?? 0);
    }
  }

  return [...map.values()];
}

let jugadoresUnificadosCache: JugadorUnificado[] | null = null;
function jugadoresUnificadosEmbedded(): JugadorUnificado[] {
  if (!jugadoresUnificadosCache) {
    jugadoresUnificadosCache = buildJugadoresUnificados();
  }
  return jugadoresUnificadosCache;
}

/** Importa la tabla unificada `jugadores` desde las fuentes embebidas. */
export async function importarJugadoresUnificado(): Promise<number> {
  const conn = await getDb();
  if (!conn) return 0;
  const list = jugadoresUnificadosEmbedded();
  const BATCH = 100;
  for (let i = 0; i < list.length; i += BATCH) {
    const chunk = list.slice(i, i + BATCH);
    const cols =
      'tm_id, nombre, posicion, club_actual, club_id, seleccion_id, nacionalidad, foto_url, valor_texto, valor_eur, elo_clubes, pj_seleccion, titularidades_seleccion, suplencias_seleccion, goles_seleccion, amarillas_seleccion, rojas_seleccion';
    const one = `(${cols.split(',').map(() => '?').join(', ')})`;
    const sql = `INSERT OR REPLACE INTO jugadores (${cols}) VALUES ${chunk.map(() => one).join(', ')}`;
    const params = chunk.flatMap((u) => [
      u.tmId,
      u.nombre,
      u.posicion,
      u.clubActual,
      u.clubId,
      u.seleccionId,
      u.nacionalidad,
      u.fotoUrl,
      u.valorTexto,
      u.valorEur,
      u.eloClubes,
      u.pjSeleccion,
      u.titularidadesSeleccion,
      u.suplenciasSeleccion,
      u.golesSeleccion,
      u.amarillasSeleccion,
      u.rojasSeleccion,
    ]);
    await conn.run(sql, params);
  }
  return list.length;
}

/**
 * Jugador unificado por id TM exacto (DB primero, embebido si no está).
 * Es la única vía para abrir fichas: nunca por nombre.
 */
export async function getJugadorPorId(tmId: number): Promise<JugadorUnificado | null> {
  const conn = await getDb();
  if (conn) {
    try {
      const res = await conn.query('SELECT * FROM jugadores WHERE tm_id = ?', [tmId]);
      const r = (res.values ?? [])[0];
      if (r) {
        return {
          tmId: Number(r.tm_id),
          nombre: String(r.nombre ?? ''),
          posicion: r.posicion != null ? String(r.posicion) : null,
          clubActual: r.club_actual != null ? String(r.club_actual) : null,
          clubId: r.club_id != null ? String(r.club_id) : null,
          seleccionId: r.seleccion_id != null ? Number(r.seleccion_id) : null,
          nacionalidad: r.nacionalidad != null ? String(r.nacionalidad) : null,
          fotoUrl: r.foto_url != null ? String(r.foto_url) : null,
          valorTexto: r.valor_texto != null ? String(r.valor_texto) : null,
          valorEur: r.valor_eur != null ? Number(r.valor_eur) : null,
          eloClubes: r.elo_clubes != null ? Number(r.elo_clubes) : null,
          pjSeleccion: Number(r.pj_seleccion ?? 0),
          titularidadesSeleccion: Number(r.titularidades_seleccion ?? 0),
          suplenciasSeleccion: Number(r.suplencias_seleccion ?? 0),
          golesSeleccion: Number(r.goles_seleccion ?? 0),
          amarillasSeleccion: Number(r.amarillas_seleccion ?? 0),
          rojasSeleccion: Number(r.rojas_seleccion ?? 0),
        };
      }
    } catch {
      /* tabla aún no migrada en esta DB: sigue el embebido */
    }
  }
  return jugadoresUnificadosEmbedded().find((u) => u.tmId === tmId) ?? null;
}

/**
 * Fila de jugador importado del histórico 2025 (tabla elo_jugadores).
 */
export interface HistoricoJugador {
  /** Id de Transfermarkt (0 si solo se conoce por nombre). */
  id: number;
  nombre: string;
  posicion: string;
  club: string;
  /** Id del club en Transfermarkt ("" si no se conoce). */
  clubId: string;
  /** Escudo del club derivado del clubId ("" si no hay clubId). */
  escudoUrl: string;
  /** Valor numérico en euros. */
  valor: number;
  /** Valor tal como venía en el JSON ("120,00 M€"). */
  valorTexto: string;
  elo: number;
}

/** Escudo CDN de un club de Transfermarkt a partir de su id. */
export function escudoPorClubId(clubId: string | number): string {
  const id = String(clubId ?? '').trim();
  return id ? `https://img.a.transfermarkt.technology/wappen/small/${id}.png?lm=1` : '';
}

function jugadorDesdeFila(row: any): HistoricoJugador {
  const clubId = String(row.club_id ?? row.clubId ?? '');
  return {
    id: Number(row.jugador_id ?? row.id ?? 0) || 0,
    nombre: String(row.nombre ?? ''),
    posicion: String(row.posicion ?? ''),
    club: String(row.club ?? ''),
    clubId,
    escudoUrl: escudoPorClubId(clubId),
    valor: Number(row.valor ?? row.valorEur ?? 0),
    valorTexto: String(row.valor_texto ?? row.valorTexto ?? ''),
    elo: Number(row.elo_actual ?? row.elo ?? 0),
  };
}

/** Jugadores del JSON embebido: SOLO fallback si SQLite está vacío/no disponible. */
function jugadoresDesdeEmbedded(): HistoricoJugador[] {
  const list: any[] =
    (HISTORICO_2025_EMBEDDED.jugadores_argentinos as any[]) ??
    (HISTORICO_2025_EMBEDDED.jugadores as any[]) ??
    [];
  return list
    .filter((j) => j?.nombre)
    .map((j) =>
      jugadorDesdeFila({
        jugador_id: j.id,
        nombre: j.nombre,
        posicion: j.posicion ?? '',
        club: j.club ?? '',
        club_id: j.clubId ?? '',
        valorEur: j.valorEur ?? 0,
        valor_texto: j.valor ?? '',
        elo: j.elo ?? 0,
      }),
    );
}

/**
 * Jugadores del año desde `elo_jugadores`. Si la tabla está vacía (web sin
 * SQLite, DB recién creada o importación fallida) cae al JSON embebido del
 * bundle para que la UI nunca quede en 0 habiendo datos reales en el APK.
 */
export async function getHistoricoJugadores(year: number): Promise<HistoricoJugador[]> {
  const conn = await getDb();
  if (!conn) {
    return year === 2025 ? jugadoresDesdeEmbedded() : [];
  }
  const sql =
    year != null
      ? 'SELECT * FROM elo_jugadores WHERE anio = ? ORDER BY elo_actual DESC, nombre ASC'
      : 'SELECT * FROM elo_jugadores ORDER BY elo_actual DESC, nombre ASC';
  const res = await conn.query(sql, year != null ? [year] : []);
  const rows = (res.values ?? []).map(jugadorDesdeFila).filter((j) => j.nombre);
  if (rows.length === 0 && year === 2025) {
    console.warn('[EloFutbol] elo_jugadores vacío para 2025: fallback al JSON embebido');
    return jugadoresDesdeEmbedded();
  }
  return rows;
}

/**
 * ELO real de equipos (fórmula clásica) persistido en SQLite.
 *
 * - Cada club arranca en 1500 y se actualiza con
 *   nuevo = viejo + K * (resultado - esperado), K=32.
 * - `procesarPartido` es idempotente: un partido ya procesado no vuelve
 *   a mover el ELO (clave para re-sincronizar sin duplicar).
 * - El ELO del jugador = ELO de su equipo + bonus por sus eventos
 *   (amarillas/penal fallado restan, entrar de cambio suma un poco).
 *   El bonus no toca la matemática del equipo, solo lo modula.
 * - Si SQLite no está disponible (web), se cae a memoria del proceso.
 */

export const ELO_INICIAL = 0;
export const ELO_K = 32;

/** Puntaje esperado de A contra B: 1 / (1 + 10^((eloB-eloA)/400)). */
export function puntajeEsperado(eloA: number, eloB: number): number {
  return 1 / (1 + Math.pow(10, (eloB - eloA) / 400));
}

/** ELO clásico: resultadoA = 1 gana, 0.5 empate, 0 pierde. */
export function calcularNuevoElo(
  eloA: number,
  eloB: number,
  resultadoA: number,
  k: number = ELO_K,
): number {
  return eloA + k * (resultadoA - puntajeEsperado(eloA, eloB));
}

export interface PartidoParaElo {
  matchId: number | string;
  homeTeamId: number | string;
  homeTeamName: string;
  awayTeamId: number | string;
  awayTeamName: string;
  homeGoals: number;
  awayGoals: number;
  /** ISO yyyy-MM-dd (o "" si no se pudo leer). */
  date?: string;
}

export interface ResultadoProcesamiento {
  yaProcesado: boolean;
  eloLocal: number;
  eloVisitante: number;
}

// ---------------------------------------------------------------------
// Persistencia SQLite (fallback en memoria si el plugin no está)
// ---------------------------------------------------------------------

const DB_NAME = 'elo_futbol';
const PLAYER_ELOS_KEY = 'elo_futbol_player_elos_v1';

const sqliteConnection = new SQLiteConnection(CapacitorSQLite);
let db: SQLiteDBConnection | null = null;
let dbFailed = false;

// Fallback en memoria (web): vive lo que dura la página.
const memoriaEquipos = new Map<number, { nombre: string; elo: number }>();
const memoriaHistorial = new Set<number>();

async function connectDb(): Promise<SQLiteDBConnection | null> {
  if (db || dbFailed) return db;
  try {
    const existing = await sqliteConnection.isConnection(DB_NAME, false);
    db = existing.result
      ? await sqliteConnection.retrieveConnection(DB_NAME, false)
      : await sqliteConnection.createConnection(DB_NAME, false, 'no-encryption', 1, false);
    await db.open();
    await db.execute(
      `CREATE TABLE IF NOT EXISTS equipos (
          id INTEGER PRIMARY KEY,
          nombre TEXT NOT NULL,
          elo_actual REAL NOT NULL DEFAULT 0,
          victorias INTEGER NOT NULL DEFAULT 0,
          empates INTEGER NOT NULL DEFAULT 0,
          derrotas INTEGER NOT NULL DEFAULT 0,
          escudo TEXT NOT NULL DEFAULT '',
          puntos INTEGER NOT NULL DEFAULT 0,
          played INTEGER NOT NULL DEFAULT 0
        );
       CREATE TABLE IF NOT EXISTS historial_partidos (
         id_partido INTEGER PRIMARY KEY,
         id_equipo_local INTEGER NOT NULL,
         id_equipo_visitante INTEGER NOT NULL,
         goles_local INTEGER NOT NULL,
         goles_visitante INTEGER NOT NULL,
         fecha TEXT NOT NULL DEFAULT '',
         procesado INTEGER NOT NULL DEFAULT 0
       );
       CREATE TABLE IF NOT EXISTS elo_historico (
         equipo_id INTEGER NOT NULL,
         anio INTEGER NOT NULL,
         elo REAL NOT NULL,
         PRIMARY KEY (equipo_id, anio)
       );
       CREATE TABLE IF NOT EXISTS elo_jugadores (
         jugador_id INTEGER PRIMARY KEY,
         nombre TEXT NOT NULL,
         posicion TEXT NOT NULL DEFAULT '',
         club TEXT NOT NULL DEFAULT '',
         club_id TEXT NOT NULL DEFAULT '',
         valor REAL NOT NULL DEFAULT 0,
         valor_texto TEXT NOT NULL DEFAULT '',
         elo_actual REAL NOT NULL DEFAULT 0,
         anio INTEGER NOT NULL DEFAULT 0
       );
       CREATE TABLE IF NOT EXISTS elo_selecciones (
         id INTEGER NOT NULL,
         nombre TEXT NOT NULL,
         escudo TEXT NOT NULL DEFAULT '',
         elo REAL NOT NULL DEFAULT 0,
         anio INTEGER NOT NULL DEFAULT 2026,
         confederacion TEXT NOT NULL DEFAULT '',
         ranking_fifa INTEGER NOT NULL DEFAULT 0,
         plantilla_jugadores INTEGER,
         edad_media REAL,
         valor_plantilla TEXT,
         fundacion TEXT,
         logros TEXT,
         victorias INTEGER,
         empates INTEGER,
         derrotas INTEGER,
         pj INTEGER,
         gf INTEGER,
         gc INTEGER,
         elo_hist TEXT,
         partidos_hist TEXT,
         PRIMARY KEY (id, anio)
       );
       CREATE TABLE IF NOT EXISTS torneos_nacionales (
         id INTEGER PRIMARY KEY,
         seleccion_id INTEGER NOT NULL,
         nombre TEXT NOT NULL,
         categoria TEXT NOT NULL DEFAULT 'otra',
         logo TEXT,
         tm_id TEXT NOT NULL DEFAULT ''
       );
       CREATE TABLE IF NOT EXISTS seleccion_jugadores (
         id INTEGER PRIMARY KEY,
         tm_id INTEGER,
         nombre TEXT NOT NULL,
         posicion TEXT,
         foto TEXT,
         seleccion_id INTEGER NOT NULL,
         partidos INTEGER NOT NULL DEFAULT 0,
         titularidades INTEGER NOT NULL DEFAULT 0,
         suplencias INTEGER NOT NULL DEFAULT 0,
         goles INTEGER NOT NULL DEFAULT 0,
         amarillas INTEGER NOT NULL DEFAULT 0,
         rojas INTEGER NOT NULL DEFAULT 0
       );
       CREATE TABLE IF NOT EXISTS partido_jugadores (
         seleccion_id INTEGER NOT NULL,
         fecha TEXT NOT NULL,
         rival TEXT NOT NULL,
         tm_id INTEGER,
         nombre TEXT NOT NULL,
         posicion TEXT,
         foto TEXT,
         rol TEXT NOT NULL DEFAULT 'titular',
         lado TEXT NOT NULL DEFAULT 'propia',
         goles INTEGER NOT NULL DEFAULT 0,
         amarillas INTEGER NOT NULL DEFAULT 0,
         rojas INTEGER NOT NULL DEFAULT 0,
         PRIMARY KEY (seleccion_id, fecha, rival, tm_id, lado)
       );
       CREATE TABLE IF NOT EXISTS partido_detalles (
         seleccion_id INTEGER NOT NULL,
         fecha TEXT NOT NULL,
         rival TEXT NOT NULL,
         eventos TEXT,
         estadisticas TEXT,
         PRIMARY KEY (seleccion_id, fecha, rival)
       );
       CREATE TABLE IF NOT EXISTS jugadores (
         tm_id INTEGER PRIMARY KEY,
         nombre TEXT NOT NULL,
         posicion TEXT,
         club_actual TEXT,
         club_id TEXT,
         seleccion_id INTEGER,
         nacionalidad TEXT,
         foto_url TEXT,
         valor_texto TEXT,
         valor_eur REAL,
         elo_clubes REAL,
         pj_seleccion INTEGER NOT NULL DEFAULT 0,
         titularidades_seleccion INTEGER NOT NULL DEFAULT 0,
         suplencias_seleccion INTEGER NOT NULL DEFAULT 0,
         goles_seleccion INTEGER NOT NULL DEFAULT 0,
         amarillas_seleccion INTEGER NOT NULL DEFAULT 0,
         rojas_seleccion INTEGER NOT NULL DEFAULT 0
       );`,
    );
    // Migraciones para DBs ya creadas por versiones anteriores (sin estas
    // columnas el UPDATE de escudo del importador fallaba en silencio).
    for (const alter of [
      'ALTER TABLE equipos ADD COLUMN victorias INTEGER NOT NULL DEFAULT 0',
      'ALTER TABLE equipos ADD COLUMN empates INTEGER NOT NULL DEFAULT 0',
      'ALTER TABLE equipos ADD COLUMN derrotas INTEGER NOT NULL DEFAULT 0',
      "ALTER TABLE equipos ADD COLUMN escudo TEXT NOT NULL DEFAULT ''",
      'ALTER TABLE equipos ADD COLUMN puntos INTEGER NOT NULL DEFAULT 0',
      'ALTER TABLE equipos ADD COLUMN played INTEGER NOT NULL DEFAULT 0',
      "ALTER TABLE elo_jugadores ADD COLUMN club_id TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE elo_jugadores ADD COLUMN valor_texto TEXT NOT NULL DEFAULT ''",
      'ALTER TABLE elo_selecciones ADD COLUMN ranking_fifa INTEGER NOT NULL DEFAULT 0',
      'ALTER TABLE elo_selecciones ADD COLUMN plantilla_jugadores INTEGER',
      'ALTER TABLE elo_selecciones ADD COLUMN edad_media REAL',
      'ALTER TABLE elo_selecciones ADD COLUMN valor_plantilla TEXT',
      'ALTER TABLE elo_selecciones ADD COLUMN fundacion TEXT',
      'ALTER TABLE elo_selecciones ADD COLUMN logros TEXT',
      'ALTER TABLE elo_selecciones ADD COLUMN victorias INTEGER',
      'ALTER TABLE elo_selecciones ADD COLUMN empates INTEGER',
      'ALTER TABLE elo_selecciones ADD COLUMN derrotas INTEGER',
      'ALTER TABLE elo_selecciones ADD COLUMN pj INTEGER',
      'ALTER TABLE elo_selecciones ADD COLUMN gf INTEGER',
      'ALTER TABLE elo_selecciones ADD COLUMN gc INTEGER',
      'ALTER TABLE elo_selecciones ADD COLUMN elo_hist TEXT',
      'ALTER TABLE elo_selecciones ADD COLUMN partidos_hist TEXT',
      'ALTER TABLE seleccion_jugadores ADD COLUMN foto TEXT',
      'ALTER TABLE partido_jugadores ADD COLUMN foto TEXT',
    ]) {
      try {
        await db.execute(alter);
      } catch {
        /* la columna ya existe */
      }
    }
    console.log('[EloFutbol] SQLite listo (elo_futbol.db)');
    return db;
  } catch (e) {
    console.warn('[EloFutbol] SQLite no disponible, usando memoria', e);
    dbFailed = true;
    db = null;
    return null;
  }
}

// Promesa compartida de conexión: varias cargas en paralelo al montar la
// pantalla (histórico + selecciones) llamaban getDb() a la vez y abrían
// conexiones duplicadas, con CREATE TABLE e INSERTs entrelazados.
let dbConnectPromise: Promise<SQLiteDBConnection | null> | null = null;

function getDb(): Promise<SQLiteDBConnection | null> {
  if (db || dbFailed) return Promise.resolve(db);
  if (!dbConnectPromise) {
    dbConnectPromise = connectDb().finally(() => {
      dbConnectPromise = null;
    });
  }
  return dbConnectPromise;
}

async function ensureEquipo(
  conn: SQLiteDBConnection | null,
  id: number,
  nombre: string,
): Promise<void> {
  if (conn) {
    await conn.run('INSERT OR IGNORE INTO equipos (id, nombre, elo_actual) VALUES (?, ?, ?)', [
      id,
      nombre,
      ELO_INICIAL,
    ]);
  } else if (!memoriaEquipos.has(id)) {
    memoriaEquipos.set(id, { nombre, elo: ELO_INICIAL });
  }
}

async function leerElo(
  conn: SQLiteDBConnection | null,
  id: number,
): Promise<number> {
  if (conn) {
    const res = await conn.query('SELECT elo_actual FROM equipos WHERE id = ?', [id]);
    const value = res.values?.[0]?.elo_actual;
    return typeof value === 'number' ? value : ELO_INICIAL;
  }
  return memoriaEquipos.get(id)?.elo ?? ELO_INICIAL;
}

async function guardarElo(
  conn: SQLiteDBConnection | null,
  id: number,
  elo: number,
): Promise<void> {
  if (conn) {
    await conn.run('UPDATE equipos SET elo_actual = ? WHERE id = ?', [elo, id]);
  } else {
    const prev = memoriaEquipos.get(id);
    memoriaEquipos.set(id, { nombre: prev?.nombre ?? '', elo });
  }
}

async function historialExiste(
  conn: SQLiteDBConnection | null,
  matchId: number,
): Promise<boolean> {
  if (conn) {
    const res = await conn.query('SELECT id_partido FROM historial_partidos WHERE id_partido = ?', [
      matchId,
    ]);
    return (res.values?.length ?? 0) > 0;
  }
  return memoriaHistorial.has(matchId);
}

async function registrarHistorial(
  conn: SQLiteDBConnection | null,
  partido: PartidoParaElo & { matchId: number; homeTeamId: number; awayTeamId: number },
): Promise<void> {
  if (conn) {
    await conn.run(
      `INSERT INTO historial_partidos
         (id_partido, id_equipo_local, id_equipo_visitante, goles_local, goles_visitante, fecha, procesado)
       VALUES (?, ?, ?, ?, ?, ?, 1)`,
      [
        partido.matchId,
        partido.homeTeamId,
        partido.awayTeamId,
        partido.homeGoals,
        partido.awayGoals,
        partido.date ?? '',
      ],
    );
  } else {
    memoriaHistorial.add(partido.matchId);
  }
}

// ---------------------------------------------------------------------
// Procesamiento de partidos
// ---------------------------------------------------------------------

export async function procesarPartido(partido: PartidoParaElo): Promise<ResultadoProcesamiento> {
  const matchId = Number(partido.matchId);
  const homeId = Number(partido.homeTeamId);
  const awayId = Number(partido.awayTeamId);
  if (
    !matchId ||
    !homeId ||
    !awayId ||
    partido.homeGoals < 0 ||
    partido.awayGoals < 0
  ) {
    throw new Error('SCRAPING_ERROR: datos de partido incompletos para calcular ELO');
  }

  const conn = await getDb();
  await ensureEquipo(conn, homeId, partido.homeTeamName);
  await ensureEquipo(conn, awayId, partido.awayTeamName);

  if (await historialExiste(conn, matchId)) {
    return {
      yaProcesado: true,
      eloLocal: await leerElo(conn, homeId),
      eloVisitante: await leerElo(conn, awayId),
    };
  }

  const eloLocal = await leerElo(conn, homeId);
  const eloVisitante = await leerElo(conn, awayId);
  const resultadoLocal =
    partido.homeGoals > partido.awayGoals
      ? 1
      : partido.homeGoals === partido.awayGoals
        ? 0.5
        : 0;
  const nuevoLocal = Math.max(-5000, Math.min(5000, calcularNuevoElo(eloLocal, eloVisitante, resultadoLocal)));
  const nuevoVisitante = Math.max(-5000, Math.min(5000, calcularNuevoElo(eloVisitante, eloLocal, 1 - resultadoLocal)));

  // Sin BEGIN/COMMIT manual: el plugin ya envuelve cada run() en su
  // transacción (un COMMIT externo revienta con "no current transaction").
  // Secuencia: primero los dos ELO y al final el historial — si algo falla
  // en el medio, el partido no queda marcado y se puede reintentar.
  await guardarElo(conn, homeId, nuevoLocal);
  await guardarElo(conn, awayId, nuevoVisitante);
  // Contabilizar V-E-D
  if (conn) {
    if (resultadoLocal === 1) {
      await conn.run('UPDATE equipos SET victorias = victorias + 1 WHERE id = ?', [homeId]);
      await conn.run('UPDATE equipos SET derrotas = derrotas + 1 WHERE id = ?', [awayId]);
    } else if (resultadoLocal === 0) {
      await conn.run('UPDATE equipos SET derrotas = derrotas + 1 WHERE id = ?', [homeId]);
      await conn.run('UPDATE equipos SET victorias = victorias + 1 WHERE id = ?', [awayId]);
    } else {
      await conn.run('UPDATE equipos SET empates = empates + 1 WHERE id = ?', [homeId]);
      await conn.run('UPDATE equipos SET empates = empates + 1 WHERE id = ?', [awayId]);
    }
  }
  await registrarHistorial(conn, {
    ...partido,
    matchId,
    homeTeamId: homeId,
    awayTeamId: awayId,
  });

  console.log(
    `[EloFutbol] Partido ${matchId} procesado: ${partido.homeTeamName} ` +
      `${eloLocal.toFixed(1)} -> ${nuevoLocal.toFixed(1)} | ${partido.awayTeamName} ` +
      `${eloVisitante.toFixed(1)} -> ${nuevoVisitante.toFixed(1)} (${partido.homeGoals}:${partido.awayGoals})`,
  );
  return { yaProcesado: false, eloLocal: nuevoLocal, eloVisitante: nuevoVisitante };
}

export async function getTeamElo(teamId: number): Promise<number> {
  const conn = await getDb();
  return leerElo(conn, teamId);
}

export interface HistoricoEquipo {
  id: string;
  nombre: string;
  elo_por_anio: Record<string, number | null>;
}

export interface HistoricoEquiposJson {
  equipos: HistoricoEquipo[];
}

/**
 * Importa un JSON histórico (generado por scripts/historico) y lo persiste
 * en la tabla elo_historico (equipo_id, anio, elo). Los ids de equipo se
 * derivan del hash del nombre (consistente con el resto de la app) para
 * poder cruzarlos con los equipos del ranking.
 * No toca elo_actual: el histórico es de solo lectura para la UI.
 */
export async function importarHistorialDesdeJSON(
  json: HistoricoEquiposJson | string | { anio?: number; equipos?: any[] },
  year?: number,
): Promise<{ equipos: number; registros: number }> {
  const data: any = typeof json === 'string' ? JSON.parse(json) : json;
  const anio = year ?? (typeof data?.anio === 'number' ? data.anio : null);
  const conn = await getDb();
  let equipos = 0;
  let registros = 0;
  for (const eq of data.equipos ?? []) {
    const teamId = Math.abs(hashCode(eq.nombre ?? eq.id ?? '')) || 1;
    await ensureEquipo(conn, teamId, eq.nombre ?? String(eq.id));
    const eloPorAnio: Record<string, number> = eq.elo_por_anio ?? {};
    // Soporte para JSON anual: un solo valor `elo` para `anio`
    if (anio != null && typeof eq.elo === 'number' && eloPorAnio[String(anio)] == null) {
      eloPorAnio[String(anio)] = eq.elo;
    }
    for (const [a, elo] of Object.entries(eloPorAnio)) {
      if (elo == null) continue;
      if (conn) {
        await conn.run(
          `INSERT OR REPLACE INTO elo_historico (equipo_id, anio, elo) VALUES (?, ?, ?)`,
          [teamId, Number(a), Number(elo)],
        );
      }
      registros++;
    }
    // Actualizar W/D/L, puntos, escudo y ELO si vienen
    if (conn && (eq.v != null || eq.e != null || eq.d != null)) {
      await conn.run(
        `UPDATE equipos SET victorias = ?, empates = ?, derrotas = ?, puntos = ?, played = ?, escudo = ? WHERE id = ?`,
        [
          Number(eq.v ?? 0),
          Number(eq.e ?? 0),
          Number(eq.d ?? 0),
          Number(eq.points ?? 0),
          Number(eq.played ?? 0),
          String(eq.escudo ?? ''),
          teamId,
        ],
      );
    }
    equipos++;
  }
    // Poblar elo_jugadores si vienen en el JSON
    if (conn && (data.jugadores_argentinos || data.jugadores)) {
      await conn.run('DELETE FROM elo_jugadores WHERE anio = ?', [anio ?? 0]);
    }
    for (const pj of data.jugadores_argentinos ?? data.jugadores ?? []) {
      const pid = pj?.id != null && !Number.isNaN(Number(pj.id))
        ? Number(pj.id)
        : (Math.abs(hashCode(pj.nombre ?? '')) || 1);
      const eloVal = typeof pj.elo === 'number' ? pj.elo : 0;
      const valorNum =
        typeof pj.valorEur === 'number'
          ? pj.valorEur
          : Number(String(pj.valor ?? 0).replace(/[^\d.-]/g, '') || 0);
      if (conn) {
        await conn.run(
          `INSERT OR REPLACE INTO elo_jugadores (jugador_id, nombre, posicion, club, club_id, valor, valor_texto, elo_actual, anio)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            pid,
            pj.nombre ?? '',
            pj.posicion ?? '',
            pj.club ?? '',
            String(pj.clubId ?? ''),
            valorNum,
            String(pj.valor ?? ''),
            eloVal,
            anio ?? 0,
          ],
        );
      }
    }

    return { equipos, registros };
}

/** ELO histórico de un equipo para un año dado (o null si no hay). */
export async function getEloHistorico(
  teamId: number,
  year: number,
): Promise<number | null> {
  const conn = await getDb();
  if (!conn) return null;
  const res = await conn.query(
    'SELECT elo FROM elo_historico WHERE equipo_id = ? AND anio = ?',
    [teamId, year],
  );
  const v = res.values?.[0]?.elo;
  return typeof v === 'number' ? v : null;
}

export const AVAILABLE_HISTORICAL_YEARS = [2025];

export async function importarHistorialAnual(
  anio: number,
): Promise<{ equipos: number; jugadores: number; ligas: number; registros: number } | null> {
  const result = { equipos: 0, jugadores: 0, ligas: 0, registros: 0 };

  // 1) JSON embebido (bundle) — no depende de la red ni de la ruta en `www/`.
  let data: any = HISTORICO_2025_EMBEDDED;
  let origen = 'bundle(src/public/historico/2025.json)';

  // 2) Si el JSON embebido no tiene equipos, se intenta la URL remota.
  if (!Array.isArray(data?.equipos) || data.equipos.length === 0) {
    const paths = [`/historico/${anio}.json`, `./historico/${anio}.json`];
    let remoto: any = null;
    let okPath = '';
    for (const p of paths) {
      try {
        const res = await fetch(p);
        if (!res.ok) {
          console.warn(`[EloFutbol] historial ${anio}: ${p} respondió ${res.status}`);
          continue;
        }
        remoto = await res.json();
        okPath = p;
        break;
      } catch (e) {
        console.warn(`[EloFutbol] fallo fetch historial ${anio} en ${p}`, e);
      }
    }
    if (!remoto) {
      console.error(`[EloFutbol] No se pudo cargar el JSON ${anio}: ni bundle ni fetch`);
      return null;
    }
    data = remoto;
    origen = okPath;
  }

  const anioReal = anio ?? (typeof data?.anio === 'number' ? data.anio : 2025);
  const conn = await getDb();
  const equiposList: any[] = Array.isArray(data.equipos) ? data.equipos : [];
  const jugadoresList: any[] =
    Array.isArray(data.jugadores_argentinos) && data.jugadores_argentinos.length > 0
      ? data.jugadores_argentinos
      : Array.isArray(data.jugadores)
        ? data.jugadores
        : [];

  for (const eq of equiposList) {
    if (!eq?.nombre) continue;
    const teamId = Math.abs(hashCode(eq.nombre)) || 1;
    await ensureEquipo(conn, teamId, eq.nombre);
    const eloPorAnio: Record<string, number> = eq.elo_por_anio ?? {};
    if (typeof eq.elo === 'number' && eloPorAnio[String(anioReal)] == null) {
      eloPorAnio[String(anioReal)] = eq.elo;
    }
    for (const [a, elo] of Object.entries(eloPorAnio)) {
      if (elo == null) continue;
      if (conn) {
        await conn.run(
          `INSERT OR REPLACE INTO elo_historico (equipo_id, anio, elo) VALUES (?, ?, ?)`,
          [teamId, Number(a), Number(elo)],
        );
      }
      result.registros++;
    }
    if (conn) {
      // Una sola actualización con todo lo que trae el JSON: V-E-D, puntos,
      // partidos, escudo y el ELO del año también a `elo_actual` (sin esto
      // la lista de Equipos mostraba ELO 0 para todos los clubes de 2025).
      await conn.run(
        `UPDATE equipos SET
           victorias = ?, empates = ?, derrotas = ?, puntos = ?, played = ?,
           escudo = COALESCE(NULLIF(?, ''), escudo),
           elo_actual = CASE WHEN ? = 1 THEN ? ELSE elo_actual END,
           nombre = COALESCE(NULLIF(?, ''), nombre)
         WHERE id = ?`,
        [
          Number(eq.v ?? 0),
          Number(eq.e ?? 0),
          Number(eq.d ?? 0),
          Number(eq.points ?? 0),
          Number(eq.played ?? 0),
          String(eq.escudo ?? ''),
          typeof eq.elo === 'number' ? 1 : 0,
          typeof eq.elo === 'number' ? Number(eq.elo) : 0,
          eq.nombre ?? '',
          teamId,
        ],
      );
    }
    result.equipos++;
  }

  // Jugadores: un solo INSERT OR REPLACE por (id, anio).
  // Limpiar registros previos del año para evitar duplicados al migrar PK (nombre hash -> id TM).
  if (conn) {
    await conn.run('DELETE FROM elo_jugadores WHERE anio = ?', [anioReal]);
  }
  for (const pj of jugadoresList) {
    if (!pj?.nombre) continue;
    const pid = pj?.id != null && !Number.isNaN(Number(pj.id))
      ? Number(pj.id)
      : (Math.abs(hashCode(pj.nombre)) || 1);
    const eloVal = typeof pj.elo === 'number' ? pj.elo : 0;
    const valorNum =
      typeof pj.valorEur === 'number'
        ? pj.valorEur
        : Number(String(pj.valor ?? 0).replace(/[^\d.-]/g, '') || 0);
    if (conn) {
      await conn.run(
        `INSERT OR REPLACE INTO elo_jugadores (jugador_id, nombre, posicion, club, club_id, valor, valor_texto, elo_actual, anio)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          pid,
          pj.nombre,
          pj.posicion ?? '',
          pj.club ?? '',
          String(pj.clubId ?? ''),
          valorNum,
          String(pj.valor ?? ''),
          eloVal,
          anioReal,
        ],
      );
    }
    result.jugadores++;
  }

  // Ligas/torneos del país (para el TreeView de Selecciones).
  const ligas = Array.isArray(data.ligas) ? data.ligas : [];
  result.ligas = ligas.length;
  console.log(`[EloFutbol] Historial ${anioReal} importado desde ${origen}: equipos=${result.equipos}, jugadores=${result.jugadores}, ligas=${result.ligas}, elo_registros=${result.registros}`);
  return result;
}

export async function getAllPlayerElos(year?: number): Promise<Record<string, number>> {
  const conn = await getDb();
  const out: Record<string, number> = {};
  if (conn) {
    const sql = year
      ? 'SELECT nombre, elo_actual FROM elo_jugadores WHERE anio = ?'
      : 'SELECT nombre, elo_actual FROM elo_jugadores';
    const res = await conn.query(sql, year ? [year] : []);
    for (const row of res.values ?? []) {
      out[String(row.nombre)] = Number(row.elo_actual ?? 0);
    }
  }
  return out;
}
function hashCode(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = (h << 5) - h + s.charCodeAt(i);
    h |= 0;
  }
  return h;
}

/** Todos los ELO de equipos conocidos: { teamId: elo }. */
export async function getAllTeamElos(): Promise<Record<number, number>> {
  const conn = await getDb();
  if (conn) {
    const res = await conn.query('SELECT id, elo_actual FROM equipos');
    const out: Record<number, number> = {};
    for (const row of res.values ?? []) {
      out[Number(row.id)] = Number(row.elo_actual);
    }
    return out;
  }
  const out: Record<number, number> = {};
  memoriaEquipos.forEach((v, id) => {
    out[id] = v.elo;
  });
  return out;
}

export interface TeamSummary {
  id: number;
  nombre: string;
  elo: number;
  victorias: number;
  empates: number;
  derrotas: number;
  /** URL del escudo ("" si no se conoce). */
  escudo: string;
  /** Puntos del torneo (3*V + E) según el JSON histórico. */
  puntos: number;
  /** Partidos jugados según el JSON histórico. */
  played: number;
}

function equipoDesdeFila(row: any, eloOverride?: number): TeamSummary {
  return {
    id: Number(row.id ?? row.equipo_id ?? 0),
    nombre: String(row.nombre ?? ''),
    elo: Number(eloOverride ?? row.elo_actual ?? row.elo ?? 0),
    victorias: Number(row.victorias ?? row.v ?? 0),
    empates: Number(row.empates ?? row.e ?? 0),
    derrotas: Number(row.derrotas ?? row.d ?? 0),
    escudo: String(row.escudo ?? ''),
    puntos: Number(row.puntos ?? row.points ?? 0),
    played: Number(row.played ?? 0),
  };
}

/** Equipos del JSON embebido: SOLO fallback si SQLite está vacío/no disponible. */
function equiposDesdeEmbedded(): TeamSummary[] {
  const list: any[] = (HISTORICO_2025_EMBEDDED.equipos as any[]) ?? [];
  return list
    .filter((eq) => eq?.nombre)
    .map((eq) =>
      equipoDesdeFila({
        id: Number(eq.id) || Math.abs(hashCode(eq.nombre)) || 1,
        nombre: eq.nombre,
        elo: eq.elo ?? 0,
        v: eq.v ?? 0,
        e: eq.e ?? 0,
        d: eq.d ?? 0,
        escudo: eq.escudo ?? '',
        points: eq.points ?? 0,
        played: eq.played ?? 0,
      }),
    )
    .sort((a, b) => b.elo - a.elo);
}

/**
 * Equipos del año desde `elo_historico` (ELO al cierre del año) cruzado con
 * `equipos` (escudo, V-E-D, puntos). Ordenados por ELO descendente.
 * Fallback al JSON embebido si la tabla está vacía o no hay SQLite.
 */
export async function getHistoricoEquipos(year: number): Promise<TeamSummary[]> {
  const conn = await getDb();
  if (!conn) {
    return year === 2025 ? equiposDesdeEmbedded() : [];
  }
  const res = await conn.query(
    `SELECT e.id AS id, e.nombre AS nombre, e.escudo AS escudo,
            e.victorias AS victorias, e.empates AS empates, e.derrotas AS derrotas,
            e.puntos AS puntos, e.played AS played, h.elo AS elo
       FROM elo_historico h
       JOIN equipos e ON e.id = h.equipo_id
      WHERE h.anio = ?
      ORDER BY h.elo DESC, e.nombre ASC`,
    [year],
  );
  const rows = (res.values ?? []).map((row) => equipoDesdeFila(row));
  if (rows.length === 0 && year === 2025) {
    console.warn('[EloFutbol] elo_historico vacío para 2025: fallback al JSON embebido');
    return equiposDesdeEmbedded();
  }
  return rows;
}

export async function getAllTeams(): Promise<TeamSummary[]> {
  const conn = await getDb();
  if (conn) {
    const res = await conn.query('SELECT * FROM equipos');
    return (res.values ?? []).map((row) => equipoDesdeFila(row));
  }
  return [...memoriaEquipos.entries()].map(([id, v]) => ({
    id,
    nombre: v.nombre,
    elo: v.elo,
    victorias: 0,
    empates: 0,
    derrotas: 0,
    escudo: '',
    puntos: 0,
    played: 0,
  }));
}

// ---------------------------------------------------------------------
// ELO del jugador = ELO de su equipo + bonus por eventos
// ---------------------------------------------------------------------

/** Modulación individual (no toca la matemática del ELO de equipo). */
export const BONUS_EVENTOS = {
  yellow_card: -4,
  red_card: -12,
  missed_penalty: -10,
  substitution_in: 2,
  substitution_out: 1,
} as const;

export function calcularBonusJugador(events: MatchEvent[], playerId: string): number {
  let bonus = 0;
  for (const ev of events) {
    switch (ev.type) {
      case 'yellow_card':
        bonus += BONUS_EVENTOS.yellow_card;
        break;
      case 'red_card':
        bonus += BONUS_EVENTOS.red_card;
        break;
      case 'missed_penalty':
        bonus += BONUS_EVENTOS.missed_penalty;
        break;
      case 'substitution':
        if (playerId && ev.playerInId === playerId) bonus += BONUS_EVENTOS.substitution_in;
        else if (playerId && ev.playerOutId === playerId) bonus += BONUS_EVENTOS.substitution_out;
        break;
      default:
        break;
    }
  }
  // Tope de modulación para que una mala racha no destruya el ELO de equipo.
  return Math.max(-30, Math.min(15, bonus));
}

export function calcularEloJugador(
  teamElo: number,
  events: MatchEvent[],
  playerId: string,
): number {
  return Math.round(teamElo + calcularBonusJugador(events, playerId));
}

export interface StoredPlayerElo {
  elo: number;
  teamId: number;
  teamElo: number;
  bonus: number;
  updatedAt: number;
}

export async function getStoredPlayerElos(): Promise<Record<string, StoredPlayerElo>> {
  try {
    const { value } = await Preferences.get({ key: PLAYER_ELOS_KEY });
    if (!value) return {};
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, StoredPlayerElo>) : {};
  } catch {
    return {};
  }
}

export async function guardarEloJugador(
  playerId: string,
  data: StoredPlayerElo,
): Promise<void> {
  const map = await getStoredPlayerElos();
  map[playerId] = data;
  await Preferences.set({ key: PLAYER_ELOS_KEY, value: JSON.stringify(map) });
}

// ---------------------------------------------------------------------
// Historial de ELO por equipo (replay cronológico del historial)
// ---------------------------------------------------------------------

export interface TeamEloPoint {
  fecha: string;
  elo: number;
  matchId: number;
}

/**
 * Trayectoria del ELO de un equipo: reproduce TODOS los partidos del
 * historial en orden de fecha aplicando la misma fórmula, y registra el
 * ELO del equipo después de cada partido en el que participó. Es la base
 * de la gráfica de detalle y del "ELO al cierre de año". En web (sin
 * SQLite) devuelve [] porque la memoria no guarda detalle de partidos.
 */
export async function getTeamEloHistory(teamId: number): Promise<TeamEloPoint[]> {
  const conn = await getDb();
  if (!conn) return [];
  const res = await conn.query(
    `SELECT id_partido, id_equipo_local, id_equipo_visitante, goles_local, goles_visitante, fecha
       FROM historial_partidos
      ORDER BY fecha ASC, id_partido ASC`,
  );
  const elos = new Map<number, number>();
  const points: TeamEloPoint[] = [];
  for (const row of res.values ?? []) {
    const home = Number(row.id_equipo_local);
    const away = Number(row.id_equipo_visitante);
    const eloHome = elos.get(home) ?? ELO_INICIAL;
    const eloAway = elos.get(away) ?? ELO_INICIAL;
    const gf = Number(row.goles_local);
    const gc = Number(row.goles_visitante);
    const resultadoHome = gf > gc ? 1 : gf === gc ? 0.5 : 0;
    const nuevoHome = calcularNuevoElo(eloHome, eloAway, resultadoHome);
    const nuevoAway = calcularNuevoElo(eloAway, eloHome, 1 - resultadoHome);
    elos.set(home, nuevoHome);
    elos.set(away, nuevoAway);
    if (home === teamId) {
      points.push({ fecha: String(row.fecha ?? ''), elo: nuevoHome, matchId: Number(row.id_partido) });
    } else if (away === teamId) {
      points.push({ fecha: String(row.fecha ?? ''), elo: nuevoAway, matchId: Number(row.id_partido) });
    }
  }
  return points;
}

/**
 * ELO del equipo al cierre de un año: último punto del historial con
 * fecha <= año-12-31. Sin partidos hasta ese año -> 1500 (base).
 * Sin historial en absoluto -> fallback (ELO actual conocido).
 */
export function eloAlCierreDeAnio(
  points: TeamEloPoint[],
  year: string,
  fallback: number,
): number {
  if (points.length === 0) return fallback;
  const upto = points.filter((p) => p.fecha && p.fecha <= `${year}-12-31`);
  return upto.length > 0 ? upto[upto.length - 1].elo : ELO_INICIAL;
}
