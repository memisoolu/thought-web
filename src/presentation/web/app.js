/** Main UI controller connecting Canvas interactions, Inspector, Search, and API. */

import { api } from "./api.js";
import { isMac, localizeShortcutHints, shortcutLabel } from "./platform.js";
import {
  CanvasRenderer,
  getCardWorldDimensions,
  nodeVisibility,
} from "./renderer.js";
import { Viewport } from "./viewport.js";

const PALETTE = [
  "#7aa2f7",
  "#9ece6a",
  "#bb9af7",
  "#e0af68",
  "#7dcfff",
  "#f7768e",
  "#73daca",
  "#ff9e64",
];

const canvas = document.getElementById("canvas");
const hudBar = document.getElementById("hud-bar");
const brandToggleBtn = document.getElementById("btn-brand-toggle");
const brandChevron = document.getElementById("brand-chevron");
const inlineEditor = document.getElementById("inline-editor");
const zoomReadout = document.getElementById("zoom-readout");
const saveStatus = document.getElementById("save-status");
const undoBtn = document.getElementById("btn-undo");
const redoBtn = document.getElementById("btn-redo");
const menuBtn = document.getElementById("btn-menu");
const menuPanel = document.getElementById("menu-panel");
const resetEmptyBtn = document.getElementById("btn-reset-empty");
const resetSeedBtn = document.getElementById("btn-reset-seed");
const modeBanner = document.getElementById("mode-banner");
const modeBannerText = document.getElementById("mode-banner-text");
const modeRootBtn = document.getElementById("btn-mode-root");
const toastEl = document.getElementById("toast");
const makeRootBtn = document.getElementById("btn-make-root");
const aiOllamaModelInput = document.getElementById("ai-ollama-model");
const ollamaModelList = document.getElementById("ollama-model-list");
const aiOllamaUrlInput = document.getElementById("ai-ollama-url");
const saveAiBtn = document.getElementById("btn-save-ai");
const aiHintInput = document.getElementById("ai-hint");
const aiExpandBtn = document.getElementById("btn-ai-expand");
const draftNotePromptInput = document.getElementById("draft-note-prompt");
const draftNoteBtn = document.getElementById("btn-draft-note");
const aiResultsEl = document.getElementById("ai-results");
const aiMetaEl = document.getElementById("ai-meta");
const aiAdviceEl = document.getElementById("ai-advice");
const aiSuggestionsEl = document.getElementById("ai-suggestions");
const aiAddAllBtn = document.getElementById("btn-ai-add-all");
const inspector = document.getElementById("inspector");
const breadcrumbsEl = document.getElementById("breadcrumbs");
const cardEditor = document.getElementById("card-editor");
const cardTitleInput = document.getElementById("card-title");
const cardNoteInput = document.getElementById("card-note");
const statusOngoingBtn = document.getElementById("btn-status-ongoing");
const statusFinishedBtn = document.getElementById("btn-status-finished");
const cardDeadlineInput = document.getElementById("card-deadline");
const clearDeadlineBtn = document.getElementById("btn-clear-deadline");
const cardMetaEl = document.getElementById("card-meta");
const openStudioBtn = document.getElementById("btn-open-studio");
const flipBackBtn = document.getElementById("btn-flip-back");
const cardResizeHandle = document.getElementById("card-resize-handle");
const colorSwatches = document.getElementById("color-swatches");
const inspSize = document.getElementById("insp-size");
const sizeReadout = document.getElementById("size-readout");
const sizePresetBtns = Array.from(document.querySelectorAll(".size-preset"));
const inspChildrenSection = document.getElementById("insp-children-section");
const inspChildren = document.getElementById("insp-children");
const inspLinksSection = document.getElementById("insp-links-section");
const inspLinks = document.getElementById("insp-links");
const searchModal = document.getElementById("search-modal");
const searchInput = document.getElementById("search-input");
const searchResultsEl = document.getElementById("search-results");

const viewport = new Viewport();
const renderer = new CanvasRenderer(canvas);

const state = {
  thoughts: [],
  crossLinks: [],
  selectedId: null,
  flippedId: null,
  inspectorOpen: false,
  hoveredId: null,
  editingId: null,
  linkSourceId: null,
  reparentSourceId: null,
  pointerScreen: null,
  isPanning: false,
  drag: null, // { id, subtreeIds, startWorld, totalDx, totalDy, moveSubtree }
  resizing: null, // { id, startSize, currentSize, isFlipped }
  aiLastResult: null, // { thoughtId, suggestions, addedIndices: Set }
};

let noteSaveTimer = null;
let toastTimer = null;
let pendingResetMode = null;
let resetConfirmTimer = null;
let searchMatches = [];
let searchActiveIndex = 0;

// --- Helpers ---

function showToast(message, { error = false } = {}) {
  toastEl.textContent = message;
  toastEl.classList.toggle("error", error);
  toastEl.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add("hidden"), 2600);
}

function setSaving(saving) {
  saveStatus.textContent = saving ? "Saving…" : "Saved";
  saveStatus.classList.toggle("saving", saving);
}

function getThought(id) {
  return state.thoughts.find((t) => t.id === id) || null;
}

function getDescendantIds(rootId) {
  const result = [];
  const queue = [rootId];
  const seen = new Set([rootId]);
  while (queue.length) {
    const cur = queue.shift();
    for (const t of state.thoughts) {
      if (t.parentId === cur && !seen.has(t.id)) {
        seen.add(t.id);
        result.push(t.id);
        queue.push(t.id);
      }
    }
  }
  return result;
}

function isOverCanvasResizeHandle(screenX, screenY) {
  if (!state.selectedId || state.flippedId === state.selectedId) return null;
  const t = getThought(state.selectedId);
  if (!t || nodeVisibility(t, viewport.zoom) < 0.25) return null;
  const p = viewport.worldToScreen(t.x, t.y);
  const dims = getCardWorldDimensions(t, 0);
  const sw = dims.w * viewport.zoom;
  const sh = dims.h * viewport.zoom;
  if (sh < 22 || sw < 42) return null;
  const cornerX = p.x + sw / 2;
  const cornerY = p.y + sh / 2;
  if (Math.hypot(screenX - cornerX, screenY - cornerY) <= 14) {
    return t;
  }
  return null;
}

