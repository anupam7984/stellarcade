import { render, screen } from "@testing-library/react";
import { useDynamicWarningFocus } from "./useDynamicWarningFocus";

interface WarningProps {
  active: boolean;
  onFocusMoved: (target: HTMLElement) => void;
}

function Warning({ active, onFocusMoved }: WarningProps) {
  const warningRef = useDynamicWarningFocus<HTMLDivElement>(active, {
    onFocusMoved,
  });

  return (
    <>
      <button type="button" data-testid="trigger">
        Open warning
      </button>
      <div ref={warningRef} data-testid="warning">
        <button type="button" data-testid="inner-control">
          Continue
        </button>
      </div>
    </>
  );
}

describe("useDynamicWarningFocus", () => {
  it("keeps inner focus on callback-only rerenders and restores on deactivation", () => {
    const firstCallback = vi.fn();
    const latestCallback = vi.fn();
    const { rerender } = render(
      <Warning active={false} onFocusMoved={firstCallback} />,
    );
    const trigger = screen.getByTestId("trigger");
    const warning = screen.getByTestId("warning");
    const innerControl = screen.getByTestId("inner-control");

    trigger.focus();
    rerender(<Warning active onFocusMoved={firstCallback} />);

    expect(document.activeElement).toBe(warning);
    expect(firstCallback).toHaveBeenCalledTimes(1);
    expect(firstCallback).toHaveBeenCalledWith(warning);

    innerControl.focus();
    rerender(<Warning active onFocusMoved={latestCallback} />);

    expect(document.activeElement).toBe(innerControl);
    expect(firstCallback).toHaveBeenCalledTimes(1);
    expect(latestCallback).not.toHaveBeenCalled();

    rerender(<Warning active={false} onFocusMoved={latestCallback} />);

    expect(document.activeElement).toBe(trigger);
    expect(latestCallback).not.toHaveBeenCalled();

    rerender(<Warning active onFocusMoved={latestCallback} />);

    expect(document.activeElement).toBe(warning);
    expect(latestCallback).toHaveBeenCalledTimes(1);
    expect(latestCallback).toHaveBeenCalledWith(warning);
  });
});
