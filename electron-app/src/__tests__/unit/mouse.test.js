'use strict';

/**
 * Unit tests for electron-app/src/mouse.js
 *
 * @nut-tree-fork/nut-js is mocked entirely so no real mouse or display
 * is required.  All tests run in a plain Node.js / Jest environment.
 */

// ── Full mock of @nut-tree-fork/nut-js ───────────────────────────────────────

jest.mock('@nut-tree-fork/nut-js', () => ({
  mouse: {
    getPosition:    jest.fn().mockResolvedValue({ x: 100, y: 100 }),
    setPosition:    jest.fn().mockResolvedValue(undefined),
    click:          jest.fn().mockResolvedValue(undefined),
    doubleClick:    jest.fn().mockResolvedValue(undefined),
    scrollDown:     jest.fn().mockResolvedValue(undefined),
    scrollUp:       jest.fn().mockResolvedValue(undefined),
    scrollLeft:     jest.fn().mockResolvedValue(undefined),
    scrollRight:    jest.fn().mockResolvedValue(undefined),
    pressButton:    jest.fn().mockResolvedValue(undefined),
    releaseButton:  jest.fn().mockResolvedValue(undefined),
  },
  Button: { LEFT: 'left', RIGHT: 'right' },
  Point: jest.fn((x, y) => ({ x, y })),
  straightTo: jest.fn(),
}));

// ── Module under test ─────────────────────────────────────────────────────────

const {
  setSensitivity,
  moveMouse,
  click,
  doubleClick,
  scroll,
  dragStart,
  dragEnd,
} = require('../../mouse');

// Pull the mock handles for assertions
const { mouse, Button, Point } = require('@nut-tree-fork/nut-js');

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Reset all mock call history between tests. */
beforeEach(() => {
  jest.clearAllMocks();
  // Restore default resolved value for getPosition
  mouse.getPosition.mockResolvedValue({ x: 100, y: 100 });
  // Restore default sensitivity (1.5) before each test
  setSensitivity(1.5);
});

// ── moveMouse ─────────────────────────────────────────────────────────────────

describe('moveMouse', () => {
  test('default sensitivity 1.5 — moveMouse(10, 10) calls setPosition with (115, 115)', async () => {
    // getPosition returns { x: 100, y: 100 }
    // newX = 100 + 10 * 1.5 = 115
    // newY = 100 + 10 * 1.5 = 115
    await moveMouse(10, 10);

    expect(mouse.getPosition).toHaveBeenCalledTimes(1);
    expect(Point).toHaveBeenCalledWith(115, 115);
    expect(mouse.setPosition).toHaveBeenCalledTimes(1);
    expect(mouse.setPosition).toHaveBeenCalledWith({ x: 115, y: 115 });
  });

  test('custom sensitivity 2.0 — moveMouse(10, 10) calls setPosition with (120, 120)', async () => {
    setSensitivity(2.0);
    // newX = 100 + 10 * 2.0 = 120
    // newY = 100 + 10 * 2.0 = 120
    await moveMouse(10, 10);

    expect(Point).toHaveBeenCalledWith(120, 120);
    expect(mouse.setPosition).toHaveBeenCalledWith({ x: 120, y: 120 });
  });

  test('negative deltas are handled correctly', async () => {
    // newX = 100 + (-5) * 1.5 = 92.5
    // newY = 100 + (-5) * 1.5 = 92.5
    await moveMouse(-5, -5);

    expect(Point).toHaveBeenCalledWith(92.5, 92.5);
    expect(mouse.setPosition).toHaveBeenCalledWith({ x: 92.5, y: 92.5 });
  });

  test('nut-js error in moveMouse is caught and does NOT throw', async () => {
    mouse.getPosition.mockRejectedValueOnce(new Error('nut-js hardware error'));
    // Should resolve without throwing
    await expect(moveMouse(10, 10)).resolves.toBeUndefined();
    // setPosition must NOT have been called
    expect(mouse.setPosition).not.toHaveBeenCalled();
  });

  test('nut-js error in setPosition is caught and does NOT throw', async () => {
    mouse.setPosition.mockRejectedValueOnce(new Error('setPosition failed'));
    await expect(moveMouse(10, 10)).resolves.toBeUndefined();
  });
});

// ── click ─────────────────────────────────────────────────────────────────────

