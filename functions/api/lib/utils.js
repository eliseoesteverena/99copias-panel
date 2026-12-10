// Helpers compartidos por todas las Pages Functions del panel.
// Mantiene la misma convención de respuestas que el wizard: JSON con
// { "error": "mensaje" } y el status HTTP correspondiente.

const HEADERS_SIN_CACHE = { 'Cache-Control': 'no-store' };

export function json(data, status = 200) {
  return Response.json(data, { status, headers: HEADERS_SIN_CACHE });
}

export function errorJson(mensaje, status = 400) {
  return Response.json({ error: mensaje }, { status, headers: HEADERS_SIN_CACHE });
}

export async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

// Valida que una r2_key pertenezca efectivamente a un trabajo dado, para
// evitar que alguien pida un key arbitrario.
//
// Dos formatos válidos:
//  - trabajos/{id}/…  : pedidos anteriores al cambio de "subidas directas" (y manuales viejos).
//  - subidas/{sesion}/… : pedidos nuevos. La key NO contiene el id del pedido, así que se
//    valida contra la configuración del propio pedido: tiene que figurar en
//    configuracion.archivos[].r2_key. Hay que pasar `configuracion` (objeto o el JSON tal
//    cual está en la columna); sin ese tercer parámetro solo vale el formato viejo.
export function keyPerteneceATrabajo(key, trabajoId, configuracion = null) {
  if (typeof key !== 'string') return false;
  if (key.startsWith(`trabajos/${trabajoId}/`)) return true;
  if (!key.startsWith('subidas/') || configuracion == null) return false;

  let cfg = configuracion;
  if (typeof cfg === 'string') {
    try { cfg = JSON.parse(cfg); } catch { return false; }
  }
  const archivos = cfg && Array.isArray(cfg.archivos) ? cfg.archivos : [];
  return archivos.some(a => a && a.r2_key === key);
}

export function sanitizeForHeader(nombre) {
  // Content-Disposition no admite ciertos caracteres crudos; nos quedamos
  // con una versión ascii simple y mandamos el nombre real vía filename*.
  return nombre.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, "'");
}
