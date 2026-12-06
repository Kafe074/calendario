import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import * as L from './logic.js';

const { r2, sum, hoy, fFecha, fMes } = L;

// ======================= Utilidades UI =======================
const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => 'S/ ' + Number(n || 0).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ini = (n) => esc(String(n || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase());

let toastT;
function toast(msg, err = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = err ? 'err' : '';
  t.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => (t.hidden = true), err ? 4500 : 2200);
}
function openSheet(html) {
  $('#sheet').innerHTML = '<div class="grab"></div><button class="sheet-x" data-act="cerrar" aria-label="Cerrar">✕</button>' + html;
  $('#sheet').hidden = false;
  $('#sheet-bg').hidden = false;
  $('#sheet').scrollTop = 0;
}
function closeSheet() {
  $('#sheet').hidden = true;
  $('#sheet-bg').hidden = true;
  $('#sheet').innerHTML = '';
}
$('#sheet-bg').addEventListener('click', closeSheet);

function formData(form) {
  const o = {};
  new FormData(form).forEach((v, k) => (o[k] = typeof v === 'string' ? v.trim() : v));
  form.querySelectorAll('input[type=checkbox]').forEach((c) => (o[c.name] = c.checked));
  return o;
}

// ======================= Conexión Supabase =======================
function getCfg() {
  const w = window.JUNTA_CONFIG || {};
  if (w.supabaseUrl && w.supabaseAnonKey) return { url: w.supabaseUrl, key: w.supabaseAnonKey, fixed: true };
  try { return JSON.parse(localStorage.getItem('junta_cfg')) || null; } catch { return null; }
}
let sb = null;

async function q(promise) {
  const { data, error } = await promise;
  if (error) {
    console.error(error);
    throw new Error(error.message || 'Error de base de datos');
  }
  return data;
}
async function run(fn, okMsg) {
  try {
    const res = await fn();
    if (okMsg && res !== false) toast(okMsg);
  } catch (e) {
    toast(e.message, true);
  }
}

// ======================= Estado =======================
const S = {
  tab: 'inicio',
  periodos: [],
  periodo: null,
  socios: [], reuniones: [], aportes: [], multas: [], prestamos: [], cuotas: [], movimientos: [],
  reunionSel: null,
  prestFiltro: 'activos',
};
const data = () => S;

async function loadPeriodos() {
  S.periodos = await q(sb.from('periodos').select('*').order('fecha_inicio', { ascending: false }));
  const saved = Number(localStorage.getItem('junta_periodo'));
  S.periodo = S.periodos.find((p) => p.id === saved) || S.periodos.find((p) => !p.cerrado) || S.periodos[0] || null;
}

async function loadAll() {
  if (!S.periodo) return;
  const pid = S.periodo.id;
  const [socios, reuniones, multas, prestamos, movimientos] = await Promise.all([
    q(sb.from('socios').select('*').eq('periodo_id', pid).order('nombre')),
    q(sb.from('reuniones').select('*').eq('periodo_id', pid).order('fecha')),
    q(sb.from('multas').select('*').eq('periodo_id', pid).order('created_at')),
    q(sb.from('prestamos').select('*').eq('periodo_id', pid).order('fecha', { ascending: false })),
    q(sb.from('movimientos').select('*').eq('periodo_id', pid).order('fecha', { ascending: false })),
  ]);
  const rIds = reuniones.map((r) => r.id);
  const pIds = prestamos.map((p) => p.id);
  const [aportes, cuotas] = await Promise.all([
    rIds.length ? q(sb.from('aportes').select('*').in('reunion_id', rIds)) : [],
    pIds.length ? q(sb.from('cuotas').select('*').in('prestamo_id', pIds).order('numero')) : [],
  ]);
  Object.assign(S, { socios, reuniones, aportes, multas, prestamos, cuotas, movimientos });
  S.periodo = S.periodos.find((p) => p.id === pid) || S.periodo;
}

async function refresh() {
  await loadAll();
  render();
}

const socioById = (id) => S.socios.find((s) => s.id === id);
const sociosActivos = () => S.socios.filter((s) => s.activo);
const totalCupos = () => sociosActivos().reduce((a, s) => a + s.cupos, 0);
const readOnly = () => S.periodo?.cerrado;

// ======================= Arranque =======================
async function boot() {
  const cfg = getCfg();
  if (!cfg) return renderConfig();
  try {
    sb = createClient(cfg.url, cfg.key, { auth: { persistSession: true, autoRefreshToken: true } });
  } catch (e) {
    return renderConfig('Datos de conexión inválidos: ' + e.message);
  }
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return renderLogin();
  await start();
}

async function start() {
  try {
    await loadPeriodos();
    if (!S.periodo) return renderNuevoPeriodo(true);
    await loadAll();
    $('#tabs').hidden = false;
    render();
  } catch (e) {
    app.innerHTML = `<div class="card"><div class="alert bad">${esc(e.message)}</div>
      <p>Si es la primera vez, verifica que ejecutaste el archivo <b>supabase/schema.sql</b> en tu proyecto de Supabase.</p>
      <button class="btn block" onclick="location.reload()">Reintentar</button>
      <button class="btn ghost block mt" id="reset-cfg">Cambiar datos de conexión</button></div>`;
    $('#reset-cfg')?.addEventListener('click', () => { localStorage.removeItem('junta_cfg'); location.reload(); });
  }
}

function setHeader(title, sub = '') {
  $('#tb-title').textContent = title;
  $('#tb-sub').textContent = sub;
}

function renderConfig(err = '') {
  setHeader('Junta', 'Configuración inicial');
  app.innerHTML = `<div class="login">
    <img src="icon.svg" class="logo" alt="">
    <div class="card">
      <h3>Conectar con la base de datos</h3>
      <p class="mut" style="font-size:14px;margin-top:0">Pega los datos de tu proyecto Supabase (Project Settings → API). Solo se pide una vez.</p>
      ${err ? `<div class="alert bad">${esc(err)}</div>` : ''}
      <form id="f-cfg">
        <label class="f">Project URL<input name="url" placeholder="https://xxxx.supabase.co" required inputmode="url" autocapitalize="off"></label>
        <label class="f">anon public key<textarea name="key" rows="3" required autocapitalize="off"></textarea></label>
        <button class="btn block">Guardar y continuar</button>
      </form>
    </div></div>`;
  $('#f-cfg').addEventListener('submit', (e) => {
    e.preventDefault();
    const d = formData(e.target);
    localStorage.setItem('junta_cfg', JSON.stringify({ url: d.url.replace(/\/+$/, ''), key: d.key }));
    location.reload();
  });
}

function renderLogin(msg = '') {
  setHeader('Junta', 'Iniciar sesión');
  $('#tabs').hidden = true;
  app.innerHTML = `<div class="login">
    <img src="icon.svg" class="logo" alt="">
    <div class="card">
      <h3>Ingresar</h3>
      ${msg ? `<div class="alert info">${esc(msg)}</div>` : ''}
      <form id="f-login">
        <label class="f">Correo<input name="email" type="email" required autocomplete="username" autocapitalize="off"></label>
        <label class="f">Contraseña<input name="password" type="password" required autocomplete="current-password" minlength="6"></label>
        <button class="btn block">Entrar</button>
      </form>
      <button class="btn ghost block mt" id="b-signup">Crear cuenta (solo la primera vez)</button>
    </div>
    ${getCfg()?.fixed ? '' : '<p class="center"><a href="#" id="reset-cfg" class="mut" style="font-size:13px">Cambiar datos de conexión</a></p>'}
  </div>`;
  const f = $('#f-login');
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = formData(f);
    const { error } = await sb.auth.signInWithPassword({ email: d.email, password: d.password });
    if (error) return toast(error.message === 'Invalid login credentials' ? 'Correo o contraseña incorrectos' : error.message, true);
    start();
  });
  $('#b-signup').addEventListener('click', async () => {
    const d = formData(f);
    if (!d.email || (d.password || '').length < 6) return toast('Escribe correo y contraseña (mínimo 6 caracteres)', true);
    const { data: res, error } = await sb.auth.signUp({ email: d.email, password: d.password });
    if (error) return toast(error.message, true);
    if (res.session) start();
    else renderLogin('Cuenta creada. Revisa tu correo para confirmarla y luego ingresa.');
  });
  $('#reset-cfg')?.addEventListener('click', (e) => { e.preventDefault(); localStorage.removeItem('junta_cfg'); location.reload(); });
}

