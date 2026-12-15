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
import { Layout } from "./app/Layout";
import { PracticePage } from "./features/practice/PracticePage";
import { practice, resumeUploads } from "./features/practice/session";
import { canEdit, initializeAuth, preference, singer } from "./app/auth";

function requireEditor() {
  if (!canEdit()) throw redirect({ to: "/library" });
}
function requireLogin() {
  if (!singer) throw redirect({ to: "/library" });
}

const ScoringPage = lazyRouteComponent(
  () => import("./features/scoring/ScoringPage"),
  "ScoringPage",
);
const root = createRootRoute({ component: Layout });
const router = createRouter({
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
      path: "/history",
      beforeLoad: requireLogin,
      component: ScoringPage,
    }),
  ]),
});
void initializeAuth().then(() => {
  resumeUploads();
  practice.inputId = localStorage[preference("microphone")] ?? "";
  practice.offset = Number(localStorage[preference("delay")] ?? 100);
  createRoot(document.getElementById("root")!).render(<RouterProvider router={router} />);
});
