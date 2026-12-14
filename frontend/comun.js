// Funciones compartidas entre la tienda (index.html) y el portal de empleados (admin.html)

// Token SAS de solo lectura para las imágenes del contenedor de Blob Storage
const BLOB_SAS_TOKEN = "sp=r&st=2026-12-11T18:01:59Z&se=2027-01-08T02:16:59Z&spr=https&sv=2026-02-06&sr=c&sig=2%2BvPQEZITh8IQiZyeLJLRY7LT%2FvD8HyZK2%2FK7a524%2FQ%3D";

function $(id) {
  return document.getElementById(id);
}

// Evita que un nombre de producto con < o > rompa el HTML
function esc(texto) {
  return String(texto ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function pesos(valor) {
  return "$" + Number(valor || 0).toLocaleString("es-CO", { maximumFractionDigits: 0 });
}

function resolverUrlImagen(fila) {
  // Si el microservicio de catálogo ya devolvió la URL firmada, se usa esa
  if (fila.url_imagen_sas && fila.url_imagen_sas.includes("?")) return fila.url_imagen_sas;
  const url = fila.url_imagen || "";
  if (!url) return "";
  if (url.includes("?") || !url.startsWith("http")) return url;
  return `${url}?${BLOB_SAS_TOKEN.replace(/^\?/, "")}`;
}

// Agrupa las filas de /inventario (una por lote) en un producto con su stock total
function agruparProductos(filas) {
  const mapa = new Map();
  filas.forEach(f => {
    const stock = f.cantidad_disponible !== null && f.cantidad_disponible !== undefined ? Number(f.cantidad_disponible) : 0;
    if (!mapa.has(f.producto_id)) {
      mapa.set(f.producto_id, {
        producto_id: f.producto_id,
        sku: f.sku,
        nombre: f.nombre,
        categoria: f.categoria || "General",
        precio_unitario: Number(f.precio_unitario),
        imagen: resolverUrlImagen(f),
        stock_total: stock,
        lotes: f.lote_id ? 1 : 0
      });
    } else {
      const p = mapa.get(f.producto_id);
      p.stock_total += stock;
      if (f.lote_id) p.lotes += 1;
    }
  });
  return Array.from(mapa.values());
}

function imagenProducto(p, clase) {
  const inicial = esc(p.nombre.charAt(0).toUpperCase());
  if (!p.imagen) return `<div class="${clase} sin-imagen">${inicial}</div>`;
  return `<img class="${clase}" src="${esc(p.imagen)}" alt="${esc(p.nombre)}" loading="lazy"
    onerror="this.outerHTML='<div class=&quot;${clase} sin-imagen&quot;>${inicial}</div>'" />`;
}

async function pedirJSON(url, opciones = {}) {
  const res = await fetch(url, opciones);
  let data = null;
  try {
    data = await res.json();
  } catch (e) {
    data = null;
  }
  return { ok: res.ok, status: res.status, data };
}

// Pedido que arma el cliente en la tienda y que se cobra en caja (POS)
const CLAVE_PEDIDO = "sm_pedido_tienda";

const ICONOS = {
  buscar: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  canasta: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9h14l-1.4 9.1a2 2 0 0 1-2 1.7H8.4a2 2 0 0 1-2-1.7L5 9Z"/><path d="M9 9 12 4l3 5"/></svg>',
  cerrar: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  resumen: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 13h6V4H4zM14 20h6v-9h-6zM4 20h6v-4H4zM14 4v4h6V4z"/></svg>',
  inventario: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z"/><path d="M3 7.5 12 12l9-4.5M12 12v9"/></svg>',
  caja: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/></svg>',
  alerta: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2 20h20L12 3Z"/><path d="M12 10v4M12 17h.01"/></svg>',
  usuarios: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18.5 20a6.5 6.5 0 0 0-3-5.5"/></svg>',
  salir: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h3"/><path d="M16 17l5-5-5-5M21 12H9"/></svg>',
  menu: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>'
};
