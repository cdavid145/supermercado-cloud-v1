// Portal de empleados: login con JWT (ms-auth) y vistas según el rol (RBAC).

const VISTAS = {
  resumen:    { titulo: "Resumen",               icono: "resumen",    roles: ["Admin", "Cajero", "Inventario"] },
  inventario: { titulo: "Inventario",            icono: "inventario", roles: ["Admin", "Cajero", "Inventario"] },
  pos:        { titulo: "Punto de venta",        icono: "caja",       roles: ["Admin", "Cajero"] },
  alertas:    { titulo: "Reporte de caducidad",  icono: "alerta",     roles: ["Admin", "Cajero", "Inventario"] },
  usuarios:   { titulo: "Usuarios",              icono: "usuarios",   roles: ["Admin"] }
};

let filasInventario = [];
let carrito = [];
let vistaActual = "resumen";

const token = () => localStorage.getItem("sm_token");
const usuario = () => {
  try { return JSON.parse(localStorage.getItem("sm_user")); } catch (e) { return null; }
};
const puede = vista => !!usuario() && VISTAS[vista].roles.includes(usuario().rol);
const editaInventario = () => ["Admin", "Inventario"].includes(usuario()?.rol);

function msg(id, texto, ok = true) {
  const el = $(id);
  el.className = "msg " + (texto ? (ok ? "msg-ok" : "msg-error") : "");
  el.textContent = texto;
}

async function api(url, opciones = {}) {
  // Si se manda un archivo (FormData) el navegador pone solo el Content-Type correcto
  const esArchivo = opciones.body instanceof FormData;
  opciones.headers = { ...(esArchivo ? {} : { "Content-Type": "application/json" }), ...(opciones.headers || {}) };
  if (token()) opciones.headers.Authorization = `Bearer ${token()}`;
  const r = await pedirJSON(url, opciones).catch(() => ({ ok: false, status: 0, data: { error: "No hay conexión con el servidor" } }));
  if (r.status === 401 && token()) {
    cerrarSesion("Tu sesión expiró. Vuelve a iniciar sesión.");
  }
  return r;
}

/* ---------- Sesión ---------- */
$("form-login").addEventListener("submit", async e => {
  e.preventDefault();
  $("btn-login").disabled = true;
  msg("login-msg", "");
  const r = await api("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ correo: $("login-correo").value.trim(), password: $("login-pass").value })
  });
  $("btn-login").disabled = false;
  if (r.ok) {
    localStorage.setItem("sm_token", r.data.token);
    localStorage.setItem("sm_user", JSON.stringify(r.data.usuario));
    $("login-pass").value = "";
    entrar();
  } else {
    msg("login-msg", r.data?.error || "Correo o contraseña incorrectos", false);
  }
});

function cerrarSesion(texto = "") {
  localStorage.removeItem("sm_token");
  localStorage.removeItem("sm_user");
  carrito = [];
  $("panel").hidden = true;
  $("pantalla-login").hidden = false;
  msg("login-msg", texto, false);
}

document.querySelectorAll("[data-icono]").forEach(el => (el.innerHTML = ICONOS[el.dataset.icono] || ""));
$("foto-login").src = FOTOS.pasillo;
$("btn-salir").innerHTML = ICONOS.salir;
$("btn-salir").addEventListener("click", () => cerrarSesion());
$("btn-menu").innerHTML = ICONOS.menu;
function menuMovil(abrir) {
  $("lateral").classList.toggle("abierto", abrir);
  $("panel").classList.toggle("menu-abierto", abrir);
}
$("btn-menu").addEventListener("click", () => menuMovil(!$("lateral").classList.contains("abierto")));
$("panel").addEventListener("click", e => {
  if ($("lateral").classList.contains("abierto") && !e.target.closest("#lateral") && !e.target.closest("#btn-menu")) menuMovil(false);
});

