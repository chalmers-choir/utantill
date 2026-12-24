import { Link } from "@tanstack/react-router";
import { auth, singer } from "./auth";
import { EnvironmentBadge } from "./EnvironmentBadge";
import { Headphones, LogOut, LogIn } from "lucide-react";
import { SettingsModal } from "../features/practice/calibration/SettingsModal";

export function Header() {
  return (
    <header>
      <div className="wrap row">
        <Link to="/library" className="brand" aria-label="Utantill library">
          <img src="/mark.svg" width="37" alt="" />
          Utantill
        </Link>
        <EnvironmentBadge />
        <nav>
          <Link to="/library">Library</Link>
          {singer && <Link to="/setlists">Setlists</Link>}
          {singer && <Link to="/scoring">Scoring</Link>}
          <Link to="/help/import" title="Preparing scores for import">
            Help
          </Link>
        </nav>
        <div className="tip">
          <Headphones size={17} />
          Headphones recommended
        </div>
        {singer ? (
          <>
            <SettingsModal />
            <form action="/api/auth/logout" method="post">
              <button className="account" aria-label="Sign out" title="Sign out">
                <LogOut size={17} />
                <span>Sign out</span>
              </button>
            </form>
          </>
        ) : auth.local ? (
          <details className="devLogin">
            <summary className="account" aria-label="Dev login">
              <LogIn size={17} />
              <span>Dev login</span>
            </summary>
            <form action="/api/auth/dev/sign-in" method="post">
              <button name="singer" value="alice">
                Local Alice (editor)
              </button>
              <button name="singer" value="bob">
                Local Bob (singer)
              </button>
            </form>
          </details>
        ) : (
          auth.enabled && (
            <a
              className="account"
              href="/api/auth/login"
              aria-label="Sign in with CSK Hub"
              title="Sign in with CSK Hub"
            >
              <LogIn size={17} />
              <span>Sign in with CSK Hub</span>
            </a>
          )
        )}
      </div>
    </header>
  );
}
