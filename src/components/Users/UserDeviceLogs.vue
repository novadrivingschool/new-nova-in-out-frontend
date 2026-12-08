<!--
  src/components/Users/UserDeviceLogs.vue

  Logs del NIO de escritorio de UN usuario (solo admin / super_admin).
  "Sync logs" crea una solicitud: la app del usuario la atiende en su siguiente consulta (cada ~2 min, debe estar
  abierta y con sesión) y sube los días que falten a S3. Los logs sincronizados se conservan hasta que un admin los borra.
-->
<template>
  <v-card v-if="canManage" class="mt-4">
    <v-card-title class="d-flex flex-wrap align-center ga-2">
      <span>Device logs</span>
      <v-spacer />
      <v-btn variant="text" prepend-icon="mdi-refresh" :loading="loading" @click="refresh(false)">Refresh</v-btn>
      <v-btn
        color="primary"
        variant="flat"
        prepend-icon="mdi-cloud-sync-outline"
        :loading="syncing"
        :disabled="hasPending"
        @click="sync"
      >
        Sync logs
      </v-btn>
    </v-card-title>
    <v-card-subtitle class="text-wrap">
      Pulls this user's app logs on demand. The user's app must be open and signed in; it picks the request up within
      about 30 seconds. Times are in Chicago (CT).
    </v-card-subtitle>

    <v-divider class="mt-3" />

    <v-card-text>
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-3" :text="error" />

      <!-- Solicitudes -->
      <div class="text-subtitle-2 mb-2">Requests</div>
      <v-table v-if="requests.length" density="compact" class="mb-4">
        <thead>
          <tr>
            <th>Status</th>
            <th>Requested</th>
            <th>By</th>
            <th>Result</th>
            <th class="text-right" />
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in requests" :key="r.id">
            <td>
              <v-chip size="small" variant="tonal" :color="statusColor(r.status)">{{ r.status }}</v-chip>
            </td>
            <td>{{ chicagoDateTime(r.requested_at) }}</td>
            <td>{{ r.requested_by_name || '—' }}</td>
            <td>
              <template v-if="r.status === 'completed'">
                {{ r.uploaded }} uploaded · {{ r.skipped }} up to date
                <span v-if="r.device_id" class="text-medium-emphasis"> · device {{ r.device_id.slice(0, 8) }}</span>
                <div v-if="r.errors?.length" class="text-error text-caption">{{ r.errors.join(' · ') }}</div>
              </template>
              <span v-else-if="r.status === 'pending'" class="text-medium-emphasis">Waiting for the user's app…</span>
              <span v-else class="text-medium-emphasis">—</span>
            </td>
            <td class="text-right">
              <v-btn
                v-if="r.status === 'pending'"
                size="small"
                variant="text"
                color="error"
                prepend-icon="mdi-close-circle-outline"
                @click="cancel(r)"
              >
                Cancel
              </v-btn>
            </td>
          </tr>
        </tbody>
      </v-table>
      <div v-else class="text-medium-emphasis mb-4">No requests yet.</div>

      <v-alert v-if="pollExpired" type="info" variant="tonal" density="compact" class="mb-4">
        Still pending: the user's app hasn't picked it up (closed or signed out?). Press Refresh to check again.
      </v-alert>

      <!-- Archivos -->
      <div class="d-flex align-center mb-2">
        <div class="text-subtitle-2">Synced logs ({{ files.length }})</div>
        <v-spacer />
        <v-btn
          size="small"
          variant="text"
          color="error"
          prepend-icon="mdi-delete-sweep-outline"
          :disabled="!files.length"
          @click="deleteAllOpen = true"
        >
          Delete all
        </v-btn>
      </div>
      <v-table v-if="files.length" density="compact">
        <thead>
          <tr>
            <th>Date</th>
            <th>Device</th>
            <th>Size</th>
            <th>Synced</th>
            <th class="text-right" />
          </tr>
        </thead>
        <tbody>
          <tr v-for="f in files" :key="f.id">
            <td>{{ f.log_date }}</td>
            <td :title="f.device_id">{{ f.device_id.slice(0, 8) }}</td>
            <td>{{ formatBytes(f.bytes) }} <span class="text-medium-emphasis">({{ formatBytes(f.gz_bytes) }} gz)</span></td>
            <td>{{ chicagoDateTime(f.uploaded_at) }}</td>
            <td class="text-right text-no-wrap">
              <v-btn icon="mdi-eye-outline" size="small" variant="text" aria-label="View log" @click="viewing = f" />
              <v-btn icon="mdi-download-outline" size="small" variant="text" aria-label="Download log" @click="download(f)" />
              <v-btn
                icon="mdi-delete-outline"
                size="small"
                variant="text"
                color="error"
                aria-label="Delete log"
                @click="deleteTarget = f"
              />
            </td>
          </tr>
        </tbody>
      </v-table>
      <div v-else class="text-medium-emphasis">No logs synced yet. Press "Sync logs".</div>
    </v-card-text>

    <DeviceLogViewerDialog :file="viewing" @close="viewing = null" />

    <!-- Borrar uno -->
    <BaseDialog title="Delete log" :show="!!deleteTarget" :width="440" :loading="busy" @close="deleteTarget = null">
      <template #dialog-body>
        <p class="mb-2">
          Delete the log of <strong>{{ deleteTarget?.log_date }}</strong>
          (device {{ deleteTarget?.device_id.slice(0, 8) }})?
        </p>
        <v-alert type="warning" variant="tonal" density="compact" text="It is removed from the server. It can be synced again only while it still exists on the user's computer (14 days)." />
      </template>
      <template #dialog-actions>
        <v-spacer />
        <v-btn variant="text" :disabled="busy" @click="deleteTarget = null">Cancel</v-btn>
        <v-btn color="error" variant="flat" :loading="busy" @click="confirmDeleteOne">Delete</v-btn>
      </template>
    </BaseDialog>

    <!-- Borrar todos -->
    <BaseDialog title="Delete all logs" :show="deleteAllOpen" :width="460" :loading="busy" @close="deleteAllOpen = false">
      <template #dialog-body>
        <p class="mb-2">
          Delete <strong>all {{ files.length }} synced logs</strong> of this user (every device)?
        </p>
        <v-alert type="error" variant="tonal" density="compact" text="This cannot be undone." />
      </template>
      <template #dialog-actions>
        <v-spacer />
        <v-btn variant="text" :disabled="busy" @click="deleteAllOpen = false">Cancel</v-btn>
        <v-btn color="error" variant="flat" :loading="busy" @click="confirmDeleteAll">Delete all</v-btn>
      </template>
    </BaseDialog>

    <v-snackbar v-model="snack.show" :color="snack.color" :timeout="5000">{{ snack.text }}</v-snackbar>
  </v-card>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import BaseDialog from '@/components/common/BaseDialog.vue'
