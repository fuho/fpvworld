import { Area, $ } from "../view";
import { app, view, full } from "./workbook";
import { input } from "../ui/common";
import { invalidate, go } from "../main";

export type World = {
  schema_version: number;
  master_seed: string;
  extract: Area;
  overrides: Record<string, number>;
  solvers: Record<string, string>;
  seed_override?: Record<string, string>;
};
export type Param = {
  key: string;
  stage: number;
  tier: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  label: string;
  default: number;
};

// Store inputs and intermediate focus positions only. Meshes, camera,
// playback and the worker cache are deliberately outside edit history.
export const snapshot = () => JSON.stringify([app.world, view.focus]);
let currentEdit = "";
export const past: string[] = [],
  future: string[] = [];
export function editButtons() {
  $<HTMLButtonElement>("undo").disabled = !past.length;
  $<HTMLButtonElement>("redo").disabled = !future.length;
}
export function checkpoint() {
  if (app.drag || view.drag) return;
  const next = snapshot();
  if (next === currentEdit) return;
  past.push(currentEdit);
  if (past.length > 50) past.shift();
  currentEdit = next;
  future.length = 0;
  editButtons();
}
export function restoreEdit(from: string[], to: string[]) {
  if (!from.length || app.drag || view.drag) return;
  const scroll = $("scroll").scrollTop;
  const panel = document.querySelector("aside")!.classList.contains("show");
  to.push(currentEdit);
  currentEdit = from.pop()!;
  [app.world, view.focus] = JSON.parse(currentEdit);
  view.forgetWeather();
  view.extract = app.world.extract;
  input("seed").value = app.world.master_seed;
  full.previewSea = 0;
  app.waitingImport = false;
  invalidate(1);
  go(app.step);
  if (panel) document.querySelector("aside")!.classList.add("show");
  $("scroll").scrollTop = scroll;
  editButtons();
}
export function bindHistory() {
  currentEdit = snapshot();
  $("undo").onclick = () => restoreEdit(past, future);
  $("redo").onclick = () => restoreEdit(future, past);
  window.addEventListener("pointerup", checkpoint);
  window.addEventListener("pointercancel", checkpoint);
}
