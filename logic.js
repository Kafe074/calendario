// Lógica pura de la junta (sin dependencias, se puede probar con Node).

export const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
export const sum = (arr, f = (x) => x) => r2(arr.reduce((a, x) => a + Number(f(x) || 0), 0));

// ---------- Fechas (siempre como texto 'YYYY-MM-DD', sin zonas horarias) ----------
const pad = (n) => String(n).padStart(2, '0');
export const ymd = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
export function hoy() {
  const d = new Date();
  return ymd(d.getFullYear(), d.getMonth() + 1, d.getDate());
}
export function parse(s) {
  const [y, m, d] = s.split('-').map(Number);
  return { y, m, d };
}
/** Primer domingo de un mes (m: 1-12). */
export function primerDomingo(y, m) {
  const dow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(); // 0 = domingo
  return ymd(y, m, 1 + ((7 - dow) % 7));
}
/** Suma meses a (y, m). */
export function addMes(y, m, k) {
  const t = y * 12 + (m - 1) + k;
  return { y: Math.floor(t / 12), m: (t % 12) + 1 };
}
/** Primer domingo del mes siguiente estrictamente posterior a la fecha dada. */
export function siguientePrimerDomingo(fecha) {
  const { y, m } = parse(fecha);
  let f = primerDomingo(y, m);
  if (f > fecha) return f;
  const n = addMes(y, m, 1);
  return primerDomingo(n.y, n.m);
}
/** Calendario de reuniones: la fecha de inicio + los primeros domingos de los siguientes meses. */
export function calendarioReuniones(fechaInicio, cantidad = 12) {
  const out = [fechaInicio];
  let f = fechaInicio;
  while (out.length < cantidad) {
    f = siguientePrimerDomingo(f);
    out.push(f);
  }
  return out;
}
/** Fecha estimada de cierre: primer domingo 12 meses después del inicio. */
export function fechaCierreEstimada(fechaInicio) {
  const { y, m } = parse(fechaInicio);
  const n = addMes(y, m, 12);
  return primerDomingo(n.y, n.m);
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic'];
const MESES_L = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'setiembre', 'octubre', 'noviembre', 'diciembre'];
export function fFecha(s, largo = false) {
  if (!s) return '';
  const { y, m, d } = parse(s);
  return largo ? `${d} de ${MESES_L[m - 1]} ${y}` : `${d} ${MESES[m - 1]} ${y}`;
}
export function fMes(s) {
  const { y, m } = parse(s);
  return `${MESES_L[m - 1][0].toUpperCase()}${MESES_L[m - 1].slice(1)} ${y}`;
}

// ---------- Préstamos ----------
/**
 * Cuotas fijas. El interés total es el % sobre el monto (5% por defecto), repartido en las cuotas.
 * Ej: S/200 en 2 meses al 5% => 2 cuotas de S/100 capital + S/5 interés = S/105.
 * Las cuotas vencen el primer domingo de cada mes siguiente al préstamo.
 */
export function generarCuotas(monto, meses, interesPct, fecha) {
  monto = Number(monto); meses = Number(meses); interesPct = Number(interesPct);
  const base = r2(monto / meses);
  const interesTotal = r2(monto * interesPct / 100);
  const intBase = r2(interesTotal / meses);
  const cuotas = [];
  let f = fecha;
  for (let i = 1; i <= meses; i++) {
    f = siguientePrimerDomingo(f);
    const ultimo = i === meses;
    const capital = ultimo ? r2(monto - base * (meses - 1)) : base;
    const interes = ultimo ? r2(interesTotal - intBase * (meses - 1)) : intBase;
    cuotas.push({ numero: i, vence: f, capital, interes });
  }
  return cuotas;
}

// ---------- Resúmenes ----------
/**
 * data = { periodo, socios, reuniones, aportes, multas, prestamos, cuotas, movimientos }
 */
export function resumen(data) {
  const { periodo, aportes, multas, prestamos, cuotas, movimientos } = data;
  const pagadas = cuotas.filter((c) => c.pagada);
  const pendientes = cuotas.filter((c) => !c.pagada);
  const r = {
    saldoInicial: r2(periodo?.saldo_inicial || 0),
    aportes: sum(aportes, (a) => a.monto),
    multasCobradas: sum(multas.filter((m) => m.pagada), (m) => m.monto),
    multasPendientes: sum(multas.filter((m) => !m.pagada), (m) => m.monto),
    prestado: sum(prestamos, (p) => p.monto),
    capitalDevuelto: sum(pagadas, (c) => c.capital),
    interesCobrado: sum(pagadas, (c) => c.interes),
    capitalPendiente: sum(pendientes, (c) => c.capital),
    interesPendiente: sum(pendientes, (c) => c.interes),
    ingresos: sum(movimientos.filter((m) => m.tipo === 'ingreso'), (m) => m.monto),
    egresos: sum(movimientos.filter((m) => m.tipo === 'egreso'), (m) => m.monto),
  };
  r.caja = r2(r.saldoInicial + r.aportes + r.multasCobradas + r.capitalDevuelto + r.interesCobrado + r.ingresos - r.prestado - r.egresos);
  r.fondoTotal = r2(r.caja + r.capitalPendiente); // lo que existe: en caja + prestado por cobrar
  r.ganancias = r2(r.interesCobrado + r.multasCobradas);
  return r;
}

