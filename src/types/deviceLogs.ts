// src/types/deviceLogs.ts
// Contrato con nova_in_out_backend › /device-logs (admin). Los nombres van en snake_case, tal cual los devuelve la API.

export type DeviceLogSyncStatus = 'pending' | 'completed' | 'cancelled'

export interface DeviceLogSyncRequest {
  id: number
  user_id: string
  employee_number: string | null
  status: DeviceLogSyncStatus
  requested_by_id: string
  requested_by_name: string
  requested_at: string
  completed_at: string | null
  /** Equipo que atendió la solicitud. */
  device_id: string | null
  uploaded: number
  skipped: number
  errors: string[]
}

export interface DeviceLogFile {
  id: number
  user_id: string
  employee_number: string | null
  device_id: string
  /** 'YYYY-MM-DD', fecha LOCAL del equipo. */
  log_date: string
  /** Tamaño original (sin comprimir). */
  bytes: number
  gz_bytes: number
  sha256: string
  uploaded_at: string
}

export interface DeviceLogsError {
  status?: number
  code?: string
  message: string
}
