# Azure Function: reporte diario de caducidad y stock bajo (Supermercado Cloud)
# - Timer: todos los días a las 6:00 a. m. hora Colombia (11:00 UTC)
# - HTTP: para generar el reporte a mano cuando se quiera (demo)
# Lee Azure SQL y guarda alertas-AAAA-MM-DD.json en el contenedor reportes-caducidad.
import json
import logging
import os
from datetime import datetime, timedelta, timezone

import azure.functions as func
import pymssql
from azure.storage.blob import ContainerClient, ContentSettings

app = func.FunctionApp()

DIAS_AVISO = 15                          # lotes que vencen en los próximos 15 días
HORA_COLOMBIA = timezone(timedelta(hours=-5))


def conectar_sql():
    return pymssql.connect(
        server=os.environ["SQL_SERVER"],
        user=os.environ["SQL_USER"],
        password=os.environ["SQL_PASSWORD"],
        database=os.environ["SQL_DATABASE"],
        as_dict=True,
    )


def armar_reporte(cur, hoy):
    """Consulta la base y devuelve el reporte como diccionario."""
    hoy_txt = hoy.isoformat()

    # 1. Lotes vencidos y por vencer (con unidades disponibles)
    cur.execute("""
        SELECT p.sku, p.nombre, l.codigo_lote, l.cantidad_disponible,
               CONVERT(VARCHAR(10), l.fecha_vencimiento, 23) AS fecha_vencimiento,
               DATEDIFF(day, CAST(%s AS date), l.fecha_vencimiento) AS dias_restantes
        FROM LotesCaducidad l
        JOIN Productos p ON p.producto_id = l.producto_id
        WHERE l.cantidad_disponible > 0
          AND l.fecha_vencimiento <= DATEADD(day, %s, CAST(%s AS date))
        ORDER BY l.fecha_vencimiento ASC
    """, (hoy_txt, DIAS_AVISO, hoy_txt))
    lotes = cur.fetchall()

    # 2. Productos por surtir: stock vigente (sin contar vencidos) <= stock_minimo
    cur.execute("""
        SELECT p.sku, p.nombre, ISNULL(p.stock_minimo, 5) AS stock_minimo,
               ISNULL(SUM(CASE WHEN l.fecha_vencimiento >= CAST(%s AS date)
                               THEN l.cantidad_disponible ELSE 0 END), 0) AS stock_vigente
        FROM Productos p
        LEFT JOIN LotesCaducidad l ON l.producto_id = p.producto_id AND l.cantidad_disponible > 0
        GROUP BY p.producto_id, p.sku, p.nombre, p.stock_minimo
        HAVING ISNULL(SUM(CASE WHEN l.fecha_vencimiento >= CAST(%s AS date)
                               THEN l.cantidad_disponible ELSE 0 END), 0) <= ISNULL(p.stock_minimo, 5)
        ORDER BY stock_vigente ASC, p.nombre ASC
    """, (hoy_txt, hoy_txt))
    surtir = cur.fetchall()

    alertas = []
    for l in lotes:
        dias = int(l["dias_restantes"])
        vencido = dias < 0
        alertas.append({
            "tipo": "Vencido" if vencido else "Por vencer",
            "sku": l["sku"],
            "producto": l["nombre"],
            "lote": l["codigo_lote"],
            "unidades": int(l["cantidad_disponible"]),
            "vence": l["fecha_vencimiento"],
            "detalle": f"Venció hace {-dias} días: retirar de venta" if vencido
                       else ("Vence hoy" if dias == 0 else f"Vence en {dias} días"),
        })
    for s in surtir:
        stock = int(s["stock_vigente"])
        alertas.append({
            "tipo": "Por surtir",
            "sku": s["sku"],
            "producto": s["nombre"],
            "lote": "-",
            "unidades": stock,
            "vence": "-",
            "detalle": "Sin stock vigente: pedir ya" if stock == 0
                       else f"Quedan {stock} (mínimo {int(s['stock_minimo'])}): pedir más",
        })

    return {
        "fecha_reporte": hoy_txt,
        "generado": datetime.now(HORA_COLOMBIA).strftime("%Y-%m-%d %H:%M"),
        "lotes_vencidos": sum(1 for a in alertas if a["tipo"] == "Vencido"),
        "lotes_por_vencer": sum(1 for a in alertas if a["tipo"] == "Por vencer"),
        "productos_por_surtir": sum(1 for a in alertas if a["tipo"] == "Por surtir"),
        "alertas": alertas,
    }


def generar_y_guardar():
    hoy = datetime.now(HORA_COLOMBIA).date()
    conn = conectar_sql()
    try:
        reporte = armar_reporte(conn.cursor(), hoy)
    finally:
        conn.close()

    nombre = f"alertas-{hoy.isoformat()}.json"
    contenedor = ContainerClient.from_container_url(os.environ["REPORTES_SAS_URL"])
    contenedor.upload_blob(
        nombre,
        json.dumps(reporte, ensure_ascii=False, indent=2).encode("utf-8"),
        overwrite=True,
        content_settings=ContentSettings(content_type="application/json"),
    )
    logging.info("Reporte %s guardado con %s alertas", nombre, len(reporte["alertas"]))
    return nombre, reporte


@app.timer_trigger(schedule="0 0 11 * * *", arg_name="timer", run_on_startup=False)
def reporte_diario(timer: func.TimerRequest) -> None:
    generar_y_guardar()


@app.route(route="generar-reporte", methods=["GET", "POST"], auth_level=func.AuthLevel.FUNCTION)
def reporte_manual(req: func.HttpRequest) -> func.HttpResponse:
    try:
        nombre, reporte = generar_y_guardar()
        cuerpo = {"mensaje": f"Reporte guardado en Blob Storage: {nombre}", **reporte}
        return func.HttpResponse(json.dumps(cuerpo, ensure_ascii=False, indent=2),
                                 mimetype="application/json", status_code=200)
    except Exception as e:
        logging.exception("Error generando el reporte")
        return func.HttpResponse(json.dumps({"error": str(e)}, ensure_ascii=False),
                                 mimetype="application/json", status_code=500)