describe('click', () => {
  test('click("left") calls mouse.click with Button.LEFT', async () => {
    await click('left');
    expect(mouse.click).toHaveBeenCalledTimes(1);
    expect(mouse.click).toHaveBeenCalledWith(Button.LEFT);
  });

  test('click("right") calls mouse.click with Button.RIGHT', async () => {
    await click('right');
    expect(mouse.click).toHaveBeenCalledTimes(1);
    expect(mouse.click).toHaveBeenCalledWith(Button.RIGHT);
  });

  test('click with unknown button defaults to Button.LEFT', async () => {
    await click('middle');
    expect(mouse.click).toHaveBeenCalledWith(Button.LEFT);
  });

  test('nut-js error in click is caught and does NOT throw', async () => {
    mouse.click.mockRejectedValueOnce(new Error('click hardware error'));
    await expect(click('left')).resolves.toBeUndefined();
  });
});

// ── doubleClick ───────────────────────────────────────────────────────────────

describe('doubleClick', () => {
  test('doubleClick() calls mouse.doubleClick with Button.LEFT', async () => {
    await doubleClick();
    expect(mouse.doubleClick).toHaveBeenCalledTimes(1);
    expect(mouse.doubleClick).toHaveBeenCalledWith(Button.LEFT);
  });

  test('nut-js error in doubleClick is caught and does NOT throw', async () => {
    mouse.doubleClick.mockRejectedValueOnce(new Error('doubleClick error'));
    await expect(doubleClick()).resolves.toBeUndefined();
  });
});

// ── scroll ────────────────────────────────────────────────────────────────────

describe('scroll', () => {
  test('scroll(0, 50) calls mouse.scrollDown with 50', async () => {
    await scroll(0, 50);
    expect(mouse.scrollDown).toHaveBeenCalledTimes(1);
    expect(mouse.scrollDown).toHaveBeenCalledWith(50);
    expect(mouse.scrollUp).not.toHaveBeenCalled();
    expect(mouse.scrollLeft).not.toHaveBeenCalled();
    expect(mouse.scrollRight).not.toHaveBeenCalled();
  });

  test('scroll(0, -50) calls mouse.scrollUp with 50', async () => {
    await scroll(0, -50);
    expect(mouse.scrollUp).toHaveBeenCalledTimes(1);
    expect(mouse.scrollUp).toHaveBeenCalledWith(50);
    expect(mouse.scrollDown).not.toHaveBeenCalled();
  });

  test('scroll(50, 0) calls mouse.scrollRight with 50', async () => {
    await scroll(50, 0);
    expect(mouse.scrollRight).toHaveBeenCalledTimes(1);
    expect(mouse.scrollRight).toHaveBeenCalledWith(50);
    expect(mouse.scrollLeft).not.toHaveBeenCalled();
  });

  test('scroll(-50, 0) calls mouse.scrollLeft with 50', async () => {
    await scroll(-50, 0);
    expect(mouse.scrollLeft).toHaveBeenCalledTimes(1);
    expect(mouse.scrollLeft).toHaveBeenCalledWith(50);
    expect(mouse.scrollRight).not.toHaveBeenCalled();
  });

  test('scroll(0, 0) calls none of the scroll methods', async () => {
    await scroll(0, 0);
    expect(mouse.scrollDown).not.toHaveBeenCalled();
    expect(mouse.scrollUp).not.toHaveBeenCalled();
    expect(mouse.scrollLeft).not.toHaveBeenCalled();
    expect(mouse.scrollRight).not.toHaveBeenCalled();
  });

  test('nut-js error in scroll is caught and does NOT throw', async () => {
    mouse.scrollDown.mockRejectedValueOnce(new Error('scroll error'));
    await expect(scroll(0, 10)).resolves.toBeUndefined();
  });
});

// ── dragStart ─────────────────────────────────────────────────────────────────

describe('dragStart', () => {
  test('dragStart() calls mouse.pressButton with Button.LEFT', async () => {
    await dragStart();
    expect(mouse.pressButton).toHaveBeenCalledTimes(1);
    expect(mouse.pressButton).toHaveBeenCalledWith(Button.LEFT);
  });

  test('nut-js error in dragStart is caught and does NOT throw', async () => {
    mouse.pressButton.mockRejectedValueOnce(new Error('pressButton error'));
    await expect(dragStart()).resolves.toBeUndefined();
  });
});

// ── dragEnd ───────────────────────────────────────────────────────────────────

describe('dragEnd', () => {
  test('dragEnd() calls mouse.releaseButton with Button.LEFT', async () => {
    await dragEnd();
    expect(mouse.releaseButton).toHaveBeenCalledTimes(1);
    expect(mouse.releaseButton).toHaveBeenCalledWith(Button.LEFT);
  });

  test('nut-js error in dragEnd is caught and does NOT throw', async () => {
    mouse.releaseButton.mockRejectedValueOnce(new Error('releaseButton error'));
    await expect(dragEnd()).resolves.toBeUndefined();
  });
});
