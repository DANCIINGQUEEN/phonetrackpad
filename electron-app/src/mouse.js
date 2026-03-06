// mouse.js — nut-js mouse control: move, click, scroll, drag operations

const { mouse, Button, straightTo, Point } = require('@nut-tree-fork/nut-js');

// Sensitivity multiplier loaded from config; default 1.5
let sensitivity = 1.5;

/**
 * Update the sensitivity multiplier used for mouse movement.
 * Called by main.js when config is loaded or sensitivity slider changes.
 * @param {number} value - New sensitivity multiplier (0.5 ~ 3.0)
 */
function setSensitivity(value) {
  sensitivity = value;
}

/**
 * Move the mouse by relative dx/dy offset, scaled by sensitivity.
 * @param {number} dx - Horizontal delta in pixels
 * @param {number} dy - Vertical delta in pixels
 */
async function moveMouse(dx, dy) {
  try {
    const currentPos = await mouse.getPosition();
    const newX = currentPos.x + dx * sensitivity;
    const newY = currentPos.y + dy * sensitivity;
    await mouse.setPosition(new Point(newX, newY));
  } catch (err) {
    console.error('[mouse] moveMouse error:', err.message);
  }
}

/**
 * Click the specified mouse button.
 * @param {string} button - 'left' or 'right'
 */
async function click(button) {
  try {
    const btn = button === 'right' ? Button.RIGHT : Button.LEFT;
    await mouse.click(btn);
  } catch (err) {
    console.error('[mouse] click error:', err.message);
  }
}

/**
 * Double-click the left mouse button.
 */
async function doubleClick() {
  try {
    await mouse.doubleClick(Button.LEFT);
  } catch (err) {
    console.error('[mouse] doubleClick error:', err.message);
  }
}

/**
 * Scroll the mouse wheel based on dx/dy sign.
 * Positive dy = scroll down, negative dy = scroll up.
 * Positive dx = scroll right, negative dx = scroll left.
 * @param {number} dx - Horizontal scroll amount
 * @param {number} dy - Vertical scroll amount
 */
async function scroll(dx, dy) {
  try {
    const scrollAmount = Math.abs(dy) > 0 ? Math.abs(dy) : Math.abs(dx);
    if (dy > 0) {
      await mouse.scrollDown(scrollAmount);
    } else if (dy < 0) {
      await mouse.scrollUp(scrollAmount);
    }
    if (dx > 0) {
      await mouse.scrollRight(Math.abs(dx));
    } else if (dx < 0) {
      await mouse.scrollLeft(Math.abs(dx));
    }
  } catch (err) {
    console.error('[mouse] scroll error:', err.message);
  }
}

/**
 * Press and hold the left mouse button (begin drag).
 */
async function dragStart() {
  try {
    await mouse.pressButton(Button.LEFT);
  } catch (err) {
    console.error('[mouse] dragStart error:', err.message);
  }
}

/**
 * Release the left mouse button (end drag).
 */
async function dragEnd() {
  try {
    await mouse.releaseButton(Button.LEFT);
  } catch (err) {
    console.error('[mouse] dragEnd error:', err.message);
  }
}

module.exports = {
  setSensitivity,
  moveMouse,
  click,
  doubleClick,
  scroll,
  dragStart,
  dragEnd,
};
