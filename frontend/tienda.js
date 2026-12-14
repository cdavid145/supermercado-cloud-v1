// Tienda para clientes: catálogo público, telemetría de Azure y pedido para caja.

let productos = [];
let canasta = [];
let categoriaActiva = "Todas";

const SLIDES = [
  {
    tag: "¡FESTIVAL DE FRESCURA EN LÍNEA!",
    titulo: "Hasta 40% DCTO<br />en mercado seleccionado",
    sub: "Precios actualizados en tiempo real y rotación FEFO garantizada.",
    foto: FOTOS.portada
  },
  {
    tag: "LÁCTEOS Y REFRIGERADOS",
    titulo: "Frescura diaria<br />directo a tu canasta",
    sub: "Control estricto de fechas de vencimiento en cada lote.",
    foto: FOTOS.lacteos
  },
  {
    tag: "DESPENSA Y GRANOS",
    titulo: "Todo para tu hogar<br />en un solo lugar",
    sub: "Arma tu pedido en línea y págalo al instante en caja.",
    foto: FOTOS.despensa
  },
  {
    tag: "ARQUITECTURA CLOUD",
    titulo: "Catálogo conectado<br />a Azure SQL Serverless",
    sub: "Existencias sincronizadas con el punto de venta POS.",
    foto: FOTOS.refrigerados
  }
];

function ponerIconos(raiz = document) {
  raiz.querySelectorAll("[data-icono]").forEach(el => (el.innerHTML = ICONOS[el.dataset.icono] || ""));
}
ponerIconos();
$("foto-portada").src = FOTOS.portada;

/* ---------- Carrusel Banner Menta ---------- */
$("hero-dots").addEventListener("click", e => {
  const dot = e.target.closest("[data-slide]");
  if (!dot) return;
  const idx = Number(dot.dataset.slide);
  const s = SLIDES[idx];
  if (!s) return;
  $("hero-tag").textContent = s.tag;
  $("hero-titulo").innerHTML = s.titulo;
  $("hero-sub").textContent = s.sub;
  $("foto-portada").src = s.foto;
  document.querySelectorAll(".hero-dots .dot").forEach((d, i) => d.classList.toggle("activa", i === idx));
});

/* ---------- Barra flotante técnica de Azure ---------- */
$("btn-status-min").addEventListener("click", () => {
  const lista = $("azure-status-lista");
  const oculta = !lista.hidden;
  lista.hidden = oculta;
  $("btn-status-min").textContent = oculta ? "+" : "−";
});

$("btn-status-close").addEventListener("click", () => {
  $("azure-status").hidden = true;
  $("azure-status-pill").hidden = false;
});

$("azure-status-pill").addEventListener("click", () => {
  $("azure-status").hidden = false;
  $("azure-status-pill").hidden = true;
});

/* ---------- Carga de Catálogo y Medición de Latencia ---------- */
async function cargarCatalogo() {
  const t0 = performance.now();
  const r = await pedirJSON("/api/catalogo/inventario").catch(() => ({ ok: false }));
  const ms = Math.max(1, Math.round(performance.now() - t0));

  if (!r.ok || !Array.isArray(r.data)) {
    $("azure-latencia").textContent = "sin conexión";
    $("grid-productos").innerHTML = `<div class="vacio">No pudimos cargar el catálogo. Verifica que los contenedores estén activos.</div>`;
    $("categorias").innerHTML = "";
    return;
  }

  $("azure-latencia").textContent = `${ms}ms`;

  // Los lotes vencidos no se muestran al público
  const vigentes = r.data.filter(f => f.dias_restantes === null || f.dias_restantes === undefined || Number(f.dias_restantes) >= 0);
  productos = agruparProductos(vigentes);
  pintarCategorias();
  pintarProductos();
}

function pintarCategorias() {
  const cats = [...new Set(productos.map(p => p.categoria))].sort((a, b) => a.localeCompare(b, "es"));
  $("categorias").innerHTML = ["Todas", ...cats]
    .map(c => `<button type="button" class="chip ${c === categoriaActiva ? "activa" : ""}" data-cat="${esc(c)}">${esc(c)}</button>`)
    .join("");
}

$("categorias").addEventListener("click", e => {
  const b = e.target.closest("[data-cat]");
  if (!b) return;
  categoriaActiva = b.dataset.cat;
  pintarCategorias();
  pintarProductos();
});

