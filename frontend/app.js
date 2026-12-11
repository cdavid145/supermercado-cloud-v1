let carrito = [];
let carritoCliente = [];
let productosCache = [];
let catalogoAgrupado = [];
let categoriaActiva = "Todos";
const BLOB_SAS_TOKEN = "sp=r&st=2026-12-11T18:01:59Z&se=2027-01-08T02:16:59Z&spr=https&sv=2026-02-06&sr=c&sig=2%2BvPQEZITh8IQiZyeLJLRY7LT%2FvD8HyZK2%2FK7a524%2FQ%3D";


function getToken() {
  return localStorage.getItem("sm_token");
}

function getUser() {
  const raw = localStorage.getItem("sm_user");
  return raw ? JSON.parse(raw) : null;
}

function resolverUrlImagen(url) {
  if (!url) return "";
  if (url.includes("?")) return url;
  const tokenLimpio = BLOB_SAS_TOKEN.replace(/^\?/, "");
  return `${url}?${tokenLimpio}`;
}

function showMsg(elId, text, ok = true) {
  const el = document.getElementById(elId);
  if (!el) return;
  el.className = ok ? "msg msg-ok" : "msg msg-err";
  el.textContent = text;
}

function cambiarVista(vista) {
  const vCliente = document.getElementById("vista-cliente");
  const vAdmin = document.getElementById("vista-admin");
  const tabCliente = document.getElementById("tab-cliente");
  const tabAdmin = document.getElementById("tab-admin");

  if (vista === "cliente") {
    vCliente.classList.remove("hidden");
    vAdmin.classList.add("hidden");
    tabCliente.classList.add("active");
    tabAdmin.classList.remove("active");
  } else {
    vCliente.classList.add("hidden");
    vAdmin.classList.remove("hidden");
    tabCliente.classList.remove("active");
    tabAdmin.classList.add("active");
  }
}

function actualizarVistaSesion() {
  const user = getUser();
  const authSec = document.getElementById("auth-section");
  const userBar = document.getElementById("user-bar");
  const invForms = document.getElementById("admin-inventario-forms");
  const posSec = document.getElementById("pos-section");

  if (user && getToken()) {
    authSec.classList.add("hidden");
    userBar.classList.remove("hidden");
    document.getElementById("user-info").textContent = `Usuario activo: ${user.nombre} (${user.rol})`;

    if (user.rol === "Admin" || user.rol === "Inventario") {
      invForms.classList.remove("hidden");
    } else {
      invForms.classList.add("hidden");
    }

    if (user.rol === "Admin" || user.rol === "Cajero") {
      posSec.classList.remove("hidden");
      cargarVentas();
    } else {
      posSec.classList.add("hidden");
    }
  } else {
    authSec.classList.remove("hidden");
    userBar.classList.add("hidden");
    invForms.classList.add("hidden");
    posSec.classList.add("hidden");
  }
}

/* ==================== CATÁLOGO Y CANASTA CLIENTE ==================== */
function construirCatalogoCliente(rows) {
  const agrupado = new Map();

  rows.forEach(r => {
    const stockLote = r.cantidad_disponible !== null ? Number(r.cantidad_disponible) : 0;
    if (!agrupado.has(r.producto_id)) {
      agrupado.set(r.producto_id, {
        producto_id: r.producto_id,
        sku: r.sku,
        nombre: r.nombre,
        categoria: r.categoria || "General",
        precio_unitario: Number(r.precio_unitario),
        url_imagen: r.url_imagen || "",
        stock_total: stockLote
      });
    } else {
      agrupado.get(r.producto_id).stock_total += stockLote;
    }
  });

  catalogoAgrupado = Array.from(agrupado.values());
  renderCategoriasCliente();
  filtrarCatalogoCliente();
}

function renderCategoriasCliente() {
  const bar = document.getElementById("cliente-categorias");
  const categorias = ["Todos", ...new Set(catalogoAgrupado.map(p => p.categoria))];

  bar.innerHTML = categorias
    .map(
      cat => `
      <button
        class="cat-chip ${cat === categoriaActiva ? "active" : ""}"
        onclick="seleccionarCategoria('${cat.replace(/'/g, "\\'")}')"
      >
        ${cat}
      </button>
    `
    )
    .join("");
}

function seleccionarCategoria(cat) {
  categoriaActiva = cat;
  renderCategoriasCliente();
  filtrarCatalogoCliente();
}

