import { BrowserRouter, Route, Routes } from "react-router";
import { BackendProvider } from "./backend/BackendProvider";
import { Layout } from "./components/Layout";
import { AgentMapPage } from "./pages/AgentMapPage";
import { GridPage } from "./pages/GridPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { QuestionPage } from "./pages/QuestionPage";
import { ResultsPage } from "./pages/ResultsPage";
import { ReviewListPage } from "./pages/ReviewListPage";
import { ReviewPage } from "./pages/ReviewPage";

/** Root component: routes inside the app shell. */
export function App() {
  return (
    <BackendProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<GridPage />} />
            <Route path="runs/:runId/map" element={<AgentMapPage />} />
            <Route path="runs/:runId/results" element={<ResultsPage />} />
            <Route path="runs/:runId/questions/:questionId" element={<QuestionPage />} />
            <Route path="review" element={<ReviewListPage />} />
            <Route path="review/:documentId" element={<ReviewPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </BackendProvider>
  );
}
