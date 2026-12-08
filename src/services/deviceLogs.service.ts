// src/services/deviceLogs.service.ts
// Sincronización de logs del NIO de escritorio — lado admin. Solo admin / super_admin (lo exige el backend).
import { http } from '@/lib/http'
import { runtimeEnv } from '@/lib/runtimeEnv'
import type { DeviceLogFile, DeviceLogSyncRequest, DeviceLogsError } from '@/types/deviceLogs'

const BASE = `${(runtimeEnv('VITE_API_NOVA_IN_OUT_URL') || 'http://localhost:5017').replace(/\/+$/, '')}/device-logs`

/** Convierte un error de axios/Nest en { status, code, message } estable para la UI. */
export function toDeviceLogsError(e: any): DeviceLogsError {
  let data = e?.response?.data ?? e
  // Con responseType 'text' el cuerpo del error llega como string JSON.
  if (typeof data === 'string') {
    try { data = JSON.parse(data) } catch { /* texto plano */ }
  }
  const raw = typeof data === 'string' ? data : data?.message
  const message = Array.isArray(raw) ? raw.join(', ') : raw
  return {
    status: e?.response?.status,
    code: typeof data?.code === 'string' ? data.code : undefined,
    message: String(message ?? e?.message ?? 'Unexpected error'),
  }
}

export const deviceLogsService = {
  /** Pide los logs de UN usuario. Si ya tiene una pendiente, el backend devuelve esa (no duplica). */
  async requestSync(userId: string, employeeNumber?: string | null): Promise<DeviceLogSyncRequest> {
    try {
      const { data } = await http.post<DeviceLogSyncRequest>(`${BASE}/sync-requests`, {
        user_id: userId,
        ...(employeeNumber ? { employee_number: employeeNumber } : {}),
      })
      return data
    } catch (e) { throw toDeviceLogsError(e) }
  },

  async listRequests(userId: string, limit = 10): Promise<DeviceLogSyncRequest[]> {
    try {
      const { data } = await http.get<DeviceLogSyncRequest[]>(`${BASE}/sync-requests`, {
        params: { user_id: userId, limit },
      })
      return data
    } catch (e) { throw toDeviceLogsError(e) }
  },

  async cancelRequest(id: number): Promise<void> {
    try { await http.delete(`${BASE}/sync-requests/${id}`) } catch (e) { throw toDeviceLogsError(e) }
  },

  async listFiles(userId: string, deviceId?: string): Promise<DeviceLogFile[]> {
    try {
      const { data } = await http.get<DeviceLogFile[]>(`${BASE}/files`, {
        params: { user_id: userId, ...(deviceId ? { device_id: deviceId } : {}) },
      })
      return data
    } catch (e) { throw toDeviceLogsError(e) }
  },

  /** Texto del log ya descomprimido. 413 LOG_TOO_LARGE si pesa más de 30 MB: usar getUrl(). */
  async getContent(id: number): Promise<string> {
    try {
      const { data } = await http.get<string>(`${BASE}/files/${id}/content`, {
        responseType: 'text',
        transformResponse: [(d) => d],
      })
      return data
    } catch (e) { throw toDeviceLogsError(e) }
  },

  /** URL prefirmada (5 min) para abrir el log directo desde S3. */
  async getUrl(id: number): Promise<string> {
    try {
      const { data } = await http.get<{ url: string; expires_in: number }>(`${BASE}/files/${id}/url`)
      return data.url
    } catch (e) { throw toDeviceLogsError(e) }
  },

  async deleteFile(id: number): Promise<number> {
    try {
      const { data } = await http.delete<{ deleted: number }>(`${BASE}/files/${id}`)
      return data?.deleted ?? 0
    } catch (e) { throw toDeviceLogsError(e) }
  },

  /** Borra TODOS los logs de un usuario (o de uno de sus equipos). No existe borrado global. */
  async deleteFiles(userId: string, deviceId?: string): Promise<number> {
    try {
      const { data } = await http.delete<{ deleted: number }>(`${BASE}/files`, {
        params: { user_id: userId, ...(deviceId ? { device_id: deviceId } : {}) },
      })
      return data?.deleted ?? 0
    } catch (e) { throw toDeviceLogsError(e) }
  },
}
