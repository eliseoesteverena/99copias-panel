let categoriasCache = [];
let productosCache = [];
let reglasCache = [];

document.addEventListener('DOMContentLoaded', () => {
  cargarTodo();

  // --- categorías ---
  document.getElementById('btn-nueva-categoria').addEventListener('click', () => abrirModalCategoria(null));
  document.getElementById('form-categoria').addEventListener('submit', guardarCategoria);

  // --- productos ---
  document.getElementById('btn-nuevo-producto').addEventListener('click', () => abrirModalProducto(null));
  document.getElementById('form-producto').addEventListener('submit', guardarProducto);
  document.getElementById('filtro-categoria-productos').addEventListener('change', renderProductos);
  document.getElementById('p-jerarquia').addEventListener('change', actualizarHintCategoriaProducto);

  // --- escalas de precio por cantidad ---
  document.getElementById('form-escalas').addEventListener('submit', guardarEscalasProducto);
  document.getElementById('btn-escala-agregar').addEventListener('click', agregarTramoEscala);
  document.getElementById('btn-escalas-quitar').addEventListener('click', quitarEscalasProducto);
  document.getElementById('escalas-filas').addEventListener('input', alEditarEscalas);
  document.getElementById('escalas-filas').addEventListener('click', alClickEscalas);
  document.getElementById('escalas-prueba').addEventListener('input', actualizarEscalasDerivados);
  document.getElementById('escalas-tabs').addEventListener('click', alCambiarFazEscalas);

  // --- reglas de producción ---
  document.getElementById('btn-nueva-regla').addEventListener('click', () => abrirModalRegla(null));
  document.getElementById('form-regla').addEventListener('submit', guardarRegla);
  document.getElementById('r-categoria').addEventListener('change', () => {
    poblarSelectProductoDeRegla(Number(document.getElementById('r-categoria').value), '');
  });
  document.getElementById('r-producto').addEventListener('change', actualizarAyudaMedidaRegla);

  // cierre genérico de modales
  document.querySelectorAll('[data-cerrar]').forEach((btn) => {
    btn.addEventListener('click', () => cerrarModal(btn.dataset.cerrar));
  });
  document.querySelectorAll('.modal-fondo').forEach((fondo) => {
    fondo.addEventListener('click', (e) => {
      if (e.target === fondo) cerrarModal(fondo.id);
    });
  });
});

function cerrarModal(id) {
  document.getElementById(id).classList.add('oculto');
}

async function cargarTodo() {
  await cargarCategorias();
  await Promise.all([cargarProductos(), cargarReglas()]);
}

// =========================================================
// CATEGORÍAS
// =========================================================
async function cargarCategorias() {
  const tbody = document.getElementById('tbody-categorias');
  tbody.innerHTML = '<tr><td colspan="4" class="cargando">Cargando…</td></tr>';
  try {
    const data = await api.get('/api/categorias');
    categoriasCache = (data && data.categorias) || [];
    renderCategorias();
    poblarSelectsDeCategoria();
  } catch (e) {
    tbody.innerHTML = `<tr><td colspan="4"><div class="mensaje error">Error: ${e.message}</div></td></tr>`;
  }
}

function renderCategorias() {
  const tbody = document.getElementById('tbody-categorias');
  if (categoriasCache.length === 0) {
    tbody.innerHTML = '<tr><td colspan="4" class="vacio">No hay categorías cargadas.</td></tr>';
    return;
  }
  tbody.innerHTML = categoriasCache
    .map(
      (c) => `
    <tr>
      <td class="mono">${escapeHtml(c.codigo)}</td>
      <td>${escapeHtml(c.nombre)}</td>
      <td><span class="badge ${c.activa ? 'badge-pagado' : 'badge-no-pagado'}">${c.activa ? 'Activa' : 'Inactiva'}</span></td>
      <td class="acciones-col">
        <button class="chico" data-editar-categoria="${c.id}">Editar</button>
        <button class="chico peligro" data-borrar-categoria="${c.id}">Borrar</button>
      </td>
    </tr>`
    )
    .join('');

  tbody.querySelectorAll('[data-editar-categoria]').forEach((btn) =>
    btn.addEventListener('click', () => abrirModalCategoria(Number(btn.dataset.editarCategoria)))
  );
  tbody.querySelectorAll('[data-borrar-categoria]').forEach((btn) =>
    btn.addEventListener('click', () => borrarCategoria(Number(btn.dataset.borrarCategoria)))
  );
}

