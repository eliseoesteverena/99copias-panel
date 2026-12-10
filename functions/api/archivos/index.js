import { errorJson, keyPerteneceATrabajo, sanitizeForHeader } from '../lib/utils.js';

// GET /api/archivos?trabajo_id=42&key=trabajos/42/1-apunte.pdf&dl=1
// Sirve un archivo privado de R2. dl=1 fuerza descarga (attachment),
// sin dl abre inline (para "abrir en pestaña nueva").
// Nunca sirve nada bajo staging/ ni de otro trabajo (ver keyPerteneceATrabajo).
// Pedidos nuevos: la key es subidas/{sesion}/… (no lleva el id del pedido), así que se valida
// contra la configuración del propio pedido; pedidos viejos: trabajos/{id}/…
export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const trabajoId = url.searchParams.get('trabajo_id');
  const key = url.searchParams.get('key');
  const forzarDescarga = url.searchParams.get('dl') === '1';

  if (!trabajoId || !key) {
    return errorJson('Faltan parámetros: trabajo_id y key son requeridos', 400);
  }
  let configuracion = null;
  if (key.startsWith('subidas/')) {
    const id = Number(trabajoId);
    if (!Number.isInteger(id)) return errorJson('trabajo_id inválido', 400);
    const fila = await env.DB.prepare('SELECT configuracion FROM trabajos WHERE id = ?').bind(id).first();
    configuracion = fila ? fila.configuracion : null;
  }
  if (!keyPerteneceATrabajo(key, trabajoId, configuracion)) {
    return errorJson('Key inválida para este pedido', 403);
  }

  try {
    const objeto = await env.BUCKET.get(key);
    if (!objeto) return errorJson('Archivo no encontrado en el bucket', 404);

    // Las keys nuevas son {ts}-{rand}-{nombre}: se muestra el nombre que subió el cliente.
    const nombreArchivo = (objeto.customMetadata && objeto.customMetadata.nombreOriginal)
      || key.split('/').pop().replace(/^\d{10,}-[0-9a-f]{8}-/, '');
    const headers = new Headers();
    objeto.writeHttpMetadata(headers);
    headers.set('etag', objeto.httpEtag);
    if (!headers.get('content-type')) {
      headers.set('content-type', 'application/octet-stream');
    }
    const disposicion = forzarDescarga ? 'attachment' : 'inline';
    headers.set(
      'content-disposition',
      `${disposicion}; filename="${sanitizeForHeader(nombreArchivo)}"; filename*=UTF-8''${encodeURIComponent(nombreArchivo)}`
    );

    return new Response(objeto.body, { headers });
  } catch (e) {
    return errorJson(`Error leyendo el archivo: ${e.message}`, 500);
  }
}
