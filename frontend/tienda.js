// Tienda para clientes: solo consulta el catálogo público y arma un pedido para pagar en caja.
// No usa token ni llama a los servicios de empleados.

let productos = [];
let canasta = [];
let categoriaActiva = "Todas";

function ponerIconos(raiz = document) {
  raiz.querySelectorAll("[data-icono]").forEach(el => (el.innerHTML = ICONOS[el.dataset.icono] || ""));
}
ponerIconos();
$("foto-portada").src = FOTOS.portada;
$("foto-fresco").src = FOTOS.refrigerados;

async function cargarCatalogo() {
  const r = await pedirJSON("/api/catalogo/inventario").catch(() => ({ ok: false }));
  if (!r.ok || !Array.isArray(r.data)) {
    $("grid-productos").innerHTML = `<div class="vacio">No pudimos cargar el catálogo. Intenta de nuevo en unos minutos.</div>`;
    $("categorias-grid").innerHTML = "";
    return;
  }
  // Los lotes vencidos no se ofrecen al cliente
  const vigentes = r.data.filter(f => f.dias_restantes === null || f.dias_restantes === undefined || Number(f.dias_restantes) >= 0);
  productos = agruparProductos(vigentes);
  pintarCategorias();
  pintarProductos();
}

function categorias() {
  const conteo = new Map();
  productos.forEach(p => conteo.set(p.categoria, (conteo.get(p.categoria) || 0) + 1));
  return [...conteo.entries()].sort((a, b) => a[0].localeCompare(b[0], "es"));
}

function pintarCategorias() {
  const cats = categorias();
  $("categorias-grid").innerHTML = cats
    .map(([c, n]) => `
      <button type="button" class="cat-tarjeta ${c === categoriaActiva ? "activa" : ""}" data-cat="${esc(c)}">
        <img src="${esc(fotoCategoria(c))}" alt="" loading="lazy" />
        <span class="cat-nombre">${esc(c)}</span>
        <span class="cat-conteo">${n} ${n === 1 ? "producto" : "productos"}</span>
      </button>`)
    .join("");

  $("categorias").innerHTML = ["Todas", ...cats.map(([c]) => c)]
    .map(c => `<button type="button" class="chip ${c === categoriaActiva ? "activa" : ""}" data-cat="${esc(c)}">${esc(c)}</button>`)
    .join("");
}

function elegirCategoria(cat, desplazar) {
  categoriaActiva = cat;
  pintarCategorias();
  pintarProductos();
  if (desplazar) $("catalogo").scrollIntoView({ behavior: "smooth", block: "start" });
}

$("categorias-grid").addEventListener("click", e => {
  const b = e.target.closest("[data-cat]");
  if (b) elegirCategoria(b.dataset.cat === categoriaActiva ? "Todas" : b.dataset.cat, true);
});
$("categorias").addEventListener("click", e => {
  const b = e.target.closest("[data-cat]");
  if (b) elegirCategoria(b.dataset.cat, false);
});

$("busqueda").addEventListener("input", () => {
  pintarProductos();
});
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
      const enTexto = !q || p.nombre.toLowerCase().includes(q) || p.categoria.toLowerCase().includes(q);
      return enCat && enTexto;
    })
    .sort((a, b) => {
      if (orden === "menor") return a.precio_unitario - b.precio_unitario;
      if (orden === "mayor") return b.precio_unitario - a.precio_unitario;
      return a.nombre.localeCompare(b.nombre, "es");
    });

  $("titulo-seccion").textContent = q ? `Resultados para "${texto}"` : (categoriaActiva === "Todas" ? "Todos los productos" : categoriaActiva);
  $("conteo-productos").textContent = `${lista.length} ${lista.length === 1 ? "producto disponible" : "productos disponibles"}`;

  if (!lista.length) {
    $("grid-productos").innerHTML = `<div class="vacio">No encontramos productos con esa búsqueda. Prueba con otra palabra.</div>`;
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
        accion = `<button class="btn btn-secundario btn-bloque" disabled>No disponible</button>`;
      } else if (enCanasta > 0) {
        accion = `
          <div class="stepper">
            <button type="button" data-menos="${p.producto_id}" aria-label="Quitar uno">−</button>
            <span>${enCanasta} en canasta</span>
            <button type="button" data-mas="${p.producto_id}" aria-label="Agregar uno" ${enCanasta >= p.stock_total ? "disabled" : ""}>+</button>
          </div>`;
      } else {
        accion = `<button type="button" class="btn btn-primario btn-bloque" data-agregar="${p.producto_id}">Agregar</button>`;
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
  $("total-header").textContent = pesos(total);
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
  // El pedido queda guardado para que el cajero lo cargue en el punto de venta
  try {
    localStorage.setItem(CLAVE_PEDIDO, JSON.stringify(pedido));
  } catch (e) { /* sin almacenamiento local: el cliente igual ve su código */ }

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
