import { http } from "@/lib/http";
import type { BulkMode, BulkParseResult } from "@/utils/usersBulk";
import type {
  BulkRowResult,
  CredentialsEmailResult,
  BulkUsersResult,
  CreateUserDto,
  UpdateUserDto,
  UserResponse,
  UsersQueryFilterDto,
  UsersQueryFilterResponse,
} from "@/types/auth";

/**
 * POST que devuelve un archivo. Con `responseType: "blob"` un error del servidor también llega
 * como Blob: se vuelve a leer como JSON para conservar el mensaje del backend
 * (400 "no users to edit", 403, etc.).
 */
async function postForBlob(url: string, body: unknown): Promise<Blob> {
  try {
    const { data } = await http.post<Blob>(url, body, { responseType: "blob" });
    return data;
  } catch (error: any) {
    const payload = error?.response?.data;
    if (payload instanceof Blob) {
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(await payload.text());
      } catch {
        /* no era JSON */
      }
      throw parsed || { message: "The download failed" };
    }
    throw payload || error;
  }
}

/** Debe coincidir con CREDENTIALS_EMAIL_MAX_USERS del auth API. */
export const CREDENTIALS_EMAIL_BATCH = 20;

export const usersService = {
  async getAllUsers(): Promise<UserResponse[]> {
    const { data } = await http.get<UserResponse[]>("/users");
    return data;
  },

  async getFilteredUsers(queryFilter: UsersQueryFilterDto) {
    try {
      console.log("[USERS] → POST", `${http.defaults.baseURL}/users/filter`, "payload:", JSON.parse(JSON.stringify(queryFilter)));
      const response = await http.post<UsersQueryFilterResponse>(
        "/users/filter",
        queryFilter,
      );
      const { data } = response;
      console.log("[USERS] ← status:", response.status, "| items:", data?.items?.length, "| meta:", data?.meta);
      console.log("[USERS] ← respuesta cruda:", data);
      return {
        data: data.items,
        meta: data.meta,
      };
    } catch (error: any) {
      console.error("[USERS] ✖ falló /users/filter", {
        status: error?.response?.status,
        data: error?.response?.data,
        message: error?.message,
        code: error?.code,
      });
      console.error("Error fetching users:", error);
      throw error;
    }
  },

  async createUser(payload: CreateUserDto): Promise<UserResponse> {
    try {
      const { data } = await http.post<UserResponse>("/users", payload);
      return data;
    } catch (error: any) {
      throw error.response?.data || error;
    }
  },

  /** Alta masiva: cada fila se procesa de forma independiente en el servidor. */
  async bulkCreate(rows: Array<Record<string, any>>): Promise<BulkUsersResult> {
    try {
      const { data } = await http.post<BulkUsersResult>("/users/bulk", { rows });
      return data;
    } catch (error: any) {
      throw error.response?.data || error;
    }
  },

  /** Edición masiva por employee_number. */
  async bulkUpdate(rows: Array<Record<string, any>>): Promise<BulkUsersResult> {
    try {
      const { data } = await http.patch<BulkUsersResult>("/users/bulk", { rows });
      return data;
    } catch (error: any) {
      throw error.response?.data || error;
    }
  },

  // ── Excel generado por el backend: el front solo sube y descarga ──────────

  /** Plantilla .xlsx (vacía en `create`; precargada con los usuarios filtrados en `update`). */
  async downloadBulkTemplate(
    mode: BulkMode,
    filter?: Omit<UsersQueryFilterDto, "page" | "limit">,
  ): Promise<Blob> {
    return postForBlob("/users/bulk/template", { mode, filter });
  },

  /** Reporte de usuarios con los filtros del listado. */
  async exportUsers(
    filter: Omit<UsersQueryFilterDto, "page" | "limit">,
  ): Promise<Blob> {
    return postForBlob("/users/export", filter);
  },

  /** Resultado de una carga masiva en .xlsx. */
  async downloadBulkReport(results: BulkRowResult[]): Promise<Blob> {
    return postForBlob("/users/bulk/report", { results });
  },

  /** El backend lee y valida el .xlsx sin guardar nada; devuelve las filas para revisarlas. */
  async parseBulkFile(mode: BulkMode, file: File): Promise<BulkParseResult> {
    const form = new FormData();
    form.append("file", file);
    try {
      const { data } = await http.post<BulkParseResult>("/users/bulk/parse", form, {
        params: { mode },
      });
      return data;
    } catch (error: any) {
      throw error.response?.data || error;
    }
  },

  /** Restablece la contraseña del usuario a la inicial por defecto (admin / super_admin). */
  async resetPassword(id: string): Promise<void> {
    try {
      await http.post(`/users/${id}/reset-password`);
    } catch (error: any) {
      throw error.response?.data || error;
    }
  },

  /**
   * Restablece la contraseña por defecto y envía por correo employee number + contraseña.
   * El backend admite máx. CREDENTIALS_EMAIL_BATCH usuarios por petición (admin / super_admin).
   */
  async sendCredentialsEmail(userIds: string[]): Promise<CredentialsEmailResult> {
    try {
      const { data } = await http.post<CredentialsEmailResult>("/users/credentials-email", { userIds });
      return data;
    } catch (error: any) {
      throw error.response?.data || error;
    }
  },

  async deleteUser(id: string): Promise<void> {
    try {
      await http.delete(`/users/${id}`);
    } catch (error: any) {
      throw error.response?.data || error;
    }
  },

  async switchStatus(uuid: string, activate: boolean): Promise<UserResponse> {
    try {
      const { data } = await http.patch<UserResponse>(`/users/${uuid}`, {
        isActive: activate,
      });
      return data;
    } catch (error: any) {
      throw error.response?.data || error;
    }
  },

  async getOneUser(id: string): Promise<UserResponse | undefined> {
    try {
      const { data } = await http.get<UserResponse>(`/users/${id}`);
      return data;
    } catch (error: any) {
      console.error("Error fetching user:", error);
      throw error;
    }
  },

  async updateUser(uuid: string, payload: UpdateUserDto): Promise<UserResponse> {
    try {
      const { data } = await http.patch<UserResponse>(`/users/${uuid}`, payload);
      return data;
    } catch (error: any) {
      throw error.response?.data || error;
    }
  },

  /** Valida la contraseña del módulo de permisos (la guarda el servidor en una variable de entorno). */
  async unlockPermissions(
    password: string,
  ): Promise<{ token: string; expiresAt: string }> {
    try {
      const { data } = await http.post<{ token: string; expiresAt: string }>(
        "/users/permissions/unlock",
        { password },
      );
      return data;
    } catch (error: any) {
      throw error.response?.data || error;
    }
  },

  /** Solo super_admin. Reemplaza la lista COMPLETA de vistas permitidas del usuario. */
  async setViewPermissions(
    uuid: string,
    viewPermissions: string[],
    unlockToken = "",
  ): Promise<{ id: string; viewPermissions: string[] }> {
    try {
      const { data } = await http.put<{ id: string; viewPermissions: string[] }>(
        `/users/${uuid}/view-permissions`,
        { viewPermissions },
        unlockToken ? { headers: { "x-permissions-unlock": unlockToken } } : undefined,
      );
      return data;
    } catch (error: any) {
      throw error.response?.data || error;
    }
  },
};
