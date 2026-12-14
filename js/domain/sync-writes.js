// ABOUTME: Turns a sync run's task and holiday plans into one flat list of Firestore operations.
// ABOUTME: Pure data; the app applies the list in batches of 500, the most Firestore takes at once.

/**
 * The operations for `plan` (tasks) and `holidayPlan`: task writes, task deletes, holiday writes,
 * holiday deletes, in that order. A new task (id null) gets `newTaskId()` and carries it as `id`.
 */
export function buildOperations({ plan, holidayPlan, newTaskId }) {
  return [
    ...plan.writes.map(({ id, data }) => {
      const taskId = id ?? newTaskId();
      return { kind: "set", collection: "tasks", id: taskId, data: { ...data, id: taskId } };
    }),
    ...plan.deletes.map((id) => ({ kind: "delete", collection: "tasks", id })),
    ...holidayPlan.writes.map(({ iso, data }) => ({ kind: "set", collection: "holidays", id: iso, data })),
    ...holidayPlan.deletes.map((iso) => ({ kind: "delete", collection: "holidays", id: iso })),
  ];
}
