"""Retrieve a small, traceable paper neighborhood for the demo."""

import base64
import binascii
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from difflib import SequenceMatcher
from functools import lru_cache
from io import BytesIO
import json
import os
import re
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen
from xml.etree import ElementTree


OPENALEX = "https://api.openalex.org"
ARXIV = "https://export.arxiv.org/api/query"
CROSSREF = "https://api.crossref.org/works"
WORK_FIELDS = ",".join((
    "id", "doi", "display_name", "publication_year", "authorships", "primary_topic",
    "topics", "referenced_works", "related_works", "abstract_inverted_index", "type",
))
DOI = re.compile(r"10\.\d{4,9}/[^\s<>\"?#]+", re.I)
ARXIV_ID = re.compile(r"(?:\d{4}\.\d{4,5}|[a-z\-]+(?:\.[a-z\-]+)?/\d{7})(?:v\d+)?", re.I)
WORK_ID = re.compile(r"W\d+", re.I)
AREA_COLORS = ("#537548", "#197966", "#386f94")
MAX_PDF_SIZE = 8 * 1024 * 1024


class DiscoveryError(Exception):
    pass


def compact(value):
    return " ".join((value or "").split())


def id_of(value):
    value = value or ""
    if value.startswith("arxiv:") and ARXIV_ID.fullmatch(value[6:]):
        return value
    if value.startswith("doi:") and DOI.fullmatch(value[4:]):
        return value.casefold()
    value = value.rsplit("/", 1)[-1]
    return value.upper() if WORK_ID.fullmatch(value) else ""


def paper_identifiers(query):
    query = query.strip()
    as_url = re.search(r"(?:arxiv\.org/(?:abs|pdf|html)/|arxiv:\s*)([^?#\s]+)", query, re.I)
    arxiv = (as_url[1].removesuffix(".pdf") if as_url else query)
    doi = DOI.search(query)
    if doi and doi[0].lower().startswith("10.48550/arxiv."):
        arxiv = doi[0][len("10.48550/arxiv."):]
    if ARXIV_ID.fullmatch(arxiv):
        return "", re.sub(r"v\d+$", "", arxiv, flags=re.I)
    return (doi[0].rstrip(".,);]") if doi else "", "")


@lru_cache(maxsize=160)
def download(url, key=""):
    headers = {"User-Agent": "PaperMaper local research demo"}
    if key:
        headers["Authorization"] = f"Bearer {key}"
    try:
        with urlopen(Request(url, headers=headers), timeout=8) as response:
            return response.read(3 * 1024 * 1024)
    except HTTPError as error:
        if error.code == 404:
            return b""
        if error.code in (401, 403, 429):
            label = "OpenAlex" if url.startswith(OPENALEX) else "arXiv" if url.startswith(ARXIV) else "Crossref"
            raise DiscoveryError(f"{label} 暂时限制访问，请稍后重试。") from error
        raise DiscoveryError(f"文献服务返回 HTTP {error.code}，请稍后重试。") from error
    except (URLError, TimeoutError, OSError) as error:
        raise DiscoveryError("连接文献服务超时或失败，请检查网络后重试。") from error


def openalex(path, **params):
    url = OPENALEX + path
    if params:
        url += "?" + urlencode(params)
    body = download(url, os.getenv("OPENALEX_API_KEY", "").strip())
    try:
        return json.loads(body) if body else {}
    except ValueError as error:
        raise DiscoveryError("文献服务返回了无法识别的数据。") from error


def works(**params):
    return openalex("/works", select=WORK_FIELDS, **params).get("results", [])


def work(identity):
    return openalex("/works/" + quote(identity, safe=":/"), select=WORK_FIELDS)


def arxiv_works(**parameters):
    content = download(ARXIV + "?" + urlencode(parameters))
    if not content:
        return []
    try:
        root = ElementTree.fromstring(content)
    except ElementTree.ParseError as error:
        raise DiscoveryError("arXiv 返回的数据暂时不可用。") from error
    labels = {"cs.LG": "机器学习", "cs.CL": "自然语言处理", "cs.AI": "人工智能", "cs.CV": "计算机视觉", "cs.DC": "分布式与并行计算", "cs.DS": "数据结构与算法", "cs.NI": "网络与互联网架构", "stat.ML": "统计机器学习"}
    results = []
    for entry in root.findall("{*}entry"):
        _, identity = paper_identifiers(entry.findtext("{*}id", ""))
        title = compact(entry.findtext("{*}title"))
        published = entry.findtext("{*}published", "")[:4]
        subject = entry.find("{*}primary_category")
        term = subject.get("term", "") if subject is not None else ""
        if not identity or not title or not published.isdigit():
            continue
        results.append({
            "id": "arxiv:" + identity, "arxiv": identity, "display_name": title,
            "publication_year": int(published), "abstract": compact(entry.findtext("{*}summary")),
            "author": compact(entry.findtext("{*}author/{*}name")),
            "primary_topic": {"id": "category:" + term, "display_name": labels.get(term, term)} if term else {},
            "url": "https://arxiv.org/abs/" + identity,
        })
    return results