function computeSizeFromCornerPointer(thought, screenX, screenY, flipProgress = 0) {
  const center = viewport.worldToScreen(thought.x, thought.y);
  const baseRadius = 44.0 * Math.pow(0.58, thought.depth);
  const backExpand = Math.max(0, Math.min(1, (flipProgress - 0.5) * 2));
  const unitW = baseRadius * 3.8 * (1 + 0.22 * backExpand) * viewport.zoom;
  const unitH = baseRadius * 2.0 * (1 + 0.55 * backExpand) * viewport.zoom;
  const dx = Math.max(12, screenX - center.x);
  const dy = Math.max(10, screenY - center.y);
  const sx = (dx * 2) / Math.max(1, unitW);
  const sy = (dy * 2) / Math.max(1, unitH);
  return Math.max(0.5, Math.min(2.5, Math.round(((sx + sy) / 2) * 100) / 100));
}

function distToCubicBezier(px, py, x0, y0, cx1, cy1, cx2, cy2, x3, y3) {
  let best = Infinity;
  let prevX = x0;
  let prevY = y0;
  const steps = 18;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const x =
      mt * mt * mt * x0 +
      3 * mt * mt * t * cx1 +
      3 * mt * t * t * cx2 +
      t * t * t * x3;
    const y =
      mt * mt * mt * y0 +
      3 * mt * mt * t * cy1 +
      3 * mt * t * t * cy2 +
      t * t * t * y3;
    // Distance from point (px, py) to segment (prevX, prevY) -> (x, y)
    const vx = x - prevX;
    const vy = y - prevY;
    const lenSq = vx * vx + vy * vy;
    const u = lenSq > 0 ? Math.max(0, Math.min(1, ((px - prevX) * vx + (py - prevY) * vy) / lenSq)) : 0;
    const d = Math.hypot(px - (prevX + u * vx), py - (prevY + u * vy));
    if (d < best) best = d;
    prevX = x;
    prevY = y;
  }
  return best;
}

function hitTestEdge(screenX, screenY) {
  const byId = new Map(state.thoughts.map((t) => [t.id, t]));
  const threshold = 9;
  let best = null;
  let bestDist = threshold;

  // 1. Check cross-links first
  for (const link of state.crossLinks) {
    const a = byId.get(link.sourceId);
    const b = byId.get(link.targetId);
    if (!a || !b) continue;
    if (Math.min(nodeVisibility(a, viewport.zoom), nodeVisibility(b, viewport.zoom)) < 0.2) continue;
    const c1 = viewport.worldToScreen(a.x, a.y);
    const c2 = viewport.worldToScreen(b.x, b.y);
    const dx = c2.x - c1.x;
    const dy = c2.y - c1.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 10) continue;
    const nx = -dy / dist;
    const ny = dx / dist;
    const arc = Math.min(68, dist * 0.16);
    const d = distToCubicBezier(
      screenX,
      screenY,
      c1.x,
      c1.y,
      c1.x + dx * 0.33 - nx * arc,
      c1.y + dy * 0.33 - ny * arc,
      c1.x + dx * 0.67 - nx * arc,
      c1.y + dy * 0.67 - ny * arc,
      c2.x,
      c2.y
    );
    if (d < bestDist) {
      bestDist = d;
      best = { type: "crossLink", sourceId: a.id, targetId: b.id };
    }
  }

  // 2. Check parent -> child hierarchy edges
  for (const child of state.thoughts) {
    if (!child.parentId) continue;
    const parent = byId.get(child.parentId);
    if (!parent) continue;
    if (Math.min(nodeVisibility(parent, viewport.zoom), nodeVisibility(child, viewport.zoom)) < 0.2) continue;
    const c1 = viewport.worldToScreen(parent.x, parent.y);
    const c2 = viewport.worldToScreen(child.x, child.y);
    const dx = c2.x - c1.x;
    const dy = c2.y - c1.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 10) continue;
    const nx = -dy / dist;
    const ny = dx / dist;
    const bend = Math.min(32, dist * 0.13);
    const d = distToCubicBezier(
      screenX,
      screenY,
      c1.x,
      c1.y,
      c1.x + dx * 0.35 + nx * bend * 0.4,
      c1.y + dy * 0.35 + ny * bend * 0.4,
      c1.x + dx * 0.72 + nx * bend * 0.2,
      c1.y + dy * 0.72 + ny * bend * 0.2,
      c2.x,
      c2.y
    );
    if (d < bestDist) {
      bestDist = d;
      best = { type: "hierarchy", childId: child.id };
    }
  }

  return best;
}

function hitTest(screenX, screenY) {
  // Check active flipped card first, then shallower visible cards
  const flippedId = state.flippedId;
  const candidates = [...state.thoughts].sort((a, b) => {
    if (a.id === flippedId) return -1;
    if (b.id === flippedId) return 1;
    return a.depth - b.depth;
  });
  for (const t of candidates) {
    if (nodeVisibility(t, viewport.zoom) < 0.25) continue;
    const p = viewport.worldToScreen(t.x, t.y);
    const dims = getCardWorldDimensions(t, renderer.getFlipProgress(t.id));
    const halfW = Math.max(16, (dims.w * viewport.zoom) / 2 + 4);
    const halfH = Math.max(12, (dims.h * viewport.zoom) / 2 + 4);
    if (
      Math.abs(screenX - p.x) <= halfW &&
      Math.abs(screenY - p.y) <= halfH
    ) {
      return t;
    }
  }
  return null;
}

function applySnapshot(snapshot) {
  state.thoughts = snapshot.thoughts || [];
  state.crossLinks = snapshot.crossLinks || [];
  if (typeof snapshot.canUndo === "boolean") {
    undoBtn.disabled = !snapshot.canUndo;
  }
  if (typeof snapshot.canRedo === "boolean") {
    redoBtn.disabled = !snapshot.canRedo;
  }
  if (state.flippedId && !getThought(state.flippedId)) {
    closeFlippedCard();
  }
  if (state.selectedId && !getThought(state.selectedId)) {
    selectThought(null);
  } else {
    if (state.flippedId) syncCardEditorFields();
    if (state.selectedId && state.inspectorOpen) refreshInspector();
  }
}

async function performUndo() {
  if (undoBtn.disabled) return;
  setSaving(true);
  try {
    const res = await api.undo();
    applySnapshot(res.web);
  } catch (err) {
    showToast(err.message || "Undo failed — try restarting server", { error: true });
  } finally {
    setSaving(false);
  }
}

async function performRedo() {
  if (redoBtn.disabled) return;
  setSaving(true);
  try {
    const res = await api.redo();
    applySnapshot(res.web);
  } catch (err) {
    showToast(err.message || "Redo failed — try restarting server", { error: true });
  } finally {
    setSaving(false);
  }
}

function focusThought(thought) {
  if (!thought) return;
  // Offset slightly left when the right sidebar is open so the flipped card sits cleanly centered
  const targetZoom = Math.min(28, Math.max(0.55, 1.35 / thought.scale));
  const sidebarOffsetWorld = state.inspectorOpen ? 150 / targetZoom : 0;
  viewport.flyTo(thought.x + sidebarOffsetWorld, thought.y, targetZoom, 440);
}