function filtrarCatalogoCliente() {
  const q = (document.getElementById("cliente-busqueda")?.value || "").toLowerCase().trim();
  const grid = document.getElementById("cliente-grid");

  const filtrados = catalogoAgrupado.filter(p => {
    const matchCat = categoriaActiva === "Todos" || p.categoria === categoriaActiva;
    const matchText =
      p.nombre.toLowerCase().includes(q) ||
      p.sku.toLowerCase().includes(q) ||
      p.categoria.toLowerCase().includes(q);
    return matchCat && matchText;
  });

  if (!filtrados.length) {
    grid.innerHTML = `<div class="card full-span"><p class="muted">No se encontraron productos con ese criterio.</p></div>`;
    return;
  }

  grid.innerHTML = filtrados
    .map(p => {
      const disponible = p.stock_total > 0;
      const inicial = p.nombre.charAt(0).toUpperCase();
      const imgFinal = resolverUrlImagen(p.url_imagen);
      const mediaHtml = imgFinal
        ? `<img src="${imgFinal}" alt="${p.nombre}" onerror="this.outerHTML='<div class=\\'product-placeholder\\'>${inicial}</div>'" />`
        : `<div class="product-placeholder">${inicial}</div>`;



      return `
        <article class="product-card">
          <div class="product-img-wrap">${mediaHtml}</div>
          <div class="product-body">
            <div class="product-meta">
              <span class="tag-cat">${p.categoria}</span>
              <span class="muted">${p.sku}</span>
            </div>
            <h4 class="product-title">${p.nombre}</h4>
            <div class="product-price">$${p.precio_unitario.toLocaleString("es-CO")}</div>
            <div class="stock-badge ${disponible ? "" : "out"}">
              ${disponible ? `Disponible (${p.stock_total} uds)` : "Agotado temporalmente"}
            </div>
            <button
              class="btn btn-primary btn-block"
              ${disponible ? "" : "disabled"}
              onclick="agregarAlCarritoCliente(${p.producto_id})"
            >
              ${disponible ? "+ Agregar a mi canasta" : "Sin existencias"}
            </button>
          </div>
        </article>
      `;
    })
    .join("");
}

function agregarAlCarritoCliente(productoId) {
  const prod = catalogoAgrupado.find(p => p.producto_id === productoId);
  if (!prod || prod.stock_total <= 0) return;

  const existente = carritoCliente.find(item => item.producto_id === productoId);
  if (existente) {
    if (existente.cantidad < prod.stock_total) {
      existente.cantidad += 1;
    }
  } else {
    carritoCliente.push({
      producto_id: prod.producto_id,
      sku: prod.sku,
      nombre: prod.nombre,
      precio_unitario: prod.precio_unitario,
      cantidad: 1
    });
  }
  renderCarritoCliente();
}

function cambiarCantidadCliente(productoId, delta) {
  const idx = carritoCliente.findIndex(i => i.producto_id === productoId);
  if (idx === -1) return;

  const prod = catalogoAgrupado.find(p => p.producto_id === productoId);
  const nuevaCant = carritoCliente[idx].cantidad + delta;

  if (nuevaCant <= 0) {
    carritoCliente.splice(idx, 1);
  } else if (!prod || nuevaCant <= prod.stock_total) {
    carritoCliente[idx].cantidad = nuevaCant;
  }
  renderCarritoCliente();
}

function vaciarCarritoCliente() {
  carritoCliente = [];
  renderCarritoCliente();
  showMsg("cliente-msg", "", true);
}

function renderCarritoCliente() {
  const cont = document.getElementById("cliente-carrito-items");
  const totalEl = document.getElementById("cliente-carrito-total");
  const countEl = document.getElementById("cliente-cart-count");

  const totalUnidades = carritoCliente.reduce((acc, i) => acc + i.cantidad, 0);
  const totalPrecio = carritoCliente.reduce((acc, i) => acc + i.precio_unitario * i.cantidad, 0);

  countEl.textContent = `${totalUnidades} uds`;
  totalEl.textContent = `$${totalPrecio.toLocaleString("es-CO")}`;

  if (!carritoCliente.length) {
    cont.innerHTML = `<p class="muted">Aún no has agregado productos.</p>`;
    return;
  }

  cont.innerHTML = carritoCliente
    .map(
      i => `
      <div class="cart-item-row">
        <div>
          <strong>${i.nombre}</strong><br />
          <span class="muted">$${i.precio_unitario.toLocaleString("es-CO")} c/u</span>
        </div>
        <div class="qty-controls">
          <button class="qty-btn" onclick="cambiarCantidadCliente(${i.producto_id}, -1)">-</button>
          <span>${i.cantidad}</span>
          <button class="qty-btn" onclick="cambiarCantidadCliente(${i.producto_id}, 1)">+</button>
        </div>
      </div>
    `
    )
    .join("");
}