function entrar() {
  const u = usuario();
  if (!u || !token()) return cerrarSesion();

  $("pantalla-login").hidden = true;
  $("panel").hidden = false;
  $("sesion-nombre").textContent = u.nombre;
  $("sesion-rol").textContent = u.rol;
  $("sesion-iniciales").textContent = u.nombre.split(" ").filter(Boolean).slice(0, 2).map(x => x[0].toUpperCase()).join("");
  const fecha = new Date().toLocaleDateString("es-CO", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  $("fecha-hoy").textContent = fecha.charAt(0).toUpperCase() + fecha.slice(1);

  $("menu").innerHTML = Object.entries(VISTAS)
    .filter(([clave]) => puede(clave))
    .map(([clave, v]) => `<button type="button" class="menu-item" data-vista="${clave}">${ICONOS[v.icono]}<span>${v.titulo}</span></button>`)
    .join("");

  document.querySelectorAll(".solo-inventario").forEach(el => (el.hidden = !editaInventario()));

  cargarInventario();
  if (puede("pos")) cargarVentas();
  mostrarVista("resumen");
}

$("menu").addEventListener("click", e => {
  const b = e.target.closest("[data-vista]");
  if (b) mostrarVista(b.dataset.vista);
});

document.addEventListener("click", e => {
  const ir = e.target.closest("[data-ir]");
  if (ir) mostrarVista(ir.dataset.ir);
});

function mostrarVista(vista) {
  if (!puede(vista)) vista = "resumen";
  vistaActual = vista;
  Object.keys(VISTAS).forEach(k => ($(`vista-${k}`).hidden = k !== vista));
  document.querySelectorAll(".menu-item").forEach(b => b.classList.toggle("activo", b.dataset.vista === vista));
  $("titulo-vista").textContent = VISTAS[vista].titulo;
  menuMovil(false);
  if (vista === "pos") revisarPedidoTienda();
}

/* ---------- Inventario ---------- */
function estadoLote(f) {
  if (!f.lote_id) return { clase: "neutro", texto: "Sin lote", orden: 4 };
  const d = Number(f.dias_restantes);
  if (d < 0) return { clase: "vencido", texto: "Vencido", orden: 0 };
  if (d <= 7) return { clase: "critico", texto: d === 0 ? "Vence hoy" : `${d} ${d === 1 ? "día" : "días"}`, orden: 1 };
  if (d <= 15) return { clase: "medio", texto: `${d} días`, orden: 2 };
  return { clase: "ok", texto: `${d} días`, orden: 3 };
}

async function cargarInventario() {
  const r = await api("/api/catalogo/inventario");
  if (!r.ok || !Array.isArray(r.data)) {
    $("tabla-inventario").innerHTML = `<tr><td colspan="9" class="vacio">No se pudo cargar el inventario.</td></tr>`;
    return;
  }
  filasInventario = r.data;
  pintarResumen();
  pintarInventario();
  llenarSelects();
}

function pintarResumen() {
  const productos = agruparProductos(filasInventario);
  const conLote = filasInventario.filter(f => f.lote_id);
  const unidades = conLote.reduce((a, f) => a + Number(f.cantidad_disponible || 0), 0);
  const enRiesgo = conLote.filter(f => Number(f.dias_restantes) >= 0 && Number(f.dias_restantes) <= 15);
  const vencidos = conLote.filter(f => Number(f.dias_restantes) < 0);
  // Stock que sí se puede vender (sin lotes vencidos) y mínimo de cada producto
  const vigente = stockVigente();
  const minimo = new Map(filasInventario.map(f => [f.producto_id, Number(f.stock_minimo ?? 5)]));
  const conStock = productos.map(p => ({ ...p, vigente: vigente.get(p.producto_id) || 0, minimo: minimo.get(p.producto_id) ?? 5 }));
  const agotadosLista = conStock.filter(p => p.vigente === 0);
  const surtirLista = conStock.filter(p => p.vigente > 0 && p.vigente <= p.minimo).sort((a, b) => a.vigente - b.vigente);
  const agotados = agotadosLista.length;

  const kpi = (icono, titulo, valor, clase = "") =>
    `<div class="kpi ${clase}"><span class="kpi-icono">${ICONOS[icono]}</span><div><span>${titulo}</span><strong>${valor}</strong></div></div>`;
  $("kpis").innerHTML =
    kpi("lista", "Productos en catálogo", productos.length) +
    kpi("inventario", "Unidades en bodega", unidades.toLocaleString("es-CO")) +
    kpi("reloj", "Por vencer (≤ 15 días)", enRiesgo.length, enRiesgo.length ? "kpi-alerta" : "") +
    kpi("alerta", "Lotes vencidos", vencidos.length, vencidos.length ? "kpi-peligro" : "") +
    kpi("caja", "Por surtir (stock bajo)", surtirLista.length, surtirLista.length ? "kpi-alerta" : "") +
    kpi("caja", "Productos agotados", agotados, agotados ? "kpi-peligro" : "");

  // Aviso al entrar: productos que hay que pedir
  const partes = [];
  if (surtirLista.length) {
    partes.push(`<strong>${surtirLista.length} ${surtirLista.length === 1 ? "producto" : "productos"} por surtir:</strong> ` +
      surtirLista.map(p => `${esc(p.nombre)} (${p.vigente})`).join(", "));
  }
  if (agotados) {
    partes.push(`<strong>${agotados} ${agotados === 1 ? "agotado" : "agotados"}:</strong> ` +
      agotadosLista.map(p => esc(p.nombre) + (p.stock_total ? " (solo lotes vencidos)" : "")).join(", "));
  }
  $("aviso-surtir").hidden = !partes.length;
  $("aviso-surtir").innerHTML = partes.length
    ? `<span class="aviso-surtir-icono">${ICONOS.alerta}</span><div>${partes.join("<br>")}</div>`
    : "";

  const filasSurtir = [...agotadosLista, ...surtirLista];
  $("tabla-por-surtir").innerHTML = filasSurtir.length
    ? filasSurtir.map(p => {
        const estado = p.vigente === 0
          ? `<span class="estado vencido">${p.stock_total ? "Solo vencidos" : "Agotado"}</span>`
          : `<span class="estado medio">Pedir más</span>`;
        return `<tr><td>${esc(p.nombre)}</td><td class="mono">${esc(p.sku)}</td><td class="num">${p.vigente}</td><td class="num">${p.minimo}</td><td>${estado}</td></tr>`;
      }).join("")
    : `<tr><td colspan="5" class="vacio">Todos los productos tienen stock suficiente.</td></tr>`;

  const proximos = conLote
    .filter(f => Number(f.dias_restantes) <= 15)
    .sort((a, b) => Number(a.dias_restantes) - Number(b.dias_restantes))
    .slice(0, 8);

  $("tabla-por-vencer").innerHTML = proximos.length
    ? proximos.map(f => {
        const e = estadoLote(f);
        return `<tr><td>${esc(f.nombre)}</td><td>${esc(f.codigo_lote)}</td><td class="num">${f.cantidad_disponible}</td><td class="nowrap">${esc(f.fecha_vencimiento)}</td><td><span class="estado ${e.clase}">${e.texto}</span></td></tr>`;
      }).join("")
    : `<tr><td colspan="5" class="vacio">No hay lotes por vencer en los próximos 15 días.</td></tr>`;
}

function pintarInventario() {
  const q = $("inv-buscar").value.toLowerCase().trim();
  const filtro = $("inv-estado").value;
  const filas = filasInventario
    .filter(f => !q || f.nombre.toLowerCase().includes(q) || f.sku.toLowerCase().includes(q))
    .filter(f => {
      const d = Number(f.dias_restantes);
      if (filtro === "riesgo") return f.lote_id && d >= 0 && d <= 15;
      if (filtro === "vencidos") return f.lote_id && d < 0;
      if (filtro === "sinlote") return !f.lote_id;
      return true;
    })
    .sort((a, b) => estadoLote(a).orden - estadoLote(b).orden || Number(a.dias_restantes) - Number(b.dias_restantes));

  $("tabla-inventario").innerHTML = filas.length
    ? filas.map(f => {
        const e = estadoLote(f);
        const foto = { imagen: resolverUrlImagen(f), nombre: f.nombre, categoria: f.categoria };
        const botonFoto = editaInventario()
          ? `<button class="btn-foto" type="button" data-foto="${f.producto_id}">Cambiar foto</button>`
          : "";
        return `<tr>
          <td class="celda-foto">${imagenProducto(foto, "thumb")}${botonFoto}</td>
          <td class="mono">${esc(f.sku)}</td>
          <td>${esc(f.nombre)}</td>
          <td>${esc(f.categoria)}</td>
          <td class="num">${pesos(f.precio_unitario)}</td>
          <td>${esc(f.codigo_lote || "—")}</td>
          <td class="num">${f.lote_id ? f.cantidad_disponible : 0}</td>
          <td class="nowrap">${esc(f.fecha_vencimiento || "—")}</td>
          <td><span class="estado ${e.clase}">${e.texto}</span></td>
        </tr>`;
      }).join("")
    : `<tr><td colspan="9" class="vacio">No hay registros con ese filtro.</td></tr>`;
}

$("inv-buscar").addEventListener("input", pintarInventario);
$("inv-estado").addEventListener("change", pintarInventario);

// Stock que sí se puede vender: solo lotes que no han vencido
function stockVigente() {
  const mapa = new Map();
  filasInventario.forEach(f => {
    if (f.lote_id && Number(f.dias_restantes) >= 0) {
      mapa.set(f.producto_id, (mapa.get(f.producto_id) || 0) + Number(f.cantidad_disponible || 0));
    }
  });
  return mapa;
}

function llenarSelects() {
  const productos = agruparProductos(filasInventario).sort((a, b) => a.nombre.localeCompare(b.nombre));
  const vigente = stockVigente();
  $("lote-prod").innerHTML = productos.map(p => `<option value="${p.producto_id}">${esc(p.nombre)} (${esc(p.sku)})</option>`).join("");
  $("pos-prod").innerHTML = productos
    .map(p => {
      const disp = vigente.get(p.producto_id) || 0;
      const estado = disp ? ` · ${disp} disp.` : (p.stock_total ? " · solo lotes vencidos" : " · agotado");
      return `<option value="${p.producto_id}" ${disp ? "" : "disabled"}>${esc(p.nombre)} · ${pesos(p.precio_unitario)}${estado}</option>`;
    })
    .join("");
  $("lista-categorias").innerHTML = [...new Set(productos.map(p => p.categoria))].map(c => `<option value="${esc(c)}">`).join("");
}

document.addEventListener("click", e => {
  const abrir = e.target.closest("[data-abrir]");
  const cerrar = e.target.closest("[data-cerrar]");
  if (abrir) {
    document.querySelectorAll(".form-panel").forEach(f => (f.hidden = f.id !== abrir.dataset.abrir));
    msg("inv-msg", "");
  }
  if (cerrar) $(cerrar.dataset.cerrar).hidden = true;
});

/* ---------- Fotos de productos (Azure Blob Storage) ---------- */
async function subirFoto(productoId, archivo) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(archivo.type)) {
    return { ok: false, data: { error: "Solo se aceptan imágenes JPG, PNG o WEBP." } };
  }
  if (archivo.size > 5 * 1024 * 1024) {
    return { ok: false, data: { error: "La imagen pesa más de 5 MB." } };
  }
  const datos = new FormData();
  datos.append("imagen", archivo);
  return api(`/api/catalogo/productos/${productoId}/imagen`, { method: "POST", body: datos });
}

