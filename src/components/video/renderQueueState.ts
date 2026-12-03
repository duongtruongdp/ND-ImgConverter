export type QueueStatus = 'queued' | 'rendering' | 'completed' | 'failed' | 'cancelled';

export type QueueStateSummary = {
  queued: number;
  rendering: number;
  completed: number;
  failed: number;
  cancelled: number;
  renderable: number;
  allDone: boolean;
};

export const summarizeQueue = (statuses: QueueStatus[]): QueueStateSummary => {
  const summary = statuses.reduce<QueueStateSummary>((result, status) => {
    result[status] += 1;
    return result;
  }, { queued: 0, rendering: 0, completed: 0, failed: 0, cancelled: 0, renderable: 0, allDone: false });

  summary.renderable = summary.queued + summary.failed + summary.cancelled;
  summary.allDone = statuses.length > 0 && summary.completed === statuses.length;
  return summary;
};

export const hasDeterminateProgress = (progress: number | null | undefined) => (
  typeof progress === 'number' && Number.isFinite(progress) && progress > 0 && progress < 1
);
