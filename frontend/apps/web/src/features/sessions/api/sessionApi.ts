import api from "../../../shared/api/api";
import type { Session, QuranTargetInput } from "../../../shared/contracts/index";
export type SessionFields = Pick<Session, "groupId" | "day" | "startTime" | "period" | "durationMin" | "sessionSubjectId" | "subject" | "surah" | "fromAya" | "toAya" | "mtnName" | "notes"> & { teacherId?: string | null; quranTargets: QuranTargetInput[] };
export const sessionApi = {
  save: (id: string | undefined, payload: SessionFields) => id
    ? api.patch(`/sessions/${id}`, payload) : api.post("/sessions", payload),
  remove: (id: string) => api.delete(`/sessions/${id}`),
};
