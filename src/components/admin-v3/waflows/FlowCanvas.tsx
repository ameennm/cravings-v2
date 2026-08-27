"use client";

import * as React from "react";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  Handle,
  Position,
  MarkerType,
  useNodesState,
  useReactFlow,
  type Node,
  type Edge,
  type Connection,
  type NodeProps,
  type NodeChange,
  type EdgeChange,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Maximize2, Minus, Plus as PlusIcon, Wand2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { AdminV3Button } from "../ui/primitives";
import { Chip } from "./kit";
import {
  NODE_META,
  branchLabel,
  genId,
  nodeSummary,
  outputsOf,
  type EditorEdge,
  type EditorNode,
} from "./graph";

/**
 * The free canvas for the v3 flow editor.
 *
 * The editor used to render a single readable COLUMN derived from the graph,
 * with branching edited only in the inspector. That reads well for a straight
 * sequence and falls apart the moment a flow actually branches: two buttons
 * going to two different places have no honest representation in one column, so
 * the shape of the flow — the thing the author is trying to see — was the one
 * thing the editor could not show.
 *
 * This is the same @xyflow canvas admin-v2 uses, wearing the v3 design system.
 * The stored document is unchanged: nodes already carry `position`, so a flow
 * authored in either editor opens correctly in the other, and the inspector's
 * "What happens next" and a dragged wire now edit the same edges.
 */

/* ------------------------------------------------------------------ node */

type CardData = {
  node: EditorNode;
  selected: boolean;
  onOpen: (id: string) => void;
};

/**
 * One step on the canvas. Deliberately the same card the column used — same
 * radius, border weight, header row, icon chip and summary — so the editor
 * still looks like itself; only the arrangement became free.
 */
