import { json, errorJson, readJson } from '../../lib/utils.js';
import { normalizarEscalas, leerEscalas, guardarEscalas, esErrorSinTabla } from '../../lib/escalas-precio.js';

// Escalas de precio por cantidad de un producto primario.
//
// GET /api/productos/:id/escalas
//   -> { producto: { id, codigo, descripcion, jerarquia, unidad_medida, precio }, escalas: [{ desde, precio }] }
// PUT /api/productos/:id/escalas   body: { escalas: [{ desde, precio }] }
//   Reemplaza TODAS las escalas en una transacción. Lista vacía = quitar las escalas.
//   Reglas: primer tramo desde 1, `desde` distintos y enteros, precios enteros > 0, mínimo 2 tramos,
//   máximo 20, solo productos primarios. El último tramo es siempre abierto (no hay "hasta").
//   Deja productos.precio = precio del primer tramo (espejo). Solo afecta pedidos NUEVOS.
//   -> { ok, id, escalas, precio, advertencias: [string] }

const MSG_MIGRACION = 'Falta correr migracion_productos_escalas.sql en la base de datos.';

async function cargarProducto(env, id) {
  return env.DB.prepare(
    'SELECT id, codigo, descripcion, jerarquia, unidad_medida, precio FROM productos WHERE id = ?'
  ).bind(id).first();
}

function idValido(params) {
  const id = Number(params.id);
  return Number.isInteger(id) && id >= 1 ? id : null;
}

export async function onRequestGet({ params, env }) {
  const id = idValido(params);
  if (!id) return errorJson('Id inválido', 400);
  try {
    const producto = await cargarProducto(env, id);
    if (!producto) return errorJson('Producto no encontrado', 404);
    const escalas = await leerEscalas(env.DB, id);
    return json({ producto, escalas });
  } catch (e) {
    return errorJson(`Error leyendo las escalas: ${e.message}`, 500);
  }
}

export async function onRequestPut({ params, request, env }) {
  const id = idValido(params);
  if (!id) return errorJson('Id inválido', 400);

  const body = await readJson(request);
  if (!body || !Array.isArray(body.escalas)) {
    return errorJson('Body inválido: se espera { escalas: [{ desde, precio }] }', 400);
  }

  const v = normalizarEscalas(body.escalas);
  if (!v.ok) return errorJson(v.error, 400);

  try {
    const producto = await cargarProducto(env, id);
    if (!producto) return errorJson('Producto no encontrado', 404);
    if (v.escalas.length && producto.jerarquia !== 'primario') {
      return errorJson('Solo los productos primarios (impresión por carilla o foto) pueden tener escalas de precio.', 400);
    }

    await guardarEscalas(env.DB, id, v.escalas);

    return json({
      ok: true,
      id,
      escalas: v.escalas,
      precio: v.escalas.length ? v.escalas[0].precio : producto.precio,
      advertencias: v.advertencias,
    });
  } catch (e) {
    if (esErrorSinTabla(e)) return errorJson(MSG_MIGRACION, 500);
    return errorJson(`Error guardando las escalas: ${e.message}`, 500);
  }
}