function poblarSelectsDeCategoria() {
  const opciones = categoriasCache
    .map((c) => `<option value="${c.id}">${escapeHtml(c.nombre)} (${escapeHtml(c.codigo)})</option>`)
    .join('');

  // filtro de productos: mantiene "todas"
  const filtro = document.getElementById('filtro-categoria-productos');
  const valorFiltro = filtro.value;
  filtro.innerHTML = '<option value="">Todas las categorías</option>' + opciones;
  filtro.value = valorFiltro;

  // select del modal de producto: mantiene "transversal"
  const selProducto = document.getElementById('p-categoria');
  const valorProducto = selProducto.value;
  selProducto.innerHTML = '<option value="">— Transversal —</option>' + opciones;
  selProducto.value = valorProducto;

  // select del modal de regla: sin opción vacía, siempre requiere una
  document.getElementById('r-categoria').innerHTML = opciones;
}

function abrirModalCategoria(id) {
  const categoria = id ? categoriasCache.find((c) => c.id === id) : null;
  document.getElementById('modal-categoria-titulo').textContent = categoria ? 'Editar categoría' : 'Nueva categoría';
  document.getElementById('modal-categoria-error').className = 'mensaje error oculto';
  document.getElementById('cat-id').value = categoria ? categoria.id : '';
  document.getElementById('cat-codigo').value = categoria ? categoria.codigo : '';
  document.getElementById('cat-codigo').disabled = !!categoria; // código inmutable al editar
  document.getElementById('cat-nombre').value = categoria ? categoria.nombre : '';
  document.getElementById('cat-activa').checked = categoria ? !!categoria.activa : true;
  document.getElementById('modal-categoria-fondo').classList.remove('oculto');
}

async function guardarCategoria(e) {
  e.preventDefault();
  const id = document.getElementById('cat-id').value;
  const body = {
    nombre: document.getElementById('cat-nombre').value.trim(),
    activa: document.getElementById('cat-activa').checked,
  };
  if (!id) body.codigo = document.getElementById('cat-codigo').value.trim();

  const errorBox = document.getElementById('modal-categoria-error');
  errorBox.className = 'mensaje error oculto';
  try {
    if (id) await api.put(`/api/categorias/${id}`, body);
    else await api.post('/api/categorias', body);
    cerrarModal('modal-categoria-fondo');
    await cargarTodo();
  } catch (e2) {
    errorBox.textContent = e2.message;
    errorBox.className = 'mensaje error';
  }
}

async function borrarCategoria(id) {
  const categoria = categoriasCache.find((c) => c.id === id);
  if (!confirm(`¿Borrar la categoría "${categoria?.nombre}"? Si tiene productos, reglas o pedidos asociados, se desactivará en vez de borrarse.`)) return;
  try {
    await api.del(`/api/categorias/${id}`);
    await cargarTodo();
  } catch (e) {
    alert(`No se pudo borrar: ${e.message}`);
  }
}

// =========================================================
// PRODUCTOS
// =========================================================
async function cargarProductos() {
  const tbody = document.getElementById('tbody-productos');
  tbody.innerHTML = '<tr><td colspan="9" class="cargando">Cargando…</td></tr>';
  try {
    const data = await api.get('/api/productos');
    productosCache = (data && data.productos) || [];
    renderProductos();
  } catch (e) {
    tbody.innerHTML = `<tr><td colspan="9"><div class="mensaje error">Error: ${e.message}</div></td></tr>`;
  }
}

const JERARQUIA_LABEL = { primario: 'Primario', secundario: 'Secundario', terciario: 'Terciario' };

