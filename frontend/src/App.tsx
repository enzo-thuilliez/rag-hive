import { BrowserRouter, Link, Route, Routes } from "react-router";
import { Layout } from "./components/Layout";
import { AgentMapPage } from "./pages/AgentMapPage";
import { GridPage } from "./pages/GridPage";
import { QuestionPage } from "./pages/QuestionPage";
import { ResultsPage } from "./pages/ResultsPage";
import { ReviewListPage } from "./pages/ReviewListPage";
import { ReviewPage } from "./pages/ReviewPage";

/** Root component: routes inside the app shell. */
export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<GridPage />} />
          <Route path="runs/:runId/map" element={<AgentMapPage />} />
          <Route path="runs/:runId/results" element={<ResultsPage />} />
          <Route path="runs/:runId/questions/:questionId" element={<QuestionPage />} />
          <Route path="review" element={<ReviewListPage />} />
          <Route path="review/:documentId" element={<ReviewPage />} />
          <Route
            path="*"
            element={
              <section className="results-empty">
                <h1>Empty cell</h1>
                <p>There is no page at this address.</p>
                <Link to="/">Back to the grid</Link>
              </section>
            }
          />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