// --- Selection, Flipped Card Editor & On-Demand Studio Sidebar ---

function closeFlippedCard() {
  state.flippedId = null;
  cardEditor.classList.add("hidden");
  openStudioBtn.classList.remove("active");
}

function flipCardOpen(id) {
  state.selectedId = id;
  state.flippedId = id;
  clearAiResults();
  syncCardEditorFields();
  if (state.inspectorOpen) {
    refreshInspector();
  }
}

function syncCardEditorFields() {
  const t = getThought(state.flippedId);
  if (!t) {
    closeFlippedCard();
    return;
  }
  cardEditor.style.setProperty("--card-accent", t.effectiveColor || "#7aa2f7");
  if (document.activeElement !== cardTitleInput) {
    cardTitleInput.value = t.title;
  }
  if (document.activeElement !== cardNoteInput) {
    cardNoteInput.value = t.note || "";
  }
  const isFinished = t.status === "finished";
  statusOngoingBtn.classList.toggle("active", !isFinished);
  statusFinishedBtn.classList.toggle("active", isFinished);
  if (document.activeElement !== cardDeadlineInput) {
    cardDeadlineInput.value = t.deadline || "";
  }
  clearDeadlineBtn.classList.toggle("hidden", !t.deadline);
  const childCount = state.thoughts.filter((x) => x.parentId === t.id).length;
  const linkCount = state.crossLinks.filter(
    (l) => l.sourceId === t.id || l.targetId === t.id
  ).length;
  const parts = [];
  if (childCount > 0) parts.push(`${childCount} nested`);
  if (linkCount > 0) parts.push(`${linkCount} linked`);
  cardMetaEl.textContent = parts.join(" · ");
  openStudioBtn.classList.toggle("active", state.inspectorOpen);
}

function positionCardEditor() {
  if (!state.flippedId) {
    cardEditor.classList.add("hidden");
    return;
  }
  const t = getThought(state.flippedId);
  if (!t) {
    closeFlippedCard();
    return;
  }
  const flip = renderer.getFlipProgress(t.id);
  if (flip < 0.92) {
    cardEditor.classList.add("hidden");
    return;
  }
  const pos = viewport.worldToScreen(t.x, t.y);
  const dims = getCardWorldDimensions(t, flip);
  const w = Math.max(330, Math.min(460, dims.w * viewport.zoom));
  const h = Math.max(225, Math.min(360, dims.h * viewport.zoom));

  cardEditor.style.left = `${pos.x}px`;
  cardEditor.style.top = `${pos.y}px`;
  cardEditor.style.width = `${w}px`;
  cardEditor.style.height = `${h}px`;
  cardEditor.classList.remove("hidden");
}

async function selectThought(id, { openInspector = false } = {}) {
  const changed = state.selectedId !== id;
  state.selectedId = id;
  if (changed) {
    clearAiResults();
    if (state.flippedId && state.flippedId !== id) {
      closeFlippedCard();
    }
  }
  if (!id) {
    state.inspectorOpen = false;
    inspector.classList.add("hidden");
    closeFlippedCard();
    return;
  }
  if (openInspector) {
    state.inspectorOpen = true;
  }
  if (state.inspectorOpen) {
    inspector.classList.remove("hidden");
    openStudioBtn.classList.add("active");
    await refreshInspector();
  } else {
    inspector.classList.add("hidden");
    openStudioBtn.classList.remove("active");
  }
}

async function refreshInspector() {
  const t = getThought(state.selectedId);
  if (!t) {
    inspector.classList.add("hidden");
    return;
  }

  renderColorSwatches(t);
  syncSizeControls(t.size ?? 1.0);
  makeRootBtn.classList.toggle("hidden", !t.parentId);

  try {
    const ctx = await api.getContext(t.id);
    renderBreadcrumbs(ctx.breadcrumbs);
    renderChipList(inspChildrenSection, inspChildren, ctx.children, {
      onUntie: async (childId) => {
        await reparentThought(childId, null);
      },
      untieTitle: "Untie child from this parent",
    });
    renderChipList(inspLinksSection, inspLinks, ctx.crossLinked, {
      onUntie: async (otherId) => {
        setSaving(true);
        try {
          const res = await api.toggleCrossLink(t.id, otherId);
          applySnapshot(res.web);
          showToast(shortcutLabel("Cross-link untied (⌘Z to undo)"));
        } finally {
          setSaving(false);
        }
      },
      untieTitle: "Untie cross-link",
    });
  } catch {
    // Ignore transient errors if node was just deleted
  }
}

function renderBreadcrumbs(crumbs) {
  breadcrumbsEl.innerHTML = "";
  crumbs.forEach((c, idx) => {
    if (idx > 0) {
      const sep = document.createElement("span");
      sep.textContent = "›";
      breadcrumbsEl.appendChild(sep);
    }
    if (idx === crumbs.length - 1) {
      const cur = document.createElement("span");
      cur.className = "crumb-current";
      cur.textContent = c.title;
      breadcrumbsEl.appendChild(cur);
    } else {
      const btn = document.createElement("button");
      btn.className = "crumb-btn";
      btn.textContent = c.title;
      btn.addEventListener("click", () => {
        const target = getThought(c.id);
        selectThought(c.id);
        focusThought(target);
      });
      breadcrumbsEl.appendChild(btn);
    }
  });
}

function renderChipList(sectionEl, listEl, items, { onUntie = null, untieTitle = "Untie" } = {}) {
  if (!items || !items.length) {
    sectionEl.classList.add("hidden");
    listEl.innerHTML = "";
    return;
  }
  sectionEl.classList.remove("hidden");
  listEl.innerHTML = "";
  for (const item of items) {
    const group = document.createElement("span");
    group.className = "chip-group";

    const btn = document.createElement("button");
    btn.className = "chip";
    btn.type = "button";
    btn.textContent = item.title;
    btn.addEventListener("click", () => {
      const target = getThought(item.id);
      selectThought(item.id);
      focusThought(target);
    });
    group.appendChild(btn);

    if (onUntie) {
      const xBtn = document.createElement("button");
      xBtn.className = "chip-untie";
      xBtn.type = "button";
      xBtn.textContent = "×";
      xBtn.title = untieTitle;
      xBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        onUntie(item.id);
      });
      group.appendChild(xBtn);
    }

    listEl.appendChild(group);
  }
}

function syncSizeControls(sizeVal) {
  const s = Number(sizeVal || 1.0);
  inspSize.value = String(s);
  sizeReadout.textContent = `${s.toFixed(2).replace(/\.?0+$/, "")}×`;
  for (const btn of sizePresetBtns) {
    const preset = Number(btn.dataset.size);
    btn.classList.toggle("active", Math.abs(preset - s) < 0.04);
  }
}