function renderProductos() {
  const tbody = document.getElementById('tbody-productos');
  const filtroCategoria = document.getElementById('filtro-categoria-productos').value;
  const lista = filtroCategoria
    ? productosCache.filter((p) => String(p.categoria_id) === filtroCategoria)
    : productosCache;

  if (lista.length === 0) {
    tbody.innerHTML = '<tr><td colspan="9" class="vacio">No hay productos cargados todavía.</td></tr>';
    return;
  }

  tbody.innerHTML = lista
    .map(
      (p) => `
    <tr>
      <td class="mono">${escapeHtml(p.codigo)}</td>
      <td>${escapeHtml(p.descripcion)}</td>
      <td>${p.categoria_nombre ? escapeHtml(p.categoria_nombre) : '<span class="nota-inline">Transversal</span>'}</td>
      <td>${escapeHtml(p.unidad_medida)}</td>
      <td>${JERARQUIA_LABEL[p.jerarquia] || p.jerarquia}</td>
      <td class="num">${fmtMoneda(p.precio)}${p.escalas_count > 0 ? ` <span class="badge badge-info" title="Precio por cantidad: ${p.escalas_count} tramos">${p.escalas_count} tramos</span>` : ''}${
        p.escalas_doble_count > 0
          ? ` <span class="badge badge-info" title="Doble faz, por hoja: ${p.escalas_doble_count} tramos">doble: ${p.escalas_doble_count} tramos</span>`
          : (p.precio_doble !== null && p.precio_doble !== undefined ? ` <span class="badge badge-info" title="Precio fijo por hoja de doble faz">doble: ${fmtMoneda(p.precio_doble)}/hoja</span>` : '')}</td>
      <td>${p.paginas_minimas ?? '—'}</td>
      <td><span class="badge ${p.habilitado ? 'badge-pagado' : 'badge-no-pagado'}">${p.habilitado ? 'Habilitado' : 'Deshabilitado'}</span></td>
      <td class="acciones-col">
        ${p.jerarquia === 'primario' ? `<button class="chico" data-escalas-producto="${p.id}">Escalas</button>` : ''}
        <button class="chico" data-editar-producto="${p.id}">Editar</button>
        <button class="chico peligro" data-borrar-producto="${p.id}">Borrar</button>
      </td>
    </tr>`
    )
    .join('');

  tbody.querySelectorAll('[data-editar-producto]').forEach((btn) =>
    btn.addEventListener('click', () => abrirModalProducto(Number(btn.dataset.editarProducto)))
  );
  tbody.querySelectorAll('[data-borrar-producto]').forEach((btn) =>
    btn.addEventListener('click', () => borrarProducto(Number(btn.dataset.borrarProducto)))
  );
  tbody.querySelectorAll('[data-escalas-producto]').forEach((btn) =>
    btn.addEventListener('click', () => abrirModalEscalas(Number(btn.dataset.escalasProducto)))
  );
}

function actualizarHintCategoriaProducto() {
  const esPrimario = document.getElementById('p-jerarquia').value === 'primario';
  document.getElementById('p-categoria-hint').textContent = esPrimario
    ? '(un primario necesita categoría — no puede ser transversal)'
    : '(vacío = transversal, disponible para todas)';
}

function abrirModalProducto(id) {
  const producto = id ? productosCache.find((p) => p.id === id) : null;
  document.getElementById('modal-producto-titulo').textContent = producto ? 'Editar producto' : 'Nuevo producto';
  document.getElementById('modal-producto-error').className = 'mensaje error oculto';
  document.getElementById('p-id').value = producto ? producto.id : '';
  document.getElementById('p-codigo').value = producto ? producto.codigo : '';
  document.getElementById('p-codigo').disabled = !!producto; // código inmutable al editar
  document.getElementById('p-descripcion').value = producto ? producto.descripcion : '';
  document.getElementById('p-unidad').value = producto ? producto.unidad_medida : '';
  document.getElementById('p-jerarquia').value = producto ? producto.jerarquia : 'secundario';
  document.getElementById('p-categoria').value = producto && producto.categoria_id ? producto.categoria_id : '';
  document.getElementById('p-precio').value = producto ? producto.precio : '';
  // Con escalas, el precio es el del primer tramo: se edita desde "Escalas", no acá.
  const conEscalas = !!(producto && producto.escalas_count > 0);
  document.getElementById('p-precio').readOnly = conEscalas;
  document.getElementById('p-precio-escalas-hint').classList.toggle('oculto', !conEscalas);
  document.getElementById('p-paginas-minimas').value =
    producto && producto.paginas_minimas !== null && producto.paginas_minimas !== undefined
      ? producto.paginas_minimas
      : '';
  document.getElementById('p-habilitado').checked = producto ? !!producto.habilitado : true;
  actualizarHintCategoriaProducto();
  document.getElementById('modal-producto-fondo').classList.remove('oculto');
}

