<!--
  src/components/Users/UsersBulkDialog.vue

  Alta y edición masiva de usuarios desde un .xlsx:
    1. descargar plantilla  →  2. subir archivo  →  3. revisar errores  →  4. confirmar  →  5. resultado.
  Las filas con errores de formato nunca se envían; el resto va por lotes y cada fila es
  independiente en el servidor (una fila inválida no revierte las demás).
-->
<template>
  <BaseDialog
    :show="show"
    :title="title"
    :width="860"
    :persistent="stage === 'uploading'"
    @close="requestClose"
  >
    <template #dialog-body>
      <!-- ── 1. Plantilla + archivo ─────────────────────────────── -->
      <div v-if="stage === 'idle'" class="bulk">
        <div class="bulk__step">
          <span class="bulk__num">1</span>
          <div class="bulk__step-body">
            <div class="bulk__step-title">Download the template</div>
            <p class="bulk__hint">
              <template v-if="mode === 'create'">
                Blank template with the person's data only. New users get the default password,
                the <strong>employee</strong> role, active status and an automatic username.
              </template>
              <template v-else>
                Pre-filled with the users that match the current filters on the Users page.
                Empty cell = unchanged; type <code>{{ CLEAR_TOKEN }}</code> to erase an optional value.
              </template>
            </p>
            <v-btn
              variant="outlined"
              prepend-icon="mdi-download"
              :loading="templateLoading"
              :disabled="templateLoading"
              @click="downloadTemplate"
            >
              {{ mode === 'create' ? 'Download create template' : 'Download edit template' }}
            </v-btn>
          </div>
        </div>

        <div class="bulk__step">
          <span class="bulk__num">2</span>
          <div class="bulk__step-body">
            <div class="bulk__step-title">Upload the completed file</div>
            <v-file-input
              v-model="fileModel"
              accept=".xlsx"
              label="Excel file (.xlsx)"
              prepend-icon=""
              prepend-inner-icon="mdi-file-excel-outline"
              :density="density"
              :loading="reading"
              :disabled="reading"
              show-size
              clearable
              hide-details="auto"
              @update:model-value="onFileSelected"
            />
          </div>
        </div>

        <v-alert
          v-if="loadError"
          type="error"
          variant="tonal"
          density="compact"
          class="mt-3"
        >
          {{ loadError }}
        </v-alert>

        <v-alert
          v-if="mode === 'update'"
          type="warning"
          variant="tonal"
          density="compact"
          class="mt-3"
        >
          If you type passwords in the file, delete it after uploading.
        </v-alert>
      </div>

      <!-- ── 3. Revisión ────────────────────────────────────────── -->
      <div v-else-if="stage === 'preview'" class="bulk">
        <div class="bulk__summary">
          <v-chip color="primary" variant="tonal">{{ parsed.length }} rows</v-chip>
          <v-chip color="success" variant="tonal">{{ validRows.length }} valid</v-chip>
          <v-chip :color="invalidRows.length ? 'error' : undefined" variant="tonal">
            {{ invalidRows.length }} with errors
          </v-chip>
        </div>

        <v-alert
          v-if="ignoredHeaders.length"
          type="info"
          variant="tonal"
          density="compact"
          class="mb-3"
        >
          Ignored columns: {{ ignoredHeaders.join(', ') }}
        </v-alert>

        <v-alert
          v-if="mode === 'update' && validRows.length"
          type="warning"
          variant="tonal"
          density="compact"
          class="mb-3"
        >
          {{ validRows.length }} existing {{ validRows.length === 1 ? 'user' : 'users' }} will be modified.
        </v-alert>

        <template v-if="invalidRows.length">
          <div class="bulk__step-title mb-1">Rows with errors (they will NOT be sent)</div>
          <div class="bulk__table-wrap">
            <v-table density="compact" fixed-header>
              <thead>
                <tr>
                  <th class="bulk__col-row">Row</th>
                  <th>User</th>
                  <th>Errors</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="r in invalidPreview" :key="r.row">
                  <td>{{ r.row }}</td>
                  <td>{{ r.key }}</td>
                  <td class="bulk__error">{{ r.errors.join(' · ') }}</td>
                </tr>
              </tbody>
            </v-table>
          </div>
          <p v-if="invalidRows.length > PREVIEW_LIMIT" class="bulk__hint">
            Showing the first {{ PREVIEW_LIMIT }} of {{ invalidRows.length }} rows with errors.
          </p>
        </template>

        <p v-if="!validRows.length" class="bulk__hint mt-2">
          There is nothing valid to send. Fix the file and upload it again.
        </p>
      </div>

      <!-- ── 4. Envío ───────────────────────────────────────────── -->
      <div v-else-if="stage === 'uploading'" class="bulk bulk--center">
        <div class="bulk__step-title">
          {{ mode === 'create' ? 'Creating users…' : 'Updating users…' }}
        </div>
        <v-progress-linear :model-value="progressPct" height="10" rounded color="primary" class="my-3" />
        <p class="bulk__hint">
          {{ processed }} of {{ validRows.length }} processed. Do not close this window.
        </p>
      </div>

      <!-- ── 5. Resultado ───────────────────────────────────────── -->
      <div v-else class="bulk">
        <div class="bulk__summary">
          <v-chip color="success" variant="tonal">{{ succeeded }} succeeded</v-chip>
          <v-chip :color="failedResults.length ? 'error' : undefined" variant="tonal">
            {{ failedResults.length }} failed
          </v-chip>
          <v-chip v-if="invalidRows.length" color="warning" variant="tonal">
            {{ invalidRows.length }} skipped (format errors)
          </v-chip>
        </div>

        <template v-if="failedResults.length">
          <div class="bulk__step-title mb-1">Failed rows</div>
          <div class="bulk__table-wrap">
            <v-table density="compact" fixed-header>
              <thead>
                <tr>
                  <th class="bulk__col-row">Row</th>
                  <th>User</th>
                  <th>Error</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="r in failedPreview" :key="r.row">
                  <td>{{ r.row }}</td>
                  <td>{{ r.key }}</td>
                  <td class="bulk__error">{{ r.error }}</td>
                </tr>
              </tbody>
            </v-table>
          </div>
          <p v-if="failedResults.length > PREVIEW_LIMIT" class="bulk__hint">
            Showing the first {{ PREVIEW_LIMIT }} of {{ failedResults.length }}. Download the report for the full list.
          </p>
        </template>
        <p v-else class="bulk__hint">All valid rows were processed successfully.</p>
      </div>
    </template>

    <template #dialog-actions>
      <template v-if="stage === 'idle'">
        <v-btn variant="text" @click="requestClose">Cancel</v-btn>
      </template>

      <template v-else-if="stage === 'preview'">
        <v-btn variant="text" @click="resetToIdle">Back</v-btn>
        <v-btn
          color="primary"
          variant="flat"
          :disabled="!validRows.length"
          @click="submit"
        >
          {{ mode === 'create' ? 'Create' : 'Update' }} {{ validRows.length }}
          {{ validRows.length === 1 ? 'user' : 'users' }}
        </v-btn>
      </template>

      <template v-else-if="stage === 'done'">
        <v-btn
          variant="outlined"
          prepend-icon="mdi-file-download-outline"
          :loading="reportLoading"
          @click="downloadReport"
        >
          Download results
        </v-btn>
        <v-btn color="primary" variant="flat" @click="finish">Close</v-btn>
      </template>
    </template>
  </BaseDialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import BaseDialog from '@/components/common/BaseDialog.vue'
