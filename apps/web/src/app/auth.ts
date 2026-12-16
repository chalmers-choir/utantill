import { readSetting, writeSetting } from "./storage";
type Session = {
  enabled: boolean;
  local: boolean;
  user: { singer: string; expires: number; canEdit?: boolean } | null;
};

async function session(): Promise<Session> {
  const response = await fetch("/api/auth/session", { cache: "no-store" });
  if (!response.ok) throw Error("Session unavailable");
  return response.json();
}

// One identity per page lifetime. Reload on a change to discard all in-memory
// takes, cached scores and microphone state before rendering another account.
export let auth: Session = { enabled: false, local: false, user: null };
export let singer: string | undefined;
export const canEdit = () => auth.user?.canEdit === true;
export const preference = (name: string) => `utantill:${singer ?? "guest"}:${name}`;

export async function initializeAuth() {
  auth = await session().catch(() => auth);
  singer = auth.user?.singer;
  if (auth.user) setTimeout(() => location.reload(), Math.max(0, auth.user.expires - Date.now()));
  async function refresh() {
    const current = await session().catch(() => null);
    if (current && (current.user?.singer !== singer || current.user?.canEdit !== auth.user?.canEdit)) location.reload();
  }
  window.addEventListener("focus", refresh);
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) location.reload();
  });
  window.addEventListener("storage", (event) => {
    if (event.key === "utantill:account") void refresh();
  });
  if (readSetting("utantill:account") !== (singer ?? "guest"))
    writeSetting("utantill:account", singer ?? "guest");
}
