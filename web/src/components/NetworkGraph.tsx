import { useEffect, useMemo, useRef, useState } from 'react';
import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type Simulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from 'd3-force';
import { Building2, Crosshair, Info } from 'lucide-react';
import { fmtCompact, fmtInt } from '../lib/format';
import type { GrafoResponse } from '../lib/types';

type Counterparty = GrafoResponse['contrapartes'][number];

interface SimNode extends SimulationNodeDatum {
  id: string;
  name: string;
  kind: 'center' | 'node';
  tipo: string;
  estado: string;
  envios: number;
  unidades: number;
  radius: number;
  color: string;
  showLabel: boolean;
}

interface SimLink extends SimulationLinkDatum<SimNode> {
  source: SimNode | string;
  target: SimNode | string;
  weight: number;
}

const VIEW_W = 960;
const VIEW_H = 560;

function nodeColor(tipo: string): string {
  const t = (tipo || '').toLowerCase();
  if (t.includes('droguer')) return 'var(--chart-gold)';
  if (t.includes('farmacia')) return 'var(--chart-teal)';
  if (t.includes('laboratorio')) return 'var(--chart-purple)';
  if (t.includes('almac')) return 'var(--chart-sky)';
  return 'var(--chart-gray)';
}

export function NetworkGraph({
  centro,
  centroNombre,
  role,
  counterparties,
  height = 540,
  onSelect,
}: {
  centro: string;
  centroNombre: string;
  role: 'ORIGEN' | 'DESTINO';
  counterparties: Counterparty[];
  height?: number;
  onSelect: (code: string) => void;
}) {
  const [, setTick] = useState(0);
  const [hovered, setHovered] = useState<SimNode | null>(null);
  const nodesRef = useRef<SimNode[]>([]);
  const linksRef = useRef<SimLink[]>([]);
  const simulationRef = useRef<Simulation<SimNode, SimLink> | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const { visible, hiddenCount } = useMemo(() => {
    const sorted = [...counterparties].sort((a, b) => b.unidades - a.unidades || b.envios - a.envios);
    const maxNodes = 42;
    return { visible: sorted.slice(0, maxNodes), hiddenCount: Math.max(0, sorted.length - maxNodes) };
  }, [counterparties]);

  useEffect(() => {
    const maxUnits = Math.max(1, ...visible.map((c) => c.unidades));
    const maxWeight = Math.max(1, ...visible.map((c) => c.envios || c.unidades));
    const labelThreshold = [...visible]
      .sort((a, b) => b.unidades - a.unidades)
      .slice(0, 10)
      .map((c) => c.cod_entidad);

    const centerNode: SimNode = {
      id: '__center__',
      name: centroNombre,
      kind: 'center',
      tipo: 'Centro',
      estado: '',
      envios: 0,
      unidades: 0,
      radius: 24,
      color: 'var(--chart-blue)',
      showLabel: true,
      fx: VIEW_W / 2,
      fy: VIEW_H / 2,
    };

    const nodes: SimNode[] = [
      centerNode,
      ...visible.map((c) => {
        const units = Math.max(0, c.unidades || 0);
        const radius = 7 + Math.sqrt(units / maxUnits) * 15;
        return {
          id: String(c.cod_contraparte || c.cod_entidad),
          name: c.razon_social,
          kind: 'node' as const,
          tipo: c.tipo || 'Sin tipo',
          estado: c.estado || '',
          envios: c.envios || 0,
          unidades: units,
          radius,
          color: nodeColor(c.tipo || ''),
          showLabel: labelThreshold.includes(String(c.cod_contraparte || c.cod_entidad)),
        };
      }),
    ];

    const links: SimLink[] = visible.map((c) => ({
      source: '__center__',
      target: String(c.cod_contraparte || c.cod_entidad),
      weight: Math.max(1, c.envios || 0) / maxWeight,
    }));

    nodesRef.current = nodes;
    linksRef.current = links;

    const simulation = forceSimulation<SimNode>(nodes)
      .force(
        'link',
        forceLink<SimNode, SimLink>(links)
          .id((d) => d.id)
          .distance((link) => 155 + (1 - link.weight) * 115)
          .strength(0.55),
      )
      .force('charge', forceManyBody<SimNode>().strength(-340).distanceMax(520))
      .force('center', forceCenter(VIEW_W / 2, VIEW_H / 2).strength(0.08))
      .force('x', forceX<SimNode>(VIEW_W / 2).strength(0.045))
      .force('y', forceY<SimNode>(VIEW_H / 2).strength(0.07))
      .force('collide', forceCollide<SimNode>((d) => d.radius + 9).iterations(2))
      .stop();

    // Ejecuta la simulación de forma síncrona para evitar parpadeo inicial
    for (let i = 0; i < 180; i++) simulation.tick();

    nodes.forEach((node) => {
      if (node.kind === 'center') {
        node.x = VIEW_W / 2;
        node.y = VIEW_H / 2;
        return;
      }
      node.x = Math.min(VIEW_W - node.radius - 8, Math.max(node.radius + 8, node.x ?? VIEW_W / 2));
      node.y = Math.min(VIEW_H - node.radius - 8, Math.max(node.radius + 8, node.y ?? VIEW_H / 2));
    });

    simulationRef.current = simulation;
    setTick((t) => t + 1);

    return () => {
      simulation.stop();
      simulationRef.current = null;
    };
  }, [visible, centro, centroNombre]);

  const nodes = nodesRef.current;
  const links = linksRef.current;
  const hoveredId = hovered?.id;

  return (
    <div ref={containerRef} className="relative overflow-hidden rounded-lg border border-line bg-abyss-925/60" style={{ height }}>
      <div className="bg-dots pointer-events-none absolute inset-0 opacity-50" />
      <div className="pointer-events-none absolute inset-0" style={{ background: 'radial-gradient(circle at 50% 45%, color-mix(in srgb, var(--chart-blue) 9%, transparent), transparent 62%)' }} />

      <svg viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} className="relative h-full w-full" role="img" aria-label="Grafo de relaciones comerciales">
        <defs>
          <radialGradient id="centerGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="var(--chart-blue)" stopOpacity="0.3" />
            <stop offset="100%" stopColor="var(--chart-blue)" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Enlaces */}
        {links.map((link, index) => {
          const source = (typeof link.source === 'object' ? link.source : nodes.find((n) => n.id === link.source)) as SimNode | undefined;
          const target = (typeof link.target === 'object' ? link.target : nodes.find((n) => n.id === link.target)) as SimNode | undefined;
          if (!source || !target || source.x === undefined || target.x === undefined) return null;
          const dimmed = hoveredId && hoveredId !== source.id && hoveredId !== target.id;
          return (
            <line
              key={index}
              x1={source.x}
              y1={source.y}
              x2={target.x}
              y2={target.y}
              stroke={hoveredId && !dimmed ? target.color : 'var(--chart-blue)'}
              strokeOpacity={dimmed ? 0.06 : 0.16 + link.weight * 0.42}
              strokeWidth={0.8 + link.weight * 2.4}
              strokeLinecap="round"
            />
          );
        })}

        {/* Halo del centro */}
        {nodes
          .filter((n) => n.kind === 'center')
          .map((n) => (
            <circle key="halo" cx={n.x} cy={n.y} r={74} fill="url(#centerGlow)" pointerEvents="none" />
          ))}

        {/* Nodos */}
        {nodes.map((node) => {
          const isCenter = node.kind === 'center';
          const dimmed = Boolean(hoveredId && hoveredId !== node.id && !isCenter);
          const x = node.x ?? VIEW_W / 2;
          const y = node.y ?? VIEW_H / 2;
          return (
            <g
              key={node.id}
              transform={`translate(${x}, ${y})`}
              opacity={dimmed ? 0.28 : 1}
              className={isCenter ? undefined : 'cursor-pointer'}
              onMouseEnter={() => setHovered(node)}
              onMouseLeave={() => setHovered((prev) => (prev?.id === node.id ? null : prev))}
              onClick={() => {
                if (!isCenter && node.id !== centro) onSelect(node.id);
              }}
            >
              {isCenter && <circle r={node.radius + 7} fill="none" stroke="var(--chart-blue)" strokeOpacity={0.35} strokeDasharray="3 4" />}
              <circle
                r={node.radius}
                fill={isCenter ? 'var(--surface-card)' : node.color}
                fillOpacity={isCenter ? 1 : 0.16}
                stroke={node.color}
                strokeWidth={isCenter ? 2.4 : 1.6}
                style={{ filter: hoveredId === node.id || isCenter ? 'drop-shadow(0 2px 4px rgba(0,0,0,0.28))' : undefined }}
              />
              {isCenter ? (
                <g pointerEvents="none">
                  <path d="M0 -8 L7 -4 L7 4 L0 8 L-7 4 L-7 -4 Z" fill="none" stroke="var(--chart-blue)" strokeWidth="1.5" />
                  <circle r="2.2" fill="var(--chart-gold)" />
                </g>
              ) : (
                <circle r={Math.max(2, node.radius * 0.28)} fill={node.color} pointerEvents="none" />
              )}
              {(node.showLabel || hoveredId === node.id) && (
                <text
                  y={node.radius + 14}
                  textAnchor="middle"
                  pointerEvents="none"
                  style={{
                    fontFamily: 'Inter Variable, sans-serif',
                    fontSize: isCenter ? 12 : 10.5,
                    fontWeight: isCenter ? 600 : 500,
                    fill: 'var(--text-primary)',
                    paintOrder: 'stroke',
                    stroke: 'var(--surface-card)',
                    strokeWidth: 3.5,
                    strokeLinejoin: 'round',
                  }}
                >
                  {node.name.length > (isCenter ? 28 : 24) ? `${node.name.slice(0, isCenter ? 27 : 23)}…` : node.name}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {/* Leyenda */}
      <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap items-center gap-2 rounded-lg border border-line bg-abyss-900/85 px-2.5 py-1.5 backdrop-blur">
        {[
          { label: 'Centro', color: 'var(--chart-blue)' },
          { label: 'Droguería', color: 'var(--chart-gold)' },
          { label: 'Farmacia', color: 'var(--chart-teal)' },
          { label: 'Otros', color: 'var(--chart-gray)' },
        ].map((item) => (
          <span key={item.label} className="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-wider text-mist-400">
            <span className="h-2 w-2 rounded-full border" style={{ borderColor: item.color, background: `color-mix(in srgb, ${item.color} 24%, transparent)` }} />
            {item.label}
          </span>
        ))}
      </div>

      {/* Tarjeta de hover */}
      <div className="pointer-events-none absolute right-3 top-3 w-[248px]">
        {hovered ? (
          <div className="animate-fade-up rounded-lg border border-line-strong bg-abyss-900/95 p-3 shadow-2xl backdrop-blur">
            <div className="flex items-start gap-2">
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line" style={{ background: `color-mix(in srgb, ${hovered.color} 14%, transparent)` }}>
                {hovered.kind === 'center' ? <Crosshair className="h-3.5 w-3.5" style={{ color: hovered.color }} /> : <Building2 className="h-3.5 w-3.5" style={{ color: hovered.color }} />}
              </span>
              <div className="min-w-0">
                <div className="text-[12px] font-semibold leading-snug text-mist-50">{hovered.name}</div>
                <div className="mt-0.5 text-[10.5px] text-mist-500">
                  {hovered.kind === 'center' ? `Centro · #${centro}` : `${hovered.tipo}${hovered.estado ? ` · ${hovered.estado}` : ''}`}
                </div>
              </div>
            </div>
            {hovered.kind !== 'center' && (
              <div className="mt-2.5 grid grid-cols-2 gap-2 border-t border-line pt-2.5">
                <div>
                  <div className="label !text-[8.5px]">Unidades</div>
                  <div className="nums mt-1 font-mono text-[13px] font-semibold text-mist-50">{fmtCompact(hovered.unidades)}</div>
                </div>
                <div>
                  <div className="label !text-[8.5px]">Envíos</div>
                  <div className="nums mt-1 font-mono text-[13px] font-semibold text-mist-50">{fmtInt(hovered.envios)}</div>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="flex items-start gap-1.5 rounded-lg border border-line bg-abyss-900/70 px-2.5 py-2 text-[10px] leading-snug text-mist-500 backdrop-blur">
            <Info className="mt-0.5 h-3 w-3 shrink-0" />
            <span>
              Relaciones como {role === 'ORIGEN' ? 'proveedor (origen)' : 'comprador (destino)'}. Pasa el cursor sobre un nodo
              para ver detalle; haz clic para abrir su ficha.
            </span>
          </div>
        )}
      </div>

      {hiddenCount > 0 && (
        <div className="pointer-events-none absolute bottom-3 left-3 rounded-lg border border-line bg-abyss-900/80 px-2.5 py-1.5 font-mono text-[9.5px] uppercase tracking-wider text-mist-500 backdrop-blur">
          {counterparties.length} contrapartes · mostrando las {visible.length} de mayor volumen (+{hiddenCount})
        </div>
      )}
    </div>
  );
}
