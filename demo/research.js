const RELATION_NAMES = {
  method: "方法承接",
  citation: "引用",
  comparison: "对比候选",
  related: "可能相关",
};

const sampleEdges = PAPERS.filter((paper) => paper.prior).map((paper) => ({
  from: paper.id, to: paper.prior.id, kind: "method", text: paper.prior.text,
  url: "https://arxiv.org/abs/" + paper.arxiv,
}));
sampleEdges.push({ from: "paged", to: "kivi", kind: "related", text: "同样降低 KV 缓存开销，采用不同方法。" });

const SAMPLE_RESEARCH = {
  title: "高效 Transformer",
  source: "人工标注样本",
  mode: "sample",
  areas: AREAS,
  papers: PAPERS,
  edges: sampleEdges,
  warnings: [],
};

function assessLabel(paper) {
  return Number.isInteger(paper.altitude) ? ALTITUDES[paper.altitude] : paper.assessment?.state || "待评估";
}

function paperCaption(paper, length = 29) {
  return paper.name.length > length ? paper.name.slice(0, length).trimEnd() + "…" : paper.name;
}

function isAssessed(paper) {
  return Number.isInteger(paper.altitude);
}

function readReviews() {
  try {
    return JSON.parse(localStorage.getItem("papermaper-reviews") || "{}") || {};
  } catch {
    return {};
  }
}

function saveReview(id, review) {
  try {
    localStorage.setItem("papermaper-reviews", JSON.stringify({ ...readReviews(), [id]: review }));
    return true;
  } catch {
    return false;
  }
}

function reviewedPaper(paper, review) {
  return {
    ...paper,
    altitude: review.altitude,
    basis: review.basis,
    assessment: { state: "本地复核", scope: review.scope, evidence: review.evidence, issue: review.issue },
    limitation: {
      status: review.issue || paper.limitation.status,
      text: review.issue ? review.issueNote : paper.limitation.text,
    },
  };
}

function placeResearchPapers(areas, papers) {
  const levels = new Map();
  const bands = [0.76, 0.48, 0.22];
  return papers.map((paper) => {
    const areaIndex = areas.findIndex((area) => area.id === paper.area);
    const key = paper.area + "/" + paper.altitude;
    const order = levels.get(key) || 0;
    levels.set(key, order + 1);
    const offsets = [0, -0.25, 0.25, -0.38, 0.38, -0.13, 0.13];
    const u = (areaIndex + 0.5 + offsets[order % offsets.length]) / areas.length;
    const v = isAssessed(paper)
      ? bands[paper.altitude] + Math.floor(order / offsets.length) * 0.035
      : 0.83 + Math.floor(order / offsets.length) * 0.045 + (order % 2) * 0.048;
    return { ...paper, position: [u, v] };
  });
}

function reviewBox(paper, onSave) {
  const details = element("details", "", "review-box");
  details.append(element("summary", "复核海拔和遗留问题"));
  const form = element("form", "", "review-form");
  const altitude = element("select");
  altitude.required = true;
  for (const [value, labelText] of [["", "选择档位"], ...ALTITUDES.map((label, index) => [String(index), label])]) {
    const option = element("option", labelText);
    option.value = value;
    altitude.append(option);
  }
  if (isAssessed(paper)) altitude.value = String(paper.altitude);
  const scope = element("input");
  scope.required = true;
  scope.maxLength = 180;
  scope.placeholder = "例如：H100、FP16、同一注意力任务";
  scope.value = paper.assessment?.scope || "";
  const basis = element("textarea");
  basis.required = true;
  basis.rows = 2;
  basis.maxLength = 480;
  basis.placeholder = "说明比较对象、贡献或改进";
  if (paper.assessment?.state === "本地复核") basis.value = paper.basis;
  const evidence = element("input");
  evidence.required = true;
  evidence.maxLength = 280;
  evidence.placeholder = "第几节、图或表，以及对照证据";
  if (paper.assessment?.state === "本地复核") evidence.value = paper.assessment.evidence;
  const issue = element("select");
  for (const state of ["", "已解决（限定条件）", "部分解决", "仍开放", "待核实"]) {
    const option = element("option", state || "保留当前状态");
    option.value = state;
    issue.append(option);
  }
  const issueNote = element("textarea");
  issueNote.rows = 2;
  issueNote.maxLength = 420;
  issueNote.placeholder = "描述遗留问题及后续工作的证据或适用条件";
  const noteLabel = element("label", "遗留问题与后续证据");
  noteLabel.append(issueNote);
  issue.value = paper.assessment?.issue || "";
  issueNote.value = issue.value ? paper.limitation.text : "";
  issueNote.required = Boolean(issue.value);
  noteLabel.hidden = !issue.value;
  issue.addEventListener("change", () => {
    issueNote.required = Boolean(issue.value);
    noteLabel.hidden = !issue.value;
  });
  const submit = element("button", "保存本地复核", "subtle-button");
  submit.type = "submit";
  const status = element("p");
  status.setAttribute("role", "status");
  for (const [title, input] of [["海拔档位", altitude], ["比较条件", scope], ["判断依据", basis], ["原文证据位置", evidence], ["遗留问题状态", issue]]) {
    const label = element("label", title);
    label.append(input);
    form.append(label);
  }
  form.append(noteLabel, submit, status);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const review = {
      altitude: Number(altitude.value), scope: scope.value.trim(), basis: basis.value.trim(),
      evidence: evidence.value.trim(), issue: issue.value, issueNote: issueNote.value.trim(),
    };
    if (!review.scope || !review.basis || !review.evidence || (review.issue && !review.issueNote)) {
      status.textContent = "请填写比较条件、判断依据和证据。";
      return;
    }
    onSave(review, saveReview(paper.id, review));
  });
  details.append(form);
  return details;
}

