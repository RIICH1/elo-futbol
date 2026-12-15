/**
 * Curva de ELO de jugador: Peak ELO + ELO dinámico con decaimiento por edad
 * e inactividad (docs/sistema-elo.md §9).
 *
 * Módulo puro y determinista: recibe la serie anual BASE de un jugador
 * (ELO al cierre de cada año, SIN curva de edad, ver
 * `getCurvaEloJugador` en elo.service.ts para cómo se deriva hoy) y devuelve
 * la serie dinámica ya decaída, el pico histórico y el estado de retiro.
 *
 * Decisiones cerradas (ver §9 del documento):
 * - Escala única del sistema: base 0, clamp [-5000, +5000]. No hay piso 1000.
 * - El decaimiento es hacia la media 0 (`elo *= 1 - tasa`): un ELO positivo
 *   baja; uno negativo sube hacia 0. Asintóticamente tiende a 0.
 * - La curva de edad aplica SOLO a jugadores. Los equipos/selecciones no
 *   envejecen y su cálculo no se toca (§5/§7 del documento).
 * - Retiro = 2 años seguidos sin partidos dentro de la ventana observada:
 *   el ELO dinámico se congela en el último año activo (sin seguir decayendo)
 *   y el Peak ELO se conserva. Si un jugador sigue activo a los 50, la curva
 *   de edad le sigue aplicando mientras tenga partidos.
 */

/** Piso del clamp de ELO de jugador (misma escala que selecciones/equipos). */
export const ELO_JUGADOR_MIN = -5000;
/** Techo del clamp de ELO de jugador. */
export const ELO_JUGADOR_MAX = 5000;
/** Hasta esta edad (inclusive) no hay penalización por edad. */
export const EDAD_SIN_DECAIMIENTO = 31;
/** Decaimiento anual en un año sin partidos oficiales (antes del retiro). */
export const TASA_INACTIVIDAD_ANUAL = 0.1;
/** Años seguidos sin jugar, dentro de la ventana observada, para declarar retiro. */
export const ANIOS_SIN_JUGAR_PARA_RETIRO = 2;
/** Años con partidos mínimos para publicar pico/curva; menos = datos insuficientes. */
export const MIN_ANIOS_CON_DATOS = 2;

/** Tasa anual de decaimiento por edad (0.015 = 1,5 %; 0.08 = 8 %). */
export function tasaDecaimientoPorEdad(edad: number | null): number {
  if (edad == null || edad <= EDAD_SIN_DECAIMIENTO) return 0;
  if (edad <= 35) return 0.015;
  if (edad <= 39) return 0.03;
  return 0.08;
}

/**
 * Año de nacimiento aproximado desde la edad actual (±1 según si ya cumplió
 * en el año de referencia). Solo se usa cuando la fuente trae edad (ranking
 * en vivo de clubes); sin edad, la edad del pico queda desconocida (null).
 */
export function anioNacimientoDesdeEdad(
  edad: number | null,
  anioReferencia: number,
): number | null {
  if (edad == null || !Number.isFinite(edad) || edad < 0 || edad > 90) return null;
  return anioReferencia - Math.trunc(edad);
}

/** Fila de la serie BASE anual de un jugador (sin curva de edad). */
export interface EloJugadorAnioBase {
  anio: number;
  /** ELO al cierre del año, antes de aplicar la curva de edad. */
  elo: number;
  /** Partidos oficiales del jugador ese año (0 = inactivo ese año). */
  pj: number;
}

/** Fila de la serie DINÁMICA anual (con curva de edad/inactividad aplicada). */
export interface EloJugadorAnioDinamico {
  anio: number;
  elo: number;
  pj: number;
  /** Edad al cierre del año; null si no se conoce el año de nacimiento. */
  edad: number | null;
  /** Tasa efectivamente aplicada ese año (0 si congelado por retiro). */
  tasaAplicada: number;
  /** true desde el año siguiente al último activo cuando está retirado. */
  congelado: boolean;
}

/** Resultado completo de la curva de un jugador. */
export interface CurvaEloJugador {
  /** Serie anual dinámica (para la gráfica), del primer año activo al cierre. */
  eloPorAnio: EloJugadorAnioDinamico[];
  /** Máximo histórico de la serie dinámica (nunca baja). */
  eloPico: number;
  anioPico: number;
  /** Edad en el año del pico; null sin año de nacimiento. */
  edadPico: number | null;
  /** ELO dinámico vigente (congelado si está retirado). */
  eloActual: number;
  retirado: boolean;
  /** Año en que quedó congelado (= último año activo); null si no retirado. */
  anioCongelado: number | null;
  ultimoAnioActivo: number;
  anioNacimiento: number | null;
  /** Edad al último año activo; null sin año de nacimiento. */
  edadUltimoAnioActivo: number | null;
}

function clampElo(elo: number): number {
  return Math.max(ELO_JUGADOR_MIN, Math.min(ELO_JUGADOR_MAX, elo));
}

function redondear1(n: number): number {
  return Math.round(n * 10) / 10;
}

