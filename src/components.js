/* global AFRAME, THREE */
import './player-info';
import './change-room';

// Memory/perf: cap the renderer pixel ratio on high-DPI (retina/mobile) screens.
// A 2x display renders a 4x-larger framebuffer; clamping the ratio cuts that VRAM
// with only minor sharpness loss. WebXR controls its own resolution, so this only
// affects the desktop/mobile canvas and leaves in-headset VR quality untouched.
AFRAME.registerSystem('perf-renderer', {
  init: function () {
    const sceneEl = this.sceneEl;
    const MAX_RATIO = 1.5;
    const cap = () => {
      const r = sceneEl.renderer;
      if (!r) return;
      r.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_RATIO));
    };
    if (sceneEl.hasLoaded) cap();
    else sceneEl.addEventListener('loaded', cap);
    // Re-apply after leaving VR (WebXR resets the ratio on entry/exit).
    sceneEl.addEventListener('exit-vr', cap);
  },
});

AFRAME.registerComponent('spawn-in-circle', {
  schema: {
    radius: { type: 'number', default: 1 },
  },

  init: function () {
    const el = this.el;
    const center = el.getAttribute('position');

    const angleRad = this.getRandomAngleInRadians();
    const circlePoint = this.randomPointOnCircle(this.data.radius, angleRad);
    const worldPoint = { x: circlePoint.x + center.x, y: center.y, z: circlePoint.y + center.z };
    el.setAttribute('position', worldPoint);

    // const angleDeg = (angleRad * 180) / Math.PI;
    // const angleToCenter = -1 * angleDeg + 90;
    // angleRad = THREE.MathUtils.degToRad(angleToCenter);
    // el.object3D.rotation.set(0, angleRad, 0);
  },

  getRandomAngleInRadians: function () {
    return Math.PI * 2 * (Math.floor(Math.random() * 8) / 8.0);
  },

  randomPointOnCircle: function (radius, angleRad) {
    const x = Math.cos(angleRad) * radius;
    const y = Math.sin(angleRad) * radius;
    return { x: x, y: y };
  },
});
