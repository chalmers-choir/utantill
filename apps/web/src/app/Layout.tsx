import { useEffect, useReducer } from "react";
import { Outlet } from "@tanstack/react-router";
import { practice } from "../features/practice/session/session";
import { Header } from "./Header";
import { Version } from "../features/practice/PracticePage";

export function Layout() {
  const [version, update] = useReducer((n) => n + 1, 0);
  useEffect(() => {
    let frame = 0,
      prev = "";
    function draw() {
      practice.tick();
      const state = [
        practice.armed,
        practice.seconds,
        practice.pending,
        practice.preparing,
        practice.stream,
        practice.inputId,
        practice.midi,
        practice.level,
        practice.error,
        practice.running,
        practice.beat,
        practice.part,
        practice.score,
      ].join();
      if (prev !== state) {
        update();
        prev = state;
      }
      frame = requestAnimationFrame(draw);
    }
    draw();
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <div onClick={update} onChange={update}>
      <Header />
      {new URLSearchParams(location.search).get("login") === "failed" && (
        <p role="alert" className="wrap problem">
          Couldn’t sign in with CSK Hub. Please try again.
        </p>
      )}
      <Version.Provider value={version}>
        <Outlet />
      </Version.Provider>
    </div>
  );
}