async function commitNodeSize(thoughtId, nextSize) {
  const clamped = Math.max(0.5, Math.min(2.5, Math.round(nextSize * 100) / 100));
  setSaving(true);
  try {
    const res = await api.updateThought(thoughtId, { size: clamped });
    applySnapshot(res.web);
  } finally {
    setSaving(false);
  }
}

function renderColorSwatches() {
  // Monochrome schematic design — color swatches intentionally omitted
}

// --- Inline Title Editor ---

function openInlineEditor(thought) {
  state.editingId = thought.id;
  const pos = viewport.worldToScreen(thought.x, thought.y);
  inlineEditor.style.left = `${pos.x}px`;
  inlineEditor.style.top = `${pos.y}px`;
  inlineEditor.value = thought.title === "New thought" || thought.title === "Untitled" ? "" : thought.title;
  inlineEditor.classList.remove("hidden");
  inlineEditor.focus();
  inlineEditor.select();
}

async function commitInlineEditor() {
  if (!state.editingId) return;
  const id = state.editingId;
  const nextTitle = inlineEditor.value.trim() || "Untitled";
  state.editingId = null;
  inlineEditor.classList.add("hidden");

  setSaving(true);
  try {
    const res = await api.updateThought(id, { title: nextTitle });
    applySnapshot(res.web);
  } finally {
    setSaving(false);
  }
}

function cancelInlineEditor() {
  state.editingId = null;
  inlineEditor.classList.add("hidden");
}

inlineEditor.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    commitInlineEditor();
  } else if (e.key === "Escape") {
    e.preventDefault();
    cancelInlineEditor();
  }
});
inlineEditor.addEventListener("blur", () => {
  if (state.editingId) commitInlineEditor();
});

// --- Cross-Link & Reparent Modes ---

function enterLinkMode(sourceId) {
  if (!sourceId) return;
  exitModes();
  state.linkSourceId = sourceId;
  modeBanner.classList.remove("hidden", "reparent");
  modeBannerText.textContent = "Cross-link mode: click another thought to connect or disconnect";
  modeRootBtn.classList.add("hidden");
  canvas.classList.add("linking");
}

function enterReparentMode(sourceId) {
  if (!sourceId) return;
  const src = getThought(sourceId);
  if (!src) return;
  exitModes();
  state.reparentSourceId = sourceId;
  modeBanner.classList.remove("hidden");
  modeBanner.classList.add("reparent");
  modeBannerText.textContent = `Move "${src.title}" under: click its new parent`;
  modeRootBtn.classList.toggle("hidden", !src.parentId);
  canvas.classList.add("linking");
}

function exitModes() {
  state.linkSourceId = null;
  state.reparentSourceId = null;
  modeBanner.classList.add("hidden");
  modeBanner.classList.remove("reparent");
  modeRootBtn.classList.add("hidden");
  canvas.classList.remove("linking");
}

async function reparentThought(thoughtId, newParentId) {
  setSaving(true);
  try {
    const snapshot = await api.reparentThought(thoughtId, newParentId);
    applySnapshot(snapshot);
    showToast(newParentId ? "Thought reparented" : "Moved to root");
  } catch (err) {
    showToast(err.message || "Could not reparent thought", { error: true });
  } finally {
    setSaving(false);
  }
}

// --- Local AI (Ollama / Qwen) Settings & Actions ---

function clearAiResults() {
  state.aiLastResult = null;
  aiResultsEl.classList.add("hidden");
  aiMetaEl.textContent = "";
  aiAdviceEl.textContent = "";
  aiSuggestionsEl.innerHTML = "";
  aiAddAllBtn.classList.add("hidden");
  draftNotePromptInput.value = "";
}

async function loadAiSettings() {
  try {
    const s = await api.getAiSettings();
    aiOllamaModelInput.value = s.ollamaModel || "qwen3.5:9b";
    aiOllamaUrlInput.value = s.ollamaUrl || "http://127.0.0.1:11434";
    ollamaModelList.innerHTML = "";
    for (const name of s.ollamaModels || []) {
      const opt = document.createElement("option");
      opt.value = name;
      ollamaModelList.appendChild(opt);
    }
  } catch {
    // AI settings optional if backend doesn't support it
  }
}

async function runDraftNote() {
  if (!state.selectedId) return;
  const thoughtId = state.selectedId;
  const userPrompt = draftNotePromptInput.value.trim();
  draftNoteBtn.disabled = true;
  draftNoteBtn.textContent = "Drafting…";
  setSaving(true);
  try {
    const res = await api.draftNote(thoughtId, { prompt: userPrompt });
    applySnapshot(res.web);
    if (state.flippedId === thoughtId) {
      cardNoteInput.value = res.note || "";
    }
    if (state.selectedId === thoughtId) {
      draftNotePromptInput.value = "";
    }
    showToast(shortcutLabel("Description updated (⌘Z to undo)"));
  } catch (err) {
    showToast(err.message || "Could not draft description", { error: true });
  } finally {
    draftNoteBtn.disabled = false;
    draftNoteBtn.textContent = "✦ Draft";
    setSaving(false);
  }
}

async function runAiExpand() {
  if (!state.selectedId) return;
  const thoughtId = state.selectedId;
  aiExpandBtn.disabled = true;
  aiExpandBtn.textContent = "Thinking…";
  try {
    const res = await api.expandThought(thoughtId, {
      hint: aiHintInput.value.trim(),
    });
    if (state.selectedId !== thoughtId) return;
    state.aiLastResult = {
      thoughtId,
      suggestions: res.suggestions || [],
      addedIndices: new Set(),
    };
    aiMetaEl.textContent = `${res.provider} · ${res.model}`;
    aiAdviceEl.textContent = res.advice || "";
    renderAiSuggestions();
    aiResultsEl.classList.remove("hidden");
  } catch (err) {
    showToast(err.message || "AI expansion failed", { error: true });
  } finally {
    aiExpandBtn.disabled = false;
    aiExpandBtn.textContent = "✦ Expand";
  }
}

