# Azure Function: alertas de caducidad y stock bajo

Función serverless del proyecto Supermercado Cloud (parte 6.7 Serverless y Monitoreo).

## Qué hace
- **reporte_diario** (timer): todos los días a las 6:00 a. m. hora Colombia (11:00 UTC).
- **reporte_manual** (HTTP): genera el reporte cuando se quiera (`/api/generar-reporte`, pide clave de función).

En cada ejecución consulta Azure SQL y arma tres listas:
- **Vencido**: lotes con unidades y fecha de vencimiento pasada.
- **Por vencer**: lotes que vencen en los próximos 15 días.
- **Por surtir**: productos con stock vigente menor o igual a su `stock_minimo` (5 por defecto).

Guarda el resultado como `alertas-AAAA-MM-DD.json` en el contenedor `reportes-caducidad` de Blob Storage.
ms-catalogo lo lee en `GET /alertas-serverless` y el portal de empleados lo muestra en "Reporte de caducidad".

## Configuración (variables de entorno de la Function App)
| Variable | Qué es |
| --- | --- |
| `SQL_SERVER` | servidor de Azure SQL (`*.database.windows.net`) |
| `SQL_DATABASE` | nombre de la base de datos |
| `SQL_USER` / `SQL_PASSWORD` | credenciales de SQL |
| `REPORTES_SAS_URL` | SAS del contenedor `reportes-caducidad` solo con permisos Crear y Escribir |

Las claves van solo en la configuración de Azure, nunca en el código.
En el servidor SQL debe estar activo "Permitir que los servicios y recursos de Azure accedan a este servidor".

## Despliegue
Python (Programming Model V2), plan de consumo flexible. Se publica desde VS Code con la extensión Azure Functions:
clic derecho en la Function App → Deploy to Function App.
