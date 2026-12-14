/**
 * CUMPLIMIENTO TÉCNICO · FLENI ESCOBAR — Servidor (Google Apps Script) · v2
 * Higiene y Seguridad — Lic. Nicolás Brizuela
 *
 * Este script es el servidor de la app (publicada en GitHub Pages).
 * Usa la MISMA planilla y la MISMA carpeta de Drive que la web anterior: no hay que volver a cargar datos.
 *
 * Instalación (detalle en el instructivo):
 *   1) Pegá este archivo en un proyecto nuevo de Apps Script (cuenta flenihigieneyseguridad@gmail.com) y guardá.
 *   2) Ejecutá instalar() una vez: encuentra la planilla, revisa las columnas y activa los avisos.
 *   3) Implementar → Nueva implementación → Aplicación web → Ejecutar como: Yo · Acceso: Cualquier persona.
 *   4) Copiá la URL que termina en /exec y pegala en la app (archivo index.html, constante API_URL).
 *   Cada vez que cambies este código: Implementar → Administrar implementaciones → editar → Versión nueva.
 */

// ===================== CONFIGURACIÓN =====================
const VERSION = '2.2.0';
const CARPETA_RAIZ_ID = '1zhGKQ03UQ300YvbeFsWZ3W9Ie2YHyLOQ';   // carpeta "Cumplimiento tecnico" en Drive
const SHEETS_ID_MANUAL = '';                                  // opcional: ID de la planilla, si instalar() no la encuentra sola
const NOMBRE_SHEETS = 'Cumplimiento técnico - FLENI Escobar (base de datos)';
const ZONA = 'America/Argentina/Buenos_Aires';
const SESION_DIAS = 30;          // duración de la sesión en cada dispositivo
const CODIGO_SEG = 10 * 60;      // validez del código por mail
const MAX_FALLOS = 5;            // intentos de clave antes de bloquear
const BLOQUEO_MIN = 15;
const MAX_SUBIDA_MB = 20;        // tamaño máximo de un archivo subido desde la app
const MAX_VER_MB = 15;           // tamaño máximo de un archivo para verlo en la app
const CARPETA_NC = '_No conformidades';

const HOJAS = {
  Temas: ['id', 'rubro', 'tema', 'sector', 'frecuencia', 'dias', 'norma', 'norma_verificada', 'riesgo', 'responsable', 'proveedor',
          'aviso1', 'aviso2', 'aviso3', 'avisar_a', 'activo', 'exigible_desde', 'carpeta', 'subcarpeta_anio', 'carpeta_nueva', 'notas'],
  Registros: ['n', 'tema_id', 'tipo', 'fecha', 'anio', 'cantidad', 'proveedor', 'certificado', 'resultado', 'ruta', 'link', 'archivo',
              'observaciones', 'cargado_por', 'fecha_carga'],
  NoConformidades: ['id', 'fecha', 'tema_id', 'hallazgo', 'origen', 'accion', 'responsable', 'compromiso', 'estado', 'cierre', 'evidencia'],
  Usuarios: ['mail', 'nombre', 'rol', 'activo', 'salt', 'hash', 'fallos', 'bloqueo_hasta'],
  Actividad: ['fecha_hora', 'usuario', 'accion', 'detalle'],
  Config: ['clave', 'valor']
};
const FREC = { Quincenal: 15, Mensual: 30, Bimensual: 60, Trimestral: 90, Cuatrimestral: 120, Semestral: 182, Anual: 365, Bienal: 730, 'Sin vencimiento': 0 };
const TIPOS = ['Realizado', 'Realizado sin documento', 'No realizado'];

// ===================== PUERTA DE LA APP =====================
function doGet() { return json_({ ok: true, app: 'cumplimiento-tecnico', version: VERSION }); }

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (x) { return json_({ ok: false, error: 'Pedido inválido.' }); }
  const fn = API[req && req.accion];
  if (!fn) return json_({ ok: false, error: 'Acción desconocida.' });
  try {
    return json_({ ok: true, data: fn(req) });
  } catch (err) {
    const m = String((err && err.message) || err);
    return json_({ ok: false, error: m === 'SESION' ? 'Tu sesión venció. Ingresá de nuevo.' : m, sesion: m === 'SESION' });
  }
}
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

const API = {
  ping: () => ({ version: VERSION, hoy: hoy_() }),
  auth_inicio: r => authInicio_(r.mail),
  auth_olvide: r => authOlvide_(r.mail),
  auth_codigo: r => authCodigo_(r.mail, r.codigo),
  auth_nueva_clave: r => authNuevaClave_(r.permiso, r.clave, r.disp),
  auth_clave: r => authClave_(r.mail, r.clave, r.disp),
  auth_salir: r => authSalir_(r.token),
  datos: r => datos_(r.token),
  guardar_registro: r => guardarRegistro_(r),
  vincular: r => vincular_(r),
  editar_registro: r => editarRegistro_(r),
  borrar_registro: r => borrarRegistro_(r),
  doc: r => doc_(r),
  listar: r => listar_(r),
  guardar_nc: r => guardarNC_(r),
  guardar_tema: r => guardarTema_(r),
  guardar_usuario: r => guardarUsuario_(r),
  reset_clave: r => resetClave_(r),
  guardar_avisos: r => guardarAvisos_(r),
  enviar_avisos_ahora: r => { sesion_(r.token, true); return enviarAvisos(); },
  guardar_config: r => guardarConfig_(r)
};