import DeviceLogViewerDialog from '@/components/Users/DeviceLogViewerDialog.vue'
import { deviceLogsService, toDeviceLogsError } from '@/services/deviceLogs.service'
import { useAuth } from '@/stores/auth/useAuth'
import type { UserResponse } from '@/types/auth'
import type { DeviceLogFile, DeviceLogSyncRequest, DeviceLogSyncStatus } from '@/types/deviceLogs'
import { chicagoDateTime, formatBytes } from '@/utils/deviceLogParser'

const POLL_MS = 5_000
const POLL_MAX_MS = 10 * 60_000

const props = defineProps<{ user: UserResponse }>()

const auth = useAuth()
const canManage = computed(() => !!auth.user?.roles?.some((r) => r === 'admin' || r === 'super_admin'))

const requests = ref<DeviceLogSyncRequest[]>([])
const files = ref<DeviceLogFile[]>([])
const loading = ref(false)
const syncing = ref(false)
const busy = ref(false)
const error = ref('')
const viewing = ref<DeviceLogFile | null>(null)
const deleteTarget = ref<DeviceLogFile | null>(null)
const deleteAllOpen = ref(false)
const pollExpired = ref(false)
const snack = reactive({ show: false, text: '', color: 'success' })

const hasPending = computed(() => requests.value.some((r) => r.status === 'pending'))