import { useResponsive } from '@/composables/useResponsive'
import { usersService } from '@/services/users.service'
import type { BulkRowResult, UsersQueryFilterDto } from '@/types/auth'
import {
  BULK_BATCH_SIZE,
  BULK_MAX_FILE_BYTES,
  CLEAR_TOKEN,
  fileStamp,
  saveBlob,
  type BulkMode,
  type BulkPreviewRow,
} from '@/utils/usersBulk'

const props = defineProps<{
  show: boolean
  mode: BulkMode
  /** Filtros vigentes del listado: la plantilla de edición se precarga con ellos. */
  filter: Omit<UsersQueryFilterDto, 'page' | 'limit'>
}>()

const emit = defineEmits<{
  (e: 'close'): void
  /** Se emitió al menos un cambio en el servidor: el listado debe refrescarse. */
  (e: 'changed'): void
}>()

const { density } = useResponsive()

const PREVIEW_LIMIT = 100

type Stage = 'idle' | 'preview' | 'uploading' | 'done'
const stage = ref<Stage>('idle')

const fileModel = ref<File | File[] | null>(null)
const templateLoading = ref(false)
const reading = ref(false)
const reportLoading = ref(false)
const loadError = ref('')

const parsed = ref<BulkPreviewRow[]>([])
const ignoredHeaders = ref<string[]>([])
const results = ref<BulkRowResult[]>([])
const processed = ref(0)
let changedOnServer = false

