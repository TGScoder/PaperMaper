const byId = (id) => document.getElementById(id);
const paperById = new Map(PAPERS.map((paper) => [paper.id, paper]));
const areaById = new Map(AREAS.map((area) => [area.id, area]));
const plot = byId("plot");
const canvas = byId("contours");
const terrainMesh = byId("terrain-mesh");
const context = canvas.getContext("2d");
const queryInput = byId("paper-query");
const searchResults = byId("paper-results");
const ideaInput = byId("idea-query");
const ideaCondition = byId("idea-condition");
const detail = byId("paper-detail");

let selectedPaper = paperById.get("flash");
let selectedArea = "all";
let sandpit = null;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function action(text, className, onClick) {
  const button = element("button", text, className);
  button.type = "button";
  button.addEventListener("click", onClick);
  return button;
}

function sourceFor(paper, label) {
  const link = element("a", label, "source-link");
  link.href = "https://arxiv.org/abs/" + paper.arxiv;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}

function showView(name) {
  byId("map-view").hidden = name !== "map";
  byId("ideas-view").hidden = name !== "ideas";
  for (const button of document.querySelectorAll("[data-view]")) {
    if (button.dataset.view === name) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
  if (name === "map") drawTerrain();
}

function visiblePapers() {
  return selectedArea === "all" ? PAPERS : PAPERS.filter((paper) => paper.area === selectedArea);
}

function selectPaper(paper, revealDetails = false) {
  if (selectedArea !== "all" && paper.area !== selectedArea) {
    selectedArea = "all";
    renderPaperViews();
  }
  selectedPaper = paper;
  updateSelection();
  if (revealDetails || window.matchMedia("(max-width: 1000px)").matches) {
    byId("paper-inspector").focus({ preventScroll: true });
    byId("paper-inspector").scrollIntoView({ block: "nearest" });
  }
}

function selectArea(area) {
  selectedArea = area;
  const papers = visiblePapers();
  if (!papers.includes(selectedPaper)) selectedPaper = papers[0];
  renderPaperViews();
  updateSelection();
}

function initAreas() {
  const areas = [{ id: "all", label: "全部方向" }, ...AREAS];
  for (const area of areas) {
    const count = PAPERS.filter((paper) => area.id === "all" || paper.area === area.id).length;
    const filter = action("", "area-filter", () => selectArea(area.id));
    filter.dataset.area = area.id;
    if (area.color) filter.style.setProperty("--area-color", area.color);
    filter.append(element("i", "", "filter-dot"), element("span", area.label), element("span", String(count), "area-count"));
    byId("area-filters").append(filter);
  }
  byId("axis-areas").replaceChildren(...AREAS.map((area) => {
    const label = element("span", area.label);
    label.style.setProperty("--area-color", area.color);
    return label;
  }));
}

function renderPaperViews() {
  const papers = visiblePapers();
  byId("terrain-count").textContent = papers.length + " 篇论文 · 示范语料";
  const points = [];
  const rows = [];

  for (const paper of papers) {
    const area = areaById.get(paper.area);
    const point = action("", "map-point", () => selectPaper(paper));
    const [x, y] = paper.position;
    point.style.left = x * 100 + "%";
    point.style.top = y * 100 + "%";
    point.style.setProperty("--area-color", area.color);
    point.classList.toggle("align-left", !sandpit && x > 0.70);
    point.dataset.paperId = paper.id;
    point.title = paper.name;
    point.setAttribute("aria-label", paper.name + "，" + area.label + "，" + ALTITUDES[paper.altitude]);
    point.append(element("span", "", "point-core"), element("span", paper.name, "point-label"));
    points.push(point);

    const row = element("li");
    const openPaper = action("", "", () => selectPaper(paper));
    openPaper.dataset.paperId = paper.id;
    openPaper.append(
      element("strong", paper.name),
      element("span", area.label + " · " + ALTITUDES[paper.altitude] + " · " + paper.year),
    );
    row.append(openPaper);
    rows.push(row);
  }
  byId("paper-points").replaceChildren(...points);
  byId("list-view").replaceChildren(...rows);
}

function detailSection(title, ...content) {
  const section = element("section", "", "detail-section");
  section.append(element("h4", title), ...content);
  return section;
}

function relationship(label, paper, explanation) {
  const button = action(label + " · " + paper.name, "relation", () => selectPaper(paper, true));
  button.append(element("span", explanation));
  return button;
}

function renderDetail() {
  const paper = selectedPaper;
  const relations = [];
  const area = areaById.get(paper.area);
  if (paper.prior) {
    relations.push(relationship("前作", paperById.get(paper.prior.id), paper.prior.text));
  }
  for (const next of PAPERS.filter((item) => item.prior?.id === paper.id)) {
    relations.push(relationship("后续", next, next.prior.text));
  }
  if (!relations.length && paper.area === "cache") {
    const other = paperById.get(paper.id === "paged" ? "kivi" : "paged");
    relations.push(relationship("同题相关", other, "同样降低 KV 缓存开销，采用另一种方法。"));
  }

  detail.replaceChildren(
    element("p", area.label + " · " + ALTITUDES[paper.altitude], "detail-label"),
    element("h3", paper.name, "detail-name"),
    element("p", paper.title, "detail-title"),
    element("p", paper.author + " · " + paper.year, "detail-meta"),
    element("p", paper.summary, "detail-summary"),
    detailSection("海拔依据", element("p", paper.basis)),
    detailSection("遗留问题", element("p", paper.limitation.status, "status"), element("p", paper.limitation.text)),
    detailSection("研究脉络", ...relations),
    sourceFor(paper, "阅读论文摘要与原文"),
  );
}

function updateSelection() {
  for (const button of document.querySelectorAll("[data-paper-id]")) {
    button.setAttribute("aria-pressed", String(button.dataset.paperId === selectedPaper.id));
  }
  for (const button of document.querySelectorAll("[data-area]")) {
    button.setAttribute("aria-pressed", String(button.dataset.area === selectedArea));
  }
  renderDetail();
  drawTerrain();
}

function drawContours(width, height) {
  const peaks = [
    { center: [0.13, 0.35], spread: [0.23, 0.58], phase: 1, color: "#688f631f" },
    { center: [0.52, 0.32], spread: [0.23, 0.60], phase: 2.6, color: "#28736030" },
    { center: [0.87, 0.34], spread: [0.21, 0.56], phase: 3.8, color: "#4b789334" },
  ];

  for (const peak of peaks) {
    const [cx, cy] = peak.center;
    const [rx, ry] = peak.spread;
    context.strokeStyle = peak.color;
    context.lineWidth = 1;
    for (let ring = 13; ring >= 2; ring -= 1) {
      const radius = ring / 13;
      context.beginPath();
      for (let step = 0; step <= 72; step += 1) {
        const angle = step / 72 * Math.PI * 2;
        const distortion = 1 + 0.16 * Math.sin(3 * angle + peak.phase + radius) + 0.10 * Math.cos(5 * angle - peak.phase);
        const vertical = Math.sin(angle);
        const horizontal = Math.cos(angle) + vertical * 0.25;
        const x = (cx + horizontal * rx * radius * distortion) * width;
        const y = (cy + vertical * ry * radius * distortion) * height;
        if (step === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      }
      context.closePath();
      if (ring === 13 || ring === 8 || ring === 4) {
        context.fillStyle = peak.color.slice(0, 7) + "0b";
        context.fill();
      }
      context.stroke();
    }
  }
}

function drawGuides(width, height) {
  context.strokeStyle = "#5075624d";
  context.lineWidth = 1;
  context.setLineDash([4, 5]);
  for (const division of [1 / 3, 2 / 3]) {
    context.beginPath();
    context.moveTo(width * division, 0);
    context.lineTo(width * division, height);
    context.moveTo(0, height * division);
    context.lineTo(width, height * division);
    context.stroke();
  }
  context.setLineDash([]);
}

function visibleRelations() {
  const papers = visiblePapers();
  return papers.flatMap((paper) => {
    const prior = papers.find((candidate) => candidate.id === paper.prior?.id);
    return prior && (paper === selectedPaper || prior === selectedPaper) ? [[prior, paper]] : [];
  });
}

function drawRelations(width, height) {
  context.lineWidth = 1.8;
  context.strokeStyle = "#1d5e4fc4";
  context.setLineDash([4, 4]);
  for (const [prior, paper] of visibleRelations()) {
    const [x1, y1] = [prior.position[0] * width, prior.position[1] * height];
    const [x2, y2] = [paper.position[0] * width, paper.position[1] * height];
    context.beginPath();
    context.moveTo(x1, y1);
    context.quadraticCurveTo((x1 + x2) / 2 - 13, (y1 + y2) / 2, x2, y2);
    context.stroke();
  }
  context.setLineDash([]);
}

function overlaps(left, right) {
  return left.x < right.x + right.w && left.x + left.w > right.x
    && left.y < right.y + right.h && left.y + left.h > right.y;
}

function positionSandboxLabels(items, width, height) {
  const ordered = items.filter(({ visible }) => visible).sort((left, right) =>
    Number(right.paper === selectedPaper) - Number(left.paper === selectedPaper) || left.depth - right.depth,
  );
  const occupied = [
    { x: width - 141, y: 8, w: 136, h: 41 },
    { x: 4, y: height - 48, w: 146, h: 42 },
    { x: width - 88, y: height - 49, w: 85, h: 46 },
  ];

  for (const item of ordered) {
    const { x, y, w, h, label, point } = item;
    const gap = 12;
    const candidates = [
      { x: x + gap, y: y - h / 2, w, h },
      { x: x - gap - w, y: y - h / 2, w, h },
      { x: x - w / 2, y: y - gap - h, w, h },
      { x: x - w / 2, y: y + gap, w, h },
    ];
    const room = candidates.find((box) => (
      box.x >= 5 && box.y >= 5 && box.x + box.w <= width - 5 && box.y + box.h <= height - 5
      && !occupied.some((obstacle) => overlaps(box, obstacle))
      && !ordered.some((other) => other !== item && overlaps(box, { x: other.x - 9, y: other.y - 9, w: 18, h: 18 }))
    ));
    const preferred = room || candidates[x > width / 2 ? 1 : 0];
    label.style.left = preferred.x - x + 14 + "px";
    label.style.top = preferred.y - y + 14 + "px";
    point.classList.toggle("compact-label", !room && item.paper !== selectedPaper);
    if (room) occupied.push({ x: room.x - 2, y: room.y - 2, w: room.w + 4, h: room.h + 4 });
  }
}

function drawSandboxOverlay(width, height) {
  const items = Array.from(byId("paper-points").children, (point) => {
    const paper = paperById.get(point.dataset.paperId);
    const { x, y, depth } = sandpit.project(sandpit.location(...paper.position, 0.17));
    const label = point.lastElementChild;
    const visible = x >= 8 && x <= width - 8 && y >= 8 && y <= height - 8;
    return { point, paper, label, x, y, depth, visible, w: label.offsetWidth || paper.name.length * 8 + 14, h: label.offsetHeight || 23 };
  });
  for (const { point, paper, x, y, depth, visible } of items) {
    point.hidden = !visible;
    point.style.left = x + "px";
    point.style.top = y + "px";
    point.style.setProperty("--depth-index", paper === selectedPaper ? "140" : String(Math.round(120 - depth * 4)));
  }
  positionSandboxLabels(items, width, height);

  context.strokeStyle = "#f0fbc8bc";
  context.lineWidth = 1.5;
  context.setLineDash([3, 5]);
  for (const [prior, paper] of visibleRelations()) {
    const [fromU, fromV] = prior.position;
    const [toU, toV] = paper.position;
    context.beginPath();
    for (let step = 0; step <= 20; step += 1) {
      const progress = step / 20;
      const u = fromU + (toU - fromU) * progress;
      const v = fromV + (toV - fromV) * progress;
      const lift = 0.17 + Math.sin(progress * Math.PI) * 0.15;
      const { x, y } = sandpit.project(sandpit.location(u, v, lift));
      if (step === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    }
    context.stroke();
  }
  context.setLineDash([]);
}

function drawTerrain() {
  const width = plot.clientWidth;
  const height = plot.clientHeight;
  if (!width || !height || !context) return;
  const scale = Math.min(window.devicePixelRatio || 1, 2);
  const pixelWidth = Math.round(width * scale);
  const pixelHeight = Math.round(height * scale);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  context.setTransform(scale, 0, 0, scale, 0, 0);
  context.clearRect(0, 0, width, height);
  if (sandpit) {
    sandpit.draw(width, height, AREAS.findIndex((area) => area.id === selectedArea));
    drawSandboxOverlay(width, height);
    return;
  }
  drawContours(width, height);
  drawGuides(width, height);
  drawRelations(width, height);
}

function updateSandboxMode() {
  const enabled = Boolean(sandpit);
  plot.closest(".terrain").classList.toggle("is-3d", enabled);
  terrainMesh.hidden = !enabled;
  byId("orbit-ui").hidden = !enabled;
  byId("terrain-fallback").hidden = enabled;
  plot.closest(".plot-scroll").tabIndex = enabled ? -1 : 0;
  plot.tabIndex = enabled ? 0 : -1;
  plot.setAttribute("aria-label", enabled ? "三维论文沙盘。方向键旋转，正负号缩放，Home 键复位。" : "二维论文地形图");
  document.querySelector("[data-layout='plot']").textContent = enabled ? "沙盘" : "地图";
}

function setLayout(layout) {
  byId("plot-view").hidden = layout !== "plot";
  byId("list-view").hidden = layout !== "list";
  for (const button of document.querySelectorAll("[data-layout]")) {
    button.setAttribute("aria-pressed", String(button.dataset.layout === layout));
  }
  if (layout === "plot") drawTerrain();
}

const normalize = (text) => text.normalize("NFKC").trim().toLowerCase().replace(/[\s_-]+/g, "");

function searchPapers(value) {
  const query = normalize(value);
  if (!query) return [];
  return PAPERS.map((paper) => {
    const name = normalize(paper.name);
    const title = normalize(paper.title);
    const exact = [name, title, paper.arxiv].includes(query) || query.includes(paper.arxiv);
    const field = normalize(areaById.get(paper.area).label);
    const matches = name.includes(query) || title.includes(query) || field.includes(query)
      || paper.tags.some((tag) => normalize(CONCEPTS[tag].label).includes(query));
    return { paper, rank: exact ? 2 : Number(matches) };
  }).filter((record) => record.rank).sort((left, right) => right.rank - left.rank).map(({ paper }) => paper);
}

function chooseSearchResult(paper) {
  queryInput.value = paper.name;
  searchResults.hidden = true;
  byId("search-status").textContent = "已定位 " + paper.name;
  selectPaper(paper, true);
}

function renderSearch(matches) {
  if (matches.length) {
    searchResults.replaceChildren(...matches.map((paper) => action(
      paper.name + " · " + paper.year + " · " + areaById.get(paper.area).label,
      "",
      () => chooseSearchResult(paper),
    )));
  } else {
    searchResults.replaceChildren(element("p", "当前样本未找到这篇论文，可尝试其他题名或 DOI。"));
  }
  searchResults.hidden = false;
}

function matchIdeas(text, conditions) {
  const requested = Object.keys(CONCEPTS).filter((key) => CONCEPTS[key].pattern.test(text));
  const contextTags = Object.keys(CONCEPTS).filter((key) => CONCEPTS[key].pattern.test(conditions));
  const allTags = new Set([...requested, ...contextTags]);
  const broad = new Set(["long", "gpu", "serving"]);

  return PAPERS.map((paper) => {
    const overlap = paper.tags.filter((key) => requested.includes(key));
    const contextOverlap = paper.tags.filter((key) => contextTags.includes(key));
    const direct = overlap.length > 0 && paper.signature.every((key) => allTags.has(key));
    const related = overlap.some((key) => !broad.has(key)) || overlap.length >= 2;
    return { paper, overlap, contextOverlap, direct, related };
  }).filter((result) => result.direct || result.related).sort((left, right) =>
    Number(right.direct) - Number(left.direct)
    || right.overlap.length - left.overlap.length
    || right.contextOverlap.length - left.contextOverlap.length,
  );
}

function renderIdeaResults(results, conditions) {
  const output = byId("idea-output");
  if (!results.length) {
    output.replaceChildren(element("p", "当前样本未检出相似工作。", "empty-state"));
    return;
  }
  const cards = element("ul", "", "match-list");
  for (const { paper, overlap, contextOverlap, direct } of results) {
    const card = element("li", "", "match-card");
    const heading = element("h3");
    heading.append(action(paper.name, "", () => {
      showView("map");
      selectPaper(paper, true);
    }));
    const topics = overlap.map((key) => CONCEPTS[key].label).join("、");
    card.append(heading, element("p", direct ? "方法有重合" : "部分重合", "match-state"));
    card.append(element("p", "匹配内容：" + topics), element("p", paper.summary));
    if (conditions) {
      const matchingConditions = contextOverlap.map((key) => CONCEPTS[key].label).join("、");
      const note = matchingConditions ? "条件中的相关术语：" + matchingConditions : "输入的适用条件需要对照原文。";
      card.append(element("p", note));
    }
    card.append(sourceFor(paper, "核对论文来源"));
    cards.append(card);
  }
  output.replaceChildren(element("p", "找到 " + results.length + " 篇候选论文", "match-summary"), cards);
}

for (const button of document.querySelectorAll("[data-view]")) {
  button.addEventListener("click", () => showView(button.dataset.view));
}
for (const button of document.querySelectorAll("[data-layout]")) {
  button.addEventListener("click", () => setLayout(button.dataset.layout));
}

queryInput.addEventListener("input", () => {
  if (queryInput.value.trim()) renderSearch(searchPapers(queryInput.value));
  else searchResults.hidden = true;
});
byId("paper-search").addEventListener("submit", (event) => {
  event.preventDefault();
  if (!queryInput.value.trim()) {
    queryInput.focus();
    return;
  }
  const matches = searchPapers(queryInput.value);
  if (matches.length === 1 || (matches.length && matches[0].name.toLowerCase() === queryInput.value.trim().toLowerCase())) {
    chooseSearchResult(matches[0]);
  } else {
    renderSearch(matches);
  }
});
byId("paper-search").addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    searchResults.hidden = true;
    queryInput.focus();
  }
});
document.addEventListener("click", (event) => {
  if (!byId("paper-search").contains(event.target)) searchResults.hidden = true;
});

byId("idea-example").addEventListener("click", () => {
  ideaInput.value = "在 GPU 上用分块减少访存，同时保持精确注意力。";
  ideaCondition.value = "H100 上的长序列";
  byId("idea-form").requestSubmit();
});
byId("idea-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const input = ideaInput.value.trim();
  const conditions = ideaCondition.value.trim();
  if (!input) {
    ideaInput.focus();
    return;
  }
  renderIdeaResults(matchIdeas(input, conditions), conditions);
});

initAreas();
sandpit = createTerrainSandbox(plot, terrainMesh, drawTerrain);
updateSandboxMode();
plot.addEventListener("terrainunavailable", () => {
  sandpit = null;
  updateSandboxMode();
  renderPaperViews();
  updateSelection();
});
renderPaperViews();
updateSelection();
new ResizeObserver(drawTerrain).observe(plot);