// ===================== BASE DE DATOS (Sheets) =====================
let SS_ = null;
function ss_() {
  if (SS_) return SS_;
  const id = SHEETS_ID_MANUAL || PropertiesService.getScriptProperties().getProperty('SHEETS_ID');
  if (!id) throw new Error('Falta ejecutar instalar() en el editor de Apps Script.');
  SS_ = SpreadsheetApp.openById(id);
  return SS_;
}
function hoja_(n) { const sh = ss_().getSheetByName(n); if (!sh) throw new Error('Falta la hoja ' + n + ' en la planilla.'); return sh; }
function encab_(sh) {
  const c = sh.getLastColumn();
  const H = c ? sh.getRange(1, 1, 1, c).getValues()[0].map(h => String(h).trim()) : [];
  // Si el encabezado de la columna clave (ej. "id" en Temas) se borró o cambió, se toma la columna A como clave.
  const k = HOJAS[sh.getName()] && HOJAS[sh.getName()][0];
  if (k && H.length && H.indexOf(k) < 0 && HOJAS[sh.getName()].indexOf(H[0]) < 0) H[0] = k;
  return H;
}
function norm_(v) {
  if (v instanceof Date) {
    const hm = Utilities.formatDate(v, ZONA, 'HH:mm');
    return Utilities.formatDate(v, ZONA, hm === '00:00' ? 'yyyy-MM-dd' : 'yyyy-MM-dd HH:mm');
  }
  return v === null || v === undefined ? '' : v;
}
function leer_(n) {
  const sh = hoja_(n), lr = sh.getLastRow();
  if (lr < 2) return [];
  const H = encab_(sh), V = sh.getRange(2, 1, lr - 1, H.length).getValues();
  return V.filter(r => r.some(c => c !== '' && c !== null)).map(r => {
    const o = {};
    H.forEach((h, i) => { if (h) o[h] = norm_(r[i]); });
    return o;
  });
}
function filaDe_(sh, H, col, val) {
  const c = H.indexOf(col) + 1, lr = sh.getLastRow();
  if (c < 1 || lr < 2) return -1;
  const vals = sh.getRange(2, c, lr - 1, 1).getValues();
  for (let i = 0; i < vals.length; i++) if (String(norm_(vals[i][0])).toLowerCase() === String(val).toLowerCase()) return i + 2;
  return -1;
}
function agregar_(n, o) { const sh = hoja_(n), H = encab_(sh); sh.appendRow(H.map(h => (h in o ? o[h] : ''))); }
function actualizar_(n, col, val, o) {
  const sh = hoja_(n), H = encab_(sh), f = filaDe_(sh, H, col, val);
  if (f < 0) throw new Error('No se encontró ' + val + ' en ' + n + '.');
  const rg = sh.getRange(f, 1, 1, H.length), cur = rg.getValues()[0];
  H.forEach((h, i) => { if (h in o) cur[i] = o[h]; });
  rg.setValues([cur]);
}
function borrar_(n, col, val) { const sh = hoja_(n), f = filaDe_(sh, encab_(sh), col, val); if (f > 0) sh.deleteRow(f); }
function texto_(v) { v = String(v == null ? '' : v).trim(); return /^[0-9+\-=]/.test(v) ? "'" + v : v; }   // evita que Sheets lo convierta
function cfg_(k) { const r = leer_('Config').find(x => x.clave === k); return r ? r.valor : ''; }
function setCfg_(k, v) { if (leer_('Config').some(x => x.clave === k)) actualizar_('Config', 'clave', k, { valor: v }); else agregar_('Config', { clave: k, valor: v }); }
function hoy_() { return Utilities.formatDate(new Date(), ZONA, 'yyyy-MM-dd'); }
function ahora_() { return Utilities.formatDate(new Date(), ZONA, 'yyyy-MM-dd HH:mm'); }
function log_(usuario, accion, detalle) { try { agregar_('Actividad', { fecha_hora: ahora_(), usuario: usuario, accion: accion, detalle: detalle || '' }); } catch (e) {} }
function conLock_(fn) { const l = LockService.getScriptLock(); l.waitLock(25000); try { return fn(); } finally { l.releaseLock(); } }
function fechaOk_(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')); }

// ===================== INGRESO Y SESIONES =====================
const cache_ = () => CacheService.getScriptCache();
const props_ = () => PropertiesService.getScriptProperties();
// Igual que la web anterior: las claves ya creadas siguen sirviendo.
function hash_(salt, pw) {
  let h = salt + '|' + pw;
  for (let i = 0; i < 500; i++) h = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h + salt));
  return h;
}
function usuario_(mail) { const m = String(mail || '').trim().toLowerCase(); return leer_('Usuarios').find(u => String(u.mail).toLowerCase() === m && u.activo !== 'No'); }
function publico_(u) { return { mail: u.mail, nombre: u.nombre, rol: u.rol }; }
function sesKey_(token) { return 'ses_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(token))).slice(0, 40); }
function nuevaSesion_(u, disp) {
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  props_().setProperty(sesKey_(token), JSON.stringify({ mail: u.mail, exp: Date.now() + SESION_DIAS * 864e5, disp: String(disp || '').slice(0, 80) }));
  limpiarSesiones_();
  return { token: token, user: publico_(u), dias: SESION_DIAS };
}
function sesion_(token, soloAdmin) {
  if (!token) throw new Error('SESION');
  const k = sesKey_(token), raw = props_().getProperty(k);
  if (!raw) throw new Error('SESION');
  const s = JSON.parse(raw);
  if (s.exp < Date.now()) { props_().deleteProperty(k); throw new Error('SESION'); }
  const u = usuario_(s.mail);
  if (!u) { props_().deleteProperty(k); throw new Error('SESION'); }
  if (soloAdmin && u.rol !== 'Administrador') throw new Error('Solo el administrador puede hacer esto.');
  return u;
}
function limpiarSesiones_() {
  const all = props_().getProperties();
  Object.keys(all).forEach(k => {
    if (k.indexOf('ses_') !== 0) return;
    try { if (JSON.parse(all[k]).exp < Date.now()) props_().deleteProperty(k); } catch (e) { props_().deleteProperty(k); }
  });
}
function cerrarSesionesDe_(mail) {
  const all = props_().getProperties(), m = String(mail).toLowerCase();
  Object.keys(all).forEach(k => { if (k.indexOf('ses_') === 0) { try { if (String(JSON.parse(all[k]).mail).toLowerCase() === m) props_().deleteProperty(k); } catch (e) {} } });
}
function mandarCodigo_(u) {
  const c = cache_(), m = String(u.mail).toLowerCase();
  if (c.get('envio:' + m)) throw new Error('Ya te mandamos un código hace instantes. Esperá un minuto.');
  const code = String(Math.floor(100000 + Math.random() * 900000));
  c.put('cod:' + m, JSON.stringify({ code: code, intentos: 0 }), CODIGO_SEG);
  c.put('envio:' + m, '1', 60);
  MailApp.sendEmail({
    to: u.mail, subject: 'Código de ingreso · Cumplimiento técnico Escobar', name: 'Cumplimiento técnico · HyS FLENI Escobar',
    htmlBody: '<p>Hola ' + u.nombre + ',</p><p>Tu código para ingresar es: <b style="font-size:22px;letter-spacing:3px">' + code +
      '</b></p><p>Vence en 10 minutos. Si no lo pediste, ignorá este mail.</p><p>Higiene y Seguridad · FLENI Escobar</p>'
  });
}
function authInicio_(mail) {
  const u = usuario_(mail);
  if (!u) throw new Error('Ese mail no está autorizado. Pedile acceso al administrador.');
  if (u.hash) return { paso: 'clave', nombre: u.nombre };
  mandarCodigo_(u);
  return { paso: 'codigo', modo: 'alta', nombre: u.nombre };
}
function authOlvide_(mail) {
  const u = usuario_(mail);
  if (!u) throw new Error('Ese mail no está autorizado.');
  mandarCodigo_(u);
  return { paso: 'codigo', modo: 'cambio' };
}
function authCodigo_(mail, codigo) {
  const u = usuario_(mail);
  if (!u) throw new Error('Ese mail no está autorizado.');
  const m = String(u.mail).toLowerCase(), c = cache_(), raw = c.get('cod:' + m);
  if (!raw) throw new Error('El código venció. Pedí uno nuevo.');
  const o = JSON.parse(raw);
  if (String(codigo).trim() !== o.code) {
    o.intentos++;
    if (o.intentos >= 5) { c.remove('cod:' + m); throw new Error('Demasiados intentos. Pedí un código nuevo.'); }
    c.put('cod:' + m, JSON.stringify(o), CODIGO_SEG);
    throw new Error('Código incorrecto.');
  }
  c.remove('cod:' + m);
  const permiso = Utilities.getUuid();
  c.put('perm:' + permiso, u.mail, CODIGO_SEG);
  return { paso: 'nueva', permiso: permiso };
}
function authNuevaClave_(permiso, clave, disp) {
  const mail = permiso && cache_().get('perm:' + permiso);
  if (!mail) throw new Error('El permiso venció. Empezá de nuevo.');
  if (String(clave || '').length < 8) throw new Error('La clave tiene que tener al menos 8 caracteres.');
  return conLock_(() => {
    const u = usuario_(mail);
    if (!u) throw new Error('Ese mail no está autorizado.');
    const salt = Utilities.getUuid();
    actualizar_('Usuarios', 'mail', u.mail, { salt: salt, hash: hash_(salt, clave), fallos: 0, bloqueo_hasta: '' });
    cache_().remove('perm:' + permiso);
    log_(u.nombre, 'Creó o cambió su clave', 'app');
    return nuevaSesion_(u, disp);
  });
}
function authClave_(mail, clave, disp) {
  return conLock_(() => {
    const u = usuario_(mail);
    if (!u) throw new Error('Ese mail no está autorizado.');
    if (!u.hash) throw new Error('Todavía no creaste tu clave. Tocá "Olvidé mi clave".');
    if ((+u.bloqueo_hasta || 0) > Date.now()) throw new Error('Cuenta bloqueada por intentos fallidos. Probá en unos minutos.');
    if (hash_(u.salt, clave) !== u.hash) {
      const f = (+u.fallos || 0) + 1;
      if (f >= MAX_FALLOS) {
        actualizar_('Usuarios', 'mail', u.mail, { fallos: 0, bloqueo_hasta: Date.now() + BLOQUEO_MIN * 60000 });
        log_(u.nombre, 'Bloqueo por intentos fallidos');
        throw new Error(MAX_FALLOS + ' intentos fallidos: la cuenta queda bloqueada ' + BLOQUEO_MIN + ' minutos.');
      }
      actualizar_('Usuarios', 'mail', u.mail, { fallos: f });
      throw new Error('Clave incorrecta. Te quedan ' + (MAX_FALLOS - f) + ' intentos.');
    }
    if (+u.fallos) actualizar_('Usuarios', 'mail', u.mail, { fallos: 0 });
    log_(u.nombre, 'Ingreso', 'app · ' + String(disp || '').slice(0, 40));
    return nuevaSesion_(u, disp);
  });
}
function authSalir_(token) {
  if (!token) return true;
  const k = sesKey_(token), raw = props_().getProperty(k);
  if (raw) { props_().deleteProperty(k); const u = usuario_(JSON.parse(raw).mail); if (u) log_(u.nombre, 'Salida', 'app'); }
  return true;
}

// ===================== DATOS PARA LA APP =====================
function datos_(token) {
  const u = sesion_(token), adm = u.rol === 'Administrador';
  return {
    version: VERSION,
    user: publico_(u),
    hoy: hoy_(),
    temas: leer_('Temas').map(t => Object.assign(t, { id: String(t.id).trim() })),
    regs: leer_('Registros').map(r => Object.assign(r, { tema_id: String(r.tema_id).trim() })),
    ncs: leer_('NoConformidades'),
    users: leer_('Usuarios').filter(x => adm || x.activo !== 'No').map(x => adm
      ? { mail: x.mail, nombre: x.nombre, rol: x.rol, activo: x.activo || 'Sí', clave: x.hash ? 'Creada' : 'Pendiente', bloqueada: (+x.bloqueo_hasta || 0) > Date.now() }
      : { nombre: x.nombre, rol: x.rol }),
    cfg: { avisos: configAvisos_(), url_app: cfg_('url_app') },
    log: adm ? leer_('Actividad').slice(-300).reverse() : []
  };
}

// ===================== DRIVE =====================
function raiz_() { return DriveApp.getFolderById(CARPETA_RAIZ_ID); }
function carpeta_(ruta, crear) {
  let f = raiz_();
  for (const parte of String(ruta || '').split('/').map(s => s.trim()).filter(Boolean)) {
    const it = f.getFoldersByName(parte);
    if (it.hasNext()) f = it.next();
    else if (crear) f = f.createFolder(parte);
    else return null;
  }
  return f;
}
function destino_(t, anio) {
  const sub = String(t.subcarpeta_anio || '{AÑO}').trim();   // vacío = subcarpeta con el año, como en la web anterior
  return t.carpeta + '/' + sub.replace('{AÑO}', anio);
}
// Ruta relativa a la raíz, o null si la carpeta no está dentro de "Cumplimiento tecnico".
function rutaRel_(folder) {
  const partes = [];
  let f = folder;
  for (let i = 0; i < 15 && f; i++) {
    if (f.getId() === CARPETA_RAIZ_ID) return partes.reverse().join('/');
    partes.push(f.getName());
    const it = f.getParents();
    f = it.hasNext() ? it.next() : null;
  }
  return null;
}
function carpetaDeArchivo_(file) {
  const it = file.getParents();
  while (it.hasNext()) { const p = it.next(); if (rutaRel_(p) !== null) return p; }
  return null;
}
function archivoPermitido_(id) {
  let file;
  try { file = DriveApp.getFileById(id); } catch (e) { throw new Error('No se encontró el archivo.'); }
  const p = carpetaDeArchivo_(file);
  if (!p) throw new Error('Ese archivo no está dentro de la carpeta de cumplimiento.');
  return { file: file, carpeta: p };
}
function limpiarNombre_(s) { return String(s).replace(/[\\/:*?"<>|#%]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120); }
// Renombra un archivo de Drive conservando su extensión.
function renombrar_(file, nombre) {
  const ext = (file.getName().match(/\.[a-z0-9]{2,5}$/i) || [''])[0];
  const base = limpiarNombre_(String(nombre).replace(/\.[a-z0-9]{2,5}$/i, ''));
  if (!base) return file.getName();
  const nuevo = base + ext;
  if (nuevo !== file.getName()) file.setName(nuevo);
  return nuevo;
}
function subir_(archivo, ruta, nombreBase) {
  const bytes = Utilities.base64Decode(archivo.b64);
  if (bytes.length > MAX_SUBIDA_MB * 1024 * 1024) throw new Error('El archivo supera ' + MAX_SUBIDA_MB + ' MB. Subilo directo a Drive y elegilo desde la app.');
  const ext = (String(archivo.nombre || '').match(/\.[a-z0-9]{2,5}$/i) || ['.pdf'])[0].toLowerCase();
  const f = carpeta_(ruta, true).createFile(Utilities.newBlob(bytes, archivo.mime || 'application/pdf', limpiarNombre_(nombreBase) + ext));
  return { id: f.getId(), nombre: f.getName() };
}

// ===================== REGISTROS =====================
function guardarRegistro_(r) {
  const u = sesion_(r.token), reg = r.reg || {};
  if (r.cid) { const prev = cache_().get('cid:' + r.cid); if (prev) return { n: +prev, repetido: true }; }
  const t = leer_('Temas').find(x => String(x.id).trim() === String(reg.tema_id).trim());
  if (!t) throw new Error('Tema inexistente.');
  if (TIPOS.indexOf(reg.tipo) < 0) throw new Error('Tipo inválido.');
  if (reg.fecha && !fechaOk_(reg.fecha)) throw new Error('Fecha inválida.');
  if (reg.fecha && reg.fecha > hoy_()) throw new Error('La fecha no puede ser futura.');
  const anio = reg.fecha ? reg.fecha.slice(0, 4) : String(+reg.anio || '');
  if (!/^\d{4}$/.test(anio)) throw new Error('Poné la fecha de ejecución o, si no la sabés, el año.');
  if (reg.tipo === 'Realizado' && !r.archivo && !r.drive_id) throw new Error('Falta el documento.');
  let link = '', nombre = '', ruta = '';
  if (r.archivo) {
    ruta = destino_(t, anio);
    const s = subir_(r.archivo, ruta, r.nombre_archivo || (reg.fecha || anio) + ' ' + t.tema);
    link = 'file:' + s.id; nombre = s.nombre;
  } else if (r.drive_id) {
    const p = archivoPermitido_(r.drive_id);
    const antes = p.file.getName();
    nombre = r.nombre_archivo ? renombrar_(p.file, r.nombre_archivo) : antes;
    if (nombre !== antes) log_(u.nombre, 'Renombró archivo', antes + ' → ' + nombre);
    link = 'file:' + p.file.getId(); ruta = rutaRel_(p.carpeta);
  }
  return conLock_(() => {
    const n = leer_('Registros').reduce((m, x) => Math.max(m, +x.n || 0), 0) + 1;
    agregar_('Registros', {
      n: n, tema_id: t.id, tipo: reg.tipo, fecha: reg.fecha || '', anio: reg.fecha ? '' : +anio, cantidad: +reg.cantidad > 1 ? +reg.cantidad : '',
      proveedor: reg.proveedor || '', certificado: texto_(reg.certificado), resultado: reg.resultado || '', ruta: ruta, link: link, archivo: nombre,
      observaciones: reg.observaciones || '', cargado_por: u.nombre, fecha_carga: ahora_()
    });
    log_(u.nombre, 'Cargó registro', t.id + ' · ' + (reg.fecha || anio) + ' · ' + reg.tipo + (nombre ? ' · ' + nombre : ''));
    if (r.cid) cache_().put('cid:' + r.cid, String(n), 21600);
    return { n: n };
  });
}
// Cambiar el archivo vinculado a un registro (lo puede hacer cualquier usuario).
function vincular_(r) {
  const u = sesion_(r.token);
  if (r.cid) { const prev = cache_().get('cid:' + r.cid); if (prev) return { n: +prev, repetido: true }; }
  const reg = leer_('Registros').find(x => String(x.n) === String(r.n));
  if (!reg) throw new Error('Registro inexistente.');
  const t = leer_('Temas').find(x => String(x.id).trim() === String(reg.tema_id).trim()) || { carpeta: '', tema: reg.tema_id };
  let link, nombre, ruta;
  if (r.archivo) {
    const f0 = r.fecha || reg.fecha || reg.anio;
    ruta = destino_(t, String(f0).slice(0, 4));
    const s = subir_(r.archivo, ruta, r.nombre_archivo || f0 + ' ' + t.tema);
    link = 'file:' + s.id; nombre = s.nombre;
  } else if (r.drive_id) {
    const p = archivoPermitido_(r.drive_id);
    const antes = p.file.getName();
    nombre = r.nombre_archivo ? renombrar_(p.file, r.nombre_archivo) : antes;
    if (nombre !== antes) log_(u.nombre, 'Renombró archivo', antes + ' → ' + nombre);
    link = 'file:' + p.file.getId(); ruta = rutaRel_(p.carpeta);
  } else throw new Error('Elegí un archivo.');
  if (r.fecha && !fechaOk_(r.fecha)) throw new Error('Fecha inválida.');
  if (r.fecha && r.fecha > hoy_()) throw new Error('La fecha no puede ser futura.');
  return conLock_(() => {
    const cambios = { link: link, archivo: nombre, ruta: ruta };
    if (reg.tipo !== 'Realizado') cambios.tipo = 'Realizado';          // "sin documento" o "no realizado" pasan a realizado
    if (r.fecha) { cambios.fecha = r.fecha; cambios.anio = ''; }
    if ('observaciones' in r) cambios.observaciones = String(r.observaciones || '');
    actualizar_('Registros', 'n', reg.n, cambios);
    log_(u.nombre, reg.tipo === 'Realizado' ? 'Cambió documento' : 'Cargó documento (antes: ' + reg.tipo + ')', reg.tema_id + ' · registro ' + reg.n + ' · ' + nombre);
    if (r.cid) cache_().put('cid:' + r.cid, String(reg.n), 21600);
    return { n: reg.n };
  });
}
function editarRegistro_(r) {
  const u = sesion_(r.token, true), c = r.campos || {};
  if (c.tipo && TIPOS.indexOf(c.tipo) < 0) throw new Error('Tipo inválido.');
  if (c.fecha && !fechaOk_(c.fecha)) throw new Error('Fecha inválida.');
  const ok = ['tipo', 'fecha', 'anio', 'cantidad', 'proveedor', 'certificado', 'resultado', 'observaciones'], o = {};
  ok.forEach(k => { if (k in c) o[k] = k === 'certificado' ? texto_(c[k]) : c[k]; });
  if (o.fecha) o.anio = '';
  return conLock_(() => { actualizar_('Registros', 'n', r.n, o); log_(u.nombre, 'Corrigió registro', String(r.n)); return true; });
}
function borrarRegistro_(r) {
  const u = sesion_(r.token, true);
  return conLock_(() => {
    const reg = leer_('Registros').find(x => String(x.n) === String(r.n));
    if (!reg) throw new Error('Registro inexistente.');
    borrar_('Registros', 'n', reg.n);
    log_(u.nombre, 'Borró registro', reg.tema_id + ' · ' + (reg.fecha || reg.anio) + (reg.archivo ? ' · el archivo queda en Drive: ' + reg.archivo : ''));
    return true;
  });
}

// ===================== DOCUMENTOS =====================
function doc_(r) {
  const u = sesion_(r.token);
  const ref = String(r.ref || ''), m = ref.match(/^(file|folder):(.+)$/);
  if (!m) throw new Error('Este registro no tiene documento vinculado.');
  if (m[1] === 'folder') return { carpeta: listar_({ token: r.token, folder_id: m[2] }) };
  const p = archivoPermitido_(m[2]), f = p.file;
  if (f.getSize() > MAX_VER_MB * 1024 * 1024) throw new Error('El archivo pesa más de ' + MAX_VER_MB + ' MB y no se puede abrir desde la app. Abrilo desde Drive.');
  const g = String(f.getMimeType()).indexOf('application/vnd.google-apps') === 0;
  const blob = g ? f.getAs('application/pdf') : f.getBlob();
  log_(u.nombre, 'Abrió documento', f.getName());
  return { nombre: f.getName() + (g ? '.pdf' : ''), mime: blob.getContentType(), b64: Utilities.base64Encode(blob.getBytes()) };
}
// Navegador de la carpeta de Drive (para elegir documentos que ya existen).
function listar_(r) {
  sesion_(r.token);
  const raiz = raiz_();
  if (r.q && String(r.q).trim().length >= 2) {
    const q = String(r.q).trim().replace(/['\\]/g, ' ');
    const out = { q: q, ruta: [], carpetas: [], archivos: [] };
    const fi = raiz.searchFiles('title contains \'' + q + '\' and trashed = false');
    while (fi.hasNext() && out.archivos.length < 40) {
      const f = fi.next(), c = carpetaDeArchivo_(f);
      if (c) out.archivos.push(infoArchivo_(f, rutaRel_(c)));
    }
    const fo = raiz.searchFolders('title contains \'' + q + '\' and trashed = false');
    while (fo.hasNext() && out.carpetas.length < 20) {
      const f = fo.next(), rr = rutaRel_(f);
      if (rr !== null) out.carpetas.push({ id: f.getId(), nombre: f.getName(), ruta: rr });
    }
    return out;
  }
  let f = raiz;
  if (!r.folder_id && r.ruta) f = carpeta_(r.ruta, false) || raiz;   // arranca en la carpeta del tema, si existe
  if (r.folder_id) { f = DriveApp.getFolderById(r.folder_id); if (rutaRel_(f) === null) throw new Error('Esa carpeta no está dentro de la carpeta de cumplimiento.'); }
  const rel = rutaRel_(f), ruta = [{ id: CARPETA_RAIZ_ID, nombre: 'Cumplimiento tecnico' }];
  if (rel) {
    let acc = raiz;
    rel.split('/').forEach(p => { const it = acc.getFoldersByName(p); if (it.hasNext()) { acc = it.next(); ruta.push({ id: acc.getId(), nombre: p }); } });
  }
  const carpetas = [], archivos = [];
  const ci = f.getFolders(); while (ci.hasNext() && carpetas.length < 300) { const c = ci.next(); carpetas.push({ id: c.getId(), nombre: c.getName() }); }
  const ai = f.getFiles(); while (ai.hasNext() && archivos.length < 300) archivos.push(infoArchivo_(ai.next(), rel));
  carpetas.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  archivos.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  return { id: f.getId(), ruta: ruta, carpetas: carpetas, archivos: archivos };
}
function infoArchivo_(f, ruta) {
  return { id: f.getId(), nombre: f.getName(), mime: f.getMimeType(), kb: Math.round(f.getSize() / 1024),
           fecha: Utilities.formatDate(f.getLastUpdated(), ZONA, 'yyyy-MM-dd'), ruta: ruta || '' };
}

// ===================== NO CONFORMIDADES =====================
function guardarNC_(r) {
  const u = sesion_(r.token), adm = u.rol === 'Administrador', n = r.nc || {};
  if (r.cid) { const prev = cache_().get('cid:' + r.cid); if (prev) return { id: prev, repetido: true }; }
  if (!n.tema_id || !n.hallazgo) throw new Error('Elegí el tema y describí el hallazgo.');
  if (n.estado === 'Cerrada' && !adm) throw new Error('El cierre lo hace el administrador.');
  if (n.compromiso && n.fecha && n.compromiso < n.fecha) throw new Error('La fecha compromiso no puede ser anterior a la detección.');
  return conLock_(() => {
    const L = leer_('NoConformidades');
    const prev = n.id ? L.find(x => x.id === n.id) : null;
    if (n.id && !prev) throw new Error('No conformidad inexistente.');
    if (prev && prev.estado === 'Cerrada' && !adm) throw new Error('Una no conformidad cerrada solo la edita el administrador.');
    const id = prev ? prev.id : 'NC-' + String(L.reduce((m, x) => Math.max(m, +String(x.id).replace(/\D/g, '') || 0), 0) + 1).padStart(3, '0');
    let origen = n.origen != null ? n.origen : (prev ? prev.origen : ''), evid = n.evidencia != null ? n.evidencia : (prev ? prev.evidencia : '');
    if (r.archivo_origen) origen = 'file:' + subir_(r.archivo_origen, CARPETA_NC, id + ' hallazgo').id;
    if (r.archivo_evidencia) evid = 'file:' + subir_(r.archivo_evidencia, CARPETA_NC, id + ' evidencia').id;
    if (n.estado === 'Cerrada' && (!n.cierre || !evid)) throw new Error('Para cerrar, poné la fecha de cierre y la evidencia.');
    const fila = { id: id, fecha: n.fecha || (prev ? prev.fecha : hoy_()), tema_id: n.tema_id, hallazgo: n.hallazgo, origen: origen,
      accion: n.accion || '', responsable: n.responsable || '', compromiso: n.compromiso || '', estado: n.estado || 'Abierta',
      cierre: n.cierre || '', evidencia: evid };
    if (prev) actualizar_('NoConformidades', 'id', id, fila); else agregar_('NoConformidades', fila);
    log_(u.nombre, prev ? (fila.estado === 'Cerrada' && prev.estado !== 'Cerrada' ? 'Cerró no conformidad' : 'Editó no conformidad') : 'Abrió no conformidad', id + ' · ' + n.tema_id);
    if (r.cid) cache_().put('cid:' + r.cid, id, 21600);
    return { id: id };
  });
}

// ===================== TEMAS =====================
function guardarTema_(r) {
  const u = sesion_(r.token, true), o = r.tema || {};
  o.id = String(o.id || '').trim();
  if (!o.id || !o.tema || !o.rubro || !o.carpeta) throw new Error('Completá ID, rubro, tema y carpeta.');
  if (o.frecuencia && !(o.frecuencia in FREC) && !(+o.dias > 0)) throw new Error('Frecuencia desconocida: poné los días de vigencia.');
  return conLock_(() => {
    const ex = leer_('Temas').find(x => x.id === o.id);
    if (r.nuevo && ex) throw new Error('Ya existe un tema con ese ID.');
    if (!r.nuevo && !ex) throw new Error('Tema inexistente.');
    const fila = {};
    HOJAS.Temas.forEach(k => { if (k in o) fila[k] = o[k]; });
    if (o.frecuencia in FREC && !(+o.dias > 0 && o.frecuencia !== 'Sin vencimiento')) fila.dias = FREC[o.frecuencia];
    if (!fila.subcarpeta_anio) fila.subcarpeta_anio = '{AÑO}';
    fila.carpeta = String(o.carpeta).replace(/^\/+|\/+$/g, '');
    if (r.nuevo) { fila.carpeta_nueva = carpeta_(fila.carpeta, false) ? 'No' : 'Sí'; carpeta_(fila.carpeta, true); agregar_('Temas', fila); }
    else actualizar_('Temas', 'id', o.id, fila);
    log_(u.nombre, r.nuevo ? 'Creó tema' : 'Editó tema', o.id + ' · ' + o.tema);
    return true;
  });
}

// ===================== USUARIOS =====================
function guardarUsuario_(r) {
  const u = sesion_(r.token, true), mail = String(r.mail || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail) || !r.nombre) throw new Error('Poné nombre y un mail válido.');
  const rol = r.rol === 'Administrador' ? 'Administrador' : 'Carga', activo = r.activo === 'No' ? 'No' : 'Sí';
  return conLock_(() => {
    const ex = leer_('Usuarios').find(x => String(x.mail).toLowerCase() === mail);
    if (!ex) agregar_('Usuarios', { mail: mail, nombre: r.nombre, rol: rol, activo: activo, fallos: 0 });
    else {
      if (String(ex.mail).toLowerCase() === String(u.mail).toLowerCase() && (rol !== 'Administrador' || activo === 'No')) throw new Error('No podés quitarte el rol de administrador ni desactivarte.');
      actualizar_('Usuarios', 'mail', ex.mail, { nombre: r.nombre, rol: rol, activo: activo });
      if (activo === 'No') cerrarSesionesDe_(mail);
    }
    log_(u.nombre, ex ? 'Editó usuario' : 'Agregó usuario', mail + ' · ' + rol + ' · ' + activo);
    return true;
  });
}
function resetClave_(r) {
  const u = sesion_(r.token, true), mail = String(r.mail || '').trim().toLowerCase();
  return conLock_(() => {
    actualizar_('Usuarios', 'mail', mail, { salt: '', hash: '', fallos: 0, bloqueo_hasta: '' });
    cerrarSesionesDe_(mail);
    log_(u.nombre, 'Reseteó clave', mail);
    return true;
  });
}
function guardarConfig_(r) {
  const u = sesion_(r.token, true);
  if ('url_app' in r) setCfg_('url_app', String(r.url_app || '').trim());
  log_(u.nombre, 'Editó configuración', 'url_app');
  return true;
}

// ===================== ESTADOS (igual que en la app) =====================
function fechaEf_(r, hoy) { return r.fecha ? r.fecha : (r.anio + '-07-01' < hoy ? r.anio + '-07-01' : hoy); }
function estadoTema_(t, regs, hoy) {
  if (!(+t.dias > 0) || t.activo === 'No') return null;
  const L = regs.filter(r => String(r.tema_id).trim() === String(t.id).trim() && String(r.tipo).indexOf('Realizado') === 0 && (r.fecha || r.anio));
  L.sort((a, b) => fechaEf_(b, hoy).localeCompare(fechaEf_(a, hoy)) || (b.fecha ? 1 : 0) - (a.fecha ? 1 : 0) || (+b.n || 0) - (+a.n || 0));
  const last = L[0];
  if (!last) return { t: t, est: 'Sin registro' };
  const p = new Date(fechaEf_(last, hoy) + 'T12:00:00'); p.setDate(p.getDate() + +t.dias);
  const prox = Utilities.formatDate(p, ZONA, 'yyyy-MM-dd');
  const dr = Math.round((new Date(prox + 'T12:00:00') - new Date(hoy + 'T12:00:00')) / 864e5);
  const sinDoc = last.tipo === 'Realizado sin documento';
  const est = dr < 0 ? 'Vencido' : sinDoc ? 'Falta documento' : dr <= (+t.aviso1 || 30) ? 'Por vencer' : 'Vigente';
  return { t: t, prox: prox, dr: dr, est: est };
}

// ===================== AVISOS POR MAIL =====================
// "Omar" en avisar_a coincide con el usuario "Omar Russo" (y al revés); también por mail.
function coincide_(lista, u) {
  const nom = String(u.nombre || '').trim().toLowerCase(), mail = String(u.mail || '').trim().toLowerCase(), pri = nom.split(/\s+/)[0];
  return String(lista || '').toLowerCase().split(/[;,\n]/).map(x => x.trim()).filter(Boolean)
    .some(tk => tk === mail || tk === nom || tk === pri || nom.indexOf(tk) === 0 || tk.indexOf(nom) === 0);
}
const DIAS_SEM = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
function WD_() { return [null, ScriptApp.WeekDay.MONDAY, ScriptApp.WeekDay.TUESDAY, ScriptApp.WeekDay.WEDNESDAY, ScriptApp.WeekDay.THURSDAY,
  ScriptApp.WeekDay.FRIDAY, ScriptApp.WeekDay.SATURDAY, ScriptApp.WeekDay.SUNDAY]; }
function configAvisos_() {
  const dias = String(cfg_('avisos_dias') || '1,3,5').split(',').map(Number).filter(x => x >= 1 && x <= 7);
  const hora = cfg_('avisos_hora') === '' ? 9 : +cfg_('avisos_hora');
  return { dias: dias, hora: hora, ultimo: String(cfg_('avisos_ultimo') || ''), activo: ScriptApp.getProjectTriggers().some(x => x.getHandlerFunction() === 'enviarAvisos') };
}
function instalarAvisos() {
  const c = configAvisos_();
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'enviarAvisos').forEach(t => ScriptApp.deleteTrigger(t));
  c.dias.forEach(d => ScriptApp.newTrigger('enviarAvisos').timeBased().onWeekDay(WD_()[d]).atHour(c.hora).inTimezone(ZONA).create());
  Logger.log('Avisos: ' + (c.dias.length ? c.dias.map(d => DIAS_SEM[d]).join(', ') + ' a las ' + c.hora + ' h.' : 'desactivados.'));
  return configAvisos_();
}
function guardarAvisos_(r) {
  const u = sesion_(r.token, true);
  const dias = (r.dias || []).map(Number).filter(x => x >= 1 && x <= 7), hora = Math.max(0, Math.min(23, +r.hora || 0));
  setCfg_('avisos_dias', dias.join(','));
  setCfg_('avisos_hora', hora);
  const c = instalarAvisos();
  log_(u.nombre, 'Configuró avisos', dias.length ? dias.map(d => DIAS_SEM[d]).join(', ') + ' · ' + hora + ' h' : 'desactivados');
  return c;
}
const fmtD_ = s => s ? s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : '—';
// Cada persona recibe los temas donde figura en "avisar_a" (por nombre o mail); si un tema no tiene a nadie, va al administrador.
// El administrador recibe todo. También van las no conformidades con compromiso vencido.
function enviarAvisos() {
  asegurarHojaAnio_();
  const hoy = hoy_(), temas = leer_('Temas'), regs = leer_('Registros'), ncs = leer_('NoConformidades');
  const users = leer_('Usuarios').filter(u => u.activo !== 'No' && /@/.test(u.mail));
  const est = temas.map(t => estadoTema_(t, regs, hoy)).filter(Boolean);
  const alerta = est.filter(e => e.est === 'Vencido' || e.est === 'Falta documento' || e.est === 'Sin registro' || (e.est === 'Por vencer' && e.dr <= (+e.t.aviso1 || 30)));
  const pend = regs.filter(r => r.tipo === 'Realizado' && !r.fecha && !r.anio);
  const ncV = ncs.filter(n => n.estado !== 'Cerrada' && n.compromiso && n.compromiso < hoy);
  const url = cfg_('url_app');
  let enviados = 0;
  users.forEach(u => {
    const adm = u.rol === 'Administrador', nom = String(u.nombre).toLowerCase(), mail = String(u.mail).toLowerCase();
    const mio = t => coincide_(t.avisar_a, u);
    const L = alerta.filter(e => adm || mio(e.t));
    const N = ncV.filter(n => adm || coincide_(n.responsable, u));
    if (!L.length && !N.length) return;
    const orden = { 'Vencido': 0, 'Falta documento': 1, 'Por vencer': 2, 'Sin registro': 3 };
    L.sort((a, b) => orden[a.est] - orden[b.est] || (a.dr || 0) - (b.dr || 0));
    const col = { 'Vencido': '#b3261e', 'Falta documento': '#9a4d00', 'Por vencer': '#8a6d00', 'Sin registro': '#555' };
    const filas = L.map(e => '<tr><td style="color:' + col[e.est] + ';font-weight:700">' + e.est + '</td><td>' + e.t.tema + (e.t.sector ? ' <span style="color:#777">· ' + e.t.sector + '</span>' : '') +
      '</td><td>' + (e.prox ? fmtD_(e.prox) : '—') + '</td><td>' + (e.dr == null ? '' : e.dr < 0 ? 'hace ' + (-e.dr) + ' d' : 'en ' + e.dr + ' d') + '</td><td>' + (e.t.riesgo || '') + '</td></tr>').join('');
    const ncF = N.map(n => '<tr><td>' + n.id + '</td><td>' + (n.hallazgo || '') + '</td><td>' + (n.responsable || '') + '</td><td>' + fmtD_(n.compromiso) + '</td></tr>').join('');
    const css = 'border-collapse:collapse;font-family:Arial;font-size:13px';
    const html = '<p>Hola ' + u.nombre + ', este es el estado de cumplimiento técnico de la sede Escobar al ' + fmtD_(hoy) + '.</p>' +
      (L.length ? '<h3 style="color:#13242e">Temas que requieren atención (' + L.length + ')</h3><table border="1" cellpadding="6" style="' + css + '"><tr style="background:#13242e;color:#fff"><th>Estado</th><th>Tema</th><th>Próxima</th><th>Días</th><th>Riesgo</th></tr>' + filas + '</table>' : '') +
      (N.length ? '<h3 style="color:#13242e">No conformidades con compromiso vencido (' + N.length + ')</h3><table border="1" cellpadding="6" style="' + css + '"><tr style="background:#13242e;color:#fff"><th>N°</th><th>Hallazgo</th><th>Responsable</th><th>Compromiso</th></tr>' + ncF + '</table>' : '') +
      (adm && pend.length ? '<p>Hay ' + pend.length + ' registro(s) sin fecha de ejecución para completar.</p>' : '') +
      (url ? '<p><a href="' + url + '">Abrir la app de cumplimiento técnico</a></p>' : '') +
      '<p style="color:#777">Aviso automático · Higiene y Seguridad · FLENI Escobar</p>';
    MailApp.sendEmail({ to: u.mail, subject: 'Cumplimiento técnico Escobar · ' + L.length + ' tema(s) para atender · ' + fmtD_(hoy), htmlBody: html, name: 'Cumplimiento técnico · HyS FLENI Escobar' });
    enviados++;
  });
  setCfg_('avisos_ultimo', ahora_() + ' · ' + enviados + ' mail(s)');
  log_('Sistema', 'Envió avisos', enviados + ' mail(s)');
  return enviados;
}

// ===================== INSTALACIÓN (se ejecuta desde el editor) =====================
function instalar() {
  const p = props_();
  let id = SHEETS_ID_MANUAL || p.getProperty('SHEETS_ID');
  if (!id) {
    let it = raiz_().getFilesByName(NOMBRE_SHEETS);
    if (!it.hasNext()) it = DriveApp.getFilesByName(NOMBRE_SHEETS);
    if (!it.hasNext()) throw new Error('No encontré la planilla "' + NOMBRE_SHEETS + '". Copiá su ID en SHEETS_ID_MANUAL y volvé a ejecutar.');
    id = it.next().getId();
  }
  p.setProperty('SHEETS_ID', id);
  SS_ = null;
  const ss = ss_(), informe = ['Planilla: ' + ss.getName()];
  Object.keys(HOJAS).forEach(n => {
    let sh = ss.getSheetByName(n);
    if (!sh) { sh = ss.insertSheet(n); sh.getRange(1, 1, 1, HOJAS[n].length).setValues([HOJAS[n]]).setFontWeight('bold'); informe.push('Creé la hoja ' + n); return; }
    const real = String(sh.getRange(1, 1).getValue()).trim();
    if (real !== HOJAS[n][0] && encab_(sh)[0] === HOJAS[n][0]) { sh.getRange(1, 1).setValue(HOJAS[n][0]); informe.push(n + ': corregí el encabezado de la columna A ("' + real + '" → "' + HOJAS[n][0] + '")'); }
    const H = encab_(sh), faltan = HOJAS[n].filter(h => H.indexOf(h) < 0);
    if (faltan.length) { sh.getRange(1, H.length + 1, 1, faltan.length).setValues([faltan]).setFontWeight('bold'); informe.push(n + ': agregué columnas ' + faltan.join(', ')); }
  });
  informe.push('Temas: ' + leer_('Temas').length + ' · Registros: ' + leer_('Registros').length + ' · Usuarios: ' + leer_('Usuarios').length);
  informe.push('Carpeta raíz: ' + raiz_().getName());
  carpeta_(CARPETA_NC, true);
  asegurarHojaAnio_();
  const c = instalarAvisos();
  informe.push('Avisos: ' + (c.dias.length ? c.dias.map(d => DIAS_SEM[d]).join(', ') + ' a las ' + c.hora + ' h' : 'desactivados'));
  log_('Sistema', 'Instaló servidor v' + VERSION, '');
  Logger.log(informe.join('\n'));
  return informe.join('\n');
}
// Crea la solapa del año en curso copiando la fórmula de la solapa del año anterior (si existe).
function asegurarHojaAnio_() {
  try {
    const ss = ss_(), y = +hoy_().slice(0, 4);
    if (ss.getSheetByName(String(y))) return;
    const ant = ss.getSheetByName(String(y - 1));
    if (!ant) return;
    const f = ant.getRange(1, 1).getFormula();
    if (!f) return;
    const sh = ss.insertSheet(String(y), ss.getSheets().length);
    sh.getRange(1, 1).setFormula(f.split(String(y - 1)).join(String(y)));
  } catch (e) {}
}

// ===================== HERRAMIENTA: QUITAR VÍNCULOS (se ejecuta desde el editor) =====================
// Deja los registros sin documento vinculado para volver a vincularlos a mano desde la app.
// - No borra ningún archivo de Drive ni ningún registro: solo vacía link, archivo y ruta.
// - Los registros "Realizado" que pierden su documento pasan a "Realizado sin documento"
//   (en la app aparecen con el botón "Cargar documento"; al vincular, vuelven a "Realizado").
// - Antes de tocar nada hace una copia de la hoja Registros ("Registros respaldo AAAA-MM-DD HH.mm").
// - SOLO_AUTOMATICOS = true: solo los registros de la carga inicial (cargado por Claude / Gestor / Sistema).
//   false: todos, incluidos los que se cargaron a mano desde la app.
const SOLO_AUTOMATICOS = true;
function quitarVinculos() {
  const ss = ss_(), sh = hoja_('Registros');
  const copia = sh.copyTo(ss);
  copia.setName('Registros respaldo ' + Utilities.formatDate(new Date(), ZONA, 'yyyy-MM-dd HH.mm'));
  const auto = ['claude', 'gestor', 'sistema'];
  let n = 0;
  conLock_(() => {
    leer_('Registros').forEach(r => {
      if (!r.link && !r.archivo && !r.ruta) return;
      if (SOLO_AUTOMATICOS && auto.indexOf(String(r.cargado_por).trim().toLowerCase()) < 0) return;
      const c = { link: '', archivo: '', ruta: '' };
      if (r.tipo === 'Realizado') c.tipo = 'Realizado sin documento';
      actualizar_('Registros', 'n', r.n, c);
      n++;
    });
  });
  log_('Sistema', 'Quitó vínculos de documentos', n + ' registros' + (SOLO_AUTOMATICOS ? ' (solo carga inicial)' : ' (todos)') + ' · respaldo: ' + copia.getName());
  Logger.log('Listo: ' + n + ' registros quedaron sin documento.\nRespaldo: hoja "' + copia.getName() + '".');
  return n;
}

// ===================== HERRAMIENTA: EMPEZAR DE CERO (se ejecuta desde el editor) =====================
// Borra TODOS los registros (el historial) para arrancar la carga desde cero.
// - Quedan los temas, los usuarios, las no conformidades, la configuración y los avisos.
// - No toca ningún archivo de Drive.
// - Antes hace una copia de la hoja Registros ("Registros respaldo AAAA-MM-DD HH.mm") por si hay que recuperar algo.
function empezarDeCero() {
  const ss = ss_(), sh = hoja_('Registros');
  const nombre = 'Registros respaldo ' + Utilities.formatDate(new Date(), ZONA, 'yyyy-MM-dd HH.mm');
  sh.copyTo(ss).setName(nombre);
  const n = Math.max(0, sh.getLastRow() - 1);
  conLock_(() => { if (n) sh.deleteRows(2, n); });
  log_('Sistema', 'Empezó de cero', n + ' registros borrados · respaldo: ' + nombre);
  Logger.log('Listo: se borraron ' + n + ' registros. Los temas quedaron igual.\nRespaldo: hoja "' + nombre + '".');
  return n;
}