async function guardarProducto(e) {
  e.preventDefault();
  const id = document.getElementById('p-id').value;
  const paginasMinimasRaw = document.getElementById('p-paginas-minimas').value;
  const body = {
    descripcion: document.getElementById('p-descripcion').value.trim(),
    unidad_medida: document.getElementById('p-unidad').value.trim(),
    jerarquia: document.getElementById('p-jerarquia').value,
    categoria_id: document.getElementById('p-categoria').value || '',
    precio: Number(document.getElementById('p-precio').value),
    paginas_minimas: paginasMinimasRaw === '' ? '' : Number(paginasMinimasRaw),
    habilitado: document.getElementById('p-habilitado').checked,
  };
  if (!id) body.codigo = document.getElementById('p-codigo').value.trim();

  const errorBox = document.getElementById('modal-producto-error');
  errorBox.className = 'mensaje error oculto';

  try {
    if (id) {
      await api.put(`/api/productos/${id}`, body);
    } else {
      await api.post('/api/productos', body);
    }
    cerrarModal('modal-producto-fondo');
    await cargarProductos();
  } catch (e2) {
    errorBox.textContent = e2.message;
    errorBox.className = 'mensaje error';
  }
}

async function borrarProducto(id) {
  const producto = productosCache.find((p) => p.id === id);
  if (!confirm(`¿Borrar "${producto?.descripcion}"? Si ya fue usado en pedidos, se deshabilitará en vez de borrarse.`)) {
    return;
  }
  try {
    await api.del(`/api/productos/${id}`);
    await cargarProductos();
  } catch (e) {
    alert(`No se pudo borrar: ${e.message}`);
  }
}

// =========================================================
// ESCALAS DE PRECIO POR CANTIDAD (solo productos primarios)
// Cada fila es un tramo "desde N en adelante"; el "hasta" se calcula solo (desde del siguiente − 1)
// y el último tramo es siempre abierto. La validación real está en el servidor
// (functions/api/lib/escalas-precio.js); acá solo se ayuda a cargar y se muestra una vista previa.
// =========================================================
// FAZ: hay una lista de tramos por faz. `filas`, `tieneEscalas` y `unidad` apuntan a la de la pestaña activa.
// Simple = por carilla (por hoja si el producto ya tiene precios de doble faz); doble = por HOJA de papel.
// En doble faz, un solo renglón (desde 1) se guarda como PRECIO FIJO por hoja; con 2 o más son tramos.
let escalasEstado = null; // { productoId, unidad, faz, porFaz:{simple,doble}, tieneEscalas, filas:[{desde,precio}], conFaz } (valores como texto)

function enteroOVacio(v) {
  const t = String(v ?? '').trim();
  return /^\d+$/.test(t) ? Number(t) : null;
}

async function abrirModalEscalas(id) {
  const p = productosCache.find((x) => x.id === id);
  if (!p) return;
  let escalas = [];
  let escalasDoble = [];
  let precioDoble = null;
  try {
    const data = await api.get(`/api/productos/${id}/escalas`);
    escalas = (data && data.escalas) || [];
    escalasDoble = (data && data.escalas_doble) || [];
    precioDoble = data && data.producto && data.producto.precio_doble !== undefined ? data.producto.precio_doble : null;
  } catch (e) {
    alert(`No se pudieron leer las escalas: ${e.message}`);
    return;
  }
  const hayDoble = escalasDoble.length > 0 || (precioDoble !== null && precioDoble !== undefined);
  const mapear = (lista) => lista.map((e) => ({ desde: String(e.desde), precio: String(e.precio) }));
  // Con "Doble faz" cargada, la simple también se cobra por hoja: la unidad cambia en las dos pestañas.
  const unidadSimple = hayDoble ? 'hojas' : (p.unidad_medida || 'unidades');
  const filasDoble = escalasDoble.length
    ? mapear(escalasDoble)
    : hayDoble
      ? [{ desde: '1', precio: String(precioDoble) }]
      : [{ desde: '1', precio: String(p.precio * 2) }, { desde: '', precio: '' }];
  escalasEstado = {
    productoId: id,
    faz: 'simple',
    conFaz: (p.categoria_codigo || '') !== 'fotos', // las fotos no tienen simple/doble faz
    porFaz: {
      simple: {
        unidad: unidadSimple,
        tiene: escalas.length > 0,
        filas: escalas.length ? mapear(escalas) : [{ desde: '1', precio: String(p.precio) }, { desde: '', precio: '' }],
      },
      doble: { unidad: 'hojas', tiene: hayDoble, filas: filasDoble, soloPrecioFijo: hayDoble && escalasDoble.length === 0 },
    },
  };
  aplicarFazEscalas('simple');
  document.getElementById('escalas-producto').textContent = `${p.descripcion} (${p.codigo})`;
  document.getElementById('escalas-tabs').classList.toggle('oculto', !escalasEstado.conFaz);
  document.getElementById('escalas-prueba').value = '';
  document.getElementById('modal-escalas-error').className = 'mensaje error oculto';
  document.getElementById('modal-escalas-ok').className = 'mensaje ok oculto';
  document.getElementById('modal-escalas-fondo').classList.remove('oculto');
}