$("busqueda").addEventListener("input", pintarProductos);
$("busqueda").addEventListener("keydown", e => {
  if (e.key === "Enter") $("catalogo").scrollIntoView({ behavior: "smooth", block: "start" });
});
$("orden").addEventListener("change", pintarProductos);

function cantidadEnCanasta(id) {
  const item = canasta.find(i => i.producto_id === id);
  return item ? item.cantidad : 0;
}

function pintarProductos() {
  const texto = $("busqueda").value.trim();
  const q = texto.toLowerCase();
  const orden = $("orden").value;
  const lista = productos
    .filter(p => {
      const enCat = categoriaActiva === "Todas" || p.categoria === categoriaActiva;
      const enTexto = !q || p.nombre.toLowerCase().includes(q) || p.categoria.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q);
      return enCat && enTexto;
    })
    .sort((a, b) => {
      if (orden === "menor") return a.precio_unitario - b.precio_unitario;
      if (orden === "mayor") return b.precio_unitario - a.precio_unitario;
      return a.nombre.localeCompare(b.nombre, "es");
    });

  $("titulo-seccion").textContent = q ? `Resultados para "${texto}"` : (categoriaActiva === "Todas" ? "Productos disponibles" : categoriaActiva);
  $("conteo-productos").textContent = `${lista.length} ${lista.length === 1 ? "producto" : "productos"}`;

  if (!lista.length) {
    $("grid-productos").innerHTML = `<div class="vacio">No encontramos productos con esa búsqueda.</div>`;
    return;
  }

  $("grid-productos").innerHTML = lista
    .map(p => {
      const enCanasta = cantidadEnCanasta(p.producto_id);
      const disponible = p.stock_total > 0;
      let aviso = "";
      if (!disponible) aviso = `<span class="aviso-stock agotado">Agotado</span>`;
      else if (p.stock_total <= 5) aviso = `<span class="aviso-stock pocas">¡Quedan ${p.stock_total}!</span>`;

      let accion;
      if (!disponible) {
        accion = `<button class="btn btn-secundario btn-bloque" disabled>Sin stock</button>`;
      } else if (enCanasta > 0) {
        accion = `
          <div class="stepper">
            <button type="button" data-menos="${p.producto_id}" aria-label="Quitar uno">−</button>
            <span>${enCanasta} en canasta</span>
            <button type="button" data-mas="${p.producto_id}" aria-label="Agregar uno" ${enCanasta >= p.stock_total ? "disabled" : ""}>+</button>
          </div>`;
      } else {
        accion = `<button type="button" class="btn btn-primario btn-bloque" data-agregar="${p.producto_id}">Agregar al carrito</button>`;
      }

      return `
        <article class="producto ${disponible ? "" : "producto-agotado"}">
          <div class="producto-img">${imagenProducto(p, "img")}${aviso}</div>
          <div class="producto-info">
            <span class="producto-cat">${esc(p.categoria)}</span>
            <h3>${esc(p.nombre)}</h3>
            <p class="producto-precio">${pesos(p.precio_unitario)}</p>
            ${accion}
          </div>
        </article>`;
    })
    .join("");
}

$("grid-productos").addEventListener("click", e => {
  const agregar = e.target.closest("[data-agregar]");
  const mas = e.target.closest("[data-mas]");
  const menos = e.target.closest("[data-menos]");
  if (agregar) cambiarCantidad(Number(agregar.dataset.agregar), 1);
  if (mas) cambiarCantidad(Number(mas.dataset.mas), 1);
  if (menos) cambiarCantidad(Number(menos.dataset.menos), -1);
});

function cambiarCantidad(id, delta) {
  const prod = productos.find(p => p.producto_id === id);
  if (!prod) return;
  let item = canasta.find(i => i.producto_id === id);

  if (!item && delta > 0) {
    item = { producto_id: id, sku: prod.sku, nombre: prod.nombre, categoria: prod.categoria, precio_unitario: prod.precio_unitario, imagen: prod.imagen, cantidad: 0 };
    canasta.push(item);
  }
  if (!item) return;

  const nueva = item.cantidad + delta;
  if (nueva <= 0) canasta = canasta.filter(i => i.producto_id !== id);
  else if (nueva <= prod.stock_total) item.cantidad = nueva;

  pintarProductos();
  pintarCanasta();
}

