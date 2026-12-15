import os
import json
import datetime
import uuid
import jwt
import pymssql
from functools import wraps
from flask import Flask, request, jsonify
from azure.storage.blob import BlobServiceClient, generate_blob_sas, BlobSasPermissions, ContentSettings

app = Flask(__name__)
JWT_SECRET = os.getenv("JWT_SECRET", "SupermercadoCloud2026_SecretKey_v1")
STORAGE_CONN = os.getenv("AZURE_STORAGE_CONNECTION_STRING", "")
CONTENEDOR_IMAGENES = "imagenes-productos"
MAX_IMAGEN = 5 * 1024 * 1024  # 5 MB
app.config["MAX_CONTENT_LENGTH"] = MAX_IMAGEN + 64 * 1024  # foto + datos del formulario

def get_db():
    return pymssql.connect(
        server=os.getenv("AZURE_SQL_SERVER"),
        user=os.getenv("AZURE_SQL_USER"),
        password=os.getenv("AZURE_SQL_PASSWORD"),
        database=os.getenv("AZURE_SQL_DATABASE"),
        as_dict=True
    )

def require_roles(*roles):
    def wrapper(fn):
        @wraps(fn)
        def decorated(*args, **kwargs):
            auth = request.headers.get("Authorization", "")
            if not auth.startswith("Bearer "):
                return jsonify({"error": "Token JWT requerido"}), 401
            try:
                claims = jwt.decode(auth.split(" ")[1], JWT_SECRET, algorithms=["HS256"])
                if roles and claims.get("rol") not in roles:
                    return jsonify({"error": f"Acceso denegado para rol {claims.get('rol')}"}), 403
                request.user = claims
            except Exception:
                return jsonify({"error": "Token inválido o expirado"}), 401
            return fn(*args, **kwargs)
        return decorated
    return wrapper

def nombre_blob(url):
    # Si guardaron la URL completa del contenedor (sin SAS), se saca solo el nombre del archivo
    prefijo = f"/{CONTENEDOR_IMAGENES}/"
    if url and url.startswith("http") and ".blob.core.windows.net" in url and prefijo in url and "?" not in url:
        return url.split(prefijo, 1)[1]
    return url

def build_sas_url(blob_name):
    blob_name = nombre_blob(blob_name)
    if not blob_name or not STORAGE_CONN or blob_name.startswith("http"):
        return blob_name
    try:
        bsc = BlobServiceClient.from_connection_string(STORAGE_CONN)
        sas = generate_blob_sas(
            account_name=bsc.account_name,
            container_name=CONTENEDOR_IMAGENES,
            blob_name=blob_name,
            account_key=bsc.credential.account_key,
            permission=BlobSasPermissions(read=True),
            expiry=datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=1)
        )
        return f"https://{bsc.account_name}.blob.core.windows.net/{CONTENEDOR_IMAGENES}/{blob_name}?{sas}"
    except Exception:
        return blob_name

@app.get("/health")
def health():
    return jsonify({"status": "healthy", "service": "ms-catalogo"}), 200

@app.get("/inventario")
def listar_inventario():
    conn = get_db()
    cur = conn.cursor()
    cur.execute("""
        SELECT p.producto_id, p.sku, p.nombre, p.categoria, p.precio_unitario, p.url_imagen,
               ISNULL(p.stock_minimo, 5) AS stock_minimo,
               l.lote_id, l.codigo_lote, l.cantidad_disponible,
               CONVERT(VARCHAR(10), l.fecha_vencimiento, 23) AS fecha_vencimiento,
               DATEDIFF(day, CAST(GETDATE() AS date), l.fecha_vencimiento) AS dias_restantes
        FROM Productos p
        LEFT JOIN LotesCaducidad l ON p.producto_id = l.producto_id AND l.cantidad_disponible > 0
        ORDER BY l.fecha_vencimiento ASC, p.nombre ASC
    """)
    rows = cur.fetchall()
    conn.close()
    for r in rows:
        r["precio_unitario"] = float(r["precio_unitario"])
        r["url_imagen_sas"] = build_sas_url(r["url_imagen"])
    return jsonify(rows), 200

