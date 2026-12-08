import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Minus, Plus, X } from "lucide-react";
import { t } from "@/lib/i18n";
import { currentTaskBot, type Bot } from "@/state/store";

interface Branch {
  id: string;
  label: string;
  bot?: Bot;
  children: Branch[];
}

function departmentTree(bots: readonly Bot[]): Branch {
  const departments = new Map<string, Bot[]>();
  for (const bot of bots) {
    if (bot.hidden || bot.movedTo) continue;
    const name = bot.section ?? "";
    const members = departments.get(name) ?? [];
    members.push(bot);
    departments.set(name, members);
  }
  const branches = new Map<string, Branch>();
  for (const [name, members] of departments) {
    const chief = members.find((bot) => bot.chiefOfStaff);
    branches.set(name, {
      id: "department:" + name, label: name || t("botAccess.teams.general"), bot: chief,
      children: members.filter((bot) => bot !== chief).map((bot) => ({ id: bot.id, label: bot.name, bot, children: [] })),
    });
  }
  const parents = new Map<string, string>();
  for (const [name, branch] of branches) {
    for (const managed of branch.bot?.managedSections ?? []) {
      if (managed === name || parents.has(managed) || !branches.has(managed)) continue;
      let ancestor: string | undefined = name;
      while (ancestor !== undefined && ancestor !== managed) ancestor = parents.get(ancestor);
      if (ancestor !== undefined) continue;
      parents.set(managed, name);
    }
  }
  const children: Branch[] = [];
  for (const [name, branch] of branches) {
    const parent = parents.get(name);
    if (parent === undefined) children.push(branch);
    else branches.get(parent)?.children.push(branch);
  }
  return { id: "universe", label: t("team.universe.title"), children };
}

function branchPath(branch: Branch, id: string): Branch[] {
  if (branch.id === id) return [branch];
  for (const child of branch.children) {
    const path = branchPath(child, id);
    if (path.length) return [branch, ...path];
  }
  return [];
}

interface Layout {
  branch: Branch;
  radius: number;
  orbit: number;
  children: Layout[];
}

function layout(branch: Branch): Layout {
  const children = branch.children.map(layout);
  if (!children.length) return { branch, children, radius: 76, orbit: 0 };
  const largest = Math.max(...children.map((child) => child.radius));
  const spacing = children.length > 1 ? (largest + 12) / Math.sin(Math.PI / children.length) : 0;
  const orbit = Math.max(94 + largest, spacing);
  return { branch, children, orbit, radius: orbit + largest };
}

function flatten(team: Layout, x: number, y: number, parent?: { x: number; y: number }): Array<{ team: Layout; x: number; y: number; parent?: { x: number; y: number } }> {
  return [{ team, x, y, parent }, ...team.children.flatMap((child, index, children) => {
    const angle = 2 * Math.PI * index / children.length - Math.PI / 2;
    return flatten(child, x + team.orbit * Math.cos(angle), y + team.orbit * Math.sin(angle), { x, y });
  })];
}