function pintarCanasta() {
  const unidades = canasta.reduce((a, i) => a + i.cantidad, 0);
  const total = canasta.reduce((a, i) => a + i.cantidad * i.precio_unitario, 0);
  $("contador-canasta").textContent = unidades;
  $("contador-canasta").classList.toggle("activo", unidades > 0);
  $("canasta-total").textContent = pesos(total);
  $("canasta-unidades").textContent = `${unidades} ${unidades === 1 ? "producto" : "productos"}`;
  $("btn-pedido").disabled = !canasta.length;

  if (!canasta.length) {
    $("canasta-items").innerHTML = `
      <div class="canasta-vacia">
        <span class="icono" data-icono="canasta"></span>
        <strong>Tu canasta está vacía</strong>
        <p class="texto-suave">Agrega productos desde el catálogo y aparecerán aquí.</p>
      </div>`;
    ponerIconos($("canasta-items"));
    return;
  }

  $("canasta-items").innerHTML = canasta
    .map(i => `
      <div class="item-canasta">
        ${imagenProducto(i, "mini")}
        <div class="item-info">
          <strong>${esc(i.nombre)}</strong>
          <span class="texto-suave">${pesos(i.precio_unitario)} c/u</span>
        </div>
        <div class="stepper stepper-sm">
          <button type="button" data-menos="${i.producto_id}" aria-label="Quitar uno">−</button>
          <span>${i.cantidad}</span>
          <button type="button" data-mas="${i.producto_id}" aria-label="Agregar uno">+</button>
        </div>
        <strong class="item-subtotal">${pesos(i.cantidad * i.precio_unitario)}</strong>
      </div>`)
    .join("");
}

$("canasta-items").addEventListener("click", e => {
  const mas = e.target.closest("[data-mas]");
  const menos = e.target.closest("[data-menos]");
  if (mas) cambiarCantidad(Number(mas.dataset.mas), 1);
  if (menos) cambiarCantidad(Number(menos.dataset.menos), -1);
});

function abrirCanasta() {
  $("canasta").classList.add("abierta");
  $("canasta").setAttribute("aria-hidden", "false");
  $("capa-canasta").hidden = false;
  document.body.classList.add("sin-scroll");
}

function cerrarCanasta() {
  $("canasta").classList.remove("abierta");
  $("canasta").setAttribute("aria-hidden", "true");
  $("capa-canasta").hidden = true;
  document.body.classList.remove("sin-scroll");
}

$("abrir-canasta").addEventListener("click", abrirCanasta);
$("cerrar-canasta").addEventListener("click", cerrarCanasta);
$("capa-canasta").addEventListener("click", cerrarCanasta);
document.addEventListener("keydown", e => { if (e.key === "Escape") cerrarCanasta(); });

$("btn-vaciar").addEventListener("click", () => {
  canasta = [];
  pintarCanasta();
  pintarProductos();
});

$("btn-pedido").addEventListener("click", () => {
  if (!canasta.length) return;
  const codigo = "PED-" + String(Date.now()).slice(-6);
  const total = canasta.reduce((a, i) => a + i.cantidad * i.precio_unitario, 0);
  const pedido = {
    codigo,
    fecha: new Date().toISOString(),
    items: canasta.map(i => ({ producto_id: i.producto_id, nombre: i.nombre, precio_unitario: i.precio_unitario, cantidad: i.cantidad })),
    total
  };
  try {
    localStorage.setItem(CLAVE_PEDIDO, JSON.stringify(pedido));
  } catch (e) {}

  $("codigo-pedido").textContent = codigo;
  $("pedido-resumen").innerHTML =
    pedido.items.map(i => `<div class="fila"><span>${i.cantidad} × ${esc(i.nombre)}</span><span>${pesos(i.cantidad * i.precio_unitario)}</span></div>`).join("") +
    `<div class="fila fila-total"><span>Total a pagar</span><strong>${pesos(total)}</strong></div>`;

  $("canasta-items").hidden = true;
  $("canasta-pie").hidden = true;
  $("pedido-listo").hidden = false;
});

$("btn-nuevo-pedido").addEventListener("click", () => {
  canasta = [];
  $("canasta-items").hidden = false;
  $("canasta-pie").hidden = false;
  $("pedido-listo").hidden = true;
  pintarCanasta();
  pintarProductos();
  cerrarCanasta();
});

pintarCanasta();
cargarCatalogo();