// Muestra la lista de una faz: actualiza las referencias activas, la pestaña, los textos y re-dibuja.
function aplicarFazEscalas(faz) {
  const e = escalasEstado;
  e.faz = faz;
  const lista = e.porFaz[faz];
  e.filas = lista.filas;
  e.unidad = lista.unidad;
  e.tieneEscalas = lista.tiene;
  document.querySelectorAll('#escalas-tabs button').forEach((b) => {
    const activa = b.dataset.faz === faz;
    b.setAttribute('aria-pressed', String(activa));
    b.classList.toggle('primario', activa);
  });
  document.getElementById('escalas-faz-ayuda').classList.toggle('oculto', faz !== 'doble');
  document.getElementById('escalas-unidad').textContent = e.unidad;
  const quitar = document.getElementById('btn-escalas-quitar');
  quitar.textContent = faz === 'doble' ? 'Quitar doble faz' : 'Quitar escalas';
  quitar.classList.toggle('oculto', !e.tieneEscalas);
  renderEscalasFilas();
  actualizarEscalasDerivados();
}

function alCambiarFazEscalas(ev) {
  const btn = ev.target.closest('button[data-faz]');
  if (!btn || !escalasEstado || btn.dataset.faz === escalasEstado.faz) return;
  aplicarFazEscalas(btn.dataset.faz);
}

function renderEscalasFilas() {
  const filas = escalasEstado.filas;
  document.getElementById('escalas-filas').innerHTML = filas
    .map(
      (f, i) => `
    <div class="escalas-fila">
      <input type="number" min="1" step="1" inputmode="numeric" data-i="${i}" data-campo="desde"
             value="${escapeHtml(f.desde)}" ${i === 0 ? 'readonly' : ''} aria-label="Desde, tramo ${i + 1}">
      <span class="escalas-hasta" data-hasta="${i}"></span>
      <input type="number" min="1" step="1" inputmode="numeric" data-i="${i}" data-campo="precio"
             value="${escapeHtml(f.precio)}" aria-label="Precio, tramo ${i + 1}">
      <button type="button" class="chico peligro quitar" data-quitar="${i}" aria-label="Quitar tramo ${i + 1}"
              ${i === 0 || filas.length <= 2 ? 'disabled' : ''}>✕</button>
    </div>`
    )
    .join('');
}

// Ordena por "desde" (las filas sin número válido quedan al final).
function ordenarFilasEscalas() {
  escalasEstado.filas.sort((a, b) => {
    const da = enteroOVacio(a.desde);
    const db = enteroOVacio(b.desde);
    if (da === null && db === null) return 0;
    if (da === null) return 1;
    if (db === null) return -1;
    return da - db;
  });
}

function agregarTramoEscala() {
  ordenarFilasEscalas();
  const ultimo = escalasEstado.filas[escalasEstado.filas.length - 1];
  const d = enteroOVacio(ultimo && ultimo.desde);
  escalasEstado.filas.push({ desde: '', precio: '' });
  renderEscalasFilas();
  actualizarEscalasDerivados();
  const nuevo = document.querySelector(`#escalas-filas input[data-i="${escalasEstado.filas.length - 1}"][data-campo="desde"]`);
  if (nuevo) {
    if (d !== null) nuevo.placeholder = `más de ${d}`;
    nuevo.focus();
  }
}

function alEditarEscalas(e) {
  const input = e.target;
  if (!input.dataset || input.dataset.campo === undefined) return;
  escalasEstado.filas[Number(input.dataset.i)][input.dataset.campo] = input.value;
  actualizarEscalasDerivados();
}

