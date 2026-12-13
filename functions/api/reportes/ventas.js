// GET /api/reportes/ventas?desde=YYYY-MM-DD&hasta=YYYY-MM-DD&vista=total|productos
//
// Qué cuenta = lo REALMENTE COBRADO (base: la tabla `pagos`, no el flag trabajos.pagado):
//   - pago aprobado: Mercado Pago (mp_status = 'approved') o transferencia / cobro manual
//     (estado_revision = 'aprobado'). Un pago reembolsado o devuelto en MP deja de contar.
//   - pedido con pagado = 1 que no tiene ninguna fila en `pagos` (pedidos viejos, o un cobro manual
//     cuyo medio rechazó la tabla): se cuenta con trabajos.total.
// Monto = pagos.monto (bruto, sin descontar comisiones de MP), o trabajos.total en el caso sin fila.
// Fecha de cobro (hora Argentina, UTC-3 sin horario de verano), según el medio:
//   - pedido cargado a mano (origen <> 'web'): el día del pedido (se cobra el mismo día que se toma);
//   - transferencia web: pagos.revisado_en (cuando el operador aprobó el comprobante);
//   - Mercado Pago: date_approved del pago (raw_response); respaldo pagos.actualizado_en. No se usa
//     actualizado_en como primera opción porque el webhook lo pisa en cada notificación.
// Las fechas desde/hasta son inclusivas y en hora local.
// "total" incluye envío; "productos" sale de configuracion.items[] (sin envío; las diferencias de
// precio acordado se muestran en la conciliación).

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

// Un registro por pedido cobrado. Se elige UN pago por pedido (el aprobado si hay, si no el último)
// para no contar dos veces un pedido con más de una fila en `pagos`.
// json_valid() evita que un raw_response corrupto rompa todo el reporte.
const COBROS = `
WITH cobros AS (
  SELECT t.id,
         t.costo_envio,
         COALESCE(t.origen, 'web') AS origen,
         t.configuracion,
         COALESCE(p.monto, t.total) AS monto,
         COALESCE(p.medio, t.medio_pago, 'sin_dato') AS medio,
         date(
           CASE
             WHEN COALESCE(t.origen, 'web') <> 'web' THEN t.creado_en
             WHEN p.id IS NULL THEN t.creado_en
             WHEN p.medio = 'transferencia' THEN COALESCE(p.revisado_en, p.actualizado_en, t.creado_en)
             ELSE COALESCE(
               CASE WHEN json_valid(p.raw_response) THEN json_extract(p.raw_response, '$.date_approved') END,
               p.actualizado_en, t.creado_en)
           END,
           '-3 hours') AS dia
    FROM trabajos t
    LEFT JOIN pagos p ON p.id = (
      SELECT p2.id FROM pagos p2
       WHERE p2.trabajo_id = t.id
       ORDER BY (p2.mp_status = 'approved' OR p2.estado_revision = 'aprobado') DESC, p2.id DESC
       LIMIT 1)
   WHERE p.mp_status = 'approved'
      OR p.estado_revision = 'aprobado'
      OR (p.id IS NULL AND t.pagado = 1)
)`;

