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
const VERSION = '3.3.1';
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
const MAX_ZIP_MB = 45;           // tamaño máximo de un .zip para abrirlo en el servidor (límite de Google)
const CARPETA_NC = '_No conformidades';

const HOJAS = {
  Temas: ['id', 'rubro', 'tema', 'sector', 'frecuencia', 'dias', 'norma', 'norma_verificada', 'riesgo', 'responsable', 'proveedor',
          'aviso1', 'aviso2', 'aviso3', 'avisar_a', 'activo', 'exigible_desde', 'carpeta', 'subcarpeta_anio', 'carpeta_nueva', 'notas', 'por_equipo', 'tipo_equipo', 'edificios', 'frec_edificio'],
  Registros: ['n', 'tema_id', 'tipo', 'fecha', 'anio', 'cantidad', 'proveedor', 'certificado', 'resultado', 'ruta', 'link', 'archivo',
              'observaciones', 'cargado_por', 'fecha_carga', 'vence_el', 'adjuntos', 'equipos', 'grupo', 'edificio'],
  NoConformidades: ['id', 'fecha', 'tema_id', 'hallazgo', 'origen', 'accion', 'responsable', 'compromiso', 'estado', 'cierre', 'evidencia', 'edificio'],
  Usuarios: ['mail', 'nombre', 'rol', 'activo', 'salt', 'hash', 'fallos', 'bloqueo_hasta'],
  Actividad: ['fecha_hora', 'usuario', 'accion', 'detalle'],
  Config: ['clave', 'valor'],
  Gestiones: ['id', 'tema_id', 'estado', 'fecha_prevista', 'proveedor', 'monto', 'presupuesto_link', 'presupuesto_archivo', 'nota', 'extensiones',
              'creado_por', 'creado_el', 'cerrada_el', 'cerrada_por', 'cierre', 'edificio'],
  Notas: ['id', 'tema_id', 'fecha_hora', 'usuario', 'texto'],
  Equipos: ['id', 'tipo', 'nombre', 'ubicacion', 'marca', 'modelo', 'serie', 'anio', 'datos', 'foto', 'activo', 'creado_por', 'creado_el', 'edificio'],
  Evolucion: ['mes', 'cumplimiento', 'temas_cuentan', 'vigentes', 'por_vencer', 'vencidos', 'en_gestion', 'falta_documento', 'sin_registro', 'guardado_el']
};
const ROLES = ['Administrador', 'Carga', 'Consulta'];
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
    return json_({ ok: false, error: m === 'SESION' ? 'Tu sesión venció. Ingresá de nuevo.' : m, sesion: m === 'SESION', codigo: (err && err.codigo) || '' });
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
  restaurar_registro: r => restaurarRegistro_(r),
  doc: r => doc_(r),
  listar: r => listar_(r),
  guardar_nc: r => guardarNC_(r),
  guardar_gestion: r => guardarGestion_(r),
  guardar_nota: r => guardarNota_(r),
  guardar_equipo: r => guardarEquipo_(r),
  guardar_tipos: r => guardarTipos_(r),
  guardar_edificios: r => guardarEdificios_(r),
  zip_listar: r => { sesion_(r.token); return zipListar_(r.drive_id); },
  zip_ver: r => zipVer_(r),
  clasificar_registros: r => clasificarRegistros_(r),
  borrar_nota: r => borrarNota_(r),
  agregar_adjunto: r => agregarAdjunto_(r),
  quitar_adjunto: r => quitarAdjunto_(r),
  cerrar_gestion: r => cerrarGestion_(r),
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
// El rol "Consulta" ve todo pero no carga ni cambia nada.
function puedeCargar_(u) { if (u.rol === 'Consulta') throw new Error('Tu usuario es de consulta: podés ver todo, pero no cargar ni cambiar.'); return u; }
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
    log: adm ? leer_('Actividad').slice(-300).reverse() : [],
    borrados: adm ? borrados_() : [],
    gestiones: leerSi_('Gestiones'),
    notas: leerSi_('Notas'),
    equipos: leerSi_('Equipos'),
    tipos: tiposEquipo_(),
    evol: leerSi_('Evolucion')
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


// ===================== TRABAJO SIMULTÁNEO =====================
// Cuando dos personas cargan lo mismo, el servidor (que ve todo) avisa en lugar de duplicar o pisar.
function errorCodigo_(msg, codigo) { const e = new Error(msg); e.codigo = codigo; return e; }
const fmtF_ = s => { s = String(s || ''); return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) + (s.length > 10 ? ' ' + s.slice(11, 16) : '') : s; };
function nombreTema_(id) { const t = leer_('Temas').find(x => String(x.id).trim() === String(id).trim()); return t ? t.tema : id; }
// Equipos de un registro: '*' = todos (o registro sin equipos).
// ---- Edificios: CR y CIM. Un tema puede hacerse en uno o en los dos; cada edificio lleva su estado y su frecuencia.
const EDIFICIOS = ['CR', 'CIM'];
const edLista_ = v => String(v || '').split(',').map(x => x.trim().toUpperCase()).filter(x => EDIFICIOS.indexOf(x) >= 0).filter((x, i, a) => a.indexOf(x) === i);
const edsT_ = t => edLista_(t.edificios);
const edCruzan_ = (a, b) => !a.length || !b.length || a.some(x => b.indexOf(x) >= 0);
function frecEd_(t) { try { return JSON.parse(t.frec_edificio || '{}') || {}; } catch (e) { return {}; } }
// Un tema "por edificio": una copia por edificio con su frecuencia. Sin edificio → el tema tal cual.
function unidades_(t) {
  const E = edsT_(t); if (!E.length) return [t];
  const F = frecEd_(t);
  return E.map(ed => { const f = F[ed] || {}, u = Object.assign({}, t, { _ed: ed });
    if (E.length > 1 && f.frecuencia) { u.frecuencia = f.frecuencia; u.dias = +f.dias > 0 ? +f.dias : (FREC[f.frecuencia] != null ? FREC[f.frecuencia] : ''); }
    return u; });
}
const regsU_ = (regs, u) => !u._ed ? regs : regs.filter(r => String(r.tema_id).trim() !== String(u.id).trim() || edCruzan_(edLista_(r.edificio), [u._ed]));
function estadosTema_(t, regs, hoy, eqs) {
  return unidades_(t).map(u => estadoTema_(u, regsU_(regs, u), hoy, (eqs || []).filter(e => !u._ed || !edLista_(e.edificio).length || edLista_(e.edificio).indexOf(u._ed) >= 0))).filter(Boolean);
}
const eqsDe_ = x => { const v = String(x.equipos || '').trim(); return !v || v === 'todos' ? '*' : v.split(',').map(s => s.trim()).filter(Boolean); };
const eqCruzan_ = (a, b) => a === '*' || b === '*' || a.some(x => b.indexOf(x) >= 0);
function duplicado_(regs, temaId, fecha, anio, driveId, excluirN, equipos, edificio) {
  if (driveId) {
    const d = regs.find(x => x.link === 'file:' + driveId && String(x.n) !== String(excluirN));
    if (d) return 'Ese archivo de Drive ya está cargado en "' + nombreTema_(d.tema_id) + '" · ' + (d.fecha ? fmtF_(d.fecha) : d.anio) + ' (cargado por ' + (d.cargado_por || '—') + ', ' + fmtF_(d.fecha_carga) + ').';
  }
  if (temaId) {
    const mios = eqsDe_({ equipos: equipos });
    const d = regs.find(x => String(x.tema_id).trim() === String(temaId).trim() && String(x.n) !== String(excluirN) &&
      (fecha ? String(x.fecha).slice(0, 10) === fecha : (!x.fecha && String(x.anio) === String(anio))) && eqCruzan_(eqsDe_(x), mios) && edCruzan_(edLista_(x.edificio), edLista_(edificio)));
    if (d) return 'Ya hay un registro de este tema ' + (fecha ? 'con fecha ' + fmtF_(fecha) : 'del año ' + anio) + ': ' + d.tipo + ', cargado por ' + (d.cargado_por || '—') + ' el ' + fmtF_(d.fecha_carga) + '.' + (d.tipo !== 'Realizado' ? ' Si tenés el documento, cargáselo a ese registro.' : '');
  }
  return '';
}
function ultimoDocDe_(n) {
  const L = leer_('Actividad');
  for (let i = L.length - 1; i >= 0; i--) if (String(L[i].detalle).indexOf('registro ' + n + ' ·') >= 0 && /documento/i.test(L[i].accion)) return L[i];
  return null;
}

