# Presupuesto Familiar

Aplicación web para administrar el presupuesto de una familia: ingresos, gastos
fijos y variables, ahorro y fondo de emergencia, con control de gastos por
miembro. Hecha solo con HTML, CSS y JavaScript — sin build, sin servidor y sin
dependencias en línea.

## Uso

Abre `index.html` en el navegador. La primera vez, un asistente pide el nombre
de la familia y sus miembros (o puedes cargar datos de ejemplo para explorar).
Después, cada quien elige su perfil al entrar y sus movimientos quedan
registrados a su nombre.

## Funciones

- **Resumen**: ingresos, gastos, ahorro y saldo del mes; progreso del fondo de
  emergencia contra su meta; barras de presupuestado vs. gastado por categoría
  con alertas al 80% y al excederse; dona de distribución del gasto y gráfica
  de los últimos 6 meses.
- **Movimientos**: registro y edición con filtros por tipo, categoría y miembro.
- **Presupuesto**: montos planeados por mes y categoría, con "copiar del mes
  anterior".
- **Familia**: miembros con avatar y gasto de cada quien en el mes.
- **Configuración**: categorías editables, meta del fondo de emergencia,
  respaldos en JSON y en Excel (.xlsx), y datos demo.

## Datos

Todo se guarda en `localStorage` del navegador. Para respaldar o mover los
datos entre dispositivos usa Exportar/Importar (JSON o Excel) en Configuración.
El Excel exportado trae hojas de Movimientos, Presupuestos, Categorías y
Miembros, y puede editarse en Excel antes de volver a importarlo.

## Estructura

```
index.html          Página única de la app
css/estilos.css     Estilos (tema claro/oscuro automático, responsive)
js/datos.js         Modelo de datos y persistencia
js/app.js           Lógica de la interfaz
js/graficas.js      Gráficas SVG sin dependencias
js/excel.js         Exportar/importar .xlsx
js/lib/             SheetJS (única librería, incluida localmente)
```
