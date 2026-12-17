#!/bin/bash
# El entrypoint de MySQL carga este archivo con source, por eso puede usar docker_process_sql.
# Crea la base de datos de pruebas y concede permisos sobre ella al usuario de la aplicación.
# En GRANT a nivel de base de datos "_" es comodín, por eso se escapa en el nombre.
docker_process_sql <<EOSQL
CREATE DATABASE IF NOT EXISTS \`${DB_TEST_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
GRANT ALL ON \`${DB_TEST_NAME//_/\\_}\`.* TO '${MYSQL_USER}'@'%';
EOSQL
