import api from "../../../shared/api/api";
import type { Fee, FeeStatus } from "../../../shared/contracts/index";
type FeeFields = Pick<Fee, "studentId" | "month" | "amount" | "payDate" | "method" | "status">;
export const feeApi = {
  create: (payload: FeeFields) => api.post("/fees", payload),
  setStatus: (id: string, status: FeeStatus, payDate: string | null) => api.patch(`/fees/${id}`, { status, payDate }),
  remove: (id: string) => api.delete(`/fees/${id}`),
};
