// Escalas de precio por cantidad — utilidades del Panel.
//
// Modelo: cada fila es un tramo "desde N unidades en adelante" con un precio unitario. El tramo termina
// donde empieza el siguiente y el último es SIEMPRE abierto (sin tope). Todo el producto se cobra al
// precio del tramo que corresponde a la cantidad total del pedido (no es acumulativo).
// Solo productos primarios. El cálculo real vive en el Wizard (functions/api/lib/precio.js).
//
// FAZ: hay dos listas por producto.
//   'simple' → tabla `productos_escalas`        (espejo en `productos.precio`)
//   'doble'  → tabla `productos_escalas_doble`  (espejo en `productos.precio_doble`)
// La lista de doble faz está en HOJAS de papel (una hoja doble faz = 2 carillas). Un producto sin ningún precio
// de doble faz (`precio_doble` NULL y sin tramos) se cobra como siempre, por carilla.
// El espejo en `productos` es informativo: el cobro sale de las escalas (o, en doble faz sin tramos, de
// `precio_doble`, que sí es el dato de cobro).

export const MAX_TRAMOS = 20;

const TABLAS = { simple: 'productos_escalas', doble: 'productos_escalas_doble' };
const COLUMNAS_ESPEJO = { simple: 'precio', doble: 'precio_doble' };
export const FAZ_VALIDAS = Object.keys(TABLAS);

// Falta una migración (tabla o columna nueva): el catálogo tiene que seguir funcionando sin ella.
const SIN_MIGRACION = /no such (table|column)/i;
export function esErrorSinTabla(err) {
  return SIN_MIGRACION.test(String((err && err.message) || err));
}

// Normaliza el parámetro `faz` (cualquier cosa distinta de 'doble' es 'simple').
export function normalizarFaz(v) {
  return v === 'doble' ? 'doble' : 'simple';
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

// Valida un precio fijo por hoja de doble faz. Vacío/null = quitarlo (el producto vuelve a cobrarse por carilla).
// Devuelve { ok:true, precio: number|null } o { ok:false, error }.
export function normalizarPrecioDoble(v) {
  if (v === '' || v === null || v === undefined) return { ok: true, precio: null };
  const n = aNumero(v);
  if (!Number.isInteger(n) || n <= 0) {
    return { ok: false, error: 'El precio por hoja de doble faz debe ser un número entero mayor a 0 (sin decimales).' };
  }
  return { ok: true, precio: n };
}

// Escalas de un producto para una faz, ordenadas. Si la tabla no existe todavía (migración sin correr) devuelve [].
export async function leerEscalas(db, productoId, faz = 'simple') {
  try {
    const { results } = await db.prepare(
      `SELECT cantidad_desde AS desde, precio FROM ${TABLAS[normalizarFaz(faz)]}
        WHERE producto_id = ? ORDER BY cantidad_desde`
    ).bind(productoId).all();
    return results || [];
  } catch (e) {
    if (esErrorSinTabla(e)) return [];
    throw e;
  }
}

// Reemplaza TODAS las escalas de la faz en una sola transacción (db.batch) y deja el espejo en `productos`
// (precio / precio_doble) igual al precio del primer tramo. Con lista vacía solo borra: en simple el precio queda
// como estaba (editable de nuevo); en doble el `precio_doble` queda como estaba (pasa a ser un precio fijo).
export async function guardarEscalas(db, productoId, escalas, faz = 'simple') {
  faz = normalizarFaz(faz);
  const tabla = TABLAS[faz];
  const stmts = [db.prepare(`DELETE FROM ${tabla} WHERE producto_id = ?`).bind(productoId)];
  for (const e of escalas) {
    stmts.push(
      db.prepare(`INSERT INTO ${tabla} (producto_id, cantidad_desde, precio) VALUES (?, ?, ?)`)
        .bind(productoId, e.desde, e.precio)
    );
  }
  if (escalas.length) {
    stmts.push(db.prepare(`UPDATE productos SET ${COLUMNAS_ESPEJO[faz]} = ? WHERE id = ?`).bind(escalas[0].precio, productoId));
  }
  await db.batch(stmts);
}

// Deja un precio fijo por hoja de doble faz (sin tramos): borra los tramos de doble faz y fija `precio_doble`.
// precio = null quita todo el precio de doble faz: el producto vuelve a cobrarse por carilla, como antes.
export async function guardarPrecioDoble(db, productoId, precio) {
  await db.batch([
    db.prepare(`DELETE FROM ${TABLAS.doble} WHERE producto_id = ?`).bind(productoId),
    db.prepare('UPDATE productos SET precio_doble = ? WHERE id = ?').bind(precio, productoId),
  ]);
}

// Cantidad de tramos de una faz (0 si no tiene o si la tabla no existe todavía).
export async function contarEscalas(db, productoId, faz = 'simple') {
  try {
    const r = await db.prepare(`SELECT COUNT(*) AS n FROM ${TABLAS[normalizarFaz(faz)]} WHERE producto_id = ?`).bind(productoId).first();
    return (r && r.n) || 0;
  } catch (e) {
    if (esErrorSinTabla(e)) return 0;
    throw e;
  }
}

// Borra las escalas de un producto, de las dos fases (para usar antes de borrarlo físicamente; ON DELETE CASCADE
// ya lo hace si D1 aplica la FK, esto es una segunda barrera). Tolera las tablas inexistentes.
export async function borrarEscalasDe(db, productoId) {
  for (const tabla of Object.values(TABLAS)) {
    try {
      await db.prepare(`DELETE FROM ${tabla} WHERE producto_id = ?`).bind(productoId).run();
    } catch (e) {
      if (!esErrorSinTabla(e)) throw e;
    }
  }
}
