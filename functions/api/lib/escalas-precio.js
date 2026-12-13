// Escalas de precio por cantidad (tabla `productos_escalas`) — utilidades del Panel.
//
// Modelo: cada fila es un tramo "desde N unidades en adelante" con un precio unitario. El tramo termina
// donde empieza el siguiente y el último es SIEMPRE abierto (sin tope). Todo el producto se cobra al
// precio del tramo que corresponde a la cantidad total del pedido (no es acumulativo).
// Solo productos primarios. El cálculo real vive en el Wizard (functions/api/lib/precio.js).
//
// `productos.precio` queda como ESPEJO del precio del primer tramo (lo mantiene guardarEscalas en la
// misma transacción) para que todo lo que lee `precio` siga mostrando algo coherente. El cobro sale
// de las escalas, no del espejo.

export const MAX_TRAMOS = 20;

const SIN_TABLA = /no such table/i;
export function esErrorSinTabla(err) {
  return SIN_TABLA.test(String((err && err.message) || err));
}

function aNumero(v) {
  if (v === '' || v === null || v === undefined || typeof v === 'boolean') return NaN;
  return Number(v);
}

// Valida y normaliza una lista [{ desde, precio }]. Devuelve
//   { ok:true, escalas:[{desde,precio}] ordenadas, advertencias:[string] }  o  { ok:false, error }.
// Lista vacía = "quitar las escalas" (válido).
export function normalizarEscalas(entrada) {
  if (!Array.isArray(entrada)) return { ok: false, error: 'Las escalas deben ser una lista.' };
  if (entrada.length === 0) return { ok: true, escalas: [], advertencias: [] };
  if (entrada.length > MAX_TRAMOS) return { ok: false, error: `Máximo ${MAX_TRAMOS} tramos por producto.` };

  const escalas = [];
  for (let i = 0; i < entrada.length; i++) {
    const fila = entrada[i] || {};
    const desde = aNumero(fila.desde);
    const precio = aNumero(fila.precio);
    const n = i + 1;
    if (!Number.isInteger(desde) || desde < 1) {
      return { ok: false, error: `Tramo ${n}: "desde" debe ser un número entero mayor o igual a 1.` };
    }
    if (!Number.isFinite(precio) || !Number.isInteger(precio) || precio <= 0) {
      return { ok: false, error: `Tramo ${n}: el precio debe ser un número entero mayor a 0 (sin decimales).` };
    }
    escalas.push({ desde, precio });
  }

  escalas.sort((a, b) => a.desde - b.desde);

  for (let i = 1; i < escalas.length; i++) {
    if (escalas[i].desde === escalas[i - 1].desde) {
      return { ok: false, error: `Hay dos tramos que empiezan en ${escalas[i].desde}. Cada tramo tiene que empezar en una cantidad distinta.` };
    }
  }
  if (escalas[0].desde !== 1) {
    return { ok: false, error: 'El primer tramo tiene que empezar en 1.' };
  }
  if (escalas.length < 2) {
    return { ok: false, error: 'Una sola escala equivale al precio del producto: agregá otro tramo, o quitá las escalas y usá el precio simple.' };
  }

  const advertencias = [];
  for (let i = 1; i < escalas.length; i++) {
    if (escalas[i].precio >= escalas[i - 1].precio) {
      advertencias.push(
        `El tramo desde ${escalas[i].desde} cuesta $${escalas[i].precio}, igual o más que el anterior ($${escalas[i - 1].precio}): ` +
        'normalmente el precio baja al subir la cantidad.'
      );
    }
  }
  return { ok: true, escalas, advertencias };
}

// Escalas de un producto, ordenadas. Si la tabla no existe todavía (migración sin correr) devuelve [].
export async function leerEscalas(db, productoId) {
  try {
    const { results } = await db.prepare(
      `SELECT cantidad_desde AS desde, precio FROM productos_escalas
        WHERE producto_id = ? ORDER BY cantidad_desde`
    ).bind(productoId).all();
    return results || [];
  } catch (e) {
    if (esErrorSinTabla(e)) return [];
    throw e;
  }
}

// Reemplaza TODAS las escalas del producto en una sola transacción (db.batch) y deja
// `productos.precio` igual al precio del primer tramo (espejo). Con lista vacía solo borra
// (el precio queda como estaba, ahora editable de nuevo).
export async function guardarEscalas(db, productoId, escalas) {
  const stmts = [db.prepare('DELETE FROM productos_escalas WHERE producto_id = ?').bind(productoId)];
  for (const e of escalas) {
    stmts.push(
      db.prepare('INSERT INTO productos_escalas (producto_id, cantidad_desde, precio) VALUES (?, ?, ?)')
        .bind(productoId, e.desde, e.precio)
    );
  }
  if (escalas.length) {
    stmts.push(db.prepare('UPDATE productos SET precio = ? WHERE id = ?').bind(escalas[0].precio, productoId));
  }
  await db.batch(stmts);
}

// Cantidad de tramos (0 si no tiene o si la tabla no existe todavía).
export async function contarEscalas(db, productoId) {
  try {
    const r = await db.prepare('SELECT COUNT(*) AS n FROM productos_escalas WHERE producto_id = ?').bind(productoId).first();
    return (r && r.n) || 0;
  } catch (e) {
    if (esErrorSinTabla(e)) return 0;
    throw e;
  }
}

// Borra las escalas de un producto (para usar antes de borrarlo físicamente; ON DELETE CASCADE
// ya lo hace si D1 aplica la FK, esto es una segunda barrera). Tolera la tabla inexistente.
export async function borrarEscalasDe(db, productoId) {
  try {
    await db.prepare('DELETE FROM productos_escalas WHERE producto_id = ?').bind(productoId).run();
  } catch (e) {
    if (!esErrorSinTabla(e)) throw e;
  }
}