// ===================== REGISTROS =====================
function guardarRegistro_(r) {
  const u = puedeCargar_(sesion_(r.token)), reg = r.reg || {};
  if (r.cid) { const prev = cache_().get('cid:' + r.cid); if (prev) return { n: +prev, repetido: true }; }
  const t = leer_('Temas').find(x => String(x.id).trim() === String(reg.tema_id).trim());
  if (!t) throw new Error('Tema inexistente.');
  if (TIPOS.indexOf(reg.tipo) < 0) throw new Error('Tipo inválido.');
  if (reg.fecha && !fechaOk_(reg.fecha)) throw new Error('Fecha inválida.');
  if (reg.fecha && reg.fecha > hoy_()) throw new Error('La fecha no puede ser futura.');
  const anio = reg.fecha ? reg.fecha.slice(0, 4) : String(+reg.anio || '');
  if (!/^\d{4}$/.test(anio)) throw new Error('Poné la fecha de ejecución o, si no la sabés, el año.');
  if (reg.tipo === 'Realizado' && !r.archivo && !r.drive_id && !(r.zip && r.zip.id)) throw new Error('Falta el documento.');
  if (reg.vence_el && (!fechaOk_(reg.vence_el) || reg.vence_el <= (reg.fecha || anio + '-01-01'))) throw new Error('La fecha "válido hasta" tiene que ser posterior a la de ejecución.');
  const EDt = edsT_(t);
  let edReg = edLista_(reg.edificio);
  if (EDt.length === 1) edReg = EDt;
  else if (EDt.length > 1) { edReg = edReg.filter(x => EDt.indexOf(x) >= 0); if (!edReg.length) throw new Error('Elegí de qué edificio es el documento (CR, CIM o los dos).'); }
  else edReg = [];
  reg.edificio = edReg.join(',');
  const rechazar = msg => { log_(u.nombre, 'Rechazado por duplicado', t.id + ' · ' + (reg.fecha || anio) + ' · ' + msg); return errorCodigo_(msg, 'DUPLICADO'); };
  // Un documento puede traer varias fechas y valer para otros temas: un registro por fecha y por tema, todos con el mismo archivo.
  const TODOS = leer_('Temas'), uniq = a => a.filter((x, i) => a.indexOf(x) === i);
  const temasC = uniq([String(t.id).trim()].concat((r.otros_temas || []).map(x => String(x).trim()))).map(id => { const x = TODOS.find(y => String(y.id).trim() === id); if (!x) throw new Error('Tema inexistente: ' + id); return x; });
  const fechasC = reg.fecha ? uniq([reg.fecha].concat(r.fechas_extra || [])).sort() : [''];
  fechasC.forEach(f => { if (f && (!fechaOk_(f) || f > hoy_())) throw new Error('Revisá las fechas: ' + f + ' no es válida o es futura.'); });
  if (temasC.length * fechasC.length > 60) throw new Error('Son demasiados registros juntos (más de 60).');
  const eqDe = x => String(x.tipo_equipo || '') && String(x.tipo_equipo) === String(t.tipo_equipo) ? String(reg.equipos || '') : (x === t ? String(reg.equipos || '') : '');
  const edDe = x => { const E = edsT_(x); if (String(x.id).trim() === String(t.id).trim()) return reg.edificio; if (!E.length) return ''; const c = edReg.filter(y => E.indexOf(y) >= 0); return (c.length ? c : E.length === 1 ? E : []).join(','); };
  const combos = []; temasC.forEach(x => fechasC.forEach(f => combos.push({ t: x, fecha: f, anio: f ? f.slice(0, 4) : anio, eq: eqDe(x), ed: edDe(x) })));
  const dupDe = regs => { for (const c of combos) { const d = duplicado_(regs, c.t.id, c.fecha, c.anio, null, null, c.eq, c.ed); if (d) return (combos.length > 1 ? '"' + c.t.tema + '" · ' : '') + d; } return r.drive_id ? duplicado_(regs, '', '', '', r.drive_id) : r.zip && r.zip._pid ? duplicado_(regs, '', '', '', r.zip._pid) : ''; };
  if (!r.forzar) { const d = dupDe(leer_('Registros')); if (d) throw rechazar(d); }
  let link = '', nombre = '', ruta = '', subido = null;
  let zipX = null;
  if (r.zip && r.zip.id && !r.archivo && !r.drive_id) {
    zipX = extraerZip_(r.zip);
    r.zip._pid = zipX.principal.file.getId();
    link = 'file:' + zipX.principal.file.getId(); nombre = zipX.principal.file.getName(); ruta = zipX.ruta;
    if (zipX.principal.nuevo) subido = zipX.principal.file.getId();
    log_(u.nombre, 'Sacó archivos de un .zip', zipX.zipNombre + ' → ' + [nombre].concat(zipX.extras.filter(a => a.subido).map(a => a.archivo)).join(', '));
  } else if (r.archivo) {
    ruta = destino_(t, anio);
    const s = subir_(r.archivo, ruta, r.nombre_archivo || (reg.fecha || anio) + ' ' + t.tema);
    link = 'file:' + s.id; nombre = s.nombre; subido = s.id;
  } else if (r.drive_id) {
    const p = archivoPermitido_(r.drive_id);
    const antes = p.file.getName();
    nombre = r.nombre_archivo ? renombrar_(p.file, r.nombre_archivo) : antes;
    if (nombre !== antes) log_(u.nombre, 'Renombró archivo', antes + ' → ' + nombre);
    link = 'file:' + p.file.getId(); ruta = rutaRel_(p.carpeta);
  }
  const adj = subirExtras_(r.extras, t, ruta || destino_(t, anio), reg.fecha || anio).concat(zipX ? zipX.extras : []);
  return conLock_(() => {
    const regs = leer_('Registros');
    if (!r.forzar) {   // otra persona pudo haber guardado lo mismo mientras se subía el archivo
      const d = dupDe(regs);
      if (d) { if (subido) try { DriveApp.getFileById(subido).setTrashed(true); } catch (x) {} adj.forEach(a => { if (a.subido) try { DriveApp.getFileById(a.link.slice(5)).setTrashed(true); } catch (x) {} }); throw rechazar(d); }
    }
    let n = regs.reduce((m, x) => Math.max(m, +x.n || 0), 0);
    const grupo = combos.length > 1 ? 'G' + Utilities.getUuid().replace(/-/g, '').slice(0, 8) : '', ns = [];
    const adjJ = adj.length ? JSON.stringify(adj.map(a => ({ link: a.link, archivo: a.archivo, etiqueta: a.etiqueta }))) : '';
    combos.forEach(c => {
      n++; ns.push(n);
      agregar_('Registros', {
        n: n, tema_id: c.t.id, tipo: reg.tipo, fecha: c.fecha || '', anio: c.fecha ? '' : +anio, cantidad: +reg.cantidad > 1 && combos.length === 1 ? +reg.cantidad : '',
        proveedor: reg.proveedor || '', certificado: texto_(reg.certificado), resultado: reg.resultado || '', ruta: ruta, link: link, archivo: nombre,
        observaciones: reg.observaciones || '', cargado_por: u.nombre, fecha_carga: ahora_(), vence_el: c.fecha === fechasC[fechasC.length - 1] ? reg.vence_el || '' : '', adjuntos: adjJ,
        equipos: c.eq, grupo: grupo, edificio: c.ed
      });
    });
    if (reg.tipo === 'Realizado') combos.filter((c, i) => combos.findIndex(y => y.t === c.t) === i).forEach(c => cerrarGestionesDe_(c.t.id, u.nombre, 'Se cargó el registro N° ' + ns[0] + (combos.length > 1 ? ' (y ' + (combos.length - 1) + ' más)' : '') + ' (' + (reg.fecha || anio) + ')', c.ed));
    log_(u.nombre, r.forzar ? 'Cargó registro (duplicado confirmado)' : 'Cargó registro', (combos.length > 1 ? combos.length + ' registros (' + ns[0] + '–' + ns[ns.length - 1] + ', grupo ' + grupo + ') · ' + temasC.map(x => x.id).join(', ') + ' · fechas ' + fechasC.join(', ') : t.id + ' · registro ' + ns[0] + ' · ' + (reg.fecha || anio)) + ' · ' + reg.tipo + (reg.equipos ? ' · equipos: ' + reg.equipos : '') + (reg.edificio ? ' · edificio: ' + reg.edificio : '') + (nombre ? ' · ' + nombre : ''));
    if (r.cid) cache_().put('cid:' + r.cid, String(ns[0]), 21600);
    return { n: ns[0], ns: ns };
  });
}
// Cambiar el archivo vinculado a un registro (lo puede hacer cualquier usuario).
function vincular_(r) {
  const u = puedeCargar_(sesion_(r.token));
  if (r.cid) { const prev = cache_().get('cid:' + r.cid); if (prev) return { n: +prev, repetido: true }; }
  const reg = leer_('Registros').find(x => String(x.n) === String(r.n));
  if (!reg) throw new Error('Registro inexistente.');
  const t = leer_('Temas').find(x => String(x.id).trim() === String(reg.tema_id).trim()) || { carpeta: '', tema: reg.tema_id };
  // ¿alguien le cargó otro documento a este registro desde que la persona lo abrió?
  const cambiado = R => {
    if (r.forzar || !('previo' in r) || String(R.link || '') === String(r.previo || '')) return '';
    const q = ultimoDocDe_(R.n);
    return 'Mientras tanto, ' + (q ? q.usuario + ' (' + fmtF_(q.fecha_hora) + ')' : 'otra persona') + ' le cargó un documento a este registro: ' + (R.archivo || 'otro archivo') + '. ¿Lo querés reemplazar por el tuyo?';
  };
  const rechazar = (msg, cod) => { log_(u.nombre, cod === 'CAMBIADO' ? 'Rechazado: documento ya cambiado' : 'Rechazado por duplicado', reg.tema_id + ' · registro ' + reg.n + ' · ' + msg); return errorCodigo_(msg, cod); };
  let m0 = cambiado(reg); if (m0) throw rechazar(m0, 'CAMBIADO');
  if (!r.forzar && r.drive_id) { const d = duplicado_(leer_('Registros'), '', '', '', r.drive_id, reg.n); if (d) throw rechazar(d, 'DUPLICADO'); }
  let link, nombre, ruta, subido = null;
  if (r.archivo) {
    const f0 = r.fecha || reg.fecha || reg.anio;
    ruta = destino_(t, String(f0).slice(0, 4));
    const s = subir_(r.archivo, ruta, r.nombre_archivo || f0 + ' ' + t.tema);
    link = 'file:' + s.id; nombre = s.nombre; subido = s.id;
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
    const ahora = leer_('Registros').find(x => String(x.n) === String(r.n)) || reg;
    const m1 = cambiado(ahora);
    if (m1) { if (subido) try { DriveApp.getFileById(subido).setTrashed(true); } catch (x) {} throw rechazar(m1, 'CAMBIADO'); }
    const cambios = { link: link, archivo: nombre, ruta: ruta };
    if (reg.tipo !== 'Realizado') cambios.tipo = 'Realizado';          // "sin documento" o "no realizado" pasan a realizado
    if (r.fecha) { cambios.fecha = r.fecha; cambios.anio = ''; }
    if ('observaciones' in r) cambios.observaciones = String(r.observaciones || '');
    actualizar_('Registros', 'n', reg.n, cambios);
    cerrarGestionesDe_(reg.tema_id, u.nombre, 'Se cargó el documento del registro N° ' + reg.n, reg.edificio);
    log_(u.nombre, ahora.tipo === 'Realizado' && ahora.link ? 'Cambió documento' : 'Cargó documento (antes: ' + ahora.tipo + ')', reg.tema_id + ' · registro ' + reg.n + ' · ' + nombre +
      (ahora.link ? ' · reemplaza a: ' + (ahora.archivo || ahora.link) + ' (sigue en Drive)' : '') + (r.forzar ? ' · confirmado por el usuario' : ''));
    if (r.cid) cache_().put('cid:' + r.cid, String(reg.n), 21600);
    return { n: reg.n };
  });
}
function editarRegistro_(r) {
  const u = sesion_(r.token, true), c = r.campos || {};
  if (c.tipo && TIPOS.indexOf(c.tipo) < 0) throw new Error('Tipo inválido.');
  if (c.fecha && !fechaOk_(c.fecha)) throw new Error('Fecha inválida.');
  if (c.vence_el && !fechaOk_(c.vence_el)) throw new Error('Fecha "válido hasta" inválida.');
  const ok = ['tipo', 'fecha', 'anio', 'cantidad', 'proveedor', 'certificado', 'resultado', 'observaciones', 'vence_el'], o = {};
  ok.forEach(k => { if (k in c) o[k] = k === 'certificado' ? texto_(c[k]) : c[k]; });
  if (o.fecha) o.anio = '';
  return conLock_(() => {
    const reg = leer_('Registros').find(x => String(x.n) === String(r.n));
    if (!reg) throw new Error('Registro inexistente.');
    const NOM = { tipo: 'tipo', fecha: 'fecha', anio: 'año', cantidad: 'cantidad', proveedor: 'proveedor', certificado: 'N° certificado', resultado: 'resultado', observaciones: 'observaciones', vence_el: 'válido hasta' };
    const val = (k, v) => k === 'fecha' || k === 'vence_el' ? fmtF_(String(v || '').slice(0, 10)) || '—' : String(v == null || v === '' ? '—' : v);
    const dif = Object.keys(o).filter(k => val(k, reg[k]) !== val(k, o[k])).map(k => NOM[k] + ': ' + val(k, reg[k]) + ' → ' + val(k, o[k]));
    actualizar_('Registros', 'n', r.n, o);
    log_(u.nombre, 'Corrigió registro', reg.tema_id + ' · registro ' + reg.n + ' · ' + (dif.join(' | ') || 'sin cambios'));
    return true;
  });
}
// Papelera: al borrar, la fila se mueve a la hoja "Registros borrados" y se puede restaurar.
const HOJA_BORRADOS = 'Registros borrados';
const COLS_BORRADOS = HOJAS.Registros.concat(['borrado_por', 'borrado_el', 'motivo']);
function hojaBorrados_() {
  const ss = ss_(); let sh = ss.getSheetByName(HOJA_BORRADOS);
  if (!sh) { sh = ss.insertSheet(HOJA_BORRADOS); sh.getRange(1, 1, 1, COLS_BORRADOS.length).setValues([COLS_BORRADOS]); }
  return sh;
}
function borrarRegistro_(r) {
  const u = sesion_(r.token, true);
  return conLock_(() => {
    const reg = leer_('Registros').find(x => String(x.n) === String(r.n));
    if (!reg) throw new Error('Registro inexistente.');
    hojaBorrados_();
    agregar_(HOJA_BORRADOS, Object.assign({}, reg, { certificado: texto_(reg.certificado), borrado_por: u.nombre, borrado_el: ahora_(), motivo: String(r.motivo || '').slice(0, 300) }));
    borrar_('Registros', 'n', reg.n);
    log_(u.nombre, 'Borró registro', reg.tema_id + ' · registro ' + reg.n + ' · ' + (reg.fecha || reg.anio) + ' · ' + reg.tipo + ' · lo había cargado ' + (reg.cargado_por || '—') +
      (r.motivo ? ' · motivo: ' + r.motivo : '') + ' · queda en "' + HOJA_BORRADOS + '"' + (reg.archivo ? ' · el archivo sigue en Drive: ' + reg.archivo : ''));
    return true;
  });
}
function borrados_() { try { const sh = ss_().getSheetByName(HOJA_BORRADOS); return sh ? leer_(HOJA_BORRADOS).slice(-200).reverse() : []; } catch (e) { return []; } }
function restaurarRegistro_(r) {
  const u = sesion_(r.token, true);
  return conLock_(() => {
    const L = leer_(HOJA_BORRADOS), b = L.filter(x => String(x.n) === String(r.n) && String(x.borrado_el) === String(r.borrado_el))[0];
    if (!b) throw new Error('Ese registro ya no está en la papelera (quizás otro administrador lo restauró).');
    const regs = leer_('Registros');
    const n = regs.some(x => String(x.n) === String(b.n)) ? regs.reduce((m, x) => Math.max(m, +x.n || 0), 0) + 1 : b.n;
    const fila = {}; HOJAS.Registros.forEach(k => fila[k] = b[k]); fila.n = n; fila.certificado = texto_(b.certificado);
    agregar_('Registros', fila);
    // sacar de la papelera exactamente esa fila
    const sh = hojaBorrados_(), H = encab_(sh), V = sh.getRange(2, 1, Math.max(1, sh.getLastRow() - 1), H.length).getValues();
    const cn = H.indexOf('n'), cb = H.indexOf('borrado_el');
    for (let i = V.length - 1; i >= 0; i--) if (String(norm_(V[i][cn])) === String(b.n) && String(norm_(V[i][cb])) === String(b.borrado_el)) { sh.deleteRow(i + 2); break; }
    log_(u.nombre, 'Restauró registro', b.tema_id + ' · registro ' + n + (String(n) !== String(b.n) ? ' (antes ' + b.n + ')' : '') + ' · ' + (b.fecha || b.anio) + ' · lo había borrado ' + b.borrado_por + ' el ' + fmtF_(b.borrado_el));
    return { n: n };
  });
}

