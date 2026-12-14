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
  const respaldo = fotoCategoria(p.categoria);
  if (!p.imagen) return `<img class="${clase} foto-categoria" src="${esc(respaldo)}" alt="${esc(p.nombre)}" loading="lazy" />`;
  return `<img class="${clase}" src="${esc(p.imagen)}" alt="${esc(p.nombre)}" loading="lazy"
    onerror="this.onerror=null;this.classList.add('foto-categoria');this.src='${esc(respaldo)}'" />`;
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

// Fotos libres de Unsplash (licencia Unsplash, uso gratuito)
const FOTO = (id, w, h, q = 65) => `https://images.unsplash.com/${id}?w=${w}&h=${h}&fit=crop&q=${q}&auto=format`;
const FOTOS = {
  portada: FOTO("photo-1542838132-92c53300491e", 1600, 760, 60),
  pasillo: FOTO("photo-1578916171728-46686eac8d58", 1100, 1300, 60),
  refrigerados: FOTO("photo-1601599561213-832382fd07ba", 1000, 700, 60),
  frutas: FOTO("photo-1619617257069-3dc8f124c512", 480, 480),
  verduras: FOTO("photo-1607349913338-fca6f7fc42d0", 480, 480),
  lacteos: FOTO("photo-1550583724-b2692b85b150", 480, 480),
  carnes: FOTO("photo-1607623814075-e51df1bdc82f", 480, 480),
  panaderia: FOTO("photo-1566698629409-787a68fc5724", 480, 480),
  bebidas: FOTO("photo-1600271886742-f049cd451bba", 480, 480),
  despensa: FOTO("photo-1612966893103-790e549a2ab1", 480, 480),
  aseo: FOTO("photo-1563453392212-326f5e854473", 480, 480),
  general: FOTO("photo-1583258292688-d0213dc5a3a8", 480, 480)
};

// Escoge la foto de la categoría según el nombre que venga de la base de datos
function fotoCategoria(categoria) {
  const c = String(categoria || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (/frut/.test(c)) return FOTOS.frutas;
  if (/verdur|hortaliz|legumbr/.test(c)) return FOTOS.verduras;
  if (/lact|leche|queso|yogur|huevo/.test(c)) return FOTOS.lacteos;
  if (/carn|pollo|res|cerdo|pescad|embutid/.test(c)) return FOTOS.carnes;
  if (/pan|reposter/.test(c)) return FOTOS.panaderia;
  if (/bebid|jugo|gaseos|agua/.test(c)) return FOTOS.bebidas;
  if (/aseo|limpi|hogar|higien/.test(c)) return FOTOS.aseo;
  if (/abarrot|despens|grano|arroz|pasta|enlatad/.test(c)) return FOTOS.despensa;
  return FOTOS.general;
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
  reloj: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  hoja: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19c0-8 5-14 15-14 0 10-6 15-14 15"/><path d="M5 19c3-4 6-6 10-8"/></svg>',
  tarjeta: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18"/></svg>',
  lista: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6h.01M4 12h.01M4 18h.01"/></svg>',
  flecha: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  menu: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>'
};