export async function onRequestGet({ request, env }) {
  try {
    const url = new URL(request.url);
    const desde = url.searchParams.get('desde') || '';
    const hasta = url.searchParams.get('hasta') || '';
    const vista = url.searchParams.get('vista') === 'productos' ? 'productos' : 'total';

    if (!FECHA.test(desde) || !FECHA.test(hasta)) {
      return Response.json({ error: 'Fechas inválidas (usar YYYY-MM-DD).' }, { status: 400 });
    }
    if (desde > hasta) {
      return Response.json({ error: 'La fecha "desde" no puede ser posterior a "hasta".' }, { status: 400 });
    }
    if ((Date.parse(hasta) - Date.parse(desde)) / 86400000 > 731) {
      return Response.json({ error: 'El rango máximo es de 2 años.' }, { status: 400 });
    }

    const db = env.DB;
    const rango = [desde, hasta];
    const donde = `c.dia BETWEEN ? AND ?`;
    const all = async (sql) => (await db.prepare(COBROS + sql).bind(...rango).all()).results || [];
    const first = async (sql) => await db.prepare(COBROS + sql).bind(...rango).first();

    if (vista === 'total') {
      const resumen = await first(
        `SELECT COUNT(*) AS pedidos, COALESCE(SUM(c.monto),0) AS total, COALESCE(SUM(c.costo_envio),0) AS envio
           FROM cobros c WHERE ${donde}`
      );

      const por_dia = await all(
        `SELECT c.dia AS dia, COUNT(*) AS pedidos, SUM(c.monto) AS total
           FROM cobros c WHERE ${donde} GROUP BY c.dia ORDER BY c.dia`
      );
      const por_medio = await all(
        `SELECT c.medio AS medio, COUNT(*) AS pedidos, SUM(c.monto) AS total
           FROM cobros c WHERE ${donde} GROUP BY c.medio ORDER BY total DESC`
      );
      const por_origen = await all(
        `SELECT c.origen AS origen, COUNT(*) AS pedidos, SUM(c.monto) AS total
           FROM cobros c WHERE ${donde} GROUP BY c.origen ORDER BY total DESC`
      );

      return Response.json({
        vista, desde, hasta,
        resumen: { ...resumen, ticket: resumen.pedidos ? resumen.total / resumen.pedidos : 0 },
        por_dia, por_medio, por_origen,
      });
    }

    // --- Por producto ---
    const primarios = await all(
      `SELECT x.codigo, p.descripcion, c.nombre AS categoria,
              x.pedidos, x.copias, x.carillas, x.facturado
         FROM (SELECT json_extract(i.value,'$.producto_primario') AS codigo,
                      COUNT(DISTINCT c.id) AS pedidos,
                      SUM(json_extract(i.value,'$.copias'))  AS copias,
                      SUM(json_extract(i.value,'$.carillas')) AS carillas,
                      SUM(json_extract(i.value,'$.subtotal_primario')) AS facturado
                 FROM cobros c, json_each(c.configuracion,'$.items') i
                WHERE ${donde} AND json_extract(i.value,'$.producto_primario') IS NOT NULL
                GROUP BY codigo) x
         LEFT JOIN productos p ON p.codigo = x.codigo
         LEFT JOIN categorias c ON c.id = p.categoria_id
        ORDER BY x.facturado DESC`
    );
    const acabados = await all(
      `SELECT x.codigo, p.descripcion, x.pedidos, x.unidades, x.facturado
         FROM (SELECT json_extract(i.value,'$.producto_secundario') AS codigo,
                      COUNT(DISTINCT c.id) AS pedidos,
                      SUM(json_extract(i.value,'$.copias')) AS unidades,
                      SUM(json_extract(i.value,'$.subtotal_secundario')) AS facturado
                 FROM cobros c, json_each(c.configuracion,'$.items') i
                WHERE ${donde} AND json_extract(i.value,'$.producto_secundario') IS NOT NULL
                GROUP BY codigo) x
         LEFT JOIN productos p ON p.codigo = x.codigo
        ORDER BY x.facturado DESC`
    );

    // Conciliación: total cobrado = ítems + envío + ajustes (precio pisado en pedidos
    // manuales, o pedidos sin items). Así la tabla siempre cierra con "Ventas totales".
    const tot = await first(
      `SELECT COUNT(*) AS pedidos, COALESCE(SUM(c.monto),0) AS total, COALESCE(SUM(c.costo_envio),0) AS envio
         FROM cobros c WHERE ${donde}`
    );
    const suma = (arr) => arr.reduce((a, r) => a + (r.facturado || 0), 0);
    const items = suma(primarios) + suma(acabados);

    return Response.json({
      vista, desde, hasta, primarios, acabados,
      conciliacion: {
        pedidos: tot.pedidos, items, envio: tot.envio,
        ajustes: tot.total - tot.envio - items, total: tot.total,
      },
    });
  } catch (err) {
    console.error(err);
    return Response.json({ error: err.message || 'No se pudo generar el reporte.' }, { status: 500 });
  }
}