let fotoProductoId = null;
document.addEventListener("click", e => {
  const b = e.target.closest("[data-foto]");
  if (!b) return;
  fotoProductoId = Number(b.dataset.foto);
  $("input-foto").value = "";
  $("input-foto").click();
});

$("input-foto").addEventListener("change", async () => {
  const archivo = $("input-foto").files[0];
  if (!archivo || !fotoProductoId) return;
  msg("inv-msg", "Subiendo foto a Azure Blob Storage...");
  const r = await subirFoto(fotoProductoId, archivo);
  if (r.ok) {
    msg("inv-msg", `Foto guardada en Blob Storage como ${r.data.url_imagen}.`);
    cargarInventario();
  } else {
    msg("inv-msg", r.data?.error || "No se pudo subir la foto", false);
  }
});

$("form-producto").addEventListener("submit", async e => {
  e.preventDefault();
  const r = await api("/api/catalogo/productos", {
    method: "POST",
    body: JSON.stringify({
      sku: $("prod-sku").value.trim(),
      nombre: $("prod-nombre").value.trim(),
      categoria: $("prod-cat").value.trim(),
      precio_unitario: parseFloat($("prod-precio").value)
    })
  });
  if (r.ok) {
    let texto = `Producto creado (ID ${r.data.producto_id}). Ahora puedes ingresarle un lote.`;
    const archivo = $("prod-img").files[0];
    if (archivo) {
      const f = await subirFoto(r.data.producto_id, archivo);
      texto += f.ok ? " La foto quedó en Blob Storage." : ` La foto no se subió: ${f.data?.error || "error"}.`;
    }
    msg("inv-msg", texto);
    e.target.reset();
    e.target.hidden = true;
    cargarInventario();
  } else {
    msg("inv-msg", r.data?.error || "No se pudo crear el producto", false);
  }
});