export function TeamUniverseDialog({ bots, department, initiallyExpanded, onClose, onOpen }: {
  bots: readonly Bot[];
  department: string;
  initiallyExpanded: boolean;
  onClose: () => void;
  onOpen: (bot: Bot) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const [expanded, setExpanded] = useState(initiallyExpanded);
  const [focusedId, setFocusedId] = useState("department:" + department);
  const organization = useMemo(() => departmentTree(bots), [bots]);
  const path = useMemo(() => branchPath(organization, focusedId), [organization, focusedId]);
  const focused = path.at(-1);
  const title = t(expanded ? "team.universe.title" : "team.orbit.title");
  const root = useMemo(() => {
    if (expanded) return layout(organization);
    if (!focused) return layout({ id: focusedId, label: department, children: [] });
    return layout({ ...focused, children: focused.children.map((child) => ({ ...child, children: [] })) });
  }, [expanded, organization, focused, focusedId, department]);
  const subteams = new Set(focused?.children.filter((child) => child.id.startsWith("department:")).map((child) => child.id));
  const size = root.radius * 2 + 24;
  const points = useMemo(() => flatten(root, size / 2, size / 2), [root, size]);
  const [camera, setCamera] = useState({ x: 0, y: 0, zoom: 1 });

  const fit = useCallback(() => {
    const element = viewport.current;
    if (!element) return;
    const zoom = Math.min(1, element.clientWidth / size, element.clientHeight / size);
    setCamera({ zoom, x: (element.clientWidth - size * zoom) / 2, y: (element.clientHeight - size * zoom) / 2 });
  }, [size]);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    return () => element.close();
  }, []);

  useEffect(() => {
    fit();
  }, [fit, expanded, focusedId]);

  const zoomBy = useCallback((factor: number, anchor?: { x: number; y: number }) => {
    const element = viewport.current;
    if (!element) return;
    const x = anchor?.x ?? element.clientWidth / 2;
    const y = anchor?.y ?? element.clientHeight / 2;
    const minimum = Math.min(1, element.clientWidth / size, element.clientHeight / size);
    setCamera((before) => {
      const zoom = Math.max(minimum, Math.min(2.5, before.zoom * factor));
      return { zoom, x: x - (x - before.x) * zoom / before.zoom, y: y - (y - before.y) * zoom / before.zoom };
    });
  }, [size]);

  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      if (!event.deltaY) return;
      event.preventDefault();
      const bounds = element.getBoundingClientRect();
      zoomBy(event.deltaY < 0 ? 1.12 : 1 / 1.12, { x: event.clientX - bounds.left, y: event.clientY - bounds.top });
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, [zoomBy]);

  const control = "grid size-9 shrink-0 place-items-center rounded-lg border border-edge text-ink hover:bg-menu-hover";
  return createPortal(
    <dialog ref={dialog} aria-labelledby="team-universe-title" onCancel={(event) => { event.preventDefault(); onClose(); }}
      className="m-auto w-[min(96vw,76rem)] max-w-none rounded-2xl border border-edge bg-panel p-4 text-ink shadow-xl backdrop:bg-black/40">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 id="team-universe-title" className="me-auto text-lg font-semibold">{title}</h2>
        <div role="group" aria-label={title} className="flex gap-1">
          <button type="button" aria-pressed={!expanded} className="rounded-lg px-2 py-1.5 text-sm hover:bg-menu-hover aria-pressed:bg-inset" onClick={() => setExpanded(false)}>{t("team.orbit.title")}</button>
          <button type="button" aria-pressed={expanded} className="rounded-lg px-2 py-1.5 text-sm hover:bg-menu-hover aria-pressed:bg-inset" onClick={() => setExpanded(true)}>{t("team.universe.title")}</button>
        </div>
        <button type="button" className={control} aria-label={t("team.universe.zoomOut")} onClick={() => zoomBy(0.8)}><Minus size={16} /></button>
        <output className="min-w-12 text-center text-sm tabular-nums">{Math.round(camera.zoom * 100)}%</output>
        <button type="button" className={control} aria-label={t("team.universe.zoomIn")} onClick={() => zoomBy(1.25)}><Plus size={16} /></button>
        <button type="button" className="rounded-lg border border-edge px-3 py-1.5 text-sm hover:bg-menu-hover" onClick={fit}>{t("team.universe.fit")}</button>
        <button type="button" autoFocus className={control} aria-label={t("common.close")} onClick={onClose}><X size={16} /></button>
      </div>
      {!expanded && path.length > 1 && <nav aria-label={t("team.orbit.path")} className="mb-2 flex flex-wrap items-center gap-2 text-sm">
        {path.slice(1).map((branch, index, ancestors) => branch.id === focusedId
          ? <span key={branch.id} aria-current="location">{branch.label}</span>
          : <button key={branch.id} type="button" className="text-accent underline underline-offset-2" onClick={() => setFocusedId(branch.id)}>{branch.label}{index < ancestors.length - 1 && <span aria-hidden="true"> /</span>}</button>)}
      </nav>}
      <div ref={viewport} tabIndex={0} role="region" aria-labelledby="team-universe-title" aria-describedby="team-universe-hint"
        className="relative h-[min(65dvh,44rem)] touch-none select-none overflow-hidden rounded-xl border border-edge bg-inset cursor-grab active:cursor-grabbing"
        onPointerDown={(event) => {
          if (event.button !== 0 || (event.target instanceof Element && event.target.closest("button"))) return;
          drag.current = { id: event.pointerId, x: event.clientX - camera.x, y: event.clientY - camera.y };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const active = drag.current;
          if (!active || active.id !== event.pointerId) return;
          const x = event.clientX - active.x;
          const y = event.clientY - active.y;
          setCamera((before) => ({ ...before, x, y }));
        }}
        onLostPointerCapture={() => { drag.current = null; }}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          const x = event.key === "ArrowLeft" ? 40 : event.key === "ArrowRight" ? -40 : 0;
          const y = event.key === "ArrowUp" ? 40 : event.key === "ArrowDown" ? -40 : 0;
          if (!x && !y) return;
          event.preventDefault();
          setCamera((before) => ({ ...before, x: before.x + x, y: before.y + y }));
        }}
        onFocus={(event) => {
          if (!(event.target instanceof HTMLButtonElement)) return;
          const node = event.target.getBoundingClientRect();
          const bounds = event.currentTarget.getBoundingClientRect();
          if (node.left >= bounds.left && node.right <= bounds.right && node.top >= bounds.top && node.bottom <= bounds.bottom) return;
          const x = bounds.left + (bounds.width - node.width) / 2 - node.left;
          const y = bounds.top + (bounds.height - node.height) / 2 - node.top;
          setCamera((before) => ({ ...before, x: before.x + x, y: before.y + y }));
        }}>
        {!root.children.length && !root.branch.bot ? <p className="p-6 text-center text-sm text-ink-secondary">{t("team.universe.empty")}</p> :
          <div className="absolute left-0 top-0 origin-top-left" style={{ width: size, height: size, transform: `translate(${camera.x}px,${camera.y}px) scale(${camera.zoom})` }}>
            <svg aria-hidden="true" viewBox={`0 0 ${size} ${size}`} className="pointer-events-none absolute inset-0 size-full fill-none stroke-ink-secondary/45">
              {points.map(({ team, x, y, parent }) => <g key={team.branch.id}>
                {parent && <line x1={parent.x} y1={parent.y} x2={x} y2={y} />}
                {team.orbit > 0 && <circle cx={x} cy={y} r={team.orbit} strokeDasharray="4 5" />}
              </g>)}
            </svg>
            {points.map(({ team, x, y }) => {
              const { branch } = team;
              const bot = branch.bot;
              const task = bot?.tasks?.find((candidate) => candidate.activity === "working" || candidate.busy);
              const working = Boolean(task || bot?.activity === "working" || bot?.busy);
              const model = bot && currentTaskBot(bot, task?.threadId).modelSelection.model;
              const style = { left: x, top: y };
              const shape = "absolute flex size-[132px] -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center gap-1 rounded-full border border-edge bg-panel px-3 text-center text-ink";
              const opensTeam = !expanded && subteams.has(branch.id);
              if (!bot && opensTeam) return <button key={branch.id} type="button" style={style} className={shape + " hover:bg-menu-hover"} onClick={() => setFocusedId(branch.id)}>
                <strong className="max-w-full break-words text-sm">{branch.label}</strong>
                <span className="text-[11px] text-accent">{t("team.orbit.openTeam")}</span>
              </button>;
              if (!bot) return <div key={branch.id} style={style} className={shape}><strong className="max-w-full break-words text-sm">{branch.label}</strong></div>;
              return <button key={branch.id} type="button" style={style} className={shape + " hover:bg-menu-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"} onClick={() => opensTeam ? setFocusedId(branch.id) : onOpen(bot)}>
                {working && <span aria-hidden="true" className="pointer-events-none absolute -inset-1 rounded-full border-2 border-accent motion-safe:animate-pulse" />}
                {branch.label !== bot.name && <span className="max-w-full truncate text-[11px] text-ink-secondary">{branch.label}</span>}
                <strong className="max-w-full truncate text-sm">{bot.name}</strong>
                {bot.chiefOfStaff && <span className="text-[10px] text-ink-secondary">{t("team.universe.lead")}</span>}
                {model && <span className="max-w-full truncate text-[11px] text-ink-secondary">{model}</span>}
                {opensTeam && <span className="text-[11px] text-accent">{t("team.orbit.openTeam")}</span>}
                {(task || working) && <span className="max-w-full truncate text-[11px] text-accent">{task?.title || t("team.universe.working")}</span>}
              </button>;
            })}
          </div>}
      </div>
      <p id="team-universe-hint" className="mt-2 text-xs text-ink-secondary">{t(expanded ? "team.universe.hint" : "team.orbit.hint")}</p>
    </dialog>, document.body,
  );
}