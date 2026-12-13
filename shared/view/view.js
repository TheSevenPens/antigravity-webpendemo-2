(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});

  const ZOOM_LADDER = [
    0.031, 0.063, 0.083, 0.125, 0.167, 0.25, 0.33, 0.5, 0.67,
    1.0,
    1.5, 2.0, 3.0, 4.0, 6.0, 8.0, 12.0, 16.0, 24.0, 32.0, 64.0
  ];

  function normalizeAngleDeg(deg) {
    let a = ((deg + 180) % 360 + 360) % 360 - 180;
    if (a <= -180) a += 360;
    if (Math.abs(a) < 1e-9) a = 0;
    return a;
  }

  function clampZoom(z) {
    return Math.max(ZOOM_LADDER[0], Math.min(ZOOM_LADDER[ZOOM_LADDER.length - 1], z));
  }

  // Single authoritative view transform:
  //   view = pan + R(angle) * zoom * diag(flipH ? -1 : 1, flipV ? -1 : 1) * doc
  // Exact 2x2 matrix coefficients built directly (never chained DOMMatrix) — Part 2, 1-view.md (M29).
  function ViewTransform(options) {
    const o = options || {};
    this.zoom = o.zoom !== undefined ? clampZoom(o.zoom) : 1.0;
    this.angleDeg = o.angleDeg !== undefined ? normalizeAngleDeg(o.angleDeg) : 0;
    this.flipH = Boolean(o.flipH);
    this.flipV = Boolean(o.flipV);
    this.panX = o.panX || 0;
    this.panY = o.panY || 0;
  }

  ViewTransform.prototype.isQuarterTurn = function () {
    const rounded = Math.round(this.angleDeg);
    return Math.abs(this.angleDeg - rounded) < 1e-6 && (((rounded % 90) + 90) % 90) === 0;
  };

  ViewTransform.prototype.isIntegerZoom = function () {
    return this.zoom >= 1 - 1e-9 && Math.abs(this.zoom - Math.round(this.zoom)) < 1e-6;
  };

  // Snap pan to whole device pixels whenever at exact integer zoom & quarter turn (V4, V9, M30)
  ViewTransform.prototype.snapPanIfExact = function () {
    if (this.isQuarterTurn() && this.isIntegerZoom()) {
      this.panX = Math.round(this.panX);
      this.panY = Math.round(this.panY);
    }
  };

  // Resampling rule (Part 2, 1-view.md, V5):
  // - Quarter turn & zoom >= 100%: nearest neighbour (exact 100%, crisp squares zoomed in)
  // - Quarter turn & zoom < 100%: smoothing (no aliasing)
  // - Rotated non-quarter-turn: smooth below 200%, nearest neighbour >= 200%
  ViewTransform.prototype.shouldSmooth = function () {
    if (this.isQuarterTurn()) {
      return this.zoom < 1.0 - 1e-6;
    }
    return this.zoom < 2.0 - 1e-6;
  };

  ViewTransform.prototype.getMatrix = function () {
    const rad = (this.angleDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const sx = this.flipH ? -1 : 1;
    const sy = this.flipV ? -1 : 1;
    const z = this.zoom;
    return {
      a: cos * z * sx,
      b: sin * z * sx,
      c: -sin * z * sy,
      d: cos * z * sy,
      e: this.panX,
      f: this.panY
    };
  };

  ViewTransform.prototype.docToView = function (dx, dy) {
    const m = this.getMatrix();
    return {
      x: m.a * dx + m.c * dy + m.e,
      y: m.b * dx + m.d * dy + m.f
    };
  };

  ViewTransform.prototype.viewToDoc = function (vx, vy) {
    const m = this.getMatrix();
    const det = m.a * m.d - m.b * m.c;
    const rx = vx - m.e;
    const ry = vy - m.f;
    return {
      x: (m.d * rx - m.c * ry) / det,
      y: (-m.b * rx + m.a * ry) / det
    };
  };

  // Transform screen-space azimuth (radians, 0=+X, CW) into document space via exact M^-1 (V6, V8, V12, M31)
  ViewTransform.prototype.viewAzimuthToDoc = function (azimuthRad) {
    const rad = (this.angleDeg * Math.PI) / 180;
    const a = azimuthRad - rad;
    const sx = this.flipH ? -1 : 1;
    const sy = this.flipV ? -1 : 1;
    return Math.atan2(sy * Math.sin(a), sx * Math.cos(a));
  };

  // Transform screen-space barrel twist (degrees) into document space
  ViewTransform.prototype.viewTwistToDoc = function (twistDeg) {
    let t = twistDeg - this.angleDeg;
    if (this.flipH !== this.flipV) t = -t;
    return ((t % 360) + 360) % 360;
  };

  ViewTransform.prototype.panBy = function (dvx, dvy) {
    this.panX += dvx;
    this.panY += dvy;
    this.snapPanIfExact();
  };

  ViewTransform.prototype.setZoomAbout = function (newZoom, viewX, viewY) {
    const anchor = this.viewToDoc(viewX, viewY);
    this.zoom = clampZoom(newZoom);
    const after = this.docToView(anchor.x, anchor.y);
    this.panX += viewX - after.x;
    this.panY += viewY - after.y;
    this.snapPanIfExact();
  };

  ViewTransform.prototype.stepZoomIn = function (viewX, viewY) {
    let target = ZOOM_LADDER[ZOOM_LADDER.length - 1];
    for (let i = 0; i < ZOOM_LADDER.length; i++) {
      if (ZOOM_LADDER[i] > this.zoom * 1.001) {
        target = ZOOM_LADDER[i];
        break;
      }
    }
    this.setZoomAbout(target, viewX, viewY);
    return this.zoom;
  };

  ViewTransform.prototype.stepZoomOut = function (viewX, viewY) {
    let target = ZOOM_LADDER[0];
    for (let i = ZOOM_LADDER.length - 1; i >= 0; i--) {
      if (ZOOM_LADDER[i] < this.zoom * 0.999) {
        target = ZOOM_LADDER[i];
        break;
      }
    }
    this.setZoomAbout(target, viewX, viewY);
    return this.zoom;
  };

  ViewTransform.prototype.setAngleAbout = function (newAngleDeg, viewX, viewY) {
    const anchor = this.viewToDoc(viewX, viewY);
    this.angleDeg = normalizeAngleDeg(newAngleDeg);
    const after = this.docToView(anchor.x, anchor.y);
    this.panX += viewX - after.x;
    this.panY += viewY - after.y;
    this.snapPanIfExact();
  };

  ViewTransform.prototype.stepRotateAbout = function (deltaDeg, viewX, viewY) {
    // Whole degrees so 24 steps of 15 deg return to exact 0 deg (V11)
    const next = normalizeAngleDeg(Math.round(this.angleDeg) + Math.round(deltaDeg));
    this.setAngleAbout(next, viewX, viewY);
    return this.angleDeg;
  };

  ViewTransform.prototype.resetRotationAbout = function (viewX, viewY) {
    this.setAngleAbout(0, viewX, viewY);
  };

  ViewTransform.prototype.toggleFlipHAbout = function (viewX, viewY) {
    const anchor = this.viewToDoc(viewX, viewY);
    this.flipH = !this.flipH;
    const after = this.docToView(anchor.x, anchor.y);
    this.panX += viewX - after.x;
    this.panY += viewY - after.y;
    this.snapPanIfExact();
  };

  ViewTransform.prototype.toggleFlipVAbout = function (viewX, viewY) {
    const anchor = this.viewToDoc(viewX, viewY);
    this.flipV = !this.flipV;
    const after = this.docToView(anchor.x, anchor.y);
    this.panX += viewX - after.x;
    this.panY += viewY - after.y;
    this.snapPanIfExact();
  };

  // Fit: whole document centred in view; resets rotation and mirroring (stated convention)
  ViewTransform.prototype.fitDocument = function (docW, docH, viewW, viewH, marginPx) {
    const pad = marginPx !== undefined ? marginPx : 24;
    const availW = Math.max(16, viewW - pad * 2);
    const availH = Math.max(16, viewH - pad * 2);
    this.angleDeg = 0;
    this.flipH = false;
    this.flipV = false;
    this.zoom = clampZoom(Math.min(availW / docW, availH / docH));
    this.panX = (viewW - docW * this.zoom) * 0.5;
    this.panY = (viewH - docH * this.zoom) * 0.5;
    this.snapPanIfExact();
  };

  // 100%: exact 1 document pixel per device pixel about the view centre
  ViewTransform.prototype.setActualPixels = function (viewW, viewH) {
    this.setZoomAbout(1.0, viewW * 0.5, viewH * 0.5);
  };

  // Keep the document point at the old view centre at the new view centre (Tab / resize — V13)
  ViewTransform.prototype.preserveCenterOnResize = function (oldW, oldH, newW, newH) {
    if (oldW <= 0 || oldH <= 0 || newW <= 0 || newH <= 0) return;
    const docCenter = this.viewToDoc(oldW * 0.5, oldH * 0.5);
    const nowAt = this.docToView(docCenter.x, docCenter.y);
    this.panX += (newW * 0.5) - nowAt.x;
    this.panY += (newH * 0.5) - nowAt.y;
    this.snapPanIfExact();
  };

  // Project a document rect to a clamped integer view-pixel bounding box for clipped redraws (PF7)
  ViewTransform.prototype.docRectToViewBounds = function (rect, viewW, viewH) {
    if (!rect) return null;
    const x0 = rect.x, y0 = rect.y, x1 = rect.x + rect.w, y1 = rect.y + rect.h;
    const p0 = this.docToView(x0, y0);
    const p1 = this.docToView(x1, y0);
    const p2 = this.docToView(x1, y1);
    const p3 = this.docToView(x0, y1);
    const minX = Math.max(0, Math.floor(Math.min(p0.x, p1.x, p2.x, p3.x)) - 2);
    const minY = Math.max(0, Math.floor(Math.min(p0.y, p1.y, p2.y, p3.y)) - 2);
    const maxX = Math.min(viewW, Math.ceil(Math.max(p0.x, p1.x, p2.x, p3.x)) + 2);
    const maxY = Math.min(viewH, Math.ceil(Math.max(p0.y, p1.y, p2.y, p3.y)) + 2);
    if (maxX <= minX || maxY <= minY) return null;
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  };

  ViewTransform.prototype.formatZoomPercent = function () {
    const pct = this.zoom * 100;
    if (pct >= 10) return Math.round(pct) + '%';
    return pct.toFixed(1) + '%';
  };

  const api = { ViewTransform, ZOOM_LADDER, normalizeAngleDeg, clampZoom };
  ns.view = api;
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
