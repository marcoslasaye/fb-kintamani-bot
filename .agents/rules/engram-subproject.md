# Engram Subproject Context

Este workspace corresponde al proyecto independiente **fb-kintamani-bot** en Engram (configurado en `.engram/config.json`).

## Reglas para agentes
- Usa `project: "fb-kintamani-bot"` en todas las llamadas a Engram (`mem_context`, `mem_search`, `mem_save`, `mem_session_summary`).
- Lee `sdd-init/fb-kintamani-bot` y `sdd/fb-kintamani-bot/*` con `mem_get_observation` cuando necesites estado SDD.

## Al clonar este repo en otro PC (restaurar memoria)
Si `mem_context(project: "fb-kintamani-bot")` devuelve vacío o el proyecto no existe aún en el Engram local:
1. Importa la memoria versionada en este repo:
   ```powershell
   engram import ".engram/engram-memory.json"
   ```
2. Verifica que `.engram/config.json` siga en `{"project_name": "fb-kintamani-bot"}` (sin BOM UTF-8).
3. Comprueba con `engram context fb-kintamani-bot` y retoma desde el último `session_summary`.

## Al terminar trabajo importante
- Guarda un `mem_session_summary` en `project: "fb-kintamani-bot"`.
- Para llevar los cambios de memoria a otro PC, actualiza el export antes de commitear:
  ```powershell
  engram export ".engram/engram-memory.json" --project fb-kintamani-bot
  ```
