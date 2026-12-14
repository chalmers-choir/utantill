import { Link } from "@tanstack/react-router";
import { Headphones } from "lucide-react";
import { SettingsModal } from "../features/practice/SettingsModal";

export function Header() {
  return (
    <header>
      <div className="wrap row">
        <div className="brand">
          <img src="/mark.svg" width="37" alt="" />
          Utantill
        </div>
        <nav>
          <Link to="/" activeOptions={{ exact: true }}>
            Practice
          </Link>
          <Link to="/library">Library</Link>
          <Link to="/scoring">Scoring</Link>
        </nav>
        <div className="tip">
          <Headphones size={17} />
          Headphones recommended
        </div>
        <SettingsModal />
      </div>
    </header>
  );
}
