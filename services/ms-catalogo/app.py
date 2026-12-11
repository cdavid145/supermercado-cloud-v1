import os
import json
import datetime
import jwt
import pymssql
from functools import wraps
from flask import Flask, request, jsonify
from azure.storage.blob import BlobServiceClient, generate_blob_sas, BlobSasPermissions

app = Flask(__name__)
JWT_SECRET = os.getenv("JWT_SECRET", "SupermercadoCloud2026_SecretKey_v1")
STORAGE_CONN = os.getenv("AZURE_STORAGE_CONNECTION_STRING", "")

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

def build_sas_url(blob_name):
    if not blob_name or not STORAGE_CONN or blob_name.startswith("http"):
        return blob_name
    try:
        bsc = BlobServiceClient.from_connection_string(STORAGE_CONN)
        sas = generate_blob_sas(
            account_name=bsc.account_name,
            container_name="imagenes-productos",
            blob_name=blob_name,
            account_key=bsc.credential.account_key,
            permission=BlobSasPermissions(read=True),
            expiry=datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=1)
        )
        return f"https://{bsc.account_name}.blob.core.windows.net/imagenes-productos/{blob_name}?{sas}"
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