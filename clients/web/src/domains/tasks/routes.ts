/**
 * The Tasks view's routes, mounted under `/assistant/` by the app's route
 * tree with a single spread, so the Tasks plugin touches one line there.
 * `/tasks` (Today), `/tasks/:view` (a section) and the older
 * `/tasks/project/:projectId` (the outline zoomed into a project).
 */
const lazyTasksPage = {
  Component: () =>
    import("@/domains/tasks/tasks-page").then((m) => m.TasksPage),
};

export const tasksRoutes = [
  { path: "tasks", lazy: lazyTasksPage },
  { path: "tasks/project/:projectId", lazy: lazyTasksPage },
  { path: "tasks/:view", lazy: lazyTasksPage },
];
