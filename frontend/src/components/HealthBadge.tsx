import { useHealth } from "../hooks/useHealth";

/** Header note showing whether the backend answers `/api/health`. */
export function HealthBadge() {
  const health = useHealth();
  const label =
    health.status === "ok"
      ? `API v${health.health.version}`
      : health.status === "error"
        ? "API offline"
        : "Checking API";

  return (
    <span
      role="status"
      title={health.status === "error" ? health.message : undefined}
      className={`health health-${health.status}`}
    >
      {label}
    </span>
  );
}
