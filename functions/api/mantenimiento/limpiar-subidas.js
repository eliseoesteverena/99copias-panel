// POST /api/mantenimiento/limpiar-subidas
// Reenvía al Wizard (/api/panel/limpiar-subidas), que es el dueño del esquema y del bucket.
// Body: { ejecutar?: boolean }  — sin ejecutar:true es una SIMULACIÓN (no borra nada).
//
// Nota de seguridad (DEC-20: las Functions del Panel no verifican sesión): lo único que se
// puede borrar por acá son archivos que ningún pedido referencia y que tienen más de 72 h.
// Por eso solo se reenvía `ejecutar`: el Panel no puede acortar el plazo ni tocar otras opciones.

import { json, errorJson, readJson } from '../lib/utils.js';
import { llamarWizard } from '../lib/wizard.js';

export async function onRequestPost({ request, env }) {
  const body = (await readJson(request)) || {};
  const r = await llamarWizard(env, '/api/panel/limpiar-subidas', { ejecutar: body.ejecutar === true });
  if (!r.ok) {
    // 401/403 del Wizard = problema de secreto, no sesión vencida (mismo criterio que trabajos/[id].js).
    const status = r.status === 401 || r.status === 403 || !r.status ? 502 : r.status;
    return errorJson(r.error || 'No se pudo ejecutar la limpieza.', status);
  }
  return json(r.data);
}