def crossref_works(query="", doi=""):
    url = CROSSREF + ("/" + quote(doi, safe="/") if doi else "?" + urlencode({
        "query.bibliographic": query, "rows": 12,
        "select": "DOI,title,issued,reference,subject,author,abstract,type",
    }))
    body = download(url)
    try:
        payload = json.loads(body).get("message", {}) if body else {}
    except ValueError as error:
        raise DiscoveryError("Crossref 返回的数据暂时不可用。") from error
    results = []
    for item in ([payload] if doi else payload.get("items", [])):
        identity = item.get("DOI", "")
        title = compact((item.get("title") or [""])[0])
        year = ((item.get("issued", {}).get("date-parts") or [[]])[0] or [0])[0]
        if not identity or not title or not year:
            continue
        subjects = item.get("subject") or []
        author = (item.get("author") or [{}])[0]
        topic = subjects[0] if subjects else ""
        results.append({
            "id": "doi:" + identity.casefold(), "doi": "https://doi.org/" + identity,
            "display_name": title, "publication_year": year,
            "author": compact(" ".join(filter(None, [author.get("given"), author.get("family")]))),
            "primary_topic": {"id": "subject:" + title_key(topic), "display_name": topic} if topic else {},
            "abstract": compact(re.sub(r"<[^>]*>", "", item.get("abstract") or "")),
            "referenced_works": ["doi:" + ref["DOI"].casefold() for ref in (item.get("reference") or []) if ref.get("DOI")],
        })
    return results


def title_key(value):
    return re.sub(r"[^\w]+", "", value.casefold())


def lookup(query):
    doi, arxiv_id = paper_identifiers(query)
    openalex_id = id_of(query)
    if openalex_id:
        return work(openalex_id), [], ""
    if doi:
        return work("doi:" + doi), [], ""
    title = query
    if arxiv_id:
        try:
            result = work("doi:10.48550/arXiv." + arxiv_id)
            if result.get("id"):
                return result, [], arxiv_id
        except DiscoveryError:
            pass
        records = arxiv_works(id_list=arxiv_id)
        title = records[0]["display_name"] if records else ""
        if not title:
            return {}, [], arxiv_id
    matches = works(**{"search.title": title, "per_page": 6})
    normalized = title_key(title)
    exact = next((item for item in matches if title_key(item.get("display_name") or "") == normalized), None)
    if exact:
        return exact, [], arxiv_id
    if arxiv_id:
        match = next((item for item in matches if SequenceMatcher(
            None, normalized, title_key(item.get("display_name") or "")
        ).ratio() >= 0.87), None)
        if match:
            return match, [], arxiv_id
    return {}, [
        {"id": id_of(item.get("id")), "title": item.get("display_name"), "year": item.get("publication_year")}
        for item in matches if item.get("id") and item.get("display_name")
    ], arxiv_id