$("form-lote").addEventListener("submit", async e => {
  e.preventDefault();
  const r = await api("/api/catalogo/lotes", {
    method: "POST",
    body: JSON.stringify({
      producto_id: parseInt($("lote-prod").value),
      codigo_lote: $("lote-codigo").value.trim(),
      cantidad_disponible: parseInt($("lote-cant").value),
      fecha_vencimiento: $("lote-venc").value
    })
  });
  if (r.ok) {
    msg("inv-msg", `Lote registrado (ID ${r.data.lote_id}).`);
    e.target.reset();
    e.target.hidden = true;
    cargarInventario();
  } else {
    msg("inv-msg", r.data?.error || "No se pudo registrar el lote", false);
  }
});

/* ---------- Punto de venta ---------- */
function productoPorId(id) {
  const p = agruparProductos(filasInventario).find(x => x.producto_id === id);
  return p ? { ...p, stock_total: stockVigente().get(id) || 0 } : null;
}

function agregarAlCarrito(id, cantidad, nombre, precio) {
  const existente = carrito.find(i => i.producto_id === id);
  if (existente) existente.cantidad += cantidad;
  else carrito.push({ producto_id: id, nombre, precio_unitario: precio, cantidad });
  pintarCarrito();
}

$("form-pos").addEventListener("submit", e => {
  e.preventDefault();
  const id = parseInt($("pos-prod").value);
  const cant = parseInt($("pos-cant").value);
  const p = productoPorId(id);
  if (!p || !cant || cant < 1) return;
  const yaEnCarrito = carrito.find(i => i.producto_id === id)?.cantidad || 0;
  if (yaEnCarrito + cant > p.stock_total) {
    msg("pos-msg", p.stock_total
      ? `Solo hay ${p.stock_total} unidades vigentes de ${p.nombre}.`
      : `${p.nombre} no tiene lotes vigentes para vender.`, false);
    return;
  }
  msg("pos-msg", "");
  agregarAlCarrito(id, cant, p.nombre, p.precio_unitario);
  $("pos-cant").value = 1;
});

