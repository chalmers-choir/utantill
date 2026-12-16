import { readSetting, storedDelay } from "./app/storage";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/source-serif-4";
import "@fontsource/bravura";
import "./app/style.css";
import "./features/library/library.css";
import { createRoot } from "react-dom/client";
import {
  redirect,
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
  RouterProvider,
} from "@tanstack/react-router";
import { QueryClientProvider } from "@tanstack/react-query";
import { cache, library, score } from "./app/queries";
import { Loading } from "./shared/ui/Loading";
import { reportQuery } from "./features/scoring/reportQuery";
import { Layout } from "./app/Layout";
import { PracticePage } from "./features/practice/PracticePage";
import { practice, resumeUploads } from "./features/practice/session";
import { canEdit, initializeAuth, preference, singer } from "./app/auth";

function requireEditor() {
  if (!canEdit()) throw redirect({ to: "/library" });
}
function requireLogin() {
  if (!singer) throw redirect({ to: "/library" });
  void cache.prefetchQuery(reportQuery());
}

const ScoringPage = lazyRouteComponent(() => import("./features/scoring/ScoringPage"), "ScoringPage");
const root = createRootRoute({ component: Layout });
const router = createRouter({
  defaultPreload: "intent",
  defaultPendingComponent: Loading,
  routeTree: root.addChildren([
    createRoute({
      getParentRoute: () => root,
      path: "/library",
      component: lazyRouteComponent(() => import("./features/library/Library"), "Library"),
    }),
    createRoute({
      getParentRoute: () => root,
      path: "/library/import",
      beforeLoad: requireEditor,
      component: lazyRouteComponent(() => import("./features/library/ImportSong"), "ImportSong"),
    }),
    createRoute({
      getParentRoute: () => root,
      path: "/library/drafts/$draftId",
      beforeLoad: requireEditor,
      component: lazyRouteComponent(() => import("./features/library/Drafts"), "ResumeDraft"),
    }),
    createRoute({
      getParentRoute: () => root,
      path: "/library/$id",
      beforeLoad: requireEditor,
      component: lazyRouteComponent(() => import("./features/library/EditSong"), "EditSong"),
    }),
    createRoute({
      getParentRoute: () => root,
      path: "/",
      validateSearch: (params: Record<string, unknown>) => ({
        part: typeof params.part === "string" ? params.part : undefined,
        bar:
          typeof params.bar === "number" && Number.isInteger(params.bar) && params.bar > 0
            ? params.bar
            : undefined,
        song: typeof params.song === "string" ? params.song : undefined,
      }),
      component: PracticePage,
    }),
    createRoute({
      getParentRoute: () => root,
      path: "/scoring",
      beforeLoad: requireLogin,
      component: ScoringPage,
    }),
    createRoute({
      getParentRoute: () => root,
      path: "/scoring/$id",
      beforeLoad: requireLogin,
      component: ScoringPage,
    }),
    createRoute({
      getParentRoute: () => root,
      path: "/history",
      beforeLoad: requireLogin,
      component: ScoringPage,
    }),
  ]),
});
const app = createRoot(document.getElementById("root")!);
app.render(<Loading />);
void initializeAuth().then(() => {
  resumeUploads();
  practice.inputId = readSetting(preference("microphone")) ?? "";
  practice.offset = storedDelay(readSetting(preference("delay")));
  void cache.prefetchQuery(library);
  const recent = readSetting(preference("song"));
  if (recent) void cache.prefetchQuery(score(recent));
  app.render(
    <QueryClientProvider client={cache}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
});
