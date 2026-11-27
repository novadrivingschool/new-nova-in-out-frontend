// src/utils/usersBulk.ts
//
// Tipos y utilidades del front para la carga masiva de usuarios.
// La plantilla, la lectura/validación del .xlsx y los reportes los genera el BACKEND
// (`/users/bulk/*`, `/users/export`): aquí solo se suben y descargan archivos.

export type BulkMode = 'create' | 'update'

export const BULK_BATCH_SIZE = 50
export const BULK_MAX_FILE_BYTES = 5 * 1024 * 1024
/** Marcador para borrar un valor opcional en una edición (celda vacía = "sin cambio"). */
export const CLEAR_TOKEN = '[CLEAR]'

/** Fila ya leída y validada por el backend (`POST /users/bulk/parse`). */
export interface BulkPreviewRow {
  /** Número de fila en el Excel (1 = cabecera). */
  row: number
  /** Texto corto para identificar la fila en pantalla. */
  key: string
  /** Payload listo para `POST/PATCH /users/bulk`; solo se envía si `errors` está vacío. */
  payload: Record<string, any>
  errors: string[]
}

export interface BulkParseResult {
  rows: BulkPreviewRow[]
  /** Errores de estructura del archivo (cabeceras que faltan, demasiadas filas…). */
  fileErrors: string[]
  /** Cabeceras no reconocidas (se ignoran; se avisan para detectar typos). */
  ignoredHeaders: string[]
}

/** Guarda un Blob recibido del backend como descarga del navegador. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  // Revocar en el siguiente tick: algunos navegadores cancelan la descarga si se hace antes.
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** Fecha corta para nombres de archivo: 20261123-1530. */
export function fileStamp(date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}`
}
