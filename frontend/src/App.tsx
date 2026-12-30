import { lazy, Suspense, useEffect } from "react";
import { BrowserRouter, Route, Routes } from "react-router";
import { BackendProvider } from "./backend/BackendProvider";
import { PageBoundary } from "./components/CrashBoundary";
import { Layout } from "./components/Layout";
import { GridPage } from "./pages/GridPage";
import { NotFoundPage } from "./pages/NotFoundPage";

const load = {
  map: () => import("./pages/AgentMapPage"),
  results: () => import("./pages/ResultsPage"),
  question: () => import("./pages/QuestionPage"),
  reviews: () => import("./pages/ReviewListPage"),
  review: () => import("./pages/ReviewPage"),
};

const AgentMapPage = lazy(async () => ({ default: (await load.map()).AgentMapPage }));
const ResultsPage = lazy(async () => ({ default: (await load.results()).ResultsPage }));
const QuestionPage = lazy(async () => ({ default: (await load.question()).QuestionPage }));
const ReviewListPage = lazy(async () => ({ default: (await load.reviews()).ReviewListPage }));
const ReviewPage = lazy(async () => ({ default: (await load.review()).ReviewPage }));

/** Root component: routes inside the app shell. */
export function App() {
  // Fetch the other pages once the first one is on screen, so that opening them is instant.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      // A page that can't be fetched now is asked for again when it is opened.
      for (const page of Object.values(load)) page().catch(() => undefined);
    }, 1500);
    return () => {
      window.clearTimeout(timer);
    };
  }, []);

  return (
    <BackendProvider>
      <BrowserRouter>
        {/* Around the shell on purpose: the current page stays until the next one is there. */}
        <Suspense>
          <Routes>
            <Route element={<Layout />}>
              <Route element={<PageBoundary />}>
                <Route index element={<GridPage />} />
                <Route path="runs/:runId/map" element={<AgentMapPage />} />
                <Route path="runs/:runId/results" element={<ResultsPage />} />
                <Route path="runs/:runId/questions/:questionId" element={<QuestionPage />} />
                <Route path="review" element={<ReviewListPage />} />
                <Route path="review/:documentId" element={<ReviewPage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Route>
            </Route>
          </Routes>
        </Suspense>
      </BrowserRouter>
    </BackendProvider>
  );
}