function renderAiSuggestions() {
  aiSuggestionsEl.innerHTML = "";
  const cur = state.aiLastResult;
  if (!cur || !cur.suggestions.length) {
    aiAddAllBtn.classList.add("hidden");
    return;
  }

  cur.suggestions.forEach((s, idx) => {
    const card = document.createElement("div");
    card.className = "ai-card";

    const textWrap = document.createElement("div");
    textWrap.className = "ai-card-text";
    const titleEl = document.createElement("div");
    titleEl.className = "ai-card-title";
    titleEl.textContent = s.title;
    textWrap.appendChild(titleEl);
    if (s.note) {
      const noteEl = document.createElement("div");
      noteEl.className = "ai-card-note";
      noteEl.textContent = s.note;
      textWrap.appendChild(noteEl);
    }

    const addBtn = document.createElement("button");
    addBtn.className = "ai-add-btn";
    const added = cur.addedIndices.has(idx);
    addBtn.textContent = added ? "✓ Added" : "+ Add";
    addBtn.disabled = added;
    addBtn.addEventListener("click", async () => {
      await addSuggestion(idx);
    });

    card.appendChild(textWrap);
    card.appendChild(addBtn);
    aiSuggestionsEl.appendChild(card);
  });

  const remaining = cur.suggestions.length - cur.addedIndices.size;
  aiAddAllBtn.classList.toggle("hidden", remaining <= 1);
}

async function addSuggestion(idx) {
  const cur = state.aiLastResult;
  if (!cur || cur.addedIndices.has(idx)) return;
  const item = cur.suggestions[idx];
  if (!item) return;

  setSaving(true);
  try {
    const res = await api.sproutChild(cur.thoughtId, {
      title: item.title,
      note: item.note || "",
    });
    cur.addedIndices.add(idx);
    applySnapshot(res.web);
    renderAiSuggestions();
  } catch (err) {
    showToast(err.message || "Could not add suggestion", { error: true });
  } finally {
    setSaving(false);
  }
}

// --- Menu Panel & Reset Confirmation ---

function clearPendingReset() {
  pendingResetMode = null;
  clearTimeout(resetConfirmTimer);
  resetEmptyBtn.textContent = "Clear Whole Web";
  resetSeedBtn.textContent = "Restore Starter Web";
}

function toggleMenu(forceOpen) {
  const open =
    typeof forceOpen === "boolean"
      ? forceOpen
      : menuPanel.classList.contains("hidden");
  menuPanel.classList.toggle("hidden", !open);
  menuBtn.classList.toggle("active", open);
  if (open) loadAiSettings();
  if (!open) clearPendingReset();
}

async function handleResetClick(mode, btn, confirmLabel) {
  if (pendingResetMode !== mode) {
    clearPendingReset();
    pendingResetMode = mode;
    btn.textContent = confirmLabel;
    resetConfirmTimer = setTimeout(clearPendingReset, 3500);
    return;
  }
  clearPendingReset();
  toggleMenu(false);
  setSaving(true);
  try {
    const snapshot = await api.resetWeb(mode);
    selectThought(null);
    applySnapshot(snapshot);
    viewport.fitThoughts(state.thoughts);
    showToast(shortcutLabel(mode === "seed" ? "Starter web restored (⌘Z to undo)" : "Web cleared (⌘Z to undo)"));
  } catch (err) {
    showToast(err.message || "Reset failed — restart the local server", { error: true });
  } finally {
    setSaving(false);
  }
}

// --- Sprout Child ---

async function sproutFromSelected() {
  if (!state.selectedId) return;
  setSaving(true);
  try {
    const res = await api.sproutChild(state.selectedId, { title: "New thought" });
    applySnapshot(res.web);
    const created = res.created;
    await selectThought(created.id);
    // Zoom gently if the new child is currently small on screen
    const screenR = created.radius * viewport.zoom;
    if (screenR < 16) {
      focusThought(created);
      setTimeout(() => openInlineEditor(getThought(created.id) || created), 460);
    } else {
      openInlineEditor(created);
    }
  } finally {
    setSaving(false);
  }
}

// --- Canvas Pointer & Trackpad Events ---

canvas.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    if (state.editingId) commitInlineEditor();

    // macOS trackpad pinch-to-zoom sets ctrlKey = true
    if (e.ctrlKey || e.metaKey) {
      // A mouse wheel notch reports ~100px (vs. a few px per pinch event), so cap
      // it outside macOS to keep Ctrl + wheel zoom controllable.
      const deltaY = isMac ? e.deltaY : Math.max(-20, Math.min(20, e.deltaY));
      const factor = Math.exp(-deltaY * 0.01);
      viewport.zoomAtScreenPoint(e.clientX, e.clientY, factor);
    } else if (Math.abs(e.deltaX) > 0 || e.deltaMode === 0) {
      // Smooth two-finger pan on Mac trackpad; shift+scroll or mouse wheel also supported
      viewport.panByScreenDelta(-e.deltaX, -e.deltaY);
    } else {
      const factor = Math.exp(-e.deltaY * 0.08);
      viewport.zoomAtScreenPoint(e.clientX, e.clientY, factor);
    }
  },
  { passive: false }
);

canvas.addEventListener("pointerdown", async (e) => {
  if (e.button !== 0) return;
  if (state.editingId) await commitInlineEditor();

  if (!menuPanel.classList.contains("hidden")) {
    toggleMenu(false);
  }

  const resizeTarget = isOverCanvasResizeHandle(e.clientX, e.clientY);
  if (resizeTarget && !state.linkSourceId && !state.reparentSourceId) {
    state.resizing = {
      id: resizeTarget.id,
      startSize: resizeTarget.size ?? 1.0,
      currentSize: resizeTarget.size ?? 1.0,
      isFlipped: false,
    };
    canvas.style.cursor = "nwse-resize";
    canvas.setPointerCapture(e.pointerId);
    return;
  }

  const hit = hitTest(e.clientX, e.clientY);

  if (state.reparentSourceId) {
    const sourceId = state.reparentSourceId;
    exitModes();
    if (hit && hit.id !== sourceId) {
      await reparentThought(sourceId, hit.id);
    }
    return;
  }

  if (state.linkSourceId) {
    if (hit && hit.id !== state.linkSourceId) {
      setSaving(true);
      try {
        const res = await api.toggleCrossLink(state.linkSourceId, hit.id);
        applySnapshot(res.web);
      } finally {
        setSaving(false);
      }
    }
    exitModes();
    return;
  }

  if (hit) {
    selectThought(hit.id);
    const moveSubtree = !e.altKey;
    const subtreeIds = moveSubtree ? [hit.id, ...getDescendantIds(hit.id)] : [hit.id];
    state.drag = {
      id: hit.id,
      subtreeIds,
      lastWorld: viewport.screenToWorld(e.clientX, e.clientY),
      totalDx: 0,
      totalDy: 0,
      moveSubtree,
      moved: false,
    };
    canvas.setPointerCapture(e.pointerId);
  } else {
    state.isPanning = true;
    state.panStart = { x: e.clientX, y: e.clientY };
    state.panLast = { x: e.clientX, y: e.clientY };
    state.panMoved = false;
    canvas.classList.add("panning");
    canvas.setPointerCapture(e.pointerId);
  }
});