// ======================= Navegación =======================
$('#tabs').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-tab]');
  if (!b) return;
  S.tab = b.dataset.tab;
  window.scrollTo(0, 0);
  render();
});

function render() {
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === S.tab));
  const sub = S.periodo ? `${S.periodo.nombre}${S.periodo.cerrado ? ' · CERRADO' : ''}` : '';
  const views = { inicio: vInicio, reunion: vReunion, prestamos: vPrestamos, socios: vSocios, mas: vMas };
  const titles = { inicio: 'Junta', reunion: 'Reunión', prestamos: 'Préstamos', socios: 'Socios', mas: 'Más opciones' };
  setHeader(titles[S.tab], sub);
  app.innerHTML = (readOnly() ? '<div class="alert warn">Este periodo está cerrado (solo lectura). Cambia de periodo en <b>Más</b>.</div>' : '') + views[S.tab]();
}

// Delegación de eventos: data-act="nombre" data-id="..."
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const fn = ACT[el.dataset.act];
  if (fn) {
    e.preventDefault();
    fn(el.dataset, el);
  }
});

// ======================= Vista: Inicio =======================
function vInicio() {
  const R = L.resumen(data());
  const hoyS = hoy();
  const prox = S.reuniones.find((r) => r.fecha >= hoyS);
  const vencidas = S.cuotas.filter((c) => !c.pagada && c.vence < hoyS);
  const prestActivos = S.prestamos.filter((p) => !L.estadoPrestamo(S.cuotas, p.id).terminado);
  const aporteMes = r2(totalCupos() * S.periodo.aporte_cupo);

  let proxHtml = '';
  if (prox) {
    const cuotasProx = S.cuotas.filter((c) => !c.pagada && c.vence <= prox.fecha);
    const esperado = r2(aporteMes + sum(cuotasProx, (c) => Number(c.capital) + Number(c.interes)));
    proxHtml = `<div class="card tap" data-act="irReunion" data-id="${prox.id}">
      <h3>📅 Próxima reunión</h3>
      <div class="kv"><span>Fecha</span><b>${fFecha(prox.fecha, true)}${prox.fecha === hoyS ? ' (HOY)' : ''}</b></div>
      <div class="kv"><span>Aportes esperados</span><b>${money(aporteMes)}</b></div>
      <div class="kv"><span>Cuotas de préstamo a cobrar</span><b>${money(r2(esperado - aporteMes))}</b></div>
      <div class="kv"><span>Total esperado</span><b class="ok-t">${money(esperado)}</b></div>
    </div>`;
  }

  return `
  <div class="card hero">
    <div class="lbl">💰 Dinero en caja</div>
    <div class="big">${money(R.caja)}</div>
    <div class="row2"><span>Fondo total (caja + por cobrar): <b>${money(R.fondoTotal)}</b></span></div>
  </div>
  <div class="grid2">
    <div class="stat"><div class="lbl">Prestado por cobrar</div><div class="val warn">${money(R.capitalPendiente)}</div></div>
    <div class="stat"><div class="lbl">Préstamos activos</div><div class="val">${prestActivos.length}</div></div>
    <div class="stat"><div class="lbl">Total aportado</div><div class="val">${money(R.aportes)}</div></div>
    <div class="stat"><div class="lbl">Intereses ganados</div><div class="val ok">${money(R.interesCobrado)}</div></div>
    <div class="stat"><div class="lbl">Multas cobradas</div><div class="val ok">${money(R.multasCobradas)}</div></div>
    <div class="stat"><div class="lbl">Intereses por cobrar</div><div class="val">${money(R.interesPendiente)}</div></div>
  </div>
  ${vencidas.length ? `<div class="alert bad tap" data-act="tab" data-id="prestamos">⚠️ Hay <b>${vencidas.length}</b> cuota(s) de préstamo vencidas por ${money(sum(vencidas, (c) => Number(c.capital) + Number(c.interes)))}. Toca para ver.</div>` : ''}
  ${R.multasPendientes > 0 ? `<div class="alert warn">Multas pendientes de cobro: <b>${money(R.multasPendientes)}</b></div>` : ''}
  ${proxHtml}
  <div class="card">
    <h3>📊 Detalle de la caja</h3>
    ${R.saldoInicial ? `<div class="kv"><span>Saldo inicial</span><b>${money(R.saldoInicial)}</b></div>` : ''}
    <div class="kv"><span>+ Aportes</span><b>${money(R.aportes)}</b></div>
    <div class="kv"><span>+ Capital devuelto</span><b>${money(R.capitalDevuelto)}</b></div>
    <div class="kv"><span>+ Intereses</span><b>${money(R.interesCobrado)}</b></div>
    <div class="kv"><span>+ Multas</span><b>${money(R.multasCobradas)}</b></div>
    ${R.ingresos ? `<div class="kv"><span>+ Otros ingresos</span><b>${money(R.ingresos)}</b></div>` : ''}
    <div class="kv"><span>− Préstamos entregados</span><b class="bad-t">${money(R.prestado)}</b></div>
    ${R.egresos ? `<div class="kv"><span>− Otros gastos</span><b class="bad-t">${money(R.egresos)}</b></div>` : ''}
    <div class="kv"><span><b>= En caja</b></span><b>${money(R.caja)}</b></div>
  </div>
  <div class="card">
    <div class="kv"><span>Socios activos</span><b>${sociosActivos().length}</b></div>
    <div class="kv"><span>Cupos</span><b>${totalCupos()}</b></div>
    <div class="kv"><span>Aporte mensual total</span><b>${money(aporteMes)}</b></div>
    <div class="kv"><span>Cierre estimado</span><b>${fFecha(L.fechaCierreEstimada(S.periodo.fecha_inicio))}</b></div>
  </div>`;
}

// ======================= Vista: Reunión =======================
function reunionActual() {
  if (S.reunionSel && S.reuniones.find((r) => r.id === S.reunionSel)) return S.reuniones.find((r) => r.id === S.reunionSel);
  const h = hoy();
  return S.reuniones.find((r) => r.fecha >= h) || S.reuniones[S.reuniones.length - 1];
}