function pintarCarrito() {
  const total = carrito.reduce((a, i) => a + i.cantidad * i.precio_unitario, 0);
  $("pos-total").textContent = pesos(total);
  $("btn-cobrar").disabled = !carrito.length;
  $("tabla-carrito").innerHTML = carrito.length
    ? carrito.map(i => `<tr>
        <td>${esc(i.nombre)}</td>
        <td class="num">${i.cantidad}</td>
        <td class="num">${pesos(i.precio_unitario)}</td>
        <td class="num">${pesos(i.cantidad * i.precio_unitario)}</td>
        <td class="num"><button class="btn-quitar" type="button" data-quitar="${i.producto_id}">Quitar</button></td>
      </tr>`).join("")
    : `<tr><td colspan="5" class="vacio">Agrega productos para iniciar la venta.</td></tr>`;
}

$("tabla-carrito").addEventListener("click", e => {
  const b = e.target.closest("[data-quitar]");
  if (!b) return;
  carrito = carrito.filter(i => i.producto_id !== Number(b.dataset.quitar));
  pintarCarrito();
});

$("btn-cancelar-venta").addEventListener("click", () => {
  carrito = [];
  pintarCarrito();
  msg("pos-msg", "");
  $("detalle-fefo").hidden = true;
});

$("btn-cobrar").addEventListener("click", async () => {
  if (!carrito.length) return;
  $("btn-cobrar").disabled = true;
  const r = await api("/api/pos/ventas", {
    method: "POST",
    body: JSON.stringify({ items: carrito.map(i => ({ producto_id: i.producto_id, cantidad: i.cantidad })) })
  });
  if (r.ok) {
    msg("pos-msg", `Venta #${r.data.venta_id} registrada por ${pesos(r.data.total)}.`);
    const detalles = r.data.detalles || [];
    $("detalle-fefo").innerHTML = detalles.length
      ? `<h3>Lotes descontados (primero los que vencen antes)</h3>` +
        detalles.map(d => `<div class="fila"><span>${esc(d.producto)} · lote ${esc(d.lote)}</span><span>${d.cantidad} ${d.cantidad === 1 ? "unidad" : "unidades"} · ${pesos(d.subtotal)}</span></div>`).join("")
      : "";
    $("detalle-fefo").hidden = !detalles.length;
    carrito = [];
    pintarCarrito();
    cargarInventario();
    cargarVentas();
  } else {
    msg("pos-msg", r.data?.error || "No se pudo registrar la venta", false);
    $("btn-cobrar").disabled = false;
  }
});

