"use client";

import dynamic from "next/dynamic";
import Cursor from "./Cursor";
import Driver from "./Driver";
import { Callouts, Hud, Loader } from "./Overlay";
import Story from "./Story";

const Engine = dynamic(() => import("./engine/Engine"), { ssr: false });

/** The whole site: one WebGL world behind, the story in front, a HUD on top. */
export default function World() {
  return (
    <>
      <Engine />
      <Driver />
      <Story />
      <Callouts />
      <Hud />
      <Loader />
      <Cursor />
    </>
  );
}
