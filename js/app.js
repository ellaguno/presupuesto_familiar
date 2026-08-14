/* ============================================================
   app.js — lógica de la interfaz: navegación, vistas y eventos.
   Requiere datos.js y graficas.js cargados antes.
   ============================================================ */

(() => {
  'use strict';

  let estado = Datos.cargar();
  let vista = 'inicio';
  let mesActual = mesDeHoy();
  let perfilActivo = null;
  let eligiendoPerfil = false;
  let editandoMovimientoId = null;
  let filtros = { tipo: '', categoria: '', miembro: '' };

  const EMOJIS = ['😀', '😎', '🦊', '🐱', '🐶', '🦁', '🐼', '🐵', '🦄', '🐯', '👧', '👦', '👩', '👨', '👵', '👴'];
  const NOMBRE_TIPO = {
    ingreso: 'Ingreso', fijo: 'Gasto fijo', variable: 'Gasto variable',
    ahorro: 'Ahorro', emergencia: 'Fondo de emergencia',
  };

  const $ = sel => document.querySelector(sel);
  const contenido = $('#contenido');
  const fmtMoneda = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });

  const dinero = n => fmtMoneda.format(n || 0);
  const esc = t => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  function mesDeHoy() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }
  function hoyISO() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  function nombreMes(mes) {
    const [a, m] = mes.split('-').map(Number);
    return new Date(a, m - 1, 1).toLocaleDateString('es-MX', { month: 'long', year: 'numeric' });
  }
  function fechaCorta(fecha) {
    const [a, m, d] = fecha.split('-').map(Number);
    return new Date(a, m - 1, d).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' });
  }

  // Guarda en localStorage (espejo) y, si hay archivo SQLite conectado, también ahí.
  function persistir() {
    Datos.guardar(estado);
    if (BaseDatos.estado() === 'conectado') BaseDatos.sincronizar(estado);
  }
  function guardarYRender() { persistir(); render(); }

  // Color estable por entidad: los primeros 8 miembros/categorías de gasto
  // reciben un espacio fijo de la paleta; el resto cae en "Otros" (gris).
  function slotMiembro(id) {
    const i = estado.miembros.findIndex(m => m.id === id);
    return (i >= 0 && i < Graficas.MAX_SERIES) ? i : null;
  }
  function slotCategoriaGasto(id) {
    const gastos = estado.categorias.filter(c => c.tipo === 'fijo' || c.tipo === 'variable');
    const i = gastos.findIndex(c => c.id === id);
    return (i >= 0 && i < Graficas.MAX_SERIES) ? i : null;
  }

  function nombreCategoria(id) {
    const c = Datos.categoriaPorId(estado, id);
    return c ? c.nombre : '—';
  }
  function chipMiembro(id) {
    const m = Datos.miembroPorId(estado, id);
    if (!m) return '<span class="nota-tenue">—</span>';
    return `<span class="chip-miembro"><span>${esc(m.emoji)}</span>${esc(m.nombre)}</span>`;
  }

  /* =========================================================
     Render principal
     ========================================================= */

  function render() {
    perfilActivo = Datos.miembroPorId(estado, Datos.perfilGuardado());

    if (estado.miembros.length === 0) {
      document.body.classList.add('sin-cromo');
      renderConfiguracionInicial();
      return;
    }
    if (!perfilActivo || eligiendoPerfil) {
      document.body.classList.add('sin-cromo');
      renderSeleccionPerfil();
      return;
    }
    document.body.classList.remove('sin-cromo');

    $('#titulo-familia').textContent = estado.familia || 'Presupuesto Familiar';
    $('#selector-mes').value = mesActual;
    $('#btn-perfil').innerHTML = `${esc(perfilActivo.emoji)} ${esc(perfilActivo.nombre)}`;
    document.querySelectorAll('#pestanas button').forEach(b =>
      b.classList.toggle('activa', b.dataset.vista === vista));

    const vistas = {
      inicio: renderInicio, movimientos: renderMovimientos,
      presupuesto: renderPresupuesto, familia: renderFamilia, config: renderConfig,
    };
    (vistas[vista] || renderInicio)();
    pintarAvisoBD();
    Graficas.activarTooltips(contenido);
    activarConfirmaciones();
  }

  // Aviso cuando hay un archivo SQLite recordado pero falta re-autorizar el acceso.
  function pintarAvisoBD() {
    if (BaseDatos.estado() !== 'requiere-permiso') return;
    contenido.insertAdjacentHTML('afterbegin', `
      <div class="tarjeta" style="border-color:var(--estado-alerta)">
        <div class="acciones">
          <span>🔒 El archivo <strong>${esc(BaseDatos.nombreArchivo() || 'presupuesto.db')}</strong>
            está conectado pero el navegador pide confirmar el acceso.</span>
          <button class="principal" id="btn-autorizar-bd">Autorizar y cargar</button>
        </div>
      </div>`);
    $('#btn-autorizar-bd').addEventListener('click', async () => {
      if (await BaseDatos.autorizar()) {
        const deArchivo = await BaseDatos.leer().catch(e => {
          console.error('No se pudo leer el archivo SQLite:', e);
          return null;
        });
        if (deArchivo) {
          estado = deArchivo;
          Datos.guardar(estado);
        } else {
          await BaseDatos.escribir(estado); // archivo vacío: se llena con lo actual
        }
        render();
      }
    });
  }

  // Botones destructivos: primer clic "arma" el botón, segundo clic ejecuta.
  function activarConfirmaciones() {
    contenido.querySelectorAll('[data-confirmar]').forEach(btn => {
      btn.addEventListener('click', ev => {
        if (!btn.dataset.armado) {
          ev.stopImmediatePropagation();
          btn.dataset.armado = '1';
          btn.dataset.textoOriginal = btn.textContent;
          btn.textContent = '¿Seguro?';
          setTimeout(() => {
            if (btn.isConnected) {
              delete btn.dataset.armado;
              btn.textContent = btn.dataset.textoOriginal;
            }
          }, 3000);
        }
      }, { capture: true });
    });
  }

  /* =========================================================
     Pantallas iniciales
     ========================================================= */

  function renderConfiguracionInicial() {
    contenido.innerHTML = `
      <div class="pantalla-centrada"><div class="tarjeta">
        <h2>👋 ¡Bienvenidos!</h2>
        <p class="nota-tenue">Vamos a preparar el presupuesto de tu familia.
        Escribe el nombre de la familia y agrega a sus miembros.</p>
        <form id="form-inicial" class="formulario">
          <label class="campo"><span>Nombre de la familia</span>
            <input name="familia" placeholder="Ej. Familia Llaguno" required>
          </label>
          <div id="lista-nuevos" class="lista-simple"></div>
          <div class="acciones">
            <button type="button" class="secundario" id="btn-agregar-miembro">+ Agregar miembro</button>
          </div>
          <button type="submit" class="principal">Comenzar</button>
          <button type="button" class="secundario" id="btn-demo-inicial">🧪 O explora con datos de ejemplo</button>
        </form>
      </div></div>`;

    const lista = $('#lista-nuevos');
    function filaMiembro() {
      const div = document.createElement('div');
      div.className = 'renglon';
      const opciones = EMOJIS.map(e => `<option>${e}</option>`).join('');
      div.innerHTML = `
        <select name="emoji" title="Avatar">${opciones}</select>
        <input name="nombre" placeholder="Nombre" required style="flex:1">`;
      div.querySelector('select').value = EMOJIS[lista.children.length % EMOJIS.length];
      lista.appendChild(div);
    }
    filaMiembro(); filaMiembro();
    $('#btn-agregar-miembro').addEventListener('click', filaMiembro);

    $('#btn-demo-inicial').addEventListener('click', () => {
      estado = Datos.estadoDemo();
      guardarYRender();
    });

    $('#form-inicial').addEventListener('submit', ev => {
      ev.preventDefault();
      const familia = ev.target.familia.value.trim();
      const miembros = [...lista.children].map(fila => ({
        id: Datos.nuevoId(),
        nombre: fila.querySelector('[name=nombre]').value.trim(),
        emoji: fila.querySelector('[name=emoji]').value,
      })).filter(m => m.nombre);
      if (!miembros.length) return;
      estado.familia = familia;
      estado.miembros = miembros;
      guardarYRender();
    });
  }

  function renderSeleccionPerfil() {
    const botones = estado.miembros.map((m, i) => `
      <button class="boton-perfil" data-id="${m.id}">
        <span class="avatar-color" style="background:${Graficas.colorSerie(slotMiembro(m.id))}22;
          border:2px solid ${Graficas.colorSerie(slotMiembro(m.id))}">${esc(m.emoji)}</span>
        <span>${esc(m.nombre)}</span>
      </button>`).join('');
    contenido.innerHTML = `
      <div class="pantalla-centrada"><div class="tarjeta">
        <h2>${esc(estado.familia || 'Presupuesto Familiar')}</h2>
        <p class="nota-tenue">¿Quién eres? Tus movimientos quedarán registrados a tu nombre.</p>
        <div class="rejilla-perfiles">${botones}</div>
      </div></div>`;
    contenido.querySelectorAll('.boton-perfil').forEach(b =>
      b.addEventListener('click', () => {
        Datos.guardarPerfil(b.dataset.id);
        eligiendoPerfil = false;
        render();
      }));
  }

  /* =========================================================
     Vista: Inicio / Resumen
     ========================================================= */

  function renderInicio() {
    const t = Datos.totalesDelMes(estado, mesActual);
    const plan = estado.presupuestos[mesActual] || { planes: {}, ahorroPlan: 0, emergenciaPlan: 0 };
    const fondo = Datos.saldoAcumulado(estado, 'emergencia');
    const ahorroTotal = Datos.saldoAcumulado(estado, 'ahorro');
    const meta = estado.fondoEmergencia.meta || 0;

    // Presupuestado vs. gastado por categoría
    const gastos = Datos.gastoPorCategoria(estado, mesActual);
    const catsGasto = estado.categorias.filter(c => c.tipo === 'fijo' || c.tipo === 'variable');
    const barras = catsGasto
      .map(c => ({ cat: c, plan: plan.planes[c.id] || 0, gastado: gastos.get(c.id) || 0 }))
      .filter(d => d.plan > 0 || d.gastado > 0)
      .sort((a, b) => b.gastado - a.gastado)
      .map(d => barraPlanVsReal(d.cat.nombre, d.gastado, d.plan))
      .join('');

    // Dona: gasto por categoría (máx. 7 + "Otros")
    const datosDona = [...gastos.entries()]
      .map(([id, valor]) => ({ etiqueta: nombreCategoria(id), valor, slot: slotCategoriaGasto(id) }))
      .sort((a, b) => b.valor - a.valor);
    let recorte = datosDona;
    if (datosDona.length > Graficas.MAX_SERIES) {
      const visibles = datosDona.slice(0, Graficas.MAX_SERIES - 1);
      const resto = datosDona.slice(Graficas.MAX_SERIES - 1);
      visibles.push({ etiqueta: 'Otros', valor: resto.reduce((s, d) => s + d.valor, 0), slot: null });
      recorte = visibles;
    }

    const historia = Datos.gastoUltimosMeses(estado, mesActual, 6);

    contenido.innerHTML = `
      <div class="fila-tarjetas">
        ${tarjetaCifra('Ingresos del mes', t.ingresos, '')}
        ${tarjetaCifra('Gastos del mes', t.gastos, `Fijos ${dinero(t.fijos)} · Variables ${dinero(t.variables)}`)}
        ${tarjetaCifra('Ahorro del mes', t.ahorro, `Acumulado: ${dinero(ahorroTotal)}`)}
        ${tarjetaCifra('Saldo disponible', t.saldo, 'Ingresos − gastos − ahorro − emergencia', true)}
      </div>

      <div class="tarjeta">
        <h2>🛟 Fondo de emergencia</h2>
        ${meta > 0 ? barraFondo(fondo, meta) : `
          <p class="nota-tenue">Saldo actual: <strong>${dinero(fondo)}</strong>.
          Define una meta en <em>Configuración</em> (se recomiendan de 3 a 6 meses de gastos).</p>`}
      </div>

      <div class="tarjeta">
        <h2>Presupuestado vs. gastado — ${esc(nombreMes(mesActual))}</h2>
        ${barras || '<p class="vacio">Sin presupuesto ni gastos este mes. Ve a la pestaña <strong>Presupuesto</strong> para planear.</p>'}
      </div>

      <div class="dos-columnas">
        <div class="tarjeta">
          <h2>Distribución del gasto</h2>
          ${Graficas.dona(recorte, dinero)}
        </div>
        <div class="tarjeta">
          <h2>Gasto de los últimos 6 meses</h2>
          ${Graficas.barrasMensuales(historia, dinero)}
        </div>
      </div>`;
  }

  function tarjetaCifra(etiqueta, valor, detalle, conSigno = false) {
    const clase = conSigno ? (valor >= 0 ? 'positiva' : 'negativa') : '';
    return `
      <div class="tarjeta tarjeta-cifra">
        <div class="etiqueta">${esc(etiqueta)}</div>
        <div class="cifra ${clase}">${dinero(valor)}</div>
        ${detalle ? `<div class="detalle">${esc(detalle)}</div>` : ''}
      </div>`;
  }

  function barraPlanVsReal(nombre, gastado, plan) {
    const pct = plan > 0 ? (gastado / plan) * 100 : (gastado > 0 ? 100 : 0);
    let clase = '', aviso = '';
    if (plan > 0 && gastado > plan) {
      clase = 'excedida';
      aviso = `<span class="aviso-estado excedida">⚠ Excedido por ${dinero(gastado - plan)}</span>`;
    } else if (plan > 0 && pct >= 80) {
      clase = 'alerta';
      aviso = `<span class="aviso-estado alerta">◔ Al ${Math.round(pct)}% del presupuesto</span>`;
    } else if (plan === 0 && gastado > 0) {
      aviso = '<span class="aviso-estado alerta">Sin presupuesto asignado</span>';
    }
    return `
      <div class="barra-progreso">
        <div class="encabezado-barra">
          <span>${esc(nombre)}</span>
          <span class="montos">${dinero(gastado)} / ${plan > 0 ? dinero(plan) : '—'}</span>
        </div>
        <div class="barra-pista">
          <div class="barra-relleno ${clase}" style="width:${Math.min(100, pct).toFixed(1)}%"></div>
        </div>
        ${aviso}
      </div>`;
  }

  function barraFondo(saldo, meta) {
    const pct = (saldo / meta) * 100;
    const completo = pct >= 100;
    return `
      <div class="barra-progreso">
        <div class="encabezado-barra">
          <span>Acumulado</span>
          <span class="montos">${dinero(saldo)} / ${dinero(meta)}</span>
        </div>
        <div class="barra-pista">
          <div class="barra-relleno" style="width:${Math.min(100, pct).toFixed(1)}%"></div>
        </div>
        <span class="aviso-estado ${completo ? 'bien' : 'alerta'}">
          ${completo ? '✓ ¡Meta alcanzada!' : `${Math.round(pct)}% de la meta`}
        </span>
      </div>`;
  }

  /* =========================================================
     Vista: Movimientos
     ========================================================= */

  function opcionesCategoria(tipo, seleccionada) {
    return estado.categorias.filter(c => c.tipo === tipo)
      .map(c => `<option value="${c.id}" ${c.id === seleccionada ? 'selected' : ''}>${esc(c.nombre)}</option>`)
      .join('');
  }

  function renderMovimientos() {
    const editando = editandoMovimientoId
      ? estado.movimientos.find(m => m.id === editandoMovimientoId) : null;
    const tipoInicial = editando ? editando.tipo : 'variable';
    const sinCategoria = tipo => tipo === 'ahorro' || tipo === 'emergencia';

    const movs = Datos.movimientosDelMes(estado, mesActual)
      .filter(m => !filtros.tipo || m.tipo === filtros.tipo)
      .filter(m => !filtros.categoria || m.categoriaId === filtros.categoria)
      .filter(m => !filtros.miembro || m.miembroId === filtros.miembro)
      .sort((a, b) => b.fecha.localeCompare(a.fecha));

    const filas = movs.map(m => {
      const signo = m.monto < 0 ? '−' : '';
      const claseMonto = m.tipo === 'ingreso' ? 'positiva' : '';
      return `
      <tr>
        <td>${fechaCorta(m.fecha)}</td>
        <td>${esc(NOMBRE_TIPO[m.tipo])}</td>
        <td>${sinCategoria(m.tipo)
          ? `<span class="nota-tenue">${m.monto < 0 ? 'Retiro' : 'Aportación'}</span>`
          : esc(nombreCategoria(m.categoriaId))}</td>
        <td>${chipMiembro(m.miembroId)}</td>
        <td class="nota-tenue">${esc(m.nota || '')}</td>
        <td class="numero"><span class="cifra-tabla ${claseMonto}">${signo}${dinero(Math.abs(m.monto))}</span></td>
        <td>
          <button class="discreto" data-editar="${m.id}">✏️</button>
          <button class="discreto" data-confirmar data-borrar="${m.id}">🗑️</button>
        </td>
      </tr>`;
    }).join('');

    const opTipos = Datos.TIPOS_MOVIMIENTO
      .map(t => `<option value="${t}" ${t === tipoInicial ? 'selected' : ''}>${NOMBRE_TIPO[t]}</option>`).join('');
    const opFiltroTipos = Datos.TIPOS_MOVIMIENTO
      .map(t => `<option value="${t}" ${t === filtros.tipo ? 'selected' : ''}>${NOMBRE_TIPO[t]}</option>`).join('');
    const opFiltroCats = estado.categorias
      .map(c => `<option value="${c.id}" ${c.id === filtros.categoria ? 'selected' : ''}>${esc(c.nombre)}</option>`).join('');
    const opFiltroMiembros = estado.miembros
      .map(m => `<option value="${m.id}" ${m.id === filtros.miembro ? 'selected' : ''}>${esc(m.emoji)} ${esc(m.nombre)}</option>`).join('');

    contenido.innerHTML = `
      <div class="tarjeta">
        <h2>${editando ? '✏️ Editar movimiento' : '➕ Registrar movimiento'}</h2>
        <form id="form-mov" class="formulario">
          <div class="campos">
            <label class="campo"><span>Tipo</span>
              <select name="tipo" id="mov-tipo">${opTipos}</select>
            </label>
            <label class="campo" id="campo-categoria"><span>Categoría</span>
              <select name="categoria" id="mov-categoria"></select>
            </label>
            <label class="campo" id="campo-direccion" hidden><span>Operación</span>
              <select name="direccion">
                <option value="1">Aportación</option>
                <option value="-1">Retiro</option>
              </select>
            </label>
            <label class="campo"><span>Monto</span>
              <input name="monto" type="number" step="0.01" min="0.01" required
                value="${editando ? Math.abs(editando.monto) : ''}" placeholder="0.00">
            </label>
            <label class="campo"><span>Fecha</span>
              <input name="fecha" type="date" required value="${editando ? editando.fecha : hoyISO()}">
            </label>
            <label class="campo"><span>Nota (opcional)</span>
              <input name="nota" value="${editando ? esc(editando.nota || '') : ''}" placeholder="Ej. pago quincenal">
            </label>
          </div>
          <div class="acciones">
            <button type="submit" class="principal">${editando ? 'Guardar cambios' : 'Registrar'}</button>
            ${editando ? '<button type="button" class="secundario" id="btn-cancelar-edicion">Cancelar</button>' : ''}
            <span class="nota-tenue">Se registrará a nombre de ${esc(perfilActivo.emoji)} ${esc(perfilActivo.nombre)}</span>
          </div>
        </form>
      </div>

      <div class="tarjeta">
        <h2>Movimientos de ${esc(nombreMes(mesActual))}</h2>
        <div class="acciones" style="margin-bottom:10px">
          <select id="filtro-tipo"><option value="">Todos los tipos</option>${opFiltroTipos}</select>
          <select id="filtro-categoria"><option value="">Todas las categorías</option>${opFiltroCats}</select>
          <select id="filtro-miembro"><option value="">Toda la familia</option>${opFiltroMiembros}</select>
        </div>
        <div class="tabla-envoltura">
          ${movs.length ? `
          <table>
            <thead><tr>
              <th>Fecha</th><th>Tipo</th><th>Categoría</th><th>Quién</th>
              <th>Nota</th><th class="numero">Monto</th><th></th>
            </tr></thead>
            <tbody>${filas}</tbody>
          </table>` : '<p class="vacio">No hay movimientos con estos filtros.</p>'}
        </div>
      </div>`;

    // Categoría / dirección según el tipo elegido
    const selTipo = $('#mov-tipo');
    function ajustarCampos() {
      const t = selTipo.value;
      const esFondo = t === 'ahorro' || t === 'emergencia';
      $('#campo-categoria').hidden = esFondo;
      $('#campo-direccion').hidden = !esFondo;
      if (!esFondo) {
        $('#mov-categoria').innerHTML = opcionesCategoria(t, editando ? editando.categoriaId : null);
      }
    }
    ajustarCampos();
    selTipo.addEventListener('change', ajustarCampos);
    if (editando && editando.monto < 0) $('#form-mov').direccion.value = '-1';

    $('#form-mov').addEventListener('submit', ev => {
      ev.preventDefault();
      const f = ev.target;
      const tipo = f.tipo.value;
      const esFondo = tipo === 'ahorro' || tipo === 'emergencia';
      const monto = Math.abs(parseFloat(f.monto.value)) * (esFondo ? Number(f.direccion.value) : 1);
      if (!monto) return;
      const datos = {
        tipo,
        categoriaId: esFondo ? null : f.categoria.value,
        monto: Math.round(monto * 100) / 100,
        fecha: f.fecha.value,
        nota: f.nota.value.trim(),
      };
      if (editando) {
        Object.assign(editando, datos);
        editandoMovimientoId = null;
      } else {
        estado.movimientos.push({ id: Datos.nuevoId(), miembroId: perfilActivo.id, ...datos });
      }
      mesActual = Datos.mesDeFecha(datos.fecha);
      guardarYRender();
    });

    const btnCancelar = $('#btn-cancelar-edicion');
    if (btnCancelar) btnCancelar.addEventListener('click', () => { editandoMovimientoId = null; render(); });

    contenido.querySelectorAll('[data-editar]').forEach(b =>
      b.addEventListener('click', () => { editandoMovimientoId = b.dataset.editar; render(); }));
    contenido.querySelectorAll('[data-borrar]').forEach(b =>
      b.addEventListener('click', () => {
        estado.movimientos = estado.movimientos.filter(m => m.id !== b.dataset.borrar);
        if (editandoMovimientoId === b.dataset.borrar) editandoMovimientoId = null;
        guardarYRender();
      }));

    [['filtro-tipo', 'tipo'], ['filtro-categoria', 'categoria'], ['filtro-miembro', 'miembro']]
      .forEach(([id, clave]) => $('#' + id).addEventListener('change', ev => {
        filtros[clave] = ev.target.value;
        render();
      }));
  }

  /* =========================================================
     Vista: Presupuesto
     ========================================================= */

  function renderPresupuesto() {
    const plan = Datos.planDelMes(estado, mesActual);
    const grupos = [
      ['ingreso', '💵 Ingresos planeados'],
      ['fijo', '🏠 Gastos fijos'],
      ['variable', '🛒 Gastos variables'],
    ];

    const secciones = grupos.map(([tipo, titulo]) => {
      const filas = estado.categorias.filter(c => c.tipo === tipo).map(c => `
        <label class="renglon">
          <span style="flex:1">${esc(c.nombre)}</span>
          <input type="number" step="0.01" min="0" style="width:130px"
            data-plan-cat="${c.id}" value="${plan.planes[c.id] || ''}" placeholder="0.00">
        </label>`).join('');
      return `<div><h3>${titulo}</h3><div class="lista-simple">${filas ||
        '<p class="nota-tenue">No hay categorías de este tipo. Agrégalas en Configuración.</p>'}</div></div>`;
    }).join('');

    const totalPlan = tipo => estado.categorias.filter(c => c.tipo === tipo)
      .reduce((s, c) => s + (plan.planes[c.id] || 0), 0);
    const disponible = totalPlan('ingreso') - totalPlan('fijo') - totalPlan('variable')
      - (plan.ahorroPlan || 0) - (plan.emergenciaPlan || 0);

    contenido.innerHTML = `
      <div class="tarjeta">
        <h2>📋 Presupuesto de ${esc(nombreMes(mesActual))}</h2>
        <p class="nota-tenue">Define cuánto planean ingresar, gastar y guardar este mes.
          Presupuesto sin asignar: <strong class="${disponible < 0 ? 'cifra-negativa' : ''}">${dinero(disponible)}</strong>
          ${disponible < 0 ? ' ⚠ (estás presupuestando más de lo que ingresa)' : ''}</p>
        <form id="form-plan" class="formulario">
          <div class="dos-columnas">
            ${secciones}
            <div><h3>🐷 Ahorro y emergencia</h3>
              <div class="lista-simple">
                <label class="renglon"><span style="flex:1">Meta de ahorro del mes</span>
                  <input type="number" step="0.01" min="0" style="width:130px" name="ahorroPlan"
                    value="${plan.ahorroPlan || ''}" placeholder="0.00"></label>
                <label class="renglon"><span style="flex:1">Aportación al fondo de emergencia</span>
                  <input type="number" step="0.01" min="0" style="width:130px" name="emergenciaPlan"
                    value="${plan.emergenciaPlan || ''}" placeholder="0.00"></label>
              </div>
            </div>
          </div>
          <div class="acciones">
            <button type="submit" class="principal">Guardar presupuesto</button>
            <button type="button" class="secundario" id="btn-copiar-anterior">Copiar del mes anterior</button>
          </div>
        </form>
      </div>`;

    $('#form-plan').addEventListener('submit', ev => {
      ev.preventDefault();
      const nuevos = {};
      contenido.querySelectorAll('[data-plan-cat]').forEach(inp => {
        const v = parseFloat(inp.value);
        if (v > 0) nuevos[inp.dataset.planCat] = v;
      });
      plan.planes = nuevos;
      plan.ahorroPlan = parseFloat(ev.target.ahorroPlan.value) || 0;
      plan.emergenciaPlan = parseFloat(ev.target.emergenciaPlan.value) || 0;
      guardarYRender();
    });

    $('#btn-copiar-anterior').addEventListener('click', () => {
      const anterior = estado.presupuestos[Datos.mesAnterior(mesActual)];
      if (!anterior) return;
      estado.presupuestos[mesActual] = JSON.parse(JSON.stringify(anterior));
      guardarYRender();
    });
  }

  /* =========================================================
     Vista: Familia
     ========================================================= */

  function renderFamilia() {
    const gastos = Datos.gastoPorMiembro(estado, mesActual);
    const totalGastado = [...gastos.values()].reduce((s, v) => s + v, 0);

    const filas = estado.miembros.map(m => {
      const gasto = gastos.get(m.id) || 0;
      const pct = totalGastado > 0 ? (gasto / totalGastado) * 100 : 0;
      const enUso = estado.movimientos.some(x => x.miembroId === m.id);
      const opciones = EMOJIS.map(e => `<option ${e === m.emoji ? 'selected' : ''}>${e}</option>`).join('');
      return `
      <div class="renglon" data-miembro="${m.id}">
        <span class="avatar-color" style="background:${Graficas.colorSerie(slotMiembro(m.id))}22;
          border:2px solid ${Graficas.colorSerie(slotMiembro(m.id))}">${esc(m.emoji)}</span>
        <select data-campo="emoji">${opciones}</select>
        <input data-campo="nombre" value="${esc(m.nombre)}" style="flex:1;min-width:110px">
        <span class="montos nota-tenue" style="min-width:120px;text-align:right">
          ${dinero(gasto)} <span class="nota-tenue">(${Math.round(pct)}%)</span></span>
        <button class="discreto" data-guardar-miembro="${m.id}">💾 Guardar</button>
        ${enUso ? '' : `<button class="discreto" data-confirmar data-borrar-miembro="${m.id}">🗑️</button>`}
      </div>`;
    }).join('');

    contenido.innerHTML = `
      <div class="tarjeta">
        <h2>👨‍👩‍👧‍👦 Miembros de la familia</h2>
        <p class="nota-tenue">Gasto de cada quien en ${esc(nombreMes(mesActual))}.
          Los miembros con movimientos registrados no se pueden eliminar.</p>
        <div class="lista-simple">${filas}</div>
        <form id="form-nuevo-miembro" class="acciones" style="margin-top:12px">
          <select name="emoji">${EMOJIS.map(e => `<option>${e}</option>`).join('')}</select>
          <input name="nombre" placeholder="Nombre del nuevo miembro" required style="flex:1;min-width:140px">
          <button type="submit" class="secundario">+ Agregar</button>
        </form>
      </div>`;

    contenido.querySelectorAll('[data-guardar-miembro]').forEach(b =>
      b.addEventListener('click', () => {
        const fila = b.closest('[data-miembro]');
        const m = Datos.miembroPorId(estado, b.dataset.guardarMiembro);
        const nombre = fila.querySelector('[data-campo=nombre]').value.trim();
        if (m && nombre) {
          m.nombre = nombre;
          m.emoji = fila.querySelector('[data-campo=emoji]').value;
          guardarYRender();
        }
      }));

    contenido.querySelectorAll('[data-borrar-miembro]').forEach(b =>
      b.addEventListener('click', () => {
        estado.miembros = estado.miembros.filter(m => m.id !== b.dataset.borrarMiembro);
        if (Datos.perfilGuardado() === b.dataset.borrarMiembro) Datos.guardarPerfil(null);
        guardarYRender();
      }));

    $('#form-nuevo-miembro').addEventListener('submit', ev => {
      ev.preventDefault();
      const nombre = ev.target.nombre.value.trim();
      if (!nombre) return;
      estado.miembros.push({ id: Datos.nuevoId(), nombre, emoji: ev.target.emoji.value });
      guardarYRender();
    });
  }

  /* =========================================================
     Vista: Configuración
     ========================================================= */

  function tarjetaBD() {
    const estadoBD = BaseDatos.estado();
    if (estadoBD === 'sin-soporte') {
      return `<p class="nota-tenue">Tu navegador no permite guardar en un archivo de la
        computadora (se necesita Chrome o Edge). Los datos siguen guardados en el navegador
        y puedes usar los respaldos JSON/Excel.</p>`;
    }
    if (estadoBD === 'conectado') {
      return `
        <p><span class="aviso-estado bien">✓ Conectado</span> a
          <strong>${esc(BaseDatos.nombreArchivo())}</strong></p>
        <p class="nota-tenue">Cada cambio se guarda automáticamente en el archivo SQLite.
          Si el archivo está en una carpeta sincronizada (como MEGA), tus datos viajan
          con ella. Puedes abrirlo con cualquier visor de SQLite.</p>
        <button class="secundario" id="btn-desconectar-bd">Desconectar archivo</button>`;
    }
    if (estadoBD === 'requiere-permiso') {
      return `
        <p class="nota-tenue">Hay un archivo recordado
          (<strong>${esc(BaseDatos.nombreArchivo() || 'presupuesto.db')}</strong>) pendiente
          de autorizar — usa el aviso amarillo de arriba, o desconéctalo aquí.</p>
        <button class="secundario" id="btn-desconectar-bd">Desconectar archivo</button>`;
    }
    return `
      <p class="nota-tenue">Guarda los datos en un archivo <strong>presupuesto.db</strong>
        (SQLite) en la carpeta que elijas — por ejemplo la carpeta de la app. Cada cambio
        se escribe ahí automáticamente, además de la copia del navegador.</p>
      <div class="acciones">
        <button class="secundario" id="btn-crear-bd">🆕 Crear archivo…</button>
        <button class="secundario" id="btn-abrir-bd">📂 Abrir existente…</button>
      </div>
      <p class="nota-tenue" style="margin-top:8px">Al abrir un archivo con datos, esos
        datos reemplazan lo que haya en el navegador.</p>`;
  }

  function avisoErrorBD(e) {
    console.error('Error con el archivo SQLite:', e);
    contenido.insertAdjacentHTML('afterbegin',
      `<div class="tarjeta" style="border-color:var(--estado-critico)">
        ⚠ Error con el archivo SQLite: ${esc(e.message)}</div>`);
  }

  function renderConfig() {
    const filasCat = estado.categorias.map(c => {
      const enUso = Datos.categoriaEnUso(estado, c.id);
      return `
      <div class="renglon" data-cat="${c.id}">
        <input data-campo="nombre" value="${esc(c.nombre)}" style="flex:1;min-width:140px">
        <select data-campo="tipo">
          <option value="ingreso" ${c.tipo === 'ingreso' ? 'selected' : ''}>Ingreso</option>
          <option value="fijo" ${c.tipo === 'fijo' ? 'selected' : ''}>Gasto fijo</option>
          <option value="variable" ${c.tipo === 'variable' ? 'selected' : ''}>Gasto variable</option>
        </select>
        <button class="discreto" data-guardar-cat="${c.id}">💾</button>
        ${enUso ? '<span class="nota-tenue" title="Tiene movimientos o presupuesto">en uso</span>'
          : `<button class="discreto" data-confirmar data-borrar-cat="${c.id}">🗑️</button>`}
      </div>`;
    }).join('');

    contenido.innerHTML = `
      <div class="dos-columnas">
        <div class="tarjeta">
          <h2>⚙️ General</h2>
          <form id="form-general" class="formulario">
            <label class="campo"><span>Nombre de la familia</span>
              <input name="familia" value="${esc(estado.familia)}"></label>
            <label class="campo"><span>Meta del fondo de emergencia (MXN)</span>
              <input name="meta" type="number" step="0.01" min="0"
                value="${estado.fondoEmergencia.meta || ''}" placeholder="Ej. 3 a 6 meses de gastos"></label>
            <div class="acciones"><button type="submit" class="principal">Guardar</button></div>
          </form>
        </div>

        <div class="tarjeta">
          <h2>💾 Respaldo</h2>
          <p class="nota-tenue">Descarga todos los datos en JSON o en Excel (.xlsx), o restaura
            un archivo. El Excel trae hojas de Movimientos, Presupuestos, Categorías y Miembros,
            y puedes editarlo en Excel antes de volver a importarlo.
            Importar <strong>reemplaza</strong> todo lo actual.</p>
          <div class="acciones">
            <button class="secundario" id="btn-exportar">⬇️ Exportar JSON</button>
            <button class="secundario" id="btn-exportar-excel">📊 Exportar Excel</button>
          </div>
          <div class="acciones" style="margin-top:8px">
            <label class="secundario" style="display:inline-block;cursor:pointer;border:1px solid var(--linea-base);border-radius:7px;padding:8px 14px">
              ⬆️ Importar JSON
              <input type="file" id="entrada-importar" accept=".json,application/json" hidden>
            </label>
            <label class="secundario" style="display:inline-block;cursor:pointer;border:1px solid var(--linea-base);border-radius:7px;padding:8px 14px">
              📊 Importar Excel
              <input type="file" id="entrada-importar-excel" accept=".xlsx" hidden>
            </label>
          </div>
          <hr style="border:none;border-top:1px solid var(--rejilla);margin:14px 0">
          <div class="acciones">
            <button class="secundario" data-confirmar id="btn-datos-demo">🧪 Cargar datos demo</button>
            <button class="peligro" data-confirmar id="btn-borrar-todo">Borrar todos los datos</button>
          </div>
        </div>

        <div class="tarjeta">
          <h2>🗄️ Archivo de datos (SQLite)</h2>
          ${tarjetaBD()}
        </div>
      </div>

      <div class="tarjeta">
        <h2>🏷️ Categorías</h2>
        <div class="lista-simple">${filasCat}</div>
        <form id="form-nueva-cat" class="acciones" style="margin-top:12px">
          <input name="nombre" placeholder="Nueva categoría" required style="flex:1;min-width:140px">
          <select name="tipo">
            <option value="fijo">Gasto fijo</option>
            <option value="variable" selected>Gasto variable</option>
            <option value="ingreso">Ingreso</option>
          </select>
          <button type="submit" class="secundario">+ Agregar</button>
        </form>
      </div>`;

    const btnCrearBD = $('#btn-crear-bd');
    if (btnCrearBD) btnCrearBD.addEventListener('click', async () => {
      try {
        if (await BaseDatos.crearArchivo(estado)) render();
      } catch (e) { avisoErrorBD(e); }
    });

    const btnAbrirBD = $('#btn-abrir-bd');
    if (btnAbrirBD) btnAbrirBD.addEventListener('click', async () => {
      try {
        const res = await BaseDatos.abrirArchivo();
        if (res.cancelado) return;
        if (res.estado) {
          estado = res.estado;      // el archivo tenía datos: el archivo manda
          Datos.guardarPerfil(null);
          eligiendoPerfil = false;
          Datos.guardar(estado);
        } else {
          await BaseDatos.escribir(estado); // archivo vacío: se llena con lo actual
        }
        render();
      } catch (e) { avisoErrorBD(e); }
    });

    const btnDesconectarBD = $('#btn-desconectar-bd');
    if (btnDesconectarBD) btnDesconectarBD.addEventListener('click', async () => {
      await BaseDatos.desconectar();
      render();
    });

    $('#form-general').addEventListener('submit', ev => {
      ev.preventDefault();
      estado.familia = ev.target.familia.value.trim();
      estado.fondoEmergencia.meta = parseFloat(ev.target.meta.value) || 0;
      guardarYRender();
    });

    $('#btn-exportar').addEventListener('click', () => {
      const blob = new Blob([Datos.exportarJSON(estado)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `presupuesto-familiar-${mesDeHoy()}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
    });

    $('#btn-exportar-excel').addEventListener('click', () => {
      ExcelRespaldo.exportar(estado, `presupuesto-familiar-${mesDeHoy()}.xlsx`);
    });

    $('#entrada-importar-excel').addEventListener('change', ev => {
      const archivo = ev.target.files[0];
      if (!archivo) return;
      const lector = new FileReader();
      lector.onload = () => {
        try {
          const { estado: nuevo, omitidos } = ExcelRespaldo.importar(new Uint8Array(lector.result));
          estado = nuevo;
          Datos.guardarPerfil(null);
          eligiendoPerfil = false;
          guardarYRender();
          if (omitidos > 0) {
            console.warn(`Importación de Excel: ${omitidos} renglones omitidos por datos incompletos.`);
          }
        } catch (e) {
          contenido.insertAdjacentHTML('afterbegin',
            `<div class="tarjeta" style="border-color:var(--estado-critico)">
              ⚠ No se pudo importar el Excel: ${esc(e.message)}</div>`);
        }
      };
      lector.readAsArrayBuffer(archivo);
    });

    $('#btn-datos-demo').addEventListener('click', () => {
      estado = Datos.estadoDemo();
      Datos.guardarPerfil(null);
      eligiendoPerfil = false;
      guardarYRender();
    });

    $('#entrada-importar').addEventListener('change', ev => {
      const archivo = ev.target.files[0];
      if (!archivo) return;
      const lector = new FileReader();
      lector.onload = () => {
        try {
          estado = Datos.importarJSON(lector.result);
          Datos.guardarPerfil(null);
          eligiendoPerfil = false;
          guardarYRender();
        } catch (e) {
          contenido.insertAdjacentHTML('afterbegin',
            `<div class="tarjeta" style="border-color:var(--estado-critico)">
              ⚠ No se pudo importar: ${esc(e.message)}</div>`);
        }
      };
      lector.readAsText(archivo);
    });

    $('#btn-borrar-todo').addEventListener('click', () => {
      Datos.borrarTodo();
      estado = Datos.estadoInicial();
      editandoMovimientoId = null;
      render();
    });

    contenido.querySelectorAll('[data-guardar-cat]').forEach(b =>
      b.addEventListener('click', () => {
        const fila = b.closest('[data-cat]');
        const c = Datos.categoriaPorId(estado, b.dataset.guardarCat);
        const nombre = fila.querySelector('[data-campo=nombre]').value.trim();
        if (c && nombre) {
          c.nombre = nombre;
          c.tipo = fila.querySelector('[data-campo=tipo]').value;
          guardarYRender();
        }
      }));

    contenido.querySelectorAll('[data-borrar-cat]').forEach(b =>
      b.addEventListener('click', () => {
        estado.categorias = estado.categorias.filter(c => c.id !== b.dataset.borrarCat);
        guardarYRender();
      }));

    $('#form-nueva-cat').addEventListener('submit', ev => {
      ev.preventDefault();
      const nombre = ev.target.nombre.value.trim();
      if (!nombre) return;
      estado.categorias.push({ id: Datos.nuevoId(), nombre, tipo: ev.target.tipo.value });
      guardarYRender();
    });
  }

  /* =========================================================
     Eventos globales
     ========================================================= */

  $('#pestanas').addEventListener('click', ev => {
    const btn = ev.target.closest('button[data-vista]');
    if (!btn) return;
    vista = btn.dataset.vista;
    editandoMovimientoId = null;
    render();
  });

  $('#selector-mes').addEventListener('change', ev => {
    if (ev.target.value) { mesActual = ev.target.value; render(); }
  });

  $('#btn-perfil').addEventListener('click', () => { eligiendoPerfil = true; render(); });

  // Arranque: pinta de inmediato con la copia del navegador y, en cuanto
  // se restaura la conexión con el archivo SQLite, el archivo manda.
  render();
  (async function conectarArchivo() {
    try {
      await BaseDatos.preparar();
      if (BaseDatos.estado() === 'conectado') {
        const deArchivo = await BaseDatos.leer();
        if (deArchivo) {
          estado = deArchivo;
          Datos.guardar(estado);
        } else {
          await BaseDatos.escribir(estado); // archivo vacío recién creado
        }
        render();
      } else if (BaseDatos.estado() === 'requiere-permiso') {
        render(); // muestra el aviso para re-autorizar
      }
    } catch (e) {
      console.error('No se pudo cargar el archivo SQLite; se usa la copia local:', e);
    }
  })();
})();