function vReunion() {
  if (!S.reuniones.length) return `<div class="card empty">No hay reuniones programadas.<br><br><button class="btn" data-act="genReuniones">Generar calendario</button></div>`;
  if (!sociosActivos().length) return `<div class="card empty">Primero agrega a los socios.<br><br><button class="btn" data-act="tab" data-id="socios">Ir a Socios</button></div>`;
  const r = reunionActual();
  const idx = S.reuniones.indexOf(r);
  const p = S.periodo;
  const ro = readOnly();

  const aportesR = S.aportes.filter((a) => a.reunion_id === r.id);
  const multasR = S.multas.filter((m) => m.reunion_id === r.id);
  const cuotasHasta = S.cuotas.filter((c) => c.vence <= r.fecha);
  const cobradoAportes = sum(aportesR, (a) => a.monto);
  const cuotasPagadasHoy = S.cuotas.filter((c) => c.pagada && c.fecha_pago === r.fecha);
  const cobradoCuotas = sum(cuotasPagadasHoy, (c) => Number(c.capital) + Number(c.interes));
  const cobradoMultas = sum(S.multas.filter((m) => m.pagada && m.fecha_pago === r.fecha), (m) => m.monto);
  const esperadoAportes = r2(totalCupos() * p.aporte_cupo);

  const rows = sociosActivos().map((s) => {
    const ap = aportesR.find((a) => a.socio_id === s.id);
    const monto = r2(p.aporte_cupo * s.cupos);
    const presIds = new Set(S.prestamos.filter((x) => x.socio_id === s.id).map((x) => x.id));
    const cuotasS = cuotasHasta.filter((c) => presIds.has(c.prestamo_id) && (!c.pagada || c.fecha_pago === r.fecha));
    const multasS = multasR.filter((m) => m.socio_id === s.id);
    const otrasMultas = S.multas.filter((m) => m.socio_id === s.id && !m.pagada && m.reunion_id !== r.id);
    const dis = ro ? 'disabled' : '';
    return `<div class="mrow">
      <div class="head"><div class="avatar">${ini(s.nombre)}</div>
        <div class="grow"><div class="t" style="font-weight:600">${esc(s.nombre)}</div>
        <div class="s mut" style="font-size:13px">${s.cupos} cupo${s.cupos > 1 ? 's' : ''}</div></div></div>
      <div class="acts">
        <button class="pill ${ap ? 'paid' : 'due'}" data-act="toggleAporte" data-socio="${s.id}" data-monto="${monto}" ${dis}>
          ${ap ? '✓ Aporte ' + money(ap.monto) : 'Cobrar aporte ' + money(monto)}</button>
        ${cuotasS.map((c) => {
          const pr = S.prestamos.find((x) => x.id === c.prestamo_id);
          const tot = r2(Number(c.capital) + Number(c.interes));
          return `<button class="pill ${c.pagada ? 'paid' : 'due'}" data-act="toggleCuota" data-id="${c.id}" data-fecha="${r.fecha}" ${dis}>
            ${c.pagada ? '✓ ' : ''}Cuota ${c.numero}/${pr?.meses} ${money(tot)}${!c.pagada && c.vence < r.fecha ? ' (atrasada)' : ''}</button>`;
        }).join('')}
        ${multasS.map((m) => `<button class="pill ${m.pagada ? 'paid' : 'fine'}" data-act="multaMenu" data-id="${m.id}" data-fecha="${r.fecha}" ${dis}>
            ${m.pagada ? '✓ ' : ''}Multa ${motivoTxt(m.motivo)} ${money(m.monto)}</button>`).join('')}
        ${otrasMultas.map((m) => `<button class="pill fine" data-act="multaMenu" data-id="${m.id}" data-fecha="${r.fecha}" ${dis}>Multa pendiente ${money(m.monto)}</button>`).join('')}
        ${ro ? '' : `<button class="pill add" data-act="addMulta" data-socio="${s.id}" data-motivo="tarde">+ Tarde ${money(p.multa_tarde)}</button>
        <button class="pill add" data-act="addMulta" data-socio="${s.id}" data-motivo="no_pago">+ No pagó ${money(p.multa_no_pago)}</button>`}
      </div></div>`;
  }).join('');

  return `
  <div class="card">
    <div style="display:flex;align-items:center;gap:8px">
      <button class="btn sec sm" data-act="reunionNav" data-id="${idx - 1}" ${idx <= 0 ? 'disabled' : ''}>‹</button>
      <div class="grow center" style="flex:1">
        <div style="font-weight:700;font-size:17px">${fFecha(r.fecha, true)}</div>
        <div class="mut" style="font-size:13px">Reunión ${idx + 1} de ${S.reuniones.length}${r.fecha === hoy() ? ' · HOY' : ''}</div>
      </div>
      <button class="btn sec sm" data-act="reunionNav" data-id="${idx + 1}" ${idx >= S.reuniones.length - 1 ? 'disabled' : ''}>›</button>
    </div>
  </div>
  <div class="grid2">
    <div class="stat"><div class="lbl">Aportes (${aportesR.length}/${sociosActivos().length})</div><div class="val ok">${money(cobradoAportes)}</div><div class="lbl">de ${money(esperadoAportes)}</div></div>
    <div class="stat"><div class="lbl">Cuotas + multas cobradas</div><div class="val ok">${money(r2(cobradoCuotas + cobradoMultas))}</div><div class="lbl">en esta fecha</div></div>
  </div>
  <div class="card">${rows}</div>
  <p class="hint center" style="margin-top:0">Toca un botón para marcar como pagado. Toca de nuevo para deshacer.</p>`;
}

const motivoTxt = (m) => ({ tarde: 'tarde', no_pago: 'no pagó', otra: '' }[m] ?? m);

// ======================= Vista: Préstamos =======================
function vPrestamos() {
  const f = S.prestFiltro;
  const list = S.prestamos
    .map((p) => ({ p, e: L.estadoPrestamo(S.cuotas, p.id) }))
    .filter(({ e }) => (f === 'activos' ? !e.terminado : f === 'pagados' ? e.terminado : true));
  const R = L.resumen(data());

  return `
  <div class="grid2">
    <div class="stat"><div class="lbl">Por cobrar (capital)</div><div class="val warn">${money(R.capitalPendiente)}</div></div>
    <div class="stat"><div class="lbl">Disponible en caja</div><div class="val ok">${money(R.caja)}</div></div>
  </div>
  <div class="seg">
    ${['activos', 'pagados', 'todos'].map((k) => `<button class="${f === k ? 'on' : ''}" data-act="prestFiltro" data-id="${k}">${k[0].toUpperCase() + k.slice(1)}</button>`).join('')}
  </div>
  <div class="card">
    ${list.length ? `<ul class="list">${list.map(({ p, e }) => {
      const s = socioById(p.socio_id);
      const badge = e.terminado ? '<span class="badge ok">Pagado</span>' : e.vencidas ? `<span class="badge bad">${e.vencidas} vencida(s)</span>` : '<span class="badge pri">Al día</span>';
      return `<li class="tap" data-act="verPrestamo" data-id="${p.id}">
        <div class="avatar">${ini(s?.nombre)}</div>
        <div class="grow"><div class="t">${esc(s?.nombre || '—')}</div>
          <div class="s">${money(p.monto)} · ${fFecha(p.fecha)} · ${e.pagadas}/${e.total} cuotas</div></div>
        <div style="text-align:right"><div class="amt">${e.terminado ? '' : money(e.saldoTotal)}</div>${badge}</div>
      </li>`;
    }).join('')}</ul>` : '<div class="empty">No hay préstamos aquí.</div>'}
  </div>
  ${readOnly() ? '' : '<button class="btn fab" data-act="nuevoPrestamo">＋ Préstamo</button>'}`;
}

