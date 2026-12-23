import { json, errorJson, readJson } from '../../lib/utils.js';
import {
  normalizarEscalas, normalizarPrecioDoble, normalizarFaz,
  leerEscalas, guardarEscalas, guardarPrecioDoble, esErrorSinTabla,
} from '../../lib/escalas-precio.js';

// Escalas de precio por cantidad de un producto primario, por faz (simple / doble).
//
// GET /api/productos/:id/escalas
//   -> { producto: { id, codigo, descripcion, jerarquia, unidad_medida, precio, precio_doble },
//        escalas: [{ desde, precio }],          // simple faz (sin cambios respecto de antes)
//        escalas_doble: [{ desde, precio }] }   // doble faz, en HOJAS de papel
// PUT /api/productos/:id/escalas   body: { faz?: 'simple'|'doble', escalas: [{ desde, precio }], precio_doble? }
//   faz omitida = 'simple' (compatible con el Catálogo anterior). Reemplaza TODAS las escalas de esa faz en una
//   transacción. Lista vacía = quitarlas.
//   Reglas: primer tramo desde 1, `desde` distintos y enteros, precios enteros > 0, mínimo 2 tramos, máximo 20,
//   solo productos primarios. El último tramo es siempre abierto (no hay "hasta").
//   - simple: deja productos.precio = precio del primer tramo (espejo).
//   - doble:  con tramos, deja productos.precio_doble = primer tramo; con lista vacía, `precio_doble` (opcional)
//             es un PRECIO FIJO por hoja (entero > 0), y null/'' quita todo el precio de doble faz: el producto
//             vuelve a cobrarse por carilla, como antes.
//   Solo afecta pedidos NUEVOS.
//   -> { ok, id, faz, escalas, precio, precio_doble, advertencias: [string] }

const MSG_MIGRACION = 'Falta correr migracion_productos_escalas.sql / migracion_faz_precios.sql en la base de datos.';

async function cargarProducto(env, id) {
  try {
    return await env.DB.prepare(
      'SELECT id, codigo, descripcion, jerarquia, unidad_medida, precio, precio_doble FROM productos WHERE id = ?'
    ).bind(id).first();
  } catch (e) {
    // Migración de faz sin correr: se lee sin precio_doble (el GET sigue funcionando para simple faz).
    if (!esErrorSinTabla(e)) throw e;
    const p = await env.DB.prepare(
      'SELECT id, codigo, descripcion, jerarquia, unidad_medida, precio FROM productos WHERE id = ?'
    ).bind(id).first();
    return p ? { ...p, precio_doble: null } : p;
  }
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
    const escalas = await leerEscalas(env.DB, id, 'simple');
    const escalas_doble = await leerEscalas(env.DB, id, 'doble');
    return json({ producto, escalas, escalas_doble });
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
  const faz = normalizarFaz(body.faz);

  const v = normalizarEscalas(body.escalas);
  if (!v.ok) return errorJson(v.error, 400);

  let precioFijo = null;
  if (faz === 'doble' && !v.escalas.length) {
    const pf = normalizarPrecioDoble(body.precio_doble);
    if (!pf.ok) return errorJson(pf.error, 400);
    precioFijo = pf.precio;
  }

  try {
    const producto = await cargarProducto(env, id);
    if (!producto) return errorJson('Producto no encontrado', 404);
    const quiereGuardarAlgo = v.escalas.length > 0 || precioFijo !== null;
    if (quiereGuardarAlgo && producto.jerarquia !== 'primario') {
      return errorJson('Solo los productos primarios (impresión o foto) pueden tener escalas de precio.', 400);
    }

    let precio = producto.precio;
    let precioDoble = producto.precio_doble ?? null;
    if (faz === 'simple') {
      await guardarEscalas(env.DB, id, v.escalas, 'simple');
      if (v.escalas.length) precio = v.escalas[0].precio;
    } else if (v.escalas.length) {
      await guardarEscalas(env.DB, id, v.escalas, 'doble');
      precioDoble = v.escalas[0].precio;
    } else {
      await guardarPrecioDoble(env.DB, id, precioFijo);
      precioDoble = precioFijo;
    }

    return json({
      ok: true,
      id,
      faz,
      escalas: v.escalas,
      precio,
      precio_doble: precioDoble,
      advertencias: v.advertencias,
    });
  } catch (e) {
    if (esErrorSinTabla(e)) return errorJson(MSG_MIGRACION, 500);
    return errorJson(`Error guardando las escalas: ${e.message}`, 500);
  }
}
