import { Component, type ReactNode } from "react";

/** Keeps the page working if a part of it fails, e.g. 3D on a device without WebGL. */
export class SafeBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) { console.warn("Optional part of the page failed:", error); }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

export const webglAvailable = () => {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch { return false; }
};
