/* ============================================================
   datos.js — modelo de datos y persistencia (localStorage)
   Expone el objeto global `Datos`.
   ============================================================ */

const Datos = (() => {
  const CLAVE = 'presupuestoFamiliar';
  const CLAVE_PERFIL = 'presupuestoFamiliarPerfil';
  const VERSION = 1;

  // tipo: "ingreso" | "fijo" | "variable"
  // (ahorro y fondo de emergencia no usan categoría)
  const CATEGORIAS_INICIALES = [
    ['Sueldo', 'ingreso'],
    ['Otros ingresos', 'ingreso'],
    ['Renta / Hipoteca', 'fijo'],
    ['Luz', 'fijo'],
    ['Agua', 'fijo'],
    ['Internet / Teléfono', 'fijo'],
    ['Colegiaturas', 'fijo'],
    ['Súper / Despensa', 'variable'],
    ['Transporte / Gasolina', 'variable'],
    ['Salud', 'variable'],
    ['Entretenimiento', 'variable'],
    ['Ropa', 'variable'],
    ['Otros gastos', 'variable'],
  ];

  const TIPOS_MOVIMIENTO = ['ingreso', 'fijo', 'variable', 'ahorro', 'emergencia'];

  function nuevoId() {
    return (crypto.randomUUID) ? crypto.randomUUID()
      : 'id-' + Date.now() + '-' + Math.random().toString(36).slice(2);
  }

  function estadoInicial() {
    return {
      version: VERSION,
      familia: '',
      miembros: [],
      categorias: CATEGORIAS_INICIALES.map(([nombre, tipo]) => ({ id: nuevoId(), nombre, tipo })),
      // presupuestos["YYYY-MM"] = { planes: {catId: monto}, ahorroPlan, emergenciaPlan }
      presupuestos: {},
      // movimientos: monto siempre > 0 excepto ahorro/emergencia, donde
      // un retiro se guarda con monto negativo.
      movimientos: [],
      fondoEmergencia: { meta: 0 },
    };
  }

  // Juego de datos de ejemplo: 3 meses de movimientos de una familia
  // de cuatro, con presupuestos y fondo de emergencia con meta.
  function estadoDemo() {
    const e = estadoInicial();
    e.familia = 'Familia Demo';
    e.miembros = [
      { id: nuevoId(), nombre: 'Ana', emoji: '👩' },
      { id: nuevoId(), nombre: 'Beto', emoji: '👨' },
      { id: nuevoId(), nombre: 'Carla', emoji: '👧' },
      { id: nuevoId(), nombre: 'Dani', emoji: '👦' },
    ];
    const [ana, beto, carla, dani] = e.miembros.map(m => m.id);
    const cat = nombre => e.categorias.find(c => c.nombre === nombre).id;
    const hoy = new Date();
    const mes = desp => {
      const d = new Date(hoy.getFullYear(), hoy.getMonth() + desp, 1);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    };
    const mov = (desp, dia, tipo, catNombre, miembroId, monto, nota = '') => {
      if (desp === 0 && dia > hoy.getDate()) return; // nada a futuro en el mes actual
      e.movimientos.push({
        id: nuevoId(), fecha: `${mes(desp)}-${String(dia).padStart(2, '0')}`,
        tipo, categoriaId: catNombre ? cat(catNombre) : null, miembroId, monto, nota,
      });
    };

    for (let d = -2; d <= 0; d++) {
      const v = (d + 3) * 40; // pequeña variación entre meses
      mov(d, 1, 'ingreso', 'Sueldo', ana, 18500, 'Quincena 1');
      mov(d, 15, 'ingreso', 'Sueldo', beto, 14000, 'Quincena');
      mov(d, 3, 'fijo', 'Renta / Hipoteca', ana, 9500);
      mov(d, 4, 'fijo', 'Colegiaturas', beto, 3800, 'Carla y Dani');
      mov(d, 5, 'fijo', 'Internet / Teléfono', ana, 599);
      mov(d, 8, 'fijo', 'Luz', beto, 380 + v);
      mov(d, 10, 'fijo', 'Agua', ana, 310);
      mov(d, 6, 'variable', 'Súper / Despensa', ana, 1650 + v);
      mov(d, 13, 'variable', 'Súper / Despensa', beto, 1480);
      mov(d, 20, 'variable', 'Súper / Despensa', ana, 1720 - v);
      mov(d, 27, 'variable', 'Súper / Despensa', beto, 1590);
      mov(d, 7, 'variable', 'Transporte / Gasolina', beto, 950);
      mov(d, 21, 'variable', 'Transporte / Gasolina', ana, 870);
      mov(d, 14, 'variable', 'Entretenimiento', carla, 780, 'Cine y salidas');
      mov(d, 28, 'ahorro', null, ana, 2500, 'Ahorro del mes');
      mov(d, 28, 'emergencia', null, beto, 1500, 'Aportación mensual');
      Object.assign(planDelMes(e, mes(d)), {
        planes: {
          [cat('Sueldo')]: 32500, [cat('Renta / Hipoteca')]: 9500,
          [cat('Luz')]: 550, [cat('Agua')]: 350, [cat('Internet / Teléfono')]: 599,
          [cat('Colegiaturas')]: 3800, [cat('Súper / Despensa')]: 6500,
          [cat('Transporte / Gasolina')]: 2000, [cat('Salud')]: 800,
          [cat('Entretenimiento')]: 1000, [cat('Ropa')]: 800,
        },
        ahorroPlan: 2500, emergenciaPlan: 1500,
      });
    }
    mov(-1, 16, 'variable', 'Ropa', dani, 1250, 'Uniformes');
    mov(-1, 22, 'emergencia', null, ana, -800, 'Reparación del auto');
    mov(0, 9, 'variable', 'Salud', ana, 640, 'Farmacia');
    e.fondoEmergencia.meta = 60000;
    return e;
  }

  function validar(obj) {
    if (!obj || typeof obj !== 'object') throw new Error('El archivo no es un respaldo válido.');
    const campos = ['familia', 'miembros', 'categorias', 'presupuestos', 'movimientos', 'fondoEmergencia'];
    for (const c of campos) {
      if (!(c in obj)) throw new Error(`Al respaldo le falta el campo "${c}".`);
    }
    if (!Array.isArray(obj.miembros) || !Array.isArray(obj.categorias) || !Array.isArray(obj.movimientos)) {
      throw new Error('El respaldo tiene un formato incorrecto.');
    }
    return true;
  }

  function migrar(obj) {
    // Punto de extensión para versiones futuras del formato.
    if (!obj.version) obj.version = VERSION;
    return obj;
  }

  function cargar() {
    try {
      const crudo = localStorage.getItem(CLAVE);
      if (!crudo) return estadoInicial();
      const obj = JSON.parse(crudo);
      validar(obj);
      return migrar(obj);
    } catch (e) {
      console.warn('No se pudo cargar el estado guardado:', e);
      return estadoInicial();
    }
  }

  function guardar(estado) {
    localStorage.setItem(CLAVE, JSON.stringify(estado));
  }

  function borrarTodo() {
    localStorage.removeItem(CLAVE);
    localStorage.removeItem(CLAVE_PERFIL);
  }

  function perfilGuardado() { return localStorage.getItem(CLAVE_PERFIL) || null; }
  function guardarPerfil(id) {
    if (id) localStorage.setItem(CLAVE_PERFIL, id);
    else localStorage.removeItem(CLAVE_PERFIL);
  }

  /* ---------- Consultas y cálculos ---------- */

  function mesDeFecha(fecha) { return (fecha || '').slice(0, 7); }

  function movimientosDelMes(estado, mes) {
    return estado.movimientos.filter(m => mesDeFecha(m.fecha) === mes);
  }

  function totalesDelMes(estado, mes) {
    const t = { ingresos: 0, fijos: 0, variables: 0, ahorro: 0, emergencia: 0 };
    for (const m of movimientosDelMes(estado, mes)) {
      if (m.tipo === 'ingreso') t.ingresos += m.monto;
      else if (m.tipo === 'fijo') t.fijos += m.monto;
      else if (m.tipo === 'variable') t.variables += m.monto;
      else if (m.tipo === 'ahorro') t.ahorro += m.monto;
      else if (m.tipo === 'emergencia') t.emergencia += m.monto;
    }
    t.gastos = t.fijos + t.variables;
    t.saldo = t.ingresos - t.gastos - t.ahorro - t.emergencia;
    return t;
  }

  function gastoPorCategoria(estado, mes) {
    const mapa = new Map();
    for (const m of movimientosDelMes(estado, mes)) {
      if (m.tipo !== 'fijo' && m.tipo !== 'variable') continue;
      mapa.set(m.categoriaId, (mapa.get(m.categoriaId) || 0) + m.monto);
    }
    return mapa; // categoriaId -> monto
  }

  function gastoPorMiembro(estado, mes) {
    const mapa = new Map();
    for (const m of movimientosDelMes(estado, mes)) {
      if (m.tipo !== 'fijo' && m.tipo !== 'variable') continue;
      mapa.set(m.miembroId, (mapa.get(m.miembroId) || 0) + m.monto);
    }
    return mapa; // miembroId -> monto
  }

  // Saldo histórico acumulado (aportaciones - retiros) hasta la fecha.
  function saldoAcumulado(estado, tipo) {
    return estado.movimientos
      .filter(m => m.tipo === tipo)
      .reduce((s, m) => s + m.monto, 0);
  }

  function gastoUltimosMeses(estado, mesFinal, cuantos) {
    const [a, mm] = mesFinal.split('-').map(Number);
    const lista = [];
    for (let i = cuantos - 1; i >= 0; i--) {
      const d = new Date(a, mm - 1 - i, 1);
      const mes = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      lista.push({ mes, valor: totalesDelMes(estado, mes).gastos });
    }
    return lista;
  }

  // Garantiza que exista la estructura del plan del mes y la regresa.
  function planDelMes(estado, mes) {
    if (!estado.presupuestos[mes]) {
      estado.presupuestos[mes] = { planes: {}, ahorroPlan: 0, emergenciaPlan: 0 };
    }
    return estado.presupuestos[mes];
  }

  function mesAnterior(mes) {
    const [a, mm] = mes.split('-').map(Number);
    const d = new Date(a, mm - 2, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }

  function categoriaPorId(estado, id) {
    return estado.categorias.find(c => c.id === id) || null;
  }

  function miembroPorId(estado, id) {
    return estado.miembros.find(m => m.id === id) || null;
  }

  function categoriaEnUso(estado, id) {
    return estado.movimientos.some(m => m.categoriaId === id) ||
      Object.values(estado.presupuestos).some(p => p.planes && p.planes[id]);
  }

  /* ---------- Exportar / importar ---------- */

  function exportarJSON(estado) {
    const copia = { ...estado, exportadoEl: new Date().toISOString() };
    return JSON.stringify(copia, null, 2);
  }

  function importarJSON(texto) {
    const obj = JSON.parse(texto);
    validar(obj);
    delete obj.exportadoEl;
    return migrar(obj);
  }

  return {
    TIPOS_MOVIMIENTO,
    nuevoId, estadoInicial, estadoDemo, cargar, guardar, borrarTodo,
    perfilGuardado, guardarPerfil,
    mesDeFecha, movimientosDelMes, totalesDelMes,
    gastoPorCategoria, gastoPorMiembro, saldoAcumulado, gastoUltimosMeses,
    planDelMes, mesAnterior, categoriaPorId, miembroPorId, categoriaEnUso,
    exportarJSON, importarJSON,
  };
})();
