import { CATEGORY_META, type PluginNode } from '../../src-core/types';
import { mixHex } from '../lib/color';

export interface PlanetGlyphProps {
  plugin: PluginNode;
  radius: number;
  /** Unit vector pointing from the planet toward the central star. */
  light: { x: number; y: number };
  uid: string;
  /** Milliseconds clock for moon orbits. Omit for a still rendering. */
  time?: number;
  showMoons?: boolean;
}

export function hasPlanetRing(plugin: PluginNode): boolean {
  return plugin.tools.length >= 4 || plugin.totalTokens >= 1200;
}

export function planetRadius(plugin: PluginNode): number {
  return Math.min(29, Math.max(11, 8.5 + Math.sqrt(Math.max(0, plugin.totalTokens)) * 0.45));
}

/**
 * A precise miniature world: offset radial light, terminator shading, a thin
 * atmospheric rim, restrained gas bands, an inclined ring split behind/in front
 * of the sphere, and tool satellites.
 */
export function PlanetGlyph({ plugin, radius, light, uid, time = 0, showMoons = true }: PlanetGlyphProps) {
  const dormant = plugin.mode === 'dormant';
  const onDemand = plugin.mode === 'ondemand';
  const base = dormant ? '#7D8796' : CATEGORY_META[plugin.category].color;
  const luminous = mixHex(base, '#F7FAFF', dormant ? 0.26 : 0.62);
  const lightMid = mixHex(base, '#FFFFFF', dormant ? 0.09 : 0.24);
  const shadowDeep = mixHex(base, '#03050A', 0.84);
  const ringColor = mixHex(base, '#F1E7D8', dormant ? 0.18 : 0.48);
  const hasRing = hasPlanetRing(plugin);
  const opacity = dormant ? 0.42 : onDemand ? 0.86 : 1;
  const gradientCx = 50 + light.x * 31;
  const gradientCy = 50 + light.y * 31;
  const shadeCx = 50 - light.x * 44;
  const shadeCy = 50 - light.y * 44;
  const tools = plugin.tools;
  const maxDots = 5;
  const dotTools = tools.length > maxDots ? tools.slice(0, 4) : tools;
  const overflow = Math.max(0, tools.length - dotTools.length);
  const ringRx = radius * 1.8;
  const ringRy = radius * 0.445;

  return (
    <g opacity={opacity} style={{ pointerEvents: 'none' }}>
      <defs>
        <radialGradient id={`sphere-${uid}`} cx={`${gradientCx}%`} cy={`${gradientCy}%`} r="76%" fx={`${gradientCx}%`} fy={`${gradientCy}%`}>
          <stop offset="0%" stopColor={mixHex(base, '#FFFFFF', dormant ? 0.5 : 0.86)} />
          <stop offset="16%" stopColor={mixHex(base, '#FFFFFF', dormant ? 0.34 : 0.58)} />
          <stop offset="42%" stopColor={lightMid} />
          <stop offset="70%" stopColor={mixHex(base, '#03050A', 0.24)} />
          <stop offset="100%" stopColor={shadowDeep} />
        </radialGradient>
        <radialGradient id={`shade-${uid}`} cx={`${shadeCx}%`} cy={`${shadeCy}%`} r="78%">
          <stop offset="0%" stopColor="#02040A" stopOpacity="0" />
          <stop offset="52%" stopColor="#02040A" stopOpacity="0.02" />
          <stop offset="80%" stopColor="#02040A" stopOpacity="0.3" />
          <stop offset="100%" stopColor="#02040A" stopOpacity="0.72" />
        </radialGradient>
        <clipPath id={`body-${uid}`}>
          <circle r={radius} />
        </clipPath>
        <clipPath id={`ringfront-${uid}`}>
          <rect x={-radius * 2.8} y={0} width={radius * 5.6} height={radius * 1.5} />
        </clipPath>
      </defs>

      {/* soft outer atmosphere seat */}
      <circle r={radius + 3.6} fill={base} opacity={dormant ? 0.035 : 0.075} />

      {hasRing && (
        <g transform="rotate(-24)">
          {/* back half of the ring: hidden by the sphere where it passes behind */}
          <ellipse rx={ringRx * 1.085} ry={ringRy * 1.085} fill="none" stroke={ringColor} strokeWidth={Math.max(0.55, radius * 0.045)} opacity="0.22" />
          <ellipse rx={ringRx} ry={ringRy} fill="none" stroke={ringColor} strokeWidth={Math.max(1.1, radius * 0.15)} opacity="0.42" />
          <ellipse rx={ringRx * 0.78} ry={ringRy * 0.78} fill="none" stroke={ringColor} strokeWidth={Math.max(0.5, radius * 0.045)} opacity="0.2" />
        </g>
      )}

      {/* sphere: lit side toward the star, shadow naturally falling away */}
      <circle r={radius} fill={`url(#sphere-${uid})`} />
      <circle r={radius} fill={`url(#shade-${uid})`} />

      {/* restrained gas bands clipped to the sphere */}
      <g clipPath={`url(#body-${uid})`} transform={`rotate(${plugin.category === 'vision' ? -12 : plugin.category === 'memory' ? 10 : -5})`}>
        <path
          d={`M ${-radius * 0.98} ${-radius * 0.24} Q 0 ${-radius * 0.56} ${radius * 0.98} ${-radius * 0.24}`}
          fill="none" stroke="#FFFFFF" strokeOpacity={dormant ? 0.07 : 0.15} strokeWidth={radius * 0.13}
        />
        <path
          d={`M ${-radius * 1.02} ${radius * 0.07} Q 0 ${radius * 0.3} ${radius * 1.02} ${radius * 0.07}`}
          fill="none" stroke="#02040A" strokeOpacity="0.2" strokeWidth={radius * 0.17}
        />
        <path
          d={`M ${-radius * 0.77} ${radius * 0.47} Q 0 ${radius * 0.66} ${radius * 0.77} ${radius * 0.47}`}
          fill="none" stroke="#FFFFFF" strokeOpacity={dormant ? 0.04 : 0.085} strokeWidth={radius * 0.09}
        />
      </g>

      {/* atmospheric rim light — hairline, never a neon outline */}
      <circle r={radius + 1.25} fill="none" stroke={base} strokeOpacity={dormant ? 0.12 : 0.24} strokeWidth={2.4} />
      <circle r={radius + 0.25} fill="none" stroke={luminous} strokeOpacity={dormant ? 0.28 : 0.76} strokeWidth={Math.max(0.75, radius * 0.042)} />
      <path
        d={`M ${light.x * radius * 0.95 - light.y * radius * 0.42} ${light.y * radius * 0.95 + light.x * radius * 0.42} A ${radius} ${radius} 0 0 1 ${light.x * radius * 0.95 + light.y * radius * 0.42} ${light.y * radius * 0.95 - light.x * radius * 0.42}`}
        fill="none" stroke="#FFFFFF" strokeOpacity={dormant ? 0.16 : 0.46} strokeWidth={Math.max(0.7, radius * 0.048)} strokeLinecap="round"
      />

      {hasRing && (
        <g transform="rotate(-24)">
          {/* front half: passes in front of the sphere, giving real annular depth */}
          <g clipPath={`url(#ringfront-${uid})`}>
            <ellipse rx={ringRx * 1.085} ry={ringRy * 1.085} fill="none" stroke={ringColor} strokeWidth={Math.max(0.6, radius * 0.05)} opacity="0.5" />
            <ellipse rx={ringRx} ry={ringRy} fill="none" stroke={mixHex(ringColor, '#FFFFFF', 0.28)} strokeWidth={Math.max(1.3, radius * 0.17)} opacity="0.74" />
            <ellipse rx={ringRx * 0.985} ry={ringRy * 0.985} fill="none" stroke="#02040A" strokeOpacity="0.34" strokeWidth={Math.max(0.4, radius * 0.028)} />
            <ellipse rx={ringRx * 0.78} ry={ringRy * 0.78} fill="none" stroke={ringColor} strokeWidth={Math.max(0.55, radius * 0.05)} opacity="0.34" />
          </g>
        </g>
      )}

      {showMoons && tools.length > 0 && (
        <g>
          {dotTools.map((tool, index) => {
            const orbit = radius + (hasRing ? 21 : 12.5) + (index % 2) * 4.8;
            const angle = (time * 0.00007 * (index % 2 === 0 ? 1 : -1)) + index * 2.08 + 0.55;
            const mx = Math.cos(angle) * orbit;
            const my = Math.sin(angle) * orbit * 0.94;
            const moonColor = mixHex(base, '#EDF2F8', 0.54);
            const size = 1.55 + (index % 2) * 0.38;
            return (
              <g key={tool.name} opacity={tool.enabled ? 0.94 : 0.3}>
                <circle cx={mx} cy={my} r={size + 2.1} fill={base} opacity="0.1" />
                <circle cx={mx} cy={my} r={size} fill={moonColor} />
                <circle cx={mx - size * 0.3} cy={my - size * 0.3} r={size * 0.38} fill="#FFFFFF" opacity="0.55" />
              </g>
            );
          })}
          {overflow > 0 && (() => {
            const label = `+${overflow}`;
            const width = 15 + label.length * 4.8;
            const x = radius + (hasRing ? 18 : 11);
            const y = radius * 0.62;
            return (
              <g transform={`translate(${x} ${y})`}>
                <rect x={0} y={-5.3} width={width} height={11.4} rx={5.7} fill="rgba(8, 12, 19, 0.88)" stroke="rgba(255,255,255,0.2)" strokeWidth="0.65" />
                <text x={width / 2} y={1.2} textAnchor="middle" fontSize="8" fill="#DCE3EE" fontFamily="'JetBrains Mono Variable', monospace" letterSpacing="-0.2">{label}</text>
              </g>
            );
          })()}
        </g>
      )}
    </g>
  );
}
