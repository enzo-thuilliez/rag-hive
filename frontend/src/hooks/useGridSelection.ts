import { useMemo } from "react";
import { useSearchParams } from "react-router";
import { selectionFromParams, type GridSelection } from "../lib/grid";

/** The component selection held in the URL, so every page of a run and any shared link agree. */
export function useGridSelection(): GridSelection {
  const [params] = useSearchParams();
  return useMemo(() => selectionFromParams(params), [params]);
}
