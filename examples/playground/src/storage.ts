import {
  validateDashboardRecords,
  type DashboardStore,
} from "@data-wysiwyg/document";

export function createHttpDashboardStore(
  base = "/api/dashboards",
): DashboardStore {
  async function request(path: string, init?: RequestInit) {
    const response = await fetch(path, init);
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw new Error(
        result.error ?? `Dashboard request failed (${response.status})`,
      );
    }
    return response;
  }
  const url = (id: string) => `${base}/${encodeURIComponent(id)}`;
  return {
    async list() {
      return (await request(base)).json();
    },
    async load(id) {
      const response = await fetch(url(id));
      if (response.status === 404) return null;
      if (!response.ok)
        throw new Error(`Dashboard load failed (${response.status})`);
      return validateDashboardRecords(await response.json());
    },
    async save(records) {
      await request(url(records.dashboard.id), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validateDashboardRecords(records)),
      });
    },
    async delete(id) {
      await request(url(id), { method: "DELETE" });
    },
  };
}
