import os
import datetime
import jwt
import pymssql
from flask import Flask, request, jsonify
from werkzeug.security import generate_password_hash, check_password_hash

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

@app.get("/health")
def health():
    return jsonify({"status": "healthy", "service": "ms-auth"}), 200

@app.post("/register")
def register():
    data = request.get_json() or {}
    nombre = data.get("nombre")
    correo = data.get("correo")
    password = data.get("password")
    rol = data.get("rol", "Cajero")

    if rol not in ("Admin", "Cajero", "Inventario") or not all([nombre, correo, password]):
        return jsonify({"error": "Datos inválidos o rol no permitido"}), 400

    pwd_hash = generate_password_hash(password)
    try:
        conn = get_db()
        cur = conn.cursor()
        cur.execute(
            "INSERT INTO Usuarios (nombre, correo, password_hash, rol) VALUES (%s, %s, %s, %s)",
            (nombre, correo, pwd_hash, rol)
        )
        conn.commit()
        conn.close()
        return jsonify({"mensaje": "Usuario registrado correctamente", "correo": correo, "rol": rol}), 201
    except Exception as e:
        return jsonify({"error": str(e)}), 400

@app.post("/login")
def login():
    data = request.get_json() or {}
    correo = data.get("correo")
    password = data.get("password")

    conn = get_db()
    cur = conn.cursor()
    cur.execute("SELECT usuario_id, nombre, correo, password_hash, rol FROM Usuarios WHERE correo = %s", (correo,))
    user = cur.fetchone()
    conn.close()

    if not user:
        return jsonify({"error": "Credenciales inválidas"}), 401

    # Soporta contraseñas hasheadas y registros semilla en texto plano del Corte 2
    valid = (
        check_password_hash(user["password_hash"], password)
        if user["password_hash"].startswith(("scrypt:", "pbkdf2:"))
        else user["password_hash"] == password
    )
    if not valid:
        return jsonify({"error": "Credenciales inválidas"}), 401

    payload = {
        "usuario_id": user["usuario_id"],
        "nombre": user["nombre"],
        "correo": user["correo"],
        "rol": user["rol"],
        "exp": datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=8)
    }
    token = jwt.encode(payload, JWT_SECRET, algorithm="HS256")
    return jsonify({"token": token, "usuario": {"nombre": user["nombre"], "rol": user["rol"]}}), 200

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5001)