// "2026-12-14 13:29:47" -> "14 dic" y debajo "1:29 p. m."
function fechaCorta(texto) {
  const d = new Date(String(texto).replace(" ", "T"));
  if (isNaN(d)) return esc(texto);
  return d.toLocaleDateString("es-CO", { day: "numeric", month: "short" }).replace(".", "") +
    `<br><span class="texto-suave">${d.toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit" })}</span>`;
}

async function cargarVentas() {
  const r = await api("/api/pos/ventas");
  if (!r.ok || !Array.isArray(r.data)) {
    $("tabla-ventas").innerHTML = `<tr><td colspan="4" class="vacio">No se pudieron cargar las ventas.</td></tr>`;
    return;
  }
  $("tabla-ventas").innerHTML = r.data.length
    ? r.data.map(v => `<tr><td>#${v.venta_id}</td><td>${esc(v.cajero)}</td><td class="nowrap">${fechaCorta(v.fecha_venta)}</td><td class="num">${pesos(v.total)}</td></tr>`).join("")
    : `<tr><td colspan="4" class="vacio">Todavía no hay ventas registradas.</td></tr>`;
}

$("btn-recargar-ventas").addEventListener("click", cargarVentas);

// Pedido armado por un cliente en la tienda en línea (mismo navegador / terminal de caja)
function revisarPedidoTienda() {
  let pedido = null;
  try { pedido = JSON.parse(localStorage.getItem(CLAVE_PEDIDO)); } catch (e) { pedido = null; }
  const aviso = $("aviso-pedido");
  if (!pedido || !pedido.items?.length) {
    aviso.hidden = true;
    return;
  }
  const unidades = pedido.items.reduce((a, i) => a + i.cantidad, 0);
  aviso.innerHTML = `
    <span>Hay un pedido de la tienda en línea pendiente por cobrar: <strong>${esc(pedido.codigo)}</strong> · ${unidades} unidades · ${pesos(pedido.total)}</span>
    <span class="aviso-acciones">
      <button class="btn btn-texto" type="button" id="btn-descartar-pedido">Descartar</button>
      <button class="btn btn-secundario" type="button" id="btn-cargar-pedido">Cargar en la venta</button>
    </span>`;
  aviso.hidden = false;
  $("btn-cargar-pedido").onclick = () => {
    const vigente = stockVigente();
    const omitidos = [];
    pedido.items.forEach(i => {
      const disp = vigente.get(i.producto_id) || 0;
      const cant = Math.min(i.cantidad, disp);
      if (cant > 0) agregarAlCarrito(i.producto_id, cant, i.nombre, i.precio_unitario);
      if (cant < i.cantidad) omitidos.push(i.nombre);
    });
    localStorage.removeItem(CLAVE_PEDIDO);
    aviso.hidden = true;
    msg("pos-msg", omitidos.length
      ? `Pedido ${pedido.codigo} cargado. Sin stock vigente suficiente: ${omitidos.join(", ")}.`
      : `Pedido ${pedido.codigo} cargado. Revisa y cobra.`, !omitidos.length);
  };
  $("btn-descartar-pedido").onclick = () => {
    localStorage.removeItem(CLAVE_PEDIDO);
    aviso.hidden = true;
  };
}

