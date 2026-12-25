import { useEffect, useRef, useState } from 'react';
import type * as React from 'react';
import type { ConflictEdge, GravityState, PluginMode, PluginNode } from '../../src-core/types';
import { CATEGORY_META, MODE_META, healthOf, healthPalette } from '../../src-core/types';
import { clamp, hashString, mixHex } from '../lib/color';
import { formatInt } from '../lib/format';
import { PlanetGlyph, hasPlanetRing, planetRadius } from './PlanetGlyph';

export type Selection = { type: 'planet'; id: string } | { type: 'edge'; id: string } | null;

export interface FocusRequest {
  planetId: string;
  nonce: number;
}

export interface OrreryProps {
  state: GravityState;
  visibleIds: Set<string>;
  showArcs: boolean;
  showOrbitLabels: boolean;
  showAllEdgeLabels?: boolean;
  paused: boolean;
  reducedMotion: boolean;
  drawerOpen: boolean;
  selection: Selection;
  focusRequest: FocusRequest | null;
  resetNonce: number;
  onSelectPlanet: (id: string) => void;
  onSelectEdge: (id: string) => void;
  onClearSelection: () => void;
  onStageMode: (pluginId: string, mode: PluginMode) => void;
}

interface Layout {
  w: number;
  h: number;
  cx: number;
  cy: number;
  R: number;
  orbitR: Record<PluginMode, number>;
}

interface Particle {
  drift: number;
  driftVel: number;
  radius: number;
  radiusVel: number;
  slotOffset: number;
  slotVel: number;
  angle: number;
  x: number;
  y: number;
  lastInjected: number;
}

interface Bubble {
  id: string;
  pluginId: string;
  delta: number;
  born: number;
}

interface Ripple {
  id: string;
  born: number;
}

interface DragState {
  id: string;
  x: number;
  y: number;
  targetMode: PluginMode;
  moved: boolean;
  startClientX: number;
  startClientY: number;
  pointerId: number;
}

interface PanState {
  pointerId: number;
  startX: number;
  startY: number;
  viewX: number;
  viewY: number;
  moved: boolean;
}

const MODE_ORDER: PluginMode[] = ['core', 'ondemand', 'dormant'];
const MODE_SLOT_OFFSET: Record<PluginMode, number> = {
  core: -Math.PI / 2 + 0.20,
  ondemand: -Math.PI / 2 + 0.78,
  dormant: -Math.PI / 2 - 0.26,
};

function layoutFor(w: number, h: number): Layout {
  const R = clamp(Math.min(h * 0.355, w * 0.31), 180, 450);
  return {
    w,
    h,
    cx: w / 2,
    cy: h * 0.5 + 4,
    R,
    orbitR: { core: R * 0.55, ondemand: R * 0.78, dormant: R },
  };
}

function slotAngle(mode: PluginMode, index: number, count: number): number {
  return MODE_SLOT_OFFSET[mode] + (index / Math.max(1, count)) * Math.PI * 2;
}

function wrapSlotNear(target: number, current: number): number {
  let next = target;
  while (next - current > Math.PI) next -= Math.PI * 2;
  while (next - current < -Math.PI) next += Math.PI * 2;
  return next;
}

function baseDriftSpeed(id: string): number {
  // One shared, glacial drift keeps even spacing on every orbit. All planets
  // rotate together, so gaps between them stay open for labels and for focus.
  void id;
  return 0.0082;
}

function initialDrift(id: string): number {
  return ((hashString(id + 'd') % 100) / 100 - 0.5) * 0.12;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

/** Interpolate the star's colour temperature smoothly across health bands. */
function paletteForPercent(percent: number) {
  const blue = healthPalette('healthy');
  const amber = healthPalette('elevated');
  const coral = healthPalette('crowded');
  const lerp = (a: string, b: string, t: number) => mixHex(a, b, clamp(t, 0, 1));
  if (percent <= 52) return blue;
  if (percent < 68) {
    const t = (percent - 52) / 16;
    return { label: percent >= 60 ? amber.label : blue.label, core: lerp(blue.core, amber.core, t), mid: lerp(blue.mid, amber.mid, t), glow: lerp(blue.glow, amber.glow, t), rim: lerp(blue.rim, amber.rim, t) };
  }
  if (percent <= 77) return { ...amber, label: amber.label };
  if (percent < 88) {
    const t = (percent - 77) / 11;
    return { label: percent > 82 ? coral.label : amber.label, core: lerp(amber.core, coral.core, t), mid: lerp(amber.mid, coral.mid, t), glow: lerp(amber.glow, coral.glow, t), rim: lerp(amber.rim, coral.rim, t) };
  }
  return coral;
}

function arcGeometry(a: { x: number; y: number }, b: { x: number; y: number }) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy) || 1;
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const radialLen = Math.hypot(mx, my);
  let nx: number;
  let ny: number;
  if (radialLen > 8) {
    nx = mx / radialLen;
    ny = my / radialLen;
  } else {
    nx = -dy / dist;
    ny = dx / dist;
  }
  const bow = clamp(dist * 0.21, 18, 96);
  const cxp = mx + nx * bow + (-dy / dist) * dist * 0.035;
  const cyp = my + ny * bow + (dx / dist) * dist * 0.035;
  const path = `M ${a.x.toFixed(2)} ${a.y.toFixed(2)} Q ${cxp.toFixed(2)} ${cyp.toFixed(2)} ${b.x.toFixed(2)} ${b.y.toFixed(2)}`;
  const pointAt = (t: number) => {
    const inv = 1 - t;
    return {
      x: inv * inv * a.x + 2 * inv * t * cxp + t * t * b.x,
      y: inv * inv * a.y + 2 * inv * t * cyp + t * t * b.y,
    };
  };
  const mid = pointAt(0.5);
  const label = radialLen > 8
    ? { x: mid.x - (mx / radialLen) * 15, y: mid.y - (my / radialLen) * 15 }
    : mid;
  return { path, pointAt, mid, label };
}