canvas.addEventListener("pointermove", (e) => {
  state.pointerScreen = { x: e.clientX, y: e.clientY };

  if (state.resizing && !state.resizing.isFlipped) {
    const t = getThought(state.resizing.id);
    if (t) {
      const next = computeSizeFromCornerPointer(t, e.clientX, e.clientY, 0);
      const baseRadius = 44.0 * Math.pow(0.58, t.depth);
      t.size = next;
      t.radius = baseRadius * next;
      state.resizing.currentSize = next;
      if (state.inspectorOpen) syncSizeControls(next);
    }
    return;
  }

  if (state.drag) {
    const world = viewport.screenToWorld(e.clientX, e.clientY);
    const dx = world.x - state.drag.lastWorld.x;
    const dy = world.y - state.drag.lastWorld.y;
    if (Math.hypot(dx, dy) > 0.01) {
      state.drag.moved = true;
      state.drag.totalDx += dx;
      state.drag.totalDy += dy;
      state.drag.lastWorld = world;
      // Optimistic local update for 60fps dragging
      const idSet = new Set(state.drag.subtreeIds);
      for (const t of state.thoughts) {
        if (idSet.has(t.id)) {
          t.x += dx;
          t.y += dy;
        }
      }
    }
    return;
  }

  if (state.isPanning && state.panLast) {
    const dx = e.clientX - state.panLast.x;
    const dy = e.clientY - state.panLast.y;
    if (
      state.panStart &&
      Math.hypot(e.clientX - state.panStart.x, e.clientY - state.panStart.y) > 4
    ) {
      state.panMoved = true;
    }
    state.panLast = { x: e.clientX, y: e.clientY };
    viewport.panByScreenDelta(dx, dy);
    return;
  }

  const overResize = isOverCanvasResizeHandle(e.clientX, e.clientY);
  const hit = overResize || hitTest(e.clientX, e.clientY);
  state.hoveredId = hit ? hit.id : null;
  if (!state.linkSourceId && !state.reparentSourceId) {
    canvas.style.cursor = overResize ? "nwse-resize" : hit ? "pointer" : "grab";
  }
});

canvas.addEventListener("pointerup", async (e) => {
  if (state.resizing && !state.resizing.isFlipped) {
    const r = state.resizing;
    state.resizing = null;
    canvas.style.cursor = "grab";
    if (canvas.hasPointerCapture(e.pointerId)) {
      canvas.releasePointerCapture(e.pointerId);
    }
    if (Math.abs(r.currentSize - r.startSize) >= 0.02) {
      await commitNodeSize(r.id, r.currentSize);
    }
    return;
  }

  if (state.drag) {
    const drag = state.drag;
    state.drag = null;
    if (drag.moved) {
      setSaving(true);
      try {
        const snapshot = await api.moveThought(drag.id, {
          dx: drag.totalDx,
          dy: drag.totalDy,
          moveSubtree: drag.moveSubtree,
        });
        applySnapshot(snapshot);
      } finally {
        setSaving(false);
      }
    }
  }
  if (state.isPanning) {
    const wasClick = !state.panMoved;
    state.isPanning = false;
    state.panStart = null;
    state.panLast = null;
    state.panMoved = false;
    canvas.classList.remove("panning");
    if (wasClick) {
      if (state.flippedId) closeFlippedCard();
      if (state.inspectorOpen) {
        state.inspectorOpen = false;
        inspector.classList.add("hidden");
        openStudioBtn.classList.remove("active");
      }
    }
  }
  if (canvas.hasPointerCapture(e.pointerId)) {
    canvas.releasePointerCapture(e.pointerId);
  }
});

canvas.addEventListener("dblclick", async (e) => {
  const hit = hitTest(e.clientX, e.clientY);
  if (hit) {
    flipCardOpen(hit.id);
    focusThought(hit);
    return;
  }

  // Double-click empty space -> smooth quick zoom into that area
  const world = viewport.screenToWorld(e.clientX, e.clientY);
  viewport.flyTo(world.x, world.y, viewport.zoom * 1.9, 340);
});

canvas.addEventListener("contextmenu", async (e) => {
  if (state.editingId) await commitInlineEditor();

  // Command (macOS) / Ctrl (Windows) + Right-click empty space -> create new root
  // thought right here. Ctrl is not used on macOS, where Ctrl + click is a right-click.
  if (isMac ? e.metaKey : e.ctrlKey) {
    e.preventDefault();
    if (hitTest(e.clientX, e.clientY)) return;
    const world = viewport.screenToWorld(e.clientX, e.clientY);
    setSaving(true);
    try {
      const res = await api.createRoot({
        title: "Untitled",
        x: world.x,
        y: world.y,
      });
      applySnapshot(res.web);
      await selectThought(res.created.id);
      openInlineEditor(res.created);
    } finally {
      setSaving(false);
    }
    return;
  }

  // Plain Right-click on a connection line -> untie it immediately
  if (!hitTest(e.clientX, e.clientY)) {
    const edge = hitTestEdge(e.clientX, e.clientY);
    if (edge) {
      e.preventDefault();
      if (edge.type === "crossLink") {
        setSaving(true);
        try {
          const res = await api.toggleCrossLink(edge.sourceId, edge.targetId);
          applySnapshot(res.web);
          showToast(shortcutLabel("Cross-link untied (⌘Z to undo)"));
        } finally {
          setSaving(false);
        }
      } else if (edge.type === "hierarchy") {
        await reparentThought(edge.childId, null);
      }
    }
  }
});

// --- In-Place Flipped Card Editor Bindings ---

cardTitleInput.addEventListener("change", async () => {
  const targetId = state.flippedId || state.selectedId;
  if (!targetId) return;
  setSaving(true);
  try {
    const res = await api.updateThought(targetId, {
      title: cardTitleInput.value,
    });
    applySnapshot(res.web);
  } finally {
    setSaving(false);
  }
});

cardNoteInput.addEventListener("input", () => {
  const targetId = state.flippedId || state.selectedId;
  if (!targetId) return;
  const value = cardNoteInput.value;
  const localThought = getThought(targetId);
  if (localThought) localThought.note = value;
  setSaving(true);
  clearTimeout(noteSaveTimer);
  noteSaveTimer = setTimeout(async () => {
    try {
      const res = await api.updateThought(targetId, { note: value });
      applySnapshot(res.web);
    } finally {
      setSaving(false);
    }
  }, 350);
});

flipBackBtn.addEventListener("click", () => {
  closeFlippedCard();
});