// ======================= Vista: Socios =======================
function vSocios() {
  const hoyS = hoy();
  const inactivos = S.socios.filter((s) => !s.activo);
  const item = (s) => {
    const e = L.estadoSocio(data(), s, hoyS);
    const deudas = [];
    if (e.aportesFaltantes.length) deudas.push(`<span class="badge bad">${e.aportesFaltantes.length} aporte(s)</span>`);
    if (e.deudaMultas) deudas.push(`<span class="badge warn">multa ${money(e.deudaMultas)}</span>`);
    if (e.deudaPrestamos) deudas.push(`<span class="badge pri">debe ${money(e.deudaPrestamos)}</span>`);
    return `<li class="tap" data-act="verSocio" data-id="${s.id}">
      <div class="avatar">${ini(s.nombre)}</div>
      <div class="grow"><div class="t">${esc(s.nombre)}</div>
        <div class="s">${s.cupos} cupo${s.cupos > 1 ? 's' : ''} · aportó ${money(e.totalAportado)}${s.abarrotes ? ' · 🛒' : ''}</div>
        <div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:4px">${deudas.join('') || '<span class="badge ok">Al día</span>'}</div></div>
      <span class="chev">›</span></li>`;
  };
  return `
  <div class="grid2">
    <div class="stat"><div class="lbl">Socios activos</div><div class="val">${sociosActivos().length}</div></div>
    <div class="stat"><div class="lbl">Cupos totales</div><div class="val">${totalCupos()}</div></div>
  </div>
  <div class="card">${sociosActivos().length ? `<ul class="list">${sociosActivos().map(item).join('')}</ul>` : '<div class="empty">Aún no hay socios. Toca “＋ Socio”.</div>'}</div>
  ${inactivos.length ? `<div class="section-t">Inactivos</div><div class="card"><ul class="list">${inactivos.map(item).join('')}</ul></div>` : ''}
  ${readOnly() ? '' : '<button class="btn fab" data-act="editSocio">＋ Socio</button>'}`;
}

// ======================= Vista: Más =======================
function vMas() {
  const p = S.periodo;
  const ro = readOnly();
  return `
  <div class="section-t">Periodo actual</div>
  <div class="card">
    <div class="kv"><span>Nombre</span><b>${esc(p.nombre)}</b></div>
    <div class="kv"><span>Inicio</span><b>${fFecha(p.fecha_inicio)}</b></div>
    <div class="kv"><span>Aporte por cupo</span><b>${money(p.aporte_cupo)}</b></div>
    <div class="kv"><span>Interés préstamos</span><b>${Number(p.interes_pct)}%</b></div>
    <div class="kv"><span>Tope de deuda por cupo</span><b>${money(p.tope_cupo)}</b></div>
    <div class="kv"><span>Multa no pagó / tarde</span><b>${money(p.multa_no_pago)} / ${money(p.multa_tarde)}</b></div>
    <div class="kv"><span>Abarrotes por cupo</span><b>${money(p.abarrotes_cupo)}</b></div>
    ${ro ? '' : '<button class="btn sec block mt" data-act="editPeriodo">✏️ Editar configuración</button>'}
  </div>
  <div class="card">
    <ul class="list">
      <li class="tap" data-act="verReuniones"><span style="font-size:22px">📅</span><div class="grow"><div class="t">Calendario de reuniones</div><div class="s">${S.reuniones.length} reuniones</div></div><span class="chev">›</span></li>
      <li class="tap" data-act="verMovimientos"><span style="font-size:22px">🧾</span><div class="grow"><div class="t">Otros ingresos y gastos</div><div class="s">${S.movimientos.length} movimiento(s)</div></div><span class="chev">›</span></li>
      <li class="tap" data-act="verMultas"><span style="font-size:22px">⏰</span><div class="grow"><div class="t">Todas las multas</div><div class="s">${S.multas.length} multa(s)</div></div><span class="chev">›</span></li>
      <li class="tap" data-act="verReparto"><span style="font-size:22px">🎁</span><div class="grow"><div class="t">${ro ? 'Reparto realizado' : 'Reparto y cierre de año'}</div><div class="s">Simular o cerrar la junta</div></div><span class="chev">›</span></li>
    </ul>
  </div>
  <div class="section-t">Datos</div>
  <div class="card">
    <ul class="list">
      <li class="tap" data-act="cambiarPeriodo"><span style="font-size:22px">🗂️</span><div class="grow"><div class="t">Cambiar de periodo</div><div class="s">${S.periodos.length} periodo(s)</div></div><span class="chev">›</span></li>
      <li class="tap" data-act="exportar"><span style="font-size:22px">💾</span><div class="grow"><div class="t">Descargar respaldo</div><div class="s">Archivo con todos los datos</div></div><span class="chev">›</span></li>
      <li class="tap" data-act="salir"><span style="font-size:22px">🚪</span><div class="grow"><div class="t">Cerrar sesión</div></div><span class="chev">›</span></li>
    </ul>
  </div>`;
}

// ======================= Formularios =======================
function periodoForm(p, nuevo) {
  return `<form id="f-per">
    <label class="f">Nombre<input name="nombre" required value="${esc(p.nombre)}"></label>
    <label class="f">Fecha de inicio (primera reunión)<input type="date" name="fecha_inicio" required value="${p.fecha_inicio}" ${nuevo ? '' : 'disabled'}></label>
    ${nuevo ? '<p class="hint">Se crearán 12 reuniones: esta fecha y luego el primer domingo de cada mes.</p>' : ''}
    <label class="f">Saldo inicial en caja (S/)<input type="number" step="0.01" min="0" name="saldo_inicial" value="${p.saldo_inicial}" inputmode="decimal"></label>
    <label class="f">Aporte mensual por cupo (S/)<input type="number" step="0.01" min="0" name="aporte_cupo" required value="${p.aporte_cupo}" inputmode="decimal"></label>
    <label class="f">Interés de préstamos (%)<input type="number" step="0.01" min="0" name="interes_pct" required value="${p.interes_pct}" inputmode="decimal"></label>
    <p class="hint">Interés total sobre el monto, repartido en las cuotas. Ej: S/200 en 2 meses al 5% = 2 cuotas de S/105.</p>
    <label class="f">Tope de deuda por cupo (S/)<input type="number" step="0.01" min="0" name="tope_cupo" required value="${p.tope_cupo}" inputmode="decimal"></label>
    <label class="f">Multa por no pagar el día (S/)<input type="number" step="0.01" min="0" name="multa_no_pago" required value="${p.multa_no_pago}" inputmode="decimal"></label>
    <label class="f">Multa por llegar tarde (S/)<input type="number" step="0.01" min="0" name="multa_tarde" required value="${p.multa_tarde}" inputmode="decimal"></label>
    <label class="f">Valor de abarrotes por cupo (S/)<input type="number" step="0.01" min="0" name="abarrotes_cupo" value="${p.abarrotes_cupo}" inputmode="decimal"></label>
    <p class="hint">Se entrega en víveres a quienes eligieron abarrotes; se descuenta de su reparto. Se puede cambiar cada año.</p>
    <button class="btn block">${nuevo ? 'Crear periodo' : 'Guardar'}</button>
  </form>`;
}
const numFields = ['saldo_inicial', 'aporte_cupo', 'interes_pct', 'tope_cupo', 'multa_no_pago', 'multa_tarde', 'abarrotes_cupo'];

async function crearPeriodo(d, copiarDe = null) {
  const row = { nombre: d.nombre, fecha_inicio: d.fecha_inicio };
  numFields.forEach((k) => (row[k] = Number(d[k] || 0)));
  const [per] = await q(sb.from('periodos').insert(row).select());
  await q(sb.from('reuniones').insert(L.calendarioReuniones(per.fecha_inicio).map((f) => ({ periodo_id: per.id, fecha: f }))));
  if (copiarDe) {
    const soc = copiarDe.filter((s) => s.activo).map((s) => ({ periodo_id: per.id, nombre: s.nombre, telefono: s.telefono, cupos: s.cupos, abarrotes: s.abarrotes }));
    if (soc.length) await q(sb.from('socios').insert(soc));
  }
  localStorage.setItem('junta_periodo', per.id);
  return per;
}

function defaultPeriodo(fecha) {
  const { y } = L.parse(fecha);
  return { nombre: `Junta ${y}-${y + 1}`, fecha_inicio: fecha, saldo_inicial: 0, aporte_cupo: 200, interes_pct: 5, tope_cupo: 2600, multa_no_pago: 5, multa_tarde: 2, abarrotes_cupo: 0 };
}