function localDiscovery(mode, query) {
  const normalized = normalize(query);
  if (mode === "paper") {
    const seed = PAPERS.find((paper) => normalized.includes(paper.arxiv)
      || [paper.name, paper.title].map(normalize).includes(normalized));
    if (!seed) return null;
    const connections = sampleEdges.filter((edge) => [edge.from, edge.to].includes(seed.id));
    const nearby = new Set(connections.flatMap((edge) => [edge.from, edge.to]));
    const papers = PAPERS.filter((paper) => nearby.has(paper.id) || paper.area === seed.area);
    return sampleSubset(seed.title, mode, papers, seed.id);
  }
  const matchingTags = Object.keys(CONCEPTS).filter((tag) => CONCEPTS[tag].pattern.test(query));
  const scope = AREAS.find((area) => normalized.includes(normalize(area.label)));
  const domain = /高效\s*transformer|efficient\s*transformer/i.test(query);
  const papers = PAPERS.filter((paper) => domain || paper.area === scope?.id
    || paper.tags.some((tag) => matchingTags.includes(tag)));
  return papers.length ? sampleSubset(query, mode, papers) : null;
}

function sampleSubset(title, mode, papers, seed) {
  const ids = new Set(papers.map((paper) => paper.id));
  return {
    title, mode, source: "本地标注样本",
    warnings: ["当前图谱来自内置样本。开启本地文献服务可进一步检索在线文献。"],
    areas: AREAS.filter((area) => papers.some((paper) => paper.area === area.id)),
    papers: papers.map((paper) => ({ ...paper, isSeed: paper.id === seed })),
    edges: sampleEdges.filter((edge) => ids.has(edge.from) && ids.has(edge.to)),
  };
}

function encodePdf(file) {
  if (file.size > 8 * 1024 * 1024) return Promise.reject(new Error("PDF 最大支持 8 MB。"));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(String(reader.result).split(",", 2)[1]));
    reader.addEventListener("error", () => reject(new Error("无法读取文件。")));
    reader.readAsDataURL(file);
  });
}

function initializeDiscovery() {
  const help = byId("discovery-help");
  const output = byId("discovery-output");
  const importQuery = byId("import-query");
  const directionQuery = byId("direction-query");
  const fileInput = byId("import-file");
  const buttons = [...document.querySelectorAll("#discover-view button[type='submit']"), byId("restore-sample")];
  let serviceReady = location.protocol !== "file:";
  let inProgress = false;

  function message(text, isError = false) {
    output.classList.toggle("error", isError);
    output.hidden = !text;
    output.textContent = text;
  }

  async function submit(mode, selectedId) {
    if (inProgress) return;
    const query = selectedId || (mode === "paper" ? importQuery.value : directionQuery.value).trim();
    const file = mode === "paper" && fileInput.files[0];
    if (!query && !file) {
      message("请输入论文题名、DOI、arXiv 链接，或选择 PDF。", true);
      return;
    }
    inProgress = true;
    buttons.forEach((button) => { button.disabled = true; });
    message("正在识别文献、收集相关论文和引用关系…");
    try {
      let result;
      if (serviceReady) {
        const pdf = !query && file ? await encodePdf(file) : "";
        const response = await fetch("/api/discover", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mode, query, pdf }),
          signal: AbortSignal.timeout(34000),
        });
        const responseBody = await response.json();
        if (!response.ok) throw new Error(responseBody.error || "文献检索未完成。");
        result = responseBody;
      } else {
        result = localDiscovery(mode, query);
        if (!result) throw new Error("完整检索和 PDF 导入需要本地文献服务。请运行 python demo/server.py。");
      }
      if (result.choices?.length) {
        message("请选择与你导入内容相符的论文。");
        for (const paper of result.choices) {
          output.append(action(paper.title + " · " + (paper.year || "年份待核实"), "relation", () => submit("paper", paper.id)));
        }
        return;
      }
      loadResearch(result);
      message("");
      showView("map");
      byId("map-title").scrollIntoView();
    } catch (error) {
      const backup = query && localDiscovery(mode, query);
      if (backup) {
        message(error.message, true);
        output.append(action("查看内置样本结果", "subtle-button", () => {
          loadResearch(backup);
          showView("map");
        }));
      } else {
        message(error.name === "TimeoutError" ? "查询超时，请缩小检索方向后重试。" : error.message, true);
      }
    } finally {
      inProgress = false;
      buttons.forEach((button) => { button.disabled = false; });
    }
  }

  if (serviceReady) {
    fetch("/api/status").then((response) => response.json()).then((data) => {
      serviceReady = data.discovery === true;
    }).catch(() => { serviceReady = false; }).finally(() => {
      help.hidden = serviceReady;
    });
  }
  help.textContent = "当前可探索内置样本。运行 python demo/server.py 后，可联网检索其他方向并导入 PDF。";
  help.hidden = serviceReady;
  byId("direction-example").addEventListener("click", () => { directionQuery.value = "KV cache quantization"; });
  byId("import-example").addEventListener("click", () => { importQuery.value = "https://arxiv.org/abs/2205.14135"; });
  fileInput.addEventListener("change", () => { if (fileInput.files.length) importQuery.value = ""; });
  byId("restore-sample").addEventListener("click", () => {
    loadResearch(SAMPLE_RESEARCH);
    showView("map");
  });
  byId("direction-form").addEventListener("submit", (event) => { event.preventDefault(); submit("direction"); });
  byId("import-form").addEventListener("submit", (event) => { event.preventDefault(); submit("paper"); });
}
