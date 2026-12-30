import { useBackend } from "../backend/context";

const LABEL = { starting: "Starting", up: "Awake", lost: "Lost" } as const;

/** Header note showing whether the backend answers. */
export function HealthBadge() {
  const { status, version } = useBackend();
  return (
    <span
      role="status"
      title={version === null ? "Backend" : `Backend version ${version}`}
      className={`health health-${status}`}
    >
      <span className="sr-only">Backend: </span>
      {LABEL[status]}
    </span>
  );
}
