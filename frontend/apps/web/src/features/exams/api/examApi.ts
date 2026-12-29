import api from "../../../shared/api/api";
import type { Exam } from "../../../shared/contracts/index";
export type ExamFields = Pick<Exam, "title" | "type" | "groupId" | "examDate" | "maxScore">;
export const examApi = {
  save: (id: string | undefined, payload: ExamFields) => id
    ? api.patch(`/exams/${id}`, payload) : api.post("/exams", payload),
  remove: (id: string) => api.delete(`/exams/${id}`),
};