async function finalizarPedidoCliente() {
  if (!carritoCliente.length) {
    showMsg("cliente-msg", "Agrega al menos un producto a tu canasta.", false);
    return;
  }

  const user = getUser();
  if (user && getToken() && (user.rol === "Admin" || user.rol === "Cajero")) {
    const res = await fetch("/api/pos/ventas", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${getToken()}`
      },
      body: JSON.stringify({
        items: carritoCliente.map(c => ({ producto_id: c.producto_id, cantidad: c.cantidad }))
      })
    });
    const data = await res.json();
    if (res.ok) {
      showMsg("cliente-msg", `Compra #${data.venta_id} confirmada por $${Number(data.total).toLocaleString("es-CO")}.`, true);
      carritoCliente = [];
      renderCarritoCliente();
      cargarInventario();
      cargarVentas();
    } else {
      showMsg("cliente-msg", data.error || "No se pudo procesar el pedido.", false);
    }
    return;
  }

  // Si es un visitante sin sesión de cajero, transfiere la canasta al módulo POS para cobro en caja
  carrito = carritoCliente.map(i => ({
    producto_id: i.producto_id,
    label: `${i.sku} - ${i.nombre} ($${i.precio_unitario})`,
    cantidad: i.cantidad
  }));
  renderCarrito();
  showMsg(
    "cliente-msg",
    "Pedido listo. Inicia sesión como Cajero o Admin en 'Portal Empleados / Admin' para facturarlo en caja.",
    true
  );
}

/* ==================== AUTENTICACIÓN, INVENTARIO Y POS ==================== */
async function registrarUsuario() {
  const body = {
    nombre: document.getElementById("reg-nombre").value,
    correo: document.getElementById("reg-correo").value,
    password: document.getElementById("reg-pass").value,
    rol: document.getElementById("reg-rol").value
  };
  const res = await fetch("/api/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  const data = await res.json();
  if (res.ok) {
    showMsg("reg-msg", `Cuenta creada para ${data.correo} con rol ${data.rol}. Ya puedes iniciar sesión.`, true);
  } else {
    showMsg("reg-msg", data.error || "Error registrando usuario", false);
  }
}

async function login() {
  const body = {
    correo: document.getElementById("login-correo").value,
    password: document.getElementById("login-pass").value
  };
  const res = await fetch("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  const data = await res.json();
  if (res.ok) {
    localStorage.setItem("sm_token", data.token);
    localStorage.setItem("sm_user", JSON.stringify(data.usuario));
    actualizarVistaSesion();
  } else {
    showMsg("login-msg", data.error || "Credenciales incorrectas", false);
  }
}

function logout() {
  localStorage.removeItem("sm_token");
  localStorage.removeItem("sm_user");
  carrito = [];
  actualizarVistaSesion();
}

async function cargarInventario() {
  const res = await fetch("/api/catalogo/inventario");
  const rows = await res.json();
  const tbody = document.getElementById("tabla-inventario");
  tbody.innerHTML = "";

  let criticos = 0;
  const prodMap = new Map();

  rows.forEach(r => {
    prodMap.set(r.producto_id, `${r.sku} - ${r.nombre} ($${r.precio_unitario})`);
    const dias = r.dias_restantes;
    let clase = "ok";
    let textoDias = dias !== null ? `${dias} días` : "Sin lote activo";

    if (dias !== null && dias <= 7) {
      clase = "critico";
      criticos++;
    } else if (dias !== null && dias <= 15) {
      clase = "alto";
      criticos++;
    }

    tbody.innerHTML += `
      <tr>
        <td>${r.sku}</td>
        <td>${r.nombre}</td>
        <td>${r.categoria}</td>
        <td>$${Number(r.precio_unitario).toLocaleString("es-CO")}</td>
        <td>${r.codigo_lote || "-"}</td>
        <td>${r.cantidad_disponible !== null ? r.cantidad_disponible + " uds" : "0 uds"}</td>
        <td>${r.fecha_vencimiento || "-"}</td>
        <td class="${clase}">${textoDias}</td>
      </tr>
    `;
  });

  const banner = document.getElementById("banner-alerta");
  if (criticos > 0) {
    banner.innerHTML = `<strong>Alerta de Caducidad (Motor Preventivo):</strong> se detectaron <strong>${criticos}</strong> lote(s) próximos a vencer en 15 días o menos. Priorizar rotación FEFO en Punto de Venta (POS).`;
  } else {
    banner.innerHTML = `<strong>Estado de Caducidad:</strong> sin lotes en riesgo crítico en este momento.`;
  }

  productosCache = Array.from(prodMap.entries());
  const opts = productosCache.map(([id, label]) => `<option value="${id}">${label}</option>`).join("");
  document.getElementById("lote-prod-id").innerHTML = opts;
  document.getElementById("pos-prod-id").innerHTML = opts;

  construirCatalogoCliente(rows);
}

async function crearProducto() {
  const body = {
    sku: document.getElementById("prod-sku").value,
    nombre: document.getElementById("prod-nombre").value,
    categoria: document.getElementById("prod-cat").value,
    precio_unitario: parseFloat(document.getElementById("prod-precio").value),
    url_imagen: document.getElementById("prod-img").value || null
  };
  const res = await fetch("/api/catalogo/productos", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` },
    body: JSON.stringify(body)
  });
  const data = await res.json();
  if (res.ok) {
    showMsg("inv-msg", `Producto creado (ID ${data.producto_id})`, true);
    cargarInventario();
  } else {
    showMsg("inv-msg", data.error || "Error creando producto", false);
  }
}

async function crearLote() {
  const body = {
    producto_id: parseInt(document.getElementById("lote-prod-id").value),
    codigo_lote: document.getElementById("lote-codigo").value,
    cantidad_disponible: parseInt(document.getElementById("lote-cant").value),
    fecha_vencimiento: document.getElementById("lote-venc").value
  };
  const res = await fetch("/api/catalogo/lotes", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` },
    body: JSON.stringify(body)
  });
  const data = await res.json();
  if (res.ok) {
    showMsg("inv-msg", `Lote registrado correctamente (ID ${data.lote_id})`, true);
    cargarInventario();
  } else {
    showMsg("inv-msg", data.error || "Error registrando lote", false);
  }
}