// ===================== DOCUMENTOS =====================
function doc_(r) {
  const u = sesion_(r.token);
  const ref = String(r.ref || ''), m = ref.match(/^(file|folder):(.+)$/);
  if (!m) throw new Error('Este registro no tiene documento vinculado.');
  if (m[1] === 'folder') return { carpeta: listar_({ token: r.token, folder_id: m[2] }) };
  const p = archivoPermitido_(m[2]), f = p.file;
  if (esZip_(f)) return { zip: zipListar_(f.getId()) };
  if (f.getSize() > MAX_VER_MB * 1024 * 1024) throw new Error('El archivo pesa más de ' + MAX_VER_MB + ' MB y no se puede abrir desde la app. Abrilo desde Drive.');
  const g = String(f.getMimeType()).indexOf('application/vnd.google-apps') === 0;
  const blob = g ? f.getAs('application/pdf') : f.getBlob();
  log_(u.nombre, 'Abrió documento', f.getName());
  return { nombre: f.getName() + (g ? '.pdf' : ''), mime: blob.getContentType(), b64: Utilities.base64Encode(blob.getBytes()) };
}
// ---- Archivos .zip: ver qué tienen adentro y usar sus archivos sueltos ----
const esZip_ = f => /\.zip$/i.test(f.getName()) || /zip/i.test(String(f.getMimeType()));
const MIMES_ = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', txt: 'text/plain', csv: 'text/csv', dwg: 'application/acad' };
const mimeDe_ = n => MIMES_[(String(n).match(/\.([a-z0-9]+)$/i) || [, ''])[1].toLowerCase()] || 'application/octet-stream';
function abrirZip_(id) {
  const p = archivoPermitido_(id), f = p.file;
  if (!esZip_(f)) throw new Error('Ese archivo no es un .zip.');
  if (f.getSize() > MAX_ZIP_MB * 1024 * 1024) throw new Error('El .zip pesa más de ' + MAX_ZIP_MB + ' MB y el servidor no lo puede abrir. Abrilo desde Drive.');
  const b = f.getBlob(); try { b.setContentType('application/zip'); } catch (e) {}
  let L; try { L = Utilities.unzip(b); } catch (e) { throw new Error('No se pudo abrir el .zip (puede estar dañado o tener clave).'); }
  const E = L.map((x, i) => ({ i: i, b: x, nombre: String(x.getName() || '') }))
    .filter(x => x.nombre && !/\/$/.test(x.nombre) && !/(^|\/)(__MACOSX|\.DS_Store|Thumbs\.db)/i.test(x.nombre));
  return { p: p, f: f, E: E };
}
function zipListar_(id) {
  const z = abrirZip_(id);
  return { id: z.f.getId(), nombre: z.f.getName(), mb: Math.round(z.f.getSize() / 1048576 * 10) / 10,
    entradas: z.E.map(x => ({ i: x.i, nombre: x.nombre.split('/').pop(), ruta: x.nombre, kb: Math.round(x.b.getBytes().length / 1024), mime: mimeDe_(x.nombre) })) };
}
function zipVer_(r) {
  sesion_(r.token);
  const z = abrirZip_(r.drive_id), x = z.E.find(y => String(y.i) === String(r.i));
  if (!x) throw new Error('Ese archivo no está en el .zip.');
  const by = x.b.getBytes();
  if (by.length > MAX_VER_MB * 1024 * 1024) throw new Error('Ese archivo pesa más de ' + MAX_VER_MB + ' MB y no se puede ver desde la app.');
  return { nombre: x.nombre.split('/').pop(), mime: mimeDe_(x.nombre), b64: Utilities.base64Encode(by) };
}
// Saca archivos del .zip como archivos sueltos en la misma carpeta (no toca el .zip). Si ya hay uno igual, lo reusa.
function extraerZip_(zip) {
  const z = abrirZip_(zip.id), carpeta = z.f.getParents().next(), out = { principal: null, extras: [] };
  const sacar = x => {
    const nombre = limpiarNombre_(x.nombre.split('/').pop()), by = x.b.getBytes(), it = carpeta.getFilesByName(nombre);
    while (it.hasNext()) { const y = it.next(); if (y.getSize() === by.length) return { file: y, nuevo: false }; }
    return { file: carpeta.createFile(Utilities.newBlob(by, mimeDe_(nombre), nombre)), nuevo: true };
  };
  const pr = z.E.find(y => String(y.i) === String(zip.principal));
  if (!pr) throw new Error('Elegí el documento principal dentro del .zip.');
  out.principal = sacar(pr);
  (zip.extras || []).slice(0, 15).forEach(e => { const x = z.E.find(y => String(y.i) === String(e.i)); if (!x || x === pr) return;
    const r = sacar(x); out.extras.push({ link: 'file:' + r.file.getId(), archivo: r.file.getName(), etiqueta: String(e.etiqueta || 'Del .zip').slice(0, 60), subido: r.nuevo }); });
  if (zip.guardar_zip !== false) out.extras.push({ link: 'file:' + z.f.getId(), archivo: z.f.getName(), etiqueta: 'Archivo comprimido original (.zip)' });
  out.ruta = rutaRel_(z.p.carpeta); out.zipNombre = z.f.getName();
  return out;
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
  const u = puedeCargar_(sesion_(r.token)), adm = u.rol === 'Administrador', n = r.nc || {};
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
      cierre: n.cierre || '', evidencia: evid, edificio: edLista_(n.edificio).join(',') };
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
    let dif = [];
    if (r.nuevo) { fila.carpeta_nueva = carpeta_(fila.carpeta, false) ? 'No' : 'Sí'; carpeta_(fila.carpeta, true); agregar_('Temas', fila); }
    else {
      const v = x => String(x == null || x === '' ? '—' : x);
      dif = Object.keys(fila).filter(k => k !== 'id' && v(ex[k]) !== v(fila[k]) && !(k === 'subcarpeta_anio' && !ex[k] && fila[k] === '{AÑO}')).map(k => k + ': ' + v(ex[k]) + ' → ' + v(fila[k]));
      actualizar_('Temas', 'id', o.id, fila);
    }
    log_(u.nombre, r.nuevo ? 'Creó tema' : 'Editó tema', o.id + ' · ' + o.tema + (dif.length ? ' · ' + dif.join(' | ') : ''));
    return true;
  });
}

