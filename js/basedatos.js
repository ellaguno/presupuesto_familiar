/* ============================================================
   basedatos.js — persistencia en un archivo SQLite real
   (presupuesto.db) dentro de la carpeta que el usuario elija,
   usando sql.js (SQLite en WebAssembly) y la File System
   Access API (Chrome/Edge). Expone el objeto global `BaseDatos`.

   El archivo se conecta una vez desde Configuración; el
   manejador se recuerda en IndexedDB y en visitas siguientes
   solo hace falta re-autorizar el acceso (o nada, si Chrome
   guardó el permiso). localStorage se mantiene como espejo,
   pero cuando hay archivo conectado, el archivo manda.

   Esquema:
     general(campo, valor)         familia, meta_emergencia, version
     miembros(id, nombre, emoji)
     categorias(id, nombre, tipo)
     movimientos(id, fecha, tipo, categoria_id, miembro_id, monto, nota)
     presupuestos(mes, clave, monto)  clave = id de categoría | 'ahorro' | 'emergencia'
   ============================================================ */

const BaseDatos = (() => {
  const soportado = 'showSaveFilePicker' in window && 'showOpenFilePicker' in window;
  let SQL = null;        // módulo sql.js (se carga bajo demanda)
  let manejador = null;  // FileSystemFileHandle de presupuesto.db
  let estadoConexion = soportado ? 'desconectado' : 'sin-soporte';
  let temporizador = null;
  let escribiendo = Promise.resolve();

  /* ---------- IndexedDB: recordar el manejador entre sesiones ---------- */

  const IDB_NOMBRE = 'presupuestoFamiliarArchivos';
  const ALMACEN = 'manejadores';

  function idb() {
    return new Promise((res, rej) => {
      const pet = indexedDB.open(IDB_NOMBRE, 1);
      pet.onupgradeneeded = () => pet.result.createObjectStore(ALMACEN);
      pet.onsuccess = () => res(pet.result);
      pet.onerror = () => rej(pet.error);
    });
  }
  async function idbEscribir(clave, valor) {
    const d = await idb();
    return new Promise((res, rej) => {
      const tx = d.transaction(ALMACEN, 'readwrite');
      tx.objectStore(ALMACEN).put(valor, clave);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  }
  async function idbLeer(clave) {
    const d = await idb();
    return new Promise((res, rej) => {
      const pet = d.transaction(ALMACEN).objectStore(ALMACEN).get(clave);
      pet.onsuccess = () => res(pet.result || null);
      pet.onerror = () => rej(pet.error);
    });
  }
  async function idbBorrar(clave) {
    const d = await idb();
    return new Promise((res, rej) => {
      const tx = d.transaction(ALMACEN, 'readwrite');
      tx.objectStore(ALMACEN).delete(clave);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  }

  /* ---------- sql.js: estado <-> bytes de SQLite ---------- */

  async function iniciarSQL() {
    if (!SQL) SQL = await initSqlJs({ locateFile: archivo => 'js/lib/' + archivo });
    return SQL;
  }

  async function estadoABytes(estado) {
    await iniciarSQL();
    const db = new SQL.Database();
    db.run(`
      CREATE TABLE general (campo TEXT PRIMARY KEY, valor TEXT);
      CREATE TABLE miembros (id TEXT PRIMARY KEY, nombre TEXT NOT NULL, emoji TEXT);
      CREATE TABLE categorias (id TEXT PRIMARY KEY, nombre TEXT NOT NULL, tipo TEXT NOT NULL);
      CREATE TABLE movimientos (
        id TEXT PRIMARY KEY, fecha TEXT NOT NULL, tipo TEXT NOT NULL,
        categoria_id TEXT, miembro_id TEXT, monto REAL NOT NULL, nota TEXT);
      CREATE TABLE presupuestos (mes TEXT NOT NULL, clave TEXT NOT NULL, monto REAL NOT NULL,
        PRIMARY KEY (mes, clave));
    `);
    const gen = db.prepare('INSERT INTO general VALUES (?, ?)');
    gen.run(['version', String(estado.version || 1)]);
    gen.run(['familia', estado.familia || '']);
    gen.run(['meta_emergencia', String(estado.fondoEmergencia.meta || 0)]);
    gen.free();

    const im = db.prepare('INSERT INTO miembros VALUES (?, ?, ?)');
    for (const m of estado.miembros) im.run([m.id, m.nombre, m.emoji || '']);
    im.free();

    const ic = db.prepare('INSERT INTO categorias VALUES (?, ?, ?)');
    for (const c of estado.categorias) ic.run([c.id, c.nombre, c.tipo]);
    ic.free();

    const iv = db.prepare('INSERT INTO movimientos VALUES (?, ?, ?, ?, ?, ?, ?)');
    for (const m of estado.movimientos) {
      iv.run([m.id, m.fecha, m.tipo, m.categoriaId || null, m.miembroId || null, m.monto, m.nota || '']);
    }
    iv.free();

    const ip = db.prepare('INSERT INTO presupuestos VALUES (?, ?, ?)');
    for (const [mes, p] of Object.entries(estado.presupuestos)) {
      for (const [catId, monto] of Object.entries(p.planes || {})) {
        if (monto > 0) ip.run([mes, catId, monto]);
      }
      if (p.ahorroPlan > 0) ip.run([mes, 'ahorro', p.ahorroPlan]);
      if (p.emergenciaPlan > 0) ip.run([mes, 'emergencia', p.emergenciaPlan]);
    }
    ip.free();

    const bytes = db.export();
    db.close();
    return bytes;
  }

  async function bytesAEstado(bytes) {
    await iniciarSQL();
    const db = new SQL.Database(bytes);
    const filas = (sql) => {
      const res = db.exec(sql);
      if (!res.length) return [];
      const { columns, values } = res[0];
      return values.map(v => Object.fromEntries(columns.map((c, i) => [c, v[i]])));
    };
    try {
      const e = Datos.estadoInicial();
      const general = Object.fromEntries(filas('SELECT campo, valor FROM general').map(f => [f.campo, f.valor]));
      e.familia = general.familia || '';
      e.fondoEmergencia.meta = Number(general.meta_emergencia) || 0;
      e.miembros = filas('SELECT * FROM miembros').map(f =>
        ({ id: f.id, nombre: f.nombre, emoji: f.emoji || '😀' }));
      e.categorias = filas('SELECT * FROM categorias').map(f =>
        ({ id: f.id, nombre: f.nombre, tipo: f.tipo }));
      e.movimientos = filas('SELECT * FROM movimientos').map(f => ({
        id: f.id, fecha: f.fecha, tipo: f.tipo,
        categoriaId: f.categoria_id || null, miembroId: f.miembro_id || null,
        monto: f.monto, nota: f.nota || '',
      }));
      e.presupuestos = {};
      for (const f of filas('SELECT * FROM presupuestos')) {
        const plan = Datos.planDelMes(e, f.mes);
        if (f.clave === 'ahorro') plan.ahorroPlan = f.monto;
        else if (f.clave === 'emergencia') plan.emergenciaPlan = f.monto;
        else plan.planes[f.clave] = f.monto;
      }
      return e;
    } finally {
      db.close();
    }
  }

  /* ---------- Conexión con el archivo ---------- */

  const TIPOS_ARCHIVO = [{
    description: 'Base de datos SQLite',
    accept: { 'application/x-sqlite3': ['.db', '.sqlite', '.sqlite3'] },
  }];

  // Al arrancar: recupera el manejador recordado y consulta su permiso.
  async function preparar() {
    if (!soportado) return estadoConexion;
    try {
      manejador = await idbLeer('bd');
      if (!manejador) { estadoConexion = 'desconectado'; return estadoConexion; }
      const permiso = await manejador.queryPermission({ mode: 'readwrite' });
      estadoConexion = permiso === 'granted' ? 'conectado' : 'requiere-permiso';
    } catch (e) {
      console.warn('No se pudo restaurar la conexión con el archivo:', e);
      estadoConexion = 'desconectado';
    }
    return estadoConexion;
  }

  // Requiere un gesto del usuario (clic).
  async function autorizar() {
    if (!manejador) return false;
    const permiso = await manejador.requestPermission({ mode: 'readwrite' });
    estadoConexion = permiso === 'granted' ? 'conectado' : 'requiere-permiso';
    return estadoConexion === 'conectado';
  }

  // Crear un archivo nuevo (el estado actual se escribe en él).
  async function crearArchivo(estado) {
    try {
      manejador = await showSaveFilePicker({
        suggestedName: 'presupuesto.db', types: TIPOS_ARCHIVO,
      });
    } catch (e) {
      if (e.name === 'AbortError') return false; // canceló el diálogo
      throw e;
    }
    await idbEscribir('bd', manejador);
    estadoConexion = 'conectado';
    await escribir(estado);
    return true;
  }

  // Abrir un archivo existente. Si tiene datos, regresa el estado leído
  // (el archivo manda); si está vacío, regresa null.
  async function abrirArchivo() {
    let seleccion;
    try {
      [seleccion] = await showOpenFilePicker({ types: TIPOS_ARCHIVO });
    } catch (e) {
      if (e.name === 'AbortError') return { cancelado: true };
      throw e;
    }
    manejador = seleccion;
    await idbEscribir('bd', manejador);
    estadoConexion = 'conectado';
    return { estado: await leer() };
  }

  async function leer() {
    if (!manejador) return null;
    const archivo = await manejador.getFile();
    if (archivo.size === 0) return null;
    return bytesAEstado(new Uint8Array(await archivo.arrayBuffer()));
  }

  async function escribir(estado) {
    if (!manejador || estadoConexion !== 'conectado') return;
    // Serializa las escrituras para no encimarlas.
    escribiendo = escribiendo.then(async () => {
      const bytes = await estadoABytes(estado);
      const flujo = await manejador.createWritable();
      await flujo.write(bytes);
      await flujo.close();
    }).catch(e => console.error('Error al escribir presupuesto.db:', e));
    return escribiendo;
  }

  // Guardado con pequeña espera para agrupar cambios seguidos.
  function sincronizar(estado) {
    clearTimeout(temporizador);
    temporizador = setTimeout(() => escribir(estado), 400);
  }

  async function desconectar() {
    clearTimeout(temporizador);
    await idbBorrar('bd');
    manejador = null;
    estadoConexion = soportado ? 'desconectado' : 'sin-soporte';
  }

  return {
    soportado,
    estado: () => estadoConexion,
    nombreArchivo: () => (manejador ? manejador.name : ''),
    preparar, autorizar, crearArchivo, abrirArchivo, leer, escribir, sincronizar, desconectar,
    // expuestos para pruebas
    _estadoABytes: estadoABytes, _bytesAEstado: bytesAEstado,
  };
})();