function alClickEscalas(e) {
  const btn = e.target.closest('[data-quitar]');
  if (!btn || btn.disabled) return;
  escalasEstado.filas.splice(Number(btn.dataset.quitar), 1);
  renderEscalasFilas();
  actualizarEscalasDerivados();
}

// Recalcula todo lo que depende de lo tipeado: "hasta" de cada fila, avisos y la prueba de cantidad.
function actualizarEscalasDerivados() {
  if (!escalasEstado) return;
  const unidad = escalasEstado.unidad;
  const filas = escalasEstado.filas.map((f, i) => ({ i, desde: enteroOVacio(f.desde), precio: enteroOVacio(f.precio) }));
  const desdes = filas.filter((f) => f.desde !== null).map((f) => f.desde);

  // "Hasta" de cada fila = (menor "desde" mayor al suyo) − 1; sin siguiente = en adelante.
  filas.forEach((f) => {
    const celda = document.querySelector(`#escalas-filas [data-hasta="${f.i}"]`);
    if (!celda) return;
    if (f.desde === null) { celda.textContent = '—'; return; }
    const mayores = desdes.filter((d) => d > f.desde);
    celda.textContent = mayores.length ? String(Math.min(...mayores) - 1) : 'en adelante';
  });

  // Filas completas, ordenadas (para avisos y prueba).
  const validas = filas
    .filter((f) => f.desde !== null && f.precio !== null && f.precio > 0)
    .sort((a, b) => a.desde - b.desde);

  const lineas = [];
  const avisos = [];
  for (let k = 0; k + 1 < validas.length; k++) {
    const a = validas[k];
    const b = validas[k + 1];
    if (b.desde === a.desde) continue;
    if (b.precio >= a.precio) {
      avisos.push(`El tramo desde ${b.desde} cuesta ${fmtMoneda(b.precio)}, igual o más que el anterior (${fmtMoneda(a.precio)}).`);
    }
    const tope = b.desde - 1;
    const totalTope = tope * a.precio;
    const totalSiguiente = b.desde * b.precio;
    if (totalSiguiente < totalTope) {
      lineas.push(`Con ${tope} ${unidad} se paga ${fmtMoneda(totalTope)} y con ${b.desde} se paga ${fmtMoneda(totalSiguiente)}.`);
    }
  }
  const notas = document.getElementById('escalas-notas');
  let html = '';
  if (avisos.length) html += `<div class="escalas-nota aviso">${avisos.map((t) => `<p>${escapeHtml(t)}</p>`).join('')}</div>`;
  if (lineas.length) {
    html += `<div class="escalas-nota"><p><strong>Ojo:</strong> como todo se cobra al precio del tramo, en el límite de un tramo pedir más sale más barato.</p>${lineas.map((t) => `<p>${escapeHtml(t)}</p>`).join('')}</div>`;
  }
  notas.innerHTML = html;

  // Prueba de cantidad
  const res = document.getElementById('escalas-prueba-res');
  const cant = enteroOVacio(document.getElementById('escalas-prueba').value);
  if (cant === null || cant < 1 || !validas.length) { res.textContent = ''; return; }
  let tramo = null;
  validas.forEach((f) => { if (f.desde <= cant) tramo = f; });
  res.textContent = tramo
    ? `${cant} × ${fmtMoneda(tramo.precio)} = ${fmtMoneda(cant * tramo.precio)} (tramo desde ${tramo.desde})`
    : 'Sin tramo para esa cantidad.';
}

