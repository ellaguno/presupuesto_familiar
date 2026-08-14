/* ============================================================
   graficas.js — gráficas SVG ligeras, sin dependencias.
   Los colores se toman de las variables CSS (--serie-N), así
   se adaptan solos al tema claro/oscuro. Expone `Graficas`.
   ============================================================ */

const Graficas = (() => {
  const MAX_SERIES = 8; // límite de la paleta categórica: el resto se agrupa en "Otros"

  function colorSerie(indice) {
    return indice === null ? 'var(--serie-otros)' : `var(--serie-${indice + 1})`;
  }

  function esc(t) {
    return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /* ---------- Dona: distribución (p. ej. gasto por categoría) ----------
     datos: [{ etiqueta, valor, slot }]  slot = 0..7 fijo por entidad, o null → "Otros"
     Regresa HTML (svg + leyenda). Los valores van en la leyenda y el
     tooltip, nunca pintados con el color de la serie. */
  function dona(datos, formatearValor) {
    const total = datos.reduce((s, d) => s + d.valor, 0);
    if (total <= 0) return '<p class="vacio">Sin datos para graficar este mes.</p>';

    const R = 70, r = 44, cx = 90, cy = 90;
    let angulo = -Math.PI / 2;
    const segmentos = datos.map(d => {
      const frac = d.valor / total;
      // Un arco de 360° exactos colapsa en SVG (inicio == fin): se recorta un pelo.
      const a0 = angulo, a1 = angulo + Math.min(frac, 0.9999) * 2 * Math.PI;
      angulo = a1;
      const grande = (a1 - a0) > Math.PI ? 1 : 0;
      const p = (a, rad) => `${(cx + rad * Math.cos(a)).toFixed(2)} ${(cy + rad * Math.sin(a)).toFixed(2)}`;
      const ruta = `M ${p(a0, R)} A ${R} ${R} 0 ${grande} 1 ${p(a1, R)} L ${p(a1, r)} A ${r} ${r} 0 ${grande} 0 ${p(a0, r)} Z`;
      const pct = Math.round(frac * 100);
      return `<path d="${ruta}" fill="${colorSerie(d.slot)}" stroke="var(--superficie)" stroke-width="2"
        data-tip="${esc(d.etiqueta)}: ${esc(formatearValor(d.valor))} (${pct}%)"></path>`;
    }).join('');

    const leyenda = datos.map(d => `
      <div class="renglon-leyenda">
        <span class="punto-serie" style="background:${colorSerie(d.slot)}"></span>
        <span>${esc(d.etiqueta)}</span>
        <span class="valor">${esc(formatearValor(d.valor))}</span>
      </div>`).join('');

    return `
      <div class="grafica-con-leyenda">
        <svg width="180" height="180" viewBox="0 0 180 180" role="img" aria-label="Distribución del gasto">
          ${segmentos}
        </svg>
        <div class="leyenda">${leyenda}</div>
      </div>`;
  }

  /* ---------- Barras: una sola serie por mes ----------
     datos: [{ mes: "YYYY-MM", valor }] */
  function barrasMensuales(datos, formatearValor) {
    if (!datos.some(d => d.valor > 0)) {
      return '<p class="vacio">Aún no hay gastos registrados en estos meses.</p>';
    }
    const ancho = 460, alto = 190;
    const margen = { sup: 12, inf: 26, izq: 8, der: 8 };
    const areaAncho = ancho - margen.izq - margen.der;
    const areaAlto = alto - margen.sup - margen.inf;
    const max = Math.max(...datos.map(d => d.valor)) * 1.1;
    const paso = areaAncho / datos.length;
    const anchoBarra = Math.min(38, paso * 0.55);
    const yBase = margen.sup + areaAlto;

    // Rejilla horizontal discreta (3 líneas)
    let rejilla = '';
    for (let i = 1; i <= 3; i++) {
      const y = (margen.sup + areaAlto - (areaAlto * i) / 3).toFixed(1);
      rejilla += `<line x1="${margen.izq}" x2="${ancho - margen.der}" y1="${y}" y2="${y}"
        stroke="var(--rejilla)" stroke-width="1"></line>`;
    }

    const nombresMes = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

    const barras = datos.map((d, i) => {
      const x = margen.izq + i * paso + (paso - anchoBarra) / 2;
      const h = max > 0 ? (d.valor / max) * areaAlto : 0;
      const y = yBase - h;
      const rad = Math.min(4, h); // extremo del dato redondeado, anclado a la base
      const [anio, mm] = d.mes.split('-').map(Number);
      const etiqueta = `${nombresMes[mm - 1]} ${String(anio).slice(2)}`;
      const ruta = h <= 0 ? '' : `
        <path d="M ${x} ${yBase}
                 L ${x} ${(y + rad).toFixed(1)}
                 Q ${x} ${y.toFixed(1)} ${(x + rad).toFixed(1)} ${y.toFixed(1)}
                 L ${(x + anchoBarra - rad).toFixed(1)} ${y.toFixed(1)}
                 Q ${(x + anchoBarra).toFixed(1)} ${y.toFixed(1)} ${(x + anchoBarra).toFixed(1)} ${(y + rad).toFixed(1)}
                 L ${(x + anchoBarra).toFixed(1)} ${yBase} Z"
          fill="var(--serie-1)"
          data-tip="${esc(etiqueta)}: ${esc(formatearValor(d.valor))}"></path>`;
      return `${ruta}
        <text x="${(x + anchoBarra / 2).toFixed(1)}" y="${alto - 8}" text-anchor="middle"
          font-size="11" fill="var(--tinta-tenue)">${etiqueta}</text>`;
    }).join('');

    return `
      <div class="grafica-envoltura">
        <svg width="100%" viewBox="0 0 ${ancho} ${alto}" style="max-width:${ancho}px"
             role="img" aria-label="Gasto total por mes">
          ${rejilla}
          <line x1="${margen.izq}" x2="${ancho - margen.der}" y1="${yBase}" y2="${yBase}"
            stroke="var(--linea-base)" stroke-width="1"></line>
          ${barras}
        </svg>
      </div>`;
  }

  /* ---------- Tooltip compartido ---------- */
  function activarTooltips(raiz) {
    const tip = document.getElementById('viz-tooltip');
    if (!tip) return;
    raiz.querySelectorAll('[data-tip]').forEach(el => {
      el.addEventListener('mouseenter', () => {
        tip.textContent = el.getAttribute('data-tip');
        tip.hidden = false;
      });
      el.addEventListener('mousemove', ev => {
        const margen = 14;
        let x = ev.clientX + margen, y = ev.clientY + margen;
        const rect = tip.getBoundingClientRect();
        if (x + rect.width > window.innerWidth - 8) x = ev.clientX - rect.width - margen;
        if (y + rect.height > window.innerHeight - 8) y = ev.clientY - rect.height - margen;
        tip.style.left = x + 'px';
        tip.style.top = y + 'px';
      });
      el.addEventListener('mouseleave', () => { tip.hidden = true; });
    });
  }

  return { MAX_SERIES, colorSerie, dona, barrasMensuales, activarTooltips };
})();
