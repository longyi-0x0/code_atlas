'use strict';

const vscode = acquireVsCodeApi();
const workspace = document.getElementById('workspace');
const views = document.getElementById('views');
const canvas = document.getElementById('canvas');
const message = document.getElementById('message');
const steps = document.getElementById('steps');
const stepList = document.getElementById('step-list');
const legend = document.getElementById('legend');
const fit = document.getElementById('fit');
const zoomIn = document.getElementById('zoom-in');
const zoomOut = document.getElementById('zoom-out');

let model;
let activeView = vscode.getState()?.activeView;
let diagram;
let camera;
let zoomLevel = 1;
let drag;

function svg(tag, attributes, parent, content) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  if (content !== undefined) element.textContent = content;
  parent.append(element);
  return element;
}

function fittedText(parent, attributes, content, width) {
  const text = svg('text', attributes, parent, content);
  if (text.getComputedTextLength() > width) {
    text.setAttribute('textLength', width);
    text.setAttribute('lengthAdjust', 'spacingAndGlyphs');
  }
}

function renderGroup(group) {
  const x = group.x - group.width / 2;
  const y = group.y - group.height / 2;
  const box = svg('g', { class: 'boundary' }, canvas);
  svg('rect', { x, y, width: group.width, height: group.height, rx: 16 }, box);
  const label = [group.name, model.kindNames[group.kind], group.tech].filter(Boolean).join(' · ');
  fittedText(box, { x: x + 12, y: y + 18 }, label, group.width - 24);
  svg('title', {}, box, label);
}

function renderEdge(edge, paths, labels) {
  const points = edge.points.map(({ x, y }) => `${x},${y}`).join(' ');
  const path = svg('polyline', {
    class: edge.async ? 'edge async' : 'edge',
    points,
    'marker-end': edge.async ? 'url(#arrow-async)' : 'url(#arrow)',
  }, paths);
  const label = svg('g', { class: 'edge-label', transform: `translate(${edge.x},${edge.y})` }, labels);
  svg('title', {}, path, `${edge.fromName} → ${edge.toName} · ${edge.label}`);
  svg('rect', {
    x: -edge.width / 2, y: -edge.height / 2, width: edge.width, height: edge.height, rx: 6,
  }, label);
  edge.lines.forEach((line, index) => {
    fittedText(label, { y: index * 16 - edge.height / 2 + 16 }, line, edge.width - 12);
  });
  return { edge, path, label };
}

function renderNode(node) {
  const x = node.x - node.width / 2;
  const y = node.y - node.height / 2;
  const kind = node.external ? '外部系统' : model.kindNames[node.kind];
  const group = svg('g', { class: node.external ? 'node external' : 'node', transform: `translate(${x},${y})` }, canvas);
  svg('rect', { width: node.width, height: node.height, rx: 13 }, group);
  svg('text', { x: 15, y: 22, class: 'node-kind' }, group, kind);
  node.titleLines.forEach((line, index) => {
    fittedText(group, { x: 15, y: 44 + 21 * index, class: 'node-title' }, line, node.width - 30);
  });
  const detailTop = 44 + 21 * node.titleLines.length;
  node.details.forEach((line, index) => {
    fittedText(group, { x: 15, y: detailTop + 17 * index, class: 'node-detail' }, line, node.width - 30);
  });
  svg('title', {}, group, [node.name, kind, node.instance, node.tech, node.description, ...node.methods].filter(Boolean).join('\n'));
}

function renderSteps(edges) {
  stepList.replaceChildren();
  steps.hidden = diagram.type !== 'dynamic' || !edges.length;
  for (const { edge, path, label } of edges) {
    const item = document.createElement('li');
    const button = document.createElement('button');
    const endpoints = document.createElement('span');
    button.type = 'button';
    button.textContent = edge.label;
    button.setAttribute('aria-pressed', 'false');
    endpoints.textContent = `${edge.fromName} → ${edge.toName}`;
    button.append(endpoints);
    button.addEventListener('click', () => {
      const selected = button.getAttribute('aria-pressed') === 'false';
      for (const entry of stepList.querySelectorAll('button')) entry.setAttribute('aria-pressed', 'false');
      for (const entry of edges) {
        entry.path.classList.remove('selected');
        entry.label.classList.remove('selected');
      }
      button.setAttribute('aria-pressed', String(selected));
      path.classList.toggle('selected', selected);
      label.classList.toggle('selected', selected);
    });
    item.append(button);
    stepList.append(item);
  }
}