@app.post("/productos")
@require_roles("Admin", "Inventario")
def crear_producto():
    d = request.get_json() or {}
    conn = get_db()
    cur = conn.cursor()
    cur.execute("""
        INSERT INTO Productos (sku, nombre, categoria, precio_unitario, url_imagen, stock_minimo)
        OUTPUT INSERTED.producto_id
        VALUES (%s, %s, %s, %s, %s, %s)
    """, (d["sku"], d["nombre"], d["categoria"], d["precio_unitario"], d.get("url_imagen"), d.get("stock_minimo", 5)))
    new_id = cur.fetchone()["producto_id"]
    conn.commit()
    conn.close()
    return jsonify({"mensaje": "Producto creado", "producto_id": new_id}), 201

def tipo_imagen(datos):
    # Se revisa el contenido real del archivo, no solo la extensión
    if datos[:3] == b"\xff\xd8\xff":
        return "jpg", "image/jpeg"
    if datos[:8] == b"\x89PNG\r\n\x1a\n":
        return "png", "image/png"
    if datos[:4] == b"RIFF" and datos[8:12] == b"WEBP":
        return "webp", "image/webp"
    return None, None

@app.post("/productos/<int:producto_id>/imagen")
@require_roles("Admin", "Inventario")
def subir_imagen(producto_id):
    if not STORAGE_CONN:
        return jsonify({"error": "Blob Storage no está configurado"}), 500
    archivo = request.files.get("imagen")
    if not archivo or not archivo.filename:
        return jsonify({"error": "Debes enviar una imagen en el campo 'imagen'"}), 400
    datos = archivo.read()
    if len(datos) > MAX_IMAGEN:
        return jsonify({"error": "La imagen pesa más de 5 MB"}), 413
    ext, content_type = tipo_imagen(datos)
    if not ext:
        return jsonify({"error": "Solo se aceptan imágenes JPG, PNG o WEBP"}), 400

    conn = get_db()
    cur = conn.cursor()
    cur.execute("SELECT producto_id FROM Productos WHERE producto_id = %s", (producto_id,))
    if not cur.fetchone():
        conn.close()
        return jsonify({"error": "Producto no encontrado"}), 404

    blob_name = f"producto-{producto_id}-{uuid.uuid4().hex[:8]}.{ext}"
    try:
        bsc = BlobServiceClient.from_connection_string(STORAGE_CONN)
        bsc.get_blob_client(CONTENEDOR_IMAGENES, blob_name).upload_blob(
            datos, overwrite=True, content_settings=ContentSettings(content_type=content_type)
        )
    except Exception as e:
        conn.close()
        return jsonify({"error": f"No se pudo subir a Blob Storage: {str(e)}"}), 500

    cur.execute("UPDATE Productos SET url_imagen = %s WHERE producto_id = %s", (blob_name, producto_id))
    conn.commit()
    conn.close()
    return jsonify({
        "mensaje": "Imagen guardada en Blob Storage",
        "url_imagen": blob_name,
        "url_imagen_sas": build_sas_url(blob_name)
    }), 201

@app.errorhandler(413)
def archivo_muy_grande(e):
    return jsonify({"error": "La imagen pesa más de 5 MB"}), 413

@app.post("/lotes")
@require_roles("Admin", "Inventario")
def crear_lote():
    d = request.get_json() or {}
    conn = get_db()
    cur = conn.cursor()
    cur.execute("""
        INSERT INTO LotesCaducidad (producto_id, codigo_lote, cantidad_disponible, fecha_ingreso, fecha_vencimiento)
        OUTPUT INSERTED.lote_id
        VALUES (%s, %s, %s, CAST(GETDATE() AS date), %s)
    """, (d["producto_id"], d["codigo_lote"], d["cantidad_disponible"], d["fecha_vencimiento"]))
    lote_id = cur.fetchone()["lote_id"]
    conn.commit()
    conn.close()
    return jsonify({"mensaje": "Lote registrado", "lote_id": lote_id}), 201

@app.get("/alertas-serverless")
def obtener_alertas_serverless():
    if STORAGE_CONN:
        try:
            bsc = BlobServiceClient.from_connection_string(STORAGE_CONN)
            container = bsc.get_container_client("reportes-caducidad")
            blobs = sorted(container.list_blobs(name_starts_with="alertas-"), key=lambda b: b.name, reverse=True)
            if blobs:
                raw = container.download_blob(blobs[0].name).readall().decode("utf-8")
                reporte = json.loads(raw)
                reporte["fuente"] = f"Azure Blob Storage ({blobs[0].name})"
                return jsonify(reporte), 200
        except Exception as e:
            return jsonify({"error": f"Error leyendo reporte Blob: {str(e)}"}), 500
    return jsonify({"mensaje": "Sin reportes JSON en Blob Storage aún"}), 404

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5002)