// ===================== USUARIOS =====================
function guardarUsuario_(r) {
  const u = sesion_(r.token, true), mail = String(r.mail || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail) || !r.nombre) throw new Error('Poné nombre y un mail válido.');
  const rol = ROLES.indexOf(r.rol) >= 0 ? r.rol : 'Carga', activo = r.activo === 'No' ? 'No' : 'Sí';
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
// Temas que se llevan por equipo: el estado de cada equipo, y el tema toma el peor.
const RANGO_ = { 'Vencido': 0, 'Falta documento': 1, 'Sin registro': 2, 'Por vencer': 3, 'Vigente': 4 };
function estadoTema_(t, regs, hoy, eqs) {
  if (String(t.por_equipo) === 'Sí' && t.tipo_equipo) {
    const L = (eqs || leerSi_('Equipos')).filter(e => e.activo !== 'No' && String(e.tipo) === String(t.tipo_equipo));
    if (L.length) {
      const E = L.map(e => estadoBase_(t, regs.filter(r => String(r.tema_id).trim() !== String(t.id).trim() || eqCruzan_(eqsDe_(r), [String(e.id)])), hoy)).filter(Boolean);
      if (E.length) { E.sort((a, b) => RANGO_[a.est] - RANGO_[b.est] || (a.dr || 0) - (b.dr || 0)); const w = E[0];
        return Object.assign({}, w, { eqTotal: L.length, eqMal: E.filter(x => x.est === w.est).length }); }
    }
  }
  return estadoBase_(t, regs, hoy);
}
function estadoBase_(t, regs, hoy) {
  if (!(+t.dias > 0) || t.activo === 'No') return null;
  const L = regs.filter(r => String(r.tema_id).trim() === String(t.id).trim() && String(r.tipo).indexOf('Realizado') === 0 && (r.fecha || r.anio));
  L.sort((a, b) => fechaEf_(b, hoy).localeCompare(fechaEf_(a, hoy)) || (b.fecha ? 1 : 0) - (a.fecha ? 1 : 0) || (+b.n || 0) - (+a.n || 0));
  const last = L[0];
  if (!last) return { t: t, est: 'Sin registro' };
  const p = new Date(fechaEf_(last, hoy) + 'T12:00:00'); p.setDate(p.getDate() + +t.dias);
  const prox = fechaOk_(last.vence_el) ? last.vence_el : Utilities.formatDate(p, ZONA, 'yyyy-MM-dd');   // el certificado con vencimiento propio manda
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
  const EQ = leerSi_('Equipos'), est = [].concat.apply([], temas.map(t => estadosTema_(t, regs, hoy, EQ)));
  const GS = leerSi_('Gestiones').filter(g => g.estado !== 'Cerrada');
  est.forEach(e => { e.g = GS.find(g => String(g.tema_id).trim() === String(e.t.id).trim() && (!e.t._ed || edCruzan_(edLista_(g.edificio), [e.t._ed]))) || null; });
  // En gestión: se pausan los avisos hasta la fecha prevista; si pasa y no se cargó nada, vuelven con la aclaración.
  const alerta = est.filter(e => !(e.g && String(e.g.fecha_prevista) >= hoy) && (e.est === 'Vencido' || e.est === 'Falta documento' || e.est === 'Sin registro' || (e.est === 'Por vencer' && e.dr <= (+e.t.aviso1 || 30))));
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
    const filas = L.map(e => '<tr><td style="color:' + col[e.est] + ';font-weight:700">' + e.est + (e.eqTotal ? ' (' + e.eqMal + ' de ' + e.eqTotal + ' equipos)' : '') + '</td><td>' + (e.t._ed ? '<b>[Edificio ' + e.t._ed + ']</b> ' : '') + e.t.tema + (e.t.sector ? ' <span style="color:#777">· ' + e.t.sector + '</span>' : '') +
      (e.g ? '<br><span style="color:#1f5f99;font-weight:700">En gestión · la fecha prevista ' + fmtD_(String(e.g.fecha_prevista)) + ' ya pasó' + (e.g.proveedor ? ' · ' + e.g.proveedor : '') + '</span>' : '') +
      '</td><td>' + (e.prox ? fmtD_(e.prox) : '—') + '</td><td>' + (e.dr == null ? '' : e.dr < 0 ? 'hace ' + (-e.dr) + ' d' : 'en ' + e.dr + ' d') + '</td><td>' + (e.t.riesgo || '') + '</td></tr>').join('');
    const ncF = N.map(n => '<tr><td>' + n.id + (n.edificio ? ' [' + n.edificio + ']' : '') + '</td><td>' + (n.hallazgo || '') + '</td><td>' + (n.responsable || '') + '</td><td>' + fmtD_(n.compromiso) + '</td></tr>').join('');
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




// ===================== EDIFICIOS (solo administrador) =====================
// Marca dónde se hace cada tema y, si es en los dos, la frecuencia de cada edificio.
function guardarEdificios_(r) {
  const u = sesion_(r.token, true);
  return conLock_(() => {
    const T = leer_('Temas'), cambios = [];
    (r.temas || []).forEach(x => {
      const t = T.find(y => String(y.id).trim() === String(x.id).trim()); if (!t) return;
      const E = edLista_([].concat(x.edificios || []).join(',')), fila = { edificios: E.join(',') };
      const fr = x.frec || {}, fd = f => FREC[f] != null ? FREC[f] : '';
      if (E.length > 1) { const o = {}; E.forEach(ed => { const f = fr[ed] || t.frecuencia || ''; o[ed] = { frecuencia: f, dias: f ? fd(f) : '' }; }); fila.frec_edificio = JSON.stringify(o); }
      else { fila.frec_edificio = ''; if (E.length === 1 && fr[E[0]] && fr[E[0]] !== t.frecuencia) { fila.frecuencia = fr[E[0]]; fila.dias = fd(fr[E[0]]); } }
      const v = k => String(t[k] == null ? '' : t[k]);
      const dif = Object.keys(fila).filter(k => v(k) !== String(fila[k])).map(k => k + ': ' + (v(k) || '—') + ' → ' + (fila[k] || '—'));
      if (!dif.length) return;
      actualizar_('Temas', 'id', t.id, fila);
      cambios.push(t.id + ' (' + dif.join(' | ') + ')');
    });
    if (cambios.length) log_(u.nombre, 'Asignó edificios', cambios.join(' · '));
    return { cambios: cambios.length };
  });
}
// Registros cargados antes de separar por edificio: el administrador dice de cuál son (CR, CIM o los dos).
function clasificarRegistros_(r) {
  const u = sesion_(r.token, true), E = edLista_(r.edificio);
  if (!E.length) throw new Error('Elegí CR, CIM o los dos.');
  return conLock_(() => {
    const R = leer_('Registros'), hechos = [];
    (r.ns || []).forEach(n => { const x = R.find(y => String(y.n) === String(n)); if (!x) return;
      actualizar_('Registros', 'n', x.n, { edificio: E.join(',') }); hechos.push(x.n + ' (' + x.tema_id + ')'); });
    if (hechos.length) log_(u.nombre, 'Clasificó registros por edificio', E.join(' y ') + ' · ' + hechos.join(', '));
    return { n: hechos.length };
  });
}

// ===================== EQUIPOS =====================
// Calderas, grupos electrógenos, tableros… con ficha propia, datos técnicos según el tipo y QR propio.
const TIPOS_EQ_DEF = [
  { tipo: 'Caldera', pref: 'CAL', campos: ['Capacidad (kg vapor/h o kcal/h)', 'Presión de trabajo', 'Presión de diseño', 'Combustible', 'N° de habilitación (organismo a verificar)'] },
  { tipo: 'Grupo electrógeno', pref: 'GE', campos: ['Potencia (kVA)', 'Motor (marca y modelo)', 'Combustible', 'Tanque (litros)', 'Horas de uso', 'Transferencia automática (sí/no)'] },
  { tipo: 'Tablero', pref: 'TAB', campos: ['Tensión (V)', 'Corriente nominal (A)', 'Interruptor principal', 'Sector o equipos que alimenta'] }
];
function tiposEquipo_() { try { const v = cfg_('tipos_equipo'); if (v) return JSON.parse(v); } catch (e) {} return TIPOS_EQ_DEF; }
function guardarTipos_(r) {
  const u = sesion_(r.token, true);
  const L = (r.tipos || []).map(x => ({ tipo: String(x.tipo || '').trim().slice(0, 40), pref: String(x.pref || x.tipo || 'EQ').replace(/[^A-Za-z]/g, '').slice(0, 4).toUpperCase() || 'EQ',
    campos: (x.campos || []).map(c => String(c).trim().slice(0, 60)).filter(Boolean).slice(0, 20) })).filter(x => x.tipo);
  if (!L.length) throw new Error('Tiene que haber al menos un tipo.');
  const antes = tiposEquipo_().map(x => x.tipo + ': ' + x.campos.join(', ')).join(' | ');
  setCfg_('tipos_equipo', JSON.stringify(L));
  log_(u.nombre, 'Editó tipos de equipo', 'antes: ' + antes + ' → ahora: ' + L.map(x => x.tipo + ': ' + x.campos.join(', ')).join(' | '));
  return L;
}
function guardarEquipo_(r) {
  const u = puedeCargar_(sesion_(r.token)), e = r.eq || {};
  if (r.cid) { const prev = cache_().get('cid:' + r.cid); if (prev) return { id: prev, repetido: true }; }
  const T = tiposEquipo_(), ti = T.find(x => x.tipo === e.tipo);
  if (!ti) throw new Error('Elegí el tipo de equipo.');
  if (!String(e.nombre || '').trim()) throw new Error('Poné el nombre del equipo (ej. Caldera 2).');
  let foto = '';
  if (r.archivo) { const s = subir_(r.archivo, 'Equipos/' + ti.tipo, 'Placa ' + e.nombre); foto = 'file:' + s.id; }
  else if (r.drive_id) { const p = archivoPermitido_(r.drive_id); foto = 'file:' + p.file.getId(); }
  hojaSi_('Equipos');
  return conLock_(() => {
    const L = leer_('Equipos'), ex = e.id ? L.find(x => x.id === e.id) : null;
    const datos = {}; Object.keys(e.datos || {}).forEach(k => { const v = String(e.datos[k] || '').trim(); if (v) datos[String(k).slice(0, 60)] = v.slice(0, 200); });
    const fila = { tipo: ti.tipo, nombre: String(e.nombre).trim().slice(0, 80), ubicacion: texto_(e.ubicacion), marca: texto_(e.marca), modelo: texto_(e.modelo), serie: texto_(e.serie), anio: texto_(e.anio), datos: JSON.stringify(datos), activo: e.activo === 'No' ? 'No' : 'Sí', edificio: edLista_(e.edificio).join(',') };
    if (foto) fila.foto = foto;
    let id;
    if (!ex) {
      const max = L.filter(x => String(x.id).indexOf(ti.pref + '-') === 0).reduce((m, x) => Math.max(m, +String(x.id).split('-')[1] || 0), 0);
      id = ti.pref + '-' + String(max + 1).padStart(2, '0');
      agregar_('Equipos', Object.assign({ id: id, creado_por: u.nombre, creado_el: ahora_() }, fila));
      log_(u.nombre, 'Agregó equipo', id + ' · ' + fila.tipo + ' · ' + fila.nombre + (fila.ubicacion ? ' · ' + fila.ubicacion : ''));
    } else {
      id = ex.id;
      const v = x => String(x == null || x === '' ? '—' : x);
      const dif = Object.keys(fila).filter(k => v(ex[k]) !== v(fila[k])).map(k => k + ': ' + v(ex[k]) + ' → ' + v(fila[k]));
      actualizar_('Equipos', 'id', id, fila);
      log_(u.nombre, 'Editó equipo', id + ' · ' + (dif.join(' | ') || 'sin cambios'));
    }
    if (r.cid) cache_().put('cid:' + r.cid, id, 21600);
    return { id: id };
  });
}

// ===================== VARIOS ARCHIVOS POR REGISTRO =====================
// Además del documento principal: informe técnico, planilla de mediciones, factura, etc.
function subirExtras_(extras, t, ruta, base) {
  return (extras || []).slice(0, 10).map((x, i) => {
    const et = String(x.etiqueta || 'Archivo adicional').slice(0, 60);
    if (x.archivo) { const s = subir_(x.archivo, ruta, x.nombre_archivo || base + ' ' + t.tema + ' - ' + et); return { link: 'file:' + s.id, archivo: s.nombre, etiqueta: et, subido: true }; }
    if (x.drive_id) { const p = archivoPermitido_(x.drive_id); return { link: 'file:' + p.file.getId(), archivo: p.file.getName(), etiqueta: et }; }
    return null;
  }).filter(Boolean);
}
const adjDe_ = reg => { try { return JSON.parse(reg.adjuntos || '[]'); } catch (e) { return []; } };
function agregarAdjunto_(r) {
  const u = puedeCargar_(sesion_(r.token));
  if (r.cid) { const prev = cache_().get('cid:' + r.cid); if (prev) return { n: +prev, repetido: true }; }
  const reg = leer_('Registros').find(x => String(x.n) === String(r.n));
  if (!reg) throw new Error('Registro inexistente.');
  const t = leer_('Temas').find(x => String(x.id).trim() === String(reg.tema_id).trim()) || { carpeta: '', tema: reg.tema_id };
  const nuevos = subirExtras_([{ archivo: r.archivo, drive_id: r.drive_id, nombre_archivo: r.nombre_archivo, etiqueta: r.etiqueta }], t, reg.ruta || destino_(t, String(reg.fecha || reg.anio).slice(0, 4)), reg.fecha || reg.anio);
  if (!nuevos.length) throw new Error('Elegí un archivo.');
  return conLock_(() => {
    const ahora = leer_('Registros').find(x => String(x.n) === String(r.n)) || reg, L = adjDe_(ahora).concat(nuevos.map(a => ({ link: a.link, archivo: a.archivo, etiqueta: a.etiqueta })));
    actualizar_('Registros', 'n', reg.n, { adjuntos: JSON.stringify(L) });
    log_(u.nombre, 'Agregó archivo', reg.tema_id + ' · registro ' + reg.n + ' · ' + nuevos[0].etiqueta + ': ' + nuevos[0].archivo);
    if (r.cid) cache_().put('cid:' + r.cid, String(reg.n), 21600);
    return { n: reg.n };
  });
}
function quitarAdjunto_(r) {
  const u = sesion_(r.token, true);
  return conLock_(() => {
    const reg = leer_('Registros').find(x => String(x.n) === String(r.n));
    if (!reg) throw new Error('Registro inexistente.');
    const L = adjDe_(reg), a = L.find(x => x.link === r.link);
    if (!a) return true;
    actualizar_('Registros', 'n', reg.n, { adjuntos: JSON.stringify(L.filter(x => x !== a)) });
    log_(u.nombre, 'Quitó archivo', reg.tema_id + ' · registro ' + reg.n + ' · ' + a.etiqueta + ': ' + a.archivo + ' (sigue en Drive)');
    return true;
  });
}

// ===================== NOTAS DEL TEMA (bitácora) =====================
function guardarNota_(r) {
  const u = puedeCargar_(sesion_(r.token));
  if (r.cid) { const prev = cache_().get('cid:' + r.cid); if (prev) return { id: prev, repetido: true }; }
  const texto = String(r.texto || '').trim().slice(0, 2000);
  if (!texto) throw new Error('Escribí la nota.');
  if (!leer_('Temas').some(x => String(x.id).trim() === String(r.tema_id).trim()) && !leerSi_('Equipos').some(x => String(x.id) === String(r.tema_id))) throw new Error('Tema inexistente.');
  hojaSi_('Notas');
  return conLock_(() => {
    const id = 'N-' + Utilities.getUuid().slice(0, 8);
    agregar_('Notas', { id: id, tema_id: String(r.tema_id).trim(), fecha_hora: r.cuando && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(r.cuando) ? r.cuando : ahora_(), usuario: u.nombre, texto: texto });
    if (r.cid) cache_().put('cid:' + r.cid, id, 21600);
    return { id: id };
  });
}
function borrarNota_(r) {
  const u = sesion_(r.token);
  return conLock_(() => {
    const n = leerSi_('Notas').find(x => x.id === r.id);
    if (!n) return true;
    if (u.rol !== 'Administrador' && n.usuario !== u.nombre) throw new Error('Solo quien escribió la nota o el administrador la pueden borrar.');
    borrar_('Notas', 'id', n.id);
    log_(u.nombre, 'Borró nota', n.tema_id + ' · ' + n.fecha_hora + ' · ' + n.usuario + ': ' + String(n.texto).slice(0, 120));
    return true;
  });
}

// ===================== EN GESTIÓN =====================
// Algo vencido (o por vencer) que ya se está resolviendo: presupuesto, proveedor y fecha prevista.
// Sigue contando como vencido; los avisos se pausan hasta la fecha prevista; se cierra solo al cargar el registro.
function leerSi_(n) { try { return ss_().getSheetByName(n) ? leer_(n) : []; } catch (e) { return []; } }
function hojaSi_(n) { const ss = ss_(); let sh = ss.getSheetByName(n); if (!sh) { sh = ss.insertSheet(n); sh.getRange(1, 1, 1, HOJAS[n].length).setValues([HOJAS[n]]); } return sh; }
function cerrarGestionesDe_(temaId, quien, motivo, edificio) {
  leerSi_('Gestiones').filter(g => g.estado !== 'Cerrada' && String(g.tema_id).trim() === String(temaId).trim() && edCruzan_(edLista_(g.edificio), edLista_(edificio))).forEach(g => {
    actualizar_('Gestiones', 'id', g.id, { estado: 'Cerrada', cerrada_el: ahora_(), cerrada_por: quien, cierre: motivo });
    log_(quien, 'Cerró gestión', g.id + ' · ' + temaId + ' · ' + motivo);
  });
}
function guardarGestion_(r) {
  const u = puedeCargar_(sesion_(r.token)), g = r.g || {};
  if (r.cid) { const prev = cache_().get('cid:' + r.cid); if (prev) return { id: prev, repetido: true }; }
  const t = leer_('Temas').find(x => String(x.id).trim() === String(g.tema_id).trim());
  if (!t) throw new Error('Tema inexistente.');
  if (!fechaOk_(g.fecha_prevista)) throw new Error('Poné la fecha prevista de ejecución.');
  let link = '', archivo = '';
  if (r.archivo) { const s = subir_(r.archivo, t.carpeta + '/Presupuestos', r.nombre_archivo || 'Presupuesto ' + (g.proveedor || '') + ' ' + hoy_()); link = 'file:' + s.id; archivo = s.nombre; }
  else if (r.drive_id) { const p = archivoPermitido_(r.drive_id); link = 'file:' + p.file.getId(); archivo = p.file.getName(); }
  hojaSi_('Gestiones');
  return conLock_(() => {
    const edG = edsT_(t).length > 1 ? edLista_(g.edificio).slice(0, 1).join('') : edsT_(t).join('');
    const L = leer_('Gestiones'), ex = g.id ? L.find(x => x.id === g.id) : L.find(x => x.estado !== 'Cerrada' && String(x.tema_id).trim() === String(t.id).trim() && String(x.edificio || '') === edG);
    if (ex && ex.estado === 'Cerrada') throw new Error('Esa gestión ya se cerró.');
    const datos = { fecha_prevista: g.fecha_prevista, proveedor: texto_(g.proveedor), monto: texto_(g.monto), nota: String(g.nota || '') };
    if (link) { datos.presupuesto_link = link; datos.presupuesto_archivo = archivo; }
    let id;
    if (!ex) {
      id = 'G-' + String(L.reduce((m, x) => Math.max(m, +String(x.id).replace(/\D/g, '') || 0), 0) + 1).padStart(3, '0');
      agregar_('Gestiones', Object.assign({ id: id, tema_id: t.id, estado: 'En gestión', extensiones: '', creado_por: u.nombre, creado_el: ahora_(), edificio: edG }, datos));
      log_(u.nombre, 'Puso en gestión', id + ' · ' + t.id + ' · ' + t.tema + (edG ? ' · Edificio ' + edG : '') + ' · fecha prevista ' + fmtF_(g.fecha_prevista) + (g.proveedor ? ' · ' + g.proveedor : '') + (archivo ? ' · presupuesto: ' + archivo : ''));
    } else {
      id = ex.id;
      const antes = String(ex.fecha_prevista).slice(0, 10);
      if (antes !== g.fecha_prevista) {
        const mot = String(g.motivo || '').trim();
        if (!mot) throw new Error('Contá por qué cambia la fecha prevista (por ejemplo: demora en la orden de compra).');
        datos.extensiones = (ex.extensiones ? ex.extensiones + '\n' : '') + fmtF_(hoy_()) + ' · ' + u.nombre + ': ' + fmtF_(antes) + ' → ' + fmtF_(g.fecha_prevista) + ' · ' + mot;
      }
      const v = x => String(x == null || x === '' ? '—' : x);
      const dif = ['fecha_prevista', 'proveedor', 'monto', 'nota', 'presupuesto_archivo'].filter(k => k in datos && v(String(ex[k]).slice(0, k === 'fecha_prevista' ? 10 : 9999)) !== v(datos[k])).map(k => k + ': ' + v(k === 'fecha_prevista' ? fmtF_(String(ex[k]).slice(0, 10)) : ex[k]) + ' → ' + v(k === 'fecha_prevista' ? fmtF_(datos[k]) : datos[k]));
      actualizar_('Gestiones', 'id', id, datos);
      log_(u.nombre, antes !== g.fecha_prevista ? 'Extendió gestión' : 'Editó gestión', id + ' · ' + t.id + ' · ' + (dif.join(' | ') || 'sin cambios') + (antes !== g.fecha_prevista ? ' · motivo: ' + g.motivo : ''));
    }
    if (r.cid) cache_().put('cid:' + r.cid, id, 21600);
    return { id: id };
  });
}
function cerrarGestion_(r) {
  const u = puedeCargar_(sesion_(r.token));
  const mot = String(r.motivo || '').trim();
  if (!mot) throw new Error('Contá por qué se cierra sin cargar el documento.');
  return conLock_(() => {
    const g = leerSi_('Gestiones').find(x => x.id === r.id);
    if (!g) throw new Error('Gestión inexistente.');
    if (g.estado === 'Cerrada') return true;
    actualizar_('Gestiones', 'id', g.id, { estado: 'Cerrada', cerrada_el: ahora_(), cerrada_por: u.nombre, cierre: mot });
    log_(u.nombre, 'Cerró gestión', g.id + ' · ' + g.tema_id + ' · sin documento · ' + mot);
    return true;
  });
}

// ===================== RESPALDO MENSUAL Y EVOLUCIÓN =====================
const RESPALDOS_A_GUARDAR = 12;
function instalarRespaldo_() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'respaldoMensual').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('respaldoMensual').timeBased().onMonthDay(1).atHour(4).inTimezone(ZONA).create();
}
// El día 1: guarda el cumplimiento del mes que terminó y copia la planilla en "Respaldos" (quedan los últimos 12).
function respaldoMensual() {
  const hoy = hoy_(), d = new Date(hoy.slice(0, 7) + '-01T12:00:00'); d.setDate(0);
  const fin = Utilities.formatDate(d, ZONA, 'yyyy-MM-dd'), mes = fin.slice(0, 7);
  try { guardarEvolucion_(mes, fin); } catch (e) { log_('Sistema', 'Error al guardar evolución', String(e.message || e)); }
  try {
    const dest = carpeta_('Respaldos', true), nombre = 'Respaldo ' + mes + ' · ' + ss_().getName();
    DriveApp.getFileById(ss_().getId()).makeCopy(nombre, dest);
    const L = []; const it = dest.getFiles(); while (it.hasNext()) L.push(it.next());
    L.filter(f => /^Respaldo \d{4}-\d{2}/.test(f.getName())).sort((a, b) => b.getName().localeCompare(a.getName())).slice(RESPALDOS_A_GUARDAR).forEach(f => f.setTrashed(true));
    log_('Sistema', 'Respaldo mensual', nombre);
  } catch (e) { log_('Sistema', 'Error en el respaldo mensual', String(e.message || e)); }
}
function guardarEvolucion_(mes, fin) {
  hojaSi_('Evolucion');
  if (leer_('Evolucion').some(x => String(x.mes).slice(0, 7) === mes)) return;
  const regs = leer_('Registros').filter(r => r.fecha ? String(r.fecha).slice(0, 10) <= fin : +r.anio && +r.anio <= +fin.slice(0, 4));
  const gs = leerSi_('Gestiones'), EQ = leerSi_('Equipos'), E = [].concat.apply([], leer_('Temas').map(t => estadosTema_(t, regs, fin, EQ)));
  const c = k => E.filter(e => e.est === k).length, cuentan = E.filter(e => ['Vigente', 'Por vencer', 'Vencido', 'Falta documento', 'Sin registro'].indexOf(e.est) >= 0).length;
  const enG = E.filter(e => e.est === 'Vencido' && gs.some(g => String(g.tema_id).trim() === String(e.t.id).trim() && (!e.t._ed || edCruzan_(edLista_(g.edificio), [e.t._ed])) && String(g.creado_el).slice(0, 10) <= fin && (g.estado !== 'Cerrada' || String(g.cerrada_el).slice(0, 10) > fin))).length;
  agregar_('Evolucion', { mes: "'" + mes, cumplimiento: cuentan ? Math.round((c('Vigente') + c('Por vencer')) / cuentan * 1000) / 10 : '', temas_cuentan: cuentan,
    vigentes: c('Vigente'), por_vencer: c('Por vencer'), vencidos: c('Vencido'), en_gestion: enG, falta_documento: c('Falta documento'), sin_registro: c('Sin registro'), guardado_el: ahora_() });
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
  instalarRespaldo_(); informe.push('Respaldo mensual: el día 1 de cada mes (se guardan los últimos ' + RESPALDOS_A_GUARDAR + ')');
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