export function cuotasDePrestamo(cuotas, prestamoId) {
  return cuotas.filter((c) => c.prestamo_id === prestamoId).sort((a, b) => a.numero - b.numero);
}

export function estadoPrestamo(cuotas, prestamoId, alDia = hoy()) {
  const cs = cuotasDePrestamo(cuotas, prestamoId);
  const pend = cs.filter((c) => !c.pagada);
  const vencidas = pend.filter((c) => c.vence < alDia);
  return {
    cuotas: cs,
    pagadas: cs.length - pend.length,
    total: cs.length,
    saldoCapital: sum(pend, (c) => c.capital),
    saldoTotal: sum(pend, (c) => r2(Number(c.capital) + Number(c.interes))),
    vencidas: vencidas.length,
    terminado: pend.length === 0,
    proxima: pend[0] || null,
  };
}

/** Capital que un socio aún debe de todos sus préstamos. */
export function deudaCapitalSocio(data, socioId) {
  const ids = new Set(data.prestamos.filter((p) => p.socio_id === socioId).map((p) => p.id));
  return sum(data.cuotas.filter((c) => ids.has(c.prestamo_id) && !c.pagada), (c) => c.capital);
}

/** Cuánto más puede pedir prestado un socio (tope por cupo, limitado también por la caja). */
export function disponiblePrestamo(data, socio, caja) {
  const tope = r2(Number(data.periodo.tope_cupo) * socio.cupos);
  const deuda = deudaCapitalSocio(data, socio.id);
  const porTope = Math.max(0, r2(tope - deuda));
  return { tope, deuda, porTope, maximo: Math.max(0, Math.min(porTope, r2(caja))) };
}

/** Estado de un socio: aportes realizados y faltantes hasta una fecha. */
export function estadoSocio(data, socio, alDia = hoy()) {
  const aporteMes = r2(Number(data.periodo.aporte_cupo) * socio.cupos);
  const reunionesPasadas = data.reuniones.filter((r) => r.fecha <= alDia);
  const pagados = new Set(data.aportes.filter((a) => a.socio_id === socio.id).map((a) => a.reunion_id));
  const faltantes = reunionesPasadas.filter((r) => !pagados.has(r.id));
  const multasPend = data.multas.filter((m) => m.socio_id === socio.id && !m.pagada);
  return {
    aporteMes,
    totalAportado: sum(data.aportes.filter((a) => a.socio_id === socio.id), (a) => a.monto),
    aportesFaltantes: faltantes,
    deudaAportes: r2(faltantes.length * aporteMes),
    multasPendientes: multasPend,
    deudaMultas: sum(multasPend, (m) => m.monto),
    deudaPrestamos: deudaCapitalSocio(data, socio.id),
  };
}

/**
 * Reparto de fin de año: lo que hay en caja se divide en partes iguales por cupo.
 * A quienes eligieron abarrotes se les entrega (abarrotes_cupo x cupos) en víveres y el resto en efectivo.
 * Ej: le toca S/1000 y los víveres valen S/500 -> S/500 en víveres + S/500 en efectivo.
 */
export function calcularReparto(data, caja) {
  const socios = data.socios.filter((s) => s.activo);
  const totalCupos = socios.reduce((a, s) => a + Number(s.cupos), 0);
  const porCupo = totalCupos ? Math.floor((caja / totalCupos) * 100) / 100 : 0;
  const abCupo = r2(data.periodo.abarrotes_cupo || 0);
  const filas = socios.map((s) => {
    const total = r2(porCupo * s.cupos);
    const viveres = s.abarrotes ? Math.min(total, r2(abCupo * s.cupos)) : 0;
    return { socio: s, total, viveres: r2(viveres), efectivo: r2(total - viveres) };
  });
  const repartido = sum(filas, (f) => f.total);
  return {
    totalCupos,
    porCupo,
    filas,
    totalViveres: sum(filas, (f) => f.viveres),
    totalEfectivo: sum(filas, (f) => f.efectivo),
    sobrante: r2(caja - repartido), // céntimos que no se pueden dividir
  };
}
