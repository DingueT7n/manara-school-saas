import api, { type ViewerRequestConfig } from "../../../shared/api/api";
import type { Teacher, ProfileImageResponse } from "../../../shared/contracts/index";

type TeacherFields = Pick<Teacher, "name" | "phone" | "degree" | "position" | "memorization" | "salary" | "hireDate" | "status">;
export const teacherApi = {
  save: (id: string | undefined, payload: TeacherFields, config: ViewerRequestConfig) => id
    ? api.patch<Teacher>(`/teachers/${id}`, payload, config)
    : api.post<Teacher>("/teachers", payload, config),
  remove: (id: string) => api.delete(`/teachers/${id}`),
  uploadProfileImage: (id: string, data: FormData, config: ViewerRequestConfig) =>
    api.put<ProfileImageResponse>(`/teachers/${id}/profile-image`, data, config),
  resetProfileImage: (id: string) => api.delete<ProfileImageResponse>(`/teachers/${id}/profile-image`),
};