/* ---------- Reporte serverless ---------- */
$("btn-reporte").addEventListener("click", async () => {
  const cont = $("reporte-contenido");
  cont.innerHTML = `<p class="texto-suave">Consultando Blob Storage...</p>`;
  const r = await api("/api/catalogo/alertas-serverless");
  if (!r.ok) {
    cont.innerHTML = `<p class="texto-suave">${esc(r.data?.mensaje || r.data?.error || "No hay reportes disponibles todavía.")}</p>`;
    return;
  }
  const data = r.data || {};
  // Busca dentro del JSON la primera lista de objetos para mostrarla como tabla
  const lista = Object.values(data).find(v => Array.isArray(v) && v.length && typeof v[0] === "object");
  let html = "";
  const datosSimples = Object.entries(data).filter(([, v]) => typeof v !== "object");
  if (datosSimples.length) {
    html += `<dl class="datos">${datosSimples.map(([k, v]) => `<div><dt>${esc(k.replace(/_/g, " "))}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>`;
  }
  if (lista) {
    const cols = Object.keys(lista[0]);
    html += `<div class="tabla-wrap"><table><thead><tr>${cols.map(c => `<th>${esc(c.replace(/_/g, " "))}</th>`).join("")}</tr></thead>
      <tbody>${lista.map(f => `<tr>${cols.map(c => `<td>${esc(typeof f[c] === "object" ? JSON.stringify(f[c]) : f[c])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  }
  html += `<details><summary>Ver JSON original</summary><pre>${esc(JSON.stringify(data, null, 2))}</pre></details>`;
  cont.innerHTML = html;
});

/* ---------- Usuarios ---------- */
$("form-usuario").addEventListener("submit", async e => {
  e.preventDefault();
  const r = await api("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({
      nombre: $("reg-nombre").value.trim(),
      correo: $("reg-correo").value.trim(),
      password: $("reg-pass").value,
      rol: $("reg-rol").value
    })
  });
  if (r.ok) {
    msg("reg-msg", `Cuenta creada para ${r.data.correo} con rol ${r.data.rol}.`);
    e.target.reset();
  } else {
    msg("reg-msg", r.data?.error || "No se pudo crear la cuenta", false);
  }
});

/* ---------- Inicio ---------- */
pintarCarrito();
if (token() && usuario()) entrar();
