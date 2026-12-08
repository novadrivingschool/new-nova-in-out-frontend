<!--
  src/components/Users/DeviceLogViewerDialog.vue

  Visor de un log del NIO de escritorio ya sincronizado. Filtra por nivel, categoría, sesión (b=) y texto.
  Las horas se muestran en hora de Chicago (el log guarda UTC).
-->
<template>
  <BaseDialog
    :title="title"
    :show="!!file"
    :width="1100"
    :loading="loading"
    @close="$emit('close')"
  >
    <template #dialog-body>
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-3" :text="error.message">
        <template v-if="error.code === 'LOG_TOO_LARGE'" #append>
          <v-btn size="small" variant="text" prepend-icon="mdi-open-in-new" @click="openRaw">Open raw</v-btn>
        </template>
      </v-alert>

      <template v-if="parsed">
        <div class="viewer__filters mb-3">
          <v-chip-group v-model="levels" multiple filter>
            <v-chip value="ERROR" color="error" variant="tonal" size="small">ERROR</v-chip>
            <v-chip value="WARN" color="warning" variant="tonal" size="small">WARN</v-chip>
            <v-chip value="INFO" color="info" variant="tonal" size="small">INFO</v-chip>
          </v-chip-group>

          <v-row dense>
            <v-col cols="12" md="4">
              <v-text-field
                v-model="q"
                label="Search"
                density="compact"
                hide-details
                clearable
                prepend-inner-icon="mdi-magnify"
              />
            </v-col>
            <v-col cols="12" md="4">
              <v-select
                v-model="selCats"
                :items="parsed.cats"
                label="Category"
                density="compact"
                hide-details
                multiple
                chips
                closable-chips
                clearable
              />
            </v-col>
            <v-col cols="12" md="4">
              <v-select
                v-model="selBoot"
                :items="bootItems"
                item-title="title"
                item-value="value"
                label="Session (app start)"
                density="compact"
                hide-details
                clearable
              />
            </v-col>
          </v-row>
        </div>

        <div class="viewer__meta mb-2">
          <span>
            Showing {{ visible.length.toLocaleString() }} of {{ filtered.length.toLocaleString() }} matching
            ({{ parsed.entries.length.toLocaleString() }} lines). Times in Chicago (CT).
          </span>
          <span v-if="filtered.length > MAX_ROWS" class="text-warning">
            Only the first {{ MAX_ROWS.toLocaleString() }} are shown — narrow the filters.
          </span>
        </div>

        <div class="viewer__lines">
          <div v-for="e in visible" :key="e.idx" class="viewer__line" :class="`viewer__line--${e.level.toLowerCase()}`">
            <span class="viewer__time">{{ chicagoTime(e.iso) }}</span>
            <span class="viewer__level">{{ e.level }}</span>
            <span class="viewer__cat">[{{ e.cat }}]</span>
            <span class="viewer__msg">{{ e.msg }}</span>
          </div>
          <div v-if="!visible.length" class="viewer__empty">No lines match the filters.</div>
        </div>
      </template>
    </template>

    <template #dialog-actions>
      <v-btn variant="text" prepend-icon="mdi-content-copy" :disabled="!visible.length" @click="copyVisible">
        Copy visible
      </v-btn>
      <v-spacer />
      <v-btn variant="text" @click="$emit('close')">Close</v-btn>
    </template>
  </BaseDialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import BaseDialog from '@/components/common/BaseDialog.vue'
import { deviceLogsService, toDeviceLogsError } from '@/services/deviceLogs.service'
import type { DeviceLogFile, DeviceLogsError } from '@/types/deviceLogs'
import { chicagoDateTime, chicagoTime, filterEntries, parseLog, type ParsedLog } from '@/utils/deviceLogParser'

const MAX_ROWS = 2000

const props = defineProps<{ file: DeviceLogFile | null }>()
defineEmits<{ (e: 'close'): void }>()

const loading = ref(false)
const error = ref<DeviceLogsError | null>(null)
const parsed = ref<ParsedLog | null>(null)

const levels = ref<string[]>(['ERROR', 'WARN', 'INFO'])
const q = ref<string | null>('')
const selCats = ref<string[]>([])
const selBoot = ref<string | null>(null)

const title = computed(() =>
  props.file
    ? `Log ${props.file.log_date} · device ${props.file.device_id.slice(0, 8)}${props.file.employee_number ? ` · ${props.file.employee_number}` : ''}`
    : 'Log',
)

const bootItems = computed(() =>
  (parsed.value?.boots ?? []).map((b) => ({
    value: b.id,
    title: `${b.id} · ${chicagoDateTime(b.first)} · ${b.count} lines`,
  })),
)

const filtered = computed(() =>
  parsed.value
    ? filterEntries(parsed.value.entries, {
        levels: levels.value,
        cats: selCats.value,
        boot: selBoot.value,
        q: q.value ?? '',
      })
    : [],
)
const visible = computed(() => filtered.value.slice(0, MAX_ROWS))

async function load(f: DeviceLogFile | null): Promise<void> {
  parsed.value = null
  error.value = null
  levels.value = ['ERROR', 'WARN', 'INFO']
  q.value = ''
  selCats.value = []
  selBoot.value = null
  if (!f) return
  loading.value = true
  try {
    parsed.value = parseLog(await deviceLogsService.getContent(f.id))
  } catch (e) {
    error.value = toDeviceLogsError(e)
  } finally {
    loading.value = false
  }
}

watch(() => props.file, load, { immediate: true })

async function openRaw(): Promise<void> {
  if (!props.file) return
  try {
    window.open(await deviceLogsService.getUrl(props.file.id), '_blank', 'noopener')
  } catch (e) {
    error.value = toDeviceLogsError(e)
  }
}

async function copyVisible(): Promise<void> {
  const text = visible.value
    .map((e) => `${chicagoTime(e.iso)} ${e.level} [${e.cat}] ${e.msg}`)
    .join('\n')
  try { await navigator.clipboard.writeText(text) } catch { /* sin permiso de portapapeles */ }
}
</script>

<style scoped>
.viewer__meta { display: flex; flex-wrap: wrap; gap: 12px; font-size: 12px; opacity: 0.8; }
.viewer__lines {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  line-height: 1.5;
  max-height: 55vh;
  overflow: auto;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 6px;
  padding: 6px 8px;
}
.viewer__line { display: flex; gap: 8px; align-items: baseline; white-space: pre-wrap; word-break: break-word; }
.viewer__time { flex: none; opacity: 0.65; }
.viewer__level { flex: none; width: 44px; font-weight: 600; }
.viewer__cat { flex: none; opacity: 0.8; }
.viewer__msg { min-width: 0; }
.viewer__line--error .viewer__level, .viewer__line--error .viewer__msg { color: rgb(var(--v-theme-error)); }
.viewer__line--warn .viewer__level { color: rgb(var(--v-theme-warning)); }
.viewer__empty { padding: 12px; opacity: 0.7; }
</style>