function toast(text: string, color: 'success' | 'error' = 'success'): void {
  snack.text = text
  snack.color = color
  snack.show = true
}

function statusColor(s: DeviceLogSyncStatus): string {
  return s === 'completed' ? 'success' : s === 'pending' ? 'warning' : 'grey'
}

async function refresh(silent: boolean): Promise<void> {
  if (!canManage.value) return
  if (!silent) loading.value = true
  try {
    const [r, f] = await Promise.all([
      deviceLogsService.listRequests(props.user.id, 10),
      deviceLogsService.listFiles(props.user.id),
    ])
    requests.value = r
    files.value = f
    error.value = ''
    if (!silent) pollExpired.value = false
    if (!silent && hasPending.value) pollStartedAt = Date.now()
  } catch (e) {
    error.value = toDeviceLogsError(e).message
  } finally {
    if (!silent) loading.value = false
  }
}

// ── Sondeo mientras haya una solicitud pendiente (máx. 10 min) ──
let timer: ReturnType<typeof setInterval> | null = null
let pollStartedAt = Date.now()

function stopPolling(): void {
  if (timer) { clearInterval(timer); timer = null }
}
function startPolling(): void {
  if (timer) return
  pollStartedAt = Date.now()
  pollExpired.value = false
  timer = setInterval(() => {
    if (Date.now() - pollStartedAt > POLL_MAX_MS) {
      stopPolling()
      pollExpired.value = true
      return
    }
    if (!document.hidden) void refresh(true)
  }, POLL_MS)
}
watch(hasPending, (p) => (p ? startPolling() : stopPolling()))

onMounted(() => refresh(false))
onBeforeUnmount(stopPolling)

// ── Acciones ──
async function sync(): Promise<void> {
  syncing.value = true
  try {
    await deviceLogsService.requestSync(props.user.id, props.user.profile?.employee_number)
    toast("Request sent. It will run when the user's app checks in (about 30 seconds).")
    await refresh(false)
  } catch (e) {
    toast(toDeviceLogsError(e).message, 'error')
  } finally {
    syncing.value = false
  }
}

async function cancel(r: DeviceLogSyncRequest): Promise<void> {
  try {
    await deviceLogsService.cancelRequest(r.id)
    toast('Request cancelled.')
  } catch (e) {
    toast(toDeviceLogsError(e).message, 'error')
  }
  await refresh(false)
}

async function download(f: DeviceLogFile): Promise<void> {
  try {
    const text = await deviceLogsService.getContent(f.id)
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `nio-log_${f.employee_number ?? f.user_id}_${f.log_date}_${f.device_id.slice(0, 8)}.txt`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  } catch (e) {
    const err = toDeviceLogsError(e)
    if (err.code === 'LOG_TOO_LARGE') {
      try { window.open(await deviceLogsService.getUrl(f.id), '_blank', 'noopener'); return } catch { /* cae al aviso */ }
    }
    toast(err.message, 'error')
  }
}

async function confirmDeleteOne(): Promise<void> {
  const f = deleteTarget.value
  if (!f) return
  busy.value = true
  try {
    await deviceLogsService.deleteFile(f.id)
    toast('Log deleted.')
    deleteTarget.value = null
    await refresh(true)
  } catch (e) {
    toast(toDeviceLogsError(e).message, 'error')
  } finally {
    busy.value = false
  }
}

async function confirmDeleteAll(): Promise<void> {
  busy.value = true
  try {
    const n = await deviceLogsService.deleteFiles(props.user.id)
    toast(`${n} log${n === 1 ? '' : 's'} deleted.`)
    deleteAllOpen.value = false
    await refresh(true)
  } catch (e) {
    toast(toDeviceLogsError(e).message, 'error')
  } finally {
    busy.value = false
  }
}
</script>