const title = computed(() =>
  props.mode === 'create' ? 'Bulk create users' : 'Bulk edit users',
)
const validRows = computed(() => parsed.value.filter((r) => r.errors.length === 0))
const invalidRows = computed(() => parsed.value.filter((r) => r.errors.length > 0))
const invalidPreview = computed(() => invalidRows.value.slice(0, PREVIEW_LIMIT))
const failedResults = computed(() => results.value.filter((r) => !r.ok))
const failedPreview = computed(() => failedResults.value.slice(0, PREVIEW_LIMIT))
const succeeded = computed(() => results.value.filter((r) => r.ok).length)
const progressPct = computed(() =>
  validRows.value.length ? Math.round((processed.value / validRows.value.length) * 100) : 0,
)

function resetState(): void {
  stage.value = 'idle'
  fileModel.value = null
  parsed.value = []
  ignoredHeaders.value = []
  results.value = []
  processed.value = 0
  loadError.value = ''
  changedOnServer = false
}

// Al abrir (o cambiar de modo) se parte de cero: el payload contiene contraseñas y no debe sobrevivir.
watch(
  () => [props.show, props.mode],
  () => {
    if (props.show) resetState()
  },
)

function resetToIdle(): void {
  parsed.value = []
  ignoredHeaders.value = []
  fileModel.value = null
  loadError.value = ''
  stage.value = 'idle'
}

async function downloadTemplate(): Promise<void> {
  templateLoading.value = true
  loadError.value = ''
  try {
    const blob = await usersService.downloadBulkTemplate(props.mode, props.filter)
    saveBlob(blob, `nova-users-${props.mode}-template-${fileStamp()}.xlsx`)
  } catch (error: any) {
    loadError.value = errorText(error, 'Could not generate the template. Please try again.')
  } finally {
    templateLoading.value = false
  }
}

async function onFileSelected(value: File | File[] | null): Promise<void> {
  const file = Array.isArray(value) ? value[0] : value
  if (!file) return
  reading.value = true
  loadError.value = ''
  try {
    if (!file.name.toLowerCase().endsWith('.xlsx')) {
      loadError.value = 'Only .xlsx files are supported. Download the template and fill it in.'
      fileModel.value = null
      return
    }
    if (file.size > BULK_MAX_FILE_BYTES) {
      loadError.value = `The file is too large (max ${BULK_MAX_FILE_BYTES / 1024 / 1024} MB).`
      fileModel.value = null
      return
    }
    // El backend lee y valida el archivo (no guarda nada): aquí solo se muestran las filas.
    const result = await usersService.parseBulkFile(props.mode, file)
    if (result.fileErrors.length) {
      loadError.value = result.fileErrors.join(' ')
      fileModel.value = null
      return
    }
    if (!result.rows.length) {
      loadError.value = 'The file has no data rows.'
      fileModel.value = null
      return
    }
    parsed.value = result.rows
    ignoredHeaders.value = result.ignoredHeaders
    stage.value = 'preview'
  } catch (error: any) {
    loadError.value = errorText(error, 'Could not read the file.')
    fileModel.value = null
  } finally {
    reading.value = false
  }
}

