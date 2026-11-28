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

let research = SAMPLE_RESEARCH;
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
  const source = paper.url || "https://arxiv.org/abs/" + paper.arxiv;
  try {
    const url = new URL(source);
    if (url.protocol === "https:" || url.protocol === "http:") link.href = url.href;
  } catch { /* Leave malformed metadata without a link. */ }
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}

function showView(name) {
  for (const view of ["map", "discover", "ideas"]) byId(view + "-view").hidden = name !== view;
  for (const button of document.querySelectorAll("[data-view]")) {
    if (button.dataset.view === name) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
  if (name === "map") drawTerrain();
}

function visiblePapers() {
  return selectedArea === "all" ? research.papers : research.papers.filter((paper) => paper.area === selectedArea);
}

function loadResearch(dataset, focusId) {
  const reviews = readReviews();
  const curatedById = new Map();
  const papers = dataset.papers.map((paper) => {
    const known = PAPERS.find((item) => (paper.arxiv && paper.arxiv === item.arxiv)
      || normalize(paper.title) === normalize(item.title));
    if (known) curatedById.set(known.id, paper.id);
    const tagged = paper.tags || Object.keys(CONCEPTS).filter((tag) => CONCEPTS[tag].pattern.test(paper.title + " " + paper.summary));
    const enriched = known && !paper.position && paper.assessment?.state !== "本地复核" ? {
      ...paper, name: known.name, altitude: known.altitude, basis: known.basis, limitation: known.limitation,
      assessment: { state: "示范标注", scope: "高效 Transformer 示例语料，2017–2024 年" },
    } : paper;
    const review = reviews[paper.id];
    const valid = Number.isInteger(review?.altitude) && review.altitude in ALTITUDES
      && review.scope && review.basis && review.evidence;
    return { ...(valid ? reviewedPaper(enriched, review) : enriched), tags: tagged, signature: paper.signature || [] };
  });
  const edges = new Map(dataset.edges.map((edge) => [edge.from + "/" + edge.to, edge]));
  if (dataset.source !== "人工标注样本" && dataset.source !== "本地标注样本") {
    for (const edge of sampleEdges) {
      const from = curatedById.get(edge.from);
      const to = curatedById.get(edge.to);
      if (from && to && edge.kind === "method") edges.set(from + "/" + to, { ...edge, from, to });
    }
  }
  const useExistingPositions = dataset.mode === "sample" && papers.every((paper) => paper.assessment?.state !== "本地复核");
  research = {
    ...dataset, edges: [...edges.values()],
    papers: useExistingPositions ? papers : placeResearchPapers(dataset.areas, papers),
  };
  paperById.clear();
  areaById.clear();
  research.papers.forEach((paper) => paperById.set(paper.id, paper));
  research.areas.forEach((area) => areaById.set(area.id, area));
  selectedArea = "all";
  selectedPaper = paperById.get(focusId) || research.papers.find((paper) => paper.isSeed) || paperById.get("flash") || research.papers[0];
  byId("terrain-title").textContent = research.title;
  byId("axis-areas").style.gridTemplateColumns = "repeat(" + research.areas.length + ", minmax(0, 1fr))";
  const status = [research.source, research.retrieved && "检索日期 " + research.retrieved,
    "纳入 " + research.papers.length + " 篇", ...(research.warnings || [])].filter(Boolean).join(" · ");
  byId("map-scope").textContent = status + " · 海拔以当前证据与比较范围为准。";
  byId("idea-coverage").textContent = "当前地图覆盖 " + research.papers.length + " 篇论文，使用术语及文本匹配。";
  byId("idea-output").replaceChildren(element("p", "输入一个想法后，这里会列出相关论文和匹配依据。", "empty-state"));
  queryInput.value = "";
  searchResults.hidden = true;
  if (sandpit) sandpit.setAreas(research.areas.length);
  initAreas();
  renderPaperViews();
  updateSelection();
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
  byId("area-filters").replaceChildren();
  const areas = [{ id: "all", label: "全部方向" }, ...research.areas];
  for (const area of areas) {
    const count = research.papers.filter((paper) => area.id === "all" || paper.area === area.id).length;
    const filter = action("", "area-filter", () => selectArea(area.id));
    filter.dataset.area = area.id;
    if (area.color) filter.style.setProperty("--area-color", area.color);
    filter.append(element("i", "", "filter-dot"), element("span", area.label), element("span", String(count), "area-count"));
    byId("area-filters").append(filter);
  }
  byId("axis-areas").replaceChildren(...research.areas.map((area) => {
    const label = element("span", area.label);
    label.style.setProperty("--area-color", area.color);
    return label;
  }));
}

function renderPaperViews() {
  const papers = visiblePapers();
  byId("terrain-count").textContent = papers.length + " 篇论文";
  const points = [];
  const rows = [];

  for (const paper of papers) {
    const area = areaById.get(paper.area);
    const point = action("", "map-point", () => selectPaper(paper));
    const [x, y] = paper.position;
    point.style.left = x * 100 + "%";
    point.style.top = y * 100 + "%";
    point.style.setProperty("--area-color", area.color);
    point.classList.toggle("align-left", x > 0.5);
    point.classList.toggle("pending", !isAssessed(paper));
    point.classList.toggle("seed", Boolean(paper.isSeed));
    point.dataset.paperId = paper.id;
    point.setAttribute("aria-label", paper.name + "，" + area.label + "，" + assessLabel(paper));
    point.append(element("span", "", "point-core"), element("span", paperCaption(paper, 24), "point-label"));
    points.push(point);

    const row = element("li");
    const openPaper = action("", "", () => selectPaper(paper));
    openPaper.dataset.paperId = paper.id;
    openPaper.append(
      element("strong", paper.name),
      element("span", area.label + " · " + assessLabel(paper) + " · " + paper.year),
    );
    row.append(openPaper);
    rows.push(row);
  }
  byId("paper-points").replaceChildren(...points);
  byId("list-view").replaceChildren(...rows);
}

function detailSection(title, content, { hint = "", expanded = false } = {}) {
  const section = element("details", "", "detail-section");
  const heading = element("summary", title);
  if (hint) heading.append(element("span", hint, "detail-hint"));
  const body = element("div", "", "detail-content");
  body.append(...content);
  section.open = expanded;
  section.append(heading, body);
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
  for (const edge of research.edges.filter((edge) => edge.from === paper.id || edge.to === paper.id)) {
    const outgoing = edge.from === paper.id;
    const other = paperById.get(outgoing ? edge.to : edge.from);
    const direction = ["related", "comparison"].includes(edge.kind) ? RELATION_NAMES[edge.kind]
      : edge.kind === "method" ? (edge.verified === false ? "承接候选" : outgoing ? "前作" : "后续")
      : outgoing ? "引用" : "被这篇论文引用";
    const group = element("div");
    group.append(relationship(direction, other, edge.text));
    if (edge.url) {
      const link = sourceFor({ url: edge.url }, "查看关系依据");
      link.classList.add("edge-evidence");
      group.append(link);
    }
    relations.push(group);
  }

  const assessment = paper.assessment;
  const evidence = [
    element("p", assessment?.state || "示范标注", "status"),
    element("p", paper.basis),
  ];
  if (assessment?.scope) evidence.push(element("p", "比较范围 · " + assessment.scope));
  if (assessment?.evidence) evidence.push(element("p", "证据 · " + assessment.evidence, "evidence-text"));
  evidence.push(reviewBox(paper, (review, persisted) => {
    const next = research.papers.map((item) => item.id === paper.id ? reviewedPaper(item, review) : item);
    loadResearch({ ...research, papers: next }, paper.id);
    const message = element("p", persisted ? "本地复核已保存。" : "本次浏览已应用复核。", "status");
    message.setAttribute("role", "status");
    detail.append(message);
  }));

  detail.replaceChildren(
    element("p", area.label + " · " + assessLabel(paper), "detail-label"),
    element("h3", paper.name, "detail-name"),
    ...(paper.name === paper.title ? [] : [element("p", paper.title, "detail-title")]),
    element("p", [paper.author, paper.year, paper.isSeed && "导入论文"].filter(Boolean).join(" · "), "detail-meta"),
    ...(paper.reasons?.length ? [element("p", paper.reasons.join(" · "), "detail-meta")] : []),
    element("p", paper.summary, "detail-summary"),
    detailSection("海拔依据", evidence, { expanded: true }),
    detailSection("遗留问题", [element("p", paper.limitation.text)], { hint: paper.limitation.status }),
    detailSection("研究关系", relations.length ? relations : [element("p", "当前图谱中还没有可展示的关系。")], {
      hint: relations.length + " 条",
    }),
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
  const peaks = research.areas.map((area, index, areas) => ({
    center: [(index + 0.5) / areas.length, 0.34], spread: [0.60 / areas.length, 0.58],
    phase: index * 1.3 + 1, color: area.color + "34",
  }));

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
  context.strokeStyle = "#8ea3b644";
  context.lineWidth = 1;
  context.setLineDash([4, 5]);
  for (let index = 1; index < research.areas.length; index += 1) {
    const division = index / research.areas.length;
    context.beginPath();
    context.moveTo(width * division, 0);
    context.lineTo(width * division, height);
    context.stroke();
  }
  for (const division of [1 / 3, 2 / 3]) {
    context.beginPath();
    context.moveTo(0, height * division);
    context.lineTo(width, height * division);
    context.stroke();
  }
  context.setLineDash([]);
}

function visibleRelations() {
  const visible = new Set(visiblePapers().map((paper) => paper.id));
  const rank = (edge) => edge.kind === "method" && edge.verified !== false ? 0 : edge.kind === "citation" ? 1 : 2;
  return research.edges.filter((edge) => visible.has(edge.from) && visible.has(edge.to)
    && (edge.from === selectedPaper.id || edge.to === selectedPaper.id))
    .sort((left, right) => rank(left) - rank(right))
    .slice(0, 3)
    .map((edge) => [paperById.get(edge.to), paperById.get(edge.from), edge.verified === false ? "candidate" : edge.kind]);
}

function drawRelations(width, height) {
  context.lineWidth = 1.25;
  for (const [prior, paper, kind] of visibleRelations()) {
    context.strokeStyle = kind === "method" ? "#c2d7f4b5" : "#b4a68cb0";
    context.setLineDash(kind === "method" ? [4, 4] : [2, 6]);
    const [x1, y1] = [prior.position[0] * width, prior.position[1] * height];
    const [x2, y2] = [paper.position[0] * width, paper.position[1] * height];
    context.beginPath();
    context.moveTo(x1, y1);
    context.quadraticCurveTo((x1 + x2) / 2 - 13, (y1 + y2) / 2, x2, y2);
    context.stroke();
  }
  context.setLineDash([]);
}

function drawSandboxOverlay(width, height) {
  for (const point of byId("paper-points").children) {
    const paper = paperById.get(point.dataset.paperId);
    const { x, y, depth } = sandpit.project(sandpit.location(...paper.position, 0.17));
    point.hidden = x < 8 || x > width - 8 || y < 8 || y > height - 8;
    point.classList.toggle("align-left", x > width / 2);
    point.style.left = x + "px";
    point.style.top = y + "px";
    point.style.setProperty("--depth-index", paper === selectedPaper ? "140" : String(Math.round(120 - depth * 4)));
  }

  context.lineWidth = 1.25;
  for (const [prior, paper, kind] of visibleRelations()) {
    context.strokeStyle = kind === "method" ? "#c2d7f4b5" : "#b4a68cb0";
    context.setLineDash(kind === "method" ? [3, 5] : [1.5, 6]);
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
    sandpit.draw(width, height, research.areas.findIndex((area) => area.id === selectedArea));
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
  byId("terrain-legend").hidden = layout !== "plot";
  for (const button of document.querySelectorAll("[data-layout]")) {
    button.setAttribute("aria-pressed", String(button.dataset.layout === layout));
  }
  if (layout === "plot") drawTerrain();
}

const normalize = (text) => text.normalize("NFKC").trim().toLowerCase().replace(/[\s_-]+/g, "");

function searchPapers(value) {
  const query = normalize(value);
  if (!query) return [];
  return research.papers.map((paper) => {
    const name = normalize(paper.name);
    const title = normalize(paper.title);
    const exact = [name, title, paper.arxiv, normalize(paper.doi || "")].includes(query)
      || (paper.arxiv && query.includes(paper.arxiv));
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

  const generic = text.toLowerCase().match(/[a-z]{4,}|[\p{Script=Han}]{2,}/gu) || [];
  return research.papers.map((paper) => {
    const overlap = paper.tags.filter((key) => requested.includes(key));
    const contextOverlap = paper.tags.filter((key) => contextTags.includes(key));
    const direct = overlap.length > 0 && paper.signature.length > 0 && paper.signature.every((key) => allTags.has(key));
    const metadata = (paper.title + " " + paper.summary).toLowerCase();
    const terms = research.mode === "sample" ? [] : [...new Set(generic.filter((word) => metadata.includes(word)))].slice(0, 4);
    const related = overlap.some((key) => !broad.has(key)) || overlap.length >= 2 || terms.length >= 2;
    return { paper, overlap, contextOverlap, direct, related, terms };
  }).filter((result) => result.direct || result.related).sort((left, right) =>
    Number(right.direct) - Number(left.direct)
    || (right.overlap.length + right.terms.length) - (left.overlap.length + left.terms.length)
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
  for (const { paper, overlap, contextOverlap, direct, terms } of results) {
    const card = element("li", "", "match-card");
    const heading = element("h3");
    heading.append(action(paper.name, "", () => {
      showView("map");
      selectPaper(paper, true);
    }));
    const topics = [...overlap.map((key) => CONCEPTS[key].label), ...terms].join("、");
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

sandpit = createTerrainSandbox(plot, terrainMesh, drawTerrain);
updateSandboxMode();
plot.addEventListener("terrainunavailable", () => {
  sandpit = null;
  updateSandboxMode();
  renderPaperViews();
  updateSelection();
});
loadResearch(SAMPLE_RESEARCH);
initializeDiscovery();
new ResizeObserver(drawTerrain).observe(plot);
