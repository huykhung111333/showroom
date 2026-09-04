import { useId } from "react";
import { Activity, Box, Image as ImageIcon, ImageOff, Sun } from "lucide-react";
import { useTranslation } from "react-i18next";
import { StatusBadge } from "./AdminCommon";

const CHART_WIDTH = 720;
const CHART_HEIGHT = 154;
const CHART_LEFT = 26;
const CHART_RIGHT = 18;
const CHART_TOP = 14;
const CHART_BOTTOM = 28;

export function OperationsPulse({ pulse }) {
  const { t, i18n } = useTranslation("admin");
  const rawId = useId();
  const gradientId = `ops-pulse-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const days = pulse?.days ?? [];
  const maxValue = Math.max(1, pulse?.maxDailyTotal ?? 0);
  const totalPoints = buildChartPoints(days, "total", maxValue);
  const failurePoints = buildChartPoints(days, "failures", maxValue);
  const areaPath = buildAreaPath(totalPoints);
  const dayFormatter = new Intl.DateTimeFormat(i18n.resolvedLanguage ?? i18n.language, { weekday: "short" });

  return (
    <section className="admin-card admin-ops-panel admin-ops-panel--pulse">
      <div className="admin-card-header">
        <div>
          <h2>{t("opsOverview.activityPulseHeading")}</h2>
          <p>{t("opsOverview.activityPulseTagline")}</p>
        </div>
        <span className="admin-ops-period-chip">{t("opsOverview.lastSevenDays")}</span>
      </div>

      <div className="admin-ops-pulse-summary" aria-label={t("opsOverview.activityPulseAriaLabel", {
        total: pulse?.total ?? 0,
        successes: pulse?.successes ?? 0,
        failures: pulse?.failures ?? 0,
      })}>
        <span><i className="admin-ops-legend-dot admin-ops-legend-dot--success" />{t("opsOverview.successfulEvents", { count: pulse?.successes ?? 0 })}</span>
        <span><i className="admin-ops-legend-dot admin-ops-legend-dot--failure" />{t("opsOverview.failedEvents", { count: pulse?.failures ?? 0 })}</span>
      </div>

      <div className="admin-ops-pulse-chart">
        <svg
          viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
          role="img"
          aria-label={t("opsOverview.activityPulseAriaLabel", {
            total: pulse?.total ?? 0,
            successes: pulse?.successes ?? 0,
            failures: pulse?.failures ?? 0,
          })}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" className="admin-ops-pulse-gradient admin-ops-pulse-gradient--start" />
              <stop offset="100%" className="admin-ops-pulse-gradient admin-ops-pulse-gradient--end" />
            </linearGradient>
          </defs>
          {[0, 1, 2, 3].map((line) => {
            const y = CHART_TOP + ((CHART_HEIGHT - CHART_TOP - CHART_BOTTOM) * line) / 3;
            return <line key={line} className="admin-ops-pulse-gridline" x1={CHART_LEFT} x2={CHART_WIDTH - CHART_RIGHT} y1={y} y2={y} />;
          })}
          {areaPath && <path className="admin-ops-pulse-area" d={areaPath} fill={`url(#${gradientId})`} />}
          {totalPoints.length > 0 && <polyline className="admin-ops-pulse-line" points={toPolyline(totalPoints)} />}
          {failurePoints.length > 0 && <polyline className="admin-ops-pulse-line admin-ops-pulse-line--failure" points={toPolyline(failurePoints)} />}
          {totalPoints.map((point, index) => (
            <g key={days[index]?.date}>
              <circle className="admin-ops-pulse-point" cx={point.x} cy={point.y} r="3.5">
                <title>{t("opsOverview.activityDayAriaLabel", {
                  date: formatPulseDate(days[index]?.timestamp, i18n.resolvedLanguage ?? i18n.language),
                  total: days[index]?.total ?? 0,
                  failures: days[index]?.failures ?? 0,
                })}</title>
              </circle>
              <text className="admin-ops-pulse-axis-label" x={point.x} y={CHART_HEIGHT - 10} textAnchor="middle">
                {dayFormatter.format(new Date(days[index]?.timestamp))}
              </text>
            </g>
          ))}
        </svg>
        {(pulse?.total ?? 0) === 0 && (
          <div className="admin-ops-chart-empty">
            <Activity size={18} aria-hidden="true" />
            <span>{t("opsOverview.noActivityInPeriod")}</span>
          </div>
        )}
      </div>
    </section>
  );
}

export function ReadinessGauge({ readiness }) {
  const { t } = useTranslation("admin");
  const score = readiness?.score;
  const displayedScore = score ?? 0;
  const tone = readiness?.tone ?? "neutral";
  const ariaLabel = score === null || score === undefined
    ? t("opsOverview.readinessUnavailable")
    : t("opsOverview.readinessAriaLabel", { score, ready: readiness.ready, total: readiness.total });

  return (
    <div className={`admin-ops-gauge admin-ops-gauge--${tone}`}>
      <div className="admin-ops-gauge__visual">
        <svg viewBox="0 0 120 120" role="img" aria-label={ariaLabel}>
          <circle className="admin-ops-gauge__track" cx="60" cy="60" r="46" pathLength="100" />
          <circle
            className="admin-ops-gauge__value"
            cx="60"
            cy="60"
            r="46"
            pathLength="100"
            strokeDasharray={`${displayedScore} ${100 - displayedScore}`}
          />
        </svg>
        <span className="admin-ops-gauge__number">{score === null || score === undefined ? "—" : `${score}%`}</span>
      </div>
      <div className="admin-ops-gauge__copy">
        <strong>{t("opsOverview.readinessScore")}</strong>
        <span>{readiness?.total
          ? t("opsOverview.readyOfTotal", { ready: readiness.ready, total: readiness.total })
          : t("opsOverview.readinessUnavailable")}</span>
      </div>
    </div>
  );
}