async function updateCardStatus(nextStatus) {
  const targetId = state.flippedId || state.selectedId;
  if (!targetId) return;
  setSaving(true);
  try {
    const res = await api.updateThought(targetId, { status: nextStatus });
    if (!res.updated || typeof res.updated.status === "undefined") {
      showToast("Old server still running — kill port 8765 & reopen app", { error: true });
      return;
    }
    applySnapshot(res.web);
  } catch (err) {
    showToast(err.message || "Could not update status", { error: true });
  } finally {
    setSaving(false);
  }
}

statusOngoingBtn.addEventListener("click", () => updateCardStatus("ongoing"));
statusFinishedBtn.addEventListener("click", () => updateCardStatus("finished"));

cardDeadlineInput.addEventListener("change", async () => {
  const targetId = state.flippedId || state.selectedId;
  if (!targetId) return;
  const val = cardDeadlineInput.value || null;
  setSaving(true);
  try {
    const res = await api.updateThought(targetId, { deadline: val });
    applySnapshot(res.web);
    if (val) showToast("Deadline set (alerts: 1w, 24h, 12h, 6h)");
  } catch (err) {
    showToast(err.message || "Invalid deadline", { error: true });
  } finally {
    setSaving(false);
  }
});

clearDeadlineBtn.addEventListener("click", async () => {
  const targetId = state.flippedId || state.selectedId;
  if (!targetId) return;
  setSaving(true);
  try {
    const res = await api.updateThought(targetId, { deadline: null });
    applySnapshot(res.web);
    showToast("Deadline cleared");
  } finally {
    setSaving(false);
  }
});

// Direct corner drag-to-resize on the flipped card overlay
cardResizeHandle.addEventListener("pointerdown", (e) => {
  if (!state.flippedId) return;
  const t = getThought(state.flippedId);
  if (!t) return;
  e.preventDefault();
  e.stopPropagation();
  state.resizing = {
    id: t.id,
    startSize: t.size ?? 1.0,
    currentSize: t.size ?? 1.0,
    isFlipped: true,
  };
  cardResizeHandle.setPointerCapture(e.pointerId);
});

cardResizeHandle.addEventListener("pointermove", (e) => {
  if (!state.resizing || !state.resizing.isFlipped) return;
  const t = getThought(state.resizing.id);
  if (!t) return;
  const flip = renderer.getFlipProgress(t.id);
  const next = computeSizeFromCornerPointer(t, e.clientX, e.clientY, flip);
  const baseRadius = 44.0 * Math.pow(0.58, t.depth);
  t.size = next;
  t.radius = baseRadius * next;
  state.resizing.currentSize = next;
  if (state.inspectorOpen) syncSizeControls(next);
});

cardResizeHandle.addEventListener("pointerup", async (e) => {
  if (!state.resizing || !state.resizing.isFlipped) return;
  const r = state.resizing;
  state.resizing = null;
  if (cardResizeHandle.hasPointerCapture(e.pointerId)) {
    cardResizeHandle.releasePointerCapture(e.pointerId);
  }
  if (Math.abs(r.currentSize - r.startSize) >= 0.02) {
    await commitNodeSize(r.id, r.currentSize);
  }
});

openStudioBtn.addEventListener("click", async () => {
  if (!state.selectedId) return;
  if (state.inspectorOpen) {
    state.inspectorOpen = false;
    inspector.classList.add("hidden");
    openStudioBtn.classList.remove("active");
  } else {
    await selectThought(state.selectedId, { openInspector: true });
    focusThought(getThought(state.selectedId));
  }
});

inspSize.addEventListener("input", () => {
  const t = getThought(state.selectedId);
  if (!t) return;
  const next = Number(inspSize.value);
  const baseRadius = 44.0 * Math.pow(0.58, t.depth);
  t.size = next;
  t.radius = baseRadius * next;
  syncSizeControls(next);
});

inspSize.addEventListener("change", () => {
  if (!state.selectedId) return;
  commitNodeSize(state.selectedId, Number(inspSize.value));
});

for (const btn of sizePresetBtns) {
  btn.addEventListener("click", () => {
    if (!state.selectedId) return;
    const next = Number(btn.dataset.size);
    syncSizeControls(next);
    commitNodeSize(state.selectedId, next);
  });
}

document.getElementById("btn-close-inspector").addEventListener("click", () => {
  state.inspectorOpen = false;
  inspector.classList.add("hidden");
  openStudioBtn.classList.remove("active");
});
document.getElementById("btn-sprout").addEventListener("click", sproutFromSelected);
document.getElementById("btn-reparent").addEventListener("click", () => {
  enterReparentMode(state.selectedId);
});
document.getElementById("btn-link").addEventListener("click", () => {
  enterLinkMode(state.selectedId);
});
makeRootBtn.addEventListener("click", () => {
  if (state.selectedId) reparentThought(state.selectedId, null);
});
document.getElementById("btn-focus").addEventListener("click", () => {
  focusThought(getThought(state.selectedId));
});
document.getElementById("btn-delete").addEventListener("click", async () => {
  if (!state.selectedId) return;
  const id = state.selectedId;
  setSaving(true);
  try {
    const res = await api.deleteThought(id);
    selectThought(null);
    applySnapshot(res.web);
  } finally {
    setSaving(false);
  }
});
document.getElementById("btn-cancel-mode").addEventListener("click", exitModes);
modeRootBtn.addEventListener("click", async () => {
  if (state.reparentSourceId) {
    const id = state.reparentSourceId;
    exitModes();
    await reparentThought(id, null);
  }
});
function setHudCollapsed(collapsed) {
  hudBar.classList.toggle("collapsed", collapsed);
  brandChevron.textContent = collapsed ? "▸" : "◂";
  if (collapsed && !menuPanel.classList.contains("hidden")) {
    toggleMenu(false);
  }
  try {
    localStorage.setItem("thoughtWebHudCollapsed", collapsed ? "1" : "0");
  } catch {
    // Ignore storage restrictions
  }
}

brandToggleBtn.addEventListener("click", () => {
  setHudCollapsed(!hudBar.classList.contains("collapsed"));
});

if (localStorage.getItem("thoughtWebHudCollapsed") === "1") {
  setHudCollapsed(true);
}

