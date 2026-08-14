/* ============================================================
   excel.js — exportar e importar respaldos en formato Excel
   (.xlsx) usando SheetJS (js/lib/xlsx.full.min.js).
   Expone el objeto global `ExcelRespaldo`.

   El libro exportado tiene las hojas:
   - Movimientos:  Fecha | Tipo | Categoría | Quién | Nota | Monto
   - Presupuestos: Mes | Concepto | Monto
   - Categorías:   Nombre | Tipo
   - Miembros:     Nombre | Emoji
   - General:      Campo | Valor
   Al importar solo es obligatoria la hoja "Movimientos"; las
   categorías y miembros faltantes se crean a partir de ella.
   ============================================================ */

const ExcelRespaldo = (() => {
  const ETIQUETA_TIPO = {
    ingreso: 'Ingreso', fijo: 'Gasto fijo', variable: 'Gasto variable',
    ahorro: 'Ahorro', emergencia: 'Fondo de emergencia',
  };

  const normalizar = t => String(t ?? '').trim().toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  const TIPO_DESDE_ETIQUETA = {};
  for (const [clave, etiqueta] of Object.entries(ETIQUETA_TIPO)) {
    TIPO_DESDE_ETIQUETA[normalizar(etiqueta)] = clave;
    TIPO_DESDE_ETIQUETA[clave] = clave;
  }

  /* ---------- Exportar ---------- */

  function crearLibro(estado) {
    const nombreCat = id => (estado.categorias.find(c => c.id === id) || {}).nombre || '';
    const nombreMiembro = id => (estado.miembros.find(m => m.id === id) || {}).nombre || '';

    const wb = XLSX.utils.book_new();

    const movs = [['Fecha', 'Tipo', 'Categoría', 'Quién', 'Nota', 'Monto']];
    for (const m of [...estado.movimientos].sort((a, b) => a.fecha.localeCompare(b.fecha))) {
      movs.push([
        m.fecha, ETIQUETA_TIPO[m.tipo] || m.tipo,
        m.categoriaId ? nombreCat(m.categoriaId) : '',
        nombreMiembro(m.miembroId), m.nota || '', m.monto,
      ]);
    }
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(movs), 'Movimientos');

    const pres = [['Mes', 'Concepto', 'Monto']];
    for (const [mes, p] of Object.entries(estado.presupuestos)) {
      for (const [catId, monto] of Object.entries(p.planes || {})) {
        if (monto > 0) pres.push([mes, nombreCat(catId), monto]);
      }
      if (p.ahorroPlan > 0) pres.push([mes, 'Ahorro', p.ahorroPlan]);
      if (p.emergenciaPlan > 0) pres.push([mes, 'Fondo de emergencia', p.emergenciaPlan]);
    }
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(pres), 'Presupuestos');

    const cats = [['Nombre', 'Tipo'],
      ...estado.categorias.map(c => [c.nombre, ETIQUETA_TIPO[c.tipo] || c.tipo])];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(cats), 'Categorías');

    const miems = [['Nombre', 'Emoji'], ...estado.miembros.map(m => [m.nombre, m.emoji])];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(miems), 'Miembros');

    const gen = [['Campo', 'Valor'],
      ['Familia', estado.familia || ''],
      ['Meta fondo de emergencia', estado.fondoEmergencia.meta || 0]];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(gen), 'General');

    return wb;
  }

  function exportar(estado, nombreArchivo) {
    XLSX.writeFile(crearLibro(estado), nombreArchivo);
  }

  /* ---------- Importar ---------- */

  const pad = n => String(n).padStart(2, '0');

  // Acepta Date, "YYYY-MM-DD", "DD/MM/YYYY" o número de serie de Excel.
  function textoFecha(v) {
    if (v instanceof Date && !isNaN(v)) {
      return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
    }
    if (typeof v === 'number' && isFinite(v)) {
      const d = XLSX.SSF.parse_date_code(v);
      return d ? `${d.y}-${pad(d.m)}-${pad(d.d)}` : '';
    }
    const s = String(v).trim();
    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); // DD/MM/AAAA
    if (m) return `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
    return '';
  }

  function textoMes(v) {
    if (v instanceof Date && !isNaN(v)) return `${v.getFullYear()}-${pad(v.getMonth() + 1)}`;
    const fecha = textoFecha(v);
    if (fecha) return fecha.slice(0, 7);
    const m = String(v).trim().match(/^(\d{4})-(\d{1,2})$/);
    return m ? `${m[1]}-${pad(m[2])}` : '';
  }

  // Busca una columna por nombre sin importar mayúsculas o acentos.
  function campo(fila, nombre) {
    for (const k of Object.keys(fila)) {
      if (normalizar(k) === nombre) return fila[k];
    }
    return '';
  }

  function importar(datosBinarios) {
    const wb = XLSX.read(datosBinarios, { type: 'array', cellDates: true });
    const hoja = (...nombres) => {
      for (const n of wb.SheetNames) {
        if (nombres.some(x => normalizar(x) === normalizar(n))) {
          return XLSX.utils.sheet_to_json(wb.Sheets[n], { defval: '' });
        }
      }
      return null;
    };

    const filasMov = hoja('Movimientos');
    if (!filasMov) throw new Error('El archivo no tiene una hoja llamada "Movimientos".');

    const e = Datos.estadoInicial();
    e.categorias = [];
    e.miembros = [];

    for (const fila of hoja('Categorías') || []) {
      const nombre = String(campo(fila, 'nombre')).trim();
      if (!nombre) continue;
      const tipo = TIPO_DESDE_ETIQUETA[normalizar(campo(fila, 'tipo'))];
      e.categorias.push({
        id: Datos.nuevoId(), nombre,
        tipo: ['ingreso', 'fijo', 'variable'].includes(tipo) ? tipo : 'variable',
      });
    }
    for (const fila of hoja('Miembros') || []) {
      const nombre = String(campo(fila, 'nombre')).trim();
      if (!nombre) continue;
      e.miembros.push({ id: Datos.nuevoId(), nombre, emoji: String(campo(fila, 'emoji')).trim() || '😀' });
    }

    const obtenerCategoria = (nombre, tipoMov) => {
      let c = e.categorias.find(x => normalizar(x.nombre) === normalizar(nombre));
      if (!c) {
        c = {
          id: Datos.nuevoId(), nombre: String(nombre).trim(),
          tipo: ['ingreso', 'fijo', 'variable'].includes(tipoMov) ? tipoMov : 'variable',
        };
        e.categorias.push(c);
      }
      return c;
    };
    const obtenerMiembro = nombre => {
      let m = e.miembros.find(x => normalizar(x.nombre) === normalizar(nombre));
      if (!m) {
        m = { id: Datos.nuevoId(), nombre: String(nombre).trim(), emoji: '😀' };
        e.miembros.push(m);
      }
      return m;
    };

    let omitidos = 0;
    for (const fila of filasMov) {
      const tipo = TIPO_DESDE_ETIQUETA[normalizar(campo(fila, 'tipo'))];
      const monto = Number(campo(fila, 'monto'));
      const fecha = textoFecha(campo(fila, 'fecha'));
      if (!tipo || !fecha || !isFinite(monto) || monto === 0) { omitidos++; continue; }
      const esFondo = tipo === 'ahorro' || tipo === 'emergencia';
      const nombreCat = String(campo(fila, 'categoria')).trim();
      e.movimientos.push({
        id: Datos.nuevoId(), fecha, tipo,
        categoriaId: esFondo ? null : obtenerCategoria(nombreCat || 'Sin categoría', tipo).id,
        miembroId: obtenerMiembro(String(campo(fila, 'quien')).trim() || 'Familia').id,
        monto, nota: String(campo(fila, 'nota')).trim(),
      });
    }
    if (!e.movimientos.length) {
      throw new Error('La hoja "Movimientos" no tiene renglones válidos (revisa Fecha, Tipo y Monto).');
    }

    for (const fila of hoja('Presupuestos') || []) {
      const mes = textoMes(campo(fila, 'mes'));
      const concepto = String(campo(fila, 'concepto')).trim();
      const monto = Number(campo(fila, 'monto'));
      if (!mes || !concepto || !(monto > 0)) continue;
      const plan = Datos.planDelMes(e, mes);
      const clave = normalizar(concepto);
      if (clave === 'ahorro') plan.ahorroPlan = monto;
      else if (clave === 'fondo de emergencia') plan.emergenciaPlan = monto;
      else plan.planes[obtenerCategoria(concepto, 'variable').id] = monto;
    }

    for (const fila of hoja('General') || []) {
      const clave = normalizar(campo(fila, 'campo'));
      const valor = campo(fila, 'valor');
      if (clave === 'familia') e.familia = String(valor).trim();
      else if (clave.startsWith('meta')) e.fondoEmergencia.meta = Number(valor) || 0;
    }

    return { estado: e, omitidos };
  }

  return { crearLibro, exportar, importar };
})();