def pdf_lookup_value(encoded):
    if len(encoded) > (MAX_PDF_SIZE * 4 // 3 + 4):
        raise DiscoveryError("PDF 最大支持 8 MB。")
    try:
        data = base64.b64decode(encoded, validate=True)
    except (ValueError, binascii.Error) as error:
        raise DiscoveryError("无法读取上传的 PDF。") from error
    if not data.startswith(b"%PDF-"):
        raise DiscoveryError("请选择有效的 PDF 文件。")
    try:
        from pypdf import PdfReader
    except ImportError as error:
        raise DiscoveryError("本地 PDF 提取需要 pypdf。可先用题名、DOI 或 arXiv 链接导入。") from error
    try:
        pdf = PdfReader(BytesIO(data))
        if pdf.is_encrypted or not pdf.pages:
            raise ValueError("Unreadable document")
        metadata = pdf.metadata or {}
        for key in ("/doi", "/DOI", "/dc:identifier", "/Identifier"):
            identifier = str(metadata.get(key, ""))
            doi, arxiv = paper_identifiers(identifier)
            if doi or arxiv:
                return doi or arxiv
        title = compact(str(metadata.get("/Title") or ""))
        text = pdf.pages[0].extract_text() or ""
    except Exception as error:
        raise DiscoveryError("无法提取此 PDF，请输入论文题名、DOI 或 arXiv 链接。") from error
    heading = re.split(r"\babstract\b", text[:5000], maxsplit=1, flags=re.I)[0]
    match = re.search(r"arxiv\s*:\s*([^\s]+)", heading, re.I)
    doi, arxiv = paper_identifiers(match[0] if match else heading.strip())
    if doi or arxiv:
        return doi or arxiv
    if len(title) >= 8 and title.casefold() not in {"untitled", "microsoft word", "no title"}:
        return title[:280]
    raise DiscoveryError("PDF 未提供可识别的题名或标识。可输入论文题名、DOI 或 arXiv 链接继续。")


def fetch_batches(calls):
    results = {}
    warnings = []
    with ThreadPoolExecutor(max_workers=min(4, len(calls))) as executor:
        futures = {key: executor.submit(fetch) for key, fetch in calls.items()}
        for key, future in futures.items():
            try:
                results[key] = future.result()
            except DiscoveryError as error:
                results[key] = []
                warnings.append(str(error))
    return results, list(dict.fromkeys(warnings))


def neighbors(seeds, topic_id=""):
    seed_ids = [id_of(seed.get("id")) for seed in seeds]
    references = list(dict.fromkeys(
        id_of(value) for seed in seeds for value in (seed.get("referenced_works") or [])[:8]
    ))
    nearby = list(dict.fromkeys(
        id_of(value) for seed in seeds for value in (seed.get("related_works") or [])[:7]
    ))
    lookup_ids = list(dict.fromkeys(references + nearby))
    lookup_ids = [identity for identity in lookup_ids if identity and identity not in seed_ids]
    calls = {}
    if lookup_ids:
        calls["neighbors"] = lambda: works(filter="openalex:" + "|".join(lookup_ids), per_page=len(lookup_ids))
    if seed_ids:
        calls["later"] = lambda: works(
            filter="cites:" + "|".join(seed_ids), sort="cited_by_count:desc", per_page=7,
        )
    if topic_id:
        calls["topic"] = lambda: works(filter="topics.id:" + topic_id, sort="publication_date:desc", per_page=7)
    if not calls:
        return {}, []
    return fetch_batches(calls)


def abstract_of(item):
    if item.get("abstract"):
        return item["abstract"]
    positions = {
        position: word for word, indexes in (item.get("abstract_inverted_index") or {}).items()
        for position in indexes
    }
    return compact(" ".join(positions[position] for position in sorted(positions)))


def evidence_candidate(abstract):
    for sentence in re.split(r"(?<=[.!?])\s+", abstract):
        if re.search(r"compared (?:with|to)|outperforms?|than (?:the |existing )?baseline", sentence, re.I):
            if re.search(r"\d|dataset|benchmark", sentence, re.I):
                return {
                    "state": "待复核",
                    "basis": "摘要报告了比较结果，可据此回查实验条件、基线及原文表格。",
                    "evidence": sentence[:190].strip(),
                }
    return {"state": "待评估", "basis": "还需要比对任务、基线和实验条件。", "evidence": ""}


def limitation_candidate(abstract):
    for sentence in re.split(r"(?<=[.!?])\s+", abstract):
        if re.search(r"\b(?:remains? (?:open|unclear|challenging)|still (?:limited|requires?)|a limitation of our)\b", sentence, re.I):
            return {"status": "摘要线索 · 待核实", "text": compact(sentence)[:190]}
    return {"status": "待核实", "text": "需要从原文确认遗留问题和后续证据。"}


def citation_context(citing, cited):
    title = cited["display_name"]
    alias, separator, _ = title.partition(":")
    if not separator or not re.fullmatch(r"[\w][\w.-]{3,25}", alias.strip()):
        alias = title
    name = r"(?<![\w-])" + re.escape(alias) + r"(?![\w-])"
    patterns = {
        "method": r"\b(?:builds? on|based on|extend(?:s|ed)?|improve(?:s|d)? on)\s+(?:the method of\s+)?" + name,
        "comparison": r"\b(?:compared (?:with|to)|outperform(?:s|ed)?|benchmark(?:ed|s)? against)\s+" + name,
    }
    for sentence in re.split(r"(?<=[.!?])\s+", abstract_of(citing)):
        for kind, pattern in patterns.items():
            if re.search(pattern, sentence, re.I):
                return kind, compact(sentence)[:190]
    return "", ""


def topic_of(item):
    topic = item.get("primary_topic") or {}
    return (topic.get("id") or "").rsplit("/", 1)[-1], topic.get("display_name") or ""


def rank_candidates(initial, other, seeds, inferred):
    seed_ids = {id_of(item.get("id")) for item in seeds}
    reasons = {}
    combined = {}
    for label, values in [
        ("检索命中", initial), ("引用种子论文", other.get("later", [])),
        ("主题补充", other.get("topic", [])), ("引用或语义邻居", other.get("neighbors", [])),
    ]:
        for item in values:
            identity = id_of(item.get("id"))
            if not identity or not item.get("publication_year") or not item.get("display_name"):
                continue
            combined.setdefault(identity, item)
            reasons.setdefault(identity, []).append(label)
    for seed in seeds:
        identity = id_of(seed.get("id"))
        if identity:
            combined[identity] = seed
            reasons[identity] = ["导入论文"] if inferred else ["种子论文"]

    if inferred:
        def score(item):
            identity = id_of(item.get("id"))
            labels = reasons[identity]
            return (identity in seed_ids, "引用种子论文" in labels, "引用或语义邻居" in labels, len(labels))
        ordered = sorted(combined.values(), key=score, reverse=True)
    else:
        groups = [list(initial), list(other.get("later", [])), list(other.get("neighbors", [])), list(other.get("topic", []))]
        ordered = list(seeds)
        for index in range(max(map(len, groups), default=0)):
            for group in groups:
                if index < len(group):
                    candidate = combined.get(id_of(group[index].get("id")))
                    if candidate and candidate not in ordered:
                        ordered.append(candidate)
    return ordered[:12], reasons


def candidate_terms(item):
    stop_words = {
        "their", "there", "these", "which", "using", "based", "method", "paper", "results",
        "approach", "propose", "training", "performance", "models", "model", "framework", "process",
        "however", "different", "first", "through", "can", "have", "used", "proposed",
    }
    return {
        term for term in re.findall(r"\b[a-z][a-z-]{3,}\b", (item["display_name"] + " " + abstract_of(item)[:1000]).casefold())
        if term not in stop_words
    }


def topical_edges(items, existing):
    terms = {id_of(item.get("id")): candidate_terms(item) for item in items}
    ordered = sorted(items, key=lambda item: item.get("publication_year", 0))
    for index, paper in enumerate(ordered):
        identity = id_of(paper.get("id"))
        candidates = []
        for previous in ordered[:index]:
            prior = id_of(previous.get("id"))
            if (identity, prior) in existing or (prior, identity) in existing:
                continue
            shared = terms[identity] & terms[prior]
            score = len(shared) / max(1, len(terms[identity] | terms[prior]))
            if len(shared) >= 3 and score >= 0.11:
                candidates.append((score, prior, sorted(shared, key=lambda term: (-len(term), term))[:4]))
        if candidates:
            _, prior, shared = max(candidates)
            existing[identity, prior] = {
                "from": identity, "to": prior, "kind": "related",
                "text": "标题或摘要的共同术语 · " + "、".join(shared),
                "verified": False,
            }


def graph_for(items, reasons, seeds, *, arxiv_id="", title, mode, warnings, source="OpenAlex"):
    distinct = {}
    for item in items:
        distinct.setdefault(title_key(item["display_name"]), item)
    items = list(distinct.values())
    topic_counts = Counter(topic_of(item) for item in items if topic_of(item)[0])
    selected_topics = [entry for entry, count in topic_counts.most_common(3)]
    seed_topic = topic_of(seeds[0])
    if seed_topic[0] and seed_topic not in selected_topics:
        selected_topics = [seed_topic, *selected_topics[:2]]
    if any(topic_of(item) not in selected_topics for item in items):
        selected_topics = [*selected_topics[:2], ("neighbors", "相关及待分类方向")]
    areas = [
        {"id": key, "label": label, "color": AREA_COLORS[index]}
        for index, (key, label) in enumerate(selected_topics)
    ]
    seed_id = id_of(seeds[0].get("id"))
    area_ids = {area["id"] for area in areas}
    papers = []
    for item in items:
        identity = id_of(item.get("id"))
        title_text = item["display_name"]
        topic_id, topic_label = topic_of(item)
        abstract = abstract_of(item)
        assessment = evidence_candidate(abstract)
        authorships = item.get("authorships") or []
        author = item.get("author") or (authorships[0].get("author", {}).get("display_name", "") if authorships else "")
        _, known_arxiv = paper_identifiers(item.get("doi") or "")
        arxiv = item.get("arxiv") or (arxiv_id if identity == seed_id else "") or known_arxiv
        papers.append({
            "id": identity, "name": title_text, "title": title_text,
            "year": item.get("publication_year"), "arxiv": arxiv, "doi": item.get("doi") or "",
            "url": item.get("url") or item.get("doi") or f"https://openalex.org/{identity}",
            "author": author, "area": topic_id if topic_id in area_ids else "neighbors",
            "topicLabel": topic_label, "summary": abstract[:440] if abstract else "该记录没有可用摘要。",
            "basis": assessment["basis"], "assessment": assessment, "altitude": None,
            "reasons": reasons[identity], "isSeed": identity == seed_id and mode == "paper",
            "limitation": limitation_candidate(abstract),
        })

    visible_ids = {paper["id"] for paper in papers}
    raw_by_id = {id_of(item.get("id")): item for item in items}
    edges = {}
    for item in items:
        identity = id_of(item.get("id"))
        for cited in map(id_of, item.get("referenced_works") or []):
            if cited in visible_ids and cited != identity:
                kind, passage = citation_context(item, raw_by_id[cited])
                edges[identity, cited] = {
                    "from": identity, "to": cited, "kind": kind or "citation",
                    "text": "摘要证据（待复核） · " + passage if passage else source + " 的参考记录已匹配到这篇论文。",
                    "url": (item.get("doi") or item.get("url") or f"https://openalex.org/{identity}") if kind else
                        f"https://api.openalex.org/works/{identity}/references" if source == "OpenAlex" else item.get("doi"),
                    "verified": False,
                }
    for item in items:
        identity = id_of(item.get("id"))
        if mode == "paper" and identity != seed_id:
            continue
        for related in map(id_of, item.get("related_works") or []):
            if related in visible_ids and related != identity and (identity, related) not in edges and (related, identity) not in edges:
                edges[identity, related] = {
                    "from": identity, "to": related, "kind": "related",
                    "text": ("OpenAlex 将这两篇论文列为语义邻近候选。" if source == "OpenAlex" else "该候选由题名或摘要关键词检索得到，关联待核实。"),
                    "url": f"https://openalex.org/{identity}" if source == "OpenAlex" else item.get("url") or item.get("doi"),
                }
    if mode == "direction":
        topical_edges(items, edges)
    return {
        "title": title, "mode": mode, "areas": areas, "papers": papers, "edges": list(edges.values()),
        "source": source, "retrieved": date.today().isoformat(), "warnings": warnings,
    }


def search_terms(query):
    phrases = [
        ("KV 缓存", "KV cache"), ("KV缓存", "KV cache"), ("量化", "quantization"),
        ("长上下文", "long context"), ("注意力", "attention"), ("推理", "inference"),
        ("柔性作业车间", "flexible job shop scheduling"), ("作业车间", "job shop scheduling"),
        ("图神经网络", "graph neural networks"), ("强化学习", "reinforcement learning"),
        ("高效 Transformer", "efficient Transformer"), ("大模型", "large language models"),
    ]
    translated = [target for source, target in phrases if source.casefold() in query.casefold()]
    return " ".join(dict.fromkeys(translated)) if translated else query


def arxiv_query(text, field="all"):
    terms = [term for term in re.findall(r"[\w-]+", text) if term.casefold() not in {
        "the", "and", "for", "with", "from", "this", "that", "into", "using",
    }]
    if not terms:
        return ""
    # An acronym or method name plus the next topic term can retain specific matches.
    return " AND ".join(f'{field}:"{term}"' for term in list(dict.fromkeys(terms))[:5])


def alternate_discovery(mode, query, primary_error):
    if mode == "paper":
        doi, arxiv_id = paper_identifiers(query)
        source = "arXiv"
        if doi:
            candidates = crossref_works(doi=doi)
            source = "Crossref"
        elif arxiv_id:
            candidates = arxiv_works(id_list=arxiv_id)
        else:
            expression = arxiv_query(query, "ti")
            try:
                candidates = arxiv_works(search_query=expression, max_results=8) if expression else []
            except DiscoveryError:
                candidates = []
            if not candidates:
                candidates = crossref_works(query=query)
                source = "Crossref"
        if not candidates:
            raise primary_error
        seed = candidates[0] if doi or arxiv_id else next(
            (record for record in candidates if title_key(record["display_name"]) == title_key(query)), None,
        )
        if not seed:
            return {"choices": [
                {"id": record["id"], "title": record["display_name"], "year": record["publication_year"]}
                for record in candidates[:6]
            ]}
        lead = seed["display_name"].split(":", 1)[0]
        keywords = lead if ":" in seed["display_name"] and len(lead.split()) <= 4 else seed["display_name"]
        warning = ["OpenAlex 暂时不可用。本次引用或候选范围以 " + source + " 返回的记录为准。"]
        try:
            expression = arxiv_query(keywords)
            neighbors_found = (arxiv_works(search_query=expression, max_results=12) if expression else []) if source == "arXiv" else crossref_works(query=seed["display_name"])
        except DiscoveryError:
            neighbors_found = []
            warning.append("候选检索暂时不可用，当前只展示导入论文。")
        distinct = {title_key(seed["display_name"]): seed}
        for item in neighbors_found:
            distinct.setdefault(title_key(item["display_name"]), item)
        papers = list(distinct.values())[:12]
        seed = {**seed, "related_works": [item["id"] for item in papers[1:]]}
        papers[0] = seed
        reasons = {item["id"]: ["导入论文" if item["id"] == seed["id"] else "题名或摘要检索候选"] for item in papers}
        return graph_for(papers, reasons, [seed], title=seed["display_name"], mode=mode, warnings=warning, source=source)

    lookup_query = search_terms(query)
    expression = arxiv_query(lookup_query)
    try:
        papers = arxiv_works(search_query=expression, max_results=12) if expression else []
    except DiscoveryError:
        papers = []
    source = "arXiv"
    if not papers:
        papers = crossref_works(query=lookup_query)
        source = "Crossref"
    if not papers:
        raise primary_error
    papers = list({title_key(record["display_name"]): record for record in reversed(papers)}.values())[::-1]
    reasons = {item["id"]: ["关键词检索候选"] for item in papers}
    warnings = ["OpenAlex 暂时不可用。本次显示 " + source + " 检索范围内的候选。"]
    return graph_for(papers, reasons, papers[:1], title=query, mode=mode, warnings=warnings, source=source)


def openalex_discovery(mode, query):
    if mode == "paper":
        seed, choices, arxiv_id = lookup(query)
        if choices:
            return {"choices": choices}
        if not seed or not seed.get("publication_year") or not seed.get("display_name"):
            raise DiscoveryError("暂时找不到这篇论文。可以用另一种标识或准确的题名重试。")
        seeds = [seed]
        other, warnings = neighbors(seeds)
        papers, reasons = rank_candidates([], other, seeds, True)
        if len(papers) == 1 and warnings and arxiv_id:
            return alternate_discovery(mode, query, DiscoveryError(warnings[0]))
        return graph_for(papers, reasons, seeds, title=seed["display_name"], arxiv_id=arxiv_id, mode=mode, warnings=warnings)
    if mode != "direction" or len(query) < 2:
        raise DiscoveryError("请输入具体的研究方向。")
    initial = [
        item for item in works(**{"search.title_abstract_keywords": search_terms(query), "per_page": 15})
        if item.get("type") in {"article", "review", "preprint"} and item.get("publication_year") and item.get("display_name") and id_of(item.get("id"))
    ]
    if not initial:
        raise DiscoveryError("当前检索没有找到匹配论文。可以用细分任务、英文名称或缩写重试。")
    seeds = initial[:2]
    topic_id = topic_of(seeds[0])[0]
    other, warnings = neighbors(seeds, topic_id)
    papers, reasons = rank_candidates(initial, other, seeds, False)
    return graph_for(papers, reasons, seeds, title=query, mode=mode, warnings=warnings)


def discover(mode, query="", pdf=""):
    query = compact(query)[:280]
    if mode == "paper":
        query = query or (pdf_lookup_value(pdf) if pdf else "")
        if not query:
            raise DiscoveryError("请输入论文题名、DOI、arXiv 链接，或上传 PDF。")
        if query.startswith(("arxiv:", "doi:")):
            return alternate_discovery(mode, query, DiscoveryError("未找到所选论文。"))
    elif mode != "direction" or len(query) < 2:
        raise DiscoveryError("请输入具体的研究方向。")
    try:
        return openalex_discovery(mode, query)
    except DiscoveryError as primary_error:
        return alternate_discovery(mode, query, primary_error)
