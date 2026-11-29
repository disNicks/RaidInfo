export function middleMarks(onMark, {delay = 320, maxDistance = 24} = {}) {
  let pending, timer;
  function cancel() {
    clearTimeout(timer);
    pending = undefined;
  }
  function flush() {
    const click = pending;
    cancel();
    if (click) onMark(click.point, 'pin');
  }
  function click(point, x, y, time = performance.now()) {
    if (pending && time - pending.time <= delay && Math.hypot(x-pending.x, y-pending.y) <= maxDistance) {
      cancel();
      onMark(point, 'enemy');
      return;
    }
    flush();
    pending = {point,x,y,time};
    timer = setTimeout(flush, delay);
  }
  return {click,cancel};
}