function edadEnAnio(anio: number, anioNacimiento: number | null): number | null {
  if (anioNacimiento == null) return null;
  const edad = anio - anioNacimiento;
  return edad >= 0 && edad <= 90 ? edad : null;
}

/**
 * Calcula Peak ELO + ELO dinámico con curva de edad e inactividad.
 *
 * Entradas:
 * - `serieBase`: cierres anuales sin curva (pueden faltar años: se expansiona
 *   el calendario entre el primer y el último año activo).
 * - `anioNacimiento`: null = edad desconocida (sin decaimiento por edad; la
 *   inactividad y el retiro sí se aplican).
 * - `anioCierreSerie`: último año de la ventana observada de esa fuente
 *   (ej. 2025 en la muestra de selecciones). Sirve para detectar retiro:
 *   sin este dato, el cierre es el último año con partidos del jugador.
 *
 * Devuelve null si hay menos de MIN_ANIOS_CON_DATOS años con partidos
 * (datos insuficientes para pico/curva).
 *
 * Mecánica anual (determinista): el movimiento de la serie base de cada año
 * (`base[anio] - base[anio-1]`) se suma al ELO dinámico del año anterior y
 * después se aplica UNA vez el decaimiento de ese año:
 * `tasa = max(tasaPorEdad, inactividad ? 10 % : 0)`, `elo *= 1 - tasa`,
 * con clamp [-5000, +5000]. Si el jugador está retirado (≥2 años sin jugar
 * hasta el cierre), los años posteriores al último activo quedan congelados
 * en ese valor (tasa 0).
 */
export function calcularCurvaEloJugador(args: {
  serieBase: EloJugadorAnioBase[];
  anioNacimiento?: number | null;
  anioCierreSerie?: number | null;
}): CurvaEloJugador | null {
  const anioNacimiento = args.anioNacimiento ?? null;

  const porAnio = new Map<number, EloJugadorAnioBase>();
  for (const fila of args.serieBase ?? []) {
    if (!fila || !Number.isFinite(fila.anio) || !Number.isFinite(fila.elo)) continue;
    porAnio.set(Math.trunc(fila.anio), {
      anio: Math.trunc(fila.anio),
      elo: fila.elo,
      pj: Math.max(0, Math.trunc(fila.pj ?? 0)),
    });
  }
  const activos = [...porAnio.values()]
    .filter((f) => f.pj > 0)
    .sort((a, b) => a.anio - b.anio);
  if (activos.length < MIN_ANIOS_CON_DATOS) return null;

  const primerAnioActivo = activos[0].anio;
  const ultimoAnioActivo = activos[activos.length - 1].anio;
  const cierreDeseado = args.anioCierreSerie != null ? Math.trunc(args.anioCierreSerie) : ultimoAnioActivo;
  const cierre = Math.max(cierreDeseado, ultimoAnioActivo);
  const retirado = cierre - ultimoAnioActivo >= ANIOS_SIN_JUGAR_PARA_RETIRO;

  const dinamico: EloJugadorAnioDinamico[] = [];
  let eloDinamico = 0;
  let basePrevia: number | null = null;
  let eloCongelado: number | null = null;

  for (let anio = primerAnioActivo; anio <= cierre; anio++) {
    const base = porAnio.get(anio) ?? null;
    const pj = base?.pj ?? 0;
    const edad = edadEnAnio(anio, anioNacimiento);

    if (retirado && anio > ultimoAnioActivo) {
      if (eloCongelado == null) eloCongelado = eloDinamico;
      dinamico.push({ anio, elo: eloCongelado, pj: 0, edad, tasaAplicada: 0, congelado: true });
      if (base) basePrevia = base.elo;
      continue;
    }

    let eloPre: number;
    if (basePrevia == null) {
      // Primer año activo: la base es absoluta (arranca la serie ahí).
      eloPre = base?.elo ?? 0;
    } else {
      eloPre = eloDinamico + (base ? base.elo - basePrevia : 0);
    }
    if (base) basePrevia = base.elo;

    const tasaEdad = tasaDecaimientoPorEdad(edad);
    const tasaInactividad = pj === 0 ? TASA_INACTIVIDAD_ANUAL : 0;
    const tasa = Math.max(tasaEdad, tasaInactividad);
    eloDinamico = redondear1(clampElo(eloPre * (1 - tasa)));
    dinamico.push({ anio, elo: eloDinamico, pj, edad, tasaAplicada: tasa, congelado: false });
  }

  let pico = dinamico[0];
  for (const punto of dinamico) {
    if (punto.elo > pico.elo) pico = punto;
  }

  return {
    eloPorAnio: dinamico,
    eloPico: pico.elo,
    anioPico: pico.anio,
    edadPico: pico.edad,
    eloActual: dinamico[dinamico.length - 1].elo,
    retirado,
    anioCongelado: retirado ? ultimoAnioActivo : null,
    ultimoAnioActivo,
    anioNacimiento,
    edadUltimoAnioActivo: edadEnAnio(ultimoAnioActivo, anioNacimiento),
  };
}
