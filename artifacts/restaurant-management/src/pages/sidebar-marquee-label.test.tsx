import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SidebarMarqueeLabel } from "@/components/sidebar-marquee-label";

describe("sidebar label resize measurements", () => {
  let notifyResize: ResizeObserverCallback;
  let frames: Map<number, FrameRequestCallback>;
  let nextFrame: number;
  const disconnect = vi.fn();

  beforeEach(() => {
    frames = new Map();
    nextFrame = 0;
    disconnect.mockClear();
    vi.stubGlobal("requestAnimationFrame", vi.fn((callback: FrameRequestCallback) => {
      const id = ++nextFrame;
      frames.set(id, callback);
      return id;
    }));
    vi.stubGlobal("cancelAnimationFrame", vi.fn((id: number) => frames.delete(id)));
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: ResizeObserverCallback) { notifyResize = callback; }
      observe() {}
      disconnect = disconnect;
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  const flushFrames = () => act(() => {
    const callbacks = [...frames.values()];
    frames.clear();
    callbacks.forEach(callback => callback(0));
  });

  it("defers and coalesces observer updates instead of changing layout during delivery", () => {
    const { container } = render(<SidebarMarqueeLabel label="Supplier Activity" />);
    const label = container.querySelector<HTMLElement>(".sidebar-marquee")!;
    const fullLabel = container.querySelector(".sidebar-marquee-content")!;
    const measure = vi.fn(() => 180);
    Object.defineProperty(label, "clientWidth", { configurable: true, value: 100 });
    Object.defineProperty(fullLabel, "scrollWidth", { configurable: true, get: measure });

    act(() => {
      notifyResize([], {} as ResizeObserver);
      notifyResize([], {} as ResizeObserver);
    });
    expect(requestAnimationFrame).toHaveBeenCalledTimes(1);
    expect(measure).not.toHaveBeenCalled();
    expect(label.dataset.overflow).toBeUndefined();

    flushFrames();
    expect(measure).toHaveBeenCalledTimes(1);
    expect(label.style.getPropertyValue("--sidebar-marquee-distance")).toBe("80px");
    expect(label.dataset.overflow).toBe("true");

    act(() => {
      notifyResize([], {} as ResizeObserver);
      window.dispatchEvent(new Event("resize"));
    });
    expect(requestAnimationFrame).toHaveBeenCalledTimes(2);
    expect(measure).toHaveBeenCalledTimes(1);
    flushFrames();
    expect(measure).toHaveBeenCalledTimes(2);
  });

  it("cancels pending measurements and removes observers when the label unmounts", () => {
    const { unmount } = render(<SidebarMarqueeLabel label="All Vendors" />);
    expect(frames.size).toBe(1);
    unmount();
    expect(disconnect).toHaveBeenCalledOnce();
    expect(cancelAnimationFrame).toHaveBeenCalledWith(1);
    expect(frames.size).toBe(0);
    window.dispatchEvent(new Event("resize"));
    expect(requestAnimationFrame).toHaveBeenCalledOnce();
  });
});