async function guardarEscalasProducto(e) {
  e.preventDefault();
  const errorBox = document.getElementById('modal-escalas-error');
  const okBox = document.getElementById('modal-escalas-ok');
  const btn = document.getElementById('btn-escalas-guardar');
  errorBox.className = 'mensaje error oculto';
  okBox.className = 'mensaje ok oculto';

  ordenarFilasEscalas();
  renderEscalasFilas();
  actualizarEscalasDerivados();

  // Las filas totalmente vacías (tramo agregado y no completado) se ignoran.
  let escalas = escalasEstado.filas
    .map((f) => ({ desde: String(f.desde).trim(), precio: String(f.precio).trim() }))
    .filter((f) => f.desde !== '' || f.precio !== '');

  // Doble faz con un solo renglón "desde 1" = precio fijo por hoja (el servidor pide ≥ 2 tramos para una escala).
  const faz = escalasEstado.faz;
  const body = { faz, escalas };
  if (faz === 'doble' && escalas.length === 1 && escalas[0].desde === '1') {
    body.escalas = [];
    body.precio_doble = escalas[0].precio;
  }

  btn.disabled = true;
  try {
    const res = await api.put(`/api/productos/${escalasEstado.productoId}/escalas`, body);
    await cargarProductos();
    const avisos = (res && res.advertencias) || [];
    if (avisos.length) {
      escalasEstado.porFaz[faz].tiene = true;
      escalasEstado.tieneEscalas = true;
      document.getElementById('btn-escalas-quitar').classList.remove('oculto');
      okBox.innerHTML = `Guardado. Revisá: ${avisos.map((t) => escapeHtml(t)).join(' ')}`;
      okBox.className = 'mensaje ok';
    } else {
      cerrarModal('modal-escalas-fondo');
    }
  } catch (e2) {
    errorBox.textContent = e2.message;
    errorBox.className = 'mensaje error';
  } finally {
    btn.disabled = false;
  }
}

async function quitarEscalasProducto() {
  if (!escalasEstado) return;
  const p = productosCache.find((x) => x.id === escalasEstado.productoId);
  const nombre = p ? p.descripcion : 'este producto';
  const faz = escalasEstado.faz;
  const aviso = faz === 'doble'
    ? `¿Quitar los precios de doble faz de "${nombre}"? Vuelve a cobrarse por carilla, como antes (la doble faz sale 2 × el precio simple). No cambia los pedidos ya creados.`
    : `¿Quitar las escalas de "${nombre}"? Vuelve a cobrarse con un precio único (el del primer tramo, que después podés editar). No cambia los pedidos ya creados.`;
  if (!confirm(aviso)) return;
  const errorBox = document.getElementById('modal-escalas-error');
  errorBox.className = 'mensaje error oculto';
  try {
    await api.put(`/api/productos/${escalasEstado.productoId}/escalas`, faz === 'doble' ? { faz, escalas: [], precio_doble: null } : { faz, escalas: [] });
    cerrarModal('modal-escalas-fondo');
    await cargarProductos();
  } catch (e) {
    errorBox.textContent = e.message;
    errorBox.className = 'mensaje error';
  }
}

// =========================================================
// REGLAS DE PRODUCCIÓN
// =========================================================
async function cargarReglas() {
  const tbody = document.getElementById('tbody-reglas');
  tbody.innerHTML = '<tr><td colspan="7" class="cargando">Cargando…</td></tr>';
  try {
    const data = await api.get('/api/reglas-produccion');
    reglasCache = (data && data.reglas) || [];
    renderReglas();
  } catch (e) {
    tbody.innerHTML = `<tr><td colspan="7"><div class="mensaje error">Error: ${e.message}</div></td></tr>`;
  }
}

function renderReglas() {
  const tbody = document.getElementById('tbody-reglas');
  if (reglasCache.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" class="vacio">No hay reglas de producción cargadas.</td></tr>';
    return;
  }
  tbody.innerHTML = reglasCache
    .map(
      (r) => `
    <tr>
      <td>${escapeHtml(r.categoria_nombre)}</td>
      <td>${r.producto_id
        ? `${escapeHtml(r.producto_descripcion)} <span class="nota-inline">(${escapeHtml(r.producto_unidad || 'unid.')})</span>`
        : '<span class="nota-inline">Toda la categoría</span>'}</td>
      <td class="num">${r.carillas_desde}</td>
      <td class="num">${r.carillas_hasta ?? 'Sin techo'}</td>
      <td class="num">${r.horas_minimas}hs</td>
      <td><span class="badge ${r.activa ? 'badge-pagado' : 'badge-no-pagado'}">${r.activa ? 'Activa' : 'Inactiva'}</span></td>
      <td class="acciones-col">
        <button class="chico" data-editar-regla="${r.id}">Editar</button>
        <button class="chico peligro" data-borrar-regla="${r.id}">Borrar</button>
      </td>
    </tr>`
    )
    .join('');

  tbody.querySelectorAll('[data-editar-regla]').forEach((btn) =>
    btn.addEventListener('click', () => abrirModalRegla(Number(btn.dataset.editarRegla)))
  );
  tbody.querySelectorAll('[data-borrar-regla]').forEach((btn) =>
    btn.addEventListener('click', () => borrarRegla(Number(btn.dataset.borrarRegla)))
  );
}