undoBtn.addEventListener("click", performUndo);
redoBtn.addEventListener("click", performRedo);
menuBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  toggleMenu();
});
resetEmptyBtn.addEventListener("click", () =>
  handleResetClick("empty", resetEmptyBtn, "Click again to clear all")
);
resetSeedBtn.addEventListener("click", () =>
  handleResetClick("seed", resetSeedBtn, "Click again to restore")
);
saveAiBtn.addEventListener("click", async () => {
  try {
    await api.updateAiSettings({
      ollamaModel: aiOllamaModelInput.value.trim(),
      ollamaUrl: aiOllamaUrlInput.value.trim(),
    });
    showToast("AI settings saved");
  } catch (err) {
    showToast(err.message || "Could not save AI settings", { error: true });
  }
});
aiExpandBtn.addEventListener("click", runAiExpand);
draftNoteBtn.addEventListener("click", runDraftNote);
draftNotePromptInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    runDraftNote();
  }
});
aiHintInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    runAiExpand();
  }
});
aiAddAllBtn.addEventListener("click", async () => {
  const cur = state.aiLastResult;
  if (!cur) return;
  for (let i = 0; i < cur.suggestions.length; i++) {
    if (!cur.addedIndices.has(i)) {
      await addSuggestion(i);
    }
  }
});
document.getElementById("btn-fit").addEventListener("click", () => {
  viewport.fitThoughts(state.thoughts);
});

// --- Search Modal (Cmd+K) ---

function openSearch() {
  searchModal.classList.remove("hidden");
  searchInput.value = "";
  updateSearchResults("");
  searchInput.focus();
}

function closeSearch() {
  searchModal.classList.add("hidden");
}

function updateSearchResults(query) {
  const q = query.trim().toLowerCase();
  searchMatches = state.thoughts.filter(
    (t) => !q || t.title.toLowerCase().includes(q) || (t.note || "").toLowerCase().includes(q)
  );
  searchActiveIndex = 0;
  renderSearchResults();
}

function renderSearchResults() {
  searchResultsEl.innerHTML = "";
  if (!searchMatches.length) {
    const empty = document.createElement("div");
    empty.className = "search-empty";
    empty.textContent = "No matching thoughts";
    searchResultsEl.appendChild(empty);
    return;
  }
  searchMatches.slice(0, 30).forEach((t, idx) => {
    const btn = document.createElement("button");
    btn.className = "search-item" + (idx === searchActiveIndex ? " active" : "");
    btn.innerHTML = `
      <span class="search-item-main">
        <span class="search-dot" style="background:${t.effectiveColor}"></span>
        <span class="search-title"></span>
      </span>
      <span class="search-depth">${t.depth === 0 ? "Root" : `Depth ${t.depth}`}</span>
    `;
    btn.querySelector(".search-title").textContent = t.title;
    btn.addEventListener("click", () => jumpToSearchMatch(t));
    searchResultsEl.appendChild(btn);
  });
}

function jumpToSearchMatch(thought) {
  closeSearch();
  selectThought(thought.id);
  focusThought(thought);
}

document.getElementById("btn-search").addEventListener("click", openSearch);
searchModal.addEventListener("click", (e) => {
  if (e.target === searchModal) closeSearch();
});
searchInput.addEventListener("input", () => updateSearchResults(searchInput.value));
searchInput.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    closeSearch();
  } else if (e.key === "ArrowDown") {
    e.preventDefault();
    searchActiveIndex = Math.min(searchMatches.length - 1, searchActiveIndex + 1);
    renderSearchResults();
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    searchActiveIndex = Math.max(0, searchActiveIndex - 1);
    renderSearchResults();
  } else if (e.key === "Enter" && searchMatches[searchActiveIndex]) {
    e.preventDefault();
    jumpToSearchMatch(searchMatches[searchActiveIndex]);
  }
});

// --- Global Keyboard Shortcuts ---

window.addEventListener("keydown", (e) => {
  // Cmd+K or Ctrl+K works anywhere
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    if (searchModal.classList.contains("hidden")) openSearch();
    else closeSearch();
    return;
  }

  // Ignore canvas shortcuts while typing in an input/textarea
  const tag = document.activeElement?.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA") return;

  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
    e.preventDefault();
    if (e.shiftKey) performRedo();
    else performUndo();
    return;
  }

  if (!isMac && e.ctrlKey && e.key.toLowerCase() === "y") {
    e.preventDefault();
    performRedo();
    return;
  }

  if (e.key === "Escape") {
    if (!menuPanel.classList.contains("hidden")) toggleMenu(false);
    else if (state.linkSourceId || state.reparentSourceId) exitModes();
    else if (state.inspectorOpen) {
      state.inspectorOpen = false;
      inspector.classList.add("hidden");
      openStudioBtn.classList.remove("active");
    } else if (state.flippedId) {
      closeFlippedCard();
    } else selectThought(null);
  } else if (e.key.toLowerCase() === "i" && state.selectedId) {
    e.preventDefault();
    if (state.inspectorOpen) {
      state.inspectorOpen = false;
      inspector.classList.add("hidden");
      openStudioBtn.classList.remove("active");
    } else {
      selectThought(state.selectedId, { openInspector: true });
    }
  } else if (e.key === "Tab" && state.selectedId) {
    e.preventDefault();
    sproutFromSelected();
  } else if (e.key.toLowerCase() === "r" && state.selectedId) {
    e.preventDefault();
    if (state.reparentSourceId) exitModes();
    else enterReparentMode(state.selectedId);
  } else if (e.key.toLowerCase() === "l" && state.selectedId) {
    e.preventDefault();
    if (state.linkSourceId) exitModes();
    else enterLinkMode(state.selectedId);
  } else if (e.key.toLowerCase() === "f") {
    e.preventDefault();
    viewport.fitThoughts(state.thoughts);
  } else if (e.key === "[" && state.selectedId) {
    e.preventDefault();
    const t = getThought(state.selectedId);
    if (t) commitNodeSize(t.id, (t.size ?? 1.0) - 0.15);
  } else if (e.key === "]" && state.selectedId) {
    e.preventDefault();
    const t = getThought(state.selectedId);
    if (t) commitNodeSize(t.id, (t.size ?? 1.0) + 0.15);
  } else if (e.key === "Enter" && state.selectedId) {
    e.preventDefault();
    const t = getThought(state.selectedId);
    if (t) openInlineEditor(t);
  } else if ((e.key === "Backspace" || e.key === "Delete") && state.selectedId) {
    e.preventDefault();
    document.getElementById("btn-delete").click();
  }
});

// --- Render Loop & Init ---

window.addEventListener("resize", () => {
  viewport.resize(window.innerWidth, window.innerHeight);
});

function tick(now) {
  viewport.stepAnimation(now);
  renderer.render(state, viewport);
  positionCardEditor();
  zoomReadout.textContent = `${Math.round(viewport.zoom * 100)}%`;
  requestAnimationFrame(tick);
}

async function init() {
  localizeShortcutHints();
  viewport.resize(window.innerWidth, window.innerHeight);
  const snapshot = await api.getWeb();
  applySnapshot(snapshot);
  viewport.fitThoughts(state.thoughts);
  loadAiSettings();
  requestAnimationFrame(tick);
}

init();
