import api from "../../../shared/api/api";
import type { Group, GroupTeacherAssignment } from "../../../shared/contracts/index";
export type GroupFields = Pick<Group, "name" | "level" | "room" | "sessPerWeek" | "scheduleTime"> & { teacherId?: string | null; teachers?: Omit<GroupTeacherAssignment, "teacherName">[] };
export const groupApi = {
  save: (id: string | undefined, payload: GroupFields) => id
    ? api.patch(`/groups/${id}`, payload) : api.post("/groups", payload),
  remove: (id: string) => api.delete(`/groups/${id}`),
};
