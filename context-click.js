function isDoubleRightClick(previous, point, now = Date.now(), interval = 550, distance = 28) {
  if (!previous || !point || !Number.isFinite(previous.time) || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
  const elapsed = now - previous.time;
  return elapsed >= 0 && elapsed <= interval && Math.hypot(point.x - previous.x, point.y - previous.y) <= distance;
}

module.exports = { isDoubleRightClick };
