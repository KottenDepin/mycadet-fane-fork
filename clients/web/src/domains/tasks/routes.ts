/**
 * The Tasks view's routes, mounted under `/assistant/` by the app's route
 * tree with a single spread, so the Tasks plugin touches one line there.
 * `/tasks` (Today), `/tasks/:view` (a section) and the older
 * `/tasks/project/:projectId` (the outline zoomed into a project).
 */
/**
 * A fresh `lazy` object per route. React Router clears each lazy property on
 * the route's own object once it has loaded (`route.lazy.Component = undefined`),
 * so one shared object left the other Tasks routes with no component after the
 * first one loaded: moving from Today to any other section showed "Page not
 * found" until a full reload.
 */
const lazyTasksPage = () => ({
  Component: () =>
    import("@/domains/tasks/tasks-page").then((m) => m.TasksPage),
});

export const tasksRoutes = [
  { path: "tasks", lazy: lazyTasksPage() },
  { path: "tasks/project/:projectId", lazy: lazyTasksPage() },
  { path: "tasks/:view", lazy: lazyTasksPage() },
];
