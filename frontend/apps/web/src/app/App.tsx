import { lazy } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Layout } from "./layout/Layout";
import { ProtectedRoute, RoleRoute } from "./routing/RouteGuards";
import { RouteBoundary } from "./routing/RouteBoundary";
import { useGlobalTableSorting } from "../shared/hooks/useGlobalTableSorting";
import Landing from "../features/landing/pages/Landing";

const Dashboard = lazy(() => import("../features/dashboard/pages/Dashboard"));
const Students = lazy(() => import("../features/students/pages/Students"));
const StudentDetail = lazy(() => import("../features/students/pages/StudentDetail"));
const Teachers = lazy(() => import("../features/teachers/pages/Teachers"));
const Groups = lazy(() => import("../features/groups/pages/Groups"));
const Sessions = lazy(() => import("../features/sessions/pages/Sessions"));
const Schedule = lazy(() => import("../features/sessions/pages/Schedule"));
const Attendance = lazy(() => import("../features/attendance/pages/Attendance"));
const Quran = lazy(() => import("../features/quran/pages/Quran"));
const Exams = lazy(() => import("../features/exams/pages/Exams"));
const ExamScores = lazy(() => import("../features/exams/pages/ExamScores"));
const Fees = lazy(() => import("../features/fees/pages/Fees"));
const Settings = lazy(() => import("../features/settings/pages/Settings"));
const AuditLog = lazy(() => import("../features/audit/pages/AuditLog"));
const Login = lazy(() => import("../features/identity/pages/Login"));
const SelectTenant = lazy(() => import("../features/identity/pages/SelectTenant"));
const ForgotPassword = lazy(() => import("../features/identity/pages/ForgotPassword"));
const ResetPassword = lazy(() => import("../features/identity/pages/ResetPassword"));
const Discipline = lazy(() => import("../features/discipline/pages/Discipline"));
const StudentDiscipline = lazy(() => import("../features/discipline/pages/StudentDiscipline"));
const StudentAttendanceHistory = lazy(() => import("../features/attendance/pages/StudentAttendanceHistory"));

export default function App() {
  useGlobalTableSorting();
  const location = useLocation();

  return (
    <RouteBoundary resetKey={location.pathname}>
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<Login />} />
      <Route path="/select-tenant" element={<SelectTenant />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />

      <Route
        element={(
          <ProtectedRoute>
            <Layout />
          </ProtectedRoute>
        )}
      >
        <Route path="dashboard" element={<Dashboard />} />
        <Route path="students" element={<Students />} />
        <Route path="students/:id" element={<StudentDetail />} />
        <Route path="teachers" element={<RoleRoute allowed={["admin", "teacher", "viewer"]}><Teachers /></RoleRoute>} />
        <Route path="groups" element={<Groups />} />
        <Route path="sessions" element={<Sessions />} />
        <Route path="schedule" element={<Schedule />} />
        <Route path="attendance" element={<Attendance />} />
        <Route path="quran" element={<Quran />} />
        <Route path="exams" element={<Exams />} />
        <Route path="examscores" element={<ExamScores />} />
        <Route path="fees" element={<RoleRoute allowed={["admin", "teacher", "viewer"]}><Fees /></RoleRoute>} />
        <Route path="discipline" element={<RoleRoute allowed={["admin", "teacher"]}><Discipline /></RoleRoute>} />
        <Route path="my-discipline" element={<RoleRoute allowed={["student"]}><StudentDiscipline /></RoleRoute>} />
        <Route path="my-attendance" element={<RoleRoute allowed={["student"]}><StudentAttendanceHistory /></RoleRoute>} />
        <Route path="audit" element={<RoleRoute allowed={["admin"]}><AuditLog /></RoleRoute>} />
        <Route path="settings" element={<Settings />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </RouteBoundary>
  );
}