/**
 * Place an orbit label in the widest available gap, slightly inside the ring,
 * and let it drift with the planets so it never gets buried under a sphere.
 */
function labelAnchor(
  mode: PluginMode, memberIds: string[], particles: Map<string, Particle>, orbitR: Record<PluginMode, number>,
) {
  const count = memberIds.length;
  const preferred = -2.25;
  let gapAngle = preferred;
  if (count > 0) {
    let bestDistance = Infinity;
    for (let index = 0; index < count; index += 1) {
      const mid = slotAngle(mode, index, count) + Math.PI / count;
      let normalized = ((mid + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
      let distance = Math.abs(normalized - preferred);
      if (distance > Math.PI) distance = Math.PI * 2 - distance;
      if (distance < bestDistance) { bestDistance = distance; gapAngle = normalized; }
    }
  }
  const drift = count > 0 ? (particles.get(memberIds[0])?.drift ?? 0) : 0;
  const angle = gapAngle + drift;
  const radius = orbitR[mode] - (mode === 'core' ? 27 : 25);
  return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius + 3 };
}

/**
 * Interactive orrery in SVG. Physics, camera and hit testing share one world
 * coordinate space so zooming and dragging remain exact at any resolution.
 */
export function Orrery(props: OrreryProps) {
  const {
    state, visibleIds, showArcs, showOrbitLabels, showAllEdgeLabels = false, paused, reducedMotion, drawerOpen, selection,
    focusRequest, resetNonce, onSelectPlanet, onSelectEdge, onClearSelection, onStageMode,
  } = props;

  const svgRef = useRef<SVGSVGElement | null>(null);
  const [size, setSize] = useState(() => ({ w: typeof window === 'undefined' ? 1440 : window.innerWidth, h: typeof window === 'undefined' ? 900 : window.innerHeight }));
  const sizeRef = useRef(size);
  const layout = layoutFor(size.w, size.h);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  sizeRef.current = size;

  const [, setFrame] = useState(0);
  const particlesRef = useRef<Map<string, Particle>>(new Map());
  const bubblesRef = useRef<Bubble[]>([]);
  const ripplesRef = useRef<Ripple[]>([]);
  const viewRef = useRef({ x: 0, y: 0, scale: 1 });
  const viewTargetRef = useRef({ x: 0, y: 0, scale: 1 });
  const smoothPercentRef = useRef(state.totals.percent);
  const focusRef = useRef<{ id: string; until: number } | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const panRef = useRef<PanState | null>(null);
  const suppressClickRef = useRef(false);
  const hoverPlanetRef = useRef<string | null>(null);
  const hoverEdgeRef = useRef<string | null>(null);
  const edgeFlowRef = useRef<Record<string, number>>({});
  const onStageModeRef = useRef(onStageMode);
  onStageModeRef.current = onStageMode;

  // Latest props for the persistent animation loop.
  const stateRef = useRef(state);
  stateRef.current = state;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const reducedRef = useRef(reducedMotion);
  reducedRef.current = reducedMotion;
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const visibleRef = useRef(visibleIds);
  visibleRef.current = visibleIds;
  const showArcsRef = useRef(showArcs);
  showArcsRef.current = showArcs;

  const [hoverPlanet, setHoverPlanetState] = useState<string | null>(null);
  const [hoverEdge, setHoverEdgeState] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [panningNow, setPanningNow] = useState(false);

  const setHoverPlanet = (id: string | null) => {
    hoverPlanetRef.current = id;
    setHoverPlanetState(id);
  };
  const setHoverEdge = (id: string | null) => {
    hoverEdgeRef.current = id;
    setHoverEdgeState(id);
  };

  function ensureParticles(plugins: PluginNode[]) {
    const particles = particlesRef.current;
    const valid = new Set(plugins.map((plugin) => plugin.id));
    for (const id of [...particles.keys()]) if (!valid.has(id)) particles.delete(id);
    const members: Record<PluginMode, string[]> = { core: [], ondemand: [], dormant: [] };
    for (const plugin of plugins) members[plugin.mode].push(plugin.id);
    const lay = layoutRef.current;
    for (const plugin of plugins) {
      if (particles.has(plugin.id)) continue;
      const index = members[plugin.mode].indexOf(plugin.id);
      const count = members[plugin.mode].length;
      const slot = slotAngle(plugin.mode, index, count);
      const radius = lay.orbitR[plugin.mode];
      const drift = initialDrift(plugin.id);
      const angle = slot + drift;
      particles.set(plugin.id, {
        drift,
        driftVel: 0,
        radius,
        radiusVel: 0,
        slotOffset: slot,
        slotVel: 0,
        angle,
        x: Math.cos(angle) * radius,
        y: Math.sin(angle) * radius,
        lastInjected: plugin.injectedTokens,
      });
    }
  }

  ensureParticles(state.plugins);

  /* Resize handling. */
  useEffect(() => {
    const svg = svgRef.current;
    const measure = () => {
      const rect = svg?.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect?.width || window.innerWidth));
      const h = Math.max(1, Math.round(rect?.height || window.innerHeight));
      sizeRef.current = { w, h };
      setSize({ w, h });
    };
    const onResize = () => {
      measure();
    };
    // The sidebar panel is a column of the window: measure the SVG itself.
    measure();
    const observer = typeof ResizeObserver !== 'undefined' && svg ? new ResizeObserver(measure) : null;
    observer?.observe(svg as Element);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      observer?.disconnect();
    };
  }, []);

  /* Reset the camera smoothly when asked. */
  useEffect(() => {
    if (resetNonce <= 0) return;
    focusRef.current = null;
    viewTargetRef.current = { x: 0, y: 0, scale: 1 };
  }, [resetNonce]);

  /* A search result asks the camera to fly to a specific planet. */
  useEffect(() => {
    if (!focusRequest) return;
    focusRef.current = { id: focusRequest.planetId, until: performance.now() + 9000 };
  }, [focusRequest?.nonce, focusRequest?.planetId]);

  /* Wheel zoom about the cursor. */
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const target = event.target as Element | null;
      if (target && target.closest('[data-hud-interactive="true"]')) return;
      const rect = svg.getBoundingClientRect();
      const lay = layoutRef.current;
      const px = (event.clientX - rect.left) * (lay.w / Math.max(1, rect.width));
      const py = (event.clientY - rect.top) * (lay.h / Math.max(1, rect.height));
      const view = viewRef.current;
      const wx = (px - lay.cx - view.x) / view.scale;
      const wy = (py - lay.cy - view.y) / view.scale;
      const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
      const nextScale = clamp(view.scale * Math.exp(-delta * 0.00115), 0.62, 2.5);
      const next = { x: px - lay.cx - wx * nextScale, y: py - lay.cy - wy * nextScale, scale: nextScale };
      viewRef.current = { ...next };
      viewTargetRef.current = { ...next };
      focusRef.current = null;
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, []);

  /* The single animation loop: planetary spring physics, camera, ripples, flow. */
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      const currentState = stateRef.current;
      const plugins = currentState.plugins;
      const particles = particlesRef.current;
      const lay = layoutFor(sizeRef.current.w, sizeRef.current.h);
      layoutRef.current = lay;
      ensureParticles(plugins);

      const effectivePaused = pausedRef.current || reducedRef.current;
      const sel = selectionRef.current;
      const locked = new Set<string>();
      if (hoverPlanetRef.current) locked.add(hoverPlanetRef.current);
      if (hoverEdgeRef.current) {
        const edge = currentState.conflicts.find((row) => row.id === hoverEdgeRef.current);
        if (edge) { locked.add(edge.a); locked.add(edge.b); }
      }
      if (sel?.type === 'planet') locked.add(sel.id);
      if (sel?.type === 'edge') {
        const edge = currentState.conflicts.find((row) => row.id === sel.id);
        if (edge) { locked.add(edge.a); locked.add(edge.b); }
      }
      if (dragRef.current) locked.add(dragRef.current.id);
      let activeFocusId: string | null = null;
      if (focusRef.current && now < focusRef.current.until) {
        activeFocusId = focusRef.current.id;
        locked.add(activeFocusId);
      }

      const members: Record<PluginMode, string[]> = { core: [], ondemand: [], dormant: [] };
      for (const plugin of plugins) members[plugin.mode].push(plugin.id);

      for (const plugin of plugins) {
        const particle = particles.get(plugin.id);
        if (!particle) continue;
        const delta = plugin.injectedTokens - particle.lastInjected;
        if (Math.abs(delta) > 0) {
          bubblesRef.current.push({ id: `b_${now}_${Math.random().toString(36).slice(2, 6)}`, pluginId: plugin.id, delta, born: now });
          ripplesRef.current.push({ id: `r_${now}`, born: now });
          particle.lastInjected = plugin.injectedTokens;
        }
        const idx = members[plugin.mode].indexOf(plugin.id);
        const count = Math.max(1, members[plugin.mode].length);
        const targetSlot = wrapSlotNear(slotAngle(plugin.mode, idx, count), particle.slotOffset);
        particle.slotVel += (targetSlot - particle.slotOffset) * 9.5 * dt;
        particle.slotVel *= Math.exp(-4.7 * dt);
        particle.slotOffset += particle.slotVel * dt;

        const targetRadius = lay.orbitR[plugin.mode];
        particle.radiusVel += (targetRadius - particle.radius) * 14.5 * dt;
        particle.radiusVel *= Math.exp(-6.2 * dt);
        particle.radius += particle.radiusVel * dt;

        const desiredSpeed = effectivePaused || locked.has(plugin.id) ? 0 : baseDriftSpeed(plugin.id);
        particle.driftVel += (desiredSpeed - particle.driftVel) * (1 - Math.exp(-dt * 2.3));
        particle.drift += particle.driftVel * dt;

        particle.angle = particle.drift + particle.slotOffset;
        particle.x = Math.cos(particle.angle) * particle.radius;
        particle.y = Math.sin(particle.angle) * particle.radius;
      }

      // Overlay drag position without disturbing the spring target until release.
      const drag = dragRef.current;
      if (drag) {
        const p = particles.get(drag.id);
        if (p) {
          p.x = drag.x;
          p.y = drag.y;
        }
      }

      // Camera: when focusing, follow the (locked) target planet at a gentle zoom.
      if (activeFocusId) {
        const targetParticle = particles.get(activeFocusId);
        if (targetParticle) {
          const zoom = 1.42;
          viewTargetRef.current = { x: -targetParticle.x * zoom, y: -targetParticle.y * zoom, scale: zoom };
        }
      }
      const view = viewRef.current;
      const target = viewTargetRef.current;
      const follow = 1 - Math.exp(-dt * 8);
      view.x += (target.x - view.x) * follow;
      view.y += (target.y - view.y) * follow;
      view.scale += (target.scale - view.scale) * follow;

      // Smooth star temperature and prune ephemeral effects.
      smoothPercentRef.current += (currentState.totals.percent - smoothPercentRef.current) * (1 - Math.exp(-dt * 3));
      bubblesRef.current = bubblesRef.current.filter((bubble) => now - bubble.born < 2200);
      ripplesRef.current = ripplesRef.current.filter((ripple) => now - ripple.born < 1700);

      // Flow particles: accumulate per-edge time only while the edge is active and unlocked.
      const flow = edgeFlowRef.current;
      for (const edge of currentState.conflicts) {
        if (flow[edge.id] === undefined) flow[edge.id] = (hashString(edge.id) % 1000) / 1000;
        const edgeLocked = effectivePaused || hoverEdgeRef.current === edge.id || locked.has(edge.a) || locked.has(edge.b) || !showArcsRef.current;
        if (!edgeLocked) flow[edge.id] = (flow[edge.id] + dt * 0.16) % 1;
      }

      setFrame((value) => (value + 1) % 100000);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  /* ---------- coordinate helpers for pointer interaction ---------- */
  const toWorldPoint = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const lay = layoutRef.current;
    const px = (clientX - rect.left) * (lay.w / Math.max(1, rect.width));
    const py = (clientY - rect.top) * (lay.h / Math.max(1, rect.height));
    const view = viewRef.current;
    return { x: (px - lay.cx - view.x) / view.scale, y: (py - lay.cy - view.y) / view.scale };
  };

  const modeForRadius = (radius: number): PluginMode => {
    const lay = layoutRef.current;
    if (stateRef.current.info.capabilities.lazyLoad) {
      if (radius >= (lay.orbitR.ondemand + lay.orbitR.dormant) / 2) return 'dormant';
      if (radius >= (lay.orbitR.core + lay.orbitR.ondemand) / 2) return 'ondemand';
      return 'core';
    }
    return radius >= (lay.orbitR.core + lay.orbitR.dormant) / 2 ? 'dormant' : 'core';
  };

  /* ---------- planet pointer handlers ---------- */
  const handlePlanetPointerDown = (plugin: PluginNode, event: React.PointerEvent<SVGGElement>) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    const particle = particlesRef.current.get(plugin.id);
    if (!particle) return;
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* ignore */ }
    dragRef.current = {
      id: plugin.id,
      x: particle.x,
      y: particle.y,
      targetMode: plugin.mode,
      moved: false,
      startClientX: event.clientX,
      startClientY: event.clientY,
      pointerId: event.pointerId,
    };
    suppressClickRef.current = false;
    setDraggingId(plugin.id);
  };

  const handlePlanetPointerMove = (event: React.PointerEvent<SVGGElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!drag.moved) {
      if (Math.hypot(event.clientX - drag.startClientX, event.clientY - drag.startClientY) > 4) drag.moved = true;
      else return;
    }
    suppressClickRef.current = true;
    const point = toWorldPoint(event.clientX, event.clientY);
    drag.x = point.x;
    drag.y = point.y;
    drag.targetMode = modeForRadius(Math.hypot(point.x, point.y));
  };

  const finishDrag = (plugin: PluginNode, event: React.PointerEvent<SVGGElement>, cancelled = false) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
    dragRef.current = null;
    setDraggingId(null);
    if (drag.moved && !cancelled) {
      suppressClickRef.current = true;
      const particle = particlesRef.current.get(plugin.id);
      if (particle) {
        const radius = Math.max(20, Math.hypot(drag.x, drag.y));
        const angle = Math.atan2(drag.y, drag.x);
        particle.radius = radius;
        particle.radiusVel = 0;
        particle.angle = angle;
        particle.drift = angle - particle.slotOffset;
        particle.x = drag.x;
        particle.y = drag.y;
      }
      if (drag.targetMode !== plugin.mode) onStageModeRef.current(plugin.id, drag.targetMode);
    } else if (!drag.moved) {
      suppressClickRef.current = false;
    }
  };

  const handlePlanetClick = (plugin: PluginNode, event: React.MouseEvent) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    event.stopPropagation();
    onSelectPlanet(plugin.id);
  };

  const handlePlanetDoubleClick = (plugin: PluginNode, event: React.MouseEvent) => {
    event.stopPropagation();
    const next: PluginMode = plugin.mode === 'dormant' ? 'core' : 'dormant';
    onStageModeRef.current(plugin.id, next);
  };

  /* ---------- background pan / click / reset ---------- */
  const handleSvgPointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return;
    const target = event.target as Element;
    if (target.getAttribute('data-background') !== 'true') return;
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* ignore */ }
    panRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      viewX: viewRef.current.x,
      viewY: viewRef.current.y,
      moved: false,
    };
  };

  const handleSvgPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const pan = panRef.current;
    if (!pan || pan.pointerId !== event.pointerId) return;
    const dx = event.clientX - pan.startX;
    const dy = event.clientY - pan.startY;
    if (!pan.moved && Math.hypot(dx, dy) > 3) {
      pan.moved = true;
      setPanningNow(true);
    }
    if (pan.moved) {
      const next = { ...viewRef.current, x: pan.viewX + dx, y: pan.viewY + dy };
      viewRef.current = next;
      viewTargetRef.current = { ...next };
      focusRef.current = null;
    }
  };

  const handleSvgPointerUp = (event: React.PointerEvent<SVGSVGElement>) => {
    const pan = panRef.current;
    if (!pan || pan.pointerId !== event.pointerId) return;
    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
    panRef.current = null;
    setPanningNow(false);
    if (!pan.moved) onClearSelection();
  };

  const handleSvgDoubleClick = (event: React.MouseEvent<SVGSVGElement>) => {
    const target = event.target as Element;
    if (target.getAttribute('data-background') === 'true') {
      onClearSelection();
      focusRef.current = null;
      viewTargetRef.current = { x: 0, y: 0, scale: 1 };
    }
  };

  /* ---------- render-time derived values ---------- */
  const now = performance.now();
  const particles = particlesRef.current;
  const palette = paletteForPercent(smoothPercentRef.current);
  const health = healthOf(smoothPercentRef.current);
  const { cx, cy, R, orbitR, w, h } = layout;
  const view = viewRef.current;
  const drawerShift = drawerOpen && w >= 1100 ? 180 : 0; // CSS also applies the visual shift; kept for label clamping decisions
  void drawerShift;

  const selectedPlanetId = selection?.type === 'planet' ? selection.id : null;
  const selectedEdge = selection?.type === 'edge' ? state.conflicts.find((edge) => edge.id === selection.id) ?? null : null;
  const selectedEdgeIds = selectedEdge ? new Set([selectedEdge.a, selectedEdge.b]) : new Set<string>();
  const highlightSet = new Set(state.highlightIds);
  const visibleEdges: ConflictEdge[] = showArcs
    ? state.conflicts.filter((edge) => visibleIds.has(edge.a) && visibleIds.has(edge.b))
    : [];

  const renderPlanets = state.plugins.filter((plugin) => visibleIds.has(plugin.id));
  const hiddenVisibleEdges = visibleEdges;

  const edgeLayouts = hiddenVisibleEdges.map((edge) => {
    const pa = particles.get(edge.a);
    const pb = particles.get(edge.b);
    if (!pa || !pb) return null;
    const geometry = arcGeometry({ x: pa.x, y: pa.y }, { x: pb.x, y: pb.y });
    const flow = edgeFlowRef.current[edge.id] ?? 0.3;
    const flowPoint = geometry.pointAt(flow);
    const showLabel = showAllEdgeLabels || edge.kind === 'hard' || hoverEdge === edge.id || selectedEdgeIds.has(edge.a) || selectedEdgeIds.has(edge.b) || hoverPlanet === edge.a || hoverPlanet === edge.b || selectedPlanetId === edge.a || selectedPlanetId === edge.b;
    return { edge, geometry, flowPoint, showLabel };
  }).filter(Boolean) as Array<{ edge: ConflictEdge; geometry: ReturnType<typeof arcGeometry>; flowPoint: { x: number; y: number }; showLabel: boolean }>;

  const starPulse = health === 'crowded' && !reducedMotion ? 1 + 0.032 * Math.sin(now * 0.00052) : 1;
  const starOpacity = health === 'crowded' && !reducedMotion ? 0.86 + 0.14 * Math.sin(now * 0.00052 + 0.6) : 1;
  const flatMode: PluginMode[] = MODE_ORDER;

  return (
    <svg
      ref={svgRef}
      className="orrery-svg"
      viewBox={`0 0 ${w} ${h}`}
      width={w}
      height={h}
      role="application"
      aria-label="Gravity planetary plugin and context radar"
      style={{ cursor: panningNow ? 'grabbing' : 'default', touchAction: 'none' }}
      onPointerDown={handleSvgPointerDown}
      onPointerMove={handleSvgPointerMove}
      onPointerUp={handleSvgPointerUp}
      onPointerCancel={handleSvgPointerUp}
      onDoubleClick={handleSvgDoubleClick}
    >
      <defs>
        <radialGradient id="star-aura" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={palette.glow} stopOpacity={health === 'crowded' ? '0.34' : '0.28'} />
          <stop offset="24%" stopColor={palette.glow} stopOpacity="0.13" />
          <stop offset="56%" stopColor={palette.glow} stopOpacity="0.035" />
          <stop offset="100%" stopColor={palette.glow} stopOpacity="0" />
        </radialGradient>
        <radialGradient id="star-halo" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={palette.mid} stopOpacity="0.62" />
          <stop offset="42%" stopColor={palette.glow} stopOpacity="0.24" />
          <stop offset="72%" stopColor={palette.glow} stopOpacity="0.06" />
          <stop offset="100%" stopColor={palette.glow} stopOpacity="0" />
        </radialGradient>
        <radialGradient id="star-core" cx="46%" cy="42%" r="62%">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="30%" stopColor={palette.core} />
          <stop offset="72%" stopColor={mixHex(palette.core, palette.mid, 0.34)} />
          <stop offset="100%" stopColor={palette.mid} />
        </radialGradient>
        <linearGradient id="star-streak" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor={palette.glow} stopOpacity="0" />
          <stop offset="50%" stopColor={palette.glow} stopOpacity="0.26" />
          <stop offset="100%" stopColor={palette.glow} stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Full-viewport interaction floor (also receives blank double-clicks). */}
      <rect data-background="true" x={0} y={0} width={w} height={h} fill="transparent" />

      <g transform={`translate(${cx + view.x} ${cy + view.y}) scale(${view.scale})`}>
        {/* Observatory astrolabe: concentric rings and hairline ticks, intentionally faint. */}
        <g pointerEvents="none" aria-hidden="true">
          <circle r={R * 1.13} fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="0.7" />
          <circle r={R * 1.245} fill="none" stroke="rgba(255,255,255,0.032)" strokeWidth="0.6" />
          <circle r={R * 0.365} fill="none" stroke="rgba(255,255,255,0.04)" strokeWidth="0.65" strokeDasharray="1 6" />
          {Array.from({ length: 72 }).map((_, index) => {
            const angle = (index / 72) * Math.PI * 2;
            const major = index % 6 === 0;
            const inner = R * (major ? 1.212 : 1.224);
            const outer = R * 1.247;
            return (
              <line
                key={`tick_${index}`}
                x1={Math.cos(angle) * inner}
                y1={Math.sin(angle) * inner}
                x2={Math.cos(angle) * outer}
                y2={Math.sin(angle) * outer}
                stroke={major ? 'rgba(210,222,238,0.2)' : 'rgba(210,222,238,0.09)'}
                strokeWidth={major ? 0.8 : 0.55}
              />
            );
          })}
          {[0, 1, 2, 3].map((index) => {
            const angle = index * (Math.PI / 2) + 0.3;
            return (
              <line
                key={`cross_${index}`}
                x1={Math.cos(angle) * R * 0.365}
                y1={Math.sin(angle) * R * 0.365}
                x2={Math.cos(angle) * R * 1.125}
                y2={Math.sin(angle) * R * 1.125}
                stroke="rgba(255,255,255,0.022)"
                strokeWidth="0.6"
              />
            );
          })}
          {flatMode.map((mode) => {
            const r = orbitR[mode];
            const dormant = mode === 'dormant';
            return (
              <g key={`orbit_${mode}`}>
                <circle
                  r={r}
                  fill="none"
                  stroke={dormant ? 'rgba(166, 180, 198, 0.28)' : mode === 'ondemand' ? 'rgba(176, 196, 220, 0.12)' : 'rgba(184, 204, 228, 0.14)'}
                  strokeWidth={dormant ? 0.9 : 0.8}
                  strokeDasharray={dormant ? '1.2 7.5' : undefined}
                  strokeLinecap="round"
                />
                {dormant && (
                  <circle r={r} fill="none" stroke="rgba(255,255,255,0.025)" strokeWidth="0.6" strokeDasharray="0.5 14" strokeLinecap="round" />
                )}
              </g>
            );
          })}
        </g>

        {/* Gravity ripples emitted from the star on a state change. */}
        <g pointerEvents="none" aria-hidden="true">
          {ripplesRef.current.map((ripple) => {
            const age = now - ripple.born;
            const maxR = orbitR.dormant * 1.12;
            return (
              <g key={ripple.id}>
                {[0, 1].map((ring) => {
                  const localAge = age - ring * 190;
                  if (localAge < 0 || localAge > 1550) return null;
                  const p = localAge / 1550;
                  return (
                    <circle
                      key={ring}
                      r={24 + (maxR - 24) * easeOutCubic(p)}
                      fill="none"
                      stroke={palette.mid}
                      strokeOpacity={(1 - p) * (ring === 0 ? 0.38 : 0.2)}
                      strokeWidth={ring === 0 ? 0.9 : 0.65}
                    />
                  );
                })}
              </g>
            );
          })}
        </g>

        {/* The Context Sun. */}
        <g pointerEvents="none" aria-hidden="true" transform={`scale(${starPulse})`} opacity={starOpacity}>
          <circle r={R * 0.8} fill="url(#star-aura)" />
          <circle r={88} fill="url(#star-halo)" />
          <circle r={36.5} fill="none" stroke={palette.mid} strokeOpacity="0.24" strokeWidth="0.8" />
          <circle r={32.3} fill="none" stroke={palette.mid} strokeOpacity="0.14" strokeWidth="0.55" strokeDasharray="0.8 4.4" />
          <ellipse cx="0" cy="0" rx="72" ry="2.6" fill="url(#star-streak)" transform="rotate(-22)" opacity="0.76" />
          <ellipse cx="0" cy="0" rx="54" ry="1.7" fill="url(#star-streak)" transform="rotate(64)" opacity="0.48" />
          <circle r={24} fill={`url(#star-core)`} />
          <circle r={24} fill="none" stroke={palette.rim} strokeOpacity="0.74" strokeWidth="0.8" />
          <circle r={28.2} fill="none" stroke={palette.mid} strokeOpacity="0.17" strokeWidth="1.7" />
          <circle r={15.6} fill="none" stroke="#FFFFFF" strokeOpacity="0.24" strokeWidth="0.6" />
          <ellipse cx={-7.2} cy={-8.3} rx={7.5} ry={4.6} fill="#FFFFFF" opacity="0.55" transform="rotate(-26 -7.2 -8.3)" />
        </g>
        <text
          x={0} y={48} textAnchor="middle" pointerEvents="none" aria-hidden="true"
          fill="rgba(219, 228, 242, 0.45)" fontSize="8.2" letterSpacing="2.15"
          fontFamily="'JetBrains Mono Variable', monospace" style={{ fontWeight: 500 }}
        >
          CONTEXT SUN
        </text>
        <text
          x={0} y={61} textAnchor="middle" pointerEvents="none" aria-hidden="true"
          fill="rgba(219, 228, 242, 0.3)" fontSize="7.6" letterSpacing="1.25"
          fontFamily="'JetBrains Mono Variable', monospace"
        >
          {state.totals.percent.toFixed(1)}% · {health === 'healthy' ? 'OPTIMAL' : health === 'elevated' ? 'ELEVATED' : 'CROWDED'}
        </text>

        {/* Gravity arcs: hard collisions are solid coral, soft overlaps dashed warm amber. */}
        <g>
          {edgeLayouts.map(({ edge, geometry, flowPoint, showLabel }) => {
            const isHard = edge.kind === 'hard';
            const color = isHard ? '#E07168' : '#D6A463';
            const active = hoverEdge === edge.id || selectedEdge?.id === edge.id || selectedPlanetId === edge.a || selectedPlanetId === edge.b || hoverPlanet === edge.a || hoverPlanet === edge.b;
            const softMax = edge.score;
            return (
              <g key={`arc_${edge.id}`}>
                <path
                  d={geometry.path}
                  fill="none"
                  stroke={color}
                  strokeWidth={isHard ? (active ? 13 : 10) : (active ? 13 : 9)}
                  strokeOpacity={0}
                  strokeLinecap="round"
                  pointerEvents="stroke"
                  style={{ cursor: 'pointer' }}
                  onPointerDown={(event) => event.stopPropagation()}
                  onPointerEnter={() => setHoverEdge(edge.id)}
                  onPointerLeave={() => { if (hoverEdgeRef.current === edge.id) setHoverEdge(null); }}
                  onClick={(event) => { event.stopPropagation(); onSelectEdge(edge.id); }}
                />
                <path
                  d={geometry.path}
                  fill="none"
                  stroke={color}
                  strokeWidth={isHard ? 1.08 : 0.95}
                  strokeOpacity={isHard ? (active ? 0.88 : 0.64) : (active ? 0.86 : 0.56)}
                  strokeDasharray={isHard ? undefined : '2 5.2'}
                  strokeLinecap="round"
                  pointerEvents="none"
                />
                {isHard ? (
                  <path d={geometry.path} fill="none" stroke={color} strokeWidth="5.5" strokeOpacity={active ? 0.07 : 0.035} pointerEvents="none" />
                ) : (
                  <g pointerEvents="none">
                    <circle cx={flowPoint.x} cy={flowPoint.y} r="6.4" fill={color} opacity={active ? 0.18 : 0.11} />
                    <circle cx={flowPoint.x} cy={flowPoint.y} r="1.9" fill="#F4D8B1" opacity={active ? 0.98 : 0.8} />
                  </g>
                )}
              </g>
            );
          })}
        </g>

        {/* Planets and their moons. */}
        {renderPlanets.map((plugin) => {
          const particle = particles.get(plugin.id);
          if (!particle) return null;
          const radius = planetRadius(plugin);
          const hasRing = hasPlanetRing(plugin);
          const drag = dragRef.current;
          const isDragging = drag?.id === plugin.id;
          const x = isDragging ? drag.x : particle.x;
          const y = isDragging ? drag.y : particle.y;
          const len = Math.hypot(x, y) || 1;
          const light = { x: -x / len, y: -y / len };
          const isSelected = selectedPlanetId === plugin.id || selectedEdgeIds.has(plugin.id);
          const isHovered = hoverPlanet === plugin.id;
          const isHighlight = highlightSet.has(plugin.id);
          const baseColor = plugin.mode === 'dormant' ? '#8A94A4' : CATEGORY_META[plugin.category].color;
          const hitRadius = radius + (hasRing ? radius * 0.95 : 0) + 7;
          const ringPad = hasRing ? radius * 1.02 + 6 : radius + 7;
          return (
            <g
              key={plugin.id}
              transform={`translate(${x.toFixed(2)} ${y.toFixed(2)})`}
              data-planet-id={plugin.id}
              style={{ cursor: isDragging ? 'grabbing' : 'pointer' }}
              pointerEvents="all"
              onPointerEnter={() => { if (!dragRef.current) setHoverPlanet(plugin.id); }}
              onPointerLeave={() => { if (!dragRef.current && hoverPlanetRef.current === plugin.id) setHoverPlanet(null); }}
              onPointerDown={(event) => handlePlanetPointerDown(plugin, event)}
              onPointerMove={handlePlanetPointerMove}
              onPointerUp={(event) => finishDrag(plugin, event)}
              onPointerCancel={(event) => finishDrag(plugin, event, true)}
              onClick={(event) => handlePlanetClick(plugin, event)}
              onDoubleClick={(event) => handlePlanetDoubleClick(plugin, event)}
              aria-label={`${plugin.name}，${MODE_META[plugin.mode].short}，约 ${formatInt(plugin.injectedTokens)} tokens`}
            >
              {/* generous transparent hit target */}
              <circle r={hitRadius} fill="transparent" />
              {(isHovered || isSelected || isHighlight || isDragging) && (
                <g pointerEvents="none">
                  {(isSelected || isDragging) && (
                    <>
                      <circle r={ringPad + 5} fill="none" stroke={baseColor} strokeOpacity="0.5" strokeWidth="0.8" />
                      <circle r={ringPad + 9} fill="none" stroke={baseColor} strokeOpacity="0.14" strokeWidth="3.2" />
                    </>
                  )}
                  {isHovered && !isSelected && (
                    <circle r={ringPad + 4} fill="none" stroke="rgba(226,235,248,0.34)" strokeWidth="0.75" strokeDasharray="1.4 4.2" strokeLinecap="round" />
                  )}
                  {isHighlight && (
                    <circle
                      r={ringPad + 6.5} fill="none" stroke="#D9AB6C" strokeOpacity="0.72" strokeWidth="0.95"
                      strokeDasharray="2.2 5.2" strokeLinecap="round"
                      className={reducedMotion ? undefined : 'highlight-orbit'}
                    />
                  )}
                </g>
              )}
              <PlanetGlyph
                plugin={plugin} radius={radius} light={light} uid={`map-${plugin.id}`}
                time={reducedMotion ? 0 : now} showMoons
              />
              {/* Drag destination cue while dragging. */}
              {isDragging && (
                <g pointerEvents="none">
                  <circle r={ringPad + 10} fill="none" stroke={drag.targetMode === 'core' ? '#8FB8E8' : drag.targetMode === 'ondemand' ? '#D6A869' : '#8792A3'} strokeOpacity="0.7" strokeWidth="0.9" strokeDasharray="1.8 4.6" />
                </g>
              )}
            </g>
          );
        })}

        {/* Orbit captions follow the open gap between planets and sit above the
            spheres on a whisper of dark glass, so they remain legible in dense
            real-world profiles without turning into a blocking overlay. */}
        {showOrbitLabels && (
          <g pointerEvents="none" aria-hidden="true">
            {flatMode.map((mode) => {
              const memberIds = state.plugins.filter((plugin) => plugin.mode === mode).map((plugin) => plugin.id);
              const point = labelAnchor(mode, memberIds, particles, orbitR);
              const label = mode === 'core' ? 'CORE · 常驻' : mode === 'ondemand' ? 'ON-DEMAND · 按需' : 'KUIPER · 休眠';
              let approxWidth = 14;
              for (const char of label) {
                if (/[\u4e00-\u9fff]/.test(char)) approxWidth += 9.4;
                else if (char === ' ') approxWidth += 2.6;
                else approxWidth += 5.4;
              }
              const width = Math.max(50, approxWidth);
              const active = memberIds.length > 0;
              return (
                <g key={`orbit_label_${mode}`} transform={`translate(${point.x.toFixed(2)} ${point.y.toFixed(2)})`} opacity={active ? 1 : 0.62}>
                  <rect x={-width / 2} y={-8.6} width={width} height={17.2} rx={8.6} fill="rgba(6, 10, 17, 0.72)" stroke="rgba(255,255,255,0.06)" strokeWidth="0.6" />
                  <text
                    x={0} y={2.85}
                    textAnchor="middle"
                    fontSize="8.3"
                    letterSpacing="1.35"
                    fill={mode === 'dormant' ? 'rgba(196,206,220,0.56)' : mode === 'ondemand' ? 'rgba(222,201,166,0.68)' : 'rgba(212,225,241,0.72)'}
                    fontFamily="'JetBrains Mono Variable', 'SFMono-Regular', monospace"
                    style={{ fontWeight: 470 }}
                  >
                    {label}
                  </text>
                </g>
              );
            })}
          </g>
        )}

        {/* Edge percentage capsules sit above planets and are clickable focus targets. */}
        <g>
          {edgeLayouts.map(({ edge, geometry, showLabel }) => {
            if (!showLabel) return null;
            const isHard = edge.kind === 'hard';
            const color = isHard ? '#E07168' : '#D6A463';
            const labelWidth = isHard ? 80 : 68;
            return (
              <g
                key={`lbl_${edge.id}`}
                className="edge-label"
                data-edge-id={edge.id}
                transform={`translate(${geometry.label.x} ${geometry.label.y})`}
                style={{ cursor: 'pointer' }}
                pointerEvents="all"
                onPointerDown={(event) => event.stopPropagation()}
                onPointerEnter={() => setHoverEdge(edge.id)}
                onPointerLeave={() => { if (hoverEdgeRef.current === edge.id) setHoverEdge(null); }}
                onClick={(event) => { event.stopPropagation(); onSelectEdge(edge.id); }}
              >
                <rect x={-labelWidth / 2 - 5} y={-12.5} width={labelWidth + 10} height={25} rx="12.5" fill="transparent" />
                <rect
                  x={isHard ? -40 : -34} y={-9.3} width={labelWidth} height={18.6} rx={9.3}
                  fill="rgba(8, 11, 17, 0.9)" stroke={color} strokeOpacity={isHard ? 0.44 : 0.34} strokeWidth="0.7"
                />
                <circle cx={isHard ? -31 : -26} cy={0} r="2" fill={color} opacity="0.92" />
                <text
                  x={isHard ? 4 : 4} y={2.9} textAnchor="middle"
                  fill={isHard ? '#FFD8D3' : '#F2DCBC'} fontSize="8.4"
                  fontFamily="'JetBrains Mono Variable', monospace" style={{ fontWeight: 500 }}
                >
                  {edge.score}% 重叠
                </text>
              </g>
            );
          })}
        </g>

        {/* Token delta bubbles: weightless, brief, never blocking the pointer. */}
        <g pointerEvents="none">
          {bubblesRef.current.map((bubble) => {
            const particle = particles.get(bubble.pluginId);
            const plugin = state.plugins.find((row) => row.id === bubble.pluginId);
            if (!particle || !plugin || !visibleIds.has(plugin.id)) return null;
            const age = now - bubble.born;
            const fade = age > 1550 ? Math.max(0, 1 - (age - 1550) / 650) : 1;
            const rise = Math.min(30, age * 0.024);
            const radius = planetRadius(plugin);
            const text = `${bubble.delta > 0 ? '+' : '−'}${formatInt(Math.abs(bubble.delta))} tokens`;
            const width = 20 + text.length * 5.15;
            const color = bubble.delta > 0 ? '#E4B377' : '#9AC8C4';
            const x = particle.x - width / 2;
            const y = particle.y - radius - 28 - rise;
            return (
              <g key={bubble.id} transform={`translate(${x} ${y})`} opacity={fade}>
                <rect x={0} y={-10.5} width={width} height={21} rx={10.5} fill="rgba(7, 11, 17, 0.88)" stroke={color} strokeOpacity="0.38" strokeWidth="0.65" />
                <text x={width / 2} y={3.1} textAnchor="middle" fill={color} fontSize="9.2" fontFamily="'JetBrains Mono Variable', monospace" style={{ fontWeight: 500 }}>
                  {text}
                </text>
              </g>
            );
          })}
        </g>
      </g>
    </svg>
  );
}