export function AssetComposition({ counts, onNavigate }) {
  const { t } = useTranslation("admin");
  const statuses = [
    { key: "READY", value: Number(counts?.ready ?? 0), label: t("status.READY", { ns: "common" }) },
    { key: "PENDING", value: Number(counts?.pending ?? 0), label: t("status.PENDING", { ns: "common" }) },
    { key: "INVALID", value: Number(counts?.invalid ?? 0), label: t("products.modelState.INVALID") },
    { key: "MISSING", value: Number(counts?.missing ?? 0), label: t("products.modelState.MISSING") },
  ];
  const total = statuses.reduce((sum, status) => sum + status.value, 0);

  return (
    <div className="admin-ops-composition">
      <div className="admin-ops-composition__heading">
        <strong>{t("opsOverview.assetCompositionHeading")}</strong>
        <span>{t("opsOverview.assetCompositionTotal", { count: total })}</span>
      </div>
      {total > 0 ? (
        <div className="admin-ops-composition__bar" role="img" aria-label={t("opsOverview.assetCompositionAriaLabel", {
          ready: statuses[0].value,
          pending: statuses[1].value,
          invalid: statuses[2].value,
          missing: statuses[3].value,
        })}>
          {statuses.filter((status) => status.value > 0).map((status) => (
            <span
              key={status.key}
              className={`admin-ops-composition__segment admin-ops-composition__segment--${status.key.toLowerCase()}`}
              style={{ "--ops-segment": status.value }}
              title={`${status.label}: ${status.value}`}
            />
          ))}
        </div>
      ) : (
        <div className="admin-ops-composition__empty">{t("opsOverview.noAssetStatusData")}</div>
      )}
      <div className="admin-ops-composition__legend">
        {statuses.map((status) => (
          <button key={status.key} type="button" onClick={() => onNavigate(`/admin/assets?status=${status.key}`)}>
            <i className={`admin-ops-composition__swatch admin-ops-composition__swatch--${status.key.toLowerCase()}`} />
            <span>{status.label}</span>
            <strong>{status.value}</strong>
          </button>
        ))}
      </div>
    </div>
  );
}

export function VisualAssetsPanel({ assets, onNavigate }) {
  const { t } = useTranslation("admin");
  return (
    <section className="admin-card admin-ops-panel admin-ops-panel--visuals">
      <div className="admin-card-header">
        <div>
          <h2>{t("opsOverview.visualAssetsHeading")}</h2>
          <p>{t("opsOverview.visualAssetsTagline")}</p>
        </div>
      </div>
      {assets.length === 0 ? (
        <div className="admin-ops-empty admin-ops-visuals-empty">
          <ImageOff size={20} aria-hidden="true" />
          <span>{t("opsOverview.noVisualAssets")}</span>
        </div>
      ) : (
        <div className="admin-ops-visual-grid">
          {assets.map((asset) => {
            const name = asset.metadata?.name ?? asset.name ?? asset.key;
            const PreviewIcon = asset.kind === "HDR" ? Sun : asset.kind === "IMAGE" ? ImageIcon : Box;
            return (
              <button
                key={asset.id ?? asset.key}
                type="button"
                className="admin-ops-visual-card"
                aria-label={t("opsOverview.openVisualAsset", { name })}
                onClick={() => onNavigate(`/admin/assets/${encodeURIComponent(asset.id)}/edit`)}
              >
                <span className="admin-ops-visual-card__media">
                  {asset.previewUrl ? (
                    <img src={asset.previewUrl} alt={t("opsOverview.visualAssetAlt", { name })} loading="lazy" decoding="async" />
                  ) : (
                    <span className="admin-ops-visual-card__placeholder" aria-label={t("opsOverview.previewUnavailable")}>
                      <PreviewIcon size={24} aria-hidden="true" />
                      <small>{t("opsOverview.previewUnavailable")}</small>
                    </span>
                  )}
                  <StatusBadge status={asset.status ?? "READY"} />
                </span>
                <span className="admin-ops-visual-card__copy">
                  <strong title={name}>{name}</strong>
                  <small>{asset.kind}</small>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

function buildChartPoints(days, key, maxValue) {
  if (days.length === 0) return [];
  const chartWidth = CHART_WIDTH - CHART_LEFT - CHART_RIGHT;
  const chartHeight = CHART_HEIGHT - CHART_TOP - CHART_BOTTOM;
  return days.map((day, index) => ({
    x: CHART_LEFT + (days.length === 1 ? chartWidth / 2 : (chartWidth * index) / (days.length - 1)),
    y: CHART_TOP + chartHeight - (Math.max(0, Number(day[key] ?? 0)) / maxValue) * chartHeight,
  }));
}

function buildAreaPath(points) {
  if (points.length === 0) return "";
  const baseline = CHART_HEIGHT - CHART_BOTTOM;
  return `M ${points[0].x} ${baseline} L ${points.map((point) => `${point.x} ${point.y}`).join(" L ")} L ${points.at(-1).x} ${baseline} Z`;
}

function toPolyline(points) {
  return points.map((point) => `${point.x},${point.y}`).join(" ");
}

function formatPulseDate(value, language) {
  return new Intl.DateTimeFormat(language, { dateStyle: "medium" }).format(new Date(value));
}
