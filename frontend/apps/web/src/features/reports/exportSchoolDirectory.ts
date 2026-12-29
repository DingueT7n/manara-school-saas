import { api } from "../../shared/api/api";
import { download } from "./download";

export async function exportSchoolDirectory(filters: URLSearchParams) {
  const params = new URLSearchParams(filters);
  params.delete("page");
  params.delete("pageSize");
  const {data} = await api.get<Blob>("/reports/school-directory.xlsx", {params, responseType: "blob"});
  download(data, "school-directory.xlsx");
}