function changeView(preserveCamera = false) {
  const previous = diagram;
  diagram = model.diagrams.find(({ id }) => id === activeView);
  views.value = activeView;
  vscode.setState({ activeView });
  canvas.replaceChildren();
  stepList.replaceChildren();
  const empty = !diagram.nodes.length;
  message.hidden = !empty;
  message.textContent = empty ? '此视图没有可显示的元素。' : '';
  canvas.toggleAttribute('hidden', empty);
  steps.hidden = true;
  legend.hidden = !diagram.edges.length;
  for (const button of [fit, zoomIn, zoomOut]) button.disabled = empty;
  if (empty) return;

  canvas.setAttribute('aria-label', diagram.label);
  if (!preserveCamera || previous?.id !== diagram.id || !camera) fitDiagram();
  const defs = svg('defs', {}, canvas);
  for (const id of ['arrow', 'arrow-async']) {
    const arrow = svg('marker', {
      id, viewBox: '0 0 10 10', refX: 9, refY: 5,
      markerWidth: 7, markerHeight: 7, orient: 'auto',
    }, defs);
    svg('path', { d: 'M0 0 L10 5 L0 10 Z', class: id }, arrow);
  }
  for (const group of diagram.groups.toReversed()) renderGroup(group);
  const paths = svg('g', {}, canvas);
  const labels = svg('g', {}, canvas);
  const edges = diagram.edges.map((edge) => renderEdge(edge, paths, labels));
  for (const node of diagram.nodes) renderNode(node);
  renderSteps(edges);
}

function applyCamera() {
  canvas.setAttribute('viewBox', `${camera.x} ${camera.y} ${camera.width} ${camera.height}`);
}

function fitDiagram() {
  camera = { x: 0, y: 0, width: diagram.width, height: diagram.height };
  zoomLevel = 1;
  applyCamera();
}

function worldPoint(x, y, matrix = canvas.getScreenCTM()) {
  return new DOMPoint(x, y).matrixTransform(matrix.inverse());
}

function zoom(multiplier, x, y) {
  const next = Math.min(5, Math.max(0.25, zoomLevel * multiplier));
  const ratio = zoomLevel / next;
  const anchor = x === undefined
    ? { x: camera.x + camera.width / 2, y: camera.y + camera.height / 2 }
    : worldPoint(x, y);
  camera.x = anchor.x + (camera.x - anchor.x) * ratio;
  camera.y = anchor.y + (camera.y - anchor.y) * ratio;
  camera.width *= ratio;
  camera.height *= ratio;
  zoomLevel = next;
  applyCamera();
}

views.addEventListener('change', () => {
  activeView = views.value;
  changeView();
});
fit.addEventListener('click', fitDiagram);
zoomIn.addEventListener('click', () => zoom(1.25));
zoomOut.addEventListener('click', () => zoom(0.8));
document.getElementById('source').addEventListener('click', () => vscode.postMessage({ type: 'source' }));

canvas.addEventListener('wheel', (event) => {
  event.preventDefault();
  zoom(event.deltaY < 0 ? 1.12 : 1 / 1.12, event.clientX, event.clientY);
}, { passive: false });
canvas.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || drag) return;
  const matrix = canvas.getScreenCTM();
  drag = {
    id: event.pointerId, matrix, origin: worldPoint(event.clientX, event.clientY, matrix), camera: { ...camera },
  };
  canvas.setPointerCapture(event.pointerId);
  canvas.classList.add('dragging');
});
canvas.addEventListener('pointermove', (event) => {
  if (event.pointerId !== drag?.id) return;
  const point = worldPoint(event.clientX, event.clientY, drag.matrix);
  camera.x = drag.camera.x + drag.origin.x - point.x;
  camera.y = drag.camera.y + drag.origin.y - point.y;
  applyCamera();
});
canvas.addEventListener('lostpointercapture', (event) => {
  if (event.pointerId !== drag?.id) return;
  drag = undefined;
  canvas.classList.remove('dragging');
});

window.addEventListener('message', ({ data }) => {
  if (data.type === 'error') {
    message.hidden = false;
    message.textContent = [data.location, data.message].filter(Boolean).join(' · ');
    canvas.setAttribute('hidden', '');
    steps.hidden = true;
    legend.hidden = true;
    for (const control of [views, fit, zoomIn, zoomOut]) control.disabled = true;
  } else if (data.type === 'diagram') {
    model = data;
    workspace.textContent = model.workspace;
    if (!model.diagrams.some(({ id }) => id === activeView)) activeView = model.initialView;
    views.replaceChildren(...model.diagrams.map((view) => new Option(view.label, view.id)));
    views.disabled = false;
    changeView(true);
  }
});

vscode.postMessage({ type: 'ready' });