function errorText(error: any, fallback = 'Request failed'): string {
  const message = error?.message
  if (Array.isArray(message)) return message.join('; ')
  return (typeof message === 'string' && message) || fallback
}

async function submit(): Promise<void> {
  const rows = validRows.value
  stage.value = 'uploading'
  processed.value = 0
  results.value = []

  for (let i = 0; i < rows.length; i += BULK_BATCH_SIZE) {
    const batch = rows.slice(i, i + BULK_BATCH_SIZE)
    try {
      const payloads = batch.map((r) => r.payload)
      const res =
        props.mode === 'create'
          ? await usersService.bulkCreate(payloads)
          : await usersService.bulkUpdate(payloads)
      results.value.push(...res.results)
      if (res.succeeded > 0) changedOnServer = true
      processed.value += batch.length
    } catch (error: any) {
      // Fallo de transporte o de autorización: el lote pudo aplicarse parcialmente. Se corta aquí
      // y se pide verificar en el listado antes de reintentar (reintentar un alta duplicaría datos).
      const detail = errorText(error)
      batch.forEach((r) =>
        results.value.push({
          row: r.row,
          key: r.key,
          ok: false,
          error: `${detail}. Check the users list before retrying this row.`,
        }),
      )
      rows.slice(i + BULK_BATCH_SIZE).forEach((r) =>
        results.value.push({ row: r.row, key: r.key, ok: false, error: 'Not sent (the upload was interrupted)' }),
      )
      changedOnServer = true
      break
    }
  }

  // Incluye las filas descartadas por formato para que el reporte descargable sea completo.
  invalidRows.value.forEach((r) =>
    results.value.push({
      row: r.row,
      key: r.key,
      ok: false,
      error: `Skipped: ${r.errors.join(' · ')}`,
    }),
  )
  results.value.sort((a, b) => a.row - b.row)
  stage.value = 'done'
}

async function downloadReport(): Promise<void> {
  reportLoading.value = true
  try {
    const blob = await usersService.downloadBulkReport(results.value)
    saveBlob(blob, `nova-users-${props.mode}-results-${fileStamp()}.xlsx`)
  } catch (error: any) {
    loadError.value = errorText(error, 'Could not generate the report.')
  } finally {
    reportLoading.value = false
  }
}

function finish(): void {
  if (changedOnServer) emit('changed')
  emit('close')
}

function requestClose(): void {
  if (stage.value === 'uploading') return
  if (stage.value === 'done') return finish()
  emit('close')
}
</script>

<style scoped>
.bulk {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-4);
}

.bulk--center {
  align-items: stretch;
  text-align: center;
  padding: var(--app-space-4) 0;
}

.bulk__step {
  display: flex;
  gap: var(--app-space-3);
  align-items: flex-start;
}

.bulk__step-body {
  flex: 1;
  min-width: 0;
}

.bulk__num {
  flex: none;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: var(--app-text-xs);
  font-weight: 600;
  background: rgb(var(--v-theme-primary));
  color: rgb(var(--v-theme-on-primary));
}

.bulk__step-title {
  font-weight: 600;
  font-size: var(--app-text-sm);
  margin-bottom: 4px;
}

.bulk__hint {
  margin: 0 0 var(--app-space-2);
  font-size: var(--app-text-sm);
  color: rgb(var(--v-theme-on-surface-variant));
}

.bulk__summary {
  display: flex;
  flex-wrap: wrap;
  gap: var(--app-space-2);
}

.bulk__table-wrap {
  max-height: 320px;
  overflow: auto;
  border: 1px solid rgb(var(--v-theme-outline-variant, 128, 128, 128));
  border-radius: var(--app-radius-md, 8px);
}

.bulk__col-row {
  width: 64px;
}

.bulk__error {
  color: rgb(var(--v-theme-error));
  overflow-wrap: anywhere;
}
</style>