function agregarAlCarrito() {
  const select = document.getElementById("pos-prod-id");
  const producto_id = parseInt(select.value);
  const label = select.options[select.selectedIndex].text;
  const cantidad = parseInt(document.getElementById("pos-cant").value);
  if (!producto_id || cantidad <= 0) return;

  carrito.push({ producto_id, label, cantidad });
  renderCarrito();
}

function renderCarrito() {
  const div = document.getElementById("carrito-lista");
  if (!carrito.length) {
    div.innerHTML = "<em>Carrito vacío.</em>";
    return;
  }
  div.innerHTML = "<strong>Carrito actual:</strong> " + carrito.map(i => `${i.label} x${i.cantidad}`).join(" | ");
}

async function procesarVenta() {
  if (!carrito.length) return;
  const res = await fetch("/api/pos/ventas", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` },
    body: JSON.stringify({ items: carrito.map(c => ({ producto_id: c.producto_id, cantidad: c.cantidad })) })
  });
  const data = await res.json();
  if (res.ok) {
    showMsg("pos-msg", `Venta #${data.venta_id} registrada por $${data.total}. Lotes descontados por FEFO.`, true);
    carrito = [];
    renderCarrito();
    cargarInventario();
    cargarVentas();
  } else {
    showMsg("pos-msg", data.error || "Error procesando venta", false);
  }
}

async function cargarVentas() {
  const res = await fetch("/api/pos/ventas", {
    headers: { Authorization: `Bearer ${getToken()}` }
  });
  if (!res.ok) return;
  const ventas = await res.json();
  const tbody = document.getElementById("tabla-ventas");
  tbody.innerHTML = ventas
    .map(
      v => `
    <tr>
      <td>#${v.venta_id}</td>
      <td>${v.cajero}</td>
      <td>${v.fecha_venta}</td>
      <td>$${Number(v.total).toLocaleString("es-CO")}</td>
    </tr>
  `
    )
    .join("");
}

async function cargarReporteServerless() {
  const pre = document.getElementById("serverless-json");
  pre.textContent = "Consultando contenedor reportes-caducidad en Azure Blob Storage...";
  const res = await fetch("/api/catalogo/alertas-serverless");
  const data = await res.json();
  pre.textContent = JSON.stringify(data, null, 2);
}

cargarInventario();
actualizarVistaSesion();