function renderNuevoPeriodo(primero) {
  setHeader('Junta', 'Nuevo periodo');
  const h = hoy();
  const { y, m } = L.parse(h);
  const pd = L.primerDomingo(y, m);
  const fecha = pd >= h ? pd : L.siguientePrimerDomingo(h);
  app.innerHTML = `<div class="card">
    <h3>${primero ? '👋 Bienvenido. Crea tu primera junta' : 'Nuevo periodo'}</h3>
    ${periodoForm(defaultPeriodo(fecha), true)}</div>`;
  $('#f-per').addEventListener('submit', (e) => {
    e.preventDefault();
    run(async () => {
      await crearPeriodo(formData(e.target));
      S.tab = 'socios';
      await start();
    }, 'Periodo creado. Ahora agrega a los socios.');
  });
}

// ======================= Acciones =======================
const ACT = {
  cerrar: () => closeSheet(),
  tab: (d) => { S.tab = d.id; window.scrollTo(0, 0); render(); },
  irReunion: (d) => { S.reunionSel = Number(d.id); S.tab = 'reunion'; window.scrollTo(0, 0); render(); },
  reunionNav: (d) => { const r = S.reuniones[Number(d.id)]; if (r) { S.reunionSel = r.id; render(); } },
  prestFiltro: (d) => { S.prestFiltro = d.id; render(); },

  genReuniones: () => run(async () => {
    await q(sb.from('reuniones').insert(L.calendarioReuniones(S.periodo.fecha_inicio).map((f) => ({ periodo_id: S.periodo.id, fecha: f }))));
    await refresh();
  }, 'Calendario generado'),

  // ---- Aportes ----
  toggleAporte: (d) => run(async () => {
    const r = reunionActual();
    const sid = Number(d.socio);
    const ex = S.aportes.find((a) => a.reunion_id === r.id && a.socio_id === sid);
    if (ex) {
      if (!confirm(`¿Deshacer el aporte de ${socioById(sid).nombre}?`)) return false;
      await q(sb.from('aportes').delete().eq('id', ex.id));
    } else {
      await q(sb.from('aportes').insert({ reunion_id: r.id, socio_id: sid, monto: Number(d.monto), fecha_pago: r.fecha }));
    }
    await refresh();
  }),

  // ---- Cuotas ----
  toggleCuota: (d) => run(async () => {
    const c = S.cuotas.find((x) => x.id === Number(d.id));
    if (c.pagada) {
      if (!confirm('¿Deshacer el pago de esta cuota?')) return false;
      await q(sb.from('cuotas').update({ pagada: false, fecha_pago: null }).eq('id', c.id));
    } else {
      await q(sb.from('cuotas').update({ pagada: true, fecha_pago: d.fecha || hoy() }).eq('id', c.id));
    }
    await refresh();
    if (!$('#sheet').hidden && d.reopen) ACT.verPrestamo({ id: d.reopen });
  }),

  // ---- Multas ----
  addMulta: (d) => run(async () => {
    const r = reunionActual();
    const s = socioById(Number(d.socio));
    const monto = d.motivo === 'tarde' ? S.periodo.multa_tarde : S.periodo.multa_no_pago;
    if (!confirm(`¿Multa de ${money(monto)} a ${s.nombre} por ${motivoTxt(d.motivo)}?`)) return false;
    await q(sb.from('multas').insert({ periodo_id: S.periodo.id, reunion_id: r.id, socio_id: s.id, motivo: d.motivo, monto }));
    await refresh();
  }, 'Multa registrada'),
  multaMenu: (d) => {
    const m = S.multas.find((x) => x.id === Number(d.id));
    const s = socioById(m.socio_id);
    const r = S.reuniones.find((x) => x.id === m.reunion_id);
    openSheet(`<h2>Multa de ${esc(s?.nombre)}</h2>
      <div class="kv"><span>Motivo</span><b>${esc(motivoTxt(m.motivo) || m.motivo)}</b></div>
      <div class="kv"><span>Reunión</span><b>${r ? fFecha(r.fecha) : '—'}</b></div>
      <div class="kv"><span>Monto</span><b>${money(m.monto)}</b></div>
      <div class="kv"><span>Estado</span><b>${m.pagada ? 'Pagada el ' + fFecha(m.fecha_pago) : 'Pendiente'}</b></div>
      <div class="btnrow mt">
        <button class="btn" data-act="pagarMulta" data-id="${m.id}" data-fecha="${d.fecha || hoy()}">${m.pagada ? 'Marcar no pagada' : 'Marcar pagada'}</button>
        <button class="btn danger" data-act="borrarMulta" data-id="${m.id}">Eliminar</button>
      </div>`);
  },
  pagarMulta: (d) => run(async () => {
    const m = S.multas.find((x) => x.id === Number(d.id));
    await q(sb.from('multas').update(m.pagada ? { pagada: false, fecha_pago: null } : { pagada: true, fecha_pago: d.fecha || hoy() }).eq('id', m.id));
    closeSheet();
    await refresh();
  }, 'Listo'),
  borrarMulta: (d) => run(async () => {
    if (!confirm('¿Eliminar esta multa?')) return false;
    await q(sb.from('multas').delete().eq('id', Number(d.id)));
    closeSheet();
    await refresh();
  }, 'Multa eliminada'),

  // ---- Socios ----
  editSocio: (d) => {
    const s = d.id ? socioById(Number(d.id)) : { nombre: '', telefono: '', cupos: 1, abarrotes: false, activo: true };
    openSheet(`<h2>${d.id ? 'Editar socio' : 'Nuevo socio'}</h2>
      <form id="f-soc">
        <label class="f">Nombre<input name="nombre" required value="${esc(s.nombre)}" autocomplete="off"></label>
        <label class="f">Teléfono (opcional)<input name="telefono" type="tel" value="${esc(s.telefono || '')}"></label>
        <label class="f">Cupos que juega<input name="cupos" type="number" min="1" step="1" required value="${s.cupos}" inputmode="numeric"></label>
        <p class="hint">Aporta ${money(S.periodo.aporte_cupo)} por cupo al mes. El tope de préstamo y el reparto también se multiplican.</p>
        <label class="check"><input type="checkbox" name="abarrotes" ${s.abarrotes ? 'checked' : ''}> Recibe parte del reparto en abarrotes 🛒</label>
        ${d.id ? `<label class="check"><input type="checkbox" name="activo" ${s.activo ? 'checked' : ''}> Activo en la junta</label>` : ''}
        <button class="btn block">Guardar</button>
        ${d.id ? `<button type="button" class="btn danger block mt" data-act="borrarSocio" data-id="${d.id}">Eliminar socio</button>` : ''}
      </form>`);
    $('#f-soc').addEventListener('submit', (e) => {
      e.preventDefault();
      const f = formData(e.target);
      const row = { nombre: f.nombre, telefono: f.telefono || null, cupos: Math.max(1, parseInt(f.cupos, 10) || 1), abarrotes: !!f.abarrotes };
      if (d.id) row.activo = !!f.activo;
      run(async () => {
        if (d.id) await q(sb.from('socios').update(row).eq('id', Number(d.id)));
        else await q(sb.from('socios').insert({ ...row, periodo_id: S.periodo.id }));
        closeSheet();
        await refresh();
      }, 'Socio guardado');
    });
  },
  borrarSocio: (d) => run(async () => {
    const s = socioById(Number(d.id));
    const tiene = S.aportes.some((a) => a.socio_id === s.id) || S.prestamos.some((p) => p.socio_id === s.id) || S.multas.some((m) => m.socio_id === s.id);
    if (tiene) {
      alert('Este socio tiene aportes, préstamos o multas registrados. Para no perder la historia, márcalo como “inactivo” en lugar de eliminarlo.');
      return;
    }
    if (!confirm(`¿Eliminar a ${s.nombre}?`)) return false;
    await q(sb.from('socios').delete().eq('id', s.id));
    closeSheet();
    await refresh();
  }, 'Socio eliminado'),
  verSocio: (d) => {
    const s = socioById(Number(d.id));
    const e = L.estadoSocio(data(), s);
    const R = L.resumen(data());
    const disp = L.disponiblePrestamo(data(), s, R.caja);
    const prest = S.prestamos.filter((p) => p.socio_id === s.id);
    const pagos = new Set(S.aportes.filter((a) => a.socio_id === s.id).map((a) => a.reunion_id));
    openSheet(`<h2>${esc(s.nombre)}</h2>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin:-6px 0 12px">
        <span class="badge pri">${s.cupos} cupo${s.cupos > 1 ? 's' : ''}</span>
        ${s.abarrotes ? '<span class="badge warn">🛒 Abarrotes</span>' : ''}
        ${s.activo ? '' : '<span class="badge bad">Inactivo</span>'}
        ${s.telefono ? `<a class="badge ok" href="https://wa.me/51${esc(String(s.telefono).replace(/\D/g, '').replace(/^51(?=\d{9}$)/, ''))}" target="_blank">WhatsApp ${esc(s.telefono)}</a>` : ''}
      </div>
      <div class="kv"><span>Aporte mensual</span><b>${money(e.aporteMes)}</b></div>
      <div class="kv"><span>Total aportado</span><b class="ok-t">${money(e.totalAportado)}</b></div>
      <div class="kv"><span>Aportes atrasados</span><b class="${e.aportesFaltantes.length ? 'bad-t' : ''}">${e.aportesFaltantes.length} (${money(e.deudaAportes)})</b></div>
      <div class="kv"><span>Multas pendientes</span><b class="${e.deudaMultas ? 'bad-t' : ''}">${money(e.deudaMultas)}</b></div>
      <div class="kv"><span>Debe en préstamos (capital)</span><b>${money(e.deudaPrestamos)}</b></div>
      <div class="kv"><span>Puede pedir hasta</span><b class="ok-t">${money(disp.porTope)}</b></div>
      <div class="section-t">Aportes</div>
      <div style="display:flex;gap:5px;flex-wrap:wrap">
        ${S.reuniones.map((r) => `<span class="badge ${pagos.has(r.id) ? 'ok' : r.fecha <= hoy() ? 'bad' : ''}">${fFecha(r.fecha).replace(/ \d{4}$/, '')}</span>`).join('')}
      </div>
      <div class="section-t">Préstamos</div>
      ${prest.length ? `<ul class="list">${prest.map((p) => {
        const ep = L.estadoPrestamo(S.cuotas, p.id);
        return `<li class="tap" data-act="verPrestamo" data-id="${p.id}"><div class="grow"><div class="t">${money(p.monto)} · ${p.meses} meses</div>
          <div class="s">${fFecha(p.fecha)} · ${ep.pagadas}/${ep.total} cuotas</div></div>
          ${ep.terminado ? '<span class="badge ok">Pagado</span>' : `<span class="amt">${money(ep.saldoTotal)}</span>`}</li>`;
      }).join('')}</ul>` : '<div class="mut" style="font-size:14px">Sin préstamos</div>'}
      ${readOnly() ? '' : `<div class="btnrow mt">
        <button class="btn sec" data-act="editSocio" data-id="${s.id}">✏️ Editar</button>
        <button class="btn" data-act="nuevoPrestamo" data-socio="${s.id}">＋ Préstamo</button></div>`}`);
  },

  // ---- Préstamos ----
  nuevoPrestamo: (d) => {
    const act = sociosActivos();
    if (!act.length) return toast('Primero agrega socios', true);
    const R = L.resumen(data());
    openSheet(`<h2>Nuevo préstamo</h2>
      <form id="f-pre">
        <label class="f">Socio<select name="socio_id" required>
          <option value="">Elegir…</option>
          ${act.map((s) => `<option value="${s.id}" ${Number(d.socio) === s.id ? 'selected' : ''}>${esc(s.nombre)}</option>`).join('')}
        </select></label>
        <div id="pre-disp"></div>
        <label class="f">Monto (S/)<input name="monto" type="number" min="1" step="0.01" required inputmode="decimal"></label>
        <label class="f">Número de cuotas (meses)<input name="meses" type="number" min="1" step="1" required value="2" inputmode="numeric"></label>
        <label class="f">Fecha del préstamo<input name="fecha" type="date" required value="${hoy()}"></label>
        <label class="f">Nota (opcional)<input name="nota"></label>
        <div id="pre-prev"></div>
        <button class="btn block" id="pre-ok">Registrar préstamo</button>
      </form>`);
    const f = $('#f-pre');
    const upd = () => {
      const v = formData(f);
      const s = socioById(Number(v.socio_id));
      let html = '';
      let ok = true;
      if (s) {
        const disp = L.disponiblePrestamo(data(), s, R.caja);
        html = `<div class="alert info">Tope: ${money(disp.tope)} · Debe: ${money(disp.deuda)}<br>Puede pedir hasta <b>${money(disp.porTope)}</b> · En caja: <b>${money(R.caja)}</b></div>`;
        const monto = Number(v.monto);
        if (monto > disp.porTope) { html += `<div class="alert bad">Supera el tope de deuda (${money(disp.tope)} por ${s.cupos} cupo(s)).</div>`; ok = false; }
        else if (monto > R.caja) { html += '<div class="alert bad">No hay suficiente dinero en caja.</div>'; ok = false; }
      }
      $('#pre-disp').innerHTML = html;
      const monto = Number(v.monto), meses = parseInt(v.meses, 10);
      if (monto > 0 && meses > 0 && v.fecha) {
        const cs = L.generarCuotas(monto, meses, S.periodo.interes_pct, v.fecha);
        const tot = sum(cs, (c) => c.capital + c.interes);
        $('#pre-prev').innerHTML = `<div class="card" style="background:#f8fafc">
          <table class="t"><thead><tr><th>Cuota · vence</th><th>Capital</th><th>Interés</th><th>Paga</th></tr></thead>
          <tbody>${cs.map((c) => `<tr><td>${c.numero} · ${fFecha(c.vence)}</td><td>${money(c.capital)}</td><td>${money(c.interes)}</td><td><b>${money(r2(c.capital + c.interes))}</b></td></tr>`).join('')}</tbody>
          <tfoot><tr><td>Total</td><td>${money(monto)}</td><td>${money(r2(tot - monto))}</td><td>${money(tot)}</td></tr></tfoot></table></div>`;
      } else $('#pre-prev').innerHTML = '';
      $('#pre-ok').disabled = !ok;
    };
    f.addEventListener('input', upd);
    upd();
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = formData(f);
      const s = socioById(Number(v.socio_id));
      const monto = r2(v.monto), meses = parseInt(v.meses, 10);
      const disp = L.disponiblePrestamo(data(), s, R.caja);
      if (monto > disp.porTope || monto > R.caja) return toast('El monto no es válido', true);
      if (!confirm(`¿Prestar ${money(monto)} a ${s.nombre} en ${meses} cuota(s)?`)) return false;
      run(async () => {
        const [p] = await q(sb.from('prestamos').insert({ periodo_id: S.periodo.id, socio_id: s.id, monto, meses, interes_pct: S.periodo.interes_pct, fecha: v.fecha, nota: v.nota || null }).select());
        const cs = L.generarCuotas(monto, meses, S.periodo.interes_pct, v.fecha).map((c) => ({ ...c, prestamo_id: p.id }));
        try {
          await q(sb.from('cuotas').insert(cs));
        } catch (err) {
          await sb.from('prestamos').delete().eq('id', p.id);
          throw err;
        }
        closeSheet();
        S.prestFiltro = 'activos';
        await refresh();
      }, 'Préstamo registrado');
    });
  },
  verPrestamo: (d) => {
    const p = S.prestamos.find((x) => x.id === Number(d.id));
    if (!p) return closeSheet();
    const s = socioById(p.socio_id);
    const e = L.estadoPrestamo(S.cuotas, p.id);
    const tot = sum(e.cuotas, (c) => Number(c.capital) + Number(c.interes));
    const ro = readOnly();
    openSheet(`<h2>Préstamo de ${esc(s?.nombre)}</h2>
      <div class="kv"><span>Monto prestado</span><b>${money(p.monto)}</b></div>
      <div class="kv"><span>Fecha</span><b>${fFecha(p.fecha)}</b></div>
      <div class="kv"><span>Interés</span><b>${Number(p.interes_pct)}% (${money(r2(tot - p.monto))})</b></div>
      <div class="kv"><span>Total a devolver</span><b>${money(tot)}</b></div>
      <div class="kv"><span>Falta pagar</span><b class="${e.saldoTotal ? 'warn-t' : 'ok-t'}">${money(e.saldoTotal)}</b></div>
      ${p.nota ? `<div class="kv"><span>Nota</span><b>${esc(p.nota)}</b></div>` : ''}
      <div class="section-t">Cuotas</div>
      <ul class="list">${e.cuotas.map((c) => {
        const venc = !c.pagada && c.vence < hoy();
        return `<li><div class="grow"><div class="t">Cuota ${c.numero} · ${money(r2(Number(c.capital) + Number(c.interes)))}</div>
          <div class="s">Vence ${fFecha(c.vence)} · capital ${money(c.capital)} + interés ${money(c.interes)}${c.pagada ? `<br>Pagada el ${fFecha(c.fecha_pago)}` : ''}</div></div>
          ${ro ? (c.pagada ? '<span class="badge ok">Pagada</span>' : '<span class="badge">Pendiente</span>') :
          `<button class="pill ${c.pagada ? 'paid' : venc ? 'fine' : 'due'}" data-act="toggleCuota" data-id="${c.id}" data-reopen="${p.id}">${c.pagada ? '✓ Pagada' : venc ? 'Vencida · Cobrar' : 'Cobrar'}</button>`}</li>`;
      }).join('')}</ul>
      ${ro ? '' : `<button class="btn danger block mt" data-act="borrarPrestamo" data-id="${p.id}">Eliminar préstamo</button>`}`);
  },
  borrarPrestamo: (d) => run(async () => {
    const e = L.estadoPrestamo(S.cuotas, Number(d.id));
    const msg = e.pagadas ? `Este préstamo ya tiene ${e.pagadas} cuota(s) pagada(s). Si lo eliminas, esos pagos también se borran de la caja. ¿Eliminar de todas formas?` : '¿Eliminar este préstamo? (el dinero vuelve a la caja)';
    if (!confirm(msg)) return false;
    await q(sb.from('prestamos').delete().eq('id', Number(d.id)));
    closeSheet();
    await refresh();
  }, 'Préstamo eliminado'),

  // ---- Periodo ----
  editPeriodo: () => {
    openSheet(`<h2>Configuración</h2>${periodoForm(S.periodo, false)}
      <p class="hint mt">Cambiar el interés solo afecta a préstamos nuevos.</p>`);
    $('#f-per').addEventListener('submit', (e) => {
      e.preventDefault();
      const d = formData(e.target);
      const row = { nombre: d.nombre };
      numFields.forEach((k) => (row[k] = Number(d[k] || 0)));
      run(async () => {
        await q(sb.from('periodos').update(row).eq('id', S.periodo.id));
        await loadPeriodos();
        closeSheet();
        await refresh();
      }, 'Configuración guardada');
    });
  },
  verReuniones: () => {
    const ro = readOnly();
    openSheet(`<h2>Calendario de reuniones</h2>
      <p class="hint" style="margin-top:-6px">Primer domingo de cada mes. Puedes agregar o quitar fechas si cambia alguna reunión.</p>
      <ul class="list">${S.reuniones.map((r, i) => {
        const n = S.aportes.filter((a) => a.reunion_id === r.id).length;
        return `<li><div class="grow"><div class="t">${i + 1}. ${fFecha(r.fecha, true)}</div><div class="s">${n} aporte(s) registrados</div></div>
          <button class="btn sec sm" data-act="irReunion" data-id="${r.id}">Abrir</button>
          ${ro || n ? '' : `<button class="btn danger sm" data-act="borrarReunion" data-id="${r.id}">✕</button>`}</li>`;
      }).join('')}</ul>
      ${ro ? '' : `<form id="f-reu" class="mt"><label class="f">Agregar fecha<input type="date" name="fecha" required></label><button class="btn sec block">Agregar reunión</button></form>`}`);
    $('#f-reu')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const f = formData(e.target).fecha;
      run(async () => {
        await q(sb.from('reuniones').insert({ periodo_id: S.periodo.id, fecha: f }));
        await refresh();
        ACT.verReuniones();
      }, 'Reunión agregada');
    });
  },
  borrarReunion: (d) => run(async () => {
    if (!confirm('¿Quitar esta reunión del calendario?')) return false;
    await q(sb.from('reuniones').delete().eq('id', Number(d.id)));
    await refresh();
    ACT.verReuniones();
  }),
  verMovimientos: () => {
    const ro = readOnly();
    openSheet(`<h2>Otros ingresos y gastos</h2>
      <p class="hint" style="margin-top:-6px">Para dinero que entra o sale de la caja y no es aporte, préstamo ni multa (ej. gastos de la reunión, donaciones, ajustes).</p>
      ${S.movimientos.length ? `<ul class="list">${S.movimientos.map((m) => `<li><div class="grow"><div class="t">${esc(m.concepto)}</div><div class="s">${fFecha(m.fecha)}</div></div>
        <span class="amt ${m.tipo === 'ingreso' ? 'ok-t' : 'bad-t'}">${m.tipo === 'ingreso' ? '+' : '−'}${money(m.monto)}</span>
        ${ro ? '' : `<button class="btn danger sm" data-act="borrarMov" data-id="${m.id}">✕</button>`}</li>`).join('')}</ul>` : '<div class="empty">Sin movimientos</div>'}
      ${ro ? '' : `<form id="f-mov" class="mt">
        <div class="seg"><button type="button" class="on" data-tipo="egreso">Gasto</button><button type="button" data-tipo="ingreso">Ingreso</button></div>
        <input type="hidden" name="tipo" value="egreso">
        <label class="f">Concepto<input name="concepto" required></label>
        <label class="f">Monto (S/)<input name="monto" type="number" min="0.01" step="0.01" required inputmode="decimal"></label>
        <label class="f">Fecha<input name="fecha" type="date" required value="${hoy()}"></label>
        <button class="btn block">Registrar</button></form>`}`);
    const f = $('#f-mov');
    if (!f) return;
    f.querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => {
      f.querySelectorAll('.seg button').forEach((x) => x.classList.toggle('on', x === b));
      f.tipo.value = b.dataset.tipo;
    }));
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = formData(f);
      run(async () => {
        await q(sb.from('movimientos').insert({ periodo_id: S.periodo.id, tipo: v.tipo, concepto: v.concepto, monto: Number(v.monto), fecha: v.fecha }));
        await refresh();
        ACT.verMovimientos();
      }, 'Registrado');
    });
  },
  borrarMov: (d) => run(async () => {
    if (!confirm('¿Eliminar este movimiento?')) return false;
    await q(sb.from('movimientos').delete().eq('id', Number(d.id)));
    await refresh();
    ACT.verMovimientos();
  }),
  verMultas: () => {
    const list = [...S.multas].sort((a, b) => (a.pagada - b.pagada) || String(b.created_at).localeCompare(String(a.created_at)));
    openSheet(`<h2>Multas</h2>
      ${list.length ? `<ul class="list">${list.map((m) => {
        const r = S.reuniones.find((x) => x.id === m.reunion_id);
        return `<li class="tap" data-act="multaMenu" data-id="${m.id}"><div class="grow"><div class="t">${esc(socioById(m.socio_id)?.nombre)}</div>
        <div class="s">${esc(motivoTxt(m.motivo))} · ${r ? fFecha(r.fecha) : ''}</div></div>
        <span class="amt">${money(m.monto)}</span>${m.pagada ? '<span class="badge ok">Pagada</span>' : '<span class="badge bad">Pendiente</span>'}</li>`;
      }).join('')}</ul>` : '<div class="empty">Sin multas</div>'}`);
  },

  // ---- Reparto / cierre ----
  verReparto: () => {
    const R = L.resumen(data());
    const rep = L.calcularReparto(data(), R.caja);
    const hoyS = hoy();
    const avisos = [];
    if (R.capitalPendiente > 0) avisos.push(`Hay préstamos sin terminar de pagar: <b>${money(R.capitalPendiente)}</b> de capital + ${money(R.interesPendiente)} de interés. Ese dinero NO está en caja y no entra en el reparto.`);
    const deudores = sociosActivos().map((s) => ({ s, e: L.estadoSocio(data(), s, hoyS) })).filter(({ e }) => e.aportesFaltantes.length || e.deudaMultas);
    if (deudores.length) avisos.push('Socios con aportes o multas pendientes: ' + deudores.map(({ s, e }) => `${esc(s.nombre)} (${e.aportesFaltantes.length ? e.aportesFaltantes.length + ' aporte(s)' : ''}${e.aportesFaltantes.length && e.deudaMultas ? ', ' : ''}${e.deudaMultas ? 'multas ' + money(e.deudaMultas) : ''})`).join(', '));
    const ro = readOnly();
    openSheet(`<h2>${ro ? 'Reparto del periodo' : 'Reparto de fin de año'}</h2>
      ${avisos.map((a) => `<div class="alert warn">${a}</div>`).join('')}
      <div class="kv"><span>Dinero en caja</span><b>${money(R.caja)}</b></div>
      <div class="kv"><span>Cupos</span><b>${rep.totalCupos}</b></div>
      <div class="kv"><span>Le toca a cada cupo</span><b class="ok-t">${money(rep.porCupo)}</b></div>
      <div class="kv"><span>Abarrotes por cupo</span><b>${money(S.periodo.abarrotes_cupo)}</b></div>
      <div class="kv"><span>Total en víveres</span><b>${money(rep.totalViveres)}</b></div>
      <div class="kv"><span>Total en efectivo</span><b>${money(rep.totalEfectivo)}</b></div>
      ${rep.sobrante > 0 ? `<div class="kv"><span>Sobrante (céntimos)</span><b>${money(rep.sobrante)}</b></div>` : ''}
      <div class="section-t">Por socio</div>
      <div style="overflow-x:auto"><table class="t">
        <thead><tr><th>Socio</th><th>Total</th><th>Víveres</th><th>Efectivo</th></tr></thead>
        <tbody>${rep.filas.map((f) => `<tr><td>${esc(f.socio.nombre)}${f.socio.cupos > 1 ? ` <span class="mut">(${f.socio.cupos})</span>` : ''}</td><td>${money(f.total)}</td><td>${f.viveres ? money(f.viveres) : '—'}</td><td><b>${money(f.efectivo)}</b></td></tr>`).join('')}</tbody>
        <tfoot><tr><td>Total</td><td>${money(r2(rep.totalViveres + rep.totalEfectivo))}</td><td>${money(rep.totalViveres)}</td><td>${money(rep.totalEfectivo)}</td></tr></tfoot>
      </table></div>
      ${ro ? '' : R.capitalPendiente > 0 ? '<div class="alert bad mt">Para cerrar la junta primero deben estar pagados todos los préstamos (así el dinero está completo en caja para repartir).</div>' : `<div class="alert info mt">Al cerrar: el periodo queda guardado como historial (solo lectura) y se crea uno nuevo que empieza ese mismo día, con los mismos socios y configuración.</div>
        <form id="f-cierre">
          <label class="f">Fecha de cierre / inicio del nuevo periodo<input type="date" name="fecha" required value="${L.fechaCierreEstimada(S.periodo.fecha_inicio)}"></label>
          <button class="btn block">Cerrar junta y empezar nuevo periodo</button>
        </form>`}`);
    $('#f-cierre')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const fecha = formData(e.target).fecha;
      let msg = `¿Cerrar "${S.periodo.nombre}" el ${fFecha(fecha)} y repartir ${money(R.caja)}?\n\nEsta acción no se puede deshacer.`;
      if (!confirm(msg)) return false;
      run(async () => {
        const viejo = S.periodo;
        const sociosViejos = S.socios;
        // Registrar el reparto como egreso para que la caja del periodo cerrado quede en cero
        if (R.caja > 0) await q(sb.from('movimientos').insert({ periodo_id: viejo.id, tipo: 'egreso', concepto: `Reparto de fin de periodo (${money(rep.porCupo)} por cupo)`, monto: r2(R.caja), fecha }));
        await q(sb.from('periodos').update({ cerrado: true, fecha_cierre: fecha }).eq('id', viejo.id));
        const nuevo = { ...defaultPeriodo(fecha) };
        numFields.forEach((k) => (nuevo[k] = viejo[k]));
        nuevo.saldo_inicial = 0;
        await crearPeriodo(nuevo, sociosViejos);
        closeSheet();
        S.tab = 'inicio';
        S.reunionSel = null;
        await start();
      }, 'Junta cerrada. ¡Nuevo periodo creado!');
    });
  },
  cambiarPeriodo: () => {
    openSheet(`<h2>Periodos</h2>
      <ul class="list">${S.periodos.map((p) => `<li class="tap" data-act="selPeriodo" data-id="${p.id}"><div class="grow"><div class="t">${esc(p.nombre)}</div>
        <div class="s">${fFecha(p.fecha_inicio)}${p.fecha_cierre ? ' → ' + fFecha(p.fecha_cierre) : ''}</div></div>
        ${p.id === S.periodo.id ? '<span class="badge pri">Actual</span>' : ''}${p.cerrado ? '<span class="badge">Cerrado</span>' : '<span class="badge ok">Abierto</span>'}</li>`).join('')}</ul>
      <button class="btn sec block mt" data-act="nuevoPeriodoManual">＋ Crear otro periodo</button>`);
  },
  selPeriodo: (d) => run(async () => {
    localStorage.setItem('junta_periodo', d.id);
    S.periodo = S.periodos.find((p) => p.id === Number(d.id));
    S.reunionSel = null;
    closeSheet();
    await refresh();
  }),
  nuevoPeriodoManual: () => {
    if (!confirm('Normalmente el nuevo periodo se crea solo al cerrar el año (en “Reparto y cierre”). ¿Crear uno vacío de todas formas?')) return false;
    closeSheet();
    $('#tabs').hidden = true;
    renderNuevoPeriodo(false);
  },
  exportar: () => run(async () => {
    const tablas = ['periodos', 'socios', 'reuniones', 'aportes', 'multas', 'prestamos', 'cuotas', 'movimientos'];
    const out = { exportado: new Date().toISOString() };
    for (const t of tablas) out[t] = await q(sb.from(t).select('*'));
    const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `junta-respaldo-${hoy()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }, 'Respaldo descargado'),
  salir: async () => {
    if (!confirm('¿Cerrar sesión?')) return false;
    await sb.auth.signOut();
    location.reload();
  },
};

boot();