const StepNode = React.memo(function StepNode({ data }: NodeProps) {
  const { node, selected, onOpen } = data as unknown as CardData;
  const meta = NODE_META[node.type] || NODE_META.send_text;
  const Icon = meta.icon;
  const outputs = outputsOf(node);
  const isTrigger = node.type === "trigger";

  return (
    <div
      onDoubleClick={() => onOpen(node.id)}
      className={cn(
        "w-[236px] rounded-[10px] border-[1.5px] bg-white text-left transition-colors dark:bg-zinc-900",
        selected
          ? "border-zinc-900 shadow-[0_0_0_3px_rgba(9,9,11,.06)] dark:border-zinc-50"
          : "border-zinc-200 shadow-[0_1px_2px_rgba(9,9,11,.05)] hover:border-zinc-300 dark:border-zinc-800 dark:hover:border-zinc-700",
      )}
    >
      {/* A trigger starts the flow, so it takes no incoming wire. */}
      {!isTrigger && (
        <Handle
          type="target"
          position={Position.Left}
          className="!h-2.5 !w-2.5 !border-[1.5px] !border-zinc-300 !bg-white dark:!border-zinc-600 dark:!bg-zinc-900"
        />
      )}

      <div className="flex items-center gap-[9px] border-b border-zinc-100 px-[13px] py-[11px] dark:border-zinc-800">
        <span className="flex h-[26px] w-[26px] flex-none items-center justify-center rounded-[7px] border border-zinc-200 bg-zinc-100 text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
          <Icon size={14} strokeWidth={1.8} />
        </span>
        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold leading-none tracking-[-0.01em] text-zinc-950 dark:text-zinc-50">
          {meta.label}
        </span>
        <Chip>{meta.kind}</Chip>
      </div>

      <div
        translate="no"
        className="notranslate px-[13px] py-[11px] text-[12.5px] font-normal leading-[1.5] text-zinc-600 [text-wrap:pretty] dark:text-zinc-300"
      >
        {nodeSummary(node.type, node.data)}
      </div>

      {/* One labelled outlet per branch. A buttons step with three buttons gets
          three, so which wire leaves which button is visible on the canvas
          instead of only inside the inspector. */}
      {outputs.length > 0 && (
        <div className="border-t border-zinc-100 py-1 dark:border-zinc-800">
          {outputs.map((o, i) => (
            <div
              key={o.handle ?? `out-${i}`}
              className="relative px-[13px] py-[5px] text-right text-[11.5px] leading-tight text-zinc-500 dark:text-zinc-400"
            >
              <span className="inline-block max-w-[190px] truncate align-middle">
                {o.label}
              </span>
              <Handle
                type="source"
                id={o.handle ?? undefined}
                position={Position.Right}
                className="!h-2.5 !w-2.5 !border-[1.5px] !border-zinc-300 !bg-white dark:!border-zinc-600 dark:!bg-zinc-900"
                style={{ top: "50%" }}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
});

const nodeTypes = { step: StepNode };

/* ---------------------------------------------------------------- layout */

const COL = 300;
const ROW = 190;

/**
 * Give every node a sensible place.
 *
 * Needed because the column editor never had to care where a node sat: it
 * stamped `{ x: 420 + n*16, y: 120 + n*16 }`, a diagonal staircase that is
 * unreadable as a graph. Walks the edges breadth-first from the trigger so
 * depth becomes the column and siblings stack down the row — the shape the
 * column view was trying to imply.
 */
export function autoLayout(nodes: EditorNode[], edges: EditorEdge[]): EditorNode[] {
  if (nodes.length === 0) return nodes;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const outgoing = new Map<string, string[]>();
  for (const e of edges) {
    if (!byId.has(e.source) || !byId.has(e.target)) continue;
    outgoing.set(e.source, [...(outgoing.get(e.source) || []), e.target]);
  }
  const start =
    nodes.find((n) => n.type === "trigger")?.id ?? nodes[0].id;

  const depth = new Map<string, number>([[start, 0]]);
  const queue = [start];
  const seen = new Set([start]);
  while (queue.length) {
    const id = queue.shift()!;
    for (const next of outgoing.get(id) || []) {
      if (seen.has(next)) continue;
      seen.add(next);
      depth.set(next, (depth.get(id) ?? 0) + 1);
      queue.push(next);
    }
  }
  // Anything unreachable still needs somewhere to live — park it in a column
  // past the deepest reachable node rather than on top of the trigger.
  const maxDepth = Math.max(0, ...Array.from(depth.values()));
  for (const n of nodes) if (!depth.has(n.id)) depth.set(n.id, maxDepth + 1);

  const rowCursor = new Map<number, number>();
  return nodes.map((n) => {
    const d = depth.get(n.id) ?? 0;
    const row = rowCursor.get(d) ?? 0;
    rowCursor.set(d, row + 1);
    return { ...n, position: { x: 60 + d * COL, y: 40 + row * ROW } };
  });
}

/** True when the stored positions carry no real arrangement. */
export function needsLayout(nodes: EditorNode[]): boolean {
  if (nodes.length < 2) return false;
  const pts = nodes.map((n) => n.position || { x: 0, y: 0 });
  // All at the origin, or the staircase the column editor produced.
  const allZero = pts.every((p) => !p.x && !p.y);
  const staircase = pts.every((p, i) =>
    i === 0 ? true : Math.abs(p.x - pts[i - 1].x) === 16 && Math.abs(p.y - pts[i - 1].y) === 16,
  );
  return allZero || staircase;
}

/* ---------------------------------------------------------------- canvas */

function CanvasInner({
  nodes,
  edges,
  selectedId,
  onSelect,
  onOpen,
  onNodesMove,
  onEdgesChange,
  onConnect,
  onTidy,
}: {
  nodes: EditorNode[];
  edges: EditorEdge[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onOpen: (id: string) => void;
  onNodesMove: (next: EditorNode[]) => void;
  onEdgesChange: (next: EditorEdge[]) => void;
  onConnect: (c: Connection) => void;
  onTidy: () => void;
}) {
  const { zoomIn, zoomOut, fitView } = useReactFlow();

  /*
   * Node state lives INSIDE xyflow, not in the editor.
   *
   * Passing `nodes` as a controlled prop meant xyflow re-synced that prop into
   * its store on every render, so the position it was computing mid-drag kept
   * being overwritten by the last committed one: the card sat still while the
   * pointer moved and jumped to the end position on release. Committing every
   * frame instead fixes the jump but re-renders the editor 60 times a second,
   * which is what made the card flicker.
   *
   * Owning it here settles both. xyflow moves the node freely while the drag is
   * in flight, and the editor hears about it once, on drop.
   */
  const [rfNodes, setRfNodes, onRfNodesChange] = useNodesState<Node>([]);

  // Inbound: the editor is the source of truth for everything except an
  // in-flight position — adds, deletes, inspector edits, "tidy up". This does
  // NOT fire during a drag, because nothing commits until the drop, which is
  // exactly why the drag stays smooth.
  React.useEffect(() => {
    setRfNodes(
      nodes.map((n) => {
        const selected = n.id === selectedId;
        return {
          id: n.id,
          type: "step",
          position: n.position || { x: 0, y: 0 },
          data: { node: n, selected, onOpen },
          selected,
        } as Node;
      }),
    );
  }, [nodes, selectedId, onOpen, setRfNodes]);

  // Edge labels come from the SOURCE NODE'S DATA — a button's text, a condition's
  // rule — never from its position. Depending on `nodes` directly rebuilt every
  // edge on every drag frame for labels that had not changed. This key is a
  // primitive, so when a drag changes only positions it compares equal and the
  // memo below is skipped entirely.
  const labelKey = React.useMemo(
    () =>
      nodes
        .map((n) => `${n.id}:${outputsOf(n).map((o) => `${o.handle}=${o.label}`).join(",")}`)
        .join("|"),
    [nodes],
  );
  // Read through a ref so the node objects are available without making them a
  // dependency — `labelKey` already says whether anything relevant changed.
  const nodesRef = React.useRef(nodes);
  nodesRef.current = nodes;

  const rfEdges: Edge[] = React.useMemo(
    () =>
      edges.map((e) => {
        const source = nodesRef.current.find((n) => n.id === e.source);
        return {
          id: e.id,
          source: e.source,
          target: e.target,
          sourceHandle: e.sourceHandle ?? undefined,
          targetHandle: e.targetHandle ?? undefined,
          label: source ? branchLabel(source, e.sourceHandle ?? null) : undefined,
          markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 },
          style: { strokeWidth: 1.5 },
          labelStyle: { fontSize: 11 },
          labelBgPadding: [6, 3] as [number, number],
          labelBgBorderRadius: 5,
        };
      }),
    [edges, labelKey],
  );

  const handleEdgesChange = React.useCallback(
    (changes: EdgeChange[]) => {
      // Only removals change the document — selection and hover do not, and
      // pushing them back would rebuild the edge array on every mouse move.
      const removed = new Set(
        changes.filter((c) => c.type === "remove").map((c) => (c as { id: string }).id),
      );
      if (removed.size) onEdgesChange(edges.filter((e) => !removed.has(e.id)));
    },
    [edges, onEdgesChange],
  );

  return (
    <>
      <ReactFlow
        nodes={rfNodes}
        edges={rfEdges}
        nodeTypes={nodeTypes}
        onNodesChange={onRfNodesChange}
        // Outbound: one commit per drag, carrying every node that moved (a
        // multi-select drag moves several).
        onNodeDragStop={(_evt, _node, dragged) => {
          const moved = new Map(dragged.map((d) => [d.id, d.position]));
          if (!moved.size) return;
          onNodesMove(
            nodes.map((n) =>
              moved.has(n.id) ? { ...n, position: moved.get(n.id)! } : n,
            ),
          );
        }}
        onEdgesChange={handleEdgesChange}
        onConnect={onConnect}
        onNodeClick={(_, n) => onSelect(n.id)}
        fitView
        // A flow is read left-to-right; snapping keeps hand-dragged nodes on the
        // same rhythm as the auto-layout instead of drifting a few pixels off.
        snapToGrid
        snapGrid={[10, 10]}
        minZoom={0.3}
        maxZoom={1.6}
        proOptions={{ hideAttribution: true }}
        className="[&_.react-flow__edge-path]:!stroke-zinc-300 dark:[&_.react-flow__edge-path]:!stroke-zinc-700 [&_.react-flow__edge.selected_.react-flow__edge-path]:!stroke-zinc-900 dark:[&_.react-flow__edge.selected_.react-flow__edge-path]:!stroke-zinc-100"
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={18}
          size={1}
          className="!bg-zinc-50 dark:!bg-zinc-950"
          color="currentColor"
        />
      </ReactFlow>

      {/* Canvas controls, in v3's button language rather than xyflow's default
          chrome (which is white-on-white in dark mode). */}
      <div className="pointer-events-none absolute bottom-3 left-3 z-10 flex items-center gap-1.5">
        <div className="pointer-events-auto flex items-center gap-1 rounded-[10px] border border-zinc-200 bg-white/90 p-1 shadow-[0_1px_2px_rgba(9,9,11,.05)] backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/90">
          <AdminV3Button variant="icon" aria-label="Zoom out" onClick={() => zoomOut()}>
            <Minus size={15} strokeWidth={1.8} />
          </AdminV3Button>
          <AdminV3Button variant="icon" aria-label="Zoom in" onClick={() => zoomIn()}>
            <PlusIcon size={15} strokeWidth={1.8} />
          </AdminV3Button>
          <AdminV3Button
            variant="icon"
            aria-label="Fit to view"
            onClick={() => fitView({ padding: 0.2, duration: 200 })}
          >
            <Maximize2 size={15} strokeWidth={1.8} />
          </AdminV3Button>
          <AdminV3Button variant="icon" aria-label="Tidy up the layout" onClick={onTidy}>
            <Wand2 size={15} strokeWidth={1.8} />
          </AdminV3Button>
        </div>
      </div>
    </>
  );
}

export function FlowCanvas(props: React.ComponentProps<typeof CanvasInner>) {
  return (
    <ReactFlowProvider>
      <CanvasInner {...props} />
    </ReactFlowProvider>
  );
}

export { genId };
