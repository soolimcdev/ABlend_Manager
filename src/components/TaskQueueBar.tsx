import { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Loader2,
  X,
  XCircle,
} from "lucide-react";
import { getUiStrings, tr } from "../lib/i18n";
import type { TaskQueueItem } from "../types";

interface TaskQueueBarProps {
  language?: string;
  items: TaskQueueItem[];
  onClear: () => void;
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

export function TaskQueueBar({ language = "en", items, onClear }: TaskQueueBarProps) {
  const ui = getUiStrings(language);
  const [expanded, setExpanded] = useState(false);

  if (items.length === 0) return null;

  const active = items.find(
    (it) => it.status === "downloading" || it.status === "installing"
  );
  const doneCount = items.filter((it) => it.status === "done").length;
  const errCount = items.filter((it) => it.status === "error").length;
  const isRunning = items.some(
    (it) =>
      it.status === "queued" ||
      it.status === "downloading" ||
      it.status === "installing"
  );

  let activePct: number | null = null;
  if (active) {
    if (active.status === "installing") {
      activePct = 100;
    } else if (active.total && active.total > 0 && active.downloaded != null) {
      activePct = Math.min(100, Math.round((active.downloaded / active.total) * 100));
    }
  } else if (items.length > 0) {
    activePct = Math.round(((doneCount + errCount) / items.length) * 100);
  }

  return (
    <div className="task-queue-bar">
      <div className="task-queue-head">
        <div className="task-queue-summary">
          {isRunning ? (
            <Loader2 size={14} className="spin" />
          ) : errCount > 0 ? (
            <XCircle size={14} className="tq-err-icon" />
          ) : (
            <CheckCircle2 size={14} className="tq-ok-icon" />
          )}
          <span className="task-queue-title">
            {active
              ? `${active.name}: ${
                  active.status === "installing"
                    ? ui.tqInstalling
                    : activePct != null
                      ? `${ui.tqDownloading} (${activePct}%${
                          active.total
                            ? `, ${formatBytes(active.downloaded)}/${formatBytes(active.total)}`
                            : ""
                        })`
                      : `${ui.tqDownloading}...`
                }`
              : `${ui.tqDone} ${doneCount}${errCount > 0 ? `, ${ui.tqFailed} ${errCount}` : ""}`}
          </span>
          {items.length > 1 && (
            <span className="task-queue-count">
              ({doneCount + errCount}/{items.length})
            </span>
          )}
        </div>

        <div className="task-queue-controls">
          {items.length > 1 && (
            <button
              type="button"
              className="tq-icon-btn"
              onClick={() => setExpanded((v) => !v)}
              title={expanded ? tr(language, "Collapse list", "목록 접기") : tr(language, "Show details", "세부 목록 보기")}
            >
              {expanded ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
            </button>
          )}
          {!isRunning && (
            <button
              type="button"
              className="tq-icon-btn"
              onClick={onClear}
              title={tr(language, "Close task list", "작업 내역 닫기")}
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {isRunning && (
        <div className="tq-progress-track">
          <div
            className={`tq-progress-fill ${activePct == null ? "indeterminate" : ""}`}
            style={activePct != null ? { width: `${activePct}%` } : undefined}
          />
        </div>
      )}

      {expanded && (
        <div className="task-queue-list">
          {items.map((item) => {
            const pct =
              item.total && item.total > 0 && item.downloaded != null
                ? Math.min(100, Math.round((item.downloaded / item.total) * 100))
                : null;
            return (
              <div key={item.id} className={`tq-row tq-${item.status}`}>
                <span className="tq-row-icon">
                  {item.status === "done" ? (
                    <CheckCircle2 size={13} className="tq-ok-icon" />
                  ) : item.status === "error" ? (
                    <XCircle size={13} className="tq-err-icon" />
                  ) : item.status === "downloading" || item.status === "installing" ? (
                    <Loader2 size={13} className="spin" />
                  ) : (
                    <Download size={13} />
                  )}
                </span>
                <span className="tq-row-name">{item.name}</span>
                <span className="tq-row-status">
                  {item.status === "queued" && ui.tqQueued}
                  {item.status === "downloading" &&
                    (pct != null ? `${pct}%` : ui.tqDownloading)}
                  {item.status === "installing" && ui.tqInstalling}
                  {item.status === "done" && (item.message || ui.tqDone)}
                  {item.status === "error" && (item.message || ui.tqFailed)}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
