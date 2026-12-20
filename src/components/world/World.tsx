"use client";

import dynamic from "next/dynamic";
import { Component, type ReactNode } from "react";
import Cursor from "./Cursor";
import Driver from "./Driver";
import { Callouts, Hud, Loader } from "./Overlay";
import { SideHud } from "./SideHud";
import Story from "./Story";

const Engine = dynamic(() => import("./engine/Engine"), { ssr: false });

/** If the 3D scene throws for any reason, drop it and keep the story readable. */
class SceneBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(e: unknown) {
    console.warn("[world] 3D scene disabled:", e);
  }
  render() {
    if (this.state.failed)
      return <div className="fixed inset-0 -z-0" aria-hidden style={{ background: "radial-gradient(1200px 700px at 70% 20%, #12305a 0%, #071427 55%, #030a16 100%)" }} />;
    return this.props.children;
  }
}

/** The whole site: one WebGL world behind, the story in front, a HUD on top. */
export default function World() {
  return (
    <>
      <SceneBoundary>
        <Engine />
      </SceneBoundary>
      <Driver />
      <Story />
      <Callouts />
      <SideHud />
      <Hud />
      <Loader />
      <Cursor />
    </>
  );
}