// Productos que pueden tener regla dentro de una categoría: los de esa categoría + los
// transversales (acabados). Mismo criterio que valida el servidor.
function poblarSelectProductoDeRegla(categoriaId, valorSeleccionado) {
  const candidatos = productosCache
    .filter((p) => p.categoria_id === null || p.categoria_id === undefined || Number(p.categoria_id) === categoriaId)
    .sort((a, b) => a.descripcion.localeCompare(b.descripcion));
  document.getElementById('r-producto').innerHTML =
    '<option value="">— Toda la categoría —</option>' +
    candidatos
      .map((p) => `<option value="${p.id}">${escapeHtml(p.descripcion)} (${escapeHtml(p.unidad_medida || 'unid.')})</option>`)
      .join('');
  document.getElementById('r-producto').value = valorSeleccionado;
  actualizarAyudaMedidaRegla();
}

function actualizarAyudaMedidaRegla() {
  const id = document.getElementById('r-producto').value;
  const ayuda = document.getElementById('r-ayuda-medida');
  if (!id) {
    ayuda.textContent = 'Se mide sobre el total de carillas del pedido.';
    return;
  }
  const p = productosCache.find((x) => String(x.id) === id);
  ayuda.textContent =
    `Se mide sobre la cantidad total de "${p ? p.descripcion : 'este producto'}" en el pedido` +
    (p && p.unidad_medida ? ` (en ${p.unidad_medida}).` : '.') +
    ' Si otra regla del pedido pide más horas, rige esa.';
}

function abrirModalRegla(id) {
  if (categoriasCache.length === 0) {
    alert('Primero tenés que crear al menos una categoría.');
    return;
  }
  const regla = id ? reglasCache.find((r) => r.id === id) : null;
  document.getElementById('modal-regla-titulo').textContent = regla ? 'Editar regla' : 'Nueva regla';
  document.getElementById('modal-regla-error').className = 'mensaje error oculto';
  document.getElementById('r-id').value = regla ? regla.id : '';
  document.getElementById('r-categoria').value = regla ? regla.categoria_id : categoriasCache[0].id;
  poblarSelectProductoDeRegla(
    Number(document.getElementById('r-categoria').value),
    regla && regla.producto_id ? String(regla.producto_id) : ''
  );
  document.getElementById('r-desde').value = regla ? regla.carillas_desde : '0';
  document.getElementById('r-hasta').value = regla && regla.carillas_hasta !== null ? regla.carillas_hasta : '';
  document.getElementById('r-horas').value = regla ? regla.horas_minimas : '0';
  document.getElementById('r-activa').checked = regla ? !!regla.activa : true;
  document.getElementById('modal-regla-fondo').classList.remove('oculto');
}

async function guardarRegla(e) {
  e.preventDefault();
  const id = document.getElementById('r-id').value;
  const hastaRaw = document.getElementById('r-hasta').value;
  const body = {
    categoria_id: Number(document.getElementById('r-categoria').value),
    producto_id: document.getElementById('r-producto').value === '' ? '' : Number(document.getElementById('r-producto').value),
    carillas_desde: Number(document.getElementById('r-desde').value),
    carillas_hasta: hastaRaw === '' ? '' : Number(hastaRaw),
    horas_minimas: Number(document.getElementById('r-horas').value),
    activa: document.getElementById('r-activa').checked,
  };
  const errorBox = document.getElementById('modal-regla-error');
  errorBox.className = 'mensaje error oculto';
  try {
    if (id) await api.put(`/api/reglas-produccion/${id}`, body);
    else await api.post('/api/reglas-produccion', body);
    cerrarModal('modal-regla-fondo');
    await cargarReglas();
  } catch (e2) {
    errorBox.textContent = e2.message;
    errorBox.className = 'mensaje error';
  }
}

async function borrarRegla(id) {
  if (!confirm('¿Borrar esta regla de producción?')) return;
  try {
    await api.del(`/api/reglas-produccion/${id}`);
    await cargarReglas();
  } catch (e) {
    alert(`No se pudo borrar: ${e.message}`);
  }
}
