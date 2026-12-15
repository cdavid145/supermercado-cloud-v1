import os
import jwt
import pymssql
from functools import wraps
from flask import Flask, request, jsonify

app = Flask(__name__)
JWT_SECRET = os.getenv("JWT_SECRET", "SupermercadoCloud2026_SecretKey_v1")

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
                    return jsonify({"error": f"Rol {claims.get('rol')} no autorizado en POS"}), 403
                request.user = claims
            except Exception:
                return jsonify({"error": "Token inválido o expirado"}), 401
            return fn(*args, **kwargs)
        return decorated
    return wrapper

@app.get("/health")
def health():
    return jsonify({"status": "healthy", "service": "ms-pos"}), 200

@app.post("/ventas")
@require_roles("Admin", "Cajero")
def registrar_venta():
    data = request.get_json() or {}
    items = data.get("items", [])
    if not items:
        return jsonify({"error": "El carrito de venta está vacío"}), 400

    conn = get_db()
    try:
        cur = conn.cursor()
        usuario_id = request.user["usuario_id"]
        cur.execute(
            "INSERT INTO Ventas (usuario_id, fecha_venta, total) OUTPUT INSERTED.venta_id VALUES (%s, GETDATE(), 0)",
            (usuario_id,)
        )
        venta_id = cur.fetchone()["venta_id"]
        total_venta = 0.0
        detalles_aplicados = []

        for item in items:
            prod_id = int(item["producto_id"])
            req_qty = int(item["cantidad"])

            cur.execute("SELECT nombre, precio_unitario FROM Productos WHERE producto_id = %s", (prod_id,))
            prod = cur.fetchone()
            if not prod:
                raise ValueError(f"Producto {prod_id} no existe")

            precio = float(prod["precio_unitario"])

            # Selección FEFO: primero los lotes con fecha de vencimiento más próxima.
            # Los lotes vencidos no se venden: solo entran los que vencen hoy o después.
            cur.execute("""
                SELECT lote_id, codigo_lote, cantidad_disponible
                FROM LotesCaducidad
                WHERE producto_id = %s
                  AND cantidad_disponible > 0
                  AND fecha_vencimiento >= CAST(GETDATE() AS date)
                ORDER BY fecha_vencimiento ASC
            """, (prod_id,))
            lotes = cur.fetchall()

            pendiente = req_qty
            for lote in lotes:
                if pendiente <= 0:
                    break
                tomar = min(pendiente, lote["cantidad_disponible"])
                subtotal = round(tomar * precio, 2)

                cur.execute(
                    "UPDATE LotesCaducidad SET cantidad_disponible = cantidad_disponible - %s WHERE lote_id = %s",
                    (tomar, lote["lote_id"])
                )
                cur.execute(
                    "INSERT INTO DetalleVentas (venta_id, lote_id, cantidad, subtotal) VALUES (%s, %s, %s, %s)",
                    (venta_id, lote["lote_id"], tomar, subtotal)
                )
                total_venta += subtotal
                pendiente -= tomar
                detalles_aplicados.append({
                    "producto": prod["nombre"],
                    "lote": lote["codigo_lote"],
                    "cantidad": tomar,
                    "subtotal": subtotal
                })

            if pendiente > 0:
                raise ValueError(f"Stock vigente insuficiente para {prod['nombre']} (faltan {pendiente} uds). Los lotes vencidos no se pueden vender.")

        cur.execute("UPDATE Ventas SET total = %s WHERE venta_id = %s", (round(total_venta, 2), venta_id))
        conn.commit()
        return jsonify({
            "mensaje": "Venta registrada con descuento FEFO",
            "venta_id": venta_id,
            "total": round(total_venta, 2),
            "detalles": detalles_aplicados
        }), 201
    except Exception as e:
        conn.rollback()
        return jsonify({"error": str(e)}), 400
    finally:
        conn.close()

@app.get("/ventas")
@require_roles("Admin", "Cajero")
def listar_ventas():
    conn = get_db()
    cur = conn.cursor()
    cur.execute("""
        SELECT TOP 20 v.venta_id, u.nombre AS cajero,
               CONVERT(VARCHAR(19), v.fecha_venta, 120) AS fecha_venta, v.total
        FROM Ventas v
        JOIN Usuarios u ON v.usuario_id = u.usuario_id
        ORDER BY v.venta_id DESC
    """)
    ventas = cur.fetchall()
    conn.close()
    for v in ventas:
        v["total"] = float(v["total"])
    return jsonify(ventas), 200

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5003)