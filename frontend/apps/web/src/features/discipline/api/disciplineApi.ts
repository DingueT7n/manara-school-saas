import api from "../../../shared/api/api";
import type { DisciplineRecord } from "../../../shared/contracts/index";
type RecordFields = Pick<DisciplineRecord, "occurredOn" | "punishment" | "method" | "reason" | "sessionId" | "notes">;
export const disciplineApi = {
  save: (id: string | undefined, studentId: string, payload: RecordFields) => id
    ? api.patch(`/discipline-records/${id}`, payload) : api.post("/discipline-records", { studentId, ...payload }),
  remove: (id: string) => api.delete(`/discipline-records/${id}`),
};
