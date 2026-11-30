<!--
  src/components/Users/SendCredentialsDialog.vue

  Envía por correo el employee number y la contraseña por defecto a uno o varios usuarios.
    1. confirmar  →  2. envío por lotes (el auth API admite CREDENTIALS_EMAIL_BATCH por petición)  →  3. resultado por usuario.
  Cada envío restablece la contraseña del usuario a la inicial: así lo que dice el correo siempre es cierto.
-->
<template>
  <BaseDialog
    :show="show"
    :title="title"
    :width="720"
    :persistent="stage === 'sending'"
    @close="requestClose"
  >
    <template #dialog-body>
      <!-- ── 1. Confirmación ─────────────────────────────────────── -->
      <div v-if="stage === 'confirm'">
        <p class="text-body-1 mb-3">
          <strong>{{ targets.length }}</strong>
          {{ targets.length === 1 ? 'user' : 'users' }} will receive an email with their
          <strong>employee number</strong> and the <strong>default password</strong>.
        </p>
        <v-alert type="warning" variant="tonal" density="compact" class="mb-3">
          Each password is reset to the default before sending. Anyone who had changed their
          password will lose it.
        </v-alert>
        <p class="text-body-2 text-medium-emphasis mb-1">
          Inactive users and users without an email are skipped.
        </p>
        <div v-if="targets.length <= 8" class="d-flex flex-wrap ga-1 mt-2">
          <v-chip v-for="t in targets" :key="t.id" size="small" variant="tonal">{{ t.label }}</v-chip>
        </div>
      </div>

      <!-- ── 2. Enviando ────────────────────────────────────────── -->
      <div v-else-if="stage === 'sending'">
        <p class="text-body-1 mb-3">Sending emails… do not close this window.</p>
        <v-progress-linear :model-value="progress" height="10" rounded color="primary" />
        <p class="text-caption text-medium-emphasis mt-2">{{ processed }} / {{ targets.length }}</p>
      </div>

      <!-- ── 3. Resultado ───────────────────────────────────────── -->
      <div v-else>
        <div class="d-flex flex-wrap ga-2 mb-3">
          <v-chip color="success" variant="tonal">Sent: {{ counts.sent }}</v-chip>
          <v-chip color="warning" variant="tonal">Skipped: {{ counts.skipped }}</v-chip>
          <v-chip color="error" variant="tonal">Failed: {{ counts.failed }}</v-chip>
          <v-chip v-if="notProcessed" variant="tonal">Not processed: {{ notProcessed }}</v-chip>
        </div>

        <v-alert v-if="fatalError" type="error" variant="tonal" density="compact" class="mb-3">
          {{ fatalError }}
        </v-alert>

        <v-table v-if="problemRows.length" density="compact" class="credentials__table">
          <thead>
            <tr><th>Employee #</th><th>Email</th><th>Status</th><th>Reason</th></tr>
          </thead>
          <tbody>
            <tr v-for="r in problemRows" :key="r.userId">
              <td>{{ r.employeeNumber ?? '—' }}</td>
              <td class="text-truncate credentials__email">{{ r.email ?? '—' }}</td>
              <td>
                <v-chip size="x-small" variant="tonal" :color="r.status === 'failed' ? 'error' : 'warning'">
                  {{ r.status }}
                </v-chip>
              </td>
              <td>{{ r.reason }}</td>
            </tr>
          </tbody>
        </v-table>
        <p v-else-if="!fatalError" class="text-body-2">All emails were sent.</p>
      </div>
    </template>

    <template #dialog-actions>
      <template v-if="stage === 'confirm'">
        <v-btn variant="text" @click="requestClose">Cancel</v-btn>
        <v-btn color="primary" variant="flat" prepend-icon="mdi-email-fast-outline" @click="start">
          Send {{ targets.length }} {{ targets.length === 1 ? 'email' : 'emails' }}
        </v-btn>
      </template>
      <template v-else-if="stage === 'done'">
        <v-btn color="primary" variant="flat" @click="requestClose">Close</v-btn>
      </template>
    </template>
  </BaseDialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import BaseDialog from '@/components/common/BaseDialog.vue'
import { CREDENTIALS_EMAIL_BATCH, usersService } from '@/services/users.service'
import type { CredentialsEmailItemResult, CredentialsTarget } from '@/types/auth'

const props = defineProps<{ show: boolean; targets: CredentialsTarget[] }>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'finished'): void }>()

type Stage = 'confirm' | 'sending' | 'done'
const stage = ref<Stage>('confirm')
const results = ref<CredentialsEmailItemResult[]>([])
const processed = ref(0)
const fatalError = ref('')

const title = computed(() =>
  props.targets.length === 1 ? 'Send credentials' : 'Send credentials by email',
)
const progress = computed(() =>
  props.targets.length ? Math.round((processed.value / props.targets.length) * 100) : 0,
)
const counts = computed(() => ({
  sent: results.value.filter((r) => r.status === 'sent').length,
  skipped: results.value.filter((r) => r.status === 'skipped').length,
  failed: results.value.filter((r) => r.status === 'failed').length,
}))
const notProcessed = computed(() => Math.max(0, props.targets.length - results.value.length))
const problemRows = computed(() => results.value.filter((r) => r.status !== 'sent'))

// Cada vez que se abre el diálogo se parte de cero.
watch(
  () => props.show,
  (open) => {
    if (!open) return
    stage.value = 'confirm'
    results.value = []
    processed.value = 0
    fatalError.value = ''
  },
)

/** Mensaje legible de un error del auth API (Nest: `message` string o arreglo). */
function errorMessage(error: any): string {
  const m = error?.message
  if (Array.isArray(m)) return m.join(', ')
  return typeof m === 'string' && m ? m : 'Could not send the emails. Please try again.'
}

async function start(): Promise<void> {
  stage.value = 'sending'
  const ids = props.targets.map((t) => t.id)
  try {
    for (let i = 0; i < ids.length; i += CREDENTIALS_EMAIL_BATCH) {
      const batch = ids.slice(i, i + CREDENTIALS_EMAIL_BATCH)
      const res = await usersService.sendCredentialsEmail(batch)
      results.value.push(...res.results)
      processed.value += batch.length
    }
  } catch (error: any) {
    // Se detiene: un 503 (email service sin configurar) o un 403 se repetirían en cada lote.
    console.error('[USERS][credentials-email] error:', error)
    fatalError.value = `${errorMessage(error)} The remaining users were not processed.`
  } finally {
    stage.value = 'done'
    emit('finished')
  }
}

function requestClose(): void {
  if (stage.value === 'sending') return
  emit('close')
}
</script>

<style scoped>
.credentials__table { max-height: 18rem; overflow-y: auto; }
.credentials__email { max-width: 14rem; }
</style>
