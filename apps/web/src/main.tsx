import { readSetting, storedDelay } from "./app/storage";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/source-serif-4";
import "./shared/music/music.css";
import "./app/style.css";
import "./features/library/library.css";
import "./features/practice/rehearsal.css";
import { createRoot } from "react-dom/client";
import {
  redirect,
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
  RouterProvider,
} from "@tanstack/react-router";
import { installBrowserErrorReporting } from "@chalmers-choir/logging/browser";
import { isCancelledError, QueryClientProvider } from "@tanstack/react-query";
import { ApiError } from "./shared/api";
import { cache, library, score } from "./app/queries";
import { Loading } from "./shared/ui/Loading";
import { reportQuery } from "./features/scoring/reportQuery";
import { Layout } from "./app/Layout";
import { PracticePage } from "./features/practice/PracticePage";
import { practice, resumeUploads } from "./features/practice/session/session";
import { canEdit, initializeAuth, preference, singer } from "./app/auth";

const browserErrors = installBrowserErrorReporting({
  ignore: (error) => error instanceof ApiError || isCancelledError(error),
});
import.meta.hot?.dispose(browserErrors.dispose);

function requireEditor() {
  if (!canEdit()) throw redirect({ to: "/library" });
}
function requireSinger() {
  if (!singer) throw redirect({ to: "/library" });
}
function requireLogin() {
  requireSinger();
  void cache.prefetchQuery(reportQuery());
}

const ScoringPage = lazyRouteComponent(() => import("./features/scoring/ScoringPage"), "ScoringPage");
const root = createRootRoute({ component: Layout });
const router = createRouter({
  defaultPreload: "intent",
  defaultPendingComponent: Loading,
  defaultOnCatch: (error) => browserErrors.report(error),
  routeTree: root.addChildren([
    createRoute({
      getParentRoute: () => root,
      path: "/changelog",
      component: lazyRouteComponent(() => import("./features/library/WhatsNew"), "Changelog"),
    }),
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
      path: "/setlists",
      beforeLoad: requireSinger,
      component: lazyRouteComponent(() => import("./features/setlists/Setlists"), "Setlists"),
    }),
    createRoute({
      getParentRoute: () => root,
      path: "/setlists/$id",
      beforeLoad: requireSinger,
      component: lazyRouteComponent(() => import("./features/setlists/Setlists"), "SetlistPage"),
    }),
    createRoute({
      getParentRoute: () => root,
      path: "/help/import",
      component: lazyRouteComponent(() => import("./features/help/ImportHelp"), "ImportHelp"),
    }),
    createRoute({
      getParentRoute: () => root,
      path: "/songs/$id/sheet",
      component: lazyRouteComponent(() => import("./features/sheet/SheetView"), "SheetPage"),
    }),
    createRoute({
      getParentRoute: () => root,
      path: "/rehearse/$id",
      // Links preload their route when touched, so the song is on its way before the page opens.
      loader: ({ params }) => void cache.prefetchQuery(score(params.id)),
      validateSearch: (params) => ({ part: typeof params.part === "string" ? params.part : undefined }),
      component: lazyRouteComponent(() => import("./features/practice/modes/Rehearse"), "Rehearse"),
    }),
    createRoute({
      getParentRoute: () => root,
      path: "/",
      beforeLoad: ({ search }) => {
        if (!search.song)
          throw redirect({
            to: "/library",
            replace: true,
            search: search.login === "failed" ? { login: "failed" } : {},
          });
      },
      validateSearch: (params: Record<string, unknown>) => ({
        mode: typeof params.mode === "string" ? params.mode : undefined,
        login: params.login,
        part: typeof params.part === "string" ? params.part : undefined,
        bar: typeof params.bar === "number" && Number.isInteger(params.bar) && params.bar > 0 ? params.bar : undefined,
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
void cache.prefetchQuery(library);
app.render(<Loading />);
void initializeAuth().then(() => {
  resumeUploads();
  practice.inputId = readSetting(preference("microphone")) ?? "";
  practice.offset = storedDelay(readSetting(preference("delay")));
  app.render(
    <QueryClientProvider client={cache}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
});
