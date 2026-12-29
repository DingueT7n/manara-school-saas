import api, { type ViewerRequestConfig } from "../../../shared/api/api";
import type { Student, StudentStatus, StudentCardDocument, StudentCardPage, ProfileImageResponse,
  SaveStudentAcademicRecord } from "../../../shared/contracts/index";

type StudentFields = Pick<Student, "firstName" | "lastName" | "dob" | "birthPlace" | "sex" |
  "quranLevelId" | "schoolLevelId" | "groupId" | "guardian" | "phone" | "address" |
  "fatherJob" | "motherName" | "motherJob" | "motherStatus" | "siblingsCount" |
  "parentSpaceRegistered" | "healthStatus" | "status"> & {
    clearSchoolLevel?: boolean; academicRecord?: SaveStudentAcademicRecord;
  };
export const studentApi = {
  save: (id: string | undefined, payload: StudentFields, config: ViewerRequestConfig) => id
    ? api.patch<Student>(`/students/${id}`, payload, config)
    : api.post<Student>("/students", payload, config),
  remove: (id: string) => api.delete(`/students/${id}`),
  setStatus: (id: string, status: StudentStatus) => api.patch(`/students/${id}`, { status }),
  uploadProfileImage: (id: string, data: FormData, config?: ViewerRequestConfig) =>
    api.put<ProfileImageResponse>(`/students/${id}/profile-image`, data, config),
  resetProfileImage: (id: string) => api.delete<ProfileImageResponse>(`/students/${id}/profile-image`),
  card: (id: string, config: ViewerRequestConfig) => api.get<StudentCardDocument>(`/students/${id}/card`, config),
  cards: (filters: URLSearchParams, config: ViewerRequestConfig) => api.get<StudentCardPage>(`/students/cards?${filters.toString()}`, config),
  saveAcademicRecord: (id: string, recordId: string | undefined, payload: SaveStudentAcademicRecord) => recordId
    ? api.put(`/students/${id}/academic-records/${recordId}`, payload)
    : api.post(`/students/${id}/academic-records`, payload),
  removeAcademicRecord: (id: string, recordId: string) => api.delete(`/students/${id}/academic-records/${recordId}